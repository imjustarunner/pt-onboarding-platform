import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../controllers/chat.controller.js', () => ({ assertThreadAccess: vi.fn() }));
vi.mock('../privateChatAttachment.service.js', () => ({ savePrivateChatAttachment: vi.fn(), readPrivateChatAttachment: vi.fn() }));
vi.mock('../secureChatAttachment.service.js', () => ({ saveSecureChatAttachment: vi.fn(), readSecureChatAttachment: vi.fn() }));
vi.mock('../auditEvent.service.js', () => ({ logAuditEvent: vi.fn() }));
vi.mock('../familySecureMessageAccess.service.js', async importOriginal => ({
  ...await importOriginal(), canReadFamilySecureMessage: vi.fn()
}));
vi.mock('../clientSecureConversation.service.js', () => ({ refreshClientSecureAccess: vi.fn() }));
vi.mock('../clientRecordAccess.service.js', () => ({ resolveClientRecordAccess: vi.fn() }));
vi.mock('../secureMessageBoundary.service.js', () => ({ recordSecureMessageEvent: vi.fn() }));
import pool from '../../config/database.js';
import { assertThreadAccess } from '../../controllers/chat.controller.js';
import { readPrivateChatAttachment, savePrivateChatAttachment } from '../privateChatAttachment.service.js';
import { saveSecureChatAttachment, readSecureChatAttachment } from '../secureChatAttachment.service.js';
import { logAuditEvent } from '../auditEvent.service.js';
import { refreshClientSecureAccess } from '../clientSecureConversation.service.js';
import { resolveClientRecordAccess } from '../clientRecordAccess.service.js';
import { downloadChatAttachment, uploadChatAttachment } from '../../controllers/chatAttachments.controller.js';

