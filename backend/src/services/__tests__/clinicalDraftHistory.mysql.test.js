import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';

const nativeUrl = process.env.PACKAGE03_HISTORY_MYSQL_URL || process.env.CLINICAL_DRAFT_TEST_MYSQL_URL;
const state = vi.hoisted(() => ({ pool: null }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => state.pool.execute(...args),
  getConnection: () => state.pool.getConnection()
} }));
vi.mock('../narrivaAccess.service.js', () => ({ requireNarrivaClient: vi.fn(), requireNarrivaAgency: vi.fn() }));
import ClinicalNoteDraft from '../../models/ClinicalNoteDraft.model.js';
import { clinicalDraftRevision } from '../../utils/clinicalDraftRevision.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from '../clinicalNoteCrypto.service.js';
import { createClinicalDraftHistoryReader, captureDraftMutation, lockDraftTextRestore } from '../clinicalDraftHistory.service.js';
import { moveMainClientRecords } from '../clientClinicalMerge.service.js';
import { linkDraftAppointment } from '../clinicalDraftAppointmentRepair.service.js';

describe.skipIf(!nativeUrl)('native MySQL encrypted draft history (owned disposable schema)', () => {
  let admin, schema, reader;
  const syntheticKey = Buffer.alloc(32, 17).toString('base64');
  const user = { id: 7, role: 'provider' };
  beforeAll(async () => {
    const url = new URL(nativeUrl);
    if (url.protocol !== 'mysql:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) || !['','/'].includes(url.pathname)) throw Error('Use an explicitly isolated loopback MySQL URL without a database.');
    const options = { host: url.hostname.replace(/^\[|\]$/g,''), port: Number(url.port) || 3306, user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), timezone: '+00:00', charset: 'utf8mb4_unicode_ci' };
    admin = await mysql.createConnection(options);
    schema = `aw_p03_history_${process.pid}_${Date.now()}`;
    await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    state.pool = mysql.createPool({ ...options, database: schema, connectionLimit: 6 });
    await state.pool.query(`CREATE TABLE clinical_note_drafts (
      id INT PRIMARY KEY AUTO_INCREMENT,user_id INT NOT NULL,agency_id INT NULL,client_id INT NULL,
      office_event_id INT NULL,clinical_session_id INT NULL,service_code VARCHAR(32) NULL,
      program_id INT NULL,date_of_service DATE NULL,initials VARCHAR(16) NULL,
      input_text TEXT NULL,output_json LONGTEXT NULL,archived_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await state.pool.query('CREATE TABLE clinical_work_archives (id INT PRIMARY KEY,archived_at TIMESTAMP NULL,restored_at TIMESTAMP NULL) ENGINE=InnoDB');
    await state.pool.query('CREATE TABLE clinical_work_archive_resources (archive_id INT,resource_type VARCHAR(30),resource_id INT,UNIQUE KEY resource_ref(resource_type,resource_id)) ENGINE=InnoDB');
    await state.pool.query('CREATE TABLE note_aid_work_queue_items (id INT PRIMARY KEY,user_id INT,draft_id INT,status VARCHAR(30),clinical_note_id INT NULL,started_at DATETIME NULL,completed_at DATETIME NULL) ENGINE=InnoDB');
    await state.pool.query('CREATE TABLE clinical_sessions (id INT PRIMARY KEY,agency_id INT,client_id INT,provider_user_id INT,office_event_id INT NULL) ENGINE=InnoDB');
    await state.pool.query(`CREATE TABLE clinical_notes (id INT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id INT,is_deleted TINYINT DEFAULT 0,
      metadata_json JSON,provider_signed_at DATETIME NULL,supervisor_cosigned_at DATETIME NULL,content_review_source VARCHAR(80) NULL,is_legal_hold TINYINT DEFAULT 0) ENGINE=InnoDB`);
    const migration = await readFile(new URL('../../../../database/migrations/1946_clinical_draft_history.sql', import.meta.url), 'utf8');
    for (const sql of migration.replace(/^--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean)) await state.pool.query(sql);
    reader = createClinicalDraftHistoryReader({ database: state.pool, clientAccess: async () => {}, agencyAccess: async () => {}, active: async () => {}, enabled: () => true });
  });
  beforeEach(async () => {
    vi.stubEnv('CLINICAL_DRAFT_HISTORY_ENABLED', 'true');
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64', syntheticKey);
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_ID', 'history-test-v1');
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEYS_JSON', '{}');
    await state.pool.query('DROP TRIGGER IF EXISTS history_test_fault');
    await state.pool.query('TRUNCATE TABLE clinical_note_draft_history_reads');
    await state.pool.query('TRUNCATE TABLE clinical_note_draft_history');
    await state.pool.query('DELETE FROM note_aid_work_queue_items');
    await state.pool.query('DELETE FROM clinical_work_archive_resources');
    await state.pool.query('DELETE FROM clinical_work_archives');
    await state.pool.query('DELETE FROM clinical_note_drafts');
    await state.pool.query('DELETE FROM clinical_notes');
    await state.pool.query('DELETE FROM clinical_sessions');
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await state.pool?.end();
    if (admin && /^aw_p03_history_\d+_\d+$/.test(schema)) await admin.query(`DROP DATABASE \`${schema}\``);
    await admin?.end();
  });
  const read = draftId => ClinicalNoteDraft.findByIdForUser({ draftId, userId: 7 });
  async function legacy() {
    const [result] = await state.pool.execute(`INSERT INTO clinical_note_drafts (user_id,agency_id,client_id,clinical_session_id,service_code,date_of_service,input_text,output_json)
      VALUES (7,2,10,20,'H0004','2026-12-07',?,?)`, ['Synthetic original narrative — café', JSON.stringify({ sections: { Subjective: 'Original facts', Score: '0' }, meta: { generationReceipt: 'old-proof' } })]);
    return read(result.insertId);
  }
  const save = (row, inputText, extra = {}) => ClinicalNoteDraft.updateForUser({ draftId: row.id, userId: 7, expectedSnapshot: row,
    patch: { inputText: maybeEncryptNotePayload(inputText), ...extra } });
  const histories = async draftId => (await state.pool.execute('SELECT * FROM clinical_note_draft_history WHERE draft_id=? ORDER BY id', [draftId]))[0];

  it('atomically creates an encrypted checkpoint and returns the exact acknowledged revision', async () => {
    const created = await ClinicalNoteDraft.create({ userId:7,agencyId:2,clientId:10,clinicalSessionId:20,serviceCode:'H0004',dateOfService:'2026-12-07',
      inputText:maybeEncryptNotePayload('Synthetic first draft'),outputJson:maybeEncryptNotePayload(JSON.stringify({sections:{A:'Recorded text'}})),allowReuse:false });
    const rows = await histories(created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].event_type).toBe('created');
    expect(rows[0].payload_encrypted).not.toContain('Synthetic first draft');
    expect(created.historyRevision).toBe(clinicalDraftRevision(await read(created.id)));
    expect(created.historyCheckpointId).toBe(String(rows[0].id));
    const detail = await reader.detail({ draftId:created.id,historyId:created.historyCheckpointId,user });
    expect(detail.text).toEqual({inputText:'Synthetic first draft',sections:{A:'Recorded text'}});
    expect((await state.pool.execute('SELECT COUNT(*) AS n FROM clinical_note_draft_history_reads'))[0][0].n).toBe(1);
  });
  it('preserves an encrypted narrative larger than the former TEXT limit after the targeted migration', async()=>{
    const narrative='Synthetic source narrative — café. '.repeat(4000),ciphertext=maybeEncryptNotePayload(narrative);
    expect(Buffer.byteLength(ciphertext,'utf8')).toBeGreaterThan(65535);
    const created=await ClinicalNoteDraft.create({userId:7,agencyId:2,clientId:10,inputText:ciphertext,allowReuse:false});
    const saved=await read(created.id),detail=await reader.detail({draftId:created.id,historyId:created.historyCheckpointId,user});
    expect(maybeDecryptNotePayload(saved.input_text).length).toBe(narrative.length);
    expect(detail.text.inputText.length).toBe(narrative.length);
    expect(detail.text.inputText.endsWith('café. ')).toBe(true);
    const [[column]]=await state.pool.execute("SELECT DATA_TYPE AS dataType,IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='clinical_note_drafts' AND COLUMN_NAME='input_text'");
    expect(column).toEqual({dataType:'longtext',nullable:'YES'});
  });
  it('labels a legacy first observation honestly and captures its accepted save', async () => {
    const original = await legacy(), updated = await save(original, 'Synthetic revised narrative');
    const rows = await histories(original.id);
    expect(rows.map(row=>row.event_type)).toEqual(['observed_baseline','saved']);
    expect(rows[1].parent_history_id).toBe(rows[0].id);
    expect(updated.historyRevision).toBe(clinicalDraftRevision(updated));
    const first = await reader.detail({ draftId:original.id,historyId:rows[0].id,user });
    expect(first.text.inputText).toContain('café');
    expect(first.text.sections.Score).toBe('0');
    expect(JSON.stringify(rows)).not.toContain('Original facts');
  });
  it('rolls back the draft and seeded baseline when checkpoint persistence fails', async () => {
    const original = await legacy();
    await state.pool.query(`CREATE TRIGGER history_test_fault BEFORE INSERT ON clinical_note_draft_history FOR EACH ROW
      BEGIN IF NEW.event_type='saved' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic checkpoint fault'; END IF; END`);
    await expect(save(original, 'This must not be acknowledged')).rejects.toMatchObject({status:503,code:'CLINICAL_DRAFT_HISTORY_UNAVAILABLE'});
    expect(clinicalDraftRevision(await read(original.id))).toBe(clinicalDraftRevision(original));
    expect(await histories(original.id)).toHaveLength(0);
  });
  it('rolls back creation when its initial checkpoint cannot be stored', async () => {
    await state.pool.query(`CREATE TRIGGER history_test_fault BEFORE INSERT ON clinical_note_draft_history FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic create fault'`);
    await expect(ClinicalNoteDraft.create({userId:7,agencyId:2,inputText:maybeEncryptNotePayload('Preserve locally'),allowReuse:false})).rejects.toMatchObject({status:503});
    expect((await state.pool.execute('SELECT COUNT(*) AS n FROM clinical_note_drafts'))[0][0].n).toBe(0);
  });
  it('records only the winning concurrent write and rejects a lost-acknowledgment replay', async () => {
    const original = await legacy();
    const results = await Promise.all([save(original,'Synthetic tab A'),save(original,'Synthetic tab B')]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.filter(result=>result===null)).toHaveLength(1);
    expect(await histories(original.id)).toHaveLength(2);
    expect(await save(original,'Stale retry')).toBeNull();
    expect(await histories(original.id)).toHaveLength(2);
    expect(clinicalDraftRevision(await read(original.id))).toBe(results.find(Boolean).historyRevision);
  });
  it('fails closed on missing history schema without accepting a draft edit', async () => {
    const original = await legacy();
    await state.pool.query('RENAME TABLE clinical_note_draft_history TO history_temporarily_unavailable');
    try { await expect(save(original,'Not saved')).rejects.toMatchObject({status:503}); }
    finally { await state.pool.query('RENAME TABLE history_temporarily_unavailable TO clinical_note_draft_history'); }
    expect(clinicalDraftRevision(await read(original.id))).toBe(clinicalDraftRevision(original));
  });
  it('preserves previous encrypted content when its decryption key is missing', async () => {
    const original = await legacy();
    await state.pool.execute('UPDATE clinical_note_drafts SET input_text=? WHERE id=?',[maybeEncryptNotePayload('Locked original'),original.id]);
    const locked = await read(original.id);
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64', Buffer.alloc(32, 99).toString('base64'));
    await expect(save(locked,'Wrong-key replacement')).rejects.toMatchObject({status:503});
    expect(clinicalDraftRevision(await read(original.id))).toBe(clinicalDraftRevision(locked));
    expect(await histories(original.id)).toHaveLength(0);
  });
  it('normalizes inner historical envelopes so current history does not depend on a retired inner key', async () => {
    const original = await legacy();
    const old = maybeEncryptNotePayload('Encrypted before key rotation');
    await state.pool.execute('UPDATE clinical_note_drafts SET input_text=?,output_json=? WHERE id=?',[old,maybeEncryptNotePayload(JSON.stringify({sections:{A:'Retained text'}})),original.id]);
    const stored = await read(original.id), oldKeyId=JSON.parse(old).keyId;
    const nextKey=Buffer.alloc(32,31).toString('base64');
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',nextKey);
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEYS_JSON',JSON.stringify({[oldKeyId]:syntheticKey}));
    const updated=await save(stored,'New key content');
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEYS_JSON','{}');
    const rows=await histories(original.id);
    const baseline=await reader.detail({draftId:original.id,historyId:rows[0].id,user});
    expect(baseline.text).toEqual({inputText:'Encrypted before key rotation',sections:{A:'Retained text'}});
    expect((await reader.detail({draftId:original.id,historyId:updated.historyCheckpointId,user})).text.inputText).toBe('New key content');
  });
  it('retains immutable history after an explicit draft deletion and denies subsequent retrieval', async () => {
    const original=await legacy();await save(original,'Saved before delete');
    await state.pool.execute("INSERT INTO note_aid_work_queue_items VALUES (1,7,?,'started',NULL,NOW(),NULL)",[original.id]);
    expect(await ClinicalNoteDraft.deleteForUser({userId:7,draftIds:[original.id]})).toBe(1);
    const rows=await histories(original.id);
    expect(rows.map(row=>row.event_type)).toEqual(['observed_baseline','saved','deleted']);
    expect(await read(original.id)).toBeNull();
    await expect(reader.list({draftId:original.id,user})).rejects.toMatchObject({status:404});
    expect((await state.pool.execute('SELECT draft_id,status FROM note_aid_work_queue_items WHERE id=1'))[0][0]).toEqual({draft_id:null,status:'not_started'});
    await expect(state.pool.execute('DELETE FROM clinical_note_draft_history WHERE id=?',[rows[0].id])).rejects.toMatchObject({sqlState:'45000'});
    await expect(state.pool.execute("UPDATE clinical_note_draft_history SET event_type='saved' WHERE id=?",[rows[0].id])).rejects.toMatchObject({sqlState:'45000'});
  });
  it('keeps prior-client history unavailable after a reviewed client reassignment', async () => {
    const original=await legacy();await save(original,'Saved for original client');
    const old=(await histories(original.id))[0];
    const db=await state.pool.getConnection();
    try {await db.beginTransaction();await moveMainClientRecords(db,11,10,[{table:'clinical_note_drafts'}],{actorUserId:9});await db.commit();}
    catch(error){await db.rollback();throw error;}finally{db.release();}
    const rows=await histories(original.id), changed=rows.at(-1);
    expect(changed).toMatchObject({event_type:'client_reassigned',actor_user_id:9,owner_user_id:7,client_id:11});
    await expect(reader.detail({draftId:original.id,historyId:old.id,user})).rejects.toMatchObject({status:404});
    expect((await reader.list({draftId:original.id,user})).items).toHaveLength(1);
  });
  it('captures a raw transactional service writer with its real actor and operation ID', async () => {
    const original=await legacy(),db=await state.pool.getConnection();
    try {await db.beginTransaction();const [[before]]=await db.execute('SELECT * FROM clinical_note_drafts WHERE id=? FOR UPDATE',[original.id]);
      await captureDraftMutation(db,before,()=>db.execute("UPDATE clinical_note_drafts SET service_code='H2011' WHERE id=?",[original.id]),{eventType:'service_changed',actorUserId:9,operationId:'synthetic-service-operation'});await db.commit();}
    catch(error){await db.rollback();throw error;}finally{db.release();}
    expect((await histories(original.id)).at(-1)).toMatchObject({event_type:'service_changed',actor_user_id:9,owner_user_id:7,operation_id:'synthetic-service-operation'});
  });
  function repairDependencies() {
    const target={id:21,agency_id:2,client_id:10,provider_user_id:7,appointment_id:31,office_event_id:null,service_code:'H0004',source_timezone:'America/Denver',scheduled_start_at:'2026-12-07 15:00:00'};
    return {database:state.pool,clinicalDatabase:{execute:async sql=>[sql.startsWith('SELECT s.*')?[target]:[]]},drafts:ClinicalNoteDraft,
      sessions:{findById:async sessionId=>Number(sessionId)===21?target:{id:20}},
      appointments:{findById:async()=>({id:31,agencyId:2,providerUserId:7,startAt:target.scheduled_start_at,serviceCode:'H0004',status:'scheduled'}),listParticipants:async()=>[{clientId:10}]}};
  }
  it('captures the actual appointment-repair service transition with unchanged authored text', async()=>{
    const original=await legacy(),updated=await linkDraftAppointment(original,21,true,repairDependencies());
    expect(updated.clinical_session_id).toBe(21);expect(updated.input_text).toBe(original.input_text);
    const rows=await histories(original.id);
    expect(rows.map(row=>row.event_type)).toEqual(['observed_baseline','appointment_linked']);
    expect(rows[1]).toMatchObject({actor_user_id:7,clinical_session_id:21});
    expect(updated.historyRevision).toBe(clinicalDraftRevision(updated));
  });
  it('rolls back the actual appointment repair when its accepted checkpoint fails', async()=>{
    const original=await legacy();
    await state.pool.query(`CREATE TRIGGER history_test_fault BEFORE INSERT ON clinical_note_draft_history FOR EACH ROW
      BEGIN IF NEW.event_type='appointment_linked' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic repair checkpoint fault'; END IF; END`);
    await expect(linkDraftAppointment(original,21,true,repairDependencies())).rejects.toMatchObject({status:503});
    expect(clinicalDraftRevision(await read(original.id))).toBe(clinicalDraftRevision(original));
    expect(await histories(original.id)).toHaveLength(0);
  });
  it('records automated archive provenance without assigning the clinician as actor', async () => {
    const original=await legacy();await state.pool.execute('UPDATE clinical_note_drafts SET created_at=NOW()-INTERVAL 20 DAY,updated_at=NOW()-INTERVAL 8 DAY WHERE id=?',[original.id]);
    expect(await ClinicalNoteDraft.autoArchiveOlderThanDays({days:7})).toBe(1);
    expect((await histories(original.id)).at(-1)).toMatchObject({event_type:'archived',actor_kind:'system',actor_user_id:null,automation_principal:'clinical-note-draft-cleanup'});
    await expect(reader.list({draftId:original.id,user})).rejects.toMatchObject({status:404});
  });
  it.each(['true','false'])('keeps recently edited and unfinished queued drafts with history %s', async enabled => {
    vi.stubEnv('CLINICAL_DRAFT_HISTORY_ENABLED', enabled);
    const recent = await legacy(), queued = await legacy(), idle = await legacy();
    await state.pool.execute('UPDATE clinical_note_drafts SET created_at=NOW()-INTERVAL 20 DAY,updated_at=NOW()-INTERVAL 1 DAY WHERE id=?', [recent.id]);
    await state.pool.execute('UPDATE clinical_note_drafts SET created_at=NOW()-INTERVAL 20 DAY,updated_at=NOW()-INTERVAL 10 DAY WHERE id IN (?,?)', [queued.id,idle.id]);
    await state.pool.execute("INSERT INTO note_aid_work_queue_items(id,user_id,draft_id,status) VALUES (1,7,?,'started')", [queued.id]);
    expect(await ClinicalNoteDraft.autoArchiveOlderThanDays({days:7})).toBe(1);
    expect((await read(recent.id)).archived_at).toBeNull();
    expect((await read(queued.id)).archived_at).toBeNull();
    expect((await read(idle.id)).archived_at).toBeTruthy();
  });
  it('reopens the compared snapshot in place and rejects stale, successor and completed drafts', async () => {
    const original = await legacy();
    const archived = await ClinicalNoteDraft.setArchivedForUser({ draftId:original.id,userId:7,archived:true });
    const reopen = row => ClinicalNoteDraft.setArchivedForUser({draftId:row.id,userId:7,archived:false,expectedSnapshot:row});
    const other = await legacy();
    await expect(reopen(archived)).rejects.toMatchObject({status:409});
    await state.pool.execute('DELETE FROM clinical_note_drafts WHERE id=?',[other.id]);
    await state.pool.execute("INSERT INTO note_aid_work_queue_items(id,user_id,draft_id,status) VALUES (1,7,?,'signed')", [original.id]);
    await expect(reopen(archived)).rejects.toMatchObject({status:409});
    await state.pool.execute('DELETE FROM note_aid_work_queue_items WHERE id=1');
    const current = await reopen(archived);
    expect(current).toMatchObject({id:original.id, archived_at:null, input_text:original.input_text, output_json:original.output_json});
    expect(await reopen(archived)).toBeNull();
    expect((await histories(original.id)).at(-1)).toMatchObject({event_type:'reopened',actor_user_id:7});
    expect(await ClinicalNoteDraft.autoArchiveOlderThanDays({days:7})).toBe(0);
  });
  it('prevents reopening when a chart note already exists for the encounter', async () => {
    const row=await legacy();
    await state.pool.query('INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id) VALUES (20,2,10,7)');
    await state.pool.query('INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id) VALUES (1,2,10,20)');
    await expect(lockDraftTextRestore({agencyId:2,clientId:10,clinicalSessionId:20,draftId:row.id,userId:7},{clinicalDatabase:state.pool,reopening:true})).rejects.toMatchObject({status:409,code:'CLINICAL_DRAFT_NOT_EDITABLE'});
  });
  it('paginates stable checkpoint IDs without clinical text in the listing', async () => {
    let row=await legacy();for(let index=0;index<4;index++)row=await save(row,`Synthetic revision ${index}`);
    const first=await reader.list({draftId:row.id,user,limit:2});
    const second=await reader.list({draftId:row.id,user,limit:2,cursor:first.nextCursor});
    expect(first.items).toHaveLength(2);expect(second.items).toHaveLength(2);
    expect(new Set([...first.items,...second.items].map(item=>item.id)).size).toBe(4);
    expect(JSON.stringify(first)).not.toContain('Synthetic revision');
    expect(first.currentRevision).toBe(clinicalDraftRevision(row));
  });
  async function clinicalRecord(draftId,{officeEventId=null}={}) {
    await state.pool.execute('INSERT INTO clinical_sessions VALUES (20,2,10,7,?)',[officeEventId]);
    await state.pool.execute('INSERT INTO clinical_notes (id,agency_id,client_id,clinical_session_id,metadata_json) VALUES (80,2,10,20,?)',[JSON.stringify({draftId})]);
  }
  it.each(['provider_signed_at','supervisor_cosigned_at','content_review_source','is_legal_hold'])('blocks the actual MySQL restore guard for protected %s',async column=>{
    const original=await legacy();await clinicalRecord(original.id);
    await state.pool.execute(`UPDATE clinical_notes SET ${column}=? WHERE id=80`,[column==='is_legal_hold'?1:column==='content_review_source'?'provider_review':'2026-12-07 01:00:00']);
    await expect(lockDraftTextRestore({agencyId:2,clientId:10,clinicalSessionId:20,draftId:original.id,userId:7},{clinicalDatabase:state.pool})).rejects.toMatchObject({status:409,code:'CLINICAL_DRAFT_NOT_EDITABLE'});
    expect(clinicalDraftRevision(await read(original.id))).toBe(clinicalDraftRevision(original));
    expect(await histories(original.id)).toHaveLength(0);
  });
  it('holds the native canonical session lock until the accepted main draft/history transaction finishes',async()=>{
    const original=await legacy();await clinicalRecord(original.id);
    let held=await lockDraftTextRestore({agencyId:2,clientId:10,clinicalSessionId:20,draftId:original.id,userId:7},{clinicalDatabase:state.pool});
    const competitor=await state.pool.getConnection();
    try {
      await competitor.beginTransaction();
      await expect(competitor.execute('SELECT id FROM clinical_sessions WHERE id=20 FOR UPDATE NOWAIT')).rejects.toMatchObject({code:'ER_LOCK_NOWAIT'});
      const saved=await ClinicalNoteDraft.updateForUser({draftId:original.id,userId:7,expectedSnapshot:original,patch:{inputText:maybeEncryptNotePayload('Reviewed restored text')},history:{eventType:'device_text_restored',actorUserId:7}});
      expect(saved.historyCheckpointId).toBeTruthy();
      await expect(competitor.execute('SELECT id FROM clinical_sessions WHERE id=20 FOR UPDATE NOWAIT')).rejects.toMatchObject({code:'ER_LOCK_NOWAIT'});
      await held.commit();held.release();held=null;
      expect((await competitor.execute('SELECT id FROM clinical_sessions WHERE id=20 FOR UPDATE NOWAIT'))[0]).toEqual([{id:20}]);
      await competitor.commit();
    } finally {if(held){await held.rollback();held.release();}await competitor.rollback();competitor.release();}
  });
  it('resolves and locks the exact office-only encounter before checking a different draft’s signed record',async()=>{
    const original=await legacy();await clinicalRecord(999,{officeEventId:77});
    await state.pool.execute("UPDATE clinical_notes SET provider_signed_at='2026-12-07 01:00:00' WHERE id=80");
    await expect(lockDraftTextRestore({agencyId:2,clientId:10,clinicalSessionId:null,officeEventId:77,draftId:original.id,userId:7},{clinicalDatabase:state.pool})).rejects.toMatchObject({status:409,code:'CLINICAL_DRAFT_NOT_EDITABLE'});
    expect(await histories(original.id)).toHaveLength(0);
  });
});
