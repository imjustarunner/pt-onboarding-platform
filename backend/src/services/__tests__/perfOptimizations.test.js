import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockExecute = vi.fn();
const mockGetAgencies = vi.fn();
const mockIsSupervisorActor = vi.fn();
const mockAssertAgency = vi.fn();
const mockGetAgencyById = vi.fn();

vi.mock('../../config/database.js', () => ({
  default: { execute: (...args) => mockExecute(...args) }
}));

vi.mock('../../models/User.model.js', () => ({
  default: {
    getAgencies: (...args) => mockGetAgencies(...args)
  }
}));

vi.mock('../../models/UserPreferences.model.js', () => ({
  default: { findByUserId: vi.fn().mockResolvedValue({}) }
}));

vi.mock('../../models/Agency.model.js', () => ({
  default: { findById: (...args) => mockGetAgencyById(...args) }
}));

vi.mock('../../models/NotificationTrigger.model.js', () => ({ default: {} }));
vi.mock('../../models/NotificationEvent.model.js', () => ({ default: {} }));

vi.mock('../../utils/supervisorSchoolAccess.js', () => ({
  isSupervisorActor: (...args) => mockIsSupervisorActor(...args),
  supervisorHasSchoolAccess: vi.fn(),
  supervisorSchoolsWithAccess: vi.fn().mockResolvedValue(new Set())
}));

vi.mock('../../middleware/agencyAccessProfiles.middleware.js', () => ({
  assertUserHasAgencyAccess: (...args) => mockAssertAgency(...args)
}));

vi.mock('../narrivaAccess.service.js', () => ({
  requireNarrivaAgency: vi.fn().mockResolvedValue(true),
  parseNarrivaObject: (v) => (v && typeof v === 'object' ? v : JSON.parse(v || '{}')),
  narrivaError: (status, message, code = 'NARRIVA_ACCESS') => Object.assign(new Error(message), { status, code }),
  positiveId: (v) => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null)
}));

describe('performance optimization regressions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Notification.findByAgency and Notification.findByUser support bounded LIMIT/OFFSET integer SQL', async () => {
    mockExecute.mockResolvedValue([[], []]);
    const { default: Notification } = await import('../../models/Notification.model.js');

    await Notification.findByAgency(13, { limit: 25, offset: 50 });
    const [agencySql] = mockExecute.mock.calls[0];
    expect(agencySql).toContain('LIMIT 25 OFFSET 50');

    await Notification.findByUser(24, { limit: 30, offset: 10 });
    const [userSql] = mockExecute.mock.calls[1];
    expect(userSql).toContain('LIMIT 30 OFFSET 10');
  });

  it('filterAccessibleSchoolPortalOrgs resolves candidate orgs with batched queries instead of per-org N+1', async () => {
    const { filterAccessibleSchoolPortalOrgs } = await import('../../controllers/schoolPortalIntakeLinks.controller.js');
    mockGetAgencies.mockResolvedValue([{ id: 101 }]);
    mockIsSupervisorActor.mockResolvedValue(false);
    mockExecute
      .mockResolvedValueOnce([[{ org_id: 102 }], []]) // psaActive
      .mockResolvedValueOnce([[], []]) // cpa
      .mockResolvedValueOnce([[], []]); // psaAny

    const req = { user: { id: 9, role: 'provider' } };
    const candidates = [
      { id: 101, organization_type: 'school' },
      { id: 102, organization_type: 'school' },
      { id: 103, organization_type: 'school' },
      { id: 104, organization_type: 'agency' } // non-school filtered out
    ];
    const allowed = await filterAccessibleSchoolPortalOrgs(req, candidates);
    expect(allowed.map((o) => o.id)).toEqual([101, 102]);
    // 3 batched IN(...) queries total instead of 3+ per school org
    expect(mockExecute).toHaveBeenCalledTimes(3);
  });

  it('latestNarrivaStatusBatch queries MAX(id) in one tuple query and returns empty reviews cleanly', async () => {
    const { latestNarrivaStatusBatch } = await import('../narrivaReview.service.js');
    mockGetAgencyById.mockResolvedValue({
      id: 13,
      feature_flags: JSON.stringify({ noteAidEnabled: true, narrivaEnabled: true })
    });
    mockAssertAgency.mockResolvedValue(true);
    mockExecute.mockResolvedValueOnce([[], []]); // single batched query returns 0 review ids

    const map = await latestNarrivaStatusBatch(
      { id: 24, role: 'admin' },
      [
        { agencyId: 13, noteId: 1001 },
        { agencyId: 13, noteId: 1002 },
        { agencyId: 13, noteId: 1001 } // duplicate collapsed
      ]
    );
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(map.get('13:1001')).toEqual({ review: null });
    expect(map.get('13:1002')).toEqual({ review: null });
  });
});
