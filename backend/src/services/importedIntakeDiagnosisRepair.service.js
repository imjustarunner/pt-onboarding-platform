import { createHash } from 'node:crypto';
import { diagnosisCatalogForDate, isBillableDiagnosisCode } from './clinicalDiagnosisCatalog.js';
import { isAdministrativeDiagnosisLine } from '../../../frontend/src/utils/diagnosisContent.js';

const hold = reason => ({ disposition: 'review', reason });
const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function codeOf(row) {
  return String(row.code || row.icd10_code || row.icd10Code || '').trim().toUpperCase();
}

// Operate on one recorded source list. Never combine suggestions with confirmations.
export function proposeImportedIntakeRepair({ row, source, date, program, imported }) {
  if (!['confirmed','suggested'].includes(source) || !imported || ![row.id,row.client_id,row.agency_id].every(positive)) return hold('import_provenance');
  if (!date || !diagnosisCatalogForDate(date)) return hold('service_date_or_catalog');
  const raw = source === 'confirmed' ? row.confirmed_dx_json : row.suggested_dx_json;
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return hold('malformed_list'); }
  const rows = Array.isArray(data) ? data : data?.diagnoses;
  if (!Array.isArray(rows) || rows.length < 2) return hold('missing_same_list_alternative');
  const removed = [], survivors = [], codes = new Set();
  for (const [index, entry] of rows.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return hold('malformed_member');
    const code = codeOf(entry);
    const aliases = [entry.code,entry.icd10_code,entry.icd10Code].filter(Boolean);
    if (aliases.some(v => String(v).trim().toUpperCase() !== code)) return hold('conflicting_code_fields');
    const administrative = isAdministrativeDiagnosisLine(entry.description || '') || isAdministrativeDiagnosisLine(code);
    const service = ['H0031','90791','H0002'].includes(code) ||
      (code === 'H00' && String(row.service_code || '').toUpperCase() === 'H0031' && administrative);
    if (service || (administrative && !isBillableDiagnosisCode(code,date) && !/^[A-Z][0-9]/.test(code))) {
      removed.push(index);
      continue;
    }
    if (!/^[FRZ]/.test(code) || !isBillableDiagnosisCode(code,date) || administrative || codes.has(code)) return hold('ambiguous_member');
    if (typeof entry.justification !== 'string' || !entry.justification.trim() || isAdministrativeDiagnosisLine(entry.justification)) return hold('missing_clinical_justification');
    codes.add(code);
    survivors.push({...entry, isPrimary: survivors.length === 0, is_primary: survivors.length === 0 ? 1 : 0});
  }
  if (!removed.length) return hold('no_confirmed_import_error');
  if (!survivors.length) return hold('no_surviving_diagnosis');
  if (/^[RZ]/.test(codeOf(survivors[0])) && program !== 'medicaid') return hold('medicaid_coverage_required_on_service_date');
  // Preserve document order, original fields and per-diagnosis justification.
  // For a legacy envelope with a primary mirror, verify it referred to the first
  // original diagnosis before replacing it. Preserve unrelated envelope context.
  if (!Array.isArray(data)) {
    for (const mirror of [data, data.primary].filter(Boolean)) {
      if (typeof mirror !== 'object' || Array.isArray(mirror)) return hold('conflicting_primary_mirror');
      if (codeOf(mirror) && codeOf(mirror) !== codeOf(rows[0])) return hold('conflicting_primary_mirror');
      if (mirror.justification && mirror.justification !== rows[0].justification) return hold('conflicting_primary_justification');
    }
  }
  let replacement = survivors;
  if (!Array.isArray(data)) {
    replacement = {...data, diagnoses:survivors};
    if (codeOf(data)) {
      for (const key of Object.keys(rows[0])) if (key !== 'diagnoses') delete replacement[key];
      for (const key of ['code','icd10_code','icd10Code','description','justification','stressorEventMonth','stressor_event_month','isPrimary','is_primary']) delete replacement[key];
      Object.assign(replacement,survivors[0]);
    }
    if (Object.hasOwn(data,'primary')) replacement.primary=survivors[0];
  }
  const sourceHash = fingerprint([row.agency_id,row.client_id,row.id,row.status,row.updated_at,
    row.confirmed_dx_json,row.suggested_dx_json,row.diagnosis_action,source,date,program,removed,replacement]);
  const disposition = source === 'suggested' ? 'suggestion_only' : (row.status === 'final' || row.finalized_at) ? 'signed_amendment_required' :
    ['ready','draft','diagnosis_pending'].includes(row.status) ? 'draft_correction' : 'review';
  return {disposition, sourceHash, removedPositions:removed.map(i=>i+1), diagnoses:survivors, replacement};
}
