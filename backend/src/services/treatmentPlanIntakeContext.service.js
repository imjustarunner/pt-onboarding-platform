import { readIntakeAmendments } from './intakeSectionAmendment.service.js';
import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { intakeDiagnoses, intakeDraftContext } from './intakeDraftReview.service.js';
import { parseNoteSections } from './clinicalNoteSections.service.js';
import { visibleClinicalWork } from './clinicalWorkArchiveRead.service.js';
const object=value=>{try{return typeof value==='string'?JSON.parse(value):value||{};}catch{return {};}};
const plain=value=>maybeDecryptNotePayload(value);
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
    justification:d.justification||'',...(d.stressorEventMonth?{review:{stressor_event_month:d.stressorEventMonth}}:{}),is_primary:index===primaryIndex?1:0,is_active:1
  })).filter(d=>d.icd10_code);
  const presentingSection=Object.entries(sections||{}).find(([key,value])=>/presenting (?:problem|concern)/i.test(key.replace(/[_-]/g,' ')) && typeof value==='string');
  const presentingProblem=presentingSection ? presentingSection[1].trim() : chart.presentingProblem||context.presentingProblem||title(/history of present|chief complaint/i);
  const diagnosticJustification=title(/diagnostic justification|diagnostic rationale/i)||chart.diagnosticJustification||diagnoses.find(d=>d.is_primary)?.justification||'';
  return {presentingProblem,diagnoses,diagnosticJustification,sourceIntakeNoteId:signed?Number(row.id):null,sourceImportedIntakeId:signed?null:Number(row.id),
    evidence:[presentingProblem,diagnosticJustification,...Object.values(sections||{}).filter(value=>typeof value==='string'),...diagnoses.map(d=>[d.description,d.justification].join(': '))].filter(Boolean).join('\n').slice(0,60000)};
}
// Call only after exact-client clinical record authorization. This reads approved
// intake content; a newly pasted, unapproved intake never replaces approved data.
export async function loadTreatmentPlanIntakeContext({agencyId,clientId}, {db=pool,clinical=clinicalPool,visible=visibleClinicalWork}={}) {
  const [drafts]=await db.execute(`SELECT id,status,note_body_enc,note_sections_json_enc,confirmed_dx_json,session_context_enc,finalized_at
    FROM client_intake_note_drafts WHERE agency_id=? AND client_id=? AND status='final'
    ORDER BY finalized_at DESC,id DESC LIMIT 1`,[agencyId,clientId]);
  let imported=treatmentPlanIntakeFields(drafts?.[0]);
  if(imported){
    const amended=await readIntakeAmendments({agencyId,clientId,intakeDraftId:drafts[0].id,source:drafts[0]},clinical);
    if(amended.amendments.some(row=>row.approved_at)){
      const sections=Object.fromEntries(amended.sections.map(section=>[section.label || section.key,section.body]));
      const diagnoses=amended.amendments.filter(a=>a.approved_at).flatMap(a=>a.changes).filter(c=>c.key==='__diagnoses').at(-1);
      imported=treatmentPlanIntakeFields({...drafts[0],note_body_enc:JSON.stringify({sections}),
        ...(diagnoses?{confirmed_dx_json:JSON.stringify({diagnoses:JSON.parse(diagnoses.after).map(d=>({...d,code:d.icd10Code}))})}:{})});
    }
  }
  const [notes]=await clinical.execute(`SELECT n.* FROM clinical_notes n LEFT JOIN clinical_sessions s ON s.id=n.clinical_session_id AND s.agency_id=n.agency_id
    WHERE n.agency_id=? AND n.client_id=? AND n.is_deleted=0 AND n.provider_signed_at IS NOT NULL
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.serviceCode')),s.service_code) IN ('90791','H0031')
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.restricted')),'false')<>'true'
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.privatePsychotherapyNote')),'false')<>'true'
    ORDER BY n.provider_signed_at DESC,n.id DESC LIMIT 10`,[agencyId,clientId]);
  const allowed=await visible(notes||[],{kind:'note'});
  const {getEffectiveNote}=await import('./clinicalNoteVersion.service.js');
  const effective=await Promise.all(allowed.map(note=>getEffectiveNote({note},clinical)));
  const candidates=[
    ...(imported?[{fields:imported,approvedAt:drafts[0].finalized_at}]:[]),
    ...effective.map(row=>({fields:treatmentPlanIntakeFields(row,{signed:true}),approvedAt:row.provider_signed_at}))
  ].filter(row=>row.fields && (row.fields.presentingProblem||row.fields.diagnoses.length));
  candidates.sort((a,b)=>(Date.parse(b.approvedAt)||0)-(Date.parse(a.approvedAt)||0));
  return candidates[0]?.fields||null;
}
