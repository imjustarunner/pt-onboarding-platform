import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTodayResponseTargets,
  runTodayResponsesBatch
} from '../guardianAppointments.controller.js';

test('parseTodayResponseTargets deduplicates, validates, and caps targets at 25', () => {
  const many = Array.from({ length: 40 }, (_, i) => `${i + 1}:10`).join(',');
  const parsed = parseTodayResponseTargets({ targets: `501:10,bad,501:10,-1:10,502:10,${many}` });
  assert.equal(parsed.length, 25);
  assert.deepEqual(parsed[0], { key: '501:10', clientId: 501, agencyId: 10 });
  assert.deepEqual(parsed[1], { key: '502:10', clientId: 502, agencyId: 10 });
});

test('runTodayResponsesBatch rejects guardian preview mode with 403', async () => {
  let called = false;
  const result = await runTodayResponsesBatch({
    userId: 9,
    query: { targets: '501:10' },
    guardianPreviewMode: true,
    listAppointments: async () => { called = true; return []; }
  });
  assert.equal(result.status, 403);
  assert.equal(called, false);
});

test('runTodayResponsesBatch enforces per-child authorization and isolates denied/noView siblings', async () => {
  const seenCalls = [];
  const result = await runTodayResponsesBatch({
    userId: 42,
    query: { targets: '501:10,502:10,503:10,invalid,501:10' },
    guardianPreviewMode: false,
    listAppointments: async ({ userId, clientId, agencyId, responseToday }) => {
      seenCalls.push({ userId, clientId, agencyId, responseToday });
      assert.equal(userId, 42);
      assert.equal(responseToday, true);
      if (clientId === 502) {
        const err = new Error('Forbidden');
        err.status = 403;
        throw err;
      }
      return [{ id: 900 + clientId, clientId, agencyId, startAt: '2026-12-09T17:00:00Z' }];
    }
  });

  assert.equal(result.status, 200);
  assert.equal(seenCalls.length, 3);
  assert.deepEqual(result.body, {
    byClient: {
      '501:10': [{ id: 1401, clientId: 501, agencyId: 10, startAt: '2026-12-09T17:00:00Z' }],
      '503:10': [{ id: 1403, clientId: 503, agencyId: 10, startAt: '2026-12-09T17:00:00Z' }]
    }
  });
});
