import { authorizeEnrollmentReview, positiveId, loadSavedSchoolEnrollmentReview } from '../services/savedSchoolEnrollmentReview.service.js';
import { withStaffEnrollmentAcceptance } from '../services/staffEnrollmentAcceptanceContext.js';
import { validateSavedSchoolEnrollment, finalizePublicIntake } from './publicIntake.controller.js';
import { readPacketCompletionDelivery } from '../services/packetCompletionNotification.service.js';
import UserActivityLog from '../models/UserActivityLog.model.js';
import IntakeSubmissionClient from '../models/IntakeSubmissionClient.model.js';
import { areAllIntakePacketsReady } from '../utils/multiChildIntake.js';
import { getUnfinishedDigitalFormsSnapshot } from '../services/unfinishedDigitalForms.service.js';
import { safeInt } from '../services/schoolCoverageMetrics.service.js';
import pool from '../config/database.js';
import { recoverSchoolEnrollment } from '../services/schoolEnrollmentRecovery.service.js';

function canViewReports(role) {
  const r = String(role || '').toLowerCase();
  return [
    'super_admin',
    'admin',
    'support',
    'staff',
    'clinical_practice_assistant',
    'provider_plus'
  ].includes(r);
}

async function resolveAgencyId(req) {
  const fromQuery = safeInt(req.query?.agencyId);
  const fromUser = safeInt(req.user?.agencyId || req.user?.agency_id);
  const agencyId = fromQuery || fromUser;
  if (!agencyId) return null;
  if (String(req.user?.role || '').toLowerCase() === 'super_admin') return agencyId;
  try {
    const uid = safeInt(req.user?.id);
    if (!uid) return agencyId;
    const [rows] = await pool.execute(
      `SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1`,
      [uid, agencyId]
    );
    if (rows?.[0]) return agencyId;
    if (fromUser === agencyId) return agencyId;
  } catch {
    /* fall through */
  }
  return fromUser || agencyId;
}

