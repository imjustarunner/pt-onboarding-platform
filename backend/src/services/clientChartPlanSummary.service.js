import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import { isIntakeAutoTreatmentPlan, isPacketBootstrapDraftPlan } from './treatmentPlanPrecedence.service.js';
import { treatmentPlanDate, compareTreatmentPlanVersions } from '../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';

export function chartPlanSummary(plans = []) {
  const authored = plans.filter(plan => !isIntakeAutoTreatmentPlan(plan) && !isPacketBootstrapDraftPlan(plan)
    && !['discarded','void','deleted','inactive','superseded'].includes(String(plan.status).toLowerCase()));
  const approved = authored.filter(plan => ['active','final','finalized','signed','approved','completed'].includes(String(plan.status).toLowerCase()));
  const plan = [...(approved.length ? approved : authored)].sort(compareTreatmentPlanVersions)[0];
  return plan ? { onFile:true, date:treatmentPlanDate(plan.effective_date || plan.created_at), reviewPending:!approved.length, status:plan.status } : { onFile:false, date:null, reviewPending:false };
}

export async function loadClientChartPlanSummary(context) {
  return chartPlanSummary(await ClinicalTreatmentPlan.listByClient(context));
}
