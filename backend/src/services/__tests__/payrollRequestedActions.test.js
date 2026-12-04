import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));
import { parseRequestedPayrollAction, requestedPayrollAction } from '../payrollRequestedActions.service.js';
import { collectTimeClaimNotices } from '../payrollTimeClaimNotifications.service.js';
import { buildPayrollTimeClaimEmail } from '../payrollTimeClaimEmail.js';
import { createBonusDelivery } from '../payrollBonusNotifications.service.js';
import PayrollTimeClaim from '../../models/PayrollTimeClaim.model.js';

let sqlite, db, deps;
const requestId = '03e7bc70-2536-43ed-a6c8-3c042be29524';
const actor = { type: 'automation', subject: 'scoped-automation-subject', name: 'Requesting Owner' };
const bonus = extra => ({ requestId, agencyId: 2, userId: 7, operation: 'bonus', periodId: 3, amount: 20,
  reason: 'We appreciate your help.', awardedBy: 'Michael and Rachel', approvalReference: 'owner-request-20261203', ...extra });
const meeting = extra => ({ requestId, agencyId: 2, userId: 7, operation: 'external_meeting', claimDate: '2026-12-03',
  startTime: '07:17', endTime: '07:57', timeZone: 'America/Denver', purpose: 'App transition meeting', rateType: 'admin_time',
  approvalReference: 'owner-request-20261203', ...extra });
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,first_name TEXT,last_name TEXT,email TEXT,work_email TEXT,is_archived INTEGER);
    CREATE TABLE user_agencies(user_id INTEGER,agency_id INTEGER,is_active INTEGER);
    CREATE TABLE payroll_periods(id INTEGER,agency_id INTEGER,status TEXT,period_start TEXT,period_end TEXT,posted_at TEXT,finalized_at TEXT,ran_at TEXT,ran_by_user_id INTEGER);
    CREATE TABLE payroll_adjustments(payroll_period_id INTEGER,agency_id INTEGER,user_id INTEGER,bonus_amount REAL,updated_by_user_id INTEGER,
      mileage_amount REAL DEFAULT 0,updated_at TEXT,PRIMARY KEY(payroll_period_id,user_id));
    CREATE TABLE payroll_summaries(payroll_period_id INTEGER);
    CREATE TABLE payroll_bonus_notifications(id INTEGER PRIMARY KEY,agency_id INTEGER,payroll_period_id INTEGER,user_id INTEGER,actor_user_id INTEGER,
      previous_amount REAL,total_amount REAL,amount REAL,reason TEXT,awarded_by TEXT,automation_subject TEXT,approved_by_name TEXT,approval_reference TEXT);
    CREATE TABLE payroll_requested_actions(request_id TEXT PRIMARY KEY,agency_id INTEGER,user_id INTEGER,operation TEXT,payload_hash TEXT,
      actor_type TEXT,actor_user_id INTEGER,automation_subject TEXT,approved_by_name TEXT,approval_reference TEXT,result_json TEXT);
    CREATE TABLE payroll_time_claims(id INTEGER PRIMARY KEY,agency_id INTEGER,user_id INTEGER,submitted_by_user_id INTEGER,status TEXT,
      claim_type TEXT,claim_date TEXT,payload_json TEXT,suggested_payroll_period_id INTEGER,payroll_notice_json TEXT,
      payroll_notice_requested INTEGER GENERATED ALWAYS AS (payroll_notice_json IS NOT NULL) STORED);
    CREATE TABLE payroll_time_claim_notifications(id INTEGER PRIMARY KEY,agency_id INTEGER,payroll_period_id INTEGER,user_id INTEGER,actor_user_id INTEGER,
      previous_amount REAL,total_amount REAL,amount REAL,reason TEXT,awarded_by TEXT,automation_subject TEXT,approved_by_name TEXT,approval_reference TEXT,
      claim_id INTEGER UNIQUE,snapshot_json TEXT,status TEXT DEFAULT 'pending',attempts INTEGER DEFAULT 0,error_code TEXT,internet_message_id TEXT,communication_id INTEGER,
      next_attempt_at TEXT DEFAULT CURRENT_TIMESTAMP,sent_at TEXT);
    CREATE TABLE agencies(id INTEGER,name TEXT,slug TEXT,portal_url TEXT,custom_domain TEXT,color_palette TEXT);
    CREATE TABLE email_sender_identities(id INTEGER,agency_id INTEGER,identity_key TEXT,is_active INTEGER,from_email TEXT);
    CREATE TABLE managed_workspace_groups(agency_id INTEGER,group_key TEXT,email TEXT,last_synced_at TEXT);
    CREATE TABLE user_communications(id INTEGER,agency_id INTEGER,template_type TEXT,delivery_status TEXT,sent_at TEXT,delivered_at TEXT,metadata TEXT);
    INSERT INTO users VALUES(7,'Recipient','Example','recipient@example.org','recipient@agency.example',0),(9,'Payroll','Person','payroll-person@example.org',NULL,0);
    INSERT INTO user_agencies VALUES(7,2,1),(9,2,1);
    INSERT INTO payroll_periods VALUES(3,2,'staged','2026-12-01','2026-12-14',NULL,NULL,NULL,NULL);
    INSERT INTO payroll_adjustments VALUES(3,2,7,10,9,17,NULL);
    INSERT INTO agencies VALUES(2,'ITSCO','itsco','itsco',NULL,NULL);
    INSERT INTO email_sender_identities VALUES(40,2,'payroll',1,'payroll@itsco.health');
    INSERT INTO managed_workspace_groups VALUES(2,'founders','founders@itsco.health','2026-12-03');`);
  db = { execute: vi.fn(async (sql, values = []) => {
    if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
    if (sql.includes('RELEASE_LOCK')) return [[{}]];
    let translated = sql.replaceAll(' FOR UPDATE', '').replace('INSERT IGNORE', 'INSERT OR IGNORE')
      .replace(/ ON DUPLICATE KEY UPDATE bonus_amount=VALUES\(bonus_amount\),updated_by_user_id=VALUES\(updated_by_user_id\),updated_at=CURRENT_TIMESTAMP/,
        ' ON CONFLICT(payroll_period_id,user_id) DO UPDATE SET bonus_amount=excluded.bonus_amount,updated_by_user_id=excluded.updated_by_user_id,updated_at=CURRENT_TIMESTAMP')
      .replace(/DATE_ADD\(CURRENT_TIMESTAMP,INTERVAL 5 MINUTE\)/g, "datetime('now','+5 minutes')");
    translated = translated.replace(' ON DUPLICATE KEY UPDATE claim_id=VALUES(claim_id)', ' ON CONFLICT(claim_id) DO NOTHING');
    const statement = sqlite.prepare(translated);
    if (/^\s*SELECT/i.test(sql)) return [statement.all(...values)];
    const result = statement.run(...values);
    return [{ affectedRows: Number(result.changes), insertId: Number(result.lastInsertRowid) }];
  }), beginTransaction: async () => sqlite.exec('BEGIN'), commit: async () => sqlite.exec('COMMIT'), rollback: async () => sqlite.exec('ROLLBACK'), release: vi.fn() };
  db.getConnection = async () => db;
  deps = { db, now: new Date('2026-12-03T23:00:00Z'), rate: vi.fn(async () => 30), window: vi.fn(async () => ({ ok: true, suggestedPayrollPeriodId: 3 })) };
});
afterEach(() => sqlite.close());

it('adds a bonus once without replacing existing bonus money or other adjustments, and records automation separately', async () => {
  expect(await requestedPayrollAction(bonus(), actor, { ...deps, preflight: true })).toMatchObject({ status: 'ready', totalAmount: 30 });
  expect(sqlite.prepare('SELECT bonus_amount FROM payroll_adjustments').get().bonus_amount).toBe(10);
  await requestedPayrollAction(bonus(), actor, deps);
  expect(await requestedPayrollAction(bonus(), actor, deps)).toMatchObject({ reused: true, status: 'applied' });
  expect(sqlite.prepare('SELECT * FROM payroll_adjustments').get()).toMatchObject({ bonus_amount: 30, mileage_amount: 17, updated_by_user_id: null });
  expect(sqlite.prepare('SELECT * FROM payroll_bonus_notifications').get()).toMatchObject({ actor_user_id: null,
    automation_subject: actor.subject, approved_by_name: actor.name, awarded_by: 'Michael and Rachel', amount: 20 });
  await expect(requestedPayrollAction(bonus({ amount: 50 }), actor, deps)).rejects.toMatchObject({ code: 'PAYROLL_REQUEST_CHANGED' });
});
it('rolls back money when the action receipt cannot be recorded and rejects locked periods or another company', async () => {
  sqlite.exec('DROP TABLE payroll_requested_actions');
  await expect(requestedPayrollAction(bonus(), actor, deps)).rejects.toThrow();
  expect(sqlite.prepare('SELECT bonus_amount FROM payroll_adjustments').get().bonus_amount).toBe(10);
  await expect(requestedPayrollAction(bonus({ agencyId: 6 }), actor, deps)).rejects.toMatchObject({ code: 'PAYROLL_EMPLOYEE_UNAVAILABLE' });
});
it('records exactly 40 minutes at the assigned Admin Time rate, with an automation actor and durable notification marker', async () => {
  const result = await requestedPayrollAction(meeting(), actor, deps);
  expect(result).toMatchObject({ totalMinutes: 40, hourlyRate: 30, estimatedAmount: 20, claimId: 1 });
  expect(deps.rate.mock.calls[0][0].payload.serviceCode).toBe('Admin Time');
  const claim = sqlite.prepare('SELECT * FROM payroll_time_claims').get();
  expect(claim.submitted_by_user_id).toBeNull();
  expect(JSON.parse(claim.payload_json)).toMatchObject({ totalMinutes: 40, categoryGroup: 'admin_duties',
    payrollNotice: { actorType: 'automation', automationSubject: actor.subject } });
  await collectTimeClaimNotices(db); await collectTimeClaimNotices(db);
  expect(sqlite.prepare('SELECT COUNT(*) n FROM payroll_time_claim_notifications').get().n).toBe(1);
  const send = vi.fn(async () => ({ id: 'provider-mail-one', communicationId: 44 }));
  const delivery = createBonusDelivery({ db, send, kind: 'time_claim', build: buildPayrollTimeClaimEmail });
  expect(await delivery.deliver(1)).toMatchObject({ status: 'sent' });
  expect(send.mock.calls[0][0]).toMatchObject({ templateType: 'payroll_time_claim_added', cc: 'payroll@itsco.health',
    bcc: 'founders@itsco.health', generatedByUserId: null, internetMessageIdOverride: '<payroll-time-claim-1@itsco.health>' });
  expect(send.mock.calls[0][0].text).toContain('40 minutes');
  expect(send.mock.calls[0][0].text).toContain('Submitted for payroll review');
  expect(send.mock.calls[0][0].html).not.toContain('founders@');
});
it('blocks missing rates, submission-window errors and overlapping manual or automatic claim times', async () => {
  deps.rate.mockResolvedValueOnce(null);
  await expect(requestedPayrollAction(meeting(), actor, deps)).rejects.toMatchObject({ code: 'MEETING_RATE_UNAVAILABLE' });
  deps.window.mockResolvedValueOnce({ ok: false, status: 409 });
  await expect(requestedPayrollAction(meeting(), actor, deps)).rejects.toMatchObject({ code: 'MEETING_SUBMISSION_WINDOW' });
  await requestedPayrollAction(meeting(), actor, deps);
  await expect(requestedPayrollAction(meeting({ requestId: '77e7bc70-2536-43ed-a6c8-3c042be29524', startTime: '07:20' }), actor, deps)).rejects.toMatchObject({ code: 'MEETING_TIME_OVERLAP' });
});
it('attributes an app-created claim to the actual payroll person and reuses the same claim after a lost response', async () => {
  const human = { type: 'human', userId: 9, name: 'Payroll Person' };
  await requestedPayrollAction(meeting(), human, deps);
  const again = await requestedPayrollAction(meeting(), human, deps);
  expect(again).toMatchObject({ claimId: 1, reused: true });
  expect(sqlite.prepare('SELECT submitted_by_user_id FROM payroll_time_claims').get().submitted_by_user_id).toBe(9);
  await collectTimeClaimNotices(db);
  expect(sqlite.prepare('SELECT awarded_by,actor_user_id FROM payroll_time_claim_notifications').get()).toMatchObject({ awarded_by: 'Payroll Person', actor_user_id: 9 });
});
it('retains the original notice if the provider edits the claim before its email is collected, and preserves exact approved minutes', async () => {
  await requestedPayrollAction(meeting(), actor, deps);
  sqlite.exec(`UPDATE payroll_time_claims SET payload_json='{"purpose":"Edited later"}'`);
  await collectTimeClaimNotices(db);
  expect(sqlite.prepare('SELECT reason FROM payroll_time_claim_notifications').get().reason).toBe('App transition meeting');
  expect(PayrollTimeClaim._normalize({ claim_type: 'indirect_time', status: 'approved', credits_hours: 0.67,
    payload_json: '{"source":"payroll_external_meeting","totalMinutes":40}' }).credits_hours).toBe(40 / 60);
});
it('rejects invalid dates, future meetings, DST gaps and ambiguities, missing purpose and fractional bonus cents', () => {
  for (const change of [{ claimDate: '2026-02-30' }, { claimDate: '2026-12-04' }, { claimDate: '2026-03-08', startTime: '02:17', endTime: '03:57' },
    { claimDate: '2026-11-01', startTime: '01:17', endTime: '01:57' }, { purpose: '' }, { endTime: '07:10' }]) {
    expect(() => parseRequestedPayrollAction(meeting(change), deps.now)).toThrow();
  }
  expect(() => parseRequestedPayrollAction(bonus({ amount: 20.005 }), deps.now)).toThrow();
});
