import AgencyMedicalServiceCode from '../models/AgencyMedicalServiceCode.model.js';
import { resolveSessionBilling, ruleFromMedicalServiceCodeRow } from './serviceCodeUnits.service.js';

function review(reason) {
  throw Object.assign(new Error(reason), { status: 409, code: 'H0004_UNITS_REVIEW' });
}

export async function approvedH0004Units(agencyId, metadata, findRule = AgencyMedicalServiceCode.findByAgencyAndCode.bind(AgencyMedicalServiceCode)) {
  const amendment = (metadata.serviceDetailAmendments || []).filter(a => a.approvedAt).at(-1)?.serviceDetails;
  const raw = amendment?.durationMinutes ?? metadata.structuredChart?.durationMinutes ?? metadata.durationMinutes ?? metadata.sessionContext?.durationMinutes;
  const minutes = Number(raw);
  if (!Number.isSafeInteger(minutes) || minutes < 1) review('H0004 requires documented billable minutes in the approved encounter.');
  const row = await findRule(agencyId, 'H0004');
  if (!row || Number(row.is_active) === 0) review('Review the H0004 unit configuration for this practice.');
  const result = resolveSessionBilling({ ...ruleFromMedicalServiceCodeRow(row), minutes });
  if (!result.claimable || result.effectiveServiceCode !== 'H0004' || !result.units) review(result.reason || 'Review the H0004 duration and configured service rule.');
  if (metadata.billingPrimaryUnits != null && Number(metadata.billingPrimaryUnits) !== result.units)
    review('The approved H0004 quantity conflicts with documented minutes and the configured rule. Review the encounter before billing.');
  return { units: result.units, minutes };
}

export function checkH0004Lines(lines, units) {
  const matching = lines.filter(line => String(line.procedureCode || line.procedure_code).toUpperCase() === 'H0004');
  if (matching.length !== 1 || Number(matching[0].units) !== units) review('The H0004 claim line must match the approved encounter quantity.');
}
