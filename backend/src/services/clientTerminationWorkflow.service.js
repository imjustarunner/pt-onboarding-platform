import clinicalPool from '../config/clinicalDatabase.js';
import {parseNoteSections} from './clinicalNoteSections.service.js';
import pool from '../config/database.js';
import Client from '../models/Client.model.js';
import NoteAidWorkQueueItem from '../models/NoteAidWorkQueueItem.model.js';
import { maybeEncryptNotePayload as encrypt, maybeDecryptNotePayload as decrypt } from './clinicalNoteCrypto.service.js';
import { withClientSchedulingLock } from './clientSchedulingGuard.service.js';
import { processClientScheduleTermination } from './clientScheduleTermination.service.js';
import { adjustProviderSlots } from './providerSlots.service.js';
import { assertExchangeEssentials } from '../../../frontend/src/navigation/clientExchangeEssentials.js';
import { listClientTerminationProviders } from './clientTerminationDetails.service.js';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const staffRoles=new Set(['admin','support','staff','super_admin','clinical_practice_assistant']);
export const terminationStaff=actor=>staffRoles.has(String(actor?.role||'').toLowerCase());
const json=value=>typeof value==='string'?JSON.parse(value):value;
const text=(value,max,label)=>{const s=String(value||'').trim();if(s.length>max)throw fail(`${label} must be ${max} characters or fewer.`);return s;};
export function validateTerminationTransition(input) {
  if(!/^[a-f0-9-]{36}$/i.test(String(input.requestKey||'')))throw fail('Reopen termination and try again.');
  if(!['end_care','school','office_exchange','office_provider'].includes(input.destination))throw fail('Choose where services will continue, or end care.');
  const reason=text(input.reason,2000,'Reason');if(!reason)throw fail('Enter the reason for ending this provider’s care.');
  const providerId=Number(input.providerId);if(!Number.isSafeInteger(providerId)||providerId<=0)throw fail('Choose the outgoing provider.');
  const targetProviderId=Number(input.targetProviderId)||null;
  if(input.destination==='office_provider'&&(!Number.isSafeInteger(targetProviderId)||targetProviderId<=0||targetProviderId===providerId))throw fail('Choose a different provider for the referral.');
  const transferNote=text(input.transferNote,4000,'Transfer note');
  const noteRequired=input.noteRequired!==false;
  const noteExemption=text(input.noteExemption,2000,'Documentation reason');
  if(!noteRequired&&!noteExemption)throw fail('Explain why a termination note is not required.');
  const preferences=input.preferences||{};
  if(input.destination.startsWith('office_')) {
    assertExchangeEssentials({preferences,presentingProblems:preferences.concerns});
    text(preferences.availability,1000,'Availability');
  }
  if(input.confirmed!==true)throw fail('Review and confirm this termination or transfer.');
  return {providerId,targetProviderId,reason,destination:input.destination,transferNote,noteRequired,noteExemption,preferences};
}

