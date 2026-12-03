import pool from '../config/database.js';
import { buildPublicAppUrl } from '../utils/publicPortalUrl.js';

const label = Object.freeze({
  application: 'Application received',
  prehire_invite: 'Pre-hire invitation sent',
  prehire_complete: 'Pre-hire submitted',
  onboarding_invite: 'Onboarding invitation sent',
  onboarding_complete: 'Onboarding submitted',
  active: 'Employee activated'
});
export const HIRE_MONITOR_TEMPLATE = 'hire_monitor_notice';
const mailbox = value => String(value || '').trim().toLowerCase();

export function validHireMonitorAddress(value, sender) {
  const from = mailbox(sender);
  const domain = from.split('@')[1];
  return !!domain && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) &&
    mailbox(value) === `monitor@${domain}` && mailbox(value) !== from;
}

export async function queueHireMonitor({ agencyId, userId, type, key = type }, db = pool) {
  if (!Object.hasOwn(label, type)) return;
  const [rows] = await db.execute('SELECT monitor_email FROM hire_followup_settings WHERE agency_id=?', [agencyId]);
  const monitor = rows?.[0]?.monitor_email;
  if (!monitor) return;
  await db.execute(`INSERT IGNORE INTO hire_monitor_notices (agency_id,user_id,event_key,event_type,monitor_email)
    VALUES (?,?,?,?,?)`, [agencyId, userId, key, type, monitor]);
}

export function hireMonitorMessage(row) {
  const title = label[row.event_type];
  const path = row.event_type === 'application'
    ? `admin/hiring/applicants?agencyId=${row.agency_id}`
    : `admin/hiring/people/${row.user_id}/packages?agencyId=${row.agency_id}`;
  return { subject: title, text: `${title} in ${row.name}.\n\nOpen Plotline to review: ${buildPublicAppUrl(row, path)}` };
}

const monitorSource = `SELECT n.*,a.name,a.slug,a.custom_domain,a.feature_flags,s.monitor_email AS current_monitor
    FROM hire_monitor_notices n JOIN agencies a ON a.id=n.agency_id
    JOIN hire_followup_settings s ON s.agency_id=a.id
    JOIN user_agencies ua ON ua.user_id=n.user_id AND ua.agency_id=n.agency_id AND ua.is_active=1
    WHERE a.is_active=1 AND COALESCE(a.is_archived,0)=0`;

async function verifiedSender(row, db) {
  const flags = typeof row.feature_flags === 'string' ? JSON.parse(row.feature_flags) : row.feature_flags;
  const senderId = Number(flags?.peopleOperationsSubmissionReview?.senderIdentityId);
  if (row.current_monitor !== row.monitor_email || !Object.hasOwn(label, row.event_type) ||
      flags?.peopleOperationsSubmissionNotificationsEnabled !== true || !senderId) return null;
  const { peopleOperationsSenders } = await import('./peopleOperationsSubmissionNotifications.service.js');
  const senders = await peopleOperationsSenders(row.agency_id, db);
  return senders.find(item => item.id === senderId && item.ready && validHireMonitorAddress(row.monitor_email, item.email)) || null;
}

// Approval and retry must use the current reviewed sender and saved monitor
// address. A generic mail request cannot turn this receipt into a new send.
export async function assertHireMonitorDelivery({ templateType, agencyId, senderIdentityId, to, cc, bcc, existingCommunicationId }, db = pool) {
  if (templateType !== HIRE_MONITOR_TEMPLATE) return;
  const [[row]] = await db.execute(`${monitorSource} AND n.communication_id=?`, [existingCommunicationId || 0]);
  const sender = row && ['sending','held'].includes(row.status) ? await verifiedSender(row, db) : null;
  if (!sender || Number(row.agency_id) !== Number(agencyId) || sender.id !== Number(senderIdentityId) ||
      mailbox(to) !== mailbox(sender.email) || cc || mailbox(bcc) !== row.monitor_email) {
    throw Object.assign(new Error('Review the saved hiring notice, People Operations sender and monitoring group before delivery.'), { status: 409 });
  }
}

export async function deliverHireMonitorNotices(db = pool) {
  const [rows] = await db.execute(`${monitorSource} AND n.status='pending' ORDER BY n.id LIMIT 60`);
  if (!rows.length) return;
  const { sendEmailFromIdentity } = await import('./unifiedEmail/unifiedEmailSender.service.js');
  const { notificationTransportReceipt } = await import('../utils/notificationTransportReceipt.js');
  const { default: UserCommunication } = await import('../models/UserCommunication.model.js');
  for (const row of rows) {
    const [claim] = await db.execute("UPDATE hire_monitor_notices SET status='sending' WHERE id=? AND status='pending'", [row.id]);
    if (!claim.affectedRows) continue;
    let outcome = 'held';
    try {
      const sender = await verifiedSender(row, db);
      if (row.current_monitor !== row.monitor_email) outcome = 'skipped';
      else if (sender) {
        const message = hireMonitorMessage(row);
        const comm = await UserCommunication.create({
          agencyId: row.agency_id, channel: 'email', templateType: HIRE_MONITOR_TEMPLATE,
          subject: message.subject, body: message.text, recipientAddress: sender.email, deliveryStatus: 'pending',
          metadata: { senderIdentityId: sender.id, bcc: row.monitor_email, hireMonitorNoticeId: row.id }
        });
        await db.execute('UPDATE hire_monitor_notices SET communication_id=? WHERE id=?', [comm.id, row.id]);
        const result = await sendEmailFromIdentity({
          agencyId: row.agency_id, senderIdentityId: sender.id, to: sender.email, bcc: row.monitor_email,
          templateType: HIRE_MONITOR_TEMPLATE, source: 'auto', existingCommunicationId: comm.id, preloggedReceipt: true, ...message
        });
        if (notificationTransportReceipt(result, row.agency_id).accepted) outcome = 'sent';
      }
    } catch (error) {
      console.warn('[hire-monitor] Delivery needs review', row.id, error.code || error.name);
    }
    await db.execute(`UPDATE hire_monitor_notices SET status=? WHERE id=? AND status='sending'`, [outcome, row.id]);
  }
}

export async function recordHireMonitorDelivered(communicationId, db = pool) {
  await db.execute(`UPDATE hire_monitor_notices SET status='sent'
    WHERE communication_id=? AND status IN ('sending','held')`, [communicationId]);
}
