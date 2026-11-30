export const TREATMENT_PLAN_PATHWAYS = [
  { id: 'psychotherapy_plan', label: 'Clinical', toolId: 'clinical_psychotherapy_plan' },
  { id: 'h0004_plan', label: 'Facilitator', toolId: 'clinical_h0004_plan' },
  { id: 'tpt_plan', label: 'H2014 Therapy + Tutoring', toolId: 'clinical_tpt_plan' }
];

// Plan templates do not grant service-code or diagnostic permissions. Those
// remain subject to the provider's existing agency care and billing rules.
export function treatmentPlanPathways({ organizationSlug = '', credentialTier = '' } = {}) {
  const nlu = ['nlu', 'nextlevelup', 'nextleveluplcc', 'next-level-up', 'nlu-qa-demo', 'nlu-qa-learning'].includes(String(organizationSlug).toLowerCase());
  const facilitator = ['bachelors', 'qbha'].includes(credentialTier);
  if (facilitator) return nlu ? TREATMENT_PLAN_PATHWAYS.slice(1) : [TREATMENT_PLAN_PATHWAYS[1]];
  return nlu ? TREATMENT_PLAN_PATHWAYS : [TREATMENT_PLAN_PATHWAYS[0]];
}

export function treatmentPlanPathway({ selected = '', sourceToolId = '', ...context } = {}) {
  const choices = treatmentPlanPathways(context);
  const stored = choices.find(pathway => sourceToolId === pathway.toolId || sourceToolId.endsWith(`:${pathway.id}`));
  return choices.find(pathway => pathway.id === selected) || stored || choices[0];
}
