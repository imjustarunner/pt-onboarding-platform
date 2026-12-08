import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
const { readAgencyAccess } = await import('../agencyAccessProfiles.service.js');

// Concurrent lookups must leave the sequential policy's denial reasons,
// schema signals and failure reporting exactly where they were.
let base, faults, calls, baselineGate;
const fault = (code) => Object.assign(new Error('synthetic lookup failure'), { code });
const db = {
  async execute(sql, args) {
    const table = ['FROM users u JOIN agencies a', 'FROM user_agency_access_profiles', 'FROM agency_billing_management',
      'FROM user_platform_access_defaults'].find(t => sql.includes(t));
    if (table) calls.push(table);
    if (sql.includes('information_schema.TABLES')) return [[{ count: 1 }]];
    if (sql.includes('FROM user_agency_access_rollout')) return [[{ enabled: 1 }]];
    if (faults[table]) throw fault(faults[table]);
    if (table === 'FROM users u JOIN agencies a') { await baselineGate; return [base ? [{ ...base }] : []]; }
    if (table === 'FROM user_agency_access_profiles') return [[{ role_baseline: 'provider', permissions_baseline: {}, permissions_overrides: {}, revision: 1 }]];
    if (table === 'FROM user_platform_access_defaults') return [[]];
    if (table === 'FROM agency_billing_management') return [[]];
    throw new Error(`Unexpected synthetic query: ${sql.slice(0, 60)}`);
  }
};
const read = (agencyId = 22, extra = {}) => {
  const reasons = [];
  return readAgencyAccess(9001, agencyId, db, { onPolicyDenial: r => reasons.push(r), ...extra })
    .then(access => ({ access, reasons }));
};

beforeEach(() => {
  base = { platform_role: 'provider', agency_role: 'provider', status: 'ACTIVE_EMPLOYEE', is_active: 1, is_archived: 0,
    organization_type: 'agency', agency_active: 1, agency_archived: 0, membership_user_id: 9001, membership_active: 1 };
  faults = {};
  calls = [];
  baselineGate = Promise.resolve();
});

it('starts the billing and saved-profile reads before the baseline returns', async () => {
  let release;
  baselineGate = new Promise(resolve => { release = resolve; });
  const pending = read();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(calls).toEqual(expect.arrayContaining(['FROM agency_billing_management', 'FROM user_agency_access_profiles']));
  release();
  expect((await pending).access).toMatchObject({ membership: true, agencyId: 22 });
});

it.each([
  ['company_inactive', () => { base.agency_active = 0; }],
  ['account_or_company_missing', () => { base = null; }]
])('reports %s even when the unread billing table is missing', async (reason, arrange) => {
  arrange();
  faults['FROM agency_billing_management'] = 'ER_NO_SUCH_TABLE';
  expect(await read()).toEqual({ access: null, reasons: [reason] });
});

it('still withholds a no-grant reason once a missing billing table is actually consulted', async () => {
  base.membership_user_id = null;
  faults['FROM agency_billing_management'] = 'ER_NO_SUCH_TABLE';
  expect(await read()).toEqual({ access: null, reasons: [] });
});

it('never surfaces a billing failure the policy does not read', async () => {
  faults['FROM agency_billing_management'] = 'ECONNRESET';
  base.organization_type = 'school';
  expect((await read()).access).toMatchObject({ membership: true });
  base.organization_type = 'agency';
  base.agency_active = 0;
  expect(await read()).toEqual({ access: null, reasons: ['company_inactive'] });
});

it('reports unexpected failures where the policy reads them', async () => {
  faults['FROM agency_billing_management'] = 'ECONNRESET';
  await expect(read()).rejects.toMatchObject({ code: 'ECONNRESET' });
  faults = { 'FROM user_agency_access_profiles': 'ECONNRESET' };
  await expect(read()).rejects.toMatchObject({ code: 'ECONNRESET' });
  base = null;
  expect(await read()).toEqual({ access: null, reasons: ['account_or_company_missing'] });
});

it('treats a saved-profile schema error as the operational null, not a policy denial', async () => {
  faults['FROM user_agency_access_profiles'] = 'ER_BAD_FIELD_ERROR';
  base.membership_user_id = null;
  expect(await read()).toEqual({ access: null, reasons: [] });
});

it('keeps the direct-alternative recheck sequential and free of extra lookups', async () => {
  base.membership_active = 0;
  expect(await read(22, { requireDirectMembership: true })).toEqual({ access: null, reasons: ['no_direct_alternative'] });
  expect(calls).not.toContain('FROM agency_billing_management');
  expect(calls).not.toContain('FROM user_agency_access_profiles');
  calls = [];
  base.membership_active = 1;
  expect((await read(22, { requireDirectMembership: true })).access).toMatchObject({ membership: true });
  expect(calls).toEqual(['FROM users u JOIN agencies a', 'FROM user_platform_access_defaults',
    'FROM agency_billing_management', 'FROM user_agency_access_profiles']);
});

it('serves catalog callers from their cached billing list and profiles without extra reads', async () => {
  const profiles = new Map([[22, { role_baseline: 'provider', permissions_baseline: {}, permissions_overrides: {}, revision: 3 }]]);
  const { access } = await read(22, { defaults: null, managed: [{ id: 22 }], profiles });
  expect(access).toMatchObject({ revision: 3, membership: true });
  expect(calls).toEqual(['FROM users u JOIN agencies a']);
});
