import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import IntakeSubmission from '../models/IntakeSubmission.model.js';
import IntakeLink from '../models/IntakeLink.model.js';
import Agency from '../models/Agency.model.js';
import UserCommunication from '../models/UserCommunication.model.js';
import Task from '../models/Task.model.js';
import { ENROLLMENT_EMAIL_NOTICE_VERSION, getIntakeCommunicationChoices } from './intakeCommunicationChoices.service.js';
import { enrollmentReceiptPortalAction } from './enrollmentReceiptPortal.service.js';
import { resolveIntakeFormLocale } from '../utils/intakeFieldLabels.js';
import { enrollmentConfirmationContent } from './enrollmentReceiptContent.js';
export { enrollmentConfirmationContent } from './enrollmentReceiptContent.js';

export const ENROLLMENT_CONFIRMATION_TYPE = 'enrollment_submission_confirmation';
const address = value => String(value || '').trim().toLowerCase();

function priorOutcome(row, content) {
  const sent = ['sent','delivered'].includes(row.delivery_status);
  const queued = row.delivery_status === 'pending';
  return { sent, queued, pendingApproval: queued, skipped: row.delivery_status === 'skipped',
    reason: row.error_message || (sent ? null : 'previous_delivery_attempt'), communicationId: row.id,
    id: sent ? row.external_message_id || `record:${row.id}` : null, deduplicated: true, content };
}