const bytes = Buffer.from('Synthetic protected file');
const attachment = { id: 12, thread_id: 41, agency_id: 8, message_channel: 'internal', message_id: 77,
  file_path: 'challenge_workouts/legacy.jpg', original_filename: 'Synthetic-photo.jpg' };
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn(), set: vi.fn().mockReturnThis(), attachment: vi.fn().mockReturnThis(), type: vi.fn().mockReturnThis(), send: vi.fn() });
const request = () => ({ user: { id: 7, role: 'staff' }, params: { attachmentId: '12', threadId: '41' } });
beforeEach(() => {
  vi.resetAllMocks();
  pool.execute.mockResolvedValueOnce([[{ ...attachment }]]).mockResolvedValue([[{ id: 77 }]]);
  readPrivateChatAttachment.mockResolvedValue(bytes);
  savePrivateChatAttachment.mockResolvedValue({ relativePath: `secure-messages/internal/41/7/${'a'.repeat(48)}.bin` });
});
it('denies revoked membership before any file read or bytes', async () => {
  assertThreadAccess.mockRejectedValueOnce(Object.assign(new Error('Membership revoked'), { status: 403 }));
  const res = response(), next = vi.fn(); await downloadChatAttachment(request(), res, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
  expect(readPrivateChatAttachment).not.toHaveBeenCalled(); expect(res.send).not.toHaveBeenCalled();
});
it('denies a hidden message before storage access', async () => {
  pool.execute.mockReset().mockResolvedValueOnce([[attachment]]).mockResolvedValueOnce([[]]);
  const res = response(); await downloadChatAttachment(request(), res, vi.fn());
  expect(res.status).toHaveBeenCalledWith(404); expect(readPrivateChatAttachment).not.toHaveBeenCalled();
});
it('serves authorized legacy history through the same audited private endpoint', async () => {
  const req = request(), res = response(), next = vi.fn(); await downloadChatAttachment(req, res, next);
  expect(next).not.toHaveBeenCalled(); expect(assertThreadAccess).toHaveBeenCalledWith(7, 41);
  expect(logAuditEvent).toHaveBeenCalledWith(req, expect.objectContaining({ agencyId: 8, targetId: 12, required: true, metadata: { threadId: 41, messageId: 77 } }));
  expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  expect(res.set).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
  expect(res.type).toHaveBeenCalledWith('application/octet-stream'); expect(res.send).toHaveBeenCalledWith(bytes);
});
it('keeps attachments visible under the same rule as a reopened ordinary timeline', async () => {
  // A thread may retain a personal inbox-deletion marker after newer activity
  // makes it reappear. The timeline keeps its non-hidden history accessible.
  pool.execute.mockReset().mockImplementation(async sql => {
    if (sql.includes('FROM chat_message_attachments')) return [[attachment]];
    if (sql.startsWith('SELECT m.id FROM chat_messages')) {
      return sql.includes('chat_thread_deletes') ? [[]] : [[{ id:77 }]];
    }
    return [[]];
  });
  const res = response(), next = vi.fn(); await downloadChatAttachment(request(), res, next);
  expect(next).not.toHaveBeenCalled(); expect(res.send).toHaveBeenCalledWith(bytes);
  const [visibilitySql, params] = pool.execute.mock.calls[1];
  expect(visibilitySql).toContain('chat_message_deletes');
  expect(visibilitySql).toContain('audience_thread.message_channel');
  expect(visibilitySql).not.toContain('chat_thread_deletes');
  expect(params).toEqual([77,41,7]);
});
it('does not disclose bytes if the required audit fails', async () => {
  logAuditEvent.mockRejectedValueOnce(Object.assign(new Error('Audit unavailable'), { status: 503 }));
  const res = response(), next = vi.fn(); await downloadChatAttachment(request(), res, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 503 })); expect(res.send).not.toHaveBeenCalled();
});
it('keeps secure files on the existing family/retained-chart access path', async () => {
  const secure = { ...attachment, message_channel: 'secure', client_id: 91 };
  pool.execute.mockReset().mockResolvedValueOnce([[secure]]).mockResolvedValueOnce([[secure]]);
  refreshClientSecureAccess.mockRejectedValueOnce(Object.assign(new Error('Not family participant'), { status: 403 }));
  resolveClientRecordAccess.mockResolvedValueOnce({ ok: true }); readSecureChatAttachment.mockResolvedValueOnce(bytes);
  const req = request(); req.user.role = 'provider'; const res = response(), next = vi.fn();
  await downloadChatAttachment(req, res, next);
  expect(next).not.toHaveBeenCalled(); expect(resolveClientRecordAccess).toHaveBeenCalledWith({ userId: 7, role: 'provider', clientId: 91 });
  expect(readSecureChatAttachment).toHaveBeenCalled(); expect(readPrivateChatAttachment).not.toHaveBeenCalled(); expect(res.send).toHaveBeenCalledWith(bytes);
});
it('authorizes uploads before storing and returns a bound private key', async () => {
  pool.execute.mockReset().mockResolvedValueOnce([[{ message_channel: 'internal' }]]).mockResolvedValueOnce([[{ id: 7 }]]);
  const req = request(); req.file = { buffer: bytes, mimetype: 'image/png', originalname: 'fixture.png', size: bytes.length };
  const res = response(), next = vi.fn(); await uploadChatAttachment(req, res, next);
  expect(next).not.toHaveBeenCalled(); expect(assertThreadAccess).toHaveBeenCalledWith(7, 41);
  expect(savePrivateChatAttachment).toHaveBeenCalledWith({ threadId: 41, userId: 7, buffer: bytes });
  expect(saveSecureChatAttachment).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(201);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ filePath: expect.stringMatching(/^secure-messages\/internal\/41\/7\//) }));
});
it('does not store an upload after access is revoked', async () => {
  assertThreadAccess.mockRejectedValueOnce(Object.assign(new Error('Revoked'), { status: 403 }));
  const req = request(); req.file = { buffer: bytes, mimetype: 'image/png' }; const next = vi.fn();
  await uploadChatAttachment(req, response(), next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })); expect(savePrivateChatAttachment).not.toHaveBeenCalled();
});
