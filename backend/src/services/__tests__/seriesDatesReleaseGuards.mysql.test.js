import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { splitSqlStatements } from '../../../../database/migrationSqlUtils.js';

const socket=process.env.SERIES_DATES_MYSQL_SOCKET;
const enabled=process.env.CI==='true'&&socket==='/private/tmp/pt-series-dates-mysql.release-1897.sock';
const source=await fs.readFile(new URL('../../../../database/migrations/1897_appointment_series_end_dates.sql',import.meta.url),'utf8');
const wrapper=await fs.readFile(new URL('../../../../database/release/1897_appointment_series_end_dates_guarded.sql',import.meta.url),'utf8');
assert.ok(wrapper.includes(source),'The reviewed source migration must be embedded unchanged.');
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
 const [existing]=await db.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('onboarding_stage','series1897_wrong_database')");assert.equal(existing.length,0,'Never replace a schema this test did not create.');
 try{
  await db.query(`CREATE DATABASE onboarding_stage CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE onboarding_stage;
   CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) NOT NULL UNIQUE,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success BOOLEAN DEFAULT TRUE,error_message TEXT) ENGINE=InnoDB;
   INSERT INTO migrations_log(migration_name,success)VALUES('1896_kimi_support_group_routing',1);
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
  await db.query('DROP DATABASE onboarding_stage;DROP DATABASE IF EXISTS series1897_wrong_database');
  await db.end();
 }
}
const options={skip:!enabled};
test('1897 exact guarded SQL is additive and leaves existing appointments unchanged',options,()=>fixture(async db=>{
 const [before]=await db.query('SELECT * FROM appointments ORDER BY id');
 await apply(db);
 assert.deepEqual((await db.query('SELECT * FROM appointments ORDER BY id'))[0],before);
 assert.equal((await db.query('SELECT * FROM appointment_series_end_dates'))[0].length,0);
 const [logs]=await db.query('SELECT migration_name,success FROM migrations_log ORDER BY id');assert.deepEqual(logs,[{migration_name:'1896_kimi_support_group_routing',success:1},{migration_name:'1897_appointment_series_end_dates',success:1}]);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM information_schema.routines WHERE routine_schema=DATABASE() AND routine_name='pt_release_series_1897'"))[0][0].n,0);
}));
test('1897 repeat preserves prior boundary metadata, actual staff actor and receipt history',options,()=>fixture(async db=>{
 await apply(db);
 await db.query("INSERT INTO appointment_series_end_dates(agency_id,provider_user_id,series_key,until_date,revision,updated_by_user_id)VALUES(2,7,'synthetic-series','2027-01-01',3,7)");
 const [rows]=await db.query('SELECT * FROM appointment_series_end_dates');const [logs]=await db.query('SELECT * FROM migrations_log ORDER BY id');
 await apply(db);
 assert.deepEqual((await db.query('SELECT * FROM appointment_series_end_dates'))[0],rows);
 assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],logs);
}));
test('1897 refuses another database without creating metadata or a receipt',options,()=>fixture(async db=>{
 await db.query('CREATE DATABASE series1897_wrong_database;USE series1897_wrong_database');
 await assert.rejects(apply(db),/SERIES1897_WRONG_DATABASE/);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE()"))[0][0].n,0);
}));
test('1897 refuses missing school identity protection before creating its table',options,()=>fixture(async db=>{
 await db.query('DROP TRIGGER school_schedule_slot_identity_detach');
 await assert.rejects(apply(db),/SERIES1897_SCHOOL1786_TRIGGER_REQUIRED/);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates'"))[0][0].n,0);
}));
test('1897 preserves conflicting or failed migration history and stops',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success,error_message)VALUES('1897_other_attempt',0,'Original failed attempt')");
 const [before]=await db.query('SELECT * FROM migrations_log ORDER BY id');
 await assert.rejects(apply(db),/SERIES1897_HISTORY_CONFLICT/);
 assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],before);
}));
test('1897 does not log success over an incompatible existing metadata table',options,()=>fixture(async db=>{
 await db.query('CREATE TABLE appointment_series_end_dates(agency_id INT PRIMARY KEY,evidence TEXT);INSERT INTO appointment_series_end_dates VALUES(2,\'Keep original metadata\')');
 await assert.rejects(apply(db),/SERIES1897_COLUMNS_INVALID/);
 assert.deepEqual((await db.query('SELECT * FROM appointment_series_end_dates'))[0],[{agency_id:2,evidence:'Keep original metadata'}]);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name='1897_appointment_series_end_dates'"))[0][0].n,0);
}));
test('1897 successful history without its table is not silently repaired',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success)VALUES('1897_appointment_series_end_dates',1)");
 await assert.rejects(apply(db),/SERIES1897_RECEIPT_SCHEMA_MISMATCH/);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates'"))[0][0].n,0);
}));
test('1897 rejects a primary key that loses agency and provider isolation',options,()=>fixture(async db=>{
 await db.query(source);
 await db.query('ALTER TABLE appointment_series_end_dates DROP PRIMARY KEY,ADD PRIMARY KEY(series_key)');
 await assert.rejects(apply(db),/SERIES1897_PRIMARY_KEY_INVALID/);
 assert.equal((await db.query("SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name='1897_appointment_series_end_dates'"))[0][0].n,0);
}));
