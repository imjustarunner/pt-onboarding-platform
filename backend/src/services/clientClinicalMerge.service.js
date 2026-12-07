import {createHash} from 'node:crypto';
import { captureDraftMutation, clinicalDraftHistoryEnabled } from './clinicalDraftHistory.service.js';
export const clinicalTables = Object.freeze({
  clinical_sessions:'Encounters', clinical_notes:'Clinical notes', clinical_treatment_plans:'Treatment plans',
  clinical_provider_treatment_plan_assignments:'Provider documentation plan history',
  clinical_diagnoses:'Diagnoses', clinical_treatment_objective_ratings:'Objective ratings', clinical_claims:'Claims',
  clinical_documents:'Clinical documents', clinical_note_addenda:'Note addenda',
  client_outcome_measure_responses:'Outcome measures', clinical_form_records:'Safety plans / clinical forms',
  note_aid_planned_services:'Planned claims', clinical_diagnosis_reviews:'Diagnosis review history',
  clinical_diagnostic_criteria_reviews:'Diagnostic criteria reviews', clinical_form_assignment_batches:'Form assignments',
  clinical_document_request_items:'Document request items',clinical_document_requests:'Document requests',
  clinical_treatment_goal_progress_events:'Goal progress history', clinical_confidential_entries:'Confidential entries'
});
export async function mergeClinicalInventory(db, ids, {lock=false}={}) {
  const [columns] = await db.execute("SELECT TABLE_NAME AS tableName FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND COLUMN_NAME IN ('client_id','anchor_client_id')");
  const available = new Set(columns.map(row=>row.tableName));
  const records=[];
  for(const [table,label] of Object.entries(clinicalTables)) {
    if(!available.has(table)) continue;
    const column=table==='clinical_document_requests'?'anchor_client_id':'client_id';
    const [rows]=await db.execute(`SELECT ${column} AS client_id FROM ${table} WHERE ${column} IN (${ids.map(()=>'?')})${lock?' FOR UPDATE':''}`, ids);
    records.push({table,column,label,counts:ids.map(clientId=>({clientId:Number(clientId),count:rows.filter(row=>Number(row.client_id)===Number(clientId)).length}))});
  }
  const [plans] = available.has('clinical_treatment_plans') ? await db.execute(`SELECT id,client_id,agency_id,status,created_at,created_by_user_id,title FROM clinical_treatment_plans WHERE client_id IN (${ids.map(()=>'?')}) ORDER BY id${lock?' FOR UPDATE':''}`,ids) : [[]];
  const [providerDefaults]=available.has('clinical_provider_treatment_plan_assignments')?await db.execute(`SELECT * FROM clinical_provider_treatment_plan_assignments WHERE client_id IN (${ids.map(()=>'?')}) ORDER BY id${lock?' FOR UPDATE':''}`,ids):[[]];
  return {records,plans,providerDefaults,currentPlan:newestActiveMergePlan(plans),currentPlans:currentMergePlansByAuthor(plans)};
}
export function newestActiveMergePlan(plans) {
  return plans.filter(plan=>['active','final','finalized'].includes(String(plan.status).toLowerCase()))
    .sort((a,b)=>String(b.created_at instanceof Date?b.created_at.toISOString():b.created_at).localeCompare(String(a.created_at instanceof Date?a.created_at.toISOString():a.created_at))||Number(b.id)-Number(a.id))[0] || null;
}
export function currentMergePlansByAuthor(plans) {
  const groups=new Map();
  for(const plan of plans){const key=String(plan.agency_id)+':'+String(plan.created_by_user_id??'unassigned');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(plan);}
  return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,rows])=>newestActiveMergePlan(rows)).filter(Boolean);
}
export function clinicalMergeFingerprint(inventory) {
  return createHash('sha256').update(JSON.stringify({plans:inventory.plans,providerDefaults:inventory.providerDefaults||[]})).digest('hex');
}
function assertProviderDefaultRetention(inventory,currentPlans) {
  const rows=inventory.providerDefaults||[],currentIds=new Set(currentPlans.map(p=>Number(p.id)));
  const date=value=>value instanceof Date?value.toISOString().slice(0,10):String(value||'').slice(0,10);
  for(const row of rows){
    if(row.effective_to===null&&row.treatment_plan_id!==null&&!currentIds.has(Number(row.treatment_plan_id)))throw Object.assign(new Error('An active provider documentation default refers to a plan that this merge would supersede. Review that default before merging.'),{status:409});
  }
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    const a=rows[i],b=rows[j];
    if(Number(a.client_id)===Number(b.client_id)||Number(a.agency_id)!==Number(b.agency_id)||Number(a.provider_user_id)!==Number(b.provider_user_id))continue;
    if(a.treatment_plan_id===b.treatment_plan_id)continue;
    const fromA=date(a.effective_from),fromB=date(b.effective_from),toA=a.effective_to?date(a.effective_to):'9999-12-31',toB=b.effective_to?date(b.effective_to):'9999-12-31';
    if(fromA<toA&&fromB<toB&&fromA<toB&&fromB<toA)throw Object.assign(new Error('The charts have overlapping provider treatment-plan defaults. Keep the charts separate or review those assignments before merging.'),{status:409});
  }
}
export async function moveClinicalMergeRecords(db, keepId, sourceIds, inventory) {
  const currentPlans=inventory.currentPlans||(inventory.currentPlan?[inventory.currentPlan]:[]);
  assertProviderDefaultRetention(inventory,currentPlans);
  for(const {table,column='client_id'} of inventory.records) {
    // Each author's newest approved plan remains current; drafts cannot displace it.
    if(table==='clinical_treatment_plans' && currentPlans.length) {
      await db.execute(`UPDATE clinical_treatment_plans SET status='superseded',updated_at=CURRENT_TIMESTAMP
        WHERE client_id IN (${[keepId,...sourceIds].map(()=>'?')}) AND status IN ('active','final','finalized') AND id NOT IN (${currentPlans.map(()=>'?')})`,[keepId,...sourceIds,...currentPlans.map(p=>p.id)]);
    }
    for(const sourceId of sourceIds) await db.execute(`UPDATE ${table} SET ${column}=? WHERE ${column}=?`,[keepId,sourceId]);
  }
}
export async function preserveMergeProviders(db,keepId,sourceIds,actorUserId) {
  const ids=[keepId,...sourceIds];
  // Legacy primary assignments must become explicit before sources are archived.
  await db.execute(`INSERT INTO client_provider_assignments
    (client_id,organization_id,provider_user_id,service_day,is_active,is_primary,created_by_user_id,updated_by_user_id)
    SELECT c.id,c.organization_id,c.provider_id,c.service_day,1,1,?,? FROM clients c
    WHERE c.id IN (${ids.map(()=>'?')}) AND c.provider_id IS NOT NULL AND c.organization_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM client_provider_assignments p WHERE p.client_id=c.id AND p.organization_id=c.organization_id AND p.provider_user_id=c.provider_id)`,[actorUserId,actorUserId,...ids]);
  const [rows]=await db.execute(`SELECT * FROM client_provider_assignments WHERE client_id IN (${ids.map(()=>'?')}) ORDER BY id FOR UPDATE`,ids);
  const target=rows.filter(row=>Number(row.client_id)===Number(keepId));
  for(const row of rows.filter(row=>Number(row.client_id)!==Number(keepId))) {
    const prior=target.find(other=>Number(other.organization_id)===Number(row.organization_id)&&Number(other.provider_user_id)===Number(row.provider_user_id)&&(other.service_day||null)===(row.service_day||null));
    if(prior) {
      await db.execute('UPDATE client_provider_assignments SET is_active=?,updated_by_user_id=? WHERE id=?',[Number(prior.is_active)||Number(row.is_active)?1:0,actorUserId,prior.id]);
      await db.execute('UPDATE client_provider_assignments SET is_active=0,updated_by_user_id=? WHERE id=?',[actorUserId,row.id]);
    } else {
      await db.execute('UPDATE client_provider_assignments SET client_id=?,updated_by_user_id=? WHERE id=?',[keepId,actorUserId,row.id]);
      target.push({...row,client_id:keepId});
    }
  }
}

