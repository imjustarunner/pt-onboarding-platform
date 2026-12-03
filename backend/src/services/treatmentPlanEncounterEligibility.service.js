import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import { loadRenewalPolicy } from './treatmentPlanRenewal.service.js';
import { evaluateTreatmentPlanForEncounter, isEncounterPlanReference } from '../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';
import {providerDocumentationPlans} from './providerTreatmentPlan.service.js';

export async function loadEncounterTreatmentPlanEligibility({ agencyId, clientId, providerUserId, dateOfService, includePlan = false, acknowledgePlanException = false, referencePlanId = null, planModel = ClinicalTreatmentPlan, policyLoader = loadRenewalPolicy, scopePlans=providerDocumentationPlans } = {}) {
  const allRows = await planModel.listByClient({ agencyId, clientId });
  const rows = await scopePlans({agencyId,clientId,providerUserId,dateOfService,plans:allRows});
  const automaticIds=new Set((rows||[]).map(row=>Number(row.id)));
  const selectedRows=(allRows||[]).filter(row=>automaticIds.has(Number(row.id)) || Number(row.id)===Number(referencePlanId));
  const policy = await policyLoader(agencyId);
  const plans = await Promise.all(selectedRows.filter(row => !['draft', 'discarded', 'void', 'deleted', 'inactive'].includes(String(row.status || '').toLowerCase())).map(row => planModel.findById(row.id)));
  const scoped = plans.filter(plan => plan && Number(plan.agency_id) === Number(agencyId) && Number(plan.client_id) === Number(clientId));
  const eligibility = evaluateTreatmentPlanForEncounter({ plans: scoped.filter(plan=>automaticIds.has(Number(plan.id))), dateOfService, policy });
  const withPolicy = result => {
    if (policy.requireApprovedPlanForNotes !== false
      || !['treatment_plan_required', 'treatment_plan_expired'].includes(result.code)) return result;
    return { ...result, exceptionAllowed: true, exceptionAcknowledged: acknowledgePlanException === true };
  };
  const plan = scoped.find(row => Number(row.id) === Number(eligibility.planId)) || null;
  if (!referencePlanId) return withPolicy(includePlan ? { ...eligibility, plan } : eligibility);
  const referencePlan = scoped.find(row => Number(row.id) === Number(referencePlanId) && isEncounterPlanReference(row, dateOfService));
  if (!referencePlan) throw Object.assign(new Error('The selected treatment plan is unavailable for this encounter. Choose a plan from treatment plan history.'), { status: 409 });
  // An explicit selection is scoped to the same chart and uses the same date,
  // approval and renewal checks as the provider's automatic documentation plan.
  const selected = evaluateTreatmentPlanForEncounter({ plans: [referencePlan], dateOfService, policy });
  const useSelected = !eligibility.eligible && selected.eligible;
  const result = useSelected || (!eligibility.eligible && selected.code === 'treatment_plan_expired') ? selected : eligibility;
  return withPolicy(includePlan ? { ...result, plan: useSelected ? referencePlan : plan, referencePlan } : result);
}

export async function assertEncounterTreatmentPlanEligibility(input) {
  const eligibility = await loadEncounterTreatmentPlanEligibility(input);
  if (!eligibility.eligible && !eligibility.exceptionAcknowledged) {
    const message = eligibility.exceptionAllowed
      ? 'Acknowledge that this encounter has no eligible approved treatment plan before continuing.'
      : eligibility.message;
    throw Object.assign(new Error(message), { status: 422, code: eligibility.code, details: { treatmentPlanEligibility: eligibility } });
  }
  return eligibility;
}
