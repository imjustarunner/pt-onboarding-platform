import clinicalPool from '../config/clinicalDatabase.js';
import pool from '../config/database.js';
import {treatmentPlanDate} from '../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';

const fail=(message,status=409)=>Object.assign(new Error(message),{status});
export async function agencyPlanToday(agencyId,db=pool){
 const [[agency]]=await db.execute('SELECT timezone FROM agencies WHERE id=?',[agencyId]);
 let timeZone=agency?.timezone||'America/Denver';try{new Intl.DateTimeFormat('en-CA',{timeZone});}catch{timeZone='America/Denver';}
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
 return `${parts.year}-${parts.month}-${parts.day}`;
}
const published=plan=>['active','final','finalized','signed','approved'].includes(String(plan.status).toLowerCase()) || (plan.status==='superseded' && Number(plan.was_active)===1);
export async function providerDocumentationPlans({agencyId,clientId,providerUserId,dateOfService,plans},db=clinicalPool){
 if(!Number(providerUserId))return plans;
 const date=treatmentPlanDate(dateOfService)||await agencyPlanToday(agencyId);
 const [rows]=await db.execute(`SELECT treatment_plan_id FROM clinical_provider_treatment_plan_assignments
  WHERE agency_id=? AND client_id=? AND provider_user_id=? AND effective_from<=?
   AND (effective_to IS NULL OR effective_to>?) ORDER BY effective_from DESC,id DESC LIMIT 1`,[agencyId,clientId,providerUserId,date,date]);
 const selected=Number(rows[0]?.treatment_plan_id);
 const assigned=selected && plans.find(plan=>Number(plan.id)===selected && published(plan));
 if(assigned)return [assigned.status==='superseded'?{...assigned,documentationDefault:true}:assigned];
 // An active chart plan is shared care context. Draft authorship still controls editing.
 return plans.filter(plan=>['active','final','finalized','signed','approved'].includes(String(plan.status).toLowerCase()) || Number(plan.created_by_user_id)===Number(providerUserId));
}
export async function listAssignedCareProviders({agencyId,clientId},db=pool){
 const [rows]=await db.execute(`SELECT DISTINCT u.id,CONCAT_WS(' ',u.first_name,u.last_name) AS name
  FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND ua.is_active=1
  WHERE u.is_active=1 AND (EXISTS(SELECT 1 FROM client_service_enrollments s WHERE s.client_id=? AND s.agency_id=? AND s.provider_user_id=u.id AND s.is_active=1 AND s.service_kind='counseling')
   OR EXISTS(SELECT 1 FROM client_provider_assignments p JOIN agencies school ON school.id=p.organization_id JOIN agency_schools a ON a.school_organization_id=school.id AND a.agency_id=ua.agency_id AND a.is_active=1 WHERE p.client_id=? AND p.provider_user_id=u.id AND p.is_active=1)
   OR EXISTS(SELECT 1 FROM clients c WHERE c.id=? AND c.agency_id=ua.agency_id AND c.provider_id=u.id)) ORDER BY name,u.id`,[agencyId,clientId,agencyId,clientId,clientId]);
 return rows;
}
export async function assignProviderTreatmentPlan({agencyId,clientId,providerUserId,planId,actorUserId},{database=clinicalPool,providers=listAssignedCareProviders,today=agencyPlanToday}={}){
 if(![agencyId,clientId,providerUserId,actorUserId].every(id=>Number.isSafeInteger(Number(id))&&Number(id)>0)
   ||planId!==null&&(!Number.isSafeInteger(Number(planId))||Number(planId)<1))throw fail('Choose an assigned provider and treatment plan.',400);
 if(!(await providers({agencyId,clientId})).some(row=>Number(row.id)===Number(providerUserId)))throw fail('Choose a provider actively assigned to this client.',403);
 const date=await today(agencyId),db=await database.getConnection();
 try{
  await db.beginTransaction();
  const [plans]=await db.execute('SELECT id,status,was_active FROM clinical_treatment_plans WHERE agency_id=? AND client_id=? ORDER BY id FOR UPDATE',[agencyId,clientId]);
  if(planId!==null&&!plans.some(row=>Number(row.id)===Number(planId)&&published(row)))throw fail('Choose a previously published or active approved plan from this client’s chart.');
  await db.execute('UPDATE clinical_provider_treatment_plan_assignments SET effective_to=? WHERE agency_id=? AND client_id=? AND provider_user_id=? AND effective_to IS NULL',[date,agencyId,clientId,providerUserId]);
  await db.execute(`INSERT INTO clinical_provider_treatment_plan_assignments(agency_id,client_id,provider_user_id,treatment_plan_id,effective_from,assigned_by_user_id)
   VALUES(?,?,?,?,?,?)`,[agencyId,clientId,providerUserId,planId,date,actorUserId]);
  await db.commit();return {ok:true,providerUserId,planId};
 }catch(error){await db.rollback();throw error;}finally{db.release();}
}
