import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import Agency from '../models/Agency.model.js';
import IntakeLink from '../models/IntakeLink.model.js';
import IntakeSubmission from '../models/IntakeSubmission.model.js';
import UserActivityLog from '../models/UserActivityLog.model.js';
import UserCommunication from '../models/UserCommunication.model.js';
import { isValidEnrollmentEmail } from '../../../frontend/src/navigation/tutoringEnrollmentPolicy.js';
import { buildEnrollmentSessionUrl } from './intakeUnfinishedReminder.service.js';
import { sendEnrollmentPortalEmail } from './enrollmentPortalEmail.service.js';
import { agencyMatchSql } from './unfinishedDigitalForms.service.js';

export const SCHOOL_RECOVERY_EMAIL = 'enrollment_unfinished_reminder_recovery';
export const SCHOOL_RECOVERY_ACTIVITY = 'school_enrollment_follow_up';
const reasons = new Set(['system_interruption', 'family_requested', 'staff_follow_up']);
const address = value => String(value || '').trim().toLowerCase();
const fail = (status, message) => Object.assign(new Error(message), { status });
const digest = token => createHash('sha256').update(token).digest('hex');
const date = value => value ? new Date(value).getTime() : null;
export const recoverySessionHash = digest;

export function schoolRecoveryEmailEligibility(submission, link, reason, now = Date.now()) {
  const data = typeof submission.intake_data === 'string' ? JSON.parse(submission.intake_data) : submission.intake_data || {};
  const savedEmail = address(data.guardian?.email || data.progressSnapshot?.guardian?.email);
  const signer = address(submission.signer_email);
  const preferences = data.responses?.submission?.communicationPreferences || data.submission?.communicationPreferences;
  if (Number(link.is_active) !== 1 || !link.public_key) return { error: 'The original school form is no longer available.' };
  if (submission.co_guardian_invite_id || data.portalEnrollment || Number(link.custom_messages?.clientUpdateRequestId)
    || Number(link.attach_client_id) || link.bound_client_id || String(link.form_type || 'intake') !== 'intake') {
    return { error: 'This form uses a separate family or invitation link.' };
  }
  if (!submission.session_token) return { error: 'No resume session is available. Check with the family before creating a new enrollment.' };
  if (!isValidEnrollmentEmail(signer) || savedEmail && signer !== savedEmail) return { error: 'Verify the saved parent email before sending a private link.' };
  if (preferences?.noAutomaticEmail === true) return { error: 'The family chose another contact method. Record follow-up and contact them through that method.' };
  if (submission.reminder_opt_out_at && reason !== 'family_requested') {
    return { error: 'The family stopped reminder emails. Choose Family requested a resume link only if they asked you to send this one.' };
  }
  return { email: signer, expired: !submission.draft_expires_at || date(submission.draft_expires_at) <= now };
}

