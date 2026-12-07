import pool from '../config/database.js';
import { ordinaryChatThreadSql } from './chatCurrentAccessPolicy.js';
import { readChatMessageContent } from './chatEncryption.service.js';
import { readMessageId } from './conversaReadState.service.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const checkedAlias = value => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error('Invalid archive alias');
  return value;
};
export function personalChatArchiveEligibleSql(threadAlias = 't') {
  const t = checkedAlias(threadAlias);
  return `(${ordinaryChatThreadSql(t)} AND ${t}.thread_type IN ('direct','group') AND ${t}.message_channel='internal')`;
}
/** A new incoming message restores only this viewer's conversation to their inbox. */
export function personalChatArchiveSql({ threadAlias = 't', userId } = {}) {
  const t = checkedAlias(threadAlias), uid = readMessageId(userId);
  return `(${personalChatArchiveEligibleSql(t)} AND EXISTS (
    SELECT 1 FROM mobile_message_archives ca WHERE ca.user_id=${uid} AND ca.source_kind='chat' AND ca.source_id=${t}.id
      AND NOT EXISTS (SELECT 1 FROM chat_messages newer WHERE newer.thread_id=${t}.id
        AND (newer.sender_user_id IS NULL OR newer.sender_user_id<>${uid})
        AND NOT EXISTS (SELECT 1 FROM chat_message_deletes hidden WHERE hidden.message_id=newer.id AND hidden.user_id=${uid})
        AND (CASE WHEN ca.last_message_id IS NOT NULL THEN newer.id>ca.last_message_id
          ELSE newer.created_at>=ca.archived_at END))))`;
}

/** Caller must authorize the exact thread first; this never alters messages or participants. */
export async function setPersonalChatArchive({ userId, threadId, archived = true, messageId }, db = pool) {
  const uid = readMessageId(userId), tid = readMessageId(threadId);
  const [[thread]] = await db.execute(`SELECT t.id FROM chat_threads t WHERE t.id=? AND ${personalChatArchiveEligibleSql()}`, [tid]);
  if (!thread) throw fail('Personal archive is available for internal direct conversations.', 400);
  if (!archived) {
    await db.execute("DELETE FROM mobile_message_archives WHERE user_id=? AND source_kind='chat' AND source_id=?", [uid, tid]);
    return { ok: true, archived: false };
  }
  let position = messageId;
  if (position === undefined) {
    const [[last]] = await db.execute(`SELECT MAX(m.id) AS id FROM chat_messages m WHERE m.thread_id=?
      AND NOT EXISTS (SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`, [tid, uid]);
    position = Number(last?.id || 0);
  }
  position = readMessageId(position, { zero: true });
  if (position > 0) {
    const [[message]] = await db.execute(`SELECT m.id FROM chat_messages m WHERE m.thread_id=? AND m.id=?
      AND NOT EXISTS (SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`, [tid, position, uid]);
    if (!message) throw fail('Refresh this conversation before archiving it.', 409);
  }
  await db.execute(`INSERT INTO mobile_message_archives(user_id,source_kind,source_id,archived_at,last_message_id)
    VALUES (?,'chat',?,CURRENT_TIMESTAMP,?) ON DUPLICATE KEY UPDATE archived_at=CURRENT_TIMESTAMP,last_message_id=VALUES(last_message_id)`,
  [uid, tid, position]);
  const [[state]] = await db.execute(`SELECT ${personalChatArchiveSql({ userId: uid })} AS archived FROM chat_threads t WHERE t.id=?`, [tid]);
  return { ok: true, archived: !!Number(state?.archived), readThroughMessageId: position };
}

/** Bounded authorized search. Encrypted content is searched only after access filtering. */
export async function listPersonalChatArchive({ userId, beforeId = null, query = '' }, {
  db = pool, accessFilter = null, readContent = readChatMessageContent
} = {}) {
  const uid = readMessageId(userId);
  const cursor = beforeId == null || beforeId === '' ? null : readMessageId(beforeId);
  const q = String(query || '').trim().toLocaleLowerCase();
  if (q.length > 200) throw fail('Use a search of 200 characters or fewer.');
  accessFilter ||= (await import('./chatResourceAccess.service.js')).currentChatCollectionFilterSql;
  const access = await accessFilter(uid, 't', { threadTypes: ['direct','group'], internalOnly: true });
  const activeArchive = personalChatArchiveSql({ userId: uid });
  const params = [uid, uid, ...(cursor ? [cursor] : [])];
  const cursorSql = cursor ? `AND ${q ? 'm.id' : 't.id'}<?` : '';
  const messageJoin = q ? 'JOIN chat_messages m ON m.thread_id=t.id'
    : `LEFT JOIN chat_messages m ON m.id=(SELECT MAX(last.id) FROM chat_messages last WHERE last.thread_id=t.id
        AND NOT EXISTS(SELECT 1 FROM chat_message_deletes deleted WHERE deleted.message_id=last.id AND deleted.user_id=${uid}))`;
  const [rows] = await db.execute(`SELECT t.id AS thread_id,t.agency_id,t.name AS thread_name,t.thread_type,
      m.id AS message_id,m.body,m.body_ciphertext,m.body_iv,m.body_auth_tag,m.encryption_key_id,m.parent_message_id,m.created_at,
      a.name AS agency_name,
      (SELECT GROUP_CONCAT(CONCAT_WS(' ',u.first_name,u.last_name) ORDER BY u.id SEPARATOR ', ')
        FROM chat_thread_participants p JOIN users u ON u.id=p.user_id WHERE p.thread_id=t.id AND p.user_id<>?) AS participants
    FROM chat_threads t JOIN agencies a ON a.id=t.agency_id ${messageJoin}
    WHERE ${access} AND ${activeArchive}
      AND NOT EXISTS(SELECT 1 FROM chat_message_deletes removed WHERE removed.message_id=m.id AND removed.user_id=?)
      AND NOT EXISTS(SELECT 1 FROM chat_thread_deletes td WHERE td.thread_id=t.id AND td.user_id=${uid}
        AND (m.created_at IS NULL OR m.created_at<=td.deleted_at)) ${cursorSql}
    ORDER BY ${q ? 'm.id' : 't.id'} DESC LIMIT ${q ? 201 : 51}`, params);
  const limit = q ? 200 : 50, page = rows.slice(0, limit), results = [];
  let unavailable = 0;
  for (const row of page) {
    let text;
    try { text = String(readContent(row)?.body || ''); }
    catch { text = ''; unavailable += 1; }
    const title = row.thread_name || row.participants || 'Direct conversation';
    const haystack = [title, row.participants, text].join(' ').toLocaleLowerCase();
    if (q && !haystack.includes(q)) continue;
    results.push({ threadId: Number(row.thread_id), agencyId: Number(row.agency_id), agencyName: row.agency_name,
      title, messageId: row.message_id == null ? null : Number(row.message_id),
      rootMessageId: row.parent_message_id || row.message_id || null,
      preview: text.slice(0, 280), at: row.created_at || null });
  }
  const last = page.at(-1);
  return { items: results, scanned: page.length, unavailable, partial: unavailable > 0, nextBeforeId: rows.length > limit && last ? Number(q ? last.message_id : last.thread_id) : null,
    searchScope: q ? 'archived_message_history' : 'archived_conversations' };
}
