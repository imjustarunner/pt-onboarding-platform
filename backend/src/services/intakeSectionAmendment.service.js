import {isReviewedIntake,reviewedIntakeRequest} from './reviewedIntakeScope.service.js';
import crypto from 'node:crypto';
import { clientPrimaryCoverage } from './clientPrimaryCoverage.service.js';
import { proposeImportedIntakeRepair } from './importedIntakeDiagnosisRepair.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import SupervisorAssignment from '../models/SupervisorAssignment.model.js';
import ClientIntakeNoteDraft from '../models/ClientIntakeNoteDraft.model.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { intakeDraftContext, intakeDraftChartSummary, isImportedIntake, intakeDiagnoses } from './intakeDraftReview.service.js';
import { parseNoteSections } from './clinicalNoteSections.service.js';
import { requireNarrivaClient } from './narrivaAccess.service.js';
import { requireStaffCareEligibility } from './staffCareEligibility.service.js';
import { resolveNoteDocumentationPolicy } from './supervisedBillingPolicy.service.js';
import { isFullyLicensedCredentialText } from '../utils/credentialNormalization.js';
import { assertClinicalSigner } from './clinicalNoteSigningToken.service.js';
import { validateDiagnosisWrite } from './clinicalDiagnosisPolicy.service.js';
import { loadCurrentClinicalDiagnoses } from './currentClinicalDiagnoses.service.js';
import { normalizeTreatmentPlanDiagnoses } from './treatmentPlanPrecedence.service.js';
import { publishPresentingProblem, publishReviewedDiagnoses, touchClinicalContext } from './clientClinicalContext.service.js';