export const getSnapshot = async (req, res, next) => {
  try {
    if (!canViewReports(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const agencyId = await resolveAgencyId(req);
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    const snapshot = await getUnfinishedDigitalFormsSnapshot(agencyId, {
      scope: req.query?.scope || 'all',
      schoolOrganizationId: req.query?.schoolOrganizationId || req.query?.schoolId || null
    });
    return res.json(snapshot);
  } catch (err) {
    next(err);
  }
};

async function reviewAccess(req) {
  if (req.query?.agencyId != null && req.body?.agencyId != null && Number(req.query.agencyId) !== Number(req.body.agencyId)) throw Object.assign(new Error('The selected agency changed. Refresh before reviewing enrollment.'), { status: 403 });
  const agencyId = positiveId(req.query?.agencyId || req.body?.agencyId);
  await authorizeEnrollmentReview(req.user, agencyId);
  return agencyId;
}
async function loadReview(agencyId, submissionId) {
  return loadSavedSchoolEnrollmentReview({ agencyId, submissionId, validate: validateSavedSchoolEnrollment });
}
async function completionSummary(agencyId, loaded) {
  if (loaded.review.status !== 'submitted') return loaded.review;
  const { submission, review, payload } = loaded;
  const clients = await IntakeSubmissionClient.listBySubmissionId(submission.id);
  const packetReady = areAllIntakePacketsReady({ status: submission.status, intakeData: payload.intakeData,
    downloadUrl: !!submission.combined_pdf_path, clientBundles: clients.map(c => ({ clientId: c.client_id, downloadUrl: !!c.bundle_pdf_path })) });
  const submittedWhen = Date.parse(submission.submitted_at || '');
  const processingOverdue = !packetReady && Number.isFinite(submittedWhen) && Date.now() - submittedWhen > 10 * 60 * 1000;
  return { ...review, packetStatus: payload.intakeData.packetGeneration?.status === 'needs_review' || processingOverdue ? 'needs_review' : packetReady ? 'ready' : 'processing',
    confirmation: await readPacketCompletionDelivery(submission.id, agencyId) };
}
export const getSubmissionReadiness = async (req, res, next) => {
  try {
    const agencyId = await reviewAccess(req);
    const ids = req.body?.submissionIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 10 || ids.some(id => !positiveId(id))) return res.status(400).json({ error: { message: 'Choose 1–10 saved enrollments to review.' } });
    const reviews = [];
    for (const id of [...new Set(ids.map(Number))]) reviews.push(await completionSummary(agencyId, await loadReview(agencyId, id)));
    res.set('Cache-Control', 'no-store').json({ reviews });
  } catch (error) { next(error); }
};
export const acceptSavedEnrollment = async (req, res, next) => {
  try {
    const agencyId = await reviewAccess(req);
    const submissionId = positiveId(req.params.submissionId);
    if (!submissionId) return res.status(400).json({ error: { message: 'A valid enrollment reference is required.' } });
    const loaded = await loadReview(agencyId, submissionId);
    // A repeated click/status retry is read-only. Never resend an uncertain
    // confirmation or restart packet generation for an already submitted form.
    if (loaded.review.status === 'submitted') return res.json({ alreadySubmitted: true, review: await completionSummary(agencyId, loaded) });
    if (!loaded.review.ready) return res.status(409).json({ error: { message: 'This enrollment needs family action before staff can accept it.' }, review: loaded.review });
    if (req.body?.reviewed !== true || req.body?.revision !== loaded.review.revision) return res.status(409).json({ error: { message: 'The saved enrollment changed. Refresh and review it again before accepting.' }, review: loaded.review });
    const context = { submissionId, linkId: loaded.link.id, staffUserId: Number(req.user.id), agencyId, schoolOrganizationId: Number(loaded.link.organization_id),
      revision: loaded.review.revision, acceptedAt: new Date().toISOString(),
      originalConsentGivenAt: loaded.submission.consent_given_at || null, originalLastSavedAt: loaded.review.lastSavedAt || null,
      insuranceDeferred: loaded.review.insuranceFollowUp === true, communicationsDeferred: loaded.review.communicationsFollowUp === true,
      automaticEmailAllowed: loaded.review.automaticEmailAllowed !== false };
    // Record the real signed-in staff member; this endpoint is a human review
    // workflow, not an agent impersonating the parent or an administrator.
    await UserActivityLog.logActivity({ actionType: 'intake_approval', userId: req.user.id, agencyId,
      ipAddress: req.ip, userAgent: req.get('user-agent'), metadata: { kind: 'saved_enrollment_acceptance', phase: 'requested', ...context } });
    const finalizeRequest = Object.create(req);
    finalizeRequest.body = loaded.payload;
    finalizeRequest.params = { publicKey: loaded.link.public_key, submissionId: String(submissionId) };
    let code = 200, result;
    const response = { status(value) { code = value; return this; }, json(value) { result = value; return this; } };
    await withStaffEnrollmentAcceptance(finalizeRequest, context, () => finalizePublicIntake(finalizeRequest, response, error => { throw error; }));
    if (code >= 400) return res.status(code).json({ error: result?.error || { message: 'Enrollment processing did not complete. Refresh the saved enrollment status before retrying.' } });
    if (!result?.success) throw Object.assign(new Error('Enrollment processing returned no confirmed submission. Refresh its status before retrying.'), { status: 502 });
    // The native response may contain session credentials or signed download
    // URLs. Return only the staff receipt projection, never that raw response.
    const current = await loadReview(agencyId, submissionId);
    return res.json({ accepted: true, submissionId, review: await completionSummary(agencyId, current) });
  } catch (error) { next(error); }
};

export const recoverSavedSchoolEnrollment = async (req, res, next) => {
  try {
    const agencyId = await reviewAccess(req);
    const submissionId = positiveId(req.params.submissionId);
    if (!submissionId) return res.status(400).json({ error: { message: 'A valid school enrollment reference is required.' } });
    const { action, reason, recipient } = req.body || {};
    const result = await recoverSchoolEnrollment({ agencyId, submissionId, action, reason, recipient,
      actor: { id: req.user.id, ip: req.ip, userAgent: req.get('user-agent') } });
    return res.set('Cache-Control', 'no-store').json(result);
  } catch (error) { next(error); }
};
