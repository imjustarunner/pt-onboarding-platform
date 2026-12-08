import { beforeEach, describe, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ memberships: vi.fn(), currentAgency: vi.fn(), resolvePrincipalsBatch: vi.fn(), summary: vi.fn(), summaryBatch: vi.fn(), chat: vi.fn() }));
vi.mock('../../services/conversaAgencyReads.service.js', () => ({ conversaAgencyMemberships: f.memberships }));
vi.mock('../../services/communicationCollectionAccess.service.js', () => ({ withCurrentCommunicationAgency: f.currentAgency }));
vi.mock('../../services/communicationResourcePrincipal.service.js', () => ({ resolveCommunicationResourcePrincipalsBatch: f.resolvePrincipalsBatch }));
vi.mock('../../services/unifiedInbox.service.js', () => ({ getAttentionSummary: f.summary, getAttentionSummaryBatch: f.summaryBatch }));
vi.mock('../../services/messagesHub.service.js', () => ({ countHubChatUnreadThreads: f.chat }));
vi.mock('../../services/personalMailbox.service.js', () => ({ isPersonalMailboxEligibleRole: role => ['provider','support','admin'].includes(role) }));
import { getConversaUnreadSummary } from '../conversaUnread.controller.js';

beforeEach(() => {
  vi.resetAllMocks();
  f.memberships.mockImplementation(async (_id, preview) => new Set(preview == null ? [2, 5] : [preview]));
  f.currentAgency.mockImplementation(async (user, _agency, load) => load({ ...user, role: 'provider' }));
  f.resolvePrincipalsBatch.mockImplementation(async (user, ids) => ({
    resolved: new Map(ids.map(aid => [aid, { principal: { ...user, role: 'provider', scopedAgencyId: aid }, access: { role: 'provider' } }])),
    rawAccessByAgency: null
  }));
  f.summary.mockResolvedValue({ unreadByChannel: { email: 2 } });
  f.summaryBatch.mockResolvedValue({ unreadByChannel: { email: 4 } });
  f.chat.mockResolvedValue({ internal: 3 });
});
const request = (extra = {}) => ({ user: { id: 7, role: 'provider' }, query: {}, ...extra });
async function invoke(req) {
  const res = { destroyed: false, set: vi.fn().mockReturnThis(), json: vi.fn() }, next = vi.fn();
  await getConversaUnreadSummary(req, res, next); return { res, next };
}
describe('global unread endpoint binding', () => {
  it('derives organizations and actor on the server and authorizes every email partition', async () => {
    const { res, next } = await invoke(request({ query: { userId: 88, agencyId: 999, scopes: '[999]' } }));
    expect(next).not.toHaveBeenCalled();
    expect(f.memberships).toHaveBeenCalledWith(7, null);
    expect(f.resolvePrincipalsBatch).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), [2, 5]);
    expect(f.summaryBatch).toHaveBeenCalledWith(expect.objectContaining({
      agencyIds: [2, 5], userId: 7, scopeToUserId: 7, includeGlobal: true, hideSupportReminderSms: true
    }));
    expect(f.chat).toHaveBeenCalledWith({ userId: 7, byChannel: true });
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'complete', unread: 7 }));
  });
  it('excludes revoked and ineligible organizations before batched unread aggregation', async () => {
    f.resolvePrincipalsBatch.mockResolvedValueOnce({
      resolved: new Map([
        [2, { principal: { id: 7, role: 'client_guardian', scopedAgencyId: 2 }, access: { role: 'client_guardian' } }],
        [5, { principal: { id: 7, role: 'provider', scopedAgencyId: 5 }, access: { role: 'provider' } }]
      ]),
      rawAccessByAgency: null
    });
    const { res, next } = await invoke(request());
    expect(next).not.toHaveBeenCalled();
    expect(f.summaryBatch).toHaveBeenCalledWith(expect.objectContaining({
      agencyIds: [5], userId: 7, scopeToUserId: 7, includeGlobal: true
    }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'complete', unread: 7 }));
  });
  it('keeps signed preview agency and excludes cross-agency resources', async () => {
    await invoke(request({ auricwellPreview: { agencyId: 5 }, query: { agencyId: 999 } }));
    expect(f.memberships).toHaveBeenCalledWith(7, 5);
    expect(f.resolvePrincipalsBatch).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), [5]);
    expect(f.summaryBatch).toHaveBeenCalledWith(expect.objectContaining({ agencyIds: [5], includeGlobal: false }));
    expect(f.chat).toHaveBeenCalledWith({ userId: 7, byChannel: true, agencyId: 5, strictAgencyId: 5, includeGlobal: false });
  });
  it('uses the signed demo agency rather than a chosen client scope', async () => {
    await invoke(request({ user: { id: 7, role: 'provider', demoMode: true, agencyId: 5 }, query: { agencyId: 999 } }));
    expect(f.memberships).toHaveBeenCalledWith(7, 5);
    const { next } = await invoke(request({ user: { id: 7, role: 'provider', demoMode: true } }));
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
  });
  it('rejects an ineligible portal actor before scanning organizations', async () => {
    const { next } = await invoke(request({ user: { id: 7, role: 'client_guardian' } }));
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
    expect(f.memberships).not.toHaveBeenCalled(); expect(f.chat).not.toHaveBeenCalled();
  });
});