const fail = (message,status=409) => Object.assign(new Error(message),{status});
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const parse = value => { try { return JSON.parse(value); } catch { return null; } };
function sourceSections(row) {
 const saved=parse(maybeDecryptNotePayload(row.note_sections_json_enc));
 if(Array.isArray(saved))return saved.map((row,index)=>({key:String(row.key || row.label || `section_${index+1}`),label:String(row.label || row.key || `Section ${index+1}`),body:String(row.body ?? row.content ?? '')}));
 if(saved && typeof saved==='object')return Object.entries(saved).map(([key,body])=>({key,label:key,body:String(body ?? '')}));
 const body=maybeDecryptNotePayload(row.note_body_enc) || '';
 return body ? [{key:'body',label:'Note',body}] : [];
}
export function applyIntakeAmendments(sections, amendments) {
 const values=sections.map(row=>({...row}));
 for(const amendment of amendments) if(amendment.approved_at) for(const change of amendment.changes || []) {
  const target=values.find(section=>section.key===change.key);
  if(target)target.body=change.after;
 }
 return values;
}
export async function readIntakeAmendments({agencyId,clientId,intakeDraftId,source}, db=clinicalPool) {
 const [rows]=await db.execute(`SELECT a.*,v.approved_at,v.actor_user_id AS approved_by_user_id FROM clinical_intake_amendments a
  LEFT JOIN clinical_intake_amendment_approvals v ON v.amendment_id=a.id
  WHERE a.agency_id=? AND a.client_id=? AND a.intake_draft_id=? ORDER BY a.id`,[agencyId,clientId,intakeDraftId]);
 const amendments=rows.map(row=>({...row,changes:parse(maybeDecryptNotePayload(row.changes_enc)) || []}));
 const original=sourceSections(source),sections=applyIntakeAmendments(original,amendments);
 const diagnosisChange=amendments.filter(a=>a.approved_at).flatMap(a=>a.changes).filter(c=>c.key==='__diagnoses').at(-1);
 const confirmed=intakeDiagnoses(source.confirmed_dx_json);
 const diagnoses=diagnosisChange ? intakeDiagnoses(diagnosisChange.after) : confirmed.length ? confirmed : intakeDiagnoses(source.suggested_dx_json);
 return {sourceHash:hash([source.id,source.note_body_enc,source.note_sections_json_enc,amendments.filter(a=>a.approved_at).map(a=>a.content_hash)]),
  original,sections,diagnoses,amendments:amendments.map(({changes_enc,...row})=>row)};
}
async function sourceFor(user,agencyId,clientId,intakeDraftId) {
 // Only this record's amendment workflow may use the linked clinician's supervision relationship.
 let source;
 const loadSelected = async () => {
  if (source === undefined) source = await ClientIntakeNoteDraft.findForClient({agencyId,clientId,draftId:intakeDraftId}) || null;
  return source;
 };
 await requireNarrivaClient(user,agencyId,clientId,{canReviewSelectedRecord:async () => {
  const selected = await loadSelected();
  const providerId = Number(selected?.provider_user_id);
  if (!providerId || providerId === Number(user.id) || selected.status !== 'final' || intakeDraftContext(selected).removedImport) return false;
  const assignments = await SupervisorAssignment.findBySupervisee(providerId,agencyId);
  return assignments.some(row => row.supervisor_type === 'clinical' && Number(row.agency_id) === Number(agencyId)
   && Number(row.supervisee_id) === providerId && Number(row.supervisor_id) === Number(user.id));
 }});
 await loadSelected();
 if(!source || source.status!=='final' || intakeDraftContext(source).removedImport)throw fail('Open the finalized intake record before amending a section.',404);
 return source;
}
export async function getIntakeSectionAmendments(user,scope) {
 const source=await sourceFor(user,scope.agencyId,scope.clientId,scope.intakeDraftId);
 return readIntakeAmendments({...scope,source});
}
async function publishAmendedProblem(scope, changes, db) {
 const change=changes.find(change=>/^presenting[ _]problem$/i.test(change.key) || /^presenting problem$/i.test(change.label));
 if(change)await publishPresentingProblem({...scope,presentingProblem:change.after},db);
 const diagnosisChange=changes.find(change=>change.key==='__diagnoses');
 if(diagnosisChange && diagnosisChange.effect !== 'historical_intake_only'){
  await publishReviewedDiagnoses({...scope,sourceRef:'approved_import:'+scope.intakeDraftId,diagnoses:parse(diagnosisChange.after)},db);
  await touchClinicalContext(scope,db);
 }
 const rationale=changes.find(change=>/diagnostic[ _]justification|diagnostic rationale/i.test(change.key+' '+change.label));
 if(rationale?.diagnosisCode && !diagnosisChange && rationale.effect !== 'historical_intake_only'){
  const current=await loadCurrentClinicalDiagnoses(scope,{clinical:db});
  const diagnoses=normalizeTreatmentPlanDiagnoses(current.diagnoses);
  if (diagnoses[0]?.icd10Code===rationale.diagnosisCode && diagnoses[0].justification!==rationale.after) {
    diagnoses[0]={...diagnoses[0],justification:rationale.after};
    await publishReviewedDiagnoses({...scope,sourceRef:'approved_import:'+scope.intakeDraftId,diagnoses},db);
    await touchClinicalContext(scope,db);
  }
 }
}
export async function signIntakeSectionAmendment(user,scope,input,{database=clinicalPool,transaction=null,historicalReview=null}={}) {
 const source=await sourceFor(user,scope.agencyId,scope.clientId,scope.intakeDraftId);
 assertClinicalSigner(user);
 const care=await requireStaffCareEligibility(user.id,scope.agencyId);
 if(input.attested!==true || typeof input.reason!=='string' || !input.reason.trim() || input.reason.length>2000)throw fail('Enter the reason and confirm the amendment before signing.',400);
 const policy=await resolveNoteDocumentationPolicy({agency_id:scope.agencyId,client_id:scope.clientId,created_by_user_id:user.id});
 if(!policy.supervisorUserId && (!isFullyLicensedCredentialText(care.credential) || ['intern','intern_plus'].includes(care.agencyRole)))throw fail('Assign the responsible clinical supervisor before signing an intake amendment.');
 const db=transaction || await database.getConnection();
 try{
  if(!transaction)await db.beginTransaction();
  await db.execute('INSERT IGNORE INTO clinical_intake_amendment_heads (agency_id,intake_draft_id) VALUES (?,?)',[scope.agencyId,scope.intakeDraftId]);
  const [[head]]=await db.execute('SELECT * FROM clinical_intake_amendment_heads WHERE agency_id=? AND intake_draft_id=? FOR UPDATE',[scope.agencyId,scope.intakeDraftId]);
  if(head.pending_id)throw fail('Review the pending intake amendment before creating another version.');
  const current=await readIntakeAmendments({...scope,source},db);
  if(current.sourceHash!==input.sourceHash)throw fail('This intake changed. Reload its sections before signing.');
  if(!Array.isArray(input.sections) || (!input.sections.length && input.diagnoses===undefined && input.importRepairHash===undefined) || input.sections.length>50)throw fail('Select the intake sections to amend.',400);
  const keys=new Set(),changes=[];
  for(const section of input.sections){
   const before=current.sections.find(row=>row.key===section.key);
   if(!before || keys.has(section.key) || typeof section.body!=='string' || section.body.length>100000)throw fail('Use the saved intake section fields.',400);
   keys.add(section.key);
   if(before.body!==section.body){
    const confirmed=intakeDiagnoses(source.confirmed_dx_json);
    const primary=confirmed.find(d=>d.isPrimary || Number(d.is_primary)===1) || (confirmed.length===1?confirmed[0]:null);
    changes.push({key:section.key,label:before.label,before:before.body,after:section.body,
      ...(/diagnostic[ _]justification|diagnostic rationale/i.test(section.key+' '+before.label) && primary?{diagnosisCode:primary.code || primary.icd10Code || primary.icd10_code,...(input.historicalIntakeOnly===true ? {effect:'historical_intake_only',publishToCurrent:false} : {})}:{})});
   }
  }
  let historicalDiagnoses=null;
  if (input.importRepairHash !== undefined) {
   if (!isReviewedIntake({...scope,draftId:scope.intakeDraftId,source:'confirmed',proof:input.reviewProof})) throw fail('This intake is outside the reviewed correction worklist.',403);
   if (!/^[a-f0-9]{64}$/.test(input.importRepairHash) || input.sections.length || current.amendments.some(a=>a.changes.some(c=>c.key==='__diagnoses'))) throw fail('Refresh the historical diagnosis proposal.');
   const context=intakeDraftContext(source),date=intakeDraftChartSummary(source).date_of_service;
   const coverage=date ? await clientPrimaryCoverage({...scope,dateOfService:date}) : {};
   const plan=proposeImportedIntakeRepair({row:source,source:'confirmed',date,program:coverage.program,imported:isImportedIntake(context) && !context.removedImport});
   if (plan.disposition!=='signed_amendment_required' || plan.sourceHash!==input.importRepairHash) throw fail('The historical diagnosis evidence changed. Refresh the proposal.');
   historicalDiagnoses=plan.diagnoses;
  }
  if(input.diagnoses !== undefined || historicalDiagnoses){
   const diagnoses=historicalDiagnoses || (historicalReview ? historicalReview.diagnoses : normalizeTreatmentPlanDiagnoses(input.diagnoses));
   if((!historicalDiagnoses && (!Array.isArray(input.diagnoses) || diagnoses.length!==input.diagnoses.length)) || (!historicalReview && diagnoses.length>20))throw fail('Review the diagnosis codes being amended.',400);
   for(const diagnosis of diagnoses)await validateDiagnosisWrite({...scope,createdByUserId:user.id,...diagnosis,icd10Code:diagnosis.icd10Code || diagnosis.icd10_code || diagnosis.code});
   const previous=current.amendments.filter(a=>a.approved_at).flatMap(a=>a.changes).filter(c=>c.key==='__diagnoses').at(-1)?.after || source.confirmed_dx_json || '{}';
   if(JSON.stringify(diagnoses)!==previous)changes.push({key:'__diagnoses',label:'Confirmed diagnoses and justification',before:previous,after:JSON.stringify(diagnoses),...(input.historicalIntakeOnly===true ? {effect:'historical_intake_only',publishToCurrent:false} : {}),...(historicalDiagnoses ? {effect:'historical_intake_only',ownerRequest:reviewedIntakeRequest} : {}),...(historicalReview ? {effect:'historical_intake_only',requiresClinicalReview:diagnoses.length===0} : {})});
  }
  if(!changes.length)throw fail('Change at least one intake section before signing.',400);
  const contentHash=hash({scope,sourceHash:current.sourceHash,reason:input.reason.trim(),changes,authorUserId:user.id});
  const [saved]=await db.execute(`INSERT INTO clinical_intake_amendments
   (agency_id,client_id,intake_draft_id,parent_id,author_user_id,supervisor_user_id,reason,changes_enc,content_hash) VALUES (?,?,?,?,?,?,?,?,?)`,
   [scope.agencyId,scope.clientId,scope.intakeDraftId,head.effective_id,user.id,policy.supervisorUserId || null,input.reason.trim(),maybeEncryptNotePayload(JSON.stringify(changes)),contentHash]);
  if(policy.supervisorUserId){
   await db.execute('UPDATE clinical_intake_amendment_heads SET pending_id=? WHERE agency_id=? AND intake_draft_id=?',[saved.insertId,scope.agencyId,scope.intakeDraftId]);
  }else{
   await db.execute('INSERT INTO clinical_intake_amendment_approvals (amendment_id,actor_user_id,content_hash) VALUES (?,?,?)',[saved.insertId,user.id,contentHash]);
   await db.execute('UPDATE clinical_intake_amendment_heads SET effective_id=? WHERE agency_id=? AND intake_draft_id=?',[saved.insertId,scope.agencyId,scope.intakeDraftId]);
   await publishAmendedProblem({...scope,actorUserId:user.id},changes,db);
  }
  if(!transaction)await db.commit();
  return {amendmentId:saved.insertId,awaitingSupervisor:!!policy.supervisorUserId,contentHash};
 }catch(error){if(!transaction)await db.rollback();throw error;}finally{if(!transaction)db.release();}
}
export async function approveIntakeSectionAmendment(user,scope,input) {
 await sourceFor(user,scope.agencyId,scope.clientId,scope.intakeDraftId);
 await requireStaffCareEligibility(user.id,scope.agencyId);
 const db=await clinicalPool.getConnection();
 try{
  await db.beginTransaction();
  const [[head]]=await db.execute('SELECT * FROM clinical_intake_amendment_heads WHERE agency_id=? AND intake_draft_id=? FOR UPDATE',[scope.agencyId,scope.intakeDraftId]);
  const [[row]]=await db.execute('SELECT * FROM clinical_intake_amendments WHERE id=? AND agency_id=? AND client_id=? AND intake_draft_id=?', [input.amendmentId,scope.agencyId,scope.clientId,scope.intakeDraftId]);
  if(!row || Number(head?.pending_id)!==Number(row.id) || input.attested!==true || input.contentHash!==row.content_hash)throw fail('Review the current pending amendment before signing.');
  const policy=await resolveNoteDocumentationPolicy({agency_id:scope.agencyId,client_id:scope.clientId,created_by_user_id:row.author_user_id});
  if(Number(policy.supervisorUserId)!==Number(user.id) || Number(row.supervisor_user_id)!==Number(user.id))throw fail('The responsible supervisor must review this amendment.',403);
  await db.execute('INSERT INTO clinical_intake_amendment_approvals (amendment_id,actor_user_id,content_hash) VALUES (?,?,?)',[row.id,user.id,row.content_hash]);
  await db.execute('UPDATE clinical_intake_amendment_heads SET effective_id=?,pending_id=NULL WHERE agency_id=? AND intake_draft_id=?',[row.id,scope.agencyId,scope.intakeDraftId]);
  await publishAmendedProblem({...scope,actorUserId:user.id},parse(maybeDecryptNotePayload(row.changes_enc)) || [],db);
  await db.commit();return {approved:true,amendmentId:row.id};
 }catch(error){await db.rollback();throw error;}finally{db.release();}
}
