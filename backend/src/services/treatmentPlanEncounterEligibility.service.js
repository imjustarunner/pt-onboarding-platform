import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import { loadRenewalPolicy } from './treatmentPlanRenewal.service.js';
import { evaluateTreatmentPlanForEncounter, isEncounterPlanReference, pendingPlanForEncounter } from '../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';
import {providerDocumentationPlans} from './providerTreatmentPlan.service.js';

export async function loadEncounterTreatmentPlanEligibility({ agencyId, clientId, providerUserId, dateOfService, includePlan = false, acknowledgePlanException = false, referencePlanId = null, planModel = ClinicalTreatmentPlan, policyLoader = loadRenewalPolicy, scopePlans=providerDocumentationPlans, loadApproval } = {}) {
  const allRows = await planModel.listByClient({ agencyId, clientId });
  const rows = await scopePlans({agencyId,clientId,providerUserId,dateOfService,plans:allRows});
  const automaticIds=new Set((rows||[]).map(row=>Number(row.id)));
  const selectedRows = allRows.filter(row => automaticIds.has(Number(row.id)) || Number(row.id) === Number(referencePlanId));
  const policy = await policyLoader(agencyId);
  const pendingRow = policy.requireApprovedPlanForNotes === false && referencePlanId
    ? rows.find(row => row.status === 'draft' && Number(row.id) === Number(referencePlanId)
      && Number(row.created_by_user_id) === Number(providerUserId)) : null;
  const references = selectedRows.filter(row => Number(row.id) === Number(referencePlanId)
    || !['draft', 'discarded', 'void', 'deleted', 'inactive'].includes(String(row.status || '').toLowerCase()));
  const plans = await Promise.all(references.map(row => planModel.findById(row.id)));
  const scoped = plans.filter(plan => plan && Number(plan.agency_id) === Number(agencyId) && Number(plan.client_id) === Number(clientId));
  const eligibility = evaluateTreatmentPlanForEncounter({ plans: scoped.filter(plan=>automaticIds.has(Number(plan.id))).map(plan=>({...plan,documentationDefault:rows.some(row=>Number(row.id)===Number(plan.id) && row.documentationDefault===true)})), dateOfService, policy });
  const withPolicy = result => {
    if (policy.requireApprovedPlanForNotes !== false
      || !['treatment_plan_required', 'treatment_plan_expired'].includes(result.code)) return result;
    return { ...result, exceptionAllowed: true, exceptionAcknowledged: acknowledgePlanException === true };
  };
  const plan = scoped.find(row => Number(row.id) === Number(eligibility.planId)) || null;
  if (pendingRow) {
    const pending = scoped.find(plan => Number(plan.id) === Number(pendingRow.id));
    if (pending?.status === 'draft' && Number(pending.created_by_user_id) === Number(providerUserId)) {
      const readApproval = loadApproval || (await import('./treatmentPlanApproval.service.js')).getTreatmentPlanApproval;
      const approval = await readApproval(pending);
      const reference = pendingPlanForEncounter({ ...pending, ...approval }, dateOfService, policy);
      if (reference) {
        return {
          ...reference, eligible: false, code: 'treatment_plan_pending_supervisor',
          exceptionAllowed: true, exceptionAcknowledged: acknowledgePlanException === true,
          pendingPlanId: pending.id,
          message: 'Acknowledge that this treatment plan is awaiting supervisor approval before using it for this note.',
          ...(includePlan ? { plan: null, referencePlan: pending } : {})
        };
      }
    }
  }
  if (!referencePlanId) return withPolicy(includePlan ? { ...eligibility, plan } : eligibility);
  const referencePlan = scoped.find(row => Number(row.id) === Number(referencePlanId) && isEncounterPlanReference(row, dateOfService));
  if (!referencePlan) throw Object.assign(new Error('The selected treatment plan is unavailable for this encounter. Choose a plan from treatment plan history.'), { status: 409 });
  // An explicit selection is scoped to the same chart and uses the same date,
  // approval and renewal checks as the provider's automatic documentation plan.
  const selected = evaluateTreatmentPlanForEncounter({ plans: [referencePlan], selectedPlanId:referencePlan.id, dateOfService, policy });
  // An explicit alternative is the plan for this note; it does not rewrite the provider's default.
  return withPolicy(includePlan ? { ...selected, plan:referencePlan, referencePlan } : selected);
}

export async function assertEncounterTreatmentPlanEligibility(input) {
  const eligibility = await loadEncounterTreatmentPlanEligibility(input);
  if (!eligibility.eligible && !eligibility.exceptionAcknowledged) {
    const message = eligibility.exceptionAllowed && !eligibility.pendingPlanId
      ? 'Acknowledge that this encounter has no eligible approved treatment plan before continuing.'
      : eligibility.message;
    throw Object.assign(new Error(message), { status: 422, code: eligibility.code, details: { treatmentPlanEligibility: eligibility } });
  }
  return eligibility;
}
