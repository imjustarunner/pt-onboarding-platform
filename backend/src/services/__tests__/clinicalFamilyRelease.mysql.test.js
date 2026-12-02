import {beforeAll,beforeEach,afterAll,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../clinicalWorkArchiveRead.service.js',()=>({visibleClinicalWork:vi.fn(async rows=>rows)}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeDecryptNotePayload:value=>value}));
import {readSchedulingEmailChoice,saveSchedulingEmailChoice} from '../guardianSchedulingEmailPreferences.service.js';
import {loadTreatmentPlanIntakeContext} from '../treatmentPlanIntakeContext.service.js';
import {clientDirectorySearch} from '../../utils/clientDirectorySearch.js';
const name=`codex_clinical_family_${randomBytes(5).toString('hex')}`;
let admin,db,create,tail,originals,created=false;
const sources=['1905_guardian_scheduling_email_preferences','1906_verified_guest_meeting_rooms','1907_affiliated_school_posting_grants'];
const tables=['guardian_scheduling_email_preferences','affiliated_school_posting_grants','appointment_virtual_rooms','migrations_log','clients','users','client_guardians','agencies','client_statuses','user_activity_log','client_intake_note_drafts','clinical_notes','clinical_sessions'];
beforeAll(async()=>{
 expect(process.env.CLINICAL_FAMILY_RELEASE_MYSQL_PORT).toBe('33326');
 const options={host:'127.0.0.1',port:33326,user:'root',password:'',multipleStatements:true,timezone:'+00:00'};
 admin=await mysql.createConnection(options);expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\.0\./);
 await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);created=true;
 db=mysql.createPool({...options,database:name,connectionLimit:4});
 const sql=await readFile(new URL('../../../../database/release-guards/1905_1907_clinical_family.sql',import.meta.url),'utf8');
 originals=await Promise.all(sources.map(n=>readFile(new URL(`../../../../database/migrations/${n}.sql`,import.meta.url),'utf8')));
 for(const original of originals)expect(sql.split(original.trim())).toHaveLength(2);
 const body=sql.split('DELIMITER $$\n')[1].split('$$\nDELIMITER ;\n');expect(body).toHaveLength(2);create=body[0];tail=body[1].trim();
});
beforeEach(async()=>{
 await db.query('DROP PROCEDURE IF EXISTS pt_release_clinical_family_1905_1907');
 for(const table of tables)await db.query(`DROP TABLE IF EXISTS ${table}`);
 await db.query(`CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) UNIQUE,executed_at DATETIME DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success BOOLEAN,error_message TEXT) ENGINE=InnoDB;
 CREATE TABLE appointment_virtual_rooms(id INT PRIMARY KEY,organizer_email VARCHAR(255),join_url VARCHAR(255)) ENGINE=InnoDB;
 INSERT INTO appointment_virtual_rooms VALUES(1,'synthetic@example.invalid','https://meet.example.invalid/original');`);
});
afterAll(async()=>{await db?.end();if(created)await admin.query(`DROP DATABASE ${name}`);await admin?.end();});
async function apply(){await db.query(create);try{await db.query(tail);}finally{await db.query('DROP PROCEDURE IF EXISTS pt_release_clinical_family_1905_1907');}}
const receipt=async()=>(await db.query('SELECT migration_name,success,error_message FROM migrations_log ORDER BY migration_name'))[0];
const guestColumns=async()=>Number((await db.query("SELECT COUNT(*) n FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='guest_verified_at'"))[0][0].n);
it('applies all three exact migrations and retains existing room destinations',async()=>{
 await apply();expect(await receipt()).toEqual(sources.map(migration_name=>({migration_name,success:1,error_message:null})));
 expect((await db.query('SELECT * FROM appointment_virtual_rooms'))[0]).toEqual([{id:1,organizer_email:'synthetic@example.invalid',guest_verified_at:null,join_url:'https://meet.example.invalid/original'}]);
 for(const table of tables.slice(0,2))expect((await db.query(`SELECT * FROM ${table}`))[0]).toEqual([]);
});
it('reuses a completed migration without replacing its receipts or saved preferences',async()=>{
 await apply();await db.execute("INSERT INTO guardian_scheduling_email_preferences VALUES(2,7,REPEAT('a',64),0,'2026-12-01 01:00:00.000001')");
 const before=(await db.query('SELECT * FROM migrations_log ORDER BY id'))[0];await apply();expect((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0]).toEqual(before);
 expect((await db.query('SELECT enabled FROM guardian_scheduling_email_preferences'))[0]).toEqual([{enabled:0}]);
});
it('recovers exact partially applied schema without repeating the non-idempotent ALTER',async()=>{
 await db.query(originals[0]);await db.query(originals[1]);await db.query("UPDATE appointment_virtual_rooms SET guest_verified_at='2026-12-01 10:00:00.001'");
 await apply();expect(await receipt()).toHaveLength(3);expect(await guestColumns()).toBe(1);expect((await db.query('SELECT guest_verified_at FROM appointment_virtual_rooms'))[0][0].guest_verified_at.toISOString()).toBe('2026-12-01T10:00:00.001Z');
});
it('rejects a conflicting new table before changing room schema or migration history',async()=>{
 await db.query('CREATE TABLE guardian_scheduling_email_preferences(agency_id INT PRIMARY KEY)');
 await expect(apply()).rejects.toThrow('shape mismatch');expect(await guestColumns()).toBe(0);expect(await receipt()).toEqual([]);
});
it('rejects incorrect guest-column precision before recording a successful migration',async()=>{
 await db.query('ALTER TABLE appointment_virtual_rooms ADD guest_verified_at DATETIME(6)');
 await expect(apply()).rejects.toThrow('column shape mismatch');expect(await receipt()).toEqual([]);
});
it('preserves a failed historical receipt and stops before DDL',async()=>{
 await db.execute('INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,9,0,?)',[sources[1],'Original synthetic failure']);
 const before=await receipt();await expect(apply()).rejects.toThrow('history retained');expect(await receipt()).toEqual(before);expect(await guestColumns()).toBe(0);
});
it('rejects a successful receipt with missing schema',async()=>{
 await db.execute('INSERT INTO migrations_log(migration_name,execution_time_ms,success) VALUES(?,0,1)',[sources[0]]);
 await expect(apply()).rejects.toThrow('inconsistent schema');expect(await guestColumns()).toBe(0);
});
it('serializes release coordinators without altering schema while a lock is held',async()=>{
 const [[row]]=await admin.execute("SELECT CONCAT('pt_release_1905_1907:',LEFT(SHA2(?,256),32)) name",[name]);
 await admin.execute('SELECT GET_LOCK(?,0)',[row.name]);try{await expect(apply()).rejects.toThrow('lock is busy');expect(await guestColumns()).toBe(0);}finally{await admin.execute('SELECT RELEASE_LOCK(?)',[row.name]);}
});
async function contacts(){
 await apply();await db.query(`CREATE TABLE users(id INT PRIMARY KEY,email VARCHAR(255),first_name VARCHAR(80),last_name VARCHAR(80),phone_number VARCHAR(80),personal_phone VARCHAR(80),work_phone VARCHAR(80),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,terminated_at DATETIME,status_expires_at DATETIME);
 CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,initials VARCHAR(40),full_name VARCHAR(255),identifier_code VARCHAR(80),email VARCHAR(255),contact_phone VARCHAR(80),date_of_birth DATE);
 CREATE TABLE client_guardians(client_id INT,guardian_user_id INT,access_enabled BOOLEAN,permissions_json JSON);
 CREATE TABLE user_activity_log(id INT AUTO_INCREMENT PRIMARY KEY,user_id INT,agency_id INT,action_type VARCHAR(100),metadata JSON);
 CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(80));CREATE TABLE client_statuses(id INT PRIMARY KEY,label VARCHAR(80));
 INSERT INTO users(id,email,first_name,last_name,phone_number) VALUES(7,'guardian@example.invalid','Pat','Guardian','720-555-4321');
 INSERT INTO clients VALUES(1,2,'QA','Synthetic Client','12345678','client@example.invalid','+1 (303) 555-1234','2012-04-23'),(2,9,'QA','Other Agency','QA2','other@example.invalid','3035551234','2012-04-23'),(3,2,'QB','Linked Dependent','QA3','linked@example.invalid',NULL,'2010-01-01');
 INSERT INTO client_guardians VALUES(1,7,1,'{}'),(2,7,1,'{}'),(3,7,1,'{}');`);
}
it('uses one scheduling-email choice for linked dependents while respecting practice, revocation and no-contact boundaries',async()=>{
 await contacts();await saveSchedulingEmailChoice({agencyId:2,guardianUserId:7,email:'guardian@example.invalid',enabled:true,actorUserId:901},db);
 const read=(clientId,agencyId=2)=>readSchedulingEmailChoice({agencyId,clientId,to:'guardian@example.invalid',guardianUserId:7},db);
 expect(await read(1)).toMatchObject({enabled:true,guardianUserId:7});expect(await read(3)).toMatchObject({enabled:true});expect(await read(2,9)).toBeNull();
 await db.query('UPDATE client_guardians SET access_enabled=0 WHERE client_id=3');expect(await read(3)).toBeNull();
 await db.query(`UPDATE client_guardians SET permissions_json='{"noContact":true}' WHERE client_id=1`);expect(await read(1)).toBeNull();
 await db.query(`UPDATE client_guardians SET permissions_json='{"relationshipRevoked":true}' WHERE client_id=1`);expect(await read(1)).toBeNull();
});
it('does not apply stale-address or ambiguous guardian preferences and rolls back a failed audit',async()=>{
 await contacts();const input={agencyId:2,guardianUserId:7,email:'guardian@example.invalid',enabled:false,actorUserId:901};await saveSchedulingEmailChoice(input,db);
 const read=()=>readSchedulingEmailChoice({agencyId:2,clientId:1,to:input.email},db);expect(await read()).toMatchObject({enabled:false});
 await db.query("UPDATE users SET email='changed@example.invalid' WHERE id=7");expect(await read()).toBeNull();await db.query("UPDATE users SET email='guardian@example.invalid' WHERE id=7");
 await db.query("INSERT INTO users(id,email) VALUES(8,'guardian@example.invalid');INSERT INTO client_guardians VALUES(1,8,1,'{}')");expect(await read()).toBeNull();
 await db.query('DELETE FROM client_guardians WHERE guardian_user_id=8;DROP TABLE user_activity_log');await expect(saveSchedulingEmailChoice({...input,enabled:true},db)).rejects.toHaveProperty('code','ER_NO_SUCH_TABLE');expect(await read()).toMatchObject({enabled:false});
});
it.each(['12345678','2012-04-23','4/23/2012','3035551234','(303) 555-1234','+1 303 555 1234','303.555.1234','7205554321','Pat Guardian','guardian@example.invalid','client@example.invalid'])('executes the new %s search on MySQL8 without returning the other practice',async search=>{
 await contacts();const filter=clientDirectorySearch(search);const[rows]=await db.execute(`SELECT c.id FROM clients c LEFT JOIN users provider ON 1=0 LEFT JOIN agencies org ON 1=0 LEFT JOIN client_statuses cs ON 1=0 WHERE c.agency_id=2${filter.sql} ORDER BY c.id`,filter.params);expect(rows.map(r=>r.id)).toEqual(['7205554321','Pat Guardian','guardian@example.invalid'].includes(search)?[1,3]:[1]);
});
it('loads the latest approved intake from exact client/agency SQL and excludes additional/private assessments',async()=>{
 await apply();await db.query(`CREATE TABLE client_intake_note_drafts(id INT PRIMARY KEY,agency_id INT,client_id INT,status VARCHAR(30),note_body_enc TEXT,confirmed_dx_json JSON,session_context_enc TEXT,finalized_at DATETIME);
 CREATE TABLE clinical_sessions(id INT PRIMARY KEY,agency_id INT,service_code VARCHAR(30));
 CREATE TABLE clinical_notes(id INT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id INT,is_deleted BOOLEAN DEFAULT 0,provider_signed_at DATETIME,metadata_json JSON,note_payload TEXT);
 INSERT INTO clinical_sessions VALUES(10,2,'90791');`);
 const payload=text=>JSON.stringify({sections:{'Presenting Problem':text}});
 for(const [id,agency,client,status,time]of [[1,2,1,'final','2026-11-01'],[2,2,1,'draft','2026-12-01'],[3,9,1,'final','2026-12-01'],[4,2,2,'final','2026-12-01']])await db.execute('INSERT INTO client_intake_note_drafts VALUES(?,?,?,?,?,?,NULL,?)',[id,agency,client,status,payload('Imported '+id),JSON.stringify({diagnoses:[{code:'F41.1',isPrimary:true}]}),time]);
 const read=visible=>loadTreatmentPlanIntakeContext({agencyId:2,clientId:1},{db,clinical:db,visible:visible|| (async rows=>rows)});
 expect(await read()).toMatchObject({sourceImportedIntakeId:1,presentingProblem:'Imported 1'});
 await db.execute('INSERT INTO clinical_notes(id,agency_id,client_id,clinical_session_id,provider_signed_at,metadata_json,note_payload) VALUES(5,2,1,10,?,?,?)',['2026-11-30','{}',payload('Approved signed intake')]);
 expect(await read()).toMatchObject({sourceIntakeNoteId:5,presentingProblem:'Approved signed intake'});
 for(const metadata of [{assessmentContext:{assessmentKind:'additional'}},{restricted:true},{privatePsychotherapyNote:true}]){await db.execute('UPDATE clinical_notes SET metadata_json=? WHERE id=5',[JSON.stringify(metadata)]);expect(await read()).toMatchObject({sourceImportedIntakeId:1});}
 await db.query("UPDATE clinical_notes SET metadata_json='{}' WHERE id=5");expect(await read(async()=>[])).toMatchObject({sourceImportedIntakeId:1});
});
