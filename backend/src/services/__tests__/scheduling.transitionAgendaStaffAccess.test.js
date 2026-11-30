import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ execute: vi.fn(), memberships: vi.fn(), care: vi.fn(), actor: null, provider: null }));
vi.mock('../../config/database.js', () => ({ default: { execute: state.execute }, onTableWrite: vi.fn() }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: state.memberships } }));
vi.mock('../staffCareEligibility.service.js', () => ({ readStaffCareEligibility: state.care, staffCareEligibility: vi.fn() }));
vi.mock('../providerServiceOfferings.service.js', () => ({ readProviderServices: vi.fn(async () => ({ careEligibility: { canProvideCare: false }, services: [] })) }));
import { authorizeAgendaProvider } from '../auricwellAgendaImport.service.js';
import { requireClientSessionBooking } from '../clientSessionBookingRollout.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  state.actor = { role: 'admin', is_active: 1, status: 'ACTIVE_EMPLOYEE', is_archived: 0, membership_active: 1 };
  state.provider = { id: 19, role: 'provider', is_active: 1, is_archived: 0, status: 'ACTIVE' };
  state.memberships.mockResolvedValue([{ id: 2, is_active: 1 }]);
  state.care.mockResolvedValue({ canProvideCare: true });
  state.execute.mockImplementation(async sql => {
    if (sql.includes('practiceTransitionClientImportUserIds')) return [[]];
    if (sql.includes('FROM agencies')) return [[{ slug: 'itsco', feature_flags: { clientSessionBookingRollout: { revision: 1, entries: [{ providerUserId: 19, enabled: false }] } } }]];
    if (sql.includes('SELECT u.role,u.is_active')) return [[state.actor]];
    if (sql.includes('SELECT u.id,u.first_name')) return [[state.provider]];
    throw new Error(`Unexpected scheduling query: ${sql}`);
  });
});

it.each([7, 19])('lets active practice staff import provider 19’s schedule as actor %i while activation stays paused', async actorId => {
  await expect(authorizeAgendaProvider({ actor: { id: actorId, role: 'admin' }, agencyId: 2, providerId: 19 })).resolves.toMatchObject({ id: 19 });
  await expect(requireClientSessionBooking(2, 19)).rejects.toMatchObject({ code: 'CLIENT_SESSION_BOOKING_NOT_ENABLED' });
  expect(state.execute.mock.calls.some(([sql]) => /^(UPDATE|INSERT|DELETE)/.test(sql))).toBe(false);
});

it('keeps a held provider’s own day planner closed', async () => {
  state.actor.role = 'provider';
  await expect(authorizeAgendaProvider({ actor: { id: 19, role: 'provider' }, agencyId: 2, providerId: 19, planner: true })).rejects.toMatchObject({ code: 'CLIENT_SESSION_BOOKING_NOT_ENABLED' });
});

it('rejects unrelated or inactive practice staff before exposing schedule options', async () => {
  state.memberships.mockResolvedValueOnce([{ id: 8, is_active: 1 }]);
  const request = { actor: { id: 7, role: 'admin' }, agencyId: 2, providerId: 19 };
  await expect(authorizeAgendaProvider(request)).rejects.toMatchObject({ status: 403 });
  expect(state.execute).not.toHaveBeenCalled();
  state.actor.is_active = 0;
  await expect(authorizeAgendaProvider(request)).rejects.toMatchObject({ code: 'CLIENT_SESSION_BOOKING_NOT_ENABLED' });
});

it('requires actual care eligibility even for an authorized staff import', async () => {
  state.care.mockResolvedValue({ canProvideCare: false, reason: 'An active client-facing assignment is required.' });
  await expect(authorizeAgendaProvider({ actor: { id: 7, role: 'admin' }, agencyId: 2, providerId: 19 })).rejects.toThrow('active client-facing assignment');
});
