import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import StorageService from './storage.service.js';
import { isPrivateChatAttachmentPath, isLegacyChatMediaPath, normalizedChatStoragePath } from '../utils/chatAttachmentPolicy.js';
import { requireConversaAttachmentsAvailable } from '../utils/conversaAttachmentMaintenance.js';

const localRoot = fileURLToPath(new URL('../../uploads/', import.meta.url));

export async function savePrivateChatAttachment({ threadId, userId, buffer }) {
  requireConversaAttachmentsAvailable();
  if (![threadId, userId].every(id => Number.isSafeInteger(Number(id)) && Number(id) > 0)) {
    throw Object.assign(new Error('Invalid attachment context'), { status: 400 });
  }
  // The serving predecessor already rejects secure-messages/ on its public
  // routes. Keep new internal objects inside that protected namespace during
  // a rolling release or rollback, while retaining a distinct storage format.
  const relativePath = `secure-messages/internal/${Number(threadId)}/${Number(userId)}/${crypto.randomBytes(24).toString('hex')}.bin`;
  if (process.env.PTONBOARDFILES) {
    const bucket = await StorageService.getGCSBucket();
    await bucket.file(`uploads/${relativePath}`).save(buffer, {
      resumable: false,
      contentType: 'application/octet-stream',
      metadata: { cacheControl: 'private, no-store' }
    });
  } else {
    const target = path.join(localRoot, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.writeFile(target, buffer, { mode: 0o600, flag: 'wx' });
  }
  return { relativePath };
}

// The caller must authorize the persisted attachment before invoking this
// storage primitive. Legacy objects stay in place; unrelated workout assets
// are not moved, renamed, or made private by this function.
export async function readPrivateChatAttachment(value) {
  requireConversaAttachmentsAvailable();
  const key = normalizedChatStoragePath(value);
  if (!isPrivateChatAttachmentPath(key) && !isLegacyChatMediaPath(key)) {
    throw Object.assign(new Error('Attachment not found'), { status: 404 });
  }
  return process.env.PTONBOARDFILES
    ? StorageService.readObjectBuffer(`uploads/${key}`)
    : fs.readFile(path.join(localRoot, key));
}
