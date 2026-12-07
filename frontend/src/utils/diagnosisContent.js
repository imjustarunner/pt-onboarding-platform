// Administrative fields from imported documents are never clinical diagnoses.
const administrative = /^(?:(?:primary|secondary)\s+)?(?:payer|insurance(?:\s+(?:carrier|plan|status))?|member(?:\s+(?:id|number))?|subscriber(?:\s+(?:id|number))?|policy\s+(?:id|number)|cpt|hcpcs|service\s+code|intake\s+(?:code|service)|billing\s+code)\s*[:#]/i;
export const isAdministrativeDiagnosis = row => administrative.test(String(row?.description || row?.label || '').trim());
export const isAdministrativeDiagnosisLine = line => administrative.test(String(line || '').trim());
export function reviewedDiagnosisRows(rows, valid = code => /^[A-Z][0-9]{2}(?:\.[A-Z0-9]{1,4})?$/.test(code)) {
  const diagnoses=[],excluded=[];
  for(const row of rows || []) {
    const code=String(row.icd10_code || row.icd10Code || row.code || '').trim().toUpperCase();
    if(isAdministrativeDiagnosis(row) || !valid(code)) {excluded.push({...row,code,reason:isAdministrativeDiagnosis(row)?'Administrative payer or insurance information is not a diagnosis.':'This imported entry needs a valid ICD-10-CM diagnosis code.'});continue;}
    if(!diagnoses.some(d=>d.icd10_code===code)) diagnoses.push({...row,icd10_code:code,description:row.description || '',justification:row.justification || ''});
  }
  const primary=Math.max(0,diagnoses.findIndex(row=>row.isPrimary || Number(row.is_primary)===1));
  if(primary>0)diagnoses.unshift(...diagnoses.splice(primary,1));
  return {diagnoses:diagnoses.map((row,index)=>({...row,is_primary:index===0?1:0})),excluded};
}

/** Freeze the confirmed primary first, with stable secondary order. */
export function orderedDiagnosisCodes(rows=[]) {
  const ordered=[...rows];
  const primary=ordered.findIndex(row=>row?.isPrimary || Number(row?.is_primary)===1);
  if(primary>0)ordered.unshift(...ordered.splice(primary,1));
  return [...new Set(ordered.map(row=>String(typeof row==='string'?row:row?.icd10_code || row?.icd10Code || row?.code || '').trim().toUpperCase()).filter(Boolean))];
}
