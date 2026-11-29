import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';

// Opt-in, synthetic-only fixture. Every connection is pinned to loopback.
test('appointment text choices preserve consent and audit history in MySQL', {
  skip: process.env.APPOINTMENT_REPLY_MYSQL_TEST !== 'local-disposable'
}, async t => {
  const name = `replyprefs_${process.pid}`;
  const password = 'synthetic-reply-preferences-only';
  const admin = await mysql.createConnection({ host: '127.0.0.1', port: 33329, user: 'root', password: '', multipleStatements: true });
  let pool;
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.query(`CREATE USER '${name}'@'localhost' IDENTIFIED BY '${password}'`);
    await admin.query(`GRANT ALL ON ${name}.* TO '${name}'@'localhost'`);
    await admin.query(`USE ${name}`);
    await admin.query(await readFile(new URL('../../../../database/migrations/1538_sms_campaign_consent.sql', import.meta.url), 'utf8'));
    Object.assign(process.env, { SKIP_DB_CONNECT: '1', SKIP_CLINICAL_DB_CONNECT: '1', DB_HOST: '127.0.0.1', DB_PORT: '33329', DB_NAME: name, DB_USER: name, DB_PASSWORD: password });
    pool = (await import('../../config/database.js')).default;
    const { appointmentReplyTextPreferences: read, saveAppointmentReplyTextPreferences: save } = await import('../appointmentReplyTextPreferences.service.js');
    const phone = '+17195550100';
    const evidence = { source: 'synthetic-preference-test' };
    const choice = (choices, extra = {}) => ({ agencyId: 7, phone, choices, evidence, ...extra });
    const reset = async () => { await admin.query('DELETE FROM sms_permission_events; DELETE FROM sms_recipient_permissions'); };

    await t.test('defaults do not grant program consent; choices stay in their own agency and category', async () => {
      assert.deepEqual(await read(7, phone), { confirm: true, cancel: true });
      await save(choice({ confirm: false }));
      assert.deepEqual(await read(7, '719-555-0100'), { confirm: false, cancel: true });
      assert.deepEqual(await read(8, phone), { confirm: true, cancel: true });
      const [[rows]] = await admin.query('SELECT COUNT(*) AS n FROM sms_recipient_permissions');
      assert.equal(rows.n, 1);
    });
    await t.test('a portal change survives a replayed carrier opt-out callback', async () => {
      await reset();
      const callback = choice({ confirm: false }, { evidence: { ...evidence, messageId: 'synthetic-callback-1' } });
      assert.equal(await save(callback), true);
      await save(choice({ confirm: true }));
      assert.equal(await save(callback), false);
      assert.equal((await read(7, phone)).confirm, true);
      const [[rows]] = await admin.query('SELECT COUNT(*) AS n FROM sms_permission_events');
      assert.equal(rows.n, 2);
    });
    await t.test('concurrent duplicate callbacks create one durable event', async () => {
      await reset();
      const callback = choice({ cancel: false }, { evidence: { ...evidence, messageId: 'synthetic-callback-2' } });
      const results = await Promise.all([save(callback), save(callback)]);
      assert.equal(results.filter(Boolean).length, 1);
      assert.equal((await read(7, phone)).cancel, false);
      const [[rows]] = await admin.query('SELECT COUNT(*) AS n FROM sms_permission_events');
      assert.equal(rows.n, 1);
    });
    await t.test('re-enabling a category never clears campaign STOP or adds reminder consent', async () => {
      await reset();
      await admin.execute("INSERT INTO sms_recipient_permissions(scope_key,phone,purpose,status,evidence_json) VALUES('campaign:synthetic',?,'all','opted_out',?)", [phone, JSON.stringify(evidence)]);
      await save(choice({ confirm: true, cancel: true }));
      const [[stop]] = await admin.query("SELECT status FROM sms_recipient_permissions WHERE scope_key='campaign:synthetic'");
      assert.equal(stop.status, 'opted_out');
      const [[grants]] = await admin.query("SELECT COUNT(*) AS n FROM sms_recipient_permissions WHERE purpose IN ('reminders','care','workforce')");
      assert.equal(grants.n, 0);
    });
    await t.test('a second category failure rolls back both preferences and events', async () => {
      await reset();
      await admin.query("CREATE TRIGGER reject_synthetic_cancel BEFORE INSERT ON sms_permission_events FOR EACH ROW BEGIN IF NEW.purpose='appointment_cancellations' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic rollback'; END IF; END");
      try { await assert.rejects(save(choice({ confirm: false, cancel: false })), /synthetic rollback/); }
      finally { await admin.query('DROP TRIGGER reject_synthetic_cancel'); }
      assert.deepEqual(await read(7, phone), { confirm: true, cancel: true });
      const [[rows]] = await admin.query('SELECT COUNT(*) AS n FROM sms_permission_events');
      assert.equal(rows.n, 0);
    });
    await t.test('caller-owned transactions can roll back the complete preference update', async () => {
      await reset();
      const db = await pool.getConnection();
      try { await db.beginTransaction(); await save(choice({ cancel: false }), db); await db.rollback(); }
      finally { db.release(); }
      assert.deepEqual(await read(7, phone), { confirm: true, cancel: true });
      await assert.rejects(save(choice({ unexpected: true })), { status: 400 });
      const [[rows]] = await admin.query('SELECT COUNT(*) AS n FROM sms_permission_events');
      assert.equal(rows.n, 0);
    });
  } finally {
    if (pool) await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.query(`DROP USER IF EXISTS '${name}'@'localhost'`);
    await admin.end();
  }
});
