import {
  CARD_SLOTS,
  cardUrlKey,
  cardCycle,
  cardProgress
} from './policy.js';

export const repairPlan = {
  missingReview: 'Link one review to the existing profile and card versions.',
  staleReview: 'Compare the submitted policy and card versions before reopening a review.',
  duplicateReview: 'Inspect repeated transitions. Preserve the audit history.',
  replacement: 'Follow up on the specific side requested by billing.',
  incompletePayer: 'Open the saved coverage and match the configured payer.',
  unassigned: 'Confirm a designated reviewer with active practice billing access.',
  coverageSaved: 'Keep existing coverage.',
  reviewCompleted: 'Keep the completed review.',
  incompleteImages: 'Check the missing side. Preserve the side already received.',
  unlinked: 'Verify the dependent association before routing the review.'
};

const normalize = value => String(value || '').trim().toLowerCase();
export function submittedPolicyIsSaved(coverage, profile, sourceSlot, payers) {
  const submitted = profile[sourceSlot];
  return ['primary', 'secondary'].some(slot => {
    const saved = coverage?.[slot],
      source = coverage?.coverageSources?.[slot];
    if (!saved?.memberId || !saved.payerId || submitted.memberId && normalize(saved.memberId) !== normalize(submitted.memberId)) return false;
    const payer = payers.find(row => row.payerId === saved.payerId && (!saved.payerCatalogId || String(row.id) === String(saved.payerCatalogId)));
    if (!payer) return false;
    if (source) return Number(source.profileId) === Number(profile.id) && source.slot === sourceSlot;
    if (Number(coverage.profileId) === Number(profile.id) && slot === sourceSlot) return true;
    // A manually entered older policy can be correct without a profile pointer.
    const carrierAliases = [payer.name, ...(payer.names || [])].map(normalize);
    return !!submitted.memberId && normalize(saved.memberId) === normalize(submitted.memberId) &&
      carrierAliases.includes(normalize(submitted.insurerName)) &&
      ['subscriberDob', 'subscriberFirstName', 'subscriberLastName'].every(key => !submitted[key] || normalize(saved[key]) === normalize(submitted[key]));
  });
}

export function reconcileSubmission({
  profile,
  followup,
  receipt,
  actions = [],
  coverageMatches = [],
  hasTeam
}) {
  if (!CARD_SLOTS.some(slot => profile[cardUrlKey(slot)])) return null;
  const cycle = cardCycle(profile);
  const progress = cardProgress(profile, followup || {});
  const reasons = [];
  const current = actions.filter(row => row.cycle_hash === cycle);
  const reviewed = progress.state === 'complete' || progress.state === 'waived';
  if (reviewed) reasons.push('reviewCompleted');
  if (followup && followup.cycle_hash !== cycle) reasons.push('staleReview');
  if (current.some((row, i) => i && ['complete', 'waived'].includes(row.action) && row.action === current[i - 1].action)) reasons.push('duplicateReview');
  if (Object.values(progress.slots).some(s => s.needsReplacement)) reasons.push('replacement');
  else if (progress.missingSlots.length) reasons.push('incompleteImages');
  else if (progress.state === 'review' && (!followup || !receipt)) reasons.push('missingReview');
  if (!coverageMatches.length) reasons.push('unlinked');
  else if (coverageMatches.every(Boolean)) reasons.push('coverageSaved');
  else reasons.push('incompletePayer');
  if (!reviewed && !hasTeam && progress.state === 'review') reasons.push('unassigned');
  return reasons;
}