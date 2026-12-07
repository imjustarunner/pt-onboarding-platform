import { createHash } from 'node:crypto';

export const EMAIL_WORK_STATUSES = Object.freeze(['needs_reply', 'waiting_on_them', 'follow_up', 'resolved']);
const closed = new Set(['closed', 'resolved', 'done']);
export const emailWorkStatus = value => closed.has(String(value || '')) ? 'resolved'
  : ['answered', 'waiting', 'pending_external', 'waiting_on_them'].includes(String(value || '')) ? 'waiting_on_them'
    : value === 'follow_up' ? 'follow_up' : 'needs_reply';
// Preserve TicketDesk's established queue vocabulary. Its open/waiting/closed
// filters do not support a new canonical follow_up state.
export const TICKET_EMAIL_WORK_STATUSES = Object.freeze(['needs_reply', 'waiting_on_them', 'resolved']);
export const ticketStatusForEmailWork = value => ({ needs_reply: 'open', waiting_on_them: 'answered', resolved: 'closed' })[value];
export const activityId = value => /^(0|[1-9][0-9]*)$/.test(String(value)) ? String(value) : null;

/** The body response, not a later HEAD query, describes what the viewer saw. */
export function displayedEmailWorkActivity(messages, ticketBacked = false) {
  let latest = 0n;
  for (const message of messages || []) {
    if (['cancelled', 'preparing'].includes(message.send_status)) continue;
    const id = activityId(ticketBacked ? message.support_ticket_message_id : message.id);
    if (id !== null && BigInt(id) > latest) latest = BigInt(id);
  }
  return latest.toString();
}

export function emailWorkRevision({ conversation, ticket = null, latestActivityId = '0' }) {
  return createHash('sha256').update(JSON.stringify([
    String(conversation.agency_id), String(conversation.id), ticket ? String(ticket.id) : null,
    ticket?.status ?? conversation.status, ticket?.claimed_by_user_id ?? (ticket ? null : conversation.owner_user_id),
    String(latestActivityId), conversation.archived_at || null
  ])).digest('hex');
}

/** Flags are server-provided intake provenance; a registered From address and a
 * notice-like subject never establish automation. Unknown evidence stays mail. */
export function isCorrespondenceIntake({ internalNote = false, isAutoReply = false, autoReplyKind = null,
  headers = null, staffCopy = false } = {}) {
  if (internalNote || isAutoReply || autoReplyKind || staffCopy) return false;
  const submitted = String(headers?.autoSubmitted || '').trim().toLowerCase();
  return !submitted || submitted === 'no';
}
