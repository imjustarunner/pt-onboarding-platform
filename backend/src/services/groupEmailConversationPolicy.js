import { unreadSmsConversationSql } from '../utils/assignedSmsAccessSql.js';
import { messageAfterReadSql } from './conversaReadState.service.js';
import { ticketUnreadSql } from './supportTicketRead.service.js';
import { authoritativeConversationTicketSql } from './conversationTicketPolicy.js';

const safeIds = (values) => [...new Set((values || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];

/** SQL uses the inbox (i), conversation (c), and canonical ticket (t) aliases. */
export function groupEmailConversationSql({ groupInboxIds = [], allowedGroupInboxIds = [], userId = null } = {}) {
  const ids = safeIds(groupInboxIds), allowed = safeIds(allowedGroupInboxIds).filter((id) => ids.includes(id));
  const isGroup = ids.length ? `COALESCE(c.inbox_id,0) IN (${ids.join(',')})` : '0=1';
  const allowedGroup = allowed.length ? `COALESCE(c.inbox_id,0) IN (${allowed.join(',')})` : '0=1';
  const unclaimed = `(${isGroup} AND t.id IS NOT NULL AND t.claimed_by_user_id IS NULL AND t.status NOT IN ('closed','resolved','done'))`;
  const uid = safeIds([userId])[0] || 0;
  // Claiming, replying and resolving describe shared work. They do not say
  // whether this individual has read the correspondence.
  const unread = `(${isGroup} AND ${personalConversationUnreadSql(uid)})`;
  const ticketedGroup = `(${isGroup} AND t.id IS NOT NULL)`;
  return { isGroup, ticketedGroup, allowedGroup, unclaimed, unread,
    access: `(NOT (${isGroup}) OR (${allowedGroup}))`,
    personalScopeExtension: `OR (${allowedGroup})`,
    sharedQueue: `(NOT (${isGroup}) OR t.id IS NULL OR ${unclaimed})` };
}

/** School-group correspondence includes mirrored support mail and the original
 * automated school notices. Department access still applies independently. */
export const schoolGroupConversationSql = `(c.channel='email' AND (
  i.identity_key IN ('schoolreply','school_reply')
  OR EXISTS (SELECT 1 FROM agencies school WHERE school.id=t.school_organization_id AND school.organization_type='school')
  OR EXISTS (SELECT 1 FROM communication_links school_link WHERE school_link.conversation_id=c.id AND school_link.entity_type='school')
  OR EXISTS (SELECT 1 FROM communication_messages notice WHERE notice.conversation_id=c.id AND notice.auto_reply_kind='school_group_notification')
))`;

export function personalConversationUnreadSql(userId, { ticketAlias = 't' } = {}) {
 const uid = Number(userId);
 if (!Number.isSafeInteger(uid) || uid < 1) return '0=1';
 const native = `(EXISTS (SELECT 1 FROM communication_conversation_reads r WHERE r.conversation_id=c.id AND r.user_id=${uid} AND r.forced_unread=1)
  OR ${unreadSmsConversationSql(uid)}
  OR EXISTS (SELECT 1 FROM communication_messages m LEFT JOIN communication_conversation_reads r ON r.conversation_id=c.id AND r.user_id=${uid}
    WHERE m.conversation_id=c.id AND m.direction='inbound' AND COALESCE(m.is_internal_note,0)=0
      AND COALESCE(m.send_status,'received') NOT IN ('cancelled','preparing') AND ${messageAfterReadSql()}))`;
 if (ticketAlias == null) {
   // Mobile readers do not otherwise join the canonical ticket. Keep one
   // personal authority there too, without copying a ticket ID into mirror IDs.
   return `COALESCE((SELECT (${ticketUnreadSql(uid)}) FROM support_tickets t
     WHERE c.channel='email' AND t.id=c.support_ticket_id AND t.agency_id <=> c.agency_id
       AND ${authoritativeConversationTicketSql()} LIMIT 1), ${native})`;
 }
 if (ticketAlias !== 't') throw new Error('Unsupported canonical ticket alias.');
 return `(CASE WHEN c.channel='email' AND t.id IS NOT NULL AND t.agency_id <=> c.agency_id
   THEN (${ticketUnreadSql(uid)}) ELSE ${native} END)`;
}