export async function terminationWorkflowContext(client,{database=pool,clinicalDatabase=clinicalPool}={}) {
  // Queue keys are opaque identifiers copied unchanged into the workflow.
  // Compare bytes without requiring the two legacy text collations to agree;
  // keep the indexed queue column and every provider/client/agency bound intact.
  const [providers,[school],[workflows],[assigned],[legacyTasks],[legacyNotes]]=await Promise.all([
    listClientTerminationProviders(client,database),
    database.execute('SELECT id,name,organization_type FROM agencies WHERE id=?',[client.organization_id||0]),
    database.execute(`SELECT w.*,q.draft_id,q.clinical_note_id AS queue_note_id,q.status AS note_status FROM client_termination_workflows w
      LEFT JOIN note_aid_work_queue_items q ON q.client_key=CAST(w.work_queue_key AS BINARY) AND q.user_id=w.provider_user_id
      WHERE w.client_id=? AND w.agency_id=? ORDER BY w.id DESC LIMIT 30`,[client.id,client.agency_id]),
    database.execute(`SELECT provider_user_id FROM client_provider_assignments WHERE client_id=? AND is_active=1 UNION SELECT provider_user_id FROM client_service_enrollments WHERE client_id=? AND agency_id=? AND is_active=1`,[client.id,client.id,client.agency_id]),
    database.execute(`SELECT user_id,client_key,clinical_note_id,status FROM note_aid_work_queue_items WHERE client_id=? AND agency_id=? AND note_kind='termination' AND client_key NOT LIKE 'termination_workflow_%' ORDER BY id DESC LIMIT 30`,[client.id,client.agency_id]),
    clinicalDatabase.execute(`SELECT id,created_by_user_id,created_at FROM clinical_notes WHERE client_id=? AND agency_id=? AND note_type='TERMINATION' AND is_deleted=0
      AND (provider_signed_at IS NOT NULL OR (content_review_source='provider_review' AND JSON_EXTRACT(content_review_json,'$.reviewedAt') IS NOT NULL AND CAST(JSON_UNQUOTE(JSON_EXTRACT(content_review_json,'$.reviewedByUserId')) AS UNSIGNED)=created_by_user_id)) ORDER BY id DESC LIMIT 30`,[client.id,client.agency_id])
  ]);
  const assignedIds=new Set([Number(client.provider_id),...assigned.map(a=>Number(a.provider_user_id))]);
  return {legacyTasks:legacyTasks.filter(q=>!workflows.some(w=>w.work_queue_key===q.client_key)).map(q=>({providerId:Number(q.user_id),workQueueKey:q.client_key,noteId:Number(q.clinical_note_id)||null,status:q.status})),legacyNotes:legacyNotes.filter(n=>!workflows.some(w=>Number(w.clinical_note_id||w.queue_note_id)===Number(n.id))).map(n=>({noteId:Number(n.id),providerId:Number(n.created_by_user_id),createdAt:n.created_at})),providers:providers.map(p=>({...p,assigned:assignedIds.has(Number(p.id))})),school:school[0]?.organization_type==='school'?school[0]:null,
    workflows:workflows.map(w=>({id:Number(w.id),requestKey:w.request_key,providerId:Number(w.provider_user_id),destination:w.destination,
      reason:decrypt(w.reason_enc),transferNote:decrypt(w.transfer_note_enc),schedule:json(w.schedule_snapshot_json),
      createdAt:w.created_at,completedAt:w.completed_at,noteRequired:!!w.note_required,noteStatus:w.note_status||'not_started',
      workQueueKey:w.work_queue_key,noteId:Number(w.clinical_note_id||w.queue_note_id)||null,draftId:Number(w.draft_id)||null,
      referralPending:!!w.referral_pending,exchangeListingId:Number(w.exchange_listing_id)||null,preferences:JSON.parse(decrypt(w.exchange_preferences_json)||'{}'),targetProviderId:Number(w.target_provider_user_id)||null,
      scheduleJobId:Number(w.schedule_job_id)||null}))};
}

