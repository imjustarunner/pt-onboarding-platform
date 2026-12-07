import { isBillableDiagnosisCode } from './clinicalDiagnosisCatalog.js';
import { isAdministrativeDiagnosis } from '../../../frontend/src/utils/diagnosisContent.js';

export function importedDiagnosisFindings(rows, {serviceCode='', sourceText=''}={}) {
  const findings = new Set();
  for (const item of rows) {
    const code = String(item.icd10_code || item.icd10Code || item.code || '').trim().toUpperCase();
    if (!code) findings.add('missing_code');
    else if (!/^[FZ]/.test(code)) findings.add('outside_F_or_Z_review');
    if (!isBillableDiagnosisCode(code)) findings.add('invalid_or_nonbillable_diagnosis');
    if (isAdministrativeDiagnosis(item) || /\b(?:payer|insurer|member id|subscriber id)\s*[:#]/i.test(item.justification || '')) findings.add('possible_payer_content');
    if (code && (code===serviceCode || /^(?:H0031|90791|H0002)$/.test(code))) findings.add('service_code_in_diagnoses');
    if (code==='H00') findings.add(/\bH0031\b/i.test(sourceText) ? 'H00_with_H0031_in_source_review' : 'H00_needs_original_source');
    if (/^F43\.2/.test(code) && !/^\d{4}-(0[1-9]|1[0-2])$/.test(item.stressorEventMonth || item.stressor_event_month || item.review?.stressor_event_month || '')) findings.add('adjustment_month_not_in_record');
  }
  return [...findings].sort();
}
