import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {} }));
import { buildPayrollBonusEmail, bonusEmailBrand } from '../payrollBonusEmail.js';
import { validateBonusChange, saveAdjustmentsWithBonusNotice, createBonusDelivery, listBonusNotices } from '../payrollBonusNotifications.service.js';
import { messageInboxPolicySql, messageInboxPolicyCteSql, INBOX_REVIEW_CATEGORIES } from '../messageInboxPolicy.js';

let sqlite, db, send, save;
const input = (extra = {}) => ({ agencyId: 2, payrollPeriodId: 3, userId: 7, updatedByUserId: 9, bonusAmount: 20, ...extra });
const note = { previousAmount: 0, reason: 'Thank you for helping us. You made our day.', awardedBy: 'Michael and Rachel' };
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE payroll_periods(id INTEGER,agency_id INTEGER,status TEXT,period_start TEXT,period_end TEXT);
    CREATE TABLE user_agencies(agency_id INTEGER,user_id INTEGER,is_active INTEGER);
    CREATE TABLE payroll_adjustments(payroll_period_id INTEGER,user_id INTEGER,bonus_amount REAL,PRIMARY KEY(payroll_period_id,user_id));
    CREATE TABLE payroll_bonus_notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,agency_id INTEGER,payroll_period_id INTEGER,user_id INTEGER,
      actor_user_id INTEGER,previous_amount REAL,total_amount REAL,amount REAL,reason TEXT,awarded_by TEXT,status TEXT DEFAULT 'pending',
      attempts INTEGER DEFAULT 0,communication_id INTEGER,internet_message_id TEXT,error_code TEXT,next_attempt_at TEXT DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,sent_at TEXT);
    CREATE TABLE users(id INTEGER,first_name TEXT,email TEXT,work_email TEXT);
    CREATE TABLE agencies(id INTEGER,name TEXT,slug TEXT,portal_url TEXT,custom_domain TEXT,color_palette TEXT);
    CREATE TABLE email_sender_identities(id INTEGER,agency_id INTEGER,identity_key TEXT,is_active INTEGER,from_email TEXT);
    CREATE TABLE managed_workspace_groups(agency_id INTEGER,group_key TEXT,email TEXT,last_synced_at TEXT);
    CREATE TABLE user_communications(id INTEGER,agency_id INTEGER,template_type TEXT,delivery_status TEXT,sent_at TEXT,delivered_at TEXT,metadata TEXT);
    INSERT INTO payroll_periods VALUES(3,2,'staged','2026-12-01','2026-12-14');
    INSERT INTO user_agencies VALUES(2,7,1);
    INSERT INTO users VALUES(7,'Recipient','login@example.org','staff@agency.example');
    INSERT INTO agencies VALUES(2,'ITSCO','itsco','itsco',NULL,NULL);
    INSERT INTO email_sender_identities VALUES(40,2,'payroll',1,'payroll@itsco.health'),(41,5,'payroll',1,'payroll@other.example');
    INSERT INTO managed_workspace_groups VALUES(2,'founders','founders@itsco.health','2026-12-01');`);
  const locks = new Set();
  db = { execute: vi.fn(async (sql, parameters = []) => {
    if (sql.includes('GET_LOCK')) { const acquired = !locks.has(parameters[0]); if (acquired) locks.add(parameters[0]); return [[{ acquired: Number(acquired) }]]; }
    if (sql.includes('RELEASE_LOCK')) { locks.delete(parameters[0]); return [[{}]]; }
    const translated = sql.replace(/ FOR UPDATE/g, '').replace(/DATE_ADD\(CURRENT_TIMESTAMP,INTERVAL 5 MINUTE\)/g, "datetime('now','+5 minutes')")
      .replace(/JSON_UNQUOTE\(JSON_EXTRACT\(metadata,'\$\.(internetMessageId(?:Override)?)'\)\)/g, "json_extract(metadata,'$.$1')");
    const statement = sqlite.prepare(translated);
    if (/^\s*SELECT/i.test(sql)) return [statement.all(...parameters)];
    const result = statement.run(...parameters);
    return [{ affectedRows: Number(result.changes), insertId: Number(result.lastInsertRowid) }];
  }), beginTransaction: vi.fn(async () => sqlite.exec('BEGIN')), commit: vi.fn(async () => sqlite.exec('COMMIT')),
  rollback: vi.fn(async () => sqlite.exec('ROLLBACK')), release: vi.fn() };
  db.getConnection = async () => db;
  save = vi.fn(async (row, connection) => {
    await connection.execute(`INSERT INTO payroll_adjustments VALUES(?,?,?) ON CONFLICT(payroll_period_id,user_id) DO UPDATE SET bonus_amount=excluded.bonus_amount`,
      [row.payrollPeriodId, row.userId, row.bonusAmount]);
  });
  send = vi.fn(async () => ({ id: 'gmail-one', communicationId: 100 }));
});
afterEach(() => sqlite.close());

it('commits the bonus and notification atomically and makes repeated saves idempotent', async () => {
  expect(await saveAdjustmentsWithBonusNotice(input(), note, { db, save })).toEqual({ notificationId: 1 });
  expect(await saveAdjustmentsWithBonusNotice(input(), note, { db, save })).toEqual({ notificationId: null });
  expect(sqlite.prepare('SELECT COUNT(*) n FROM payroll_bonus_notifications').get().n).toBe(1);
  expect((await listBonusNotices({ agencyId: 2, userId: 7 }, db))[0]).toMatchObject({ awarded_by: 'Michael and Rachel', amount: 20 });
  expect(await listBonusNotices({ agencyId: 5, userId: 7 }, db)).toEqual([]);
});
it('rolls back a saved adjustment when its durable email event cannot be recorded', async () => {
  sqlite.exec('DROP TABLE payroll_bonus_notifications');
  await expect(saveAdjustmentsWithBonusNotice(input(), note, { db, save })).rejects.toThrow();
  expect(sqlite.prepare('SELECT COUNT(*) n FROM payroll_adjustments').get().n).toBe(0);
});
it('requires reason and giver for changes while preserving legacy unrelated saves', () => {
  expect(validateBonusChange({ beforeAmount: 20, amount: 20 })).toBeNull();
  expect(() => validateBonusChange({ beforeAmount: 0, amount: 20, awardedBy: 'Michael' })).toThrow('reason');
  expect(() => validateBonusChange({ beforeAmount: 0, amount: 20, reason: 'Thank you' })).toThrow('who');
});
it('rejects stale edits, other-company recipients and locked pay periods', async () => {
  await saveAdjustmentsWithBonusNotice(input(), note, { db, save });
  await expect(saveAdjustmentsWithBonusNotice(input({ bonusAmount: 25 }), note, { db, save })).rejects.toMatchObject({ code: 'BONUS_CHANGED' });
  await expect(saveAdjustmentsWithBonusNotice(input({ userId: 8 }), note, { db, save })).rejects.toMatchObject({ code: 'BONUS_PROVIDER_UNAVAILABLE' });
  sqlite.exec("UPDATE payroll_periods SET status='posted'");
  await expect(saveAdjustmentsWithBonusNotice(input({ bonusAmount: 25 }), note, { db, save })).rejects.toMatchObject({ code: 'PAYROLL_PERIOD_LOCKED' });
});
it('sends once with the agency payroll sender and CC, founders BCC, and real actor separate from attribution', async () => {
  await saveAdjustmentsWithBonusNotice(input(), note, { db, save });
  const delivery = createBonusDelivery({ db, send });
  await Promise.all([delivery.deliver(1), delivery.deliver(1)]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toMatchObject({ senderIdentityId: 40, to: 'staff@agency.example', cc: 'payroll@itsco.health', bcc: 'founders@itsco.health',
    source: 'auto', generatedByUserId: 9, userId: 7, templateType: 'payroll_bonus_applied' });
  expect(send.mock.calls[0][0].html).toContain('Michael and Rachel');
  expect(send.mock.calls[0][0].html).not.toContain('founders@');
});
it('preserves pending delivery for missing configuration and retries without another award', async () => {
  await saveAdjustmentsWithBonusNotice(input(), note, { db, save });
  sqlite.exec("DELETE FROM managed_workspace_groups");
  const delivery = createBonusDelivery({ db, send });
  expect(await delivery.deliver(1)).toMatchObject({ status: 'pending' });
  expect(send).not.toHaveBeenCalled();
  sqlite.exec("INSERT INTO managed_workspace_groups VALUES(2,'founders','founders@itsco.health','2026-12-01')");
  expect(await delivery.deliver(1)).toMatchObject({ status: 'sent' });
  expect(sqlite.prepare('SELECT bonus_amount FROM payroll_adjustments').get().bonus_amount).toBe(20);
});
it('holds uncertain delivery instead of sending twice, then reconciles the provider receipt', async () => {
  await saveAdjustmentsWithBonusNotice(input(), note, { db, save });
  send.mockRejectedValueOnce(new Error('response lost'));
  const delivery = createBonusDelivery({ db, send });
  expect(await delivery.deliver(1)).toMatchObject({ status: 'delivery_unknown' });
  expect(await delivery.deliver(1)).toMatchObject({ status: 'delivery_unknown' });
  expect(send).toHaveBeenCalledTimes(1);
  sqlite.exec(`INSERT INTO user_communications VALUES(100,2,'payroll_bonus_applied','sent','2026-12-01',NULL,'{"internetMessageId":"<payroll-bonus-1@itsco.health>"}')`);
  await delivery.tick();
  expect(sqlite.prepare('SELECT status,communication_id FROM payroll_bonus_notifications').get()).toMatchObject({ status: 'sent', communication_id: 100 });
});
it('keeps subsequent changes behind unresolved earlier email and explains decreases as corrections', async () => {
  await saveAdjustmentsWithBonusNotice(input(), note, { db, save });
  await saveAdjustmentsWithBonusNotice(input({ bonusAmount: 10 }), { ...note, previousAmount: 20, reason: 'Corrected amount' }, { db, save });
  const delivery = createBonusDelivery({ db, send });
  expect(await delivery.deliver(2)).toMatchObject({ status: 'waiting' });
  await delivery.deliver(1); await delivery.deliver(2);
  expect(send.mock.calls[1][0].subject).toContain('updated');
  expect(send.mock.calls[1][0].text).toContain('now $10.00');
});
it('recovers a changed Gmail message ID using its original override without treating partial delivery as sent', async () => {
  await saveAdjustmentsWithBonusNotice(input(), note, { db, save });
  send.mockRejectedValueOnce(new Error('response lost'));
  const delivery = createBonusDelivery({ db, send });
  await delivery.deliver(1);
  sqlite.exec(`INSERT INTO user_communications VALUES(100,2,'payroll_bonus_applied','sent','2026-12-01',NULL,
    '{"internetMessageId":"<changed@gmail.example>","internetMessageIdOverride":"<payroll-bonus-1@itsco.health>","relay":{"partial":true}}')`);
  await delivery.tick();
  expect(sqlite.prepare('SELECT status FROM payroll_bonus_notifications').get().status).toBe('delivery_unknown');
  sqlite.exec(`UPDATE user_communications SET metadata='{"internetMessageIdOverride":"<payroll-bonus-1@itsco.health>"}'`);
  await delivery.tick();
  expect(sqlite.prepare('SELECT status FROM payroll_bonus_notifications').get().status).toBe('sent');
  expect(send).toHaveBeenCalledTimes(1);
});
it.each([{ queued: true, communicationId: 100 }, { redirected: true, id: 'redirect' }, { relay: { partial: true }, id: 'partial' }])('does not claim an unconfirmed delivery succeeded (%j)', async result => {
  await saveAdjustmentsWithBonusNotice(input(), note, { db, save });
  send.mockResolvedValueOnce(result);
  expect((await createBonusDelivery({ db, send }).deliver(1)).status).not.toBe('sent');
});
it('uses approved company colors and other agencies’ primary colors, escaping reason within the branded frame', () => {
  expect(bonusEmailBrand({ slug: 'nlu' })).toMatchObject({ color: '#2458a6', image: 'nlu' });
  expect(bonusEmailBrand({ slug: 'tisi' })).toMatchObject({ color: '#183453', image: 'innerstrength' });
  expect(bonusEmailBrand({ slug: 'nlu', color_palette: '{"primary":"#6FCFBE"}' }).color).toBe('#2458a6');
  expect(bonusEmailBrand({ slug: 'another-agency', color_palette: '{"primary":"#123456"}' }).color).toBe('#123456');
  const rendered = buildPayrollBonusEmail({ agency: { name: 'ITSCO', slug: 'itsco' }, recipientName: 'Test', amount: 20,
    reason: '<script>bad</script>', awardedBy: 'Michael and Rachel', periodLabel: 'Dec 1–14', payrollEmail: 'payroll@itsco.health',
    appUrl: 'https://app.itsco.health/dashboard?tab=my&my=payroll', assetBaseUrl: 'https://app.itsco.health' });
  expect(rendered.html).toContain('&lt;script&gt;'); expect(rendered.html).not.toContain('<script>');
  expect(rendered.html).toContain('data-payroll-bonus-email="1"');
  expect(rendered.html).toContain('/email-branding/itsco/bonus-gift.jpg');
});
it('classifies only logged bonus emails as notices and preserves human replies', () => {
  expect(INBOX_REVIEW_CATEGORIES).toContain('email_notifications');
  const normal = messageInboxPolicySql({ userId: 9 }).category;
  expect(normal).toContain("pu.template_type='payroll_bonus_applied'");
  expect(normal.indexOf("pm.in_reply_to IS NOT NULL")).toBeLessThan(normal.indexOf("THEN 'email_notifications'"));
  expect(messageInboxPolicySql({ userId: 9, materializedEvidence: true }).category).toContain('inbox_policy.bonus_template');
  expect(messageInboxPolicyCteSql()).toContain("MAX(template_type IN ('payroll_bonus_applied','payroll_time_claim_added'))");
});
