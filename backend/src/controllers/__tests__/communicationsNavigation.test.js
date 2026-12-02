import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ query: vi.fn(), agencies: vi.fn(), quality: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { query: mocks.query } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: mocks.agencies } }));
vi.mock('../../services/communicationBadgeQuality.service.js', () => ({ countBadgeCommunicationQualityIssues: mocks.quality }));
vi.mock('../../utils/supportTicketKindFilter.js', () => ({ appendSupportTicketKindFilter: async where => where.push("ticket_kind='support'") }));
import { getCommunicationsCenterSummary } from '../messagesDashboard.controller.js';

beforeEach(() => {
  vi.resetAllMocks(); mocks.agencies.mockResolvedValue([{ id: 2 }]); mocks.quality.mockResolvedValue(4);
  mocks.query.mockImplementation(async sql => sql.includes('FROM support_tickets')
    ? [[{ open_cnt: 3, ip_cnt: 5 }]] : [[{ pending_cnt: 7 }]]);
});
const request = (role = 'admin', agencyId = '2') => ({ user: { id: 1, role }, query: { agencyId, navigation: '1' } });
const response = () => ({ json: vi.fn(), status: vi.fn().mockReturnThis() });

it('returns the same badge fields using only count queries, with current tenant filters', async () => {
  const res = response(), next = vi.fn();
  await getCommunicationsCenterSummary(request(), res, next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith({ tickets: { open: 3, in_progress: 5 }, engagement: { pendingCount: 7, qualityIssuesCount: 4 } });
  expect(mocks.query).toHaveBeenCalledTimes(2);
  expect(mocks.query.mock.calls[0][1]).toEqual([2, 0]);
  expect(mocks.query.mock.calls[1][1]).toEqual([2]);
  expect(mocks.query.mock.calls.every(([sql]) => !/question_ciphertext|body|recipient_address/.test(sql.slice(0, sql.indexOf('FROM'))))).toBe(true);
  expect(mocks.quality).toHaveBeenCalledWith([2]);
});

it('rechecks membership on every badge request and never scans an unauthorized agency', async () => {
  const first = response(); await getCommunicationsCenterSummary(request(), first, vi.fn());
  mocks.agencies.mockResolvedValue([]); mocks.query.mockClear(); mocks.quality.mockClear();
  const next = response(); await getCommunicationsCenterSummary(request(), next, vi.fn());
  expect(mocks.query).not.toHaveBeenCalled(); expect(mocks.quality).not.toHaveBeenCalled();
  expect(next.json.mock.calls[0][0].engagement.qualityIssuesCount).toBe(0);
});

it.each(['provider', 'staff', 'school_staff', 'client_guardian'])('retains center-summary role authorization for %s', async role => {
  const res = response(); await getCommunicationsCenterSummary(request(role), res, vi.fn());
  expect(res.status).toHaveBeenCalledWith(403); expect(mocks.query).not.toHaveBeenCalled(); expect(mocks.quality).not.toHaveBeenCalled();
});

it('preserves best-effort badge behavior when one source fails', async () => {
  mocks.query.mockRejectedValue(new Error('synthetic unavailable')); mocks.quality.mockRejectedValue(new Error('quality unavailable'));
  const res = response(), next = vi.fn(); await getCommunicationsCenterSummary(request(), res, next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith({ tickets: { open: 0, in_progress: 0 }, engagement: { pendingCount: 0, qualityIssuesCount: 0 } });
});
