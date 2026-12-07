import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import mysql from 'mysql2/promise';

// Opt in only against an explicitly provisioned disposable local MySQL 8 server.
// Never falls back to application credentials or a configured application DB.
const nativeUrl=process.env.CLINICAL_DRAFT_TEST_MYSQL_URL;
const db=vi.hoisted(()=>({pool:null}));
vi.mock('../../config/database.js',()=>({default:{
  execute:(...args)=>db.pool.execute(...args),
  getConnection:async()=>{
    const connection=await db.pool.getConnection();
    // Deliberately force same-second writes: timestamp precision cannot provide
    // concurrency protection for this table's existing TIMESTAMP columns.
    await connection.query('SET timestamp = 1794787200');
    return connection;
  }
}}));
import ClinicalNoteDraft from '../ClinicalNoteDraft.model.js';
import {clinicalDraftRevision} from '../../utils/clinicalDraftRevision.js';

describe.skipIf(!nativeUrl)('native MySQL draft compare-and-set (disposable local schema)',()=>{
  let admin,schema;
  beforeAll(async()=>{
    const url=new URL(nativeUrl);
    if(url.protocol!=='mysql:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) || !['','/'].includes(url.pathname)) {
      throw new Error('Use mysql://user:password@127.0.0.1:port without a database; this test creates and removes only its own synthetic schema.');
    }
    const options={host:url.hostname.replace(/^\[|\]$/g,''),port:Number(url.port)||3306,user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),timezone:'+00:00',charset:'utf8mb4_unicode_ci'};
    admin=await mysql.createConnection(options);
    schema=`aw_draft_cas_${process.pid}_${Date.now()}`;
    await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    db.pool=mysql.createPool({...options,database:schema,connectionLimit:5});
    // Matches the relevant types/collation from migrations 333/947/1298/1304.
    await db.pool.query(`CREATE TABLE clinical_note_drafts (
      id INT PRIMARY KEY,user_id INT NOT NULL,agency_id INT NULL,client_id INT NULL,
      office_event_id INT NULL,clinical_session_id INT NULL,service_code VARCHAR(32) NULL,
      program_id INT NULL,date_of_service DATE NULL,initials VARCHAR(16) NULL,
      input_text TEXT NULL,output_json LONGTEXT NULL,archived_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await db.pool.query('CREATE TABLE clinical_work_archives (id INT PRIMARY KEY,archived_at TIMESTAMP NULL,restored_at TIMESTAMP NULL) ENGINE=InnoDB');
    await db.pool.query('CREATE TABLE clinical_work_archive_resources (archive_id INT,resource_type VARCHAR(30),resource_id INT,UNIQUE KEY resource_ref(resource_type,resource_id),KEY archive_ref(archive_id)) ENGINE=InnoDB');
  });
  beforeEach(async()=>{
    await db.pool.execute('DELETE FROM clinical_work_archive_resources');
    await db.pool.execute('DELETE FROM clinical_work_archives');
    await db.pool.execute('DELETE FROM clinical_note_drafts');
    await db.pool.execute(`INSERT INTO clinical_note_drafts
      (id,user_id,agency_id,client_id,clinical_session_id,service_code,date_of_service,input_text,output_json,updated_at)
      VALUES (51,7,2,10,20,'H0004','2026-11-16','cipherOriginal','CipherSections',FROM_UNIXTIME(1794787200))`);
  });
  afterAll(async()=>{
    await db.pool?.end();
    if(admin && schema && /^aw_draft_cas_\d+_\d+$/.test(schema))await admin.query(`DROP DATABASE \`${schema}\``);
    await admin?.end();
  });
  const read=()=>ClinicalNoteDraft.findByIdForUser({draftId:51,userId:7});
  const write=(snapshot,patch)=>ClinicalNoteDraft.updateForUser({draftId:51,userId:7,expectedSnapshot:snapshot,patch});

  it.each([
    ['same field',{inputText:'cipherTabA'},{inputText:'cipherTabB'}],
    ['different fields',{inputText:'cipherTabA'},{outputJson:'CipherTabBSections'}]
  ])('allows one concurrent writer for %s and rejects the stale peer',async(_label,first,second)=>{
    const original=await read(),results=await Promise.all([write(original,first),write(original,second)]);
    const winners=results.filter(Boolean);
    expect(winners).toHaveLength(1);expect(results.filter(value=>value===null)).toHaveLength(1);
    const persisted=await read();expect(clinicalDraftRevision(persisted)).toBe(clinicalDraftRevision(winners[0]));
    expect(persisted.updated_at.getTime()).toBe(original.updated_at.getTime());
    expect(await write(original,{outputJson:'lost-response retry'})).toBeNull();
  });
  it.each(['input_text','output_json','initials'])('compares %s as bytes despite case-insensitive table collation',async column=>{
    await db.pool.execute(`UPDATE clinical_note_drafts SET ${column}='AbC',updated_at=FROM_UNIXTIME(1794787200) WHERE id=51`);
    const original=await read();
    await db.pool.execute(`UPDATE clinical_note_drafts SET ${column}='aBc',updated_at=FROM_UNIXTIME(1794787200) WHERE id=51`);
    expect(await write(original,{outputJson:'stale output'})).toBeNull();
    expect((await read())[column]).toBe('aBc');
  });
  it('uses null-safe scope comparisons and detects a null-to-value association',async()=>{
    const original=await read();
    expect((await write(original,{inputText:'first valid write'})).input_text).toBe('first valid write');
    const second=await read();await db.pool.execute('UPDATE clinical_note_drafts SET office_event_id=31,updated_at=? WHERE id=51',[second.updated_at]);
    expect(await write(second,{inputText:'stale association'})).toBeNull();
  });
  it('refuses a concurrently archived or deleted draft',async()=>{
    const original=await read();await db.pool.execute('UPDATE clinical_note_drafts SET archived_at=NOW(),updated_at=? WHERE id=51',[original.updated_at]);
    expect(await write(original,{inputText:'stale archived'})).toBeNull();
    await db.pool.execute('DELETE FROM clinical_note_drafts WHERE id=51');
    expect(await write(original,{inputText:'stale deleted'})).toBeNull();
  });
  it('keeps administrative archive restrictions active in the protected transaction',async()=>{
    const original=await read();
    await db.pool.execute('INSERT INTO clinical_work_archives VALUES (1,NOW(),NULL)');
    await db.pool.execute("INSERT INTO clinical_work_archive_resources VALUES (1,'draft',51)");
    await expect(write(original,{inputText:'blocked'})).rejects.toMatchObject({code:'CLINICAL_WORK_ARCHIVED'});
    expect((await read()).input_text).toBe(original.input_text);
  });
});