// Durable, provider-scoped initiation. The existing scheduling worker handles
// canonical appointments, recurring plans, room restoration and clinical copies.
export async function initiateClientTermination({client,actor,input},{database=pool,lock=withClientSchedulingLock,processJob=processClientScheduleTermination,createReferral}={}) {
  const values=validateTerminationTransition(input);
  let workflow;
  await lock([client.id],async()=>{
    const db=await database.getConnection();
    try {
      await db.beginTransaction();
      const [[current]]=await db.execute('SELECT * FROM clients WHERE id=? AND agency_id=? FOR UPDATE',[client.id,client.agency_id]);
      if(!current)throw fail('Client not found.',404);
      const [[existing]]=await db.execute('SELECT * FROM client_termination_workflows WHERE agency_id=? AND request_key=?',[client.agency_id,input.requestKey]);
      if(existing){if(Number(existing.client_id)!==Number(client.id)||Number(existing.initiated_by_user_id)!==Number(actor.id))throw fail('This request belongs to another termination.',409);workflow=existing;await db.commit();return;}
      if(['ARCHIVED','DECLINED','TERMINATED','INACTIVE'].includes(String(current.status).toUpperCase()))throw fail('Reopen enrollment before starting another provider transition.',409);
      const [services]=await db.execute('SELECT * FROM client_service_enrollments WHERE client_id=? AND is_active=1 FOR UPDATE',[client.id]);
      const [assignments]=await db.execute('SELECT * FROM client_provider_assignments WHERE client_id=? AND is_active=1 FOR UPDATE',[client.id]);
      const assigned=Number(current.provider_id)===values.providerId||assignments.some(a=>Number(a.provider_user_id)===values.providerId)
        ||services.some(s=>Number(s.agency_id)===Number(client.agency_id)&&Number(s.provider_user_id)===values.providerId);
      if(!assigned)throw fail('Choose a provider currently assigned to this client.',409);
      if(!terminationStaff(actor)&&Number(actor.id)!==values.providerId)throw fail('Providers can end only their own assignment.',403);
      const providers=await listClientTerminationProviders(client,db);
      if(!providers.some(p=>Number(p.id)===values.providerId))throw fail('Provider is not available in this agency.');
      if(values.noteRequired&&!providers.some(p=>Number(p.id)===values.providerId&&Number(p.is_active)!==0&&!Number(p.is_archived)))throw fail('The outgoing provider is inactive. Support must review the documentation assignment.',409);
      const [[school]]=await db.execute("SELECT id FROM agencies WHERE id=? AND organization_type='school'",[current.organization_id||0]);
      if(values.destination==='school'&&!school)throw fail('This client is not assigned to a school. Choose the office transfer route.');
      const [pending]=await db.execute('SELECT id FROM client_termination_workflows WHERE client_id=? AND agency_id=? AND provider_user_id=? AND completed_at IS NULL LIMIT 1',[client.id,client.agency_id,values.providerId]);
      if(pending.length)throw fail('This provider already has a termination in progress. Open it to continue.',409);
      const schedule=assignments.filter(a=>Number(a.provider_user_id)===values.providerId).map(a=>({organizationId:a.organization_id,day:a.service_day}));
      const [sessions]=await db.execute("SELECT id,start_at,end_at FROM provider_schedule_events WHERE client_id=? AND provider_id=? AND agency_id=? AND status='ACTIVE' ORDER BY ABS(TIMESTAMPDIFF(SECOND,start_at,UTC_TIMESTAMP())) LIMIT 12",[client.id,values.providerId,client.agency_id]);
      const [insert]=await db.execute(`INSERT INTO client_termination_workflows
        (request_key,client_id,agency_id,provider_user_id,initiated_by_user_id,destination,reason_enc,transfer_note_enc,schedule_snapshot_json,exchange_preferences_json,target_provider_user_id,referral_pending,note_required,note_exemption_enc)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[input.requestKey,client.id,client.agency_id,values.providerId,actor.id,values.destination,encrypt(values.reason),encrypt(values.transferNote),JSON.stringify({assignments:schedule,sessions}),encrypt(JSON.stringify(values.preferences)),values.targetProviderId,values.destination.startsWith('office_')?1:0,values.noteRequired?1:0,encrypt(values.noteExemption)]);
      const [[existingTask]]=values.noteRequired ? await db.execute(`SELECT client_key FROM note_aid_work_queue_items WHERE client_id=? AND agency_id=? AND user_id=?
        AND note_kind='termination' AND status IN ('not_started','started','completed') AND client_key NOT LIKE 'termination_workflow_%'
        AND (? IS NULL OR date_of_service>=DATE(?)) ORDER BY id DESC LIMIT 1`,[client.id,client.agency_id,values.providerId,current.enrollment_reopened_at||null,current.enrollment_reopened_at||null]) : [[]];
      const key=values.noteRequired?(existingTask?.client_key || `termination_workflow_${insert.insertId}`):null;
      if(key&&!existingTask)await NoteAidWorkQueueItem.createIfMissingForUser(values.providerId,{id:key,clientId:Number(client.id),agencyId:Number(client.agency_id),noteKind:'termination',action:'Complete provider termination / transfer note',status:'not_started',date:new Date().toISOString().slice(0,10),requestedByUserId:actor.id},{executor:db});
      // End this provider’s agency services, preserving every other provider.
      await db.execute("UPDATE client_service_enrollments SET is_active=0,service_status='discontinued',ended_at=UTC_TIMESTAMP(),updated_by_user_id=?,closure_reason='provider_transition',client_end_reason='Provider transition' WHERE client_id=? AND agency_id=? AND provider_user_id=? AND is_active=1",[actor.id,client.id,client.agency_id,values.providerId]);
      const otherServices=services.filter(s=>!(Number(s.agency_id)===Number(client.agency_id)&&Number(s.provider_user_id)===values.providerId));
      const inCurrentContext=a=>!a.organization_id || [Number(current.organization_id),Number(client.agency_id)].includes(Number(a.organization_id));
      const ending=assignments.filter(a=>Number(a.provider_user_id)===values.providerId && inCurrentContext(a));
      if(ending.length)await db.execute(`UPDATE client_provider_assignments SET is_active=0,is_primary=0,updated_by_user_id=? WHERE client_id=? AND id IN (${ending.map(()=>'?').join(',')}) AND is_active=1`,[actor.id,client.id,...ending.map(a=>a.id)]);
      for(const a of ending)if(a.organization_id&&a.service_day)await adjustProviderSlots(db,{providerUserId:values.providerId,schoolId:a.organization_id,dayOfWeek:a.service_day,delta:0,allowNegative:true});
      const remaining=assignments.filter(a=>!ending.includes(a));
      const continuing=values.destination!=='end_care';
      const stillReceiving=otherServices.length>0||remaining.length>0;
      const nextAssignment=remaining.find(inCurrentContext);
      const nextProvider=nextAssignment?.provider_user_id||otherServices.find(s=>Number(s.agency_id)===Number(client.agency_id)&&Number(s.provider_user_id)>0)?.provider_user_id||null;
      const nextDay=nextAssignment?.service_day||null;
      const nextKey=continuing?'other_transfer':stillReceiving?null:'terminated';
      let statusId=current.client_status_id;
      if(nextKey){const [[status]]=await db.execute('SELECT id FROM client_statuses WHERE agency_id=? AND status_key=? AND is_active=1',[client.agency_id,nextKey]);if(!status)throw fail('The termination / transfer status is not configured.',409);statusId=status.id;}
      let jobId;
      if(!continuing&&!stillReceiving){
        // Uses the established lifecycle review + durable whole-client cleanup.
        const saved=await Client.update(client.id,{client_status_id:statusId,termination_reason:values.reason,termination_note_required:values.noteRequired,termination_note_not_required_reason:values.noteExemption||null,termination_last_provider_id:values.providerId,termination_last_provider_name:providers.filter(p=>Number(p.id)===values.providerId).map(p=>[p.first_name,p.last_name].filter(Boolean).join(' '))[0]||null,terminated_at:new Date(),terminated_by_user_id:actor.id},actor.id,{executor:db,hydrate:false});
        jobId=saved.terminationJobId;
      }else{
        await db.execute('UPDATE clients SET client_status_id=?,provider_id=?,service_day=?,status=?,updated_by_user_id=?,last_activity_at=CURRENT_TIMESTAMP WHERE id=?',[statusId,nextProvider,nextDay,stillReceiving?'ACTIVE':'PENDING_REVIEW',actor.id,client.id]);
      }
      if(!jobId){const [job]=await db.execute('INSERT INTO client_schedule_termination_jobs (client_id,actor_user_id,closure_reason,scope_agency_id,scope_provider_user_id) VALUES (?,?,?,?,?)',[client.id,actor.id,'Provider episode ended',client.agency_id,values.providerId]);jobId=job.insertId;}
      await db.execute('UPDATE client_termination_workflows SET work_queue_key=?,schedule_job_id=?,completed_at=? WHERE id=?',[key,jobId,values.noteRequired?null:new Date(),insert.insertId]);
      await db.execute("INSERT INTO client_status_history (client_id,changed_by_user_id,field_changed,from_value,to_value,note) VALUES (?,?,'provider_transition',?,?,?)",[client.id,actor.id,String(values.providerId),values.destination,`Termination workflow #${insert.insertId}; clinical reason and transfer comments retained in the restricted workflow.`]);
      [[workflow]]=await db.execute('SELECT * FROM client_termination_workflows WHERE id=?',[insert.insertId]);
      await db.commit();
    }catch(error){await db.rollback();throw error;}finally{db.release();}
  },{allowCleanup:true});
  let schedulePending=false;
  try{if(workflow.schedule_job_id)await processJob(workflow.schedule_job_id);}catch{schedulePending=true;}
  if(workflow.referral_pending){
    try {
      const referral=createReferral||(await import('./clientExchange.service.js')).createListing;
      const listing=await referral({agencyId:client.agency_id,clientId:client.id,postedByUserId:actor.id,viewerRole:actor.role,referralKind:'transfer',terminationWorkflowId:workflow.id,targetProviderUserId:workflow.target_provider_user_id,preferences:JSON.parse(decrypt(workflow.exchange_preferences_json)),presentingProblems:JSON.parse(decrypt(workflow.exchange_preferences_json)).concerns,notes:decrypt(workflow.transfer_note_enc)||null});
      await database.execute('UPDATE client_termination_workflows SET exchange_listing_id=?,referral_pending=0 WHERE id=?',[listing.id,workflow.id]);
      workflow.exchange_listing_id=listing.id;workflow.referral_pending=0;
    }catch(error){return {workflowId:Number(workflow.id),schedulePending,referralPending:true,warning: error.status && error.status<500 ? `The transition is saved. Office referral: ${error.message}` : 'The transition is saved. The office referral still needs attention; retry this same action to finish the referral.',workQueueKey:workflow.work_queue_key};}
  }
  return {workflowId:Number(workflow.id),schedulePending,referralPending:false,workQueueKey:workflow.work_queue_key,providerId:Number(workflow.provider_user_id),destination:workflow.destination};
}

// Completing an initiated transfer must never turn continuing school care into
// a discharge. This runs in the signed-outcome transaction and is retry-safe.
export async function completeInitiatedTermination(note,db) {
  const [[workflow]]=await db.execute(`SELECT * FROM client_termination_workflows WHERE client_id=? AND agency_id=? AND provider_user_id=?
    AND note_required=1 AND clinical_note_id IS NULL AND created_at<=? ORDER BY id DESC LIMIT 1 FOR UPDATE`,[note.client_id,note.agency_id,note.created_by_user_id,note.provider_signed_at||new Date()]);
  if(!workflow)return false;
  await db.execute('UPDATE client_termination_workflows SET clinical_note_id=?,completed_at=CURRENT_TIMESTAMP WHERE id=?',[note.id,workflow.id]);
  return true;
}

export async function readTerminationWorkflowNote({clientId,agencyId,workflowId},{database=pool,clinicalDatabase=clinicalPool}={}) {
  const [[workflow]]=await database.execute(`SELECT COALESCE(w.clinical_note_id,q.clinical_note_id) AS note_id FROM client_termination_workflows w
    LEFT JOIN note_aid_work_queue_items q ON q.client_key=CAST(w.work_queue_key AS BINARY) AND q.user_id=w.provider_user_id
    WHERE w.id=? AND w.client_id=? AND w.agency_id=?`,[workflowId,clientId,agencyId]);
  if(!workflow?.note_id)throw fail('The provider has not completed the termination note yet.',409);
  return readCompletedTerminationNote({clientId,agencyId,noteId:workflow.note_id},{database,clinicalDatabase});
}

export async function readCompletedTerminationNote({clientId,agencyId,noteId},{database=pool,clinicalDatabase=clinicalPool}={}) {
  if(!Number.isSafeInteger(Number(noteId))||Number(noteId)<=0)throw fail('Choose a completed termination note.');
  const [[note]]=await clinicalDatabase.execute(`SELECT note_payload,created_by_user_id FROM clinical_notes WHERE id=? AND client_id=? AND agency_id=?
    AND note_type='TERMINATION' AND is_deleted=0 AND (provider_signed_at IS NOT NULL OR (content_review_source='provider_review'
    AND JSON_EXTRACT(content_review_json,'$.reviewedAt') IS NOT NULL AND CAST(JSON_UNQUOTE(JSON_EXTRACT(content_review_json,'$.reviewedByUserId')) AS UNSIGNED)=created_by_user_id))`,[noteId,clientId,agencyId]);
  if(!note)throw fail('The completed termination note is not available.',404);
  const plain=decrypt(note.note_payload);let payload;try{payload=JSON.parse(plain);}catch{payload=null;}
  const [[author]]=await database.execute("SELECT CONCAT_WS(' ',first_name,last_name) AS name FROM users WHERE id=?",[note.created_by_user_id]);
  return {noteId:Number(noteId),authorName:author?.name||'Provider',sections:payload?.sections||parseNoteSections(plain)};
}
