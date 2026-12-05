import { expect, it, vi } from 'vitest';
import { listPendingSessionOfficeRequests } from '../pendingSessionOfficeRequests.service.js';

it('limits reconciliation by approved tenant and reviewed request IDs using bound parameters', async () => {
  const db = { execute: vi.fn(async () => [[
    { id: 79, agency_id: 2 }, { id: 80, agency_id: 6 }, { id: 81, agency_id: null }
  ]]) };
  expect(await listPendingSessionOfficeRequests(db, { agencyIds: [2, 2], requestIds: [79, 80, 81, 79] })).toEqual([{ id: 79, agency_id: 2 }, { id: 81, agency_id: null }]);
  const [sql, params] = db.execute.mock.calls[0];
  expect(params).toEqual([2, 79, 80, 81]);
  expect(sql).toContain('r.id IN (?,?,?)');
  expect(sql).toMatch(/^SELECT/);
  expect(sql).not.toMatch(/\b(UPDATE|DELETE|INSERT)\b/);
});
it.each([
  { agencyIds: [] }, { agencyIds: ['2'] }, { agencyIds: [2], requestIds: [] },
  { agencyIds: [2], requestIds: ['79 OR 1=1'] }, { agencyIds: [2], requestIds: [-1] },
  { agencyIds: [Number.MAX_SAFE_INTEGER + 1] }
])('rejects an ambiguous or invalid reconciliation scope before reading the database: %j', async scope => {
  const db = { execute: vi.fn() };
  await expect(listPendingSessionOfficeRequests(db, scope)).rejects.toThrow('Explicit positive');
  expect(db.execute).not.toHaveBeenCalled();
});