// One receipt per submission/recipient, including multi-child and concurrent finalization.
// A recorded failure is reviewed/retried deliberately, never resent by page refresh.
export async function sendEnrollmentReceiptOnce(message, send, deps = {}) {
  const db = deps.db || pool;
  const submissions = deps.submissions || IntakeSubmission;
  const communications = deps.communications || UserCommunication;
  const agencies = deps.agencies || Agency;
  const tasks = deps.tasks || Task;
  if (!message.intakeSubmissionId) return send(message);
  const submission = await submissions.findById(message.intakeSubmissionId);
  if (!submission || submission.status !== 'submitted' || address(submission.signer_email) !== address(message.to)) {
    throw new Error('The completed enrollment and its signer must match the confirmation.');
  }
  const cp = getIntakeCommunicationChoices(submission.intake_data);
  if (cp?.agencyId && Number(cp.agencyId) !== Number(message.agencyId)) throw new Error('The enrollment belongs to a different agency.');
  const storedData = typeof submission.intake_data === 'string' ? JSON.parse(submission.intake_data) : submission.intake_data;
  // Staff recovery preserves an unknown historical signature time. Its separate
  // server-owned processing annotation still enforces essential-mail choices.
  const reviewedSavedChoice = storedData?.staffAcceptance?.source === 'saved_family_draft' && !!cp?.processedAt;
  const modern = cp?.emailNoticeVersion === ENROLLMENT_EMAIL_NOTICE_VERSION && cp.signatureAccepted === true && (!!cp.signedAt || reviewedSavedChoice)
    && Number(cp.agencyId) === Number(message.agencyId);
  const staffFollowUp = storedData?.staffAcceptance?.source === 'saved_family_draft' ? storedData.staffAcceptance : null;
  const insuranceFollowUp = staffFollowUp?.insuranceDeferred === true;
  const useEssentialReceipt = modern || insuranceFollowUp;
  const automaticEmailOff = (useEssentialReceipt && cp?.noAutomaticEmail === true) || staffFollowUp?.automaticEmailAllowed === false;
  let content = { templateType: message.templateType, subject: message.subject, text: message.text, html: message.html, attachments: message.attachments };
  if (useEssentialReceipt) content = enrollmentConfirmationContent();
  const lock = `enrollment-receipt:${createHash('sha256').update(`${message.agencyId}:${submission.id}:${address(message.to)}`).digest('hex').slice(0,40)}`;
  const connection = await db.getConnection();
  let locked = false, receipt = null, delivered = null;
  try {
    const [[claim]] = await connection.execute('SELECT GET_LOCK(?,10) AS acquired', [lock]);
    if (!Number(claim?.acquired)) return { sent: false, queued: true, reason: 'confirmation_in_progress', content };
    locked = true;
    const [[prior]] = await connection.execute(`SELECT id,delivery_status,external_message_id,error_message FROM user_communications
      WHERE agency_id=? AND channel='email' AND recipient_address=?
        AND template_type IN ('intake_packet_completion','enrollment_submission_confirmation')
        AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.intakeSubmissionId'))=? ORDER BY id DESC LIMIT 1`,
    [message.agencyId, message.to, String(submission.id)]);
    if (prior) return priorOutcome(prior, content);
    let intakeLink = null;
    if (useEssentialReceipt) {
      const agency = await agencies.findById(message.agencyId);
      intakeLink = await (deps.links || IntakeLink).findById(submission.intake_link_id);
      const action = automaticEmailOff ? {} : await (deps.portalAction || enrollmentReceiptPortalAction)({
        submission, agency, to: message.to, enrollmentChannel: message.enrollmentChannel, schoolOrganizationId: message.schoolOrganizationId
      }, { db: connection });
      content = enrollmentConfirmationContent({ ...action, agencyName: agency?.name,
        locale: resolveIntakeFormLocale(intakeLink, submission.intake_data), school: !!message.schoolOrganizationId, insuranceFollowUp });
    }
    receipt = await communications.create({ agencyId: message.agencyId, clientId: message.clientId || submission.client_id,
      userId: submission.guardian_user_id || null, templateType: content.templateType, channel: 'email',
      subject: content.subject, body: content.html || content.text || '', recipientAddress: message.to,
      metadata: { intakeSubmissionId: submission.id, intakeLinkId: message.intakeLinkId || submission.intake_link_id, source: 'auto' } });
    const contactReviewNeeded = modern && (cp.alternativeContactInstructions
      || (cp.noRoutineCalls && cp.emailPreference === 'no' && cp.smsPreference === 'no' && cp.providerTextingOptIn !== 'yes'));
    if (automaticEmailOff || contactReviewNeeded) {
      const [[existingTask]] = await connection.execute("SELECT id FROM tasks WHERE assigned_to_agency_id=? AND source_ref_type='enrollment_contact_preferences' AND source_ref_id=? LIMIT 1", [message.agencyId, String(submission.id)]);
      const taskActorUserId = message.generatedByUserId || staffFollowUp?.staffUserId || submission.guardian_user_id || intakeLink?.created_by_user_id || null;
      if (!existingTask && !taskActorUserId) throw new Error('An enrollment contact-review task requires a guardian or initiating staff member.');
      if (!existingTask) await tasks.create({ taskType: 'custom', title: 'Review enrollment contact preferences',
        description: `Enrollment #${submission.id}; client #${message.clientId || submission.client_id || 'unlinked'}.\nAutomatic email: ${automaticEmailOff ? 'declined' : 'per preferences'}.\nRoutine calls: ${cp?.noRoutineCalls ? 'declined' : 'not declined'}.\n${staffFollowUp?.communicationsDeferred ? "Confirm the family's contact preferences and agree on a safe contact method." : "Review the signed communication choices and agree on a safe contact method."}\n${cp?.alternativeContactInstructions || 'No alternate instructions provided.'}`,
        encryptDescription: true, assignedByUserId: taskActorUserId, assignedToAgencyId: message.agencyId, assignedToRole: 'support', urgency: 'high',
        sourceRefType: 'enrollment_contact_preferences', sourceRefId: String(submission.id),
        metadata: { clientId: message.clientId || submission.client_id, submissionId: submission.id }, categories: ['client'] });
    }
    let result;
    if (automaticEmailOff) result = { sent: false, skipped: true, reason: 'enrollment_automatic_email_off' };
    else result = await send({ ...message, ...content, existingCommunicationId: receipt.id, preloggedReceipt: true });
    delivered = result;
    const status = result.sent ? 'sent' : result.queued || result.pendingApproval ? 'pending' : result.skipped ? 'skipped' : 'failed';
    // Transport metadata may be replaced when marked sent; keep the deduplication key.
    await connection.execute(`UPDATE user_communications SET delivery_status=?, error_message=?,
      metadata=JSON_SET(COALESCE(metadata,JSON_OBJECT()),'$.intakeSubmissionId',?,'$.intakeLinkId',?) WHERE id=? AND agency_id=?`,
    [status, result.reason || null, submission.id, message.intakeLinkId || submission.intake_link_id, receipt.id, message.agencyId]);
    return { ...result, communicationId: receipt.id, content };
  } catch (error) {
    // Provider acceptance is final even if updating our receipt is interrupted.
    // Keep the reserved record; never describe a known send as a failed delivery.
    if (delivered?.sent) {
      console.warn('[enrollment confirmation] Receipt update pending for communication', receipt.id);
      return { ...delivered, communicationId: receipt.id, content };
    }
    if (receipt?.id) {
      error.communicationId = receipt.id;
      await connection.execute("UPDATE user_communications SET delivery_status='failed',error_message=? WHERE id=? AND agency_id=?",
        [String(error.message || 'Confirmation not accepted').slice(0,500), receipt.id, message.agencyId]);
    }
    throw error;
  } finally {
    try { if (locked) await connection.execute('SELECT RELEASE_LOCK(?)', [lock]); }
    finally { connection.release(); }
  }
}
