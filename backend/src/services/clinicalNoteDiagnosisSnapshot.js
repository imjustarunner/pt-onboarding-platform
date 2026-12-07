import {orderedDiagnosisCodes} from '../../../frontend/src/utils/diagnosisContent.js';
const object=value=>{try{return typeof value==='string'?JSON.parse(value):value || {};}catch{return {};}};
/** Keep exactly the diagnoses signed for this encounter. Never substitute today's mutable chart. */
export function clinicalNoteDiagnosisCodes(note) {
  const meta=object(note?.metadata_json || note?.metadataJson || note?.metadata);
  const chart=object(meta.structuredChart);
  const rows=Array.isArray(chart.diagnoses) && chart.diagnoses.length ? chart.diagnoses : Array.isArray(chart.intakeDiagnoses)?chart.intakeDiagnoses:[];
  const structured=orderedDiagnosisCodes(rows);
  const raw=meta.diagnosisCodes || meta.diagnosis_codes;
  const recorded=Array.isArray(raw)?orderedDiagnosisCodes(raw):[];
  if(structured.length && recorded.length && JSON.stringify(structured)!==JSON.stringify(recorded)) throw Object.assign(new Error('The signed diagnosis snapshot is inconsistent. Review and amend the note before preparing a claim.'),{status:409,code:'CLINICAL_DIAGNOSIS_SNAPSHOT_MISMATCH'});
  return structured.length ? structured : recorded;
}
