import { appointmentNoticeKind, publicAppointmentNoticeKind } from '../utils/appointmentNoticeKind.js';
import pool from '../config/database.js';
import { appCommunicationVisibilitySql } from '../utils/externalTestingEmail.js';

import ClientGuardian from '../models/ClientGuardian.model.js';
import { resolveClientRecordAccess } from '../services/clientRecordAccess.service.js';
import {guardianContactRows,sharedHistoryRecipient} from '../services/guardianContactSharing.service.js';
import { maybeDecryptNotePayload } from '../services/clinicalNoteCrypto.service.js';

// Historical tables use both unicode_ci and 0900_ai_ci; JSON text uses bin.
// Normalize every text projection before UNION, without altering stored data.
const historyText = expression => `CONVERT(${expression} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;

const deliveryStatuses = new Set(['sent', 'delivered', 'failed', 'pending', 'sending', 'bounced', 'skipped', 'held', 'review', 'flagged', 'suppressed', 'superseded', 'queued', 'canceled', 'undelivered']);
// Project known operational explanations only; never expose arbitrary encrypted
// audit bodies or cancellation details through shared delivery history.
const schedulingExplanations = new Set([
  'Provider chose no email or text. See the signed cancellation record.',
  'Past appointment: record updated only. No cancellation notice, replacement offer, or rescheduling follow-up was sent.',
  'The selected notification channel is disabled for this practice.',
  'The provider turned off this move notice.',
  'This service has ended. Email and text notifications are disabled.',
  'Recurring appointment saved. Its booking confirmation is included with the next upcoming session; no separate message was queued for this future occurrence.',
  'A later schedule edit replaced this queued notification.',
  'Appointment or recipient is no longer eligible for this update.',
  'This booking is no longer upcoming. No booking confirmation was sent.',
  'Staff stopped this queued schedule notification.'
]);

function appointmentHistoryFields(row, clientId) {
  const sessionAudit = String(row.id).startsWith('session-');
  const storedCommunication = String(row.id).startsWith('email-');
  if (!sessionAudit && !storedCommunication) return row;
  let metadata = {};
  try {
    const raw = typeof row.appointment_metadata === 'string' ? row.appointment_metadata : JSON.stringify(row.appointment_metadata);
    metadata = JSON.parse(maybeDecryptNotePayload(raw)) || {};
  } catch { /* Unreadable or absent audit metadata is not evidence of sending. */ }
  if (storedCommunication) {
    const internal=row.channel==='in_app' && !row.recipient_address && ['skipped','suppressed','superseded'].includes(String(row.delivery_status));
    return { ...row, notification_type:internal?'internal_schedule_record':publicAppointmentNoticeKind(metadata.scheduleNoticeType) || row.notification_type,
      delivery_status:internal?'internal':row.delivery_status };
  }
  // A group appointment can have separate audits for different clients.
  if (metadata.clientId != null && Number(metadata.clientId) !== clientId) return null;
  const status = String(metadata.deliveryStatus ?? metadata.status ?? '').trim().toLowerCase();
  // Queue/series audit events are retained, but are not delivery attempts.
  const internal = metadata.scheduleNotice === true && row.channel === 'in_app'
    && !metadata.recipient && !['sent', 'delivered', 'failed'].includes(status);
  return { ...row,
    operation_id:metadata.operationId || null,actor_id:metadata.actorUserId || null,
    scheduling_reason:internal && schedulingExplanations.has(metadata.body) ? metadata.body : null,
    notification_type: internal ? 'internal_schedule_record' : metadata.scheduleNotice === true ? publicAppointmentNoticeKind(metadata.scheduleNoticeType) || appointmentNoticeKind(metadata.eventType, metadata.initialBooking) || 'session_change' : row.notification_type,
    recipient_address: typeof metadata.recipient === 'string' ? metadata.recipient.trim() || null : null,
    delivery_status: internal ? 'internal' : deliveryStatuses.has(status) ? status : 'unknown'
  };
}

export async function listClientNotificationHistory(req, res, next) {
  try {
    const clientId = Number(req.params.clientId || req.params.id);
    if (!Number.isSafeInteger(clientId) || clientId < 1) return res.status(400).json({ error: { message: 'Invalid client' } });
    if (req.guardianPreviewMode) return res.json({ notifications: [] });
    if (['client', 'client_guardian'].includes(req.user.role)) {
      // Both guardian and self relationships live in client_guardians.
      // There is no clients.user_id column in the current client schema.
      const link = await ClientGuardian.getLink({ clientId, guardianUserId: req.user.id });
      if (!link || !Number(link.access_enabled)) return res.status(403).json({ error: { message: 'Account access is required' } });
      const permissions = typeof link?.permissions_json === 'string' ? JSON.parse(link.permissions_json) : link?.permissions_json || {};
      if (permissions.noView || permissions.noViewOtherGuardian) return res.status(403).json({ error: { message: 'Account access is restricted' } });
    } else {
      const access = await resolveClientRecordAccess({ userId: req.user.id, role: req.user.role, clientId });
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    }
    const offset = Math.max(0, Math.min(Number.parseInt(req.query?.offset, 10) || 0, 1000000));
    const [rows] = await pool.execute(
      `SELECT ${historyText("CONCAT('email-', uc.id)")} AS id, ${historyText('uc.channel')} AS channel,
        ${historyText('uc.template_type')} AS notification_type, ${historyText('uc.recipient_address')} AS recipient_address,
        ${historyText('uc.delivery_status')} AS delivery_status,
        COALESCE(uc.sent_at, uc.generated_at) AS occurred_at, ${historyText('a.name')} AS organization_name,
        ${historyText('uc.metadata')} AS appointment_metadata
       FROM user_communications uc LEFT JOIN agencies a ON a.id = uc.agency_id WHERE uc.client_id = ? AND ${appCommunicationVisibilitySql('uc')}
         AND NOT EXISTS (SELECT 1 FROM co_guardian_invite_deliveries d WHERE d.communication_id=uc.id)
       UNION ALL
       SELECT ${historyText("CONCAT('guardian-invite-', d.id)")}, ${historyText("'email'")},
        ${historyText("CASE WHEN d.delivery_kind='reminder' THEN 'guardian_enrollment_reminder' ELSE 'guardian_enrollment_invitation' END")},
        ${historyText('d.recipient_email')},${historyText('d.delivery_status')},d.created_at,${historyText('a.name')},${historyText('NULL')}
       FROM co_guardian_invite_deliveries d JOIN co_guardian_invites i ON i.id=d.invite_id
       JOIN co_guardian_invite_clients ic ON ic.invite_id=i.id JOIN clients c ON c.id=ic.client_id AND c.agency_id=i.agency_id
       LEFT JOIN agencies a ON a.id=i.agency_id WHERE ic.client_id=?
       UNION ALL
       SELECT ${historyText("CONCAT('sms-', ml.id)")}, ${historyText("'sms'")},
        ${historyText("'session_or_service_notification'")}, ${historyText('ml.to_number')},
        ${historyText('ml.delivery_status')}, ml.created_at, ${historyText('a.name')},${historyText('NULL')}
       FROM message_logs ml LEFT JOIN agencies a ON a.id = ml.agency_id
       WHERE ml.client_id = ? AND ml.direction = 'OUTBOUND'
       UNION ALL
       SELECT ${historyText("CONCAT('session-', ac.id)")}, ${historyText('ac.channel')}, ${historyText('ac.kind')},
        ${historyText('NULL')}, ${historyText('NULL')},
        ac.created_at, ${historyText('a.name')},${historyText('ac.metadata_json')}
       FROM appointment_communications ac LEFT JOIN agencies a ON a.id = ac.agency_id
       WHERE ac.direction = 'outbound' AND EXISTS (SELECT 1 FROM appointment_participants ap WHERE ap.appointment_id = ac.appointment_id AND ap.client_id = ?)
       UNION ALL
       SELECT ${historyText("CONCAT('app-', n.id)")}, ${historyText("'in_app'")}, ${historyText('n.type')},
        ${historyText("CONCAT_WS(' ', u.first_name, u.last_name)")}, ${historyText("'delivered'")},
        n.created_at, ${historyText('a.name')},${historyText('NULL')}
       FROM notifications n LEFT JOIN users u ON u.id = n.user_id LEFT JOIN agencies a ON a.id = n.agency_id
       WHERE (n.related_entity_type = 'client' AND n.related_entity_id = ?)
         OR (n.related_entity_type = 'chat_thread' AND EXISTS (SELECT 1 FROM chat_threads t WHERE t.id = n.related_entity_id AND t.client_id = ?))
         OR (n.related_entity_type = 'support_ticket' AND EXISTS (SELECT 1 FROM support_tickets st WHERE st.id = n.related_entity_id AND st.client_id = ?))
       ORDER BY occurred_at DESC, id DESC LIMIT 50 OFFSET ${offset}`, [clientId, clientId, clientId, clientId, clientId, clientId, clientId]);
    // Decode appointment audits only after authorization. New cancellation metadata is
    // encrypted; legacy audits use deliveryStatus (or status), never an implicit "sent".
    // Shared delivery history never discloses message bodies, login/setup links or tokens.
    const familyViewer = ['client', 'client_guardian'].includes(req.user.role);
    const contacts = familyViewer ? await guardianContactRows(clientId) : [];
    const notifications = rows.map(r => appointmentHistoryFields(r, clientId)).filter(r => r && (!familyViewer || r.notification_type !== 'internal_schedule_record')).map((r) => ({ id: r.id, channel: r.channel, type: r.notification_type,
      recipient: familyViewer ? sharedHistoryRecipient(r.recipient_address,r.channel,contacts,req.user.id) : r.recipient_address,
      status: r.delivery_status, occurredAt: r.occurred_at, organization: r.organization_name,
      ...(!familyViewer ? {operationId:r.operation_id || null,actorId:r.actor_id || null,reason:r.scheduling_reason || null}: {}) }));
    res.set('Cache-Control', 'no-store');
    res.json({ notifications, hasMore: rows.length === 50, nextOffset: offset + rows.length });
  } catch (e) { next(e); }
}
