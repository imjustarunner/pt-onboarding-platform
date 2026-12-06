import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ user: vi.fn(), ready: vi.fn(), access: vi.fn(), query: vi.fn() }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: m.user } }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.query } }));
vi.mock('../agencyAccessProfiles.service.js', () => ({ accessProfileSchemaReady: m.ready, readAgencyAccess: m.access }));
import { resolveCommunicationResourcePrincipal } from '../communicationResourcePrincipal.service.js';
import { AGENCY_ACCESS_FIELDS } from '../../utils/agencyAccessPolicy.js';

beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ id: 51, role: 'support', is_active: 1, password_hash: 'never-copy', reset_token: 'never-copy' });
  m.ready.mockResolvedValue(true);
  m.access.mockResolvedValue({ role: 'provider', permissions: { has_billing_access: false }, membership: true });
  m.query.mockResolvedValue([[]]);
});

describe('fresh resource-scoped communication principal', () => {
  it('does not carry selected company A support into company B', async () => {
    const incoming = { id: 51, role: 'support', agencyId: 101, scopedAgencyId: 101 };
    const result = await resolveCommunicationResourcePrincipal(incoming, 202);
    expect(result.principal).toMatchObject({ role: 'provider', effectiveRole: 'provider', agencyId: 202, scopedAgencyId: 202 });
    expect(m.access).toHaveBeenCalledWith(51, 202);
    expect(incoming.scopedAgencyId).toBe(101);
    expect(result.principal).not.toHaveProperty('password_hash');
    expect(result.principal).not.toHaveProperty('reset_token');
  });
  it('uses the valid support grant in B even when A is a provider workspace', async () => {
    m.access.mockResolvedValue({ role: 'support', permissions: {}, membership: true });
    expect((await resolveCommunicationResourcePrincipal({ id: 51, role: 'provider', scopedAgencyId: 101 }, 202)).principal.role).toBe('support');
  });
  it('does not fall back to membership or an incoming role when current access is revoked', async () => {
    m.access.mockResolvedValue(null);
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'admin' }, 202)).rejects.toMatchObject({ status: 404 });
    expect(m.query).not.toHaveBeenCalled();
  });
  it('propagates a policy database failure without granting fallback access', async () => {
    m.access.mockRejectedValue(new Error('synthetic unavailable policy store'));
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'admin' }, 202)).rejects.toThrow('synthetic unavailable');
    expect(m.query).not.toHaveBeenCalled();
  });
  it.each([{ is_active: 0 }, { is_archived: 1 }, { status: 'TERMINATED_PENDING' }])('rejects a currently inactive account: %j', async state => {
    m.user.mockResolvedValue({ id: 51, role: 'support', ...state });
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'support' }, 202)).rejects.toMatchObject({ status: 404 });
    expect(m.access).not.toHaveBeenCalled();
  });
  it('does not let an assistant identity inherit employee permissions', async () => {
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'assistant' }, 202)).rejects.toMatchObject({ status: 404 });
    expect(m.user).not.toHaveBeenCalled();
    m.user.mockResolvedValue({ id: 51, role: 'support', is_assistant_account: 1 });
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'support' }, 202)).rejects.toMatchObject({ status: 404 });
  });
  it('retains fresh deliberately global superadmin authority', async () => {
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1 });
    const result = await resolveCommunicationResourcePrincipal({ id: 51, role: 'super_admin' }, 202);
    expect(result.principal.role).toBe('super_admin');
    expect(m.access).not.toHaveBeenCalled();
  });
  it('does not trust a stale superadmin role after demotion', async () => {
    const result = await resolveCommunicationResourcePrincipal({ id: 51, role: 'super_admin' }, 202);
    expect(result.principal.role).toBe('provider');
    expect(m.access).toHaveBeenCalledWith(51, 202);
  });
  it('keeps an administrator Quick View PIN limited to personal/relationship access', async () => {
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1 });
    m.access.mockResolvedValue({ role: 'admin', permissions: { has_billing_access: true } });
    const result = await resolveCommunicationResourcePrincipal({ id: 51, role: 'super_admin' }, 202, { restrictBroadMailboxRole: true });
    expect(result.principal).toMatchObject({ role: 'provider', has_billing_access: false });
    expect(result.access.role).toBe('provider');
  });
  it('does not restore the underlying administrator role or flags in a narrowed demo', async () => {
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1 });
    m.access.mockResolvedValue({ role: 'admin', permissions: { has_billing_access: true } });
    const result = await resolveCommunicationResourcePrincipal({ id: 51, role: 'provider', demoMode: true }, 202);
    expect(result.principal).toMatchObject({ role: 'provider', has_billing_access: false });
  });
  it('does not let a support demo exceed the resource company provider grant', async () => {
    expect((await resolveCommunicationResourcePrincipal({ id: 51, role: 'support', demoMode: true }, 202)).principal.role).toBe('provider');
  });
  it('uses a fresh membership role during an explicitly disabled profile rollout', async () => {
    m.ready.mockResolvedValue(false);
    m.query.mockResolvedValue([[{ agency_role: 'provider' }]]);
    const result = await resolveCommunicationResourcePrincipal({ id: 51, role: 'support' }, 202);
    expect(result.principal.role).toBe('provider');
    expect(result.access.role).toBe('provider');
    expect(m.query.mock.calls[0][1]).toEqual([51, 202]);
    expect(m.query.mock.calls[0][0]).toContain('COALESCE(ua.is_active,1)=1');
    expect(m.access).not.toHaveBeenCalled();
  });
  it('denies a revoked legacy membership rather than inheriting the raw global role', async () => {
    m.ready.mockResolvedValue(false);
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'support' }, 202)).rejects.toMatchObject({ status: 404 });
  });
  it('preserves fresh legacy grants and replaces selected-company permission flags', async () => {
    m.ready.mockResolvedValue(false);
    m.user.mockResolvedValue({ id: 51, role: 'provider', is_active: 1, has_hiring_access: 1, has_outreach_access: 0 });
    m.query.mockResolvedValue([[{ agency_role: 'provider', has_payroll_access: 1, has_billing_access: 0 }]]);
    const { principal, access } = await resolveCommunicationResourcePrincipal({ id: 51, role: 'support',
      has_billing_access: true, has_payroll_access: false, has_outreach_access: true }, 202);
    expect(principal).toMatchObject({ role: 'provider', has_hiring_access: true,
      has_payroll_access: true, has_billing_access: false, has_outreach_access: false });
    expect(Object.keys(access.permissions).sort()).toEqual(AGENCY_ACCESS_FIELDS.map(field => field.key).sort());
  });
  it.each(['demo', 'quick-view'])('writes a complete legacy permission ceiling for %s', async surface => {
    m.ready.mockResolvedValue(false);
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1, has_hiring_access: 1, has_outreach_access: 1 });
    m.query.mockResolvedValue([[{ agency_role: 'admin', has_billing_access: 1 }]]);
    const { principal, access } = await resolveCommunicationResourcePrincipal({ id: 51, role: 'provider',
      demoMode: surface === 'demo', has_hiring_access: false, has_outreach_access: false }, 202,
      { restrictBroadMailboxRole: surface === 'quick-view' });
    expect(principal).toMatchObject({ role: 'provider', has_hiring_access: false,
      has_outreach_access: false, has_billing_access: false });
    expect(Object.keys(access.permissions).sort()).toEqual(AGENCY_ACCESS_FIELDS.map(field => field.key).sort());
  });
  it('preserves current nonemployee membership without assigning an employee role', async () => {
    m.user.mockResolvedValue({ id: 51, role: 'client_guardian', is_active: 1 });
    m.query.mockResolvedValue([[{ agency_role: null }]]);
    const result = await resolveCommunicationResourcePrincipal({ id: 51, role: 'client_guardian' }, 202);
    expect(result.principal.role).toBe('client_guardian');
    expect(m.ready).not.toHaveBeenCalled();
  });
  it.each(['client_guardian', 'client', 'school_staff'])('does not elevate a current %s using a stale admin membership override', async role => {
    m.user.mockResolvedValue({ id: 51, role, is_active: 1 });
    m.query.mockResolvedValue([[{ agency_role: 'admin', has_billing_access: 1 }]]);
    const { principal } = await resolveCommunicationResourcePrincipal({ id: 51, role }, 202);
    expect(principal).toMatchObject({ role, has_hiring_access: false, has_billing_access: false });
  });
  it('preserves disabled finance-only and legacy-grant restrictions', async () => {
    m.access.mockResolvedValue({ role: 'support', permissions: { has_billing_access: false }, financialAccessOnly: true });
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'support' }, 202)).rejects.toMatchObject({ status: 404 });
    m.access.mockResolvedValue({ role: 'support', permissions: { has_hiring_access: false }, legacyAccessOnly: true });
    await expect(resolveCommunicationResourcePrincipal({ id: 51, role: 'support' }, 202)).rejects.toMatchObject({ status: 404 });
  });
});
