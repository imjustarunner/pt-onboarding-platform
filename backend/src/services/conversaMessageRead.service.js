import pool from '../config/database.js';
import { readMessageId } from './conversaReadState.service.js';
import { withReadEpoch, readEpochValue } from './conversaReadEpoch.service.js';
import { familyMessageVisibilitySql } from './familySecureMessageAccess.service.js';

const fail = (message = 'These messages are not available to your account.', status = 404) => Object.assign(new Error(message), { status });

/** Explicit personal receipts for the exact rendered messages, without moving a
 * thread-wide watermark across unopened secure subjects or older hidden rows. */
export async function recordPersonalMessageReads({ userId, threadId, messageIds, observedReadEpoch,
  secureOnly = false, requireActiveAgency = false, strictAgencyId = null }, {
  db = pool, applyEpoch = withReadEpoch, authorizeThread = null, authorizeGuardian = null
} = {}) {
  const uid = readMessageId(userId), tid = readMessageId(threadId);
  const epoch = readEpochValue(observedReadEpoch);
  if (!Array.isArray(messageIds) || !messageIds.length || messageIds.length > 200) throw fail('Choose 1–200 visible messages.', 400);
  const ids = [...new Set(messageIds.map(value => readMessageId(value)))];
  const ceiling = strictAgencyId == null ? null : readMessageId(strictAgencyId);
  authorizeThread ||= (await import('./chatResourceAccess.service.js')).requireCurrentChatThreadAccess;
  authorizeGuardian ||= (await import('./guardianClinicalAccess.service.js')).requireGuardianThreadDisclosure;
  // These existing policies may use the shared pool internally. Finish them
  // before holding the epoch connection so concurrent receipts cannot exhaust
  // that pool while waiting for a second connection they all still need.
  const [[actor]] = await db.execute('SELECT role FROM users WHERE id=?', [uid]);
  if (!actor) throw fail();
  await authorizeThread(uid, tid, { requireActiveAgency });
  if (['client_guardian', 'client'].includes(actor.role)) await authorizeGuardian(uid, tid);
  const result = await applyEpoch(uid, epoch, async connection => {
    const [[thread]] = await connection.execute(`SELECT t.id,t.agency_id,t.message_channel,u.role
      FROM chat_threads t JOIN chat_thread_participants p ON p.thread_id=t.id AND p.user_id=?
      JOIN users u ON u.id=p.user_id WHERE t.id=? FOR SHARE`, [uid, tid]);
    if (!thread || (secureOnly && thread.message_channel !== 'secure')
      || (ceiling != null && Number(thread.agency_id) !== ceiling)
      || thread.role !== actor.role
      || (thread.message_channel === 'secure' && thread.role === 'school_staff')) throw fail();
    const slots = ids.map(() => '?').join(',');
    const visible = `m.thread_id=? AND m.id IN (${slots}) AND ${familyMessageVisibilitySql(uid)}
      AND NOT EXISTS (SELECT 1 FROM chat_message_deletes hidden WHERE hidden.message_id=m.id AND hidden.user_id=${uid})`;
    const [allowed] = await connection.execute(`SELECT m.id FROM chat_messages m WHERE ${visible}`, [tid, ...ids]);
    // Reject the entire batch when even one requested ID is hidden, belongs to
    // another thread, or is no longer in this actor's immutable audience.
    const found = new Set(allowed.map(row => Number(row.id)));
    if (ids.some(id => !found.has(id))) throw fail();
    const [written] = await connection.execute(`INSERT IGNORE INTO chat_message_views(message_id,user_id)
      SELECT m.id,? FROM chat_messages m WHERE ${visible} AND m.sender_user_id<>?`, [uid, tid, ...ids, uid]);
    const [cleared] = await connection.execute(`UPDATE chat_thread_reads r SET forced_unread=0
      WHERE r.thread_id=? AND r.user_id=? AND r.forced_unread=1
        AND EXISTS (SELECT 1 FROM chat_messages m JOIN chat_message_views v ON v.message_id=m.id AND v.user_id=r.user_id
          WHERE m.thread_id=r.thread_id AND m.id IN (${slots}) AND m.sender_user_id<>r.user_id
            AND m.id>COALESCE(r.last_read_message_id,0))`, [tid, uid, ...ids]);
    // The locked participant/role and immutable per-message audience are checked
    // on this same connection. No body or third party read status is returned.
    return { recordedViews: Number(written?.affectedRows || 0), forcedUnreadCleared: Number(cleared?.affectedRows || 0) > 0 };
  }, db);
  return { ok: true, readAcknowledged: result.applied, applied: result.applied,
    ...(result.stale ? { stale: true } : {}), readEpoch: result.readEpoch,
    recordedViews: result.value?.recordedViews || 0,
    readStateChanged: !!(result.value?.recordedViews || result.value?.forcedUnreadCleared) };
}
