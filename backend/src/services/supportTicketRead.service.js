import { withReadEpoch, markUnreadEpoch } from './conversaReadEpoch.service.js';
import pool from '../config/database.js';
import { readMessageId } from './conversaReadState.service.js';
import { legacyEmailAppTicketSql } from './conversationTicketPolicy.js';

export function ticketLatestIncomingSql(userId) {
  const uid = Number(userId);
  if (!Number.isSafeInteger(uid) || uid <= 0) throw new Error('A user is required');
  return `GREATEST(t.created_at, COALESCE((SELECT MAX(rm.created_at) FROM support_ticket_messages rm
    WHERE rm.ticket_id=t.id AND COALESCE(rm.is_deleted,0)=0
      AND (rm.author_user_id IS NULL OR rm.author_user_id<>${uid})),t.created_at))`;
}

export function ticketUnreadSql(userId) {
  const uid = readMessageId(userId), latest = ticketLatestIncomingSql(uid);
  return `NOT EXISTS (SELECT 1 FROM support_ticket_reads tr WHERE tr.ticket_id=t.id AND tr.user_id=${uid}
    AND tr.forced_unread=0 AND (CASE WHEN tr.last_read_message_id IS NULL THEN tr.last_read_at>=${latest}
      ELSE NOT EXISTS (SELECT 1 FROM support_ticket_messages ur WHERE ur.ticket_id=t.id
        AND COALESCE(ur.is_deleted,0)=0 AND (ur.author_user_id IS NULL OR ur.author_user_id<>${uid})
        AND ur.id>tr.last_read_message_id) END))`;
}

export async function markSupportTicketRead({ ticketId, userId, unread = false, readBefore = new Date(), messageId }, db = pool) {
  const tid = readMessageId(ticketId), uid = readMessageId(userId);
  // A reader supplies an exact canonical message from its response. Existing
  // explicit Mark read actions capture a bounded snapshot at command start.
  let position = messageId;
  if (position === undefined) {
    const [[last]] = await db.execute(`SELECT MAX(id) AS id FROM support_ticket_messages
      WHERE ticket_id=? AND COALESCE(is_deleted,0)=0 AND created_at<=?`, [tid, readBefore]);
    position = Number(last?.id || 0);
  }
  position = readMessageId(position, { zero: true });
  if (position > 0) {
    const [[message]] = await db.execute(`SELECT id FROM support_ticket_messages
      WHERE id=? AND ticket_id=? AND COALESCE(is_deleted,0)=0`, [position, tid]);
    if (!message) throw Object.assign(new Error('That read position is unavailable in this email.'), { status: 409 });
  }
  await db.execute(`INSERT INTO support_ticket_reads (ticket_id,user_id,last_read_at,forced_unread,last_read_message_id)
    SELECT t.id,?,LEAST(${ticketLatestIncomingSql(uid)},?),?,? FROM support_tickets t WHERE t.id=?
    ON DUPLICATE KEY UPDATE last_read_at=GREATEST(COALESCE(last_read_at,'1000-01-01'),VALUES(last_read_at)),
      last_read_message_id=GREATEST(COALESCE(last_read_message_id,0),VALUES(last_read_message_id)),forced_unread=VALUES(forced_unread)`,
    [uid, readBefore, unread ? 1 : 0, position, tid]);
  // Canonical ticket state is the authority for all its mirrors. Mirror positions
  // remain bounded to the canonical messages actually acknowledged.
  await db.execute(`INSERT INTO communication_conversation_reads
    (conversation_id,user_id,last_read_at,forced_unread,last_read_message_id)
    SELECT c.id,?,LEAST(COALESCE(c.last_message_at,c.created_at),?),?,
      COALESCE((SELECT MAX(cm.id) FROM communication_messages cm WHERE cm.conversation_id=c.id
        AND cm.support_ticket_message_id<=?),0) FROM communication_conversations c
    WHERE c.support_ticket_id=? AND c.channel='email'
      AND EXISTS(SELECT 1 FROM support_tickets scoped_ticket WHERE scoped_ticket.id=c.support_ticket_id AND scoped_ticket.agency_id <=> c.agency_id)
      AND NOT ${legacyEmailAppTicketSql()}
    ON DUPLICATE KEY UPDATE last_read_at=GREATEST(COALESCE(last_read_at,'1000-01-01'),VALUES(last_read_at)),
      last_read_message_id=GREATEST(COALESCE(last_read_message_id,0),VALUES(last_read_message_id)),forced_unread=VALUES(forced_unread)`,
    [uid, readBefore, unread ? 1 : 0, position, tid]);
}

/** Order a personal receipt against an explicit Mark unread without changing email work. */
export async function markSupportTicketReadOrdered(options, db = pool) {
  const write = connection => markSupportTicketRead(options, connection);
  return options.unread ? markUnreadEpoch(options.userId, write, db)
    : withReadEpoch(options.userId, options.observedReadEpoch, write, db);
}
