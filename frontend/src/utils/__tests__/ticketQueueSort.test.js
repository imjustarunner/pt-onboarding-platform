import { expect, it } from 'vitest';
import { sortTicketQueue } from '../ticketQueueSort.js';
const rows = [
  { id: 1, school_name: 'Zulu', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-30T10:00:00Z' },
  { id: 2, school_name: 'Alpha', created_at: '2026-11-29T10:00:00Z' },
  { id: 3, school_name: 'Alpha', created_at: '2026-11-29T10:00:00Z', last_activity_at: '2026-11-30T11:00:00Z' }
];
it('distinguishes newest received from most recent activity and uses stable IDs for equal dates', () => {
  expect(sortTicketQueue(rows,'newest').map(t => t.id)).toEqual([3,2,1]);
  expect(sortTicketQueue(rows,'oldest').map(t => t.id)).toEqual([1,2,3]);
  expect(sortTicketQueue(rows,'activity').map(t => t.id)).toEqual([3,1,2]);
  expect(rows.map(t => t.id)).toEqual([1,2,3]);
});
it('keeps school ordering and server-priority ordering available', () => {
  expect(sortTicketQueue(rows,'school_asc').map(t => t.id)).toEqual([3,2,1]);
  expect(sortTicketQueue(rows,'school_desc').map(t => t.id)).toEqual([1,3,2]);
  expect(sortTicketQueue(rows,'priority').map(t => t.id)).toEqual([1,2,3]);
});
