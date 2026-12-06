import pool from '../config/database.js';
import { normalizedChatStoragePath, isLegacyChatMediaPath } from '../utils/chatAttachmentPolicy.js';

// Source file_path is VARCHAR(512). Enumerate its accepted upload-prefix aliases
// so the live-reference safety fallback can use the existing prefix index; do
// not normalize the whole attachment table on every unrelated workout request.
export function legacyChatObjectAliases(value) {
  const key = normalizedChatStoragePath(value);
  if (!isLegacyChatMediaPath(key)) throw Object.assign(new Error('File unavailable'), { status: 404 });
  const aliases = [key], characters = [...key].length;
  for (let prefix = 'uploads/'; prefix.length + characters <= 512; prefix += 'uploads/') {
    aliases.push(`${prefix}${key}`);
    if (prefix.length + characters + 1 <= 512) aliases.push(`/${prefix}${key}`);
  }
  return aliases;
}

// Run before every generic-upload path, including its local fallback. A failed
// lookup must not fall through to public bytes or signed-URL issuance.
export async function assertPublicChatAttachmentPathAllowed(requestPath, db = pool) {
  let decoded;
  try { decoded = decodeURIComponent(String(requestPath || '').replace(/^\//, '')); }
  catch { throw Object.assign(new Error('File unavailable'), { status: 404 }); }
  const key = normalizedChatStoragePath(decoded);
  if (key.startsWith('secure-messages/internal/')) {
    throw Object.assign(new Error('Use the authenticated conversation attachment'), { status: 403 });
  }
  if (!isLegacyChatMediaPath(key)) return;
  const aliases = legacyChatObjectAliases(key);
  const placeholders = aliases.map(() => '?').join(',');
  let rows;
  try {
    [rows] = await db.execute(
      `SELECT 1 AS protected WHERE
         EXISTS (SELECT 1 FROM communication_private_chat_objects WHERE object_key=?)
         OR EXISTS (SELECT 1 FROM chat_message_attachments
           WHERE file_path IN (${placeholders})
             AND CAST(file_path AS BINARY) IN (${placeholders}) LIMIT 1)`,
      [Buffer.from(key, 'utf8'), ...aliases, ...aliases.map(alias => Buffer.from(alias, 'utf8'))]);
  } catch {
    throw Object.assign(new Error('Attachment authorization is unavailable'), { status: 503 });
  }
  if (rows.length) {
    throw Object.assign(new Error('Use the authenticated conversation attachment'), { status: 403 });
  }
}
