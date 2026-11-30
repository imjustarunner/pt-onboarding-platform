import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { splitSqlStatements } from '../../../../database/migrationSqlUtils.js';
const socket=process.env.SERIES_ROOMS_MYSQL_SOCKET;
const enabled=process.env.CI==='true'&&socket==='/private/tmp/pt-series-rooms-mysql.release-20261130.sock';
const source=await fs.readFile(new URL('../../../../database/migrations/1898_appointment_virtual_rooms.sql',import.meta.url),'utf8');
const jobs=await fs.readFile(new URL('../../../../database/migrations/1899_appointment_booking_jobs.sql',import.meta.url),'utf8');
const wrapper=await fs.readFile(new URL('../../../../database/release/1898_1899_rooms_jobs_guarded.sql',import.meta.url),'utf8');
assert.ok(wrapper.includes(source)&&wrapper.includes(jobs));
async function apply(db){
 const [before,rest]=wrapper.split('DELIMITER $$\n');assert.ok(rest);
 const [body,after]=rest.split('$$\nDELIMITER ;\n');assert.ok(after);
 for(const sql of splitSqlStatements(before))await db.query(sql);
 await db.query(body);
 for(const sql of splitSqlStatements(after))await db.query(sql);
}
async function fixture(run){
 assert.equal(enabled,true);
 const db=await mysql.createConnection({socketPath:socket,user:'root',password:'',multipleStatements:true,dateStrings:true});
 const [[version]]=await db.query('SELECT VERSION() AS version');assert.match(version.version,/^8\.0\./);
 const [existing]=await db.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('onboarding_stage','rooms_jobs_wrong_database')");assert.equal(existing.length,0,'Never replace a schema this test did not create.');
 try{
  await db.query(`CREATE DATABASE onboarding_stage CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE onboarding_stage;
   CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) NOT NULL UNIQUE,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success BOOLEAN DEFAULT TRUE,error_message TEXT) ENGINE=InnoDB;
   INSERT INTO migrations_log(migration_name,success)VALUES('1897_appointment_series_end_dates',1);
   CREATE TABLE appointments(id INT PRIMARY KEY,status VARCHAR(30),evidence TEXT) ENGINE=InnoDB;
   INSERT INTO appointments VALUES(1,'completed','Original signed visit'),(2,'scheduled','Booked future visit');
   CREATE TABLE appointment_participants(id INT PRIMARY KEY);
   CREATE TABLE provider_schedule_events(id INT PRIMARY KEY);
   CREATE TABLE office_events(id INT PRIMARY KEY);
   CREATE TABLE guardian_service_cancellations(id INT PRIMARY KEY);
   CREATE TABLE school_schedule_appointment_links(id INT PRIMARY KEY);
   CREATE TABLE soft_schedule_slots(id INT PRIMARY KEY,client_id INT);
   CREATE TRIGGER school_schedule_slot_identity_detach BEFORE UPDATE ON soft_schedule_slots FOR EACH ROW SET NEW.client_id=NEW.client_id;`);
  await run(db);
 }finally{
  await db.query('DROP DATABASE onboarding_stage;DROP DATABASE IF EXISTS rooms_jobs_wrong_database');
  await db.end();
 }
}
const options={skip:!enabled};
test('1898/1899 exact guarded SQL is ordered, additive and preserves existing appointments',options,()=>fixture(async db=>{
 const [before]=await db.query('SELECT * FROM appointments ORDER BY id');await apply(db);
 assert.deepEqual((await db.query('SELECT * FROM appointments ORDER BY id'))[0],before);
 assert.equal((await db.query('SELECT * FROM appointment_virtual_rooms'))[0].length,0);
 assert.equal((await db.query('SELECT * FROM appointment_booking_jobs'))[0].length,0);
 assert.deepEqual((await db.query('SELECT migration_name,success FROM migrations_log ORDER BY id'))[0],[{migration_name:'1897_appointment_series_end_dates',success:1},{migration_name:'1898_appointment_virtual_rooms',success:1},{migration_name:'1899_appointment_booking_jobs',success:1}]);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM information_schema.routines WHERE routine_schema=DATABASE() AND routine_name='pt_release_rooms_jobs_1898_1899'"))[0][0].n,0);
}));
test('1898/1899 repeat preserves append-only room actors, encrypted job input and ledger history',options,()=>fixture(async db=>{
 await apply(db);
 await db.query("INSERT INTO appointment_virtual_rooms(agency_id,provider_user_id,client_id,series_key,revision,effective_from,room_type,room_url,actor_kind)VALUES(2,7,8,'case-A',1,'2027-01-01','doxy','https://synthetic.invalid','scheduling_service')");
 await db.query("INSERT INTO appointment_booking_jobs(id,request_id,agency_id,provider_user_id,created_by_user_id,total_count,input_encrypted)VALUES('synthetic-job','synthetic-request',2,7,7,2,'synthetic-ciphertext')");
 const [rooms]=await db.query('SELECT * FROM appointment_virtual_rooms');const [savedJobs]=await db.query('SELECT * FROM appointment_booking_jobs');const [logs]=await db.query('SELECT * FROM migrations_log ORDER BY id');await apply(db);
 assert.deepEqual((await db.query('SELECT * FROM appointment_virtual_rooms'))[0],rooms);assert.deepEqual((await db.query('SELECT * FROM appointment_booking_jobs'))[0],savedJobs);assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],logs);
}));
test('1898/1899 refuses another database before creating tables or receipts',options,()=>fixture(async db=>{
 await db.query('CREATE DATABASE rooms_jobs_wrong_database;USE rooms_jobs_wrong_database');await assert.rejects(apply(db),/ROOMS_JOBS_WRONG_DATABASE/);
 assert.equal((await db.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE()'))[0][0].n,0);
}));
test('1898/1899 requires existing school identity protection',options,()=>fixture(async db=>{
 await db.query('DROP TRIGGER school_schedule_slot_identity_detach');await assert.rejects(apply(db),/ROOMS_JOBS_SCHOOL1786_TRIGGER_REQUIRED/);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms'"))[0][0].n,0);
}));
test('1898/1899 preserves failed or colliding migration history',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success,error_message)VALUES('1898_other_attempt',0,'Original failed attempt')");const [before]=await db.query('SELECT * FROM migrations_log ORDER BY id');await assert.rejects(apply(db),/1898_HISTORY_CONFLICT/);assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],before);
}));
test('1898/1899 does not silently repair successful history with missing schema',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success)VALUES('1898_appointment_virtual_rooms',1)");await assert.rejects(apply(db),/1898_RECEIPT_SCHEMA_MISMATCH/);
}));
test('1898 refuses a room primary key that loses tenant scope',options,()=>fixture(async db=>{
 await db.query(source);await db.query('ALTER TABLE appointment_virtual_rooms DROP PRIMARY KEY,ADD PRIMARY KEY(series_key,revision)');await assert.rejects(apply(db),/1898_INDEX_PRIMARY_INVALID/);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name LIKE '1898_%'"))[0][0].n,0);
}));
test('1898 refuses case-insensitive series identity',options,()=>fixture(async db=>{
 await db.query(source);await db.query('ALTER TABLE appointment_virtual_rooms MODIFY series_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL');await assert.rejects(apply(db),/1898_COLUMN_SERIES_KEY_INVALID/);
}));
test('1899 refuses a nonunique booking retry index and keeps the completed 1898 receipt',options,()=>fixture(async db=>{
 await db.query(jobs);await db.query('ALTER TABLE appointment_booking_jobs DROP INDEX request_once,ADD INDEX request_once(created_by_user_id,request_id)');await assert.rejects(apply(db),/1899_INDEX_REQUEST_ONCE_INVALID/);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name='1898_appointment_virtual_rooms' AND success=1"))[0][0].n,1);assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name LIKE '1899_%'"))[0][0].n,0);
}));
test('1899 refuses incompatible lease or progress defaults',options,()=>fixture(async db=>{
 await db.query(jobs);await db.query("ALTER TABLE appointment_booking_jobs ALTER phase SET DEFAULT 'changed'");await assert.rejects(apply(db),/1899_DEFAULT_PHASE_INVALID/);
}));
