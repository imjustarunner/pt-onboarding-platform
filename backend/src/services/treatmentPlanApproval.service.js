import { planEventMonths, providerStatement } from './treatmentPlanEventMonth.js';
import { recordDocumentDiagnoses } from './clinicalDiagnosisSets.service.js';
import { readClientClinicalContext, publishPresentingProblem } from './clientClinicalContext.service.js';
import crypto from 'node:crypto';
import { treatmentPlanDate } from '../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';
import { mayPublishChartDiagnoses, upsertClinicalDiagnosis } from './clinicalDiagnosisAttach.service.js';
import pool from '../config/database.js';
import {agencyPlanToday} from './providerTreatmentPlan.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import SupervisorAssignment from '../models/SupervisorAssignment.model.js';
import { readStaffCareEligibility, requireStaffCareEligibility } from './staffCareEligibility.service.js';
import { isFullyLicensedCredentialText } from '../utils/credentialNormalization.js';
import { decryptFamilyBilling } from './familyBillingEncryption.service.js';

const fail = (message, status = 409, code = 'TREATMENT_PLAN_REVIEW_REQUIRED') => Object.assign(new Error(message), { status, code });
const SIGNING_ROLES = new Set(['provider', 'provider_plus', 'intern', 'intern_plus', 'supervisor', 'admin', 'super_admin']);
export async function treatmentPlanContentHash(plan) {
  const { guardianPlanRevision, sharedPlanGoals } = await import('./guardianPlanProgress.service.js');
  // An authored baseline is clinical plan content; later observed ratings are not.
  // Keep portal revision hashes stable for already-issued historical links.
  const baselines = sharedPlanGoals(plan).flatMap(goal => (goal.objectives || []).map(objective => [objective.id, objective.scale_start ?? null]));
  return crypto.createHash('sha256').update(JSON.stringify({ revision: guardianPlanRevision(plan), baselines })).digest('hex');
}
export function treatmentPlanApprovalState({ plan, contentHash, providerSignoff = null, supervisorReview = null, supervisorUserId = null, supervisorName = '', legacyHash = null, independent = false }) {
  const providerId = Number(plan.created_by_user_id);
  const providerApproved = !!providerSignoff && Number(providerSignoff.provider_user_id) === providerId && providerSignoff.content_hash === contentHash;
  const supervisorApproved = !!supervisorReview && supervisorReview.outcome === 'approved'
    && Number(supervisorReview.provider_user_id) === providerId
    && Number(supervisorReview.supervisor_user_id) !== providerId
    && (!supervisorUserId || Number(supervisorReview.supervisor_user_id) === Number(supervisorUserId))
    && [contentHash, legacyHash].filter(Boolean).includes(supervisorReview.content_hash);
  const supervisorRequired = !independent || !!supervisorUserId;
  return { contentHash, providerApproved, supervisorApproved, supervisorRequired, ready: providerApproved && (!supervisorRequired || supervisorApproved),
    changesRequested: supervisorReview?.outcome === 'changes_requested' && [contentHash, legacyHash].filter(Boolean).includes(supervisorReview.content_hash),
    providerSignedAt: providerApproved ? providerSignoff.signed_at : null,
    providerSignoff: providerApproved ? { providerUserId: Number(providerSignoff.provider_user_id), signedAt: providerSignoff.signed_at, statement: providerSignoff.statement || null, contentHash: providerSignoff.content_hash } : null,
    supervisorApprovedAt: supervisorApproved ? supervisorReview.created_at : null,
    supervisorSignoff: supervisorApproved ? { supervisorUserId: Number(supervisorReview.supervisor_user_id), signedAt: supervisorReview.created_at, contentHash: supervisorReview.content_hash } : null,
    providerUserId: providerId, supervisorUserId: supervisorUserId || null, supervisorName,
    legacyRecordOnFile: ['active', 'final', 'finalized'].includes(String(plan.status || '').toLowerCase()) && !providerSignoff,
    required: supervisorRequired ? ['provider', 'supervisor'] : ['provider'], quickSignEligible: false };
}
async function approvalAuthority(plan, { database = pool, supervisorModel = SupervisorAssignment, readCare = readStaffCareEligibility } = {}) {
  const supervisor = await supervisorModel.findBySuperviseeAndType(plan.created_by_user_id, plan.agency_id, 'clinical');
  const supervisorUserId = supervisor?.supervisor_id ? Number(supervisor.supervisor_id) : null;
  if (supervisorUserId) return { supervisorUserId, supervisorName: [supervisor.supervisor_first_name, supervisor.supervisor_last_name].filter(Boolean).join(' '), independent: false };
  const care = await readCare(plan.created_by_user_id, plan.agency_id, database);
  const independent = care.canProvideCare && SIGNING_ROLES.has(care.agencyRole)
    && !['intern', 'intern_plus'].includes(care.agencyRole) && isFullyLicensedCredentialText(care.credential);
  return { supervisorUserId, independent };
}

