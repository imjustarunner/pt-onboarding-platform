import pool from '../config/database.js';
import IntakeSubmission from '../models/IntakeSubmission.model.js';
import IntakeLink from '../models/IntakeLink.model.js';
import { agencyMatchSql } from './unfinishedDigitalForms.service.js';
import { REMINDER_AGREE_TTL_MS } from './intakeUnfinishedReminder.service.js';
import { SCHOOL_RECOVERY_EMAIL, schoolRecoveryEmailEligibility, recoverySessionHash } from './schoolEnrollmentRecovery.service.js';

/** Recheck automatic enrollment reminders when a queued email is approved, too. */
export async function enrollmentReminderDeliveryGate({ templateType, intakeSubmissionId, existingCommunicationId, agencyId, to, cc, bcc }) {
  if (templateType === SCHOOL_RECOVERY_EMAIL) {
    const denied = { allowed: false, reason: 'school_enrollment_recovery_no_longer_eligible' };
    if (!existingCommunicationId || !agencyId || !to || cc || bcc) return denied;
    const [[receipt]] = await pool.execute(`SELECT recipient_address,metadata FROM user_communications
      WHERE id=? AND agency_id=? AND template_type=? AND delivery_status='pending'`, [existingCommunicationId, agencyId, SCHOOL_RECOVERY_EMAIL]);
    if (!receipt) return denied;
    const recipient = String(to).trim().toLowerCase();
    const meta = typeof receipt.metadata === 'string' ? JSON.parse(receipt.metadata) : receipt.metadata;
    if (!meta?.auditId || !meta.intakeSubmissionId || String(receipt.recipient_address || '').trim().toLowerCase() !== recipient) return denied;
    const [[scope]] = await pool.execute(`SELECT s.intake_link_id FROM intake_submissions s
      JOIN intake_links il ON il.id=s.intake_link_id WHERE s.id=? AND il.scope_type='school' AND ${agencyMatchSql()}`,
    [meta.intakeSubmissionId, agencyId]);
    if (!scope || Number(scope.intake_link_id) !== Number(meta.intakeLinkId)) return denied;
    const [row, link] = await Promise.all([IntakeSubmission.findById(meta.intakeSubmissionId), IntakeLink.findById(scope.intake_link_id)]);
    if (!row || !link || !['started','consented'].includes(row.status) || row.submitted_at || !row.session_token
      || recoverySessionHash(row.session_token) !== meta.recoverySessionHash
      || row.school_organization_id && Number(row.school_organization_id) !== Number(link.organization_id)) return denied;
    const eligibility = schoolRecoveryEmailEligibility(row, link, meta.recoveryReason);
    return !eligibility.expired && eligibility.email === recipient ? { allowed: true } : denied;
  }
  if (!/^enrollment_unfinished_reminder_(24h|72h|7d)$/.test(String(templateType || ''))) return { allowed: true };
  let id = Number(intakeSubmissionId) || null;
  if (!id && existingCommunicationId) {
    const [[communication]] = await pool.execute(`SELECT JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.intakeSubmissionId')) AS submission_id
      FROM user_communications WHERE id=? AND agency_id=?`, [existingCommunicationId, agencyId]);
    id = Number(communication?.submission_id) || null;
  }
  if (!id) return { allowed: false, reason: 'enrollment_reference_missing' };
  const [[row]] = await pool.execute(`SELECT s.status,s.submitted_at,s.session_token,s.reminder_consent_status,s.reminder_consent_at,s.reminder_opt_out_at,s.draft_expires_at
    FROM intake_submissions s JOIN intake_links il ON il.id=s.intake_link_id
    WHERE s.id=? AND ((il.scope_type='agency' AND il.organization_id=?) OR EXISTS
      (SELECT 1 FROM agency_schools a WHERE a.agency_id=? AND a.school_organization_id=il.organization_id AND a.is_active=1))`, [id, agencyId, agencyId]);
  const allowed = !!row && ['started','consented'].includes(row.status) && !row.submitted_at
    && row.reminder_consent_status === 'agreed' && !row.reminder_opt_out_at && !!row.session_token
    && (!row.reminder_consent_at || Date.now() - +new Date(row.reminder_consent_at) < REMINDER_AGREE_TTL_MS)
    && (!row.draft_expires_at || new Date(row.draft_expires_at).getTime() > Date.now());
  return { allowed, reason: allowed ? null : 'enrollment_reminder_no_longer_eligible' };
}
