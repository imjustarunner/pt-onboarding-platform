import pool from '../config/database.js';
import { activityId, EMAIL_WORK_STATUSES } from './emailWorkPolicy.js';

const alias = value => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error('Invalid email work SQL alias');
  return value;
};

// The bound is a source message ID observed before preparing the outbound
// message. Provider dates and delivery completion times cannot order new work.
export function newerNativeHumanReplySql(conversationAlias = 'communication_conversations') {
  const c = alias(conversationAlias);
  return `EXISTS (SELECT 1 FROM communication_messages newer
    WHERE newer.conversation_id=${c}.id AND newer.id>?
      AND newer.direction='inbound' AND COALESCE(newer.is_internal_note,0)=0
      AND COALESCE(newer.is_auto_reply,0)=0 AND NULLIF(newer.auto_reply_kind,'') IS NULL
      AND COALESCE(newer.send_status,'sent') NOT IN ('cancelled','preparing'))`;
}

export function newerCanonicalHumanReplySql(ticketAlias = 'support_tickets') {
  const t = alias(ticketAlias);
  return `EXISTS (SELECT 1 FROM support_ticket_messages newer
    LEFT JOIN support_ticket_email_messages newer_email ON newer_email.ticket_message_id=newer.id
      AND newer_email.ticket_id=${t}.id AND newer_email.agency_id=${t}.agency_id
    WHERE newer.ticket_id=${t}.id AND newer.id>?
      AND COALESCE(newer.is_deleted,0)=0 AND COALESCE(newer.is_internal,0)=0
      AND ((newer_email.direction='inbound' AND COALESCE(newer_email.is_automated_notice,0)=0)
        OR (newer_email.id IS NULL AND newer.author_role IN ('system_email','school_staff'))))`;
}

export async function captureNativeEmailWork(conversation, db = pool) {
  const [[latest]] = await db.execute(`SELECT MAX(id) AS id FROM communication_messages
    WHERE conversation_id=? AND COALESCE(send_status,'sent') NOT IN ('cancelled','preparing')`, [conversation.id]);
  return { conversationId: conversation.id, agencyId: conversation.agency_id,
    observedActivityId: activityId(latest?.id ?? 0), expectedStatus: conversation.status,
    expectedOwnerUserId: conversation.owner_user_id ?? null };
}

/** Atomically preserve newly arrived human work and explicit changes made while
 * transport was in flight. Intake locks this same conversation before insertion.
 * A late completion never sends, retries, reassigns, or changes personal reads. */
export async function applyNativeEmailWorkCompletion(snapshot, status, db = pool) {
  if (!snapshot || activityId(snapshot.observedActivityId) === null || !EMAIL_WORK_STATUSES.includes(status)) {
    throw Object.assign(new Error('The email work position or status is invalid.'), { status: 409 });
  }
  const [result] = await db.execute(`UPDATE communication_conversations SET status=?
    WHERE id=? AND agency_id=? AND channel='email' AND status=? AND owner_user_id <=> ?
      AND NOT ${newerNativeHumanReplySql()}`,
  [status,snapshot.conversationId,snapshot.agencyId,snapshot.expectedStatus,snapshot.expectedOwnerUserId,snapshot.observedActivityId]);
  return { workStatusUpdated: Number(result?.affectedRows || 0) > 0 };
}
