import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import Agency from '../models/Agency.model.js';
import User from '../models/User.model.js';
import { tenantMeetingBase } from '../utils/tenantMeetingUrl.js';
import { notificationTransportReceipt } from '../utils/notificationTransportReceipt.js';
import { enrollmentMailBrand, renderPortalEmail } from './portalEmailBranding.service.js';
import { resolveMeetingRecipient } from './meetingRecipientIdentity.service.js';
import { ensureTenantNotificationsMailbox } from './tenantMessageMailboxes.service.js';
import { sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import { isScheduledTraining } from './scheduledTrainingPolicy.js';

async function sendWaitingNotice(event) {
  const host = await User.findById(event.provider_id);
  const agency = await Agency.findById(event.agency_id);
  const recipient = await resolveMeetingRecipient({agencyId:event.agency_id,user:host});
  if (!recipient.email) throw new Error('Training host has no delivery address');
  const { domain, notifications } = await ensureTenantNotificationsMailbox(event.agency_id);
  const replyTo = `noreply@${domain}`;
  const brand = { ...enrollmentMailBrand({agency,domain}), displayName:`${agency.name} Notifications`,
    fromEmail:notifications.from_email || `notifications@${domain}`,replyTo };
  const linkUrl = `${await tenantMeetingBase(event.agency_id)}/join/team-meeting/${event.id}`;
  const title = event.title || 'your training';
  const text = `Someone has joined ${title} and is waiting for you. Open the training to join as host.\n\n${linkUrl}`;
  return sendEmailFromIdentity({ agencyId:event.agency_id, userId:event.provider_id, to:recipient.email,
    source:'auto', templateType:'training_host_waiting', relatedEntityType:'provider_schedule_events', relatedEntityId:event.id,
    subject:`Participants are waiting for ${title}`, text, linkUrl, html:renderPortalEmail({brand,text,linkUrl,linkLabel:'Join training'}),
    portalEmailBrand:brand, senderIdentityId:notifications.id, fromDisplayNameOverride:brand.displayName, replyToOverride:replyTo });
}

export async function notifyWaitingTrainingHost(event, attendeeId, db=pool, send=sendWaitingNotice) {
  if (!isScheduledTraining(event) || !attendeeId || Number(attendeeId)===Number(event.provider_id)) return;
  const key = createHash('sha256').update(`training-host-waiting:${event.id}:${event.provider_id}`).digest('hex');
  // Both the host assignment and room state may have changed since authorization.
  // A unique claim covers simultaneous arrivals and repeated lobby heartbeats.
  const [waiting] = await db.execute(`SELECT 1
    FROM provider_schedule_events e
    JOIN provider_schedule_event_join_presence p ON p.event_id=e.id AND p.join_identity=? AND p.left_at IS NULL
    WHERE e.id=? AND e.agency_id=? AND e.provider_id=? AND e.status='ACTIVE' AND e.meeting_completed_at IS NULL
      AND e.end_at>UTC_TIMESTAMP() AND p.last_seen_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 90 SECOND)
      AND NOT EXISTS (SELECT 1 FROM provider_schedule_event_join_presence host
                      WHERE host.event_id=e.id AND host.join_identity=CONCAT('user-',e.provider_id))
      AND NOT EXISTS (SELECT 1 FROM meeting_schedule_change_deliveries previous
                      WHERE previous.change_key=? AND previous.user_id=e.provider_id)`,
    [`user-${attendeeId}`,event.id,event.agency_id,event.provider_id,key]);
  if (!waiting.length) return;
  const [claim] = await db.execute(`INSERT IGNORE INTO meeting_schedule_change_deliveries
    (change_key,user_id,meeting_type,meeting_ids_json,action_kind)
    VALUES (?,?,'team_meeting',JSON_ARRAY(?),'training_host_waiting')`,[key,event.provider_id,event.id]);
  if (!claim.affectedRows) return;
  let status = 'review', communicationId = null;
  try {
    const result = await send(event);
    communicationId = result?.communicationId || null;
    status = notificationTransportReceipt(result,event.agency_id).accepted ? 'sent' : result?.pendingApproval ? 'approval' : 'held';
  } finally {
    await db.execute('UPDATE meeting_schedule_change_deliveries SET delivery_status=?,communication_id=? WHERE change_key=? AND user_id=?',
      [status,communicationId,key,event.provider_id]);
  }
}
