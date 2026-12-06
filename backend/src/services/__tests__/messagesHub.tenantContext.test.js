import { beforeEach, describe, expect, it, vi } from 'vitest';
// The resource policy has its own revocation/denial tests; isolate topic routing here.
vi.mock('../chatResourceAccess.service.js', async importOriginal => ({
  ...await importOriginal(), requireCurrentChatThreadAccess: async () => {}
}));
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn(() => () => {}) }));
vi.mock('../../controllers/chat.controller.js', () => ({ findOrCreateDirectThread: vi.fn(), findExistingDirectThreadBetweenUsers: vi.fn(), assertThreadAccess: vi.fn() }));
vi.mock('../unifiedInbox.service.js', () => ({ composeNewEmail: vi.fn() }));
vi.mock('../hubSchoolProfiles.service.js', () => ({ enrichHubSchoolStaff: vi.fn(async () => []) }));
vi.mock('bcrypt', () => ({ default: { hash: vi.fn(), compare: vi.fn() } }));
import pool from '../../config/database.js';
import { findOrCreateDirectThread, findExistingDirectThreadBetweenUsers, assertThreadAccess } from '../../controllers/chat.controller.js';
import { ensureHubChatThread, loadChatTimeline } from '../messagesHub.service.js';
import { findExistingTopicThread } from '../chatTopics.service.js';

beforeEach(() => { vi.resetAllMocks(); pool.execute.mockResolvedValue([[]]); });
describe('Hub conversation organization context', () => {
  it('selects the requested organization even when the same coworker has more unread elsewhere', async () => {
    const choices = [{ threadId: 90, agencyId: 9, unread: 8 }, { threadId: 80, agencyId: 8, unread: 0 }];
    findExistingDirectThreadBetweenUsers.mockImplementation(async (_me, _other, options) =>
      choices.find(row => !options.strictAgencyId || row.agencyId === options.strictAgencyId));
    expect(await ensureHubChatThread({ agencyId: 8, userId: 7, otherUserId: 11 })).toBe(80);
    expect(findExistingDirectThreadBetweenUsers).toHaveBeenCalledWith(7, 11, expect.objectContaining({ strictAgencyId: 8, messageChannel: 'internal' }));
    expect(findOrCreateDirectThread).not.toHaveBeenCalled();
  });
  it('creates in the selected organization when no matching thread exists', async () => {
    findExistingDirectThreadBetweenUsers.mockResolvedValue(null); findOrCreateDirectThread.mockResolvedValue(81);
    expect(await ensureHubChatThread({ agencyId: 8, userId: 7, otherUserId: 11, messageChannel: 'internal' })).toBe(81);
    expect(findOrCreateDirectThread).toHaveBeenCalledWith(8, null, 7, 11, 'internal');
  });
  it.each([null, 0, -1, '8x', 2.5])('requires an explicit valid organization before selection or creation: %s', async agencyId => {
    await expect(ensureHubChatThread({ agencyId, userId: 7, otherUserId: 11 })).rejects.toMatchObject({ status: 400 });
    expect(findExistingDirectThreadBetweenUsers).not.toHaveBeenCalled(); expect(findOrCreateDirectThread).not.toHaveBeenCalled();
  });
  it('keeps the person timeline in its selected organization and authorizes each retained thread', async () => {
    const threads = [{ thread_id: 80, agency_id: 8 }, { thread_id: 90, agency_id: 9 }];
    pool.execute.mockImplementation(async (sql, params) => {
      if (sql.includes('SELECT t.id AS thread_id')) {
        return [sql.includes('AND t.agency_id = ?') ? threads.filter(row => row.agency_id === params[2]) : threads];
      }
      if (sql.includes('SELECT m.id, m.thread_id')) return [threads.filter(row => params.slice(0, -1).includes(row.thread_id))
        .map(row => ({ id: row.thread_id + 100, thread_id: row.thread_id, message_channel: 'internal', sender_user_id: 11, body: `Agency ${row.agency_id}`, created_at: '2026-12-06T10:00:00Z' }))];
      return [[]];
    });
    const timeline = await loadChatTimeline({ agencyId: 8, actorUserId: 7, otherUserId: 11, channel: 'internal' });
    expect(timeline.map(row => row.meta.threadId)).toEqual([80]); expect(timeline[0].bodyPreview).toBe('Agency 8');
    expect(assertThreadAccess).toHaveBeenCalledWith(7, 80); expect(assertThreadAccess).not.toHaveBeenCalledWith(7, 90);
  });
  it('does not read bodies for a revoked ordinary conversation', async () => {
    pool.execute.mockResolvedValueOnce([[{ thread_id: 80 }]]);
    assertThreadAccess.mockRejectedValueOnce(Object.assign(new Error('Membership revoked'), { status: 403 }));
    expect(await loadChatTimeline({ agencyId: 8, actorUserId: 7, otherUserId: 11, channel: 'internal' })).toEqual([]);
    expect(pool.execute.mock.calls.some(([sql]) => sql.includes('SELECT m.id, m.thread_id'))).toBe(false);
  });
  it('rejects a root from a different tenant or channel instead of silently routing there', async () => {
    pool.execute.mockImplementation(async (_sql, params) => {
      const [_actor, _recipient, _root, agency, channel] = params;
      return [agency === 8 && channel === 'internal' ? [{ thread_id: 80 }] : []];
    });
    const args = { userId: 7, otherUserId: 11, legacyRootMessageId: 101, agencyId: 9, messageChannel: 'internal' };
    await expect(findExistingTopicThread(args)).rejects.toMatchObject({ status: 404 });
    await expect(findExistingTopicThread({ ...args, agencyId: 8, messageChannel: 'secure' })).rejects.toMatchObject({ status: 404 });
    expect(await findExistingTopicThread({ ...args, agencyId: 8 })).toBe(80);
  });
});
