import pool from '../config/database.js';
import { readMessageId } from './conversaReadState.service.js';

/** The caller has authorized the conversation and owns the personal read epoch
 * transaction. A source position is valid only inside this exact tenant/thread.
 */
export async function markSmsReadPosition({ conversationId, userId, messageLogId }, database = pool) {
  const cid = readMessageId(conversationId), uid = readMessageId(userId);
  const mid = readMessageId(messageLogId, { zero: true });
  if (!mid) return { ok: true, readThroughSmsMessageId: 0 };
  const [[message]] = await database.execute(`SELECT ml.id, ml.created_at AS read_at
    FROM communication_conversations c
    JOIN message_logs ml ON ml.agency_id=c.agency_id AND ml.sms_thread_key=c.external_thread_id
    WHERE c.id=? AND c.channel='sms' AND ml.id=? AND ml.direction='INBOUND'`, [cid, mid]);
  if (!message) throw Object.assign(new Error('That text message is unavailable in this conversation.'), {
    status: 409, code: 'CONVERSA_SMS_READ_POSITION_UNAVAILABLE'
  });
  await database.execute(`INSERT INTO communication_conversation_reads
    (conversation_id,user_id,last_read_at,forced_unread,last_read_sms_message_id)
    VALUES (?,?,?,0,?) ON DUPLICATE KEY UPDATE
      last_read_at=GREATEST(COALESCE(last_read_at,'1000-01-01'),VALUES(last_read_at)),
      last_read_sms_message_id=GREATEST(COALESCE(last_read_sms_message_id,0),VALUES(last_read_sms_message_id)),
      forced_unread=0`, [cid, uid, message.read_at, mid]);
  return { ok: true, readThroughSmsMessageId: mid };
}

/** Select the greatest actual inbound source ID in the returned body. Sorting
 * by timestamps alone is not sufficient when multiple texts share a second.
 */
export function visibleSmsReadPosition(messages = []) {
  let result = 0;
  for (const message of messages) {
    if (String(message?.direction || '').toLowerCase() !== 'inbound' || message?.is_internal_note) continue;
    const raw = message?.meta?.messageLogId ?? String(message?.id || '').match(/^sms-log-(\d+)$/)?.[1];
    if (!/^\d+$/.test(String(raw ?? ''))) continue;
    const id = Number(raw);
    if (Number.isSafeInteger(id) && id > result) result = id;
  }
  return result;
}