export function createSchoolEnrollmentRecovery({ db = pool, submissions = IntakeSubmission, links = IntakeLink,
  agencies = Agency, communications = UserCommunication, activities = UserActivityLog, send = sendEnrollmentPortalEmail } = {}) {
  return async function recover({ agencyId, submissionId, actor, action, reason, recipient }) {
    if (!reasons.has(reason) || !['follow_up', 'email_resume'].includes(action)) throw fail(400, 'Choose a reason and a recovery action.');
    const [[scope]] = await db.execute(`SELECT s.intake_link_id FROM intake_submissions s JOIN intake_links il ON il.id=s.intake_link_id
      WHERE s.id=? AND il.scope_type='school' AND ${agencyMatchSql()} LIMIT 1`, [submissionId, agencyId]);
    if (!scope) throw fail(404, 'School enrollment not found in this agency.');
    const connection = await db.getConnection();
    const lockName = `school-enrollment-recovery:${submissionId}`;
    let locked = false;
    try {
      const [[claimed]] = await connection.execute('SELECT GET_LOCK(?, 0) AS acquired', [lockName]);
      if (!Number(claimed?.acquired)) throw fail(409, 'A recovery action is already in progress for this form.');
      locked = true;
      const submission = await submissions.findById(submissionId);
      const link = await links.findById(scope.intake_link_id);
      if (!submission || !link || Number(submission.intake_link_id) !== Number(link.id)
        || submission.school_organization_id && Number(submission.school_organization_id) !== Number(link.organization_id)) {
        throw fail(409, 'The school enrollment changed. Refresh and try again.');
      }
      if (!['started', 'consented'].includes(submission.status) || submission.submitted_at) throw fail(409, 'This form has already been submitted. Refresh the report.');
      const recordFollowUp = () => activities.logActivity({ actionType: SCHOOL_RECOVERY_ACTIVITY,
        userId: actor.id, agencyId, ipAddress: actor.ip, userAgent: actor.userAgent,
        metadata: { submissionId, action, reason, schoolOrganizationId: link.organization_id } });
      if (action === 'follow_up') {
        const event = await recordFollowUp();
        return { action, reason, recordedAt: new Date().toISOString(), auditId: event.id };
      }
      const eligibility = schoolRecoveryEmailEligibility(submission, link, reason);
      if (eligibility.error) throw fail(409, eligibility.error);
      const email = eligibility.email;
      if (address(recipient) !== email) throw fail(409, 'The saved parent address changed. Reopen the form and confirm the address.');
      const [[prior]] = await connection.execute(`SELECT id, delivery_status FROM user_communications
        WHERE agency_id=? AND template_type=? AND recipient_address=?
        AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.intakeSubmissionId'))=?
        AND (delivery_status='pending' OR generated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 MINUTE))
        ORDER BY id DESC LIMIT 1`, [agencyId, SCHOOL_RECOVERY_EMAIL, email, String(submissionId)]);
      if (prior) return { action, communicationId: prior.id, deliveryStatus: prior.delivery_status, alreadyRequested: true };
      const agency = await agencies.findById(agencyId);
      if (!agency?.id) throw fail(503, 'The school email sender could not be resolved.');
      const resumeUrl = await buildEnrollmentSessionUrl(agency, link.public_key, submission.session_token);
      const locale = String(link.language_code || '').startsWith('es') ? 'es' : 'en';
      const subject = locale === 'es' ? 'Continúe su inscripción escolar guardada' : 'Continue your saved school enrollment';
      const text = locale === 'es'
        ? `Puede continuar su inscripción escolar donde la dejó. Sus respuestas guardadas siguen disponibles. Este enlace es privado.${reason === 'system_interruption' ? ' Sabemos que un problema técnico pudo interrumpir su inscripción.' : ''}\n\n${resumeUrl}\n\nSi necesita ayuda, responda a este correo.`
        : `You can pick up your school enrollment where you left off. Your saved answers are still available. This link is private.${reason === 'system_interruption' ? ' We’re following up because a technical issue may have interrupted your enrollment.' : ''}\n\n${resumeUrl}\n\nReply to this email if you need help.`;
      const event = await recordFollowUp();
      // Extend the existing draft through a compare-and-set update. The saved
      // answers and browser session stay paired, including any older snapshots.
      const expires = eligibility.expired ? new Date(Date.now() + 72 * 60 * 60 * 1000) : new Date(submission.draft_expires_at);
      if (eligibility.expired) {
        const [updated] = await connection.execute(`UPDATE intake_submissions s JOIN intake_links il ON il.id=s.intake_link_id
          SET s.draft_expires_at=?
          WHERE s.id=? AND il.id=? AND il.is_active=1 AND ${agencyMatchSql()}
          AND s.status IN ('started','consented') AND s.submitted_at IS NULL
          AND BINARY s.session_token=? AND s.intake_data_hash <=> ? AND s.draft_expires_at <=> ?
          AND s.reminder_opt_out_at <=> ?`,
        [expires, submissionId, link.id, agencyId, submission.session_token, submission.intake_data_hash ?? null,
          submission.draft_expires_at ?? null, submission.reminder_opt_out_at ?? null]);
        if (!updated.affectedRows) throw fail(409, 'The saved form changed. Refresh before sending a link.');
      }
      const metadata = { source: 'manual', intakeSubmissionId: submissionId, intakeLinkId: link.id,
        recoveryReason: reason, auditId: event.id, recoverySessionHash: digest(submission.session_token) };
      const receipt = await communications.create({ agencyId, userId: submission.guardian_user_id || null,
        templateType: SCHOOL_RECOVERY_EMAIL, subject, recipientAddress: email, channel: 'email',
        body: 'Private school enrollment resume link requested.', generatedByUserId: actor.id, metadata });
      let deliveryStatus = 'pending';
      try {
        const result = await send({ agencyId, schoolOrganizationId: link.organization_id, schoolsTeamSender: true,
          locale, to: email, subject, text, linkUrl: resumeUrl, linkLabel: locale === 'es' ? 'Continuar inscripción' : 'Continue enrollment',
          source: 'manual', templateType: SCHOOL_RECOVERY_EMAIL, intakeSubmissionId: submissionId,
          generatedByUserId: actor.id, existingCommunicationId: receipt.id, preloggedReceipt: true, metadata });
        deliveryStatus = result.redirected ? 'redirected' : result.sent ? 'sent' : result.queued ? 'pending'
          : result.skipped || result.blocked ? 'skipped' : 'failed';
        // Preserve the enrollment reference after the sender records its own metadata.
        await connection.execute(`UPDATE user_communications SET metadata=JSON_MERGE_PATCH(COALESCE(metadata,JSON_OBJECT()),?)
          WHERE id=? AND agency_id=?`, [JSON.stringify(metadata), receipt.id, agencyId]);
        if (['skipped','failed'].includes(deliveryStatus)) await communications.updateDeliveryStatus(receipt.id, deliveryStatus, null, null, 'Resume email was not sent.');
      } catch {
        // A transport interruption may happen after acceptance. Leave the
        // reserved receipt available for review before a new send is attempted.
      }
      return { action, reason, communicationId: receipt.id, deliveryStatus, expiresAt: expires.toISOString(),
        recordedAt: new Date().toISOString(), auditId: event.id };
    } finally {
      try { if (locked) await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
      finally { connection.release(); }
    }
  };
}

export const recoverSchoolEnrollment = createSchoolEnrollmentRecovery();
