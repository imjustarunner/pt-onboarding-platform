import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ summary: vi.fn(), chat: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/User.model.js', () => ({ default: {} }));
vi.mock('../../services/unifiedInbox.service.js', () => ({ getAttentionSummary: mocks.summary }));
vi.mock('../../services/messagesHub.service.js', () => ({ countHubChatUnreadThreads: mocks.chat }));
import { getUnifiedAttentionSummary } from '../unifiedInbox.controller.js';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.summary.mockResolvedValue({ unread: 4, unreadByChannel: { email: 3, sms: 1 } });
  mocks.chat.mockResolvedValue({ internal: 2, secure: 1 });
});

it('uses the small unread query only for personal hub requests and preserves chat counts', async () => {
  const res = { json: vi.fn() }, next = vi.fn();
  await getUnifiedAttentionSummary({ user: { id: 7, role: 'support' }, query: { agencyId: '2', hubScope: '1', unreadOnly: '1' } }, res, next);
  expect(next).not.toHaveBeenCalled();
  expect(mocks.summary).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 2, userId: 7, scopeToUserId: 7, unreadOnly: true, includeResponseTime: false }));
  expect(res.json).toHaveBeenCalledWith({ summary: { unread: 7, emailUnread: 3, chatUnread: 3, unreadByChannel: { email: 3, sms: 1, internal: 2, secure: 1 } } });
});

it('keeps the full summary contract for existing communications callers', async () => {
  await getUnifiedAttentionSummary({ user: { id: 7, role: 'support' }, query: { agencyId: '2', unreadOnly: '1' } }, { json: vi.fn() }, vi.fn());
  expect(mocks.summary).toHaveBeenCalledWith(expect.objectContaining({ scopeToUserId: null, unreadOnly: false, includeResponseTime: true }));
  expect(mocks.chat).not.toHaveBeenCalled();
});

it('does not turn failed unread reads into a successful empty badge', async () => {
  const failure = new Error('synthetic deadline'); mocks.summary.mockRejectedValue(failure);
  const res = { json: vi.fn() }, next = vi.fn();
  await getUnifiedAttentionSummary({ user: { id: 7, role: 'support' }, query: { agencyId: '2', hubScope: '1', unreadOnly: '1' } }, res, next);
  expect(next).toHaveBeenCalledWith(failure); expect(res.json).not.toHaveBeenCalled();
});
