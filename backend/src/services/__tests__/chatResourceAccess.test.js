import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ query: vi.fn(), user: vi.fn(), access: vi.fn(), secure: vi.fn(), event: vi.fn(), membership: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.query } }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: m.user } }));
vi.mock('../agencyAccessProfiles.service.js', () => ({ readAgencyAccess: m.access }));
vi.mock('../clientSecureConversation.service.js', () => ({ refreshClientSecureAccess: m.secure }));
vi.mock('../companyEventConversation.service.js', () => ({ assertCompanyEventConversationMember: m.event }));
vi.mock('../mobile/conversa.service.js', async importOriginal => ({ ...(await importOriginal()), requireMobileThreadMembership: m.membership }));
import { requireCurrentChatAgencyAccess, requireCurrentChatThreadAccess } from '../chatResourceAccess.service.js';

beforeEach(() => {
  vi.resetAllMocks();
  m.query.mockResolvedValue([[]]);
  m.user.mockImplementation(async id => ({ id, role: 'provider', is_active: 1 }));
  m.access.mockResolvedValue(null); m.secure.mockResolvedValue(undefined); m.event.mockResolvedValue(false);
  m.membership.mockResolvedValue(true);
});

describe('direct chat access keeps current authority', () => {
  it('does not accept a retained ordinary desktop participant after membership revocation', async () => {
    m.query.mockResolvedValue([[{ thread_type: 'direct', message_channel: 'internal', client_id: null }]]);
    m.membership.mockRejectedValue(Object.assign(new Error('revoked'), { status: 403 }));
    await expect(requireCurrentChatThreadAccess(51, 91)).rejects.toMatchObject({ status: 403 });
    expect(m.membership).toHaveBeenCalledWith(51, 91);
  });
  it.each(['direct', 'group', 'channel'])('allows a current participant in an ordinary %s thread', async type => {
    m.query.mockResolvedValue([[{ thread_type: type, message_channel: 'internal', client_id: null }]]);
    await expect(requireCurrentChatThreadAccess(51, 91)).resolves.toBe(true);
    expect(m.membership).toHaveBeenCalledWith(51, 91);
  });
  it('denies a nonparticipant before checking a company grant', async () => {
    await expect(requireCurrentChatThreadAccess(51, 91)).rejects.toMatchObject({ status: 403 });
    expect(m.membership).not.toHaveBeenCalled();
  });
  it('preserves deliberately shared event access and propagates an event revocation', async () => {
    m.event.mockResolvedValue(true);
    await expect(requireCurrentChatThreadAccess(51, 91)).resolves.toBe(true);
    expect(m.query).not.toHaveBeenCalled(); expect(m.membership).not.toHaveBeenCalled();
    m.event.mockRejectedValue(Object.assign(new Error('event revoked'), { status: 403 }));
    await expect(requireCurrentChatThreadAccess(51, 91)).rejects.toMatchObject({ status: 403 });
  });
  it.each([
    { thread_type: 'client_secure', message_channel: 'secure', client_id: 70 },
    { thread_type: 'direct', message_channel: 'secure', client_id: null },
    { thread_type: 'skill_builders_event', message_channel: 'internal', client_id: null }
  ])('preserves the separately guarded family/legacy-event path: %j', async thread => {
    m.query.mockResolvedValue([[thread]]);
    await expect(requireCurrentChatThreadAccess(51, 91)).resolves.toBe(true);
    expect(m.secure).toHaveBeenCalledWith(91, 51);
    expect(m.membership).not.toHaveBeenCalled();
  });
  it('cannot bypass a family audience revocation', async () => {
    m.secure.mockRejectedValue(Object.assign(new Error('family audience changed'), { status: 403 }));
    await expect(requireCurrentChatThreadAccess(51, 91)).rejects.toMatchObject({ status: 403 });
    expect(m.event).not.toHaveBeenCalled(); expect(m.query).not.toHaveBeenCalled();
  });
  it('keeps the existing stricter mobile membership check for all mobile thread types', async () => {
    await expect(requireCurrentChatThreadAccess(51, 91, { requireActiveAgency: true })).resolves.toBe(true);
    expect(m.membership).toHaveBeenCalledWith(51, 91); expect(m.query).not.toHaveBeenCalled();
  });
});

describe('chat creation/send company access', () => {
  it('accepts current membership using active tenant and membership predicates', async () => {
    m.query.mockResolvedValue([[{ allowed: 1 }]]);
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'provider' }, 202)).resolves.toBe(true);
    expect(m.query.mock.calls[0][0]).toContain('COALESCE(ua.is_active,1)=1');
    expect(m.query.mock.calls[0][0]).toContain('a.is_active=1');
  });
  it('does not use a cached membership list after direct membership is revoked', async () => {
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'provider' }, 202)).rejects.toMatchObject({ status: 403 });
    expect(m.access).toHaveBeenCalledWith(51, 202);
  });
  it('preserves a current explicit platform or legacy company grant', async () => {
    m.access.mockResolvedValue({ role: 'provider', membership: false, platformAccessOnly: true });
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'provider' }, 202)).resolves.toBe(true);
  });
  it('does not treat a disabled financial-only or legacy-only grant as company access', async () => {
    m.access.mockResolvedValue({ role: 'support', financialAccessOnly: true, permissions: { has_billing_access: false } });
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'support' }, 202)).rejects.toMatchObject({ status: 403 });
    m.access.mockResolvedValue({ role: 'support', legacyAccessOnly: true, permissions: { has_hiring_access: false } });
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'support' }, 202)).rejects.toMatchObject({ status: 403 });
  });
  it('preserves linked-school access only under the current affiliation predicate', async () => {
    m.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ allowed: 1 }]]);
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'school_staff' }, 202, 303)).resolves.toBe(true);
    const [sql, params] = m.query.mock.calls[1];
    expect(sql).toContain('organization_member.user_id=51');
    expect(sql).toContain('affiliation.agency_id=t.agency_id AND affiliation.is_active=1');
    expect(sql).toContain('parent_agency.is_active=1');
    expect(params).toEqual([202, 303]);
  });
  it('rejects an old school relation after its current affiliation or membership is removed', async () => {
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'school_staff' }, 202, 303)).rejects.toMatchObject({ status: 403 });
    expect(m.query).toHaveBeenCalledTimes(2);
  });
  it('rejects inactive actors before a remaining membership can grant access', async () => {
    m.user.mockResolvedValue({ id: 51, role: 'provider', is_active: 0 });
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'provider' }, 202)).rejects.toMatchObject({ status: 403 });
    expect(m.query).not.toHaveBeenCalled();
  });
  it('requires fresh global authority for a superadmin bypass', async () => {
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'super_admin' }, 202)).rejects.toMatchObject({ status: 403 });
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1 });
    await expect(requireCurrentChatAgencyAccess({ id: 51, role: 'super_admin' }, 202)).resolves.toBe(true);
  });
});
