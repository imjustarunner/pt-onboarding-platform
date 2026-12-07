// Practice claim policy. The screening exception applies only to the Medicaid screening itself.
export function insuranceClaimPrimaryIssue({ codes = [], services = [], medicaid = false }) {
  const primary = String(codes[0] || '').toUpperCase();
  if (!primary) return null; // Missing diagnoses have a separate readiness finding.
  const screening = services.length > 0 && services.every(s => s === 'H0002');
  if (services.includes('H0002') && !medicaid) return 'H0002 screening claims require confirmed Medicaid coverage.';
  if (screening && primary === 'R69') return null;
  return primary.startsWith('F') ? null : 'An insurance claim requires a documented F primary diagnosis. Review the signed source. Secondary diagnoses can include valid non-F codes.';
}
