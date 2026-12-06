import { describe, expect, it } from 'vitest';
import { assertInternalChatAttachmentPath, chatAttachmentAccessFields, normalizedChatStoragePath } from '../../utils/chatAttachmentPolicy.js';

const key = `secure-messages/internal/41/7/${'a'.repeat(48)}.bin`;
describe('private chat attachment identity', () => {
  it('binds a staged attachment to the sending thread and uploader', () => {
    expect(() => assertInternalChatAttachmentPath(key, 41, 7)).not.toThrow();
    for (const [thread, actor] of [[42, 7], [41, 8]]) {
      expect(() => assertInternalChatAttachmentPath(key, thread, actor)).toThrow(expect.objectContaining({ status: 400 }));
    }
  });
  it.each(['challenge_workouts/old.jpg', '/uploads/' + key, 'https://example.invalid/a', key.replace('/7/', '/07/')])(
    'does not accept a public URL or unbound old upload on a new send: %s', value => {
      expect(() => assertInternalChatAttachmentPath(value, 41, 7)).toThrow(expect.objectContaining({ code: 'CHAT_ATTACHMENT_UPLOAD_REQUIRED' }));
    });
  it.each(['../secret', 'challenge_workouts/../secret', 'challenge_workouts//a', 'challenge_workouts/./a', 'challenge_workouts/\\secret', '/etc/passwd', ''])('rejects unsafe storage paths: %s', value => {
    expect(() => normalizedChatStoragePath(value)).toThrow(expect.objectContaining({ status: 404 }));
  });
  it('keeps known legacy aliases readable through the authorized endpoint', () => {
    expect(normalizedChatStoragePath('/uploads/challenge_workouts/old.jpg')).toBe('challenge_workouts/old.jpg');
  });
  it('serializes identities for both channels, without public file URLs', () => {
    expect(chatAttachmentAccessFields({ id: 13, message_channel: 'internal', mime_type: 'image/png' }))
      .toEqual({ file_url: null, downloadPath: '/chat/attachments/13', privatePreview: true });
    expect(chatAttachmentAccessFields({ id: 13, message_channel: 'secure', mime_type: 'image/png' }).privatePreview).toBe(false);
    expect(chatAttachmentAccessFields({ id: 13, message_channel: 'internal', mime_type: 'image/svg+xml' }).privatePreview).toBe(false);
    expect(chatAttachmentAccessFields({ id: 0, message_channel: 'internal', mime_type: 'image/png' }).downloadPath).toBeNull();
  });
  it('preserves explicit public announcement assets without reopening chat media', () => {
    const base = { id: 13, message_channel: 'internal', mime_type: 'image/*', announcement_id: 71 };
    expect(chatAttachmentAccessFields({ ...base, file_path: 'announcements/banner.png' }))
      .toMatchObject({ file_url: expect.stringContaining('/uploads/announcements/banner.png'), downloadPath: null, privatePreview: false });
    for (const file_path of ['challenge_workouts/old.jpg', key, 'secure-messages/41/7/example.enc']) {
      expect(chatAttachmentAccessFields({ ...base, file_path })).toMatchObject({ file_url: null, downloadPath: '/chat/attachments/13' });
    }
    expect(chatAttachmentAccessFields({ ...base, announcement_id: null, file_path: 'announcements/banner.png' }).file_url).toBeNull();
    expect(chatAttachmentAccessFields({ ...base, message_channel: 'secure', file_path: 'announcements/banner.png' }).file_url).toBeNull();
  });
});
