import { treatmentPlanDate } from '../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';

const attestation = 'I reviewed this treatment plan and confirm the clinical content is accurate, supported, and appropriate for the client.';
const invalid = message => Object.assign(new Error(message), { status: 422, code: 'PLAN_EVENT_MONTH' });

export function planEventMonths(diagnoses) {
  return (diagnoses || []).map(row => ({
    code: row.icd10Code || row.icd10_code,
    description: row.description || '',
    month: row.stressorEventMonth || row.stressor_event_month || ''
  })).filter(row => /^F43\.2/.test(row.code));
}

export function providerStatement(diagnoses, effectiveDate, acknowledgedCodes = []) {
  const limit = treatmentPlanDate(effectiveDate)?.slice(0, 7);
  const rows = planEventMonths(diagnoses);
  for (const { code, month } of rows) {
    if (month && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || (limit && month > limit))) {
      throw invalid(`Enter a valid precipitating event month and year for ${code} on or before the plan date.`);
    }
  }
  const missing = rows.filter(row => !row.month).map(row => row.code);
  if (!Array.isArray(acknowledgedCodes) || acknowledgedCodes.length !== missing.length ||
      !missing.every((code, index) => code === acknowledgedCodes[index])) {
    throw invalid(missing.length ? `Enter the month and year of the precipitating event for ${missing.join(', ')}, or acknowledge and sign with the date unknown.` : 'The diagnosis dates changed. Review the current plan before signing.');
  }
  return missing.length ? `${attestation} I acknowledge the precipitating event month and year are unknown for ${missing.join(', ')}.` : attestation;
}
