import { createHash } from 'node:crypto';
import { diagnosisCatalogForDate, isBillableDiagnosisCode } from './clinicalDiagnosisCatalog.js';
import { isAdministrativeDiagnosisLine } from '../../../frontend/src/utils/diagnosisContent.js';

const hold = reason => ({ disposition: 'review', reason });
const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function codeOf(row) {
  return String(row.code || row.icd10_code || row.icd10Code || '').trim().toUpperCase();
}

// Removal accepts only positively identified administrative content. Ordinary
// clinical prose has no safe automated interpretation, even without an ICD code.
function administrativeValue(value,payerLabel) {
  if (typeof value !== 'string') return false;
  const text=value.trim().toUpperCase();
  if (/^(?:(?:CPT|HCPCS|BILLING CODE|SERVICE CODE|INTAKE CODE|INTAKE SERVICE)\s*[:#]\s*)?(?:90791|H0031|H0002)$/.test(text)) return true;
  if (text==='INTAKE SERVICE') return true;
  const payer=text.replace(/^(?:(?:PRIMARY|SECONDARY)\s+)?(?:PAYER|INSURANCE(?: (?:CARRIER|PLAN))?)\s*[:#]\s*/, '');
  return Boolean(payerLabel) && payer===String(payerLabel).trim().toUpperCase();
}

function administrativeOnly(entry,code,payerLabel) {
  return Object.entries(entry).every(([key,value])=>{
    if (value==null || value==='') return true;
    if (['code','icd10Code','icd10_code'].includes(key)) return typeof value==='string' && value.trim().toUpperCase()===code;
    if (['isPrimary','is_primary'].includes(key)) return [true,false,1,0,'1','0'].includes(value);
    if (key==='origin') return ['import','client_records_import','client_creation_record_import'].includes(value);
    if (['description','justification','diagnosticJustification','label'].includes(key)) return administrativeValue(value,payerLabel);
    return false;
  });
}

// Operate on one recorded source list. Never combine suggestions with confirmations.
export function proposeImportedIntakeRepair({ row, source, date, program, payerLabel, imported }) {
  if (!['confirmed','suggested'].includes(source) || !imported || ![row.id,row.client_id,row.agency_id].every(positive)) return hold('import_provenance');
  if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || !diagnosisCatalogForDate(date)) return hold('service_date_or_catalog');
  const raw = source === 'confirmed' ? row.confirmed_dx_json : row.suggested_dx_json;
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return hold('malformed_list'); }
  // Historic imports can have a primary-only object or a diagnoses array.
  if (!data || typeof data !== 'object') return hold('malformed_list');
  const rows = Array.isArray(data) ? data : Object.hasOwn(data,'diagnoses') ? data.diagnoses : [data.primary || data];
  if (!Array.isArray(rows) || !rows.length) return hold('no_confirmed_import_error');
  const removed = [], survivors = [], codes = new Set();
  for (const [index, entry] of rows.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return hold('malformed_member');
    const code = codeOf(entry);
    const aliases = [entry.code,entry.icd10_code,entry.icd10Code].filter(Boolean);
    if (aliases.some(v => String(v).trim().toUpperCase() !== code)) return hold('conflicting_code_fields');
    const administrativeCode = isAdministrativeDiagnosisLine(code);
    const administrativeDescription = isAdministrativeDiagnosisLine(entry.description || '');
    const administrative = administrativeCode || administrativeDescription;
    const labelledValue = String(entry.description || '').replace(/^[^:#]*[:#]/, '').trim().toUpperCase();
    const documentedAdministrativeValue = administrativeCode && administrativeValue(code,payerLabel) ||
      administrativeDescription && administrativeValue(entry.description,payerLabel) && (!code || labelledValue === code);
    const service = ['H0031','90791','H0002'].includes(code) ||
      (code === 'H00' && String(row.service_code || '').toUpperCase() === 'H0031' && /^\s*(?:cpt|hcpcs|service code|intake (?:code|service)|billing code)\s*[:#]\s*H0031\b/i.test(entry.description || ''));
    if (administrativeCode && !documentedAdministrativeValue) return hold('unverified_administrative_value');
    if (service || (documentedAdministrativeValue && !isBillableDiagnosisCode(code,date) && !/^[A-Z][0-9]/.test(code))) {
      const fields=[code,entry.description,entry.justification].filter(Boolean).map(String);
      const possibleCodes=fields.flatMap(value=>value.toUpperCase().match(/\b[A-Z][0-9][A-Z0-9](?:\.[A-Z0-9]{1,4})?\b/g) || []);
      if (possibleCodes.some(candidate=>isBillableDiagnosisCode(candidate,date)) ||
          fields.some(value=>/\b(?:diagnos(?:is|es)|ICD-?10|DX)\s*[:#]/i.test(value))) return hold('mixed_clinical_and_administrative_entry');
      if (!administrativeOnly(entry,code,payerLabel)) return hold('mixed_clinical_and_administrative_entry');
      removed.push(index);
      continue;
    }
    if (!/^[FRZ]/.test(code) || !isBillableDiagnosisCode(code,date) || administrative || codes.has(code)) return hold('ambiguous_member');
    if (typeof entry.justification !== 'string' || !entry.justification.trim() || isAdministrativeDiagnosisLine(entry.justification)) return hold('missing_clinical_justification');
    codes.add(code);
    // Keep the source spelling and type of rank fields. Readers default to document
    // order when the import recorded no rank. A conflicting existing primary needs review.
    const next={...entry};
    for (const key of ['isPrimary','is_primary']) if (Object.hasOwn(next,key)) {
      const value=next[key];
      if (![true,false,1,0,'1','0'].includes(value) || Number(value)===1 && survivors.length) return hold('conflicting_primary_rank');
      next[key] = typeof value === 'boolean' ? !survivors.length : typeof value === 'number' ? Number(!survivors.length) : String(Number(!survivors.length));
    }
    survivors.push(next);
  }
  if (!removed.length) return hold('no_confirmed_import_error');
  const requiresClinicalReview = survivors.length === 0;
  if (survivors.length && /^[RZ]/.test(codeOf(survivors[0])) && program !== 'medicaid') return hold('medicaid_coverage_required_on_service_date');
  // Preserve document order, original fields and per-diagnosis justification.
  // For a legacy envelope with a primary mirror, verify it referred to the first
  // original diagnosis before replacing it. Preserve unrelated envelope context.
  if (!Array.isArray(data)) {
    for (const mirror of [data, data.primary].filter(Boolean)) {
      if (typeof mirror !== 'object' || Array.isArray(mirror)) return hold('conflicting_primary_mirror');
      if (codeOf(mirror) && codeOf(mirror) !== codeOf(rows[0])) return hold('conflicting_primary_mirror');
      if (mirror.diagnosticJustification && mirror.diagnosticJustification !== rows[0].justification) return hold('conflicting_primary_justification');
      if (mirror.justification && mirror.justification !== rows[0].justification) return hold('conflicting_primary_justification');
      if (removed.includes(0) && (mirror===data.primary || codeOf(mirror))) {
        const {diagnoses,primary,...ancillary}=mirror;
        if ((mirror!==data && (diagnoses!=null || primary!=null)) || !administrativeOnly(ancillary,codeOf(rows[0]),payerLabel)) return hold('mixed_clinical_and_administrative_entry');
      }
    }
  }
  let replacement = survivors;
  if (!Array.isArray(data)) {
    replacement = {...data, diagnoses:survivors};
    if (codeOf(data)) {
      if (rows[0] !== data) for (const key of Object.keys(rows[0])) if (key !== 'diagnoses') delete replacement[key];
      for (const key of ['code','icd10_code','icd10Code','description','justification','stressorEventMonth','stressor_event_month','isPrimary','is_primary']) delete replacement[key];
      Object.assign(replacement,survivors[0]);
    }
    if (Object.hasOwn(data,'diagnosticJustification')) replacement.diagnosticJustification=survivors[0]?.justification || null;
    if (Object.hasOwn(data,'primary')) replacement.primary=survivors[0] || null;
  }
  if (requiresClinicalReview) replacement = { ...(Array.isArray(replacement) ? {} : replacement), diagnoses: [], importedDiagnosisReviewRequired: true };
  const sourceHash = fingerprint([row.agency_id,row.client_id,row.id,row.status,row.updated_at,
    row.confirmed_dx_json,row.suggested_dx_json,row.diagnosis_action,source,date,program,removed,replacement]);
  const disposition = source === 'suggested' ? 'suggestion_only' : (row.status === 'final' || row.finalized_at) ? 'signed_amendment_required' :
    ['ready','draft','diagnosis_pending'].includes(row.status) ? 'draft_correction' : 'review';
  return {disposition, sourceHash, requiresClinicalReview, removedPositions:removed.map(i=>i+1), diagnoses:survivors.map((entry,index)=>({...entry,isPrimary:index===0})), replacement};
}
