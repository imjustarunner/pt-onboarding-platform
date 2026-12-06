import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn(() => () => {}) }));
vi.mock('../clientSecureConversation.service.js', () => ({ resolveClientForSecureRecipients: vi.fn(), ensureClientSecureConversation: vi.fn(), refreshClientSecureAccess: vi.fn() }));
vi.mock('../secureMessageBoundary.service.js', () => ({ defaultChatChannel: vi.fn(async () => 'internal'), recordSecureMessageEvent: vi.fn(), recordSecureThreadOpen: vi.fn() }));
vi.mock('../chatResourceAccess.service.js', () => ({ requireCurrentChatAgencyAccess: vi.fn(), requireCurrentChatThreadAccess: vi.fn() }));
vi.mock('bcrypt', () => ({ default: { hash: vi.fn(), compare: vi.fn() } }));
import pool from '../../config/database.js';
import { resolveClientForSecureRecipients, ensureClientSecureConversation } from '../clientSecureConversation.service.js';
import { createOrGetDirectThread, findOrCreateDirectThread, findExistingDirectThreadBetweenUsers } from '../../controllers/chat.controller.js';

const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });
const req = () => ({ user: { id: 7, role: 'staff' }, body: { agencyId: 8, otherUserId: 11 } });
beforeEach(() => { vi.clearAllMocks(); pool.execute.mockReset().mockResolvedValue([[]]); resolveClientForSecureRecipients.mockResolvedValue(null); });

it('desktop compose cannot select another agency because of unread activity', async () => {
  const choices = [{ thread_id: 90, agency_id: 9, organization_id: null, unread_count: 8 }, { thread_id: 80, agency_id: 8, organization_id: null, unread_count: 0 }];
  pool.execute.mockImplementation(async (sql, params) => {
    if (sql.includes('SELECT t.id AS thread_id')) return [sql.includes('t.organization_id <=> ?') ? choices.filter(row => row.agency_id === params.at(-2)) : choices];
    return [{ affectedRows: 1 }];
  });
  const res = response(), next = vi.fn(); await createOrGetDirectThread(req(), res, next);
  expect(next).not.toHaveBeenCalled(); expect(res.json).toHaveBeenCalledWith({ threadId: 80, agencyId: 8, organizationId: null });
});
it('school-scoped reuse retains the explicitly chosen school under its agency', async () => {
  pool.execute.mockImplementation(async (sql, params) => {
    expect(sql).toContain('t.organization_id <=> ?');
    expect(params.slice(-2)).toEqual([8, 18]);
    return [[{ thread_id: 88, agency_id: 8, organization_id: 18, unread_count: 1 }]];
  });
  await expect(findExistingDirectThreadBetweenUsers(7, 11, { requestedAgencyId: 8, organizationId: 18, strictAgencyId: 8, messageChannel: 'internal' }))
    .resolves.toEqual({ threadId: 88, agencyId: 8, organizationId: 18 });
});
it('does not fall back to a different shared agency when the recipient is unavailable here', async () => {
  pool.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT ua1.agency_id AS id')) return [[{ id: 9 }]];
    if (sql.includes('SELECT role FROM users')) return [[{ role: 'staff' }]];
    return [[]];
  });
  const res = response(), next = vi.fn(); await createOrGetDirectThread(req(), res, next);
  expect(next).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(400);
  expect(pool.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO chat_threads'))).toBe(false);
  expect(pool.execute.mock.calls.some(([sql]) => sql.includes('SELECT ua1.agency_id AS id'))).toBe(false);
});
it('does not reuse a malformed direct thread with an additional participant', async () => {
  pool.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT tp.thread_id')) return [sql.includes('all_members.thread_id=t.id) = 2') ? [] : [{ thread_id: 90 }]];
    if (sql.includes('INSERT INTO chat_threads')) return [{ insertId: 81 }];
    return [{ affectedRows: 1 }];
  });
  expect(await findOrCreateDirectThread(8, null, 7, 11, 'internal')).toBe(81);
});
it('preserves explicit eligible shared-family conversation resolution', async () => {
  resolveClientForSecureRecipients.mockResolvedValueOnce(61);
  ensureClientSecureConversation.mockResolvedValueOnce({ threadId: 71, audienceUserIds: [7, 11, 12] });
  const res = response(), next = vi.fn(); await createOrGetDirectThread(req(), res, next);
  expect(next).not.toHaveBeenCalled(); expect(res.json).toHaveBeenCalledWith({ threadId: 71, agencyId: 8, clientId: 61, messageChannel: 'secure' });
  expect(pool.execute).not.toHaveBeenCalled();
});
it.each(['8x', -1, 2.5])('rejects malformed organization identifiers before resolution: %s', async agencyId => {
  const request = req(); request.body.agencyId = agencyId; const res = response();
  await createOrGetDirectThread(request, res, vi.fn()); expect(res.status).toHaveBeenCalledWith(400);
  expect(resolveClientForSecureRecipients).not.toHaveBeenCalled(); expect(pool.execute).not.toHaveBeenCalled();
});
