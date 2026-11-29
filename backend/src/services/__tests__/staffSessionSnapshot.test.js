import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import pool from '../../config/database.js';
import clinicalPool from '../../config/clinicalDatabase.js';
import { readMySessionSnapshot, readMobileSessionSnapshot, getMySessionSnapshot } from '../../controllers/staffSessionSnapshot.controller.js';
import { dashboardPeriods, loadStaffSessionSnapshot, summarizeStaffWeek } from '../staffSessionSnapshot.service.js';

const zone = 'America/Denver';
const now = new Date('2026-11-28T18:00:00Z');
const signed = value => Date.parse(value);
after(async () => { await Promise.all([pool.end(), clinicalPool.end()]); });

const memberships = [
  { id: 21, name: 'Agency A', timezone: zone },
  { id: 22, name: 'Agency B', timezone: 'America/Chicago' }
];

test('mobile snapshots use the device identity and are limited to its verified workspaces', async () => {
  let reads = 0;
  const db = { execute: async (_sql, params) => { reads++; assert.deepEqual(params, [7, 21]); return [memberships]; } };
  const load = async identity => identity;
  await assert.rejects(readMobileSessionSnapshot({ surface: 'family', user: { id: 7, role: 'guardian' } }, {}, db, load), { status: 403 });
  await assert.rejects(readMobileSessionSnapshot({ surface: 'staff', user: { id: 7, role: 'guardian' } }, {}, db, load), { status: 403 });
  assert.equal(reads, 0);
  const context = { surface: 'staff', user: { id: 7, role: 'provider' }, workspace: { id: 21 }, agencies: [{ id: 21 }] };
  const result = await readMobileSessionSnapshot(context, { userId: 31, agencyId: 22, weeksAgo: '1' }, db, load);
  assert.deepEqual(result, { userId: 7, agencyIds: [21], weeksAgo: '1', timeZone: zone, selectedAgencyId: null, agencies: [{ id: 21, name: 'Agency A' }] });
  await assert.rejects(readMobileSessionSnapshot(context, { selectedAgencyId: 22 }, db, load), { status: 403 });
});
const row = (id, status, settings = {}) => ({
  id, status, end_at: '2026-11-26 19:00:00', setting: 'office', is_clinical: 1, ...settings
});

test('uses local Monday boundaries and a fixed 365-day July 1 visit window', () => {
  const periods = dashboardPeriods({ now, timeZone: zone });
  assert.equal(periods.weekStart, '2026-11-23');
  assert.equal(periods.lastDay, '2026-11-29');
  assert.equal(periods.historyStart, '2026-08-31');
  assert.deepEqual(periods.fiscal, { start: '2026-07-01', end: '2027-06-30', today: '2026-11-28' });
  const leap = dashboardPeriods({ now: new Date('2028-06-30T18:00:00Z'), timeZone: zone });
  assert.deepEqual(leap.fiscal, { start: '2027-07-01', end: '2028-06-29', today: '2028-06-29' });
  const prior = dashboardPeriods({ now: new Date('2026-11-30T03:00:00Z'), timeZone: zone, weeksAgo: 1 });
  assert.equal(prior.weekStart, '2026-11-16');
});

test('keeps scheduled completion, attendance outcomes and signing turnaround distinct', () => {
  const rows = [
    row(1, 'completed', { confirmed: 1 }),
    row(2, 'completed', { setting: 'telehealth' }),
    row(3, 'no_show'),
    row(4, 'canceled_by_guardian', { cancellation_origin: 'family' }),
    row(5, 'canceled_by_provider', { cancellation_origin: 'provider' }),
    row(6, 'late_canceled', { cancellation_origin: 'neutral' }),
    row(7, 'scheduled', { end_at: '2026-11-29 19:00:00', setting: 'other' }),
    row(8, 'no_show_pending'),
    row(9, 'completed', { is_clinical: 0, setting: 'other' })
  ];
  const signatureTimes = new Map([
    [1, [signed('2026-11-26T20:00:00Z'), Infinity]],
    [2, [signed('2026-11-28T01:00:00Z')]]
  ]);
  assert.deepEqual(summarizeStaffWeek(rows, +now, signatureTimes), {
    scheduled: 9, completed: 3, noShows: 1, waitingAttendance: 1, canceled: 3,
    providerCanceled: 1, clientCanceled: 1, otherCanceled: 1, office: 6, telehealth: 1,
    otherSettings: 2, officeUnconfirmed: 2, documentationSessions: 3, signed: 2,
    signedWithin24Hours: 1, overdue: 1, awaitingSignature: 1, completionRate: 33,
    keptRate: 43, cancellationRate: 33, officeEligible: 3, officeUnconfirmedRate: 67,
    within24Rate: 50, averageSigningMinutes: 930
  });
  const empty = summarizeStaffWeek([], +now);
  assert.equal(empty.within24Rate, null);
  assert.equal(empty.completionRate, null);
  assert.equal(empty.averageSigningMinutes, null);
});