export async function getTreatmentPlanApproval(plan, dependencies = {}) {
  const { database = pool } = dependencies;
  const contentHash = await treatmentPlanContentHash(plan);
  const [providerResult, supervisorResult, authority] = await Promise.all([
    database.execute('SELECT * FROM clinical_treatment_plan_provider_signoffs WHERE agency_id=? AND client_id=? AND treatment_plan_id=? AND provider_user_id=? ORDER BY (content_hash=?) DESC,id DESC LIMIT 1', [plan.agency_id, plan.client_id, plan.id, plan.created_by_user_id, contentHash]),
    database.execute("SELECT * FROM clinical_document_reviews WHERE agency_id=? AND document_type='treatment_plan' AND document_id=? ORDER BY id DESC LIMIT 1", [plan.agency_id, plan.id]),
    approvalAuthority(plan, dependencies)
  ]);
  const approval = treatmentPlanApprovalState({ plan, contentHash, providerSignoff: providerResult[0]?.[0], supervisorReview: supervisorResult[0]?.[0], ...authority,
    legacyHash: crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex') });
  approval.eventMonths = planEventMonths(plan.planDiagnoses);
  const review = supervisorResult[0]?.[0];
  if (approval.changesRequested) approval.changeRequest = {
    feedback: decryptFamilyBilling(review.feedback_encrypted, `document-review:${plan.agency_id}:treatment_plan:${plan.id}`)?.feedback || '',
    requestedAt: review.created_at, supervisorUserId: Number(review.supervisor_user_id)
  };
  return approval;
}
export async function annotateProviderSignedDrafts(plans, dependencies = {}) {
  const { database = pool, model = ClinicalTreatmentPlan } = dependencies;
  const drafts = plans.filter(plan => plan.status === 'draft');
  if (!drafts.length) return;
  const [signoffs] = await database.execute(
    `SELECT treatment_plan_id, provider_user_id, content_hash, signed_at
     FROM clinical_treatment_plan_provider_signoffs WHERE agency_id=? AND client_id=?
       AND treatment_plan_id IN (${drafts.map(() => '?').join(',')})`,
    [drafts[0].agency_id, drafts[0].client_id, ...drafts.map(plan => plan.id)]
  );
  const byPlan = new Map();
  for (const signoff of signoffs) {
    const id = Number(signoff.treatment_plan_id);
    if (!byPlan.has(id)) byPlan.set(id, []);
    byPlan.get(id).push(signoff);
  }
  await Promise.all(drafts.filter(plan => byPlan.has(Number(plan.id))).map(async plan => {
    const current = await model.findById(plan.id);
    if (current?.status !== 'draft' || Number(current.agency_id) !== Number(plan.agency_id) || Number(current.client_id) !== Number(plan.client_id)) return;
    const hash = await treatmentPlanContentHash(current);
    const signature = byPlan.get(Number(plan.id)).find(signoff =>
      Number(signoff.provider_user_id) === Number(current.created_by_user_id) && signoff.content_hash === hash
    );
    if (signature) {
      plan.providerApproved = true;
      plan.providerSignedAt = signature.signed_at;
      const { supervisorUserId, supervisorName, independent } = await approvalAuthority(current, dependencies);
      plan.supervisorRequired = !independent || !!supervisorUserId;
      plan.supervisorUserId = supervisorUserId || null;
      plan.supervisorName = supervisorName || null;
    }
  }));
}

export async function assertTreatmentPlanShareApproval(plan, dependencies) {
  const approval = await getTreatmentPlanApproval(plan, dependencies);
  if (!approval.ready || plan.status === 'draft') throw fail('Complete the required signatures and finalize this treatment-plan version before sharing it for client approval.');
  return approval;
}
export async function attestTreatmentPlanProvider({ user, plan, contentHash, reviewedAndAccurate, acknowledgedEventMonths }, { database = pool, requireCare = requireStaffCareEligibility } = {}) {
  if (!user?.id || !SIGNING_ROLES.has(String(user.role || '').toLowerCase()) || Number(user.id) !== Number(plan.created_by_user_id)) throw fail('The plan author must review and attest to their own plan.', 403);
  await requireCare(user.id, plan.agency_id);
  const current = await treatmentPlanContentHash(plan);
  if (reviewedAndAccurate !== true || contentHash !== current) throw fail('Open the current treatment plan and confirm its accuracy before signing.');
  if (['discarded', 'superseded', 'void', 'deleted', 'inactive'].includes(String(plan.status || '').toLowerCase())) throw fail('This plan is no longer available for review.');
  const statement = providerStatement(plan.planDiagnoses, plan.effective_date || plan.created_at, acknowledgedEventMonths);
  await database.execute(`INSERT IGNORE INTO clinical_treatment_plan_provider_signoffs
    (agency_id,client_id,treatment_plan_id,provider_user_id,content_hash,statement) VALUES (?,?,?,?,?,?)`,
  [plan.agency_id, plan.client_id, plan.id, user.id, current, statement]);
  return current;
}
// Saved drafts are edited under the same chart lock as provider review. A later
// signoff failure leaves the entered month in the unsigned draft for retry.
export async function enterPlanEventMonths(input, dependencies = {}) {
  const { user, plan, eventMonths, contentHash, reviewedAndAccurate } = input;
  const { database = pool, clinicalDatabase = clinicalPool, requireCare = requireStaffCareEligibility } = dependencies;
  if (Number(user.id) !== Number(plan.created_by_user_id) || !SIGNING_ROLES.has(user.role)) throw fail('Only the plan author can edit these dates.', 403);
  await requireCare(user.id, plan.agency_id);
  if (!Array.isArray(eventMonths) || !eventMonths.length || eventMonths.length > 20 || reviewedAndAccurate !== true) throw fail('Review the dates before signing.');
  const conn = await clinicalDatabase.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('SELECT id FROM clinical_treatment_plans WHERE agency_id=? AND client_id=? AND id=? FOR UPDATE', [plan.agency_id, plan.client_id, plan.id]);
    const latest = await ClinicalTreatmentPlan.findById(plan.id, conn);
    if (!latest || latest.status !== 'draft' || await treatmentPlanContentHash(latest) !== contentHash) throw fail('Reopen the current unsigned plan before changing a date.');
    const [[signature]] = await database.execute('SELECT id FROM clinical_treatment_plan_provider_signoffs WHERE agency_id=? AND client_id=? AND treatment_plan_id=? LIMIT 1', [plan.agency_id,plan.client_id,plan.id]);
    if (signature) throw fail('Create a new revision to change a signed plan.');
    for (const entry of eventMonths) {
      const row = latest.planDiagnoses.find(row => row.icd10_code === entry?.code && /^F43\.2/.test(row.icd10_code));
      if (!row || row.stressor_event_month || !entry.month) throw fail('Review the current diagnosis and its missing date.');
      row.stressor_event_month = entry.month;
      await conn.execute('UPDATE clinical_treatment_plan_diagnoses SET stressor_event_month=? WHERE treatment_plan_id=? AND id=?', [entry.month, plan.id, row.id]);
    }
    providerStatement(latest.planDiagnoses, latest.effective_date || latest.created_at, input.acknowledgedEventMonths);
    await conn.commit();
    return latest;
  } catch (error) { await conn.rollback(); throw error; }
  finally { conn.release(); }
}

export async function finalizeTreatmentPlanProviderSignature(input, dependencies = {}) {
  await attestTreatmentPlanProvider(input, dependencies);
  const approval = await getTreatmentPlanApproval(input.plan, dependencies);
  const plan = approval.ready && !approval.supervisorRequired && input.plan.status === 'draft'
    ? await activateApprovedTreatmentPlan(input.plan, {...dependencies,actorUserId:input.user.id})
    : input.plan;
  return { plan, approval };
}

export const completeTreatmentPlanSupervisorApproval = (plan, dependencies) => activateApprovedTreatmentPlan(plan, dependencies);

async function activateApprovedTreatmentPlan(plan, dependencies = {}) {
  const database = dependencies.clinicalDatabase || clinicalPool;
  const connection = await database.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('SELECT id FROM clinical_treatment_plans WHERE agency_id=? AND client_id=? ORDER BY id FOR UPDATE', [plan.agency_id, plan.client_id]);
    const latest = await ClinicalTreatmentPlan.findById(plan.id, connection);
    if (!latest || await treatmentPlanContentHash(latest) !== await treatmentPlanContentHash(plan)) throw fail('The plan changed during review. Review its current content before approval.');
    const approval = await getTreatmentPlanApproval(latest, dependencies);
    if (!approval.ready) throw fail('Complete the required approval for the current treatment-plan content.');
    if (latest.status === 'draft') {
      const missing = planEventMonths(latest.planDiagnoses).filter(row => !row.month).map(row => row.code);
      const statement = providerStatement(latest.planDiagnoses, latest.effective_date || latest.created_at, missing);
      if (missing.length && approval.providerSignoff?.statement !== statement) {
        throw fail('This revision needs a provider acknowledgment of the missing precipitating event date.');
      }
    }
    if (latest.status === 'draft') await publishPresentingProblem({agencyId:latest.agency_id,clientId:latest.client_id,
      presentingProblem:latest.presentingProblem ?? latest.presenting_problem,actorUserId:latest.created_by_user_id},connection);
    const planDiagnoses = (latest.planDiagnoses || []).filter(row => !['R69', 'Z03.89'].includes(row.icd10_code));
    if (latest.status === 'draft' && planDiagnoses.length) {
      const documentationDate = treatmentPlanDate(latest.effective_date || latest.created_at);
      const scope = { agencyId: latest.agency_id, clientId: latest.client_id, documentationDate };
      if (documentationDate && await mayPublishChartDiagnoses(scope, connection)) {
        const before=(await readClientClinicalContext(scope,connection)).diagnoses;
        for (const row of planDiagnoses) {
          await upsertClinicalDiagnosis({
            ...scope, createdByUserId: latest.created_by_user_id, icd10Code: row.icd10_code,
            description: row.description, justification: row.justification, setPrimary: Number(row.is_primary) === 1
          }, { transaction: connection, documentationDate });
        }
        const codes=new Set(planDiagnoses.map(row=>row.icd10_code));
        await recordDocumentDiagnoses({...scope,actorUserId:latest.created_by_user_id},before,[...planDiagnoses,...before.filter(row=>!codes.has(row.icd10_code))],'plan:'+latest.id,connection);
      }
    }
    const [defaults]=await connection.execute(`SELECT a.* FROM clinical_provider_treatment_plan_assignments a
      JOIN clinical_treatment_plans p ON p.id=a.treatment_plan_id
      WHERE p.agency_id=? AND p.client_id=? AND p.created_by_user_id=? AND p.id<>?
       AND p.status IN ('active','final','finalized') AND a.effective_to IS NULL FOR UPDATE`,
      [plan.agency_id,plan.client_id,plan.created_by_user_id,plan.id]);
    const approvalDate=defaults.length?await (dependencies.today||agencyPlanToday)(plan.agency_id):null;
    const assignmentActor=Number(dependencies.actorUserId);
    if(defaults.length&&(!Number.isSafeInteger(assignmentActor)||assignmentActor<1))throw fail('The current approval actor is required to advance provider plan defaults.',403);
    for(const assignment of defaults){
      await connection.execute('UPDATE clinical_provider_treatment_plan_assignments SET effective_to=? WHERE id=?',[approvalDate,assignment.id]);
      await connection.execute(`INSERT INTO clinical_provider_treatment_plan_assignments(agency_id,client_id,provider_user_id,treatment_plan_id,effective_from,assigned_by_user_id)
        VALUES(?,?,?,?,?,?)`,[plan.agency_id,plan.client_id,assignment.provider_user_id,plan.id,approvalDate,assignmentActor]);
    }
    await connection.execute(`UPDATE clinical_treatment_plans SET status='superseded',was_active=1,updated_at=NOW()
      WHERE agency_id=? AND client_id=? AND id<>? AND created_by_user_id=?
        AND status IN ('active','final','finalized')`,
      [plan.agency_id, plan.client_id, plan.id, plan.created_by_user_id]);
    await connection.execute("UPDATE clinical_treatment_plans SET status='active',was_active=1,client_ack_status='awaiting_portal',updated_at=NOW() WHERE id=? AND agency_id=? AND client_id=? AND status='draft'", [plan.id, plan.agency_id, plan.client_id]);
    await connection.commit();
    return ClinicalTreatmentPlan.findById(plan.id);
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

export async function supervisorReviewablePlans(planCandidates, { agencyId, providerUserId }, database = pool) {
  const draftPlanIds = planCandidates.filter(plan => plan.status === 'draft' && Number(plan.created_by_user_id) === providerUserId)
    .map(plan => plan.id);
  const [providerSignoffs] = draftPlanIds.length ? await database.execute(
    `SELECT DISTINCT treatment_plan_id FROM clinical_treatment_plan_provider_signoffs
      WHERE agency_id=? AND provider_user_id=? AND treatment_plan_id IN (${draftPlanIds.map(() => '?').join(',')})`,
    [agencyId, providerUserId, ...draftPlanIds]
  ) : [[]];
  const signedPlanIds = new Set(providerSignoffs.map(row => Number(row.treatment_plan_id)));
  return planCandidates.filter(plan => plan.status !== 'draft' || signedPlanIds.has(Number(plan.id)));
}
