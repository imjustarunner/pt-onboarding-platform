import pool from '../config/database.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export function readMessageId(value, { zero = false } = {}) {
  if (value == null || value === '' || !/^\d+$/.test(String(value))) throw fail('A valid message position is required.');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < (zero ? 0 : 1)) throw fail('A valid message position is required.');
  return number;
}
const alias = value => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error('Invalid read-state SQL alias');
  return value;
};

/** Nullable positions preserve historical timestamp receipts until a bounded receipt is written. */
export function messageAfterReadSql({ messageAlias = 'm', readAlias = 'r', sentAt = true } = {}) {
  const m = alias(messageAlias), r = alias(readAlias);
  return `(CASE WHEN ${r}.last_read_message_id IS NOT NULL THEN ${m}.id > ${r}.last_read_message_id
    ELSE (${r}.last_read_at IS NULL OR ${r}.last_read_at < ${sentAt ? `COALESCE(${m}.sent_at,${m}.created_at)` : `${m}.created_at`}) END)`;
}

/** Personal chat read positions and individual message views use the same predicate. */
export function chatUnreadPredicate({ messageAlias = 'm', readAlias = null, userId } = {}) {
  const m = alias(messageAlias), uid = readMessageId(userId);
  const position = readAlias
    ? `(${alias(readAlias)}.last_read_message_id IS NULL OR ${m}.id > ${alias(readAlias)}.last_read_message_id)`
    : `NOT EXISTS (SELECT 1 FROM chat_thread_reads cr WHERE cr.thread_id=${m}.thread_id AND cr.user_id=${uid} AND cr.last_read_message_id>=${m}.id)`;
  const forced = readAlias ? `COALESCE(${alias(readAlias)}.forced_unread,0)=1`
    : `EXISTS (SELECT 1 FROM chat_thread_reads forced_read WHERE forced_read.thread_id=${m}.thread_id
        AND forced_read.user_id=${uid} AND forced_read.forced_unread=1)`;
  return `(${m}.sender_user_id<>${uid} AND ${position}
    AND (${forced} OR NOT EXISTS (SELECT 1 FROM chat_message_views cv WHERE cv.message_id=${m}.id AND cv.user_id=${uid})))`;
}

/** Called only after resource authorization. The supplied position must belong to this conversation. */
export async function markCommunicationReadThrough({ conversationId, userId, messageId }, db = pool) {
  const cid = readMessageId(conversationId), uid = readMessageId(userId), mid = readMessageId(messageId, { zero: true });
  if (mid === 0) return { ok: true, readThroughMessageId: 0 };
  const [[message]] = await db.execute(`SELECT id,COALESCE(sent_at,created_at) AS read_at
    FROM communication_messages WHERE id=? AND conversation_id=?
      AND COALESCE(send_status,'sent') NOT IN ('cancelled','preparing')`, [mid, cid]);
  if (!message) throw fail('That read position is unavailable in this conversation.', 409);
  await db.execute(`INSERT INTO communication_conversation_reads
    (conversation_id,user_id,last_read_at,forced_unread,last_read_message_id)
    VALUES (?,?,?,0,?) ON DUPLICATE KEY UPDATE
      last_read_at=GREATEST(COALESCE(last_read_at,'1000-01-01'),VALUES(last_read_at)),
      last_read_message_id=GREATEST(COALESCE(last_read_message_id,0),VALUES(last_read_message_id)),forced_unread=0`,
  [cid, uid, message.read_at, mid]);
  return { ok: true, readThroughMessageId: mid };
}

/** Use the actual returned body, never a later database MAX or the wall clock. */
export function visibleCommunicationReadPosition(messages = [], { ticket = false } = {}) {
  let result = 0;
  for (const message of messages) {
    if (['cancelled','preparing'].includes(String(message?.send_status || '').toLowerCase())) continue;
    const value = ticket ? message?.support_ticket_message_id : message?.id;
    if (!/^\d+$/.test(String(value ?? ''))) continue;
    const id = Number(value);
    if (Number.isSafeInteger(id) && id > result) result = id;
  }
  return result;
}