test('defaults to all active memberships and only allows an agency the user belongs to', async () => {
  const db = { execute: async (sql, params) => {
    assert.match(sql, /user_agencies/);
    assert.match(sql, /ua.is_active/);
    assert.match(sql, /a.is_archived/);
    assert.deepEqual(params, [7, 21]);
    return [memberships];
  } };
  const load = async args => args;
  const scope = { userId: 7, agencyId: 21, weeksAgo: '1' };
  const all = await readMySessionSnapshot(scope, db, load);
  assert.deepEqual(all, {
    userId: 7, agencyIds: [21, 22], weeksAgo: '1', timeZone: zone, selectedAgencyId: null,
    agencies: [{ id: 21, name: 'Agency A' }, { id: 22, name: 'Agency B' }]
  });
  const filtered = await readMySessionSnapshot({ ...scope, selectedAgencyId: '22' }, db, load);
  assert.deepEqual(filtered.agencyIds, [22]);
  assert.equal(filtered.timeZone, 'America/Chicago');
  assert.equal(filtered.selectedAgencyId, 22);
  await assert.rejects(readMySessionSnapshot({ ...scope, selectedAgencyId: 99 }, db, load), { status: 403 });
  for (const user of [{ id: 7, role: 'guardian' }, { id: 7, role: 'provider', scopedAgencyId: 21 }]) {
    await getMySessionSnapshot({ user, query: { agencyId: 22, providerId: 31 } }, {}, error => assert.equal(error.status, 403));
  }
});

test('applies the higher-than-24 threshold to assigned clients and returns only aggregate values', async () => {
  const base = { userId: 7, agencyId: 21, now, timeZone: zone };
  const appointments = [
    row(90, 'completed', { start_at: '2026-11-26 18:00:00', clinical_session_id: 510, office_event_id: 610 }),
    row(91, 'completed', { start_at: '2026-11-20 18:00:00', is_clinical: 0 })
  ];
  const db = { execute: async (sql, params) => {
    if (sql.includes('FROM clinical_work_archive_resources')) return [[]];
    if (sql.includes('AS cancellation_origin')) {
      assert.deepEqual(params, [7, 21, '2026-08-31 06:00:00', '2026-11-30 07:00:00']);
      return [appointments];
    }
    if (sql.includes('termination_last_provider_id')) return [[{ id: 50, end_date: '2026-11-24' }]];
    if (sql.includes('SELECT DISTINCT a.id, a.start_at')) return [[
      { id: 91, client_id: 50, start_at: '2026-11-20 18:00:00' },
      { id: 90, client_id: 50, start_at: '2026-11-26 18:00:00' }
    ]];
    if (sql.includes('FROM clients c')) {
      assert.deepEqual(params, [21, 7, 7]);
      return [[{ id: 51 }, { id: 52 }]];
    }
    if (sql.includes('FROM client_fiscal_session_history')) return [[
      { client_id: 51, through_date: '2026-09-01', session_count: 24 },
      { client_id: 52, through_date: '2026-09-01', session_count: 25 }
    ]];
    return [[]];
  } };
  const care = { execute: async (sql, params) => {
    if (!sql.includes('FROM clinical_sessions s')) return [[]];
    assert.deepEqual(params, [7, 21, 90, 510, 610]);
    return [[
      { id: 801, sessionId: 510, appointment_id: 90, provider_signed_at: '2026-11-26 21:00:00' },
      { id: 802, sessionId: 510, appointment_id: 90, provider_signed_at: '2026-11-26 20:00:00' },
      { id: null, sessionId: 511, appointment_id: 90, provider_signed_at: null }
    ]];
  } };
  const snapshot = await loadStaffSessionSnapshot(base, db, care);
  assert.equal(snapshot.weekly.averageSigningMinutes, 60);
  assert.equal(snapshot.weekly.awaitingSignature, 1);
  assert.equal(snapshot.comparison.priorCompleted, 1);
  assert.equal(snapshot.termination.averageSessions, 1);
  assert.equal(snapshot.utilization.atThreshold, 1);
  assert.equal(snapshot.utilization.overThreshold, 1);
  assert.equal(JSON.stringify(snapshot).includes('client_id'), false);
  assert.equal(JSON.stringify(snapshot).includes('appointment_id'), false);
  await assert.rejects(loadStaffSessionSnapshot({ ...base, weeksAgo: -1 }, db, care), { status: 400 });
});
