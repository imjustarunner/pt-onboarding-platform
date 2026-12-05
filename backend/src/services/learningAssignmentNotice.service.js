import pool from '../config/database.js';
import Agency from '../models/Agency.model.js';
import EmailSenderIdentity from '../models/EmailSenderIdentity.model.js';
import { buildPublicAppUrl } from '../utils/publicPortalUrl.js';
import { publicUploadsUrlFromStoredPath } from '../utils/uploads.js';
import { referenceEmailFrame, referenceEmployerBrand } from './hiringReferenceEmail.service.js';
import { publicAppBaseUrl } from './contactReminderToken.service.js';
import { sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import { notificationTransportReceipt } from '../utils/notificationTransportReceipt.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

export function learningAssignmentEmail({ agency, firstName, title, assignerName, isSupervisor, photoPath }) {
  const { color } = referenceEmployerBrand(agency);
  const link = `${buildPublicAppUrl(agency, 'my-learning')}?learning=assigned`;
  const storedPhoto = publicUploadsUrlFromStoredPath(photoPath);
  const photoUrl = storedPhoto?.startsWith('/') ? `${publicAppBaseUrl()}${storedPhoto}` : storedPhoto;
  const avatar = /^https:\/\//i.test(photoUrl || '')
    ? `<td width="64" style="padding-right:14px"><img src="${escape(photoUrl)}" alt="" width="56" height="56" style="display:block;border-radius:50%;object-fit:cover"></td>` : '';
  const recipient = firstName || 'there';
  const assigner = assignerName || agency.name || 'People Operations';
  const role = isSupervisor ? 'Your supervisor' : 'Assigned by';
  const message = `${isSupervisor ? 'Your supervisor, ' : ''}${assigner} assigned you ${title}.`;
  const instructions = 'You can find this course in My Training on your dashboard.';
  return {
    subject: `Training assigned: ${String(title).replace(/[\r\n]+/g, ' ')}`,
    text: `Hi ${recipient},\n\n${message}\n${instructions}\n\nOpen My Training: ${link}`,
    html: referenceEmailFrame({
      agency, heading: 'Training has been assigned to you', marketing: false, departmentLabel: 'LEARNING',
      body: `<p>Hi ${escape(recipient)},</p><p>${isSupervisor ? 'Your supervisor, ' : ''}${escape(assigner)} assigned you <strong>${escape(title)}</strong>.</p>
        <table role="presentation" cellspacing="0" cellpadding="0" style="margin:20px 0"><tr>${avatar}<td><strong>${escape(assigner)}</strong><br><span style="font-size:13px;color:#546c62">${role}</span></td></tr></table>
        <p>${instructions}</p><p style="margin:24px 0"><a href="${escape(link)}" style="background:${color};color:#ffffff;padding:12px 20px;display:inline-block;border-radius:8px;text-decoration:none;font-weight:bold">Open My Training</a></p>`
    })
  };
}

async function senderFor(agencyId) {
  for (const key of ['people_operations', 'default_notifications', 'notifications']) {
    const identity = await EmailSenderIdentity.findByAgencyAndIdentityKey(agencyId, key);
    if (identity?.from_email && Number(identity.agency_id) === Number(agencyId)) return identity;
  }
  return null;
}

export async function processLearningAssignmentNotices() {
  const [rows] = await pool.execute(`SELECT l.id, l.agency_id, l.user_id, l.assigned_by_user_id,
    JSON_UNQUOTE(JSON_EXTRACT(l.definition_json, '$.title')) AS title,
    u.first_name, u.email, u.work_email, actor.first_name AS actor_first_name, actor.last_name AS actor_last_name,
    actor.profile_photo_path,
    EXISTS (SELECT 1 FROM supervisor_assignments s WHERE s.agency_id = l.agency_id
      AND s.supervisee_id = l.user_id AND s.supervisor_id = l.assigned_by_user_id) AS is_supervisor
    FROM company_document_learning l
    LEFT JOIN users u ON u.id = l.user_id AND u.is_active = 1 AND COALESCE(u.is_archived, 0) = 0 AND COALESCE(u.is_demo, 0) = 0
      AND u.terminated_at IS NULL AND UPPER(u.status) IN ('ONBOARDING', 'ACTIVE', 'ACTIVE_EMPLOYEE')
      AND COALESCE(u.is_assistant_account, 0) = 0
      AND EXISTS (SELECT 1 FROM user_agencies ua WHERE ua.user_id = l.user_id AND ua.agency_id = l.agency_id AND COALESCE(ua.is_active, 1) = 1)
    LEFT JOIN users actor ON actor.id = l.assigned_by_user_id
    WHERE l.assignment_email_status = 'queued' AND l.unassigned_at IS NULL AND l.purpose = 'assigned'
    ORDER BY l.id LIMIT 25`);
  for (const row of rows) {
    const [claim] = await pool.execute(`UPDATE company_document_learning SET assignment_email_status = 'sending'
      WHERE id = ? AND assignment_email_status = 'queued' AND unassigned_at IS NULL`, [row.id]);
    if (!claim.affectedRows) continue;
    let status = 'failed';
    try {
      const to = [row.work_email, row.email].map(address => String(address || '').trim())
        .find(address => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address));
      const agency = to && await Agency.findById(row.agency_id);
      const sender = agency && await senderFor(row.agency_id);
      if (sender && row.title) {
        const result = await sendEmailFromIdentity({
          senderIdentityId: sender.id, to, agencyId: row.agency_id, userId: row.user_id,
          source: 'auto', templateType: 'learning_assignment', generatedByUserId: row.assigned_by_user_id,
          ...learningAssignmentEmail({
            agency, firstName: row.first_name, title: row.title,
            assignerName: [row.actor_first_name, row.actor_last_name].filter(Boolean).join(' '),
            isSupervisor: Number(row.is_supervisor) === 1, photoPath: row.profile_photo_path
          })
        });
        if (result?.queued || result?.pendingApproval) status = 'pending';
        else if (notificationTransportReceipt(result, row.agency_id).accepted) status = 'sent';
      }
    } catch (error) {
      console.warn('[Learning assignment notice]', error.code || 'delivery_failed');
    }
    // A crash during delivery leaves an ambiguous claim for operator review.
    // Automatically resending it could email the employee twice.
    await pool.execute("UPDATE company_document_learning SET assignment_email_status = ? WHERE id = ? AND assignment_email_status = 'sending'", [status, row.id]);
  }
}
