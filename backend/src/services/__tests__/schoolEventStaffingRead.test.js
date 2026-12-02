import { expect, it, vi } from 'vitest';
import { loadSchoolEventStaffing, loadSchoolEventWarningCounts } from '../schoolEventStaffingRead.js';

it('loads 300 events in two queries, preserving preview names and pending counts', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([[{ company_event_id: 2, id: 4, first_name: 'Synthetic', last_name: 'Provider' }]])
    .mockResolvedValueOnce([[{ company_event_id: 2, cnt: 3 }]]) };
  const result = await loadSchoolEventStaffing(db, Array.from({ length: 300 }, (_, i) => i + 1));
  expect(db.execute).toHaveBeenCalledTimes(2);
  expect(result.size).toBe(300);
  expect(result.get(1)).toEqual({ assigned: 0, assignedProviders: [], pending: 0 });
  expect(result.get(2)).toEqual({ assigned: 1, assignedProviders: [{ id: 4, firstName: 'Synthetic', lastName: 'Provider', name: 'Synthetic Provider' }], pending: 3 });
});

it('keeps previews at eight and retrieves the true distinct provider count only for truncated events', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([Array.from({ length: 8 }, (_, i) => ({ company_event_id: 2, id: i + 1 }))])
    .mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ company_event_id: 2, cnt: 12 }]]) };
  const result = await loadSchoolEventStaffing(db, [2, 3]);
  expect(result.get(2).assigned).toBe(12);
  expect(result.get(2).assignedProviders).toHaveLength(8);
  expect(db.execute.mock.calls[2][1]).toEqual([2]);
});

it('retains independent empty states when optional staffing tables are missing', async () => {
  const db = { execute: vi.fn().mockRejectedValueOnce(new Error('missing providers')).mockResolvedValueOnce([[{ company_event_id: 2, cnt: 4 }]]) };
  expect((await loadSchoolEventStaffing(db, [2])).get(2)).toEqual({ assigned: 0, assignedProviders: [], pending: 4 });
  db.execute.mockReset().mockResolvedValueOnce([Array.from({ length: 8 }, (_, i) => ({ company_event_id: 2, id: i + 1 }))])
    .mockRejectedValueOnce(new Error('missing requests')).mockRejectedValueOnce(new Error('count failed'));
  expect((await loadSchoolEventStaffing(db, [2])).get(2)).toEqual({ assigned: 0, assignedProviders: [], pending: 0 });
});

it('does not query empty event lists and binds only distinct validated event IDs', async () => {
  const db = { execute: vi.fn().mockResolvedValue([[]]) };
  expect((await loadSchoolEventStaffing(db, [])).size).toBe(0);
  expect(db.execute).not.toHaveBeenCalled();
  await loadSchoolEventStaffing(db, [2, '2', -1, '3 OR 1=1', 3]);
  expect(db.execute.mock.calls.every(([, ids]) => JSON.stringify(ids) === '[2,3]')).toBe(true);
});


it('batches warning assignment rows without changing their distinct-provider semantics', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([[{ company_event_id: 2, cnt: 14 }]])
    .mockResolvedValueOnce([[{ company_event_id: 2, cnt: 3 }]]) };
  const result = await loadSchoolEventWarningCounts(db, [2, 3]);
  expect(db.execute).toHaveBeenCalledTimes(2);
  expect(result.get(2)).toEqual({ assigned: 14, pending: 3 });
  expect(result.get(3)).toEqual({ assigned: 0, pending: 0 });
});

it('preserves warnings missing-schema fallback while propagating non-schema failures', async () => {
  const db = { execute: vi.fn().mockRejectedValueOnce({ code: 'ER_NO_SUCH_TABLE' }).mockResolvedValueOnce([[{ company_event_id: 2, cnt: 4 }]]) };
  expect((await loadSchoolEventWarningCounts(db, [2])).get(2)).toEqual({ assigned: 0, pending: 4 });
  const failure = Object.assign(new Error('timeout'), { code: 'ER_QUERY_TIMEOUT' });
  db.execute.mockReset().mockRejectedValueOnce(failure).mockResolvedValueOnce([[]]);
  await expect(loadSchoolEventWarningCounts(db, [2])).rejects.toBe(failure);
});
