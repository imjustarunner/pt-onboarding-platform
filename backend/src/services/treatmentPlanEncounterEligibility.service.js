import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import { loadRenewalPolicy } from './treatmentPlanRenewal.service.js';
import { evaluateTreatmentPlanForEncounter, isEncounterPlanReference } from '../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';
import {providerDocumentationPlans} from './providerTreatmentPlan.service.js';

export async function loadEncounterTreatmentPlanEligibility({ agencyId, clientId, providerUserId, dateOfService, includePlan = false, referencePlanId = null, planModel = ClinicalTreatmentPlan, policyLoader = loadRenewalPolicy, scopePlans=providerDocumentationPlans } = {}) {
  const allRows = await planModel.listByClient({ agencyId, clientId });
  const rows = await scopePlans({agencyId,clientId,providerUserId,dateOfService,plans:allRows});
  const automaticIds=new Set((rows||[]).map(row=>Number(row.id)));
  const selectedRows=(allRows||[]).filter(row=>automaticIds.has(Number(row.id)) || Number(row.id)===Number(referencePlanId));
  const policy = rows?.length ? await policyLoader(agencyId) : {};
  const plans = await Promise.all(selectedRows.filter(row => !['draft', 'discarded', 'void', 'deleted', 'inactive'].includes(String(row.status || '').toLowerCase())).map(row => planModel.findById(row.id)));
  const scoped = plans.filter(plan => plan && Number(plan.agency_id) === Number(agencyId) && Number(plan.client_id) === Number(clientId));
  const eligibility = evaluateTreatmentPlanForEncounter({ plans: scoped.filter(plan=>automaticIds.has(Number(plan.id))), dateOfService, policy });
  if (!includePlan) return eligibility;
  const plan = scoped.find(plan => Number(plan.id) === Number(eligibility.planId)) || null;
  if (!referencePlanId) return { ...eligibility, plan };
  const referencePlan = scoped.find(row => Number(row.id) === Number(referencePlanId) && isEncounterPlanReference(row, dateOfService));
  if (!referencePlan) throw Object.assign(new Error('The selected treatment plan is unavailable for this encounter. Choose a plan from treatment plan history.'), { status: 409 });
  return { ...eligibility, plan, referencePlan };
}

export async function assertEncounterTreatmentPlanEligibility(input) {
  const eligibility = await loadEncounterTreatmentPlanEligibility(input);
  if (!eligibility.eligible) throw Object.assign(new Error(eligibility.message), { status: 422, code: eligibility.code, details: { treatmentPlanEligibility: eligibility } });
  return eligibility;
}
