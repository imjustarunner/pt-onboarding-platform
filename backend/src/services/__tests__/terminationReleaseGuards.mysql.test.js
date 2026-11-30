import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
const socket=process.env.TERMINATION_TEST_MYSQL_SOCKET;
const enabled=process.env.CI==='true'&&socket==='/private/tmp/pt-termination-mysql-release1900/mysql.sock';
const source=await fs.readFile(new URL('../../../../database/migrations/1900_client_termination_transfers.sql',import.meta.url),'utf8');
const wrapper=await fs.readFile(new URL('../../../../database/release/1900_client_termination_transfers_guarded.sql',import.meta.url),'utf8');
const create=source.slice(source.indexOf('CREATE TABLE'),source.indexOf('ALTER TABLE')).trim();
const alter=source.slice(source.indexOf('ALTER TABLE')).trim();
assert.ok(wrapper.includes(create)&&wrapper.includes(alter));
async function apply(db){const [before,rest]=wrapper.split('DELIMITER $$\n');const [body,after]=rest.split('$$\nDELIMITER ;\n');for(const sql of splitSqlStatements(before))await db.query(sql);await db.query(body);for(const sql of splitSqlStatements(after))await db.query(sql);}
async function fixture(run){
 assert.equal(enabled,true);
 const db=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true,dateStrings:true});
 const [[version]]=await db.query('SELECT VERSION() AS version');assert.match(version.version,/^8\.0\./);
 const [existing]=await db.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('onboarding_stage','termination_wrong_database')");assert.equal(existing.length,0,'Never replace a schema not created by this test.');
 try{
  await db.query(`CREATE DATABASE onboarding_stage CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE onboarding_stage;
   CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) NOT NULL UNIQUE,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success BOOLEAN DEFAULT TRUE,error_message TEXT) ENGINE=InnoDB;
   INSERT INTO migrations_log(migration_name,success) VALUES('1898_appointment_virtual_rooms',1),('1899_appointment_booking_jobs',1);`);
  const old=await fs.readFile(new URL('../../../../database/migrations/1560_client_termination_scheduling.sql',import.meta.url),'utf8');
  await db.query(old.slice(old.indexOf('CREATE TABLE client_schedule_termination_jobs'),old.indexOf('-- Existing MONTHLY')));
  await db.query(`ALTER TABLE client_schedule_termination_jobs ADD COLUMN closure_reason VARCHAR(80) NOT NULL DEFAULT 'Client terminated';
   INSERT INTO client_schedule_termination_jobs(client_id,actor_user_id,attempts,last_error_code) VALUES(4,12,2,'Original retry');
   INSERT INTO client_schedule_termination_items(job_id,appointment_id,snapshot_json) VALUES(1,7,'{"original":"appointment evidence"}');`);
  await run(db);
 }finally{await db.query('DROP DATABASE onboarding_stage;DROP DATABASE IF EXISTS termination_wrong_database');await db.end();}
}
const options={skip:!enabled};
test('1900 adds exact schema while preserving original job actors, snapshots and migration receipts',options,()=>fixture(async db=>{
 const [jobs]=await db.query('SELECT * FROM client_schedule_termination_jobs');const [items]=await db.query('SELECT * FROM client_schedule_termination_items');await apply(db);
 const [after]=await db.query('SELECT * FROM client_schedule_termination_jobs');for(const row of after){assert.equal(row.scope_agency_id,null);assert.equal(row.scope_provider_user_id,null);delete row.scope_agency_id;delete row.scope_provider_user_id;}assert.deepEqual(after,jobs);
 assert.deepEqual((await db.query('SELECT * FROM client_schedule_termination_items'))[0],items);
 assert.equal((await db.query('SELECT COUNT(*) AS n FROM client_termination_workflows'))[0][0].n,0);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name='1900_client_termination_transfers' AND success=1"))[0][0].n,1);
}));
test('1900 repeat preserves encrypted workflow, scoped job and original canonical receipt',options,()=>fixture(async db=>{
 await apply(db);await db.query(`INSERT INTO client_termination_workflows(request_key,client_id,agency_id,provider_user_id,initiated_by_user_id,destination,reason_enc,transfer_note_enc,schedule_snapshot_json)VALUES('synthetic-retry',4,2,8,12,'school','encrypted-reason','encrypted-advisory','{}');UPDATE client_schedule_termination_jobs SET scope_agency_id=2,scope_provider_user_id=8 WHERE id=1;`);
 const tables=['client_termination_workflows','client_schedule_termination_jobs','client_schedule_termination_items','migrations_log'];const before=await Promise.all(tables.map(async t=>(await db.query('SELECT * FROM '+t+' ORDER BY 1'))[0]));await apply(db);for(let i=0;i<tables.length;i++)assert.deepEqual((await db.query('SELECT * FROM '+tables[i]+' ORDER BY 1'))[0],before[i]);
}));
test('1900 rejects the wrong database without any application tables',options,()=>fixture(async db=>{await db.query('CREATE DATABASE termination_wrong_database;USE termination_wrong_database');await assert.rejects(apply(db),/WRONG_DATABASE/);assert.equal((await db.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE()'))[0][0].n,0);}));
test('1900 requires completed earlier migrations before additive DDL',options,()=>fixture(async db=>{await db.query("DELETE FROM migrations_log WHERE migration_name='1899_appointment_booking_jobs'");await assert.rejects(apply(db),/PREVIOUS_RECEIPT_REQUIRED/);}));
test('1900 preserves failed or colliding migration history',options,()=>fixture(async db=>{await db.query("INSERT INTO migrations_log(migration_name,success,error_message) VALUES('1900_other_attempt',0,'Original evidence')");const [before]=await db.query('SELECT * FROM migrations_log ORDER BY id');await assert.rejects(apply(db),/HISTORY_CONFLICT/);assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],before);}));
test('1900 refuses a successful receipt whose schema is missing',options,()=>fixture(async db=>{await db.query("INSERT INTO migrations_log(migration_name,success) VALUES('1900_client_termination_transfers',1)");await assert.rejects(apply(db),/RECEIPT_SCHEMA_MISMATCH/);}));
test('1900 refuses only one installed job scope column',options,()=>fixture(async db=>{await db.query('ALTER TABLE client_schedule_termination_jobs ADD COLUMN scope_agency_id INT NULL');await assert.rejects(apply(db),/PARTIAL_SCOPE_COLUMNS/);}));
test('1900 refuses an existing workflow retry index without agency isolation',options,()=>fixture(async db=>{await db.query(create);await db.query('ALTER TABLE client_termination_workflows DROP INDEX termination_request,ADD UNIQUE KEY termination_request(request_key)');await assert.rejects(apply(db),/INDEX_TERMINATION_REQUEST_INVALID/);assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name LIKE '1900_%'"))[0][0].n,0);}));
test('1900 refuses incompatible scoped-job nullability or unsigned provider identity',options,()=>fixture(async db=>{await db.query(alter);await db.query('ALTER TABLE client_schedule_termination_jobs MODIFY scope_provider_user_id INT UNSIGNED NULL');await assert.rejects(apply(db),/COLUMN_SCOPE_PROVIDER_USER_ID_INVALID/);}));
test('1900 resumes compatible partial DDL without touching stored encrypted content',options,()=>fixture(async db=>{await db.query(create);await db.query(`INSERT INTO client_termination_workflows(request_key,client_id,agency_id,provider_user_id,initiated_by_user_id,destination,reason_enc,schedule_snapshot_json)VALUES('partial',4,2,8,12,'school','preserve-ciphertext','{}')`);const [before]=await db.query('SELECT * FROM client_termination_workflows');await apply(db);assert.deepEqual((await db.query('SELECT * FROM client_termination_workflows'))[0],before);assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name='1900_client_termination_transfers' AND success=1"))[0][0].n,1);}));
