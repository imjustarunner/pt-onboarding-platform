import { requireConversaAttachmentsAvailable } from './conversaAttachmentMaintenance.js';
const privatePath = /^secure-messages\/internal\/[1-9]\d*\/[1-9]\d*\/[a-f0-9]{48}\.bin$/;
const previewTypes = new Set(['image/gif', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp',
  'video/mp4', 'video/webm', 'video/quicktime']);

export function normalizedChatStoragePath(value) {
  const path = String(value || '').replace(/^\/?(?:uploads\/)+/, '');
  if (!path || path.length > 512 || path.startsWith('/') || /[\\\0]/.test(path)
      || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Object.assign(new Error('Attachment not found'), { status: 404 });
  }
  return path;
}

export function isPrivateChatAttachmentPath(value) {
  return privatePath.test(String(value || ''));
}

export function isLegacyChatMediaPath(value) {
  return /^challenge_workouts\/[^/]+$/.test(normalizedChatStoragePath(value));
}

export function assertInternalChatAttachmentPath(value, threadId, userId) {
  requireConversaAttachmentsAvailable();
  const path = String(value || '');
  if (!privatePath.test(path) || !path.startsWith(`secure-messages/internal/${Number(threadId)}/${Number(userId)}/`)) {
    throw Object.assign(new Error('Upload this attachment in the selected conversation before sending. Earlier unsent uploads must be uploaded again.'),
      { status: 400, code: 'CHAT_ATTACHMENT_UPLOAD_REQUIRED' });
  }
}

// URLs contain an attachment identity, never a public storage key. The download
// endpoint reauthorizes its persisted message/thread for every viewer.
export function chatAttachmentAccessFields(row) {
  const id = Number(row.id);
  const valid = Number.isSafeInteger(id) && id > 0;
  // Announcement bridges can reference an already public splash asset. Preserve
  // that existing presentation only with an explicit announcement identity;
  // never convert a private or legacy chat-media object back to a public URL.
  if (row.message_channel === 'internal' && Number(row.announcement_id) > 0) {
    let key = null;
    try { key = normalizedChatStoragePath(row.file_path); } catch { /* remain private */ }
    if (key && !key.startsWith('secure-messages/') && !isLegacyChatMediaPath(key)) {
      const base = String(process.env.BACKEND_PUBLIC_URL || process.env.BACKEND_URL || '').replace(/\/$/, '');
      return { file_url: `${base}/uploads/${key}`, downloadPath: null, privatePreview: false };
    }
  }
  return {
    file_url: null,
    downloadPath: valid ? `/chat/attachments/${id}` : null,
    privatePreview: valid && row.message_channel === 'internal'
      && previewTypes.has(String(row.mime_type || '').toLowerCase())
  };
}

export async function hasChatMessagesAnnouncementColumn(db) {
  try {
    const [rows] = await db.execute(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'chat_messages' AND column_name = 'announcement_id'
       LIMIT 1`
    );
    return rows?.length > 0;
  } catch {
    return false;
  }
}
