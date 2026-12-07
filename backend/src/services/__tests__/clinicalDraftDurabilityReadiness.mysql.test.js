import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../clinicalDraftRecovery.service.js', () => ({ recoveryReadiness: () => ({ enabled: false, configured: false }) }));
import { runClinicalDraftHistoryMigration } from '../../scripts/clinicalDraftHistoryMigration.mjs';
import { createClinicalDraftDurabilityReadiness, inspectDraftHistoryShape, draftHistoryShapeReady } from '../clinicalDraftDurabilityReadiness.service.js';
const local = process.env.PACKAGE03_HISTORY_MYSQL_URL;
describe.skipIf(!local)('native MySQL draft-history release gates', () => {
  let admin, db, schema, sql, expectedSha256;
  beforeAll(async () => {
    const url = new URL(local);
    if (url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1' || !url.port || !['','/'].includes(url.pathname)) throw Error('Use a dedicated explicit loopback MySQL port without a database name.');
    const options = { host: url.hostname, port: Number(url.port), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), timezone: '+00:00' };
    admin = await mysql.createConnection(options);schema='aw_p03_gate_'+randomBytes(8).toString('hex');
    await admin.query('CREATE DATABASE '+schema);db=await mysql.createConnection({...options,database:schema});
    await db.query('CREATE TABLE migrations_log (migration_name VARCHAR(255) PRIMARY KEY,execution_time_ms INT,success BOOLEAN,error_message TEXT) ENGINE=InnoDB');
    await db.query('CREATE TABLE clinical_note_drafts (id INT PRIMARY KEY,input_text TEXT NULL) ENGINE=InnoDB');
    sql=await readFile(new URL('../../../../database/migrations/1946_clinical_draft_history.sql',import.meta.url),'utf8');
    expectedSha256=createHash('sha256').update(sql).digest('hex');
  });
  beforeEach(async () => {
    await db.query('DROP TABLE IF EXISTS unrelated_guarded_fixture');
    await db.query('DROP TABLE IF EXISTS clinical_note_draft_history_reads,clinical_note_draft_history');
    await db.query('DELETE FROM migrations_log');
    await db.query('ALTER TABLE clinical_note_drafts MODIFY input_text TEXT NULL');
  });
  afterAll(async()=>{await db?.end();if(admin&&/^aw_p03_gate_[a-f0-9]+$/.test(schema))await admin.query('DROP DATABASE '+schema);await admin?.end();});
  const run = mode => runClinicalDraftHistoryMigration(db,{mode,sql,expectedSha256});
  const ready = configured => createClinicalDraftDurabilityReadiness({db,env:{CLINICAL_DRAFT_HISTORY_ENABLED:'true'},configured:()=>configured})();
  it('preflights pristine storage without applying SQL or creating a ledger entry',async()=>{
    expect(await run('verify')).toMatchObject({ready:false,applied:false});
    expect((await db.query('SELECT * FROM migrations_log'))[0]).toHaveLength(0);
    expect((await inspectDraftHistoryShape(db)).tables).toHaveLength(0);
  });
  it('applies the reviewed exact schema once and verifies future releases without replay',async()=>{
    expect(await run('apply')).toMatchObject({ready:true,applied:true});
    expect(draftHistoryShapeReady(await inspectDraftHistoryShape(db))).toBe(true);
    expect(await run('apply')).toMatchObject({ready:true,applied:false,alreadyApplied:true});
    expect((await db.query('SELECT * FROM migrations_log'))[0]).toHaveLength(1);
    expect(await ready(true)).toMatchObject({ready:true,history:{schemaReady:true,encryptionReady:true}});
    expect(await ready(false)).toMatchObject({ready:false,history:{schemaReady:true,encryptionReady:false}});
  });
  it('rejects a partial unreceipted schema and preserves its installed trigger',async()=>{
    await db.query('CREATE TABLE clinical_note_draft_history (id INT PRIMARY KEY)');
    await db.query("CREATE TRIGGER clinical_note_draft_history_no_delete BEFORE DELETE ON clinical_note_draft_history FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve original attempt'");
    await expect(run('apply')).rejects.toThrow(/already exists/);
    expect((await inspectDraftHistoryShape(db)).triggers[0].statement).toContain('Preserve original attempt');
  });
  it('blocks release after an immutable trigger was removed or replaced',async()=>{
    await run('apply');
    await db.query('DROP TRIGGER clinical_note_draft_history_no_delete');
    expect((await ready(true)).ready).toBe(false);
    await db.query('CREATE TRIGGER clinical_note_draft_history_no_delete BEFORE DELETE ON clinical_note_draft_history FOR EACH ROW SET @synthetic_gate=1');
    await expect(run('apply')).rejects.toThrow(/differs/);
    expect((await ready(true)).ready).toBe(false);
  });
  it('detects a reserved trigger name on an unrelated table without dropping that protection',async()=>{
    await db.query('CREATE TABLE unrelated_guarded_fixture (id INT PRIMARY KEY)');
    await db.query("CREATE TRIGGER clinical_note_draft_history_no_delete BEFORE DELETE ON unrelated_guarded_fixture FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Original protection'");
    await expect(run('apply')).rejects.toThrow(/already exists/);
    expect((await inspectDraftHistoryShape(db)).triggers[0].tableName).toBe('unrelated_guarded_fixture');
  });
  it('rejects prefix hash indexes which would falsely collide distinct checkpoints',async()=>{
    await run('apply');await db.query('ALTER TABLE clinical_note_draft_history DROP INDEX draft_history_state,ADD UNIQUE KEY draft_history_state (draft_id,capture_revision(1),event_type)');
    expect((await ready(true)).ready).toBe(false);await expect(run('verify')).rejects.toThrow(/differs/);
  });
  it('requires the same reviewed source hash in the successful migration receipt',async()=>{
    await run('apply');await db.execute('UPDATE migrations_log SET error_message=?',['Draft history source sha256 '+'0'.repeat(64)+'; completed; attempt synthetic']);
    await expect(run('apply')).rejects.toThrow(/differs/);
    expect((await db.query('SELECT error_message FROM migrations_log'))[0][0].error_message).toContain('0'.repeat(64));
  });
  it('retains a durable started receipt if the first DDL operation fails',async()=>{
    const broken = { execute: (...args) => db.execute(...args), query: async () => { throw Object.assign(Error('Synthetic DDL failure'),{code:'SYNTHETIC_DDL_FAILURE'}); } };
    await expect(runClinicalDraftHistoryMigration(broken,{mode:'apply',sql,expectedSha256})).rejects.toThrow('Synthetic DDL failure');
    const [rows]=await db.query('SELECT success,error_message FROM migrations_log');
    expect(rows).toHaveLength(1);expect(rows[0].success).toBe(0);expect(rows[0].error_message).toContain('; started; attempt ');
    await expect(run('apply')).rejects.toThrow(/differs/);
  });
  it('rejects incompatible hash collation and retains the failed configuration for review',async()=>{
    await run('apply');await db.query('ALTER TABLE clinical_note_draft_history MODIFY capture_revision CHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL');
    expect((await ready(true)).ready).toBe(false);await expect(run('verify')).rejects.toThrow(/differs/);
  });
  it('requires the encrypted-narrative capacity increase before advertising history readiness',async()=>{
    await run('apply');await db.query('ALTER TABLE clinical_note_drafts MODIFY input_text TEXT NULL');
    expect((await ready(true)).ready).toBe(false);await expect(run('verify')).rejects.toThrow(/differs/);
  });
  it('refuses a conflicting or failed migration number instead of rewriting its receipt',async()=>{
    await db.execute("INSERT INTO migrations_log VALUES ('1946_different_change',0,0,'Synthetic original failure')");
    await expect(run('apply')).rejects.toThrow(/differs/);
    expect((await db.query('SELECT error_message FROM migrations_log'))[0][0].error_message).toBe('Synthetic original failure');
  });
  it('requires the existing draft parent to support transactional writes', async () => {
    await db.query('ALTER TABLE clinical_note_drafts ENGINE=MyISAM');
    try {
      await expect(run('apply')).rejects.toThrow(/InnoDB parent/);
      expect((await db.query('SELECT migration_name FROM migrations_log'))[0]).toHaveLength(0);
    } finally {
      await db.query('ALTER TABLE clinical_note_drafts ENGINE=InnoDB');
    }
  });
  it('preserves an earlier provisional history attempt and accepts an unrelated prior allocation', async () => {
    await db.execute("INSERT INTO migrations_log VALUES ('1942_conversa_email_work_review',0,1,NULL)");
    await expect(run('verify')).resolves.toMatchObject({ applied: false, ready: false });
    await db.execute("INSERT INTO migrations_log VALUES ('1942_clinical_draft_history',0,0,'Synthetic interruption')");
    await expect(run('apply')).rejects.toThrow(/differs/);
    expect((await db.query('SELECT COUNT(*) AS n FROM migrations_log'))[0][0].n).toBe(2);
  });
  it('checks source integrity before any database access',async()=>{
    const stub={execute:vi.fn()};await expect(runClinicalDraftHistoryMigration(stub,{mode:'apply',sql,expectedSha256:'0'.repeat(64)})).rejects.toThrow(/matching/);
    expect(stub.execute).not.toHaveBeenCalled();
  });
});
