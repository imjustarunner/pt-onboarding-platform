import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import { getTreatmentPlanApproval } from './treatmentPlanApproval.service.js';

// Provider signatures live in the operations database. Only current clinical
// drafts with a matching signature can appear as actionable plan reviews.
export async function pendingTreatmentPlanReviews(supervisorId, agencyIds, {
  database = pool, clinical = clinicalPool, model = ClinicalTreatmentPlan, approvalFor = getTreatmentPlanApproval
} = {}) {
  if (!agencyIds.length) return [];
  const [signed] = await database.execute(
    `SELECT DISTINCT s.treatment_plan_id, s.agency_id, s.client_id, s.provider_user_id,
       u.first_name, u.last_name, c.initials
     FROM clinical_treatment_plan_provider_signoffs s
     JOIN supervisor_assignments sa ON sa.agency_id=s.agency_id AND sa.supervisee_id=s.provider_user_id
       AND sa.supervisor_type='clinical' AND sa.supervisor_id=?
     JOIN user_agencies ua ON ua.agency_id=s.agency_id AND ua.user_id=sa.supervisor_id AND ua.is_active=1
     JOIN user_agencies pa ON pa.agency_id=s.agency_id AND pa.user_id=s.provider_user_id
     JOIN clients c ON c.id=s.client_id AND c.agency_id=s.agency_id
     JOIN users u ON u.id=s.provider_user_id
     WHERE s.agency_id IN (${agencyIds.map(() => '?').join(',')})`, [supervisorId,...agencyIds]);
  const result = [];
  for (let start=0; start<signed.length; start+=100) {
    const batch = signed.slice(start,start+100);
    const [drafts] = await clinical.execute(
      `SELECT id, agency_id, client_id, created_by_user_id FROM clinical_treatment_plans
       WHERE status='draft' AND id IN (${batch.map(() => '?').join(',')})`, batch.map(s=>s.treatment_plan_id));
    for (const draft of drafts) {
      const match = batch.find(s => Number(s.treatment_plan_id)===Number(draft.id) && Number(s.client_id)===Number(draft.client_id)
        && Number(s.agency_id)===Number(draft.agency_id) && Number(s.provider_user_id)===Number(draft.created_by_user_id));
      if (!match) continue;
      const plan = await model.findById(draft.id);
      if (plan?.status !== 'draft' || Number(plan.agency_id)!==Number(match.agency_id)
        || Number(plan.client_id)!==Number(match.client_id) || Number(plan.created_by_user_id)!==Number(match.provider_user_id)) continue;
      const approval = await approvalFor(plan);
      if (!approval.providerApproved || approval.supervisorApproved || approval.changesRequested || Number(approval.supervisorUserId)!==Number(supervisorId)) continue;
      result.push({id:'plan_'+plan.id, treatmentPlanId:plan.id, agencyId:plan.agency_id, clientId:plan.client_id,
        clientName:match.initials, providerId:plan.created_by_user_id, providerName:[match.first_name,match.last_name].filter(Boolean).join(' '),
        title:plan.title || 'Treatment plan', signedAt:approval.providerSignedAt, quickSignEligible:false});
    }
  }
  return result.sort((a,b)=>Date.parse(a.signedAt)-Date.parse(b.signedAt) || a.treatmentPlanId-b.treatmentPlanId);
}
