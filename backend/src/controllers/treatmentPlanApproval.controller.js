import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import { requireNarrivaClient } from '../services/narrivaAccess.service.js';
import { getTreatmentPlanApproval, finalizeTreatmentPlanProviderSignature, enterPlanEventMonths, treatmentPlanContentHash } from '../services/treatmentPlanApproval.service.js';
import { loadTreatmentPlanReview, recordTreatmentPlanReview } from '../services/narrivaTreatmentPlanReview.service.js';
import { withHistoricalImportLock } from '../services/ehrHistoricalImportLock.service.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';
import SupervisorAssignment from '../models/SupervisorAssignment.model.js';

async function scopedPlan(req) {
  const agencyId = Number(req.body?.agencyId || req.query?.agencyId), clientId = Number(req.body?.clientId || req.query?.clientId), planId = Number(req.params.planId);
  if (![agencyId, clientId, planId].every(value => Number.isSafeInteger(value) && value > 0)) throw Object.assign(new Error('Select the agency, client and plan.'), { status: 400 });
  const plan = await ClinicalTreatmentPlan.findById(planId);
  if (!plan || Number(plan.agency_id) !== agencyId || Number(plan.client_id) !== clientId) throw Object.assign(new Error('Treatment plan not found for this client and practice.'), { status: 404 });
  const assignment = await SupervisorAssignment.findBySuperviseeAndType(plan.created_by_user_id, agencyId, 'clinical');
  await requireNarrivaClient(req.user, agencyId, clientId, {
    authorizedNoteReviewer: Number(assignment?.supervisor_id) === Number(req.user.id)
      && Number(plan.created_by_user_id) !== Number(req.user.id)
  });
  return plan;
}
export async function getPlanApproval(req, res, next) {
  try {
    const plan = await scopedPlan(req);
    const approval = await getTreatmentPlanApproval(plan);
    const documentationReview = approval.providerApproved ? await loadTreatmentPlanReview(plan, approval.contentHash) : null;
    res.set('Cache-Control', 'no-store').json({ approval, documentationReview, planStatus: plan.status, canProviderSign: Number(plan.created_by_user_id) === Number(req.user.id) });
  }
  catch (error) { next(error); }
}
export async function signPlanProviderReview(req, res, next) {
  try {
    const scope = await scopedPlan(req);
    const { plan, approval } = await withHistoricalImportLock(scope.agency_id, scope.client_id, 'plan', async () => {
      const current = await ClinicalTreatmentPlan.findById(scope.id);
      if (!current) throw Object.assign(new Error('Treatment plan not found.'), { status: 404 });
      const input = { user: req.user, plan: current, contentHash: req.body.contentHash, reviewedAndAccurate: req.body.reviewedAndAccurate, acknowledgedEventMonths: req.body.acknowledgedEventMonths };
      if (req.body.eventMonths !== undefined) {
        input.plan = await enterPlanEventMonths({ ...input, eventMonths: req.body.eventMonths });
        input.contentHash = await treatmentPlanContentHash(input.plan);
      }
      return finalizeTreatmentPlanProviderSignature(input);
    });
    await logNoteAidChartEvent(req, { agencyId: plan.agency_id, clientId: plan.client_id, action: 'clinical_treatment_plan_provider_signed', metadata: { planId: plan.id, contentHash: approval.contentHash } });
    try { await (await import('../services/intakeTreatmentPlanWork.service.js')).completeIntakePlanWork(plan); }
    catch { console.warn('[treatment-plan] Provider signature recorded. My Work could not be updated.'); }
    try {
      await recordTreatmentPlanReview(plan, approval.contentHash);
    } catch (error) {
      console.warn('[treatment-plan] Documentation review could not be saved', error.code || 'unavailable');
    }
    const documentationReview = await loadTreatmentPlanReview(plan, approval.contentHash);
    res.set('Cache-Control', 'no-store').json({ approval, documentationReview, planStatus: plan.status });
  } catch (error) { next(error); }
}
