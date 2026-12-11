// The chart holds the currently recorded primary policy. Earlier policies may
// be absent, so a date outside this record's bounds has no confirmed payer.
export function primaryPayerOnDate(policy, serviceDate, legacyLabel) {
  const name = policy?.insurerName || legacyLabel;
  if (!name) return null;
  if (policy?.effectiveDate && serviceDate < policy.effectiveDate ||
    policy?.terminationDate && serviceDate > policy.terminationDate) return null;
  return policy?.effectiveDate ? name : name + ' (effective date unconfirmed)';
}