export const ONBOARDING_ACTION_PREFIX = 'staff-onboarding-action:';

export const ONBOARDING_ACTION_HISTORY_TYPES = {
  attach_evidence: 'staff_onboarding_evidence',
  mark_complete: 'staff_onboarding_complete',
  override_waive: 'staff_onboarding_waiver',
  revoke_waiver: 'staff_onboarding_waiver_revoked'
};

export function canActOnOnboardingStep(step) {
  return !!step && !['review', 'work-email'].includes(step.key);
}

export function normalizeStepActionRecord(raw) {
  if (!raw || typeof raw !== 'object') {
    return { type: 'staff_onboarding_step_actions', decision: null, evidence: [], history: [] };
  }
  return {
    type: 'staff_onboarding_step_actions',
    decision: raw.decision && typeof raw.decision === 'object' ? raw.decision : null,
    evidence: Array.isArray(raw.evidence) ? raw.evidence : [],
    history: Array.isArray(raw.history) ? raw.history : []
  };
}

export function applyOnboardingStepActions(steps = [], submissions = {}) {
  return steps.map((step) => {
    const saved = submissions[`onboarding:${ONBOARDING_ACTION_PREFIX}${step.key}`];
    const value = saved?.value;
    if (!canActOnOnboardingStep(step) || value?.type !== 'staff_onboarding_step_actions') {
      return step;
    }
    const record = normalizeStepActionRecord(value);
    const activeDecision =
      record.decision &&
      record.decision.active === true &&
      ['mark_complete', 'override_waive'].includes(record.decision.action) &&
      record.decision.actorUserId &&
      record.decision.reason
        ? record.decision
        : null;
    if (!activeDecision && !record.evidence.length && !record.history.length) {
      return step;
    }
    return {
      ...step,
      actualComplete: step.complete,
      complete: activeDecision ? true : step.complete,
      staffAction: {
        decision: activeDecision,
        evidence: record.evidence,
        history: record.history
      },
      ...(activeDecision ? { staffDecision: activeDecision } : {}),
      ...(record.evidence.length ? { staffEvidence: record.evidence } : {})
    };
  });
}
