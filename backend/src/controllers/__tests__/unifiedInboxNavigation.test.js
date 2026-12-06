import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ summary: vi.fn(), chat: vi.fn() }));
// The consumer tests use a synthetic current principal; resolver behavior is covered by current-access.test.mjs.
vi.mock('../../services/communicationCollectionAccess.service.js', () => ({
  withCurrentCommunicationAgency: async (user, agencyId, work, { previewAgencyId } = {}) => {
    if (previewAgencyId != null && Number(previewAgencyId) !== agencyId) throw Object.assign(new Error('Preview scope mismatch'), { status: 403 });
    return work({ ...user, scopedAgencyId: agencyId });
  }
}));
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: vi.fn() } }));
vi.mock('../../services/unifiedInbox.service.js', () => ({ getAttentionSummary: mocks.summary }));
vi.mock('../../services/messagesHub.service.js', () => ({ countHubChatUnreadThreads: mocks.chat }));
import User from '../../models/User.model.js';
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

it('batches personal unread summaries with the global inbox included only once', async () => {
  User.getAgencies.mockResolvedValue([{ id: 2 }, { id: 6 }]);
  mocks.summary.mockImplementation(async ({ agencyId }) => ({ unread: agencyId, unreadByChannel: { email: agencyId } }));
  const res = { json: vi.fn() }, next = vi.fn();
  await getUnifiedAttentionSummary({ user: { id: 7, role: 'support' }, query: {
    agencyId: '2', hubScope: '1', agencyScopes: JSON.stringify([{ agencyId: 2 }, { agencyId: 6 }, { agencyId: 9 }])
  } }, res, next);
  expect(next).not.toHaveBeenCalled();
  expect(mocks.summary.mock.calls.map(([opts]) => [opts.agencyId, opts.scopeToUserId, opts.includeGlobal]))
    .toEqual([[2, 7, true], [6, 7, false]]);
  expect(res.json).toHaveBeenCalledWith({ pages: [
    { agencyId: 2, summary: expect.objectContaining({ emailUnread: 2 }) },
    { agencyId: 6, summary: expect.objectContaining({ emailUnread: 6 }) },
    { agencyId: 9, inaccessible: true }
  ] });
});
