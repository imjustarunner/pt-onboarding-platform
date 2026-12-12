import { intakeAttendancePredicate } from '../utils/intakeAttendancePredicate.js';
import { readIntakeAmendments } from './intakeSectionAmendment.service.js';
import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { intakeDiagnoses, intakeDraftContext, intakeDraftChartSummary } from './intakeDraftReview.service.js';
import { parseNoteSections } from './clinicalNoteSections.service.js';
import { visibleClinicalWork } from './clinicalWorkArchiveRead.service.js';
const object=value=>{try{return typeof value==='string'?JSON.parse(value):value||{};}catch{return {};}};
const plain=value=>maybeDecryptNotePayload(value);
const clinicalDay=value=>(value instanceof Date?value.toISOString():String(value || '')).slice(0,10);
export function treatmentPlanIntakeFields(row, { signed=false }={}) {
  if(!row || (!signed && row.status!=='final') || signed && !row.provider_signed_at)return null;
  const payload=plain(signed?row.note_payload:row.note_body_enc);
  const parsed=object(payload),meta=object(row.metadata_json),context=signed?meta:intakeDraftContext(row);
  if(signed && (meta.restricted || meta.privatePsychotherapyNote || Number(row.is_deleted)
    || (meta.assessmentContext?.assessmentKind || meta.narrivaContext?.assessmentKind)==='additional'
    || /additional/i.test(String(meta.toolId || ''))))return null;
  const sections=parsed.sections || (typeof payload==='string'?parseNoteSections(payload):parsed);
  const chart=object(meta.structuredChart || parsed.meta?.structuredChart || context.structuredChart);
  const title=pattern=>Object.entries(sections||{}).find(([key,value])=>pattern.test(key.replace(/[_-]/g,' '))&&typeof value==='string')?.[1]?.trim() || '';
  const rawDiagnoses=signed?(chart.diagnoses||meta.diagnoses||[]):intakeDiagnoses(row.confirmed_dx_json);
  const sourceDiagnoses=Array.isArray(rawDiagnoses)?rawDiagnoses:[];
  const primaryIndex=Math.max(0,sourceDiagnoses.findIndex(d=>d.isPrimary===true||Number(d.is_primary)===1));
  const diagnoses=sourceDiagnoses.map((d,index)=>({
    icd10_code:d.icd10_code||d.icd10Code||d.code,description:d.description||'',
    justification:d.justification||'',created_by_user_id:row.provider_user_id || context.sourceReview?.reviewedByUserId || row.created_by_user_id,...(d.stressorEventMonth?{review:{stressor_event_month:d.stressorEventMonth}}:{}),is_primary:index===primaryIndex?1:0,is_active:1
  })).filter(d=>d.icd10_code);
  const presentingSection=Object.entries(sections||{}).find(([key,value])=>/presenting (?:problem|concern)/i.test(key.replace(/[_-]/g,' ')) && typeof value==='string');
  const presentingProblem=presentingSection ? presentingSection[1].trim() : chart.presentingProblem||context.presentingProblem||title(/history of present|chief complaint/i);
  const diagnosticJustification=title(/diagnostic justification|diagnostic rationale/i)||chart.diagnosticJustification||diagnoses.find(d=>d.is_primary)?.justification||'';
  const revisionSignature=signed && Number(row.clinical_version_number)>1
    ? (row.clinical_version_signatures || []).filter(s=>s.signedAt).sort((a,b)=>Date.parse(b.signedAt)-Date.parse(a.signedAt))[0] : null;
  const revisionApproval=revisionSignature?.signedAt || null;
  return {presentingProblem,diagnoses,diagnosticJustification,
    serviceDate:clinicalDay(signed ? meta.dateOfService : intakeDraftChartSummary(row).date_of_service) || null,
    intakeSignerId:signed ? (revisionSignature?.actorUserId || row.provider_signed_by_user_id || null) : (context.sourceReview?.reviewedByUserId || null),
    diagnosisDocumentedAt:revisionApproval || (signed?(meta.dateOfService || row.provider_signed_at):(intakeDraftChartSummary(row).date_of_service || row.finalized_at)),diagnosisApprovedAt:revisionApproval || row.provider_signed_at || row.finalized_at,sourceIntakeNoteId:signed?Number(row.id):null,sourceImportedIntakeId:signed?null:Number(row.id),
    evidence:[presentingProblem,diagnosticJustification,...Object.values(sections||{}).filter(value=>typeof value==='string'),...diagnoses.map(d=>[d.description,d.justification].join(': '))].filter(Boolean).join('\n').slice(0,60000)};
}
// Call only after exact-client clinical record authorization. This reads approved
// intake content; a newly pasted, unapproved intake never replaces approved data.
export async function loadTreatmentPlanIntakeContext({agencyId,clientId}, {db=pool,clinical=clinicalPool,visible=visibleClinicalWork,history=false}={}) {
  const [drafts]=await db.execute(`SELECT id,status,provider_user_id,service_code,scrubbed_input_enc,note_body_enc,note_sections_json_enc,confirmed_dx_json,session_context_enc,finalized_at
    FROM client_intake_note_drafts WHERE agency_id=? AND client_id=? AND status='final'
    ORDER BY finalized_at DESC,id DESC LIMIT ${history ? 10 : 1}`,[agencyId,clientId]);
  const importedSources=[];
  for (const draft of drafts || []) {
  let imported=treatmentPlanIntakeFields(draft);
  if(imported){
    const amended=await readIntakeAmendments({agencyId,clientId,intakeDraftId:draft.id,source:draft},clinical);
    if(amended.amendments.some(row=>row.approved_at)){
      const sections=Object.fromEntries(amended.sections.map(section=>[section.label || section.key,section.body]));
      const published=amended.amendments.filter(a=>a.approved_at && a.changes.some(c=>c.key==='__diagnoses' && c.publishToCurrent!==false)).at(-1);
      const diagnoses=published?.changes.find(c=>c.key==='__diagnoses' && c.publishToCurrent!==false);
      imported=treatmentPlanIntakeFields({...draft,note_body_enc:JSON.stringify({sections}),
        ...(diagnoses?{confirmed_dx_json:JSON.stringify({diagnoses:JSON.parse(diagnoses.after).map(d=>({...d,code:d.icd10Code}))})}:{})});
      if(diagnoses){const approved=published;imported.diagnosisDocumentedAt=approved.approved_at;imported.diagnosisApprovedAt=approved.approved_at;imported.intakeSignerId=approved.approved_by_user_id || null;imported.diagnosesExplicitlyCleared=JSON.parse(diagnoses.after).length===0;}
    }
  }
    if (imported) importedSources.push(imported);
  }
  const [notes]=await clinical.execute(`SELECT n.* FROM clinical_notes n LEFT JOIN clinical_sessions s ON s.id=n.clinical_session_id AND s.agency_id=n.agency_id
    WHERE n.agency_id=? AND n.client_id=? AND n.is_deleted=0 AND n.provider_signed_at IS NOT NULL AND ${intakeAttendancePredicate}
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.serviceCode')),s.service_code) IN ('90791','H0031')
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.restricted')),'false')<>'true'
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.privatePsychotherapyNote')),'false')<>'true'
    ORDER BY n.provider_signed_at DESC,n.id DESC LIMIT 10`,[agencyId,clientId]);
  const allowed=await visible(notes||[],{kind:'note'});
  const {getEffectiveNote}=await import('./clinicalNoteVersion.service.js');
  const effective=await Promise.all(allowed.map(note=>getEffectiveNote({note},clinical)));
  const candidates=[
    ...importedSources.map(fields=>({fields,approvedAt:fields.diagnosisApprovedAt})),
    ...effective.map(row=>({fields:treatmentPlanIntakeFields(row,{signed:true}),approvedAt:row.provider_signed_at}))
  ].filter(row=>row.fields && (row.fields.presentingProblem||row.fields.diagnoses.length||row.fields.diagnosesExplicitlyCleared));
  candidates.sort((a,b)=>clinicalDay(b.fields.diagnosisDocumentedAt).localeCompare(clinicalDay(a.fields.diagnosisDocumentedAt)) || (Date.parse(b.fields.diagnosisApprovedAt)||0)-(Date.parse(a.fields.diagnosisApprovedAt)||0));
  return history ? candidates.map(candidate=>candidate.fields) : candidates[0]?.fields||null;
}
