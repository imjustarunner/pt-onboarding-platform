import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), access: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../agencyAccessProfiles.service.js', () => ({ readAgencyAccess: m.access }));
import { assertInboundFaxIntakeAccess } from '../faxIntakeAccess.service.js';
const active = { role: 'super_admin', is_active: 1, is_archived: 0, status: 'ACTIVE', agency_active: 1, agency_archived: 0 };
beforeEach(() => { vi.resetAllMocks(); m.execute.mockResolvedValue([[active]]); m.access.mockResolvedValue(null); });
it('allows an active stored superadmin without an employment membership or access-profile row', async () => {
  await expect(assertInboundFaxIntakeAccess(7, 2)).resolves.toBeUndefined();
  expect(m.access).not.toHaveBeenCalled();
  expect(m.execute.mock.calls[0][1]).toEqual([2, 7]);
  expect(m.execute.mock.calls.every(([sql]) => !/INSERT|UPDATE|DELETE/.test(sql))).toBe(true);
});
it.each(['admin','support'])('allows %s through effective tenant access, including platform grants without employment', async role => {
  m.execute.mockResolvedValue([[{ ...active, role }]]);
  for (const grant of [{ membership: true }, { membership: false, platformAccessOnly: true }, { membership: false, legacyAccessOnly: true }]) {
    m.access.mockResolvedValue({ ...grant, role });
    await expect(assertInboundFaxIntakeAccess(7, 2)).resolves.toBeUndefined();
  }
});
it('uses the effective agency role instead of granting a global admin access to another tenant', async () => {
  m.execute.mockResolvedValue([[{ ...active, role: 'admin' }]]);
  await expect(assertInboundFaxIntakeAccess(7, 3)).rejects.toMatchObject({ status: 403, safe: true });
  m.access.mockResolvedValue({ membership: true, role: 'provider' });
  await expect(assertInboundFaxIntakeAccess(7, 3)).rejects.toMatchObject({ status: 403 });
});
it('denies financial-only support, providers, school staff and guardians', async () => {
  m.execute.mockResolvedValue([[{ ...active, role: 'staff' }]]);
  for (const access of [{ role: 'support', financialAccessOnly: true }, ...['provider','staff','school_staff','client_guardian'].map(role => ({ role, membership: true }))]) {
    m.access.mockResolvedValue(access);
    await expect(assertInboundFaxIntakeAccess(7, 2)).rejects.toMatchObject({ status: 403 });
  }
});
it.each([{ is_active: 0 }, { is_archived: 1 }, { status: 'TERMINATED' }, { agency_active: 0 }, { agency_archived: 1 }])('denies inactive actors/tenants even for superadmins: %j', async changes => {
  m.execute.mockResolvedValue([[{ ...active, ...changes }]]);
  await expect(assertInboundFaxIntakeAccess(7, 2)).rejects.toMatchObject({ status: 403 });
});
it('fails closed for unknown identities, invalid IDs and database failures; uses the caller transaction', async () => {
  m.execute.mockResolvedValue([[]]); await expect(assertInboundFaxIntakeAccess(7, 2)).rejects.toMatchObject({ status: 403 });
  m.execute.mockClear(); await expect(assertInboundFaxIntakeAccess('fake', 2)).rejects.toMatchObject({ status: 403 }); expect(m.execute).not.toHaveBeenCalled();
  const db = { execute: vi.fn().mockRejectedValue(new Error('lookup unavailable')) };
  await expect(assertInboundFaxIntakeAccess(7, 2, db)).rejects.toThrow('lookup unavailable');
  expect(m.access).not.toHaveBeenCalled();
});