export const mainMergeTables = Object.freeze({
 client_notes:'Chart comments',note_aid_work_queue_items:'Documentation queue',clinical_note_drafts:'Note drafts',client_intake_note_drafts:'Intake note drafts',
 appointments:'Appointments',appointment_participants:'Appointment links',office_event_clients:'Office participant links',office_events:'Office session links',provider_schedule_events:'Calendar links',
 treatment_plan_ack_links:'Treatment plan acknowledgments',client_service_provider_history:'Service/provider history',client_service_return_requests:'Service return requests',
 client_service_assignments:'Service referrals',chat_threads:'Secure conversations'
});
export async function mainMergeInventory(db,ids,{lock=false}={}) {
 const [columns]=await db.execute("SELECT TABLE_NAME AS tableName FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND COLUMN_NAME='client_id'");
 const available=new Set(columns.map(row=>row.tableName));const records=[];
 for(const [table,label] of Object.entries(mainMergeTables)) {
  if(!available.has(table))continue;
  const [rows]=await db.execute(`SELECT client_id FROM ${table} WHERE client_id IN (${ids.map(()=>'?')})${lock?' FOR UPDATE':''}`,ids);
  records.push({table,label,counts:ids.map(clientId=>({clientId:Number(clientId),count:rows.filter(row=>Number(row.client_id)===Number(clientId)).length}))});
 }
 return records;
}
export async function moveMainClientRecords(db,keepId,sourceId,inventory,{actorUserId=null}={}) {
 for(const {table} of inventory) {
  if(table==='clinical_note_drafts' && clinicalDraftHistoryEnabled()) {
   const [drafts]=await db.execute('SELECT * FROM clinical_note_drafts WHERE client_id=? FOR UPDATE',[sourceId]);
   for(const draft of drafts)await captureDraftMutation(db,draft,()=>db.execute('UPDATE clinical_note_drafts SET client_id=? WHERE id=?',[keepId,draft.id]),
    {eventType:'client_reassigned',actorUserId});
  } else await db.execute(`UPDATE ${table} SET client_id=? WHERE client_id=?`,[keepId,sourceId]);
 }
}
export async function preserveMergeAgencyAssignments(db,keepId,sourceId) {
 await db.execute(`INSERT INTO client_agency_assignments(client_id,agency_id,is_primary,is_active)
  SELECT ?,src.agency_id,0,src.is_active FROM client_agency_assignments src WHERE src.client_id=?
  ON DUPLICATE KEY UPDATE is_active=GREATEST(client_agency_assignments.is_active,VALUES(is_active))`,[keepId,sourceId]);
}
export async function preserveMergeServices(db,keepId,sourceId,{preferredClientId=null,actorUserId=null}={}) {
 const [rows]=await db.execute('SELECT * FROM client_service_enrollments WHERE client_id IN (?,?) ORDER BY id FOR UPDATE',[keepId,sourceId]);
 for(const row of rows.filter(r=>Number(r.client_id)===Number(sourceId))) {
  const existing=rows.find(r=>Number(r.client_id)===Number(keepId)&&Number(r.agency_id)===Number(row.agency_id)&&r.service_kind===row.service_kind&&Number(r.provider_user_id)===Number(row.provider_user_id)&&Number(r.organization_id)===Number(row.organization_id));
  if(!existing){await db.execute('UPDATE client_service_enrollments SET client_id=? WHERE id=?',[keepId,row.id]);continue;}
  // Different service policies/statuses cannot be silently selected by a demographic merge.
  const ignored=new Set(['id','client_id','created_by_user_id','updated_by_user_id','created_at','updated_at']);
  const normalized=r=>JSON.stringify(Object.entries(r).filter(([key])=>!ignored.has(key)).sort(([a],[b])=>a.localeCompare(b)));
  if(preferredClientId){
    const chosen=Number(row.client_id)===Number(preferredClientId)?row:existing;
    await db.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
      VALUES (?,?,'school_service_merge',?,?,?)`,[keepId,actorUserId,JSON.stringify([existing,row]),JSON.stringify({enrollmentId:existing.id,careSourceId:Number(preferredClientId),chosenSourceId:Number(chosen.client_id)}),
      'Reviewed school merge: overlapping service enrollment retains the older school care settings; source enrollment and original references recorded.']);
    const fields=Object.keys(chosen).filter(key=>!ignored.has(key)&&!['agency_id','service_kind','provider_user_id','organization_id'].includes(key));
    if(fields.length)await db.execute(`UPDATE client_service_enrollments SET ${fields.map(key=>`${key}=?`).join(',')},updated_by_user_id=? WHERE id=?`,[...fields.map(key=>chosen[key]),actorUserId,existing.id]);
  }else if(normalized(existing)!==normalized(row))throw Object.assign(new Error('Matching service enrollments have different settings or statuses. Review those services before merging.'),{status:409});
  await db.execute(`UPDATE appointments SET learning_context_json=JSON_SET(learning_context_json,'$.serviceEnrollmentId',?)
   WHERE JSON_EXTRACT(learning_context_json,'$.serviceEnrollmentId')=?`,[existing.id,row.id]);
  const [references]=await db.execute("SELECT TABLE_NAME AS tableName FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND COLUMN_NAME='service_enrollment_id'");
  // School episode history keeps its original enrollment identity. Collapsing
  // two episodes onto one ID can collide on an equal end date and lose evidence.
  const mutableReferences=preferredClientId?['chat_threads','client_service_return_requests']:['chat_threads','client_service_return_requests','client_service_provider_history'];
  for(const {tableName} of references.filter(row=>mutableReferences.includes(row.tableName))){await db.execute(`UPDATE ${tableName} SET service_enrollment_id=? WHERE service_enrollment_id=?`,[existing.id,row.id]);}
  await db.execute('UPDATE client_service_enrollments SET is_active=0 WHERE id=?',[row.id]);
 }
}
