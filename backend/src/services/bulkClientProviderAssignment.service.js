import {createHash} from 'node:crypto';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import {assertAssignableProvider} from './clientAssignmentScope.service.js';
import {requireAssignmentService} from './providerServiceOfferings.service.js';
import {assertNewProviderCoverageAdmission} from './clientCoverageAdmission.service.js';
import {saveClientService} from './clientServiceEnrollment.service.js';
import {adjustProviderSlots,clientStatusConsumesProviderSlot} from './providerSlots.service.js';
import {withClientSchedulingLock,assertClientNotTerminated} from './clientSchedulingGuard.service.js';
import {afterScopedProviderAssignmentChanged} from './clientProviderAssignmentSync.service.js';
import {appointmentServiceKind} from '../utils/guardianCancellationScope.js';

const fail=(message,status=409)=>Object.assign(new Error(message),{status});
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const defaults={db:pool,users:User,eligible:assertAssignableProvider,offers:requireAssignmentService,coverage:assertNewProviderCoverageAdmission,
  save:saveClientService,slots:adjustProviderSlots,sync:afterScopedProviderAssignmentChanged,lock:(id,work)=>withClientSchedulingLock([id],work)};

export function bulkProviderInput(input){
  const agencyId=Number(input.agencyId),providerId=Number(input.providerId),clientIds=Array.isArray(input.clientIds)?[...new Set(input.clientIds.map(Number))]:[];
  const serviceKind=String(input.serviceKind||'counseling'),day=String(input.serviceDay||'keep');
  if(!Number.isSafeInteger(agencyId)||agencyId<1||!Number.isSafeInteger(providerId)||providerId<1||!clientIds.length||clientIds.length>200
    ||clientIds.some(id=>!Number.isSafeInteger(id)||id<1)||!['counseling','tutoring','coaching','consultation'].includes(serviceKind)
    ||!['keep','Unknown',...weekdays].includes(day))throw fail('Choose an agency, provider, service and up to 200 clients.',400);
  return {agencyId,providerId,clientIds,serviceKind,day};
}
async function authorize(user,input,deps){
  if(!['admin','super_admin','support','staff'].includes(user?.role))throw fail('Agency staff access is required.',403);
  if(user.scopedAgencyId&&Number(user.scopedAgencyId)!==input.agencyId)throw fail('This batch is outside your agency scope.',403);
  if(user.role!=='super_admin'&&!(await deps.users.getAgencies(user.id)).some(row=>Number(row.id)===input.agencyId
    &&Number(row.is_active)!==0&&!row.is_platform_access_only&&!row.is_legacy_access_only))throw fail('Agency access is required.',403);
}
async function state(db,input,clientId,lock=false){
  const suffix=lock?' FOR UPDATE':'';
  const [[client]]=await db.execute(`SELECT c.id,c.agency_id,c.organization_id,c.provider_id,c.service_day,c.client_type,c.status,c.updated_at,c.compliance_archived_at,
    cs.status_key AS client_status_key,cs.label AS client_status_label,a.organization_type
    FROM clients c LEFT JOIN client_statuses cs ON cs.id=c.client_status_id LEFT JOIN agencies a ON a.id=c.organization_id
    WHERE c.id=? AND c.agency_id=?${suffix}`,[clientId,input.agencyId]);
  if(!client)throw fail('Client is not available in this agency.',404);
  if(client.compliance_archived_at)throw fail('This client is in retention. Review the client profile before changing care assignments.');
  assertClientNotTerminated(client);
  const [services]=await db.execute(`SELECT * FROM client_service_enrollments WHERE client_id=? AND agency_id=? AND service_kind=? AND is_active=1 ORDER BY id${suffix}`,[clientId,input.agencyId,input.serviceKind]);
  if(services.length>1)throw fail('This client has multiple active services of this type. Choose the specific service in the client’s profile.');
  const [assignments]=await db.execute(`SELECT * FROM client_provider_assignments WHERE client_id=? AND organization_id=? AND is_active=1 ORDER BY id${suffix}`,[clientId,client.organization_id]);
  return {client,services,assignments};
}
function plan(input,current,userId){
  const {client,services,assignments}=current,service=services[0]||null;
  const primary=input.serviceKind==='counseling'||client.client_type==='learning'&&input.serviceKind==='tutoring';
  const oldProviderId=Number(service?.provider_user_id)||(primary?Number(client.provider_id):0)||0;
  const school=primary&&input.serviceKind==='counseling'&&client.organization_type==='school';
  const previous=school?assignments.filter(row=>Number(row.provider_user_id)===oldProviderId):[];
  const days=input.day==='keep'?[...new Set((previous.length?previous.map(row=>row.service_day):[client.service_day]).map(day=>day||null))]
    :[input.day==='Unknown'?null:input.day];
  const {clientIds,...scope}=input;
  const token=createHash('sha256').update(JSON.stringify({input:scope,clientId:client.id,userId,...current})).digest('hex');
  return {client,service,assignments,oldProviderId,previous,school,primary,days,token,
    unchanged:oldProviderId===input.providerId&&(input.day==='keep'||days.length===1&&days[0]===(client.service_day||null))};
}
async function validate(db,input,prepared,deps){
  const {client,oldProviderId,school,days,assignments,unchanged}=prepared;
  await deps.eligible({clientId:client.id,providerUserId:input.providerId,agencyId:input.agencyId},db);
  await deps.offers(input.agencyId,input.providerId,input.serviceKind,db);
  if(unchanged)return;
  await deps.coverage(client.id,input.providerId,{db});
  if(oldProviderId!==input.providerId){
    const [ended]=await db.execute('SELECT id FROM client_service_enrollments WHERE client_id=? AND agency_id=? AND service_kind=? AND provider_user_id=? AND is_active=0 LIMIT 1',[client.id,input.agencyId,input.serviceKind,input.providerId]);
    if(ended.length)throw fail('This provider has a former service for this client. Review and explicitly reactivate it in the client’s profile.');
  }
  if(oldProviderId&&oldProviderId!==input.providerId){
    const [future]=await db.execute(`SELECT a.id,a.business_type AS businessType FROM appointments a
      JOIN appointment_participants p ON p.appointment_id=a.id AND p.client_id=?
      WHERE a.agency_id=? AND a.provider_user_id=? AND a.start_at>UTC_TIMESTAMP()
        AND a.status IN ('scheduled','confirmed','client_confirmed','in_progress','reschedule_requested','cancellation_requested')`,[client.id,input.agencyId,oldProviderId]);
    if(future.some(row=>appointmentServiceKind(row)===input.serviceKind))throw fail('This client has upcoming appointments with the current provider. Transfer or resolve those appointments in scheduling before replacing the service provider.');
  }
  if(school)for(const day of days){
    if(!day||assignments.some(row=>Number(row.provider_user_id)===input.providerId&&(row.service_day||null)===day))continue;
    const [[available]]=await db.execute('SELECT slots_available FROM provider_school_assignments WHERE provider_user_id=? AND school_organization_id=? AND day_of_week=? AND is_active=1',[input.providerId,client.organization_id,day]);
    if(!available)throw fail(`The provider is not scheduled at this school on ${day}.`);
    if(clientStatusConsumesProviderSlot(client.client_status_key)&&Number(available.slots_available)<1)throw fail(`No provider capacity is available at this school on ${day}.`);
  }
}
export async function previewBulkClientProviderAssignment(user,body,overrides={}){
  const deps={...defaults,...overrides},input=bulkProviderInput(body);await authorize(user,input,deps);
  const items=[];
  for(const clientId of input.clientIds){
    try{const prepared=plan(input,await state(deps.db,input,clientId),user.id);await validate(deps.db,input,prepared,deps);
      items.push({clientId,status:prepared.unchanged?'unchanged':'ready',previewToken:prepared.token,previousProviderId:prepared.oldProviderId||null,days:prepared.days});
    }catch(error){items.push({clientId,status:'blocked',message:error.status&&error.status<500?error.message:'This client could not be checked. Refresh and retry.'});}
  }
  return {items};
}
async function assignOne(user,input,item,deps){
  return deps.lock(item.clientId,async()=>{
    const db=await deps.db.getConnection();
    try{
      await db.beginTransaction();
      const prepared=plan(input,await state(db,input,item.clientId,true),user.id);
      if(prepared.token!==item.previewToken)throw fail('This client’s assignments changed. Review this client again before applying.');
      await validate(db,input,prepared,deps);
      if(prepared.unchanged){await db.commit();return {clientId:item.clientId,status:'unchanged'};}
      const {client,service,oldProviderId,previous,days,school,primary,assignments}=prepared;
      if(school&&clientStatusConsumesProviderSlot(client.client_status_key)){
        for(const day of days){
          if(!day||assignments.some(row=>Number(row.provider_user_id)===input.providerId&&(row.service_day||null)===day))continue;
          const result=await deps.slots(db,{providerUserId:input.providerId,schoolId:client.organization_id,dayOfWeek:day,delta:-1});if(!result.ok)throw fail(result.reason);
        }
        const oldDays=[...new Set((previous.length?previous.map(row=>row.service_day):oldProviderId?[client.service_day]:[]).filter(Boolean))];
        for(const day of oldDays)if(oldProviderId!==input.providerId||!days.includes(day)){
          const result=await deps.slots(db,{providerUserId:oldProviderId,schoolId:client.organization_id,dayOfWeek:day,delta:1});if(!result.ok&&!String(result.reason).toLowerCase().includes('not scheduled'))throw fail(result.reason);
        }
      }
      if(service&&oldProviderId!==input.providerId&&Number(service.provider_user_id)>0){
        await db.execute(`INSERT INTO client_service_provider_history(service_enrollment_id,client_id,agency_id,provider_user_id,label,service_status,closure_reason,client_end_reason,recorded_at,ended_at)
          SELECT id,client_id,agency_id,provider_user_id,label,service_status,'provider_transition','Provider assignment changed by agency staff',created_at,UTC_TIMESTAMP() FROM client_service_enrollments WHERE id=?`,[service.id]);
        await db.execute("UPDATE client_service_enrollments SET is_active=0,service_status='discontinued',closure_reason='provider_transition',client_end_reason='Services with this provider have ended.',ended_at=UTC_TIMESTAMP(),updated_by_user_id=? WHERE id=?",[user.id,service.id]);
      }
      await deps.save({clientId:client.id,agencyId:input.agencyId,userId:user.id,input:{serviceKind:input.serviceKind,providerUserId:input.providerId,
        organizationId:Number(service?.organization_id)||(school?Number(client.organization_id):0),label:service?.label||input.serviceKind,
        ...(service&&(!Number(service.provider_user_id)||oldProviderId===input.providerId)?{serviceId:Number(service.id)}:{})}},db);
      if(school){
        await db.execute('UPDATE client_provider_assignments SET is_active=0,is_primary=0,updated_by_user_id=? WHERE client_id=? AND organization_id=? AND provider_user_id=? AND is_active=1',[user.id,client.id,client.organization_id,oldProviderId]);
        for(const day of days)await db.execute(`INSERT INTO client_provider_assignments(client_id,organization_id,provider_user_id,service_day,is_active,is_primary,created_by_user_id,updated_by_user_id)
          VALUES(?,?,?,?,1,1,?,?) ON DUPLICATE KEY UPDATE is_active=1,is_primary=1,updated_by_user_id=VALUES(updated_by_user_id)`,[client.id,client.organization_id,input.providerId,day,user.id,user.id]);
      }
      if(primary){
        const nextDay=days.includes(client.service_day)?client.service_day:days[0]||null;
        await db.execute('UPDATE clients SET provider_id=?,service_day=?,updated_by_user_id=? WHERE id=? AND agency_id=?',[input.providerId,nextDay,user.id,client.id,input.agencyId]);
        await deps.sync(db,{clientId:client.id,userId:user.id,forceLegacy:school,assignmentSchoolId:school?client.organization_id:null});
      }
      await db.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
        VALUES(?,?,'provider_id',?,?,'Reviewed bulk provider assignment; existing appointments unchanged')`,[client.id,user.id,oldProviderId?String(oldProviderId):null,String(input.providerId)]);
      await db.commit();return {clientId:client.id,status:'updated'};
    }catch(error){await db.rollback();throw error;}finally{db.release();}
  });
}
export async function applyBulkClientProviderAssignment(user,body,overrides={}){
  const deps={...defaults,...overrides},input=bulkProviderInput(body);await authorize(user,input,deps);
  const reviewed=new Map((Array.isArray(body.items)?body.items:[]).map(item=>[Number(item.clientId),item.previewToken]));
  if(body.confirm!==true||input.clientIds.some(id=>typeof reviewed.get(id)!=='string'||!/^[a-f0-9]{64}$/.test(reviewed.get(id))))throw fail('Review and confirm every selected provider assignment first.',400);
  const items=[];
  for(const clientId of input.clientIds){try{items.push(await assignOne(user,input,{clientId,previewToken:reviewed.get(clientId)},deps));}
    catch(error){items.push({clientId,status:'failed',message:error.status&&error.status<500?error.message:'This assignment did not complete. Refresh this client and retry.'});}}
  return {items,updated:items.filter(row=>row.status==='updated').length,unchanged:items.filter(row=>row.status==='unchanged').length,failed:items.filter(row=>row.status==='failed').length};
}
