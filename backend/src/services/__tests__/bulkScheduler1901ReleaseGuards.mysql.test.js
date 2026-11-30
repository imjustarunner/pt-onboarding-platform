import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
const port=Number(process.env.BULK_GUARD_TEST_MYSQL_PORT);
const enabled=process.env.CI==='true'&&port===33326;
const options={skip:!enabled};
const source=await fs.readFile(new URL('../../../../database/migrations/1901_itsco_open_session_booking.sql',import.meta.url),'utf8');
const wrapper=await fs.readFile(new URL('../../../../database/release/1901_itsco_open_session_booking_guarded.sql',import.meta.url),'utf8');
assert.equal(wrapper.split(source).length-1,2,'The exact source SQL is embedded twice to verify zero repeat writes');
async function apply(db){
 const [prefix,rest]=wrapper.split('DELIMITER $$\n');const [body,suffix]=rest.split('$$\nDELIMITER ;\n');
 for(const sql of splitSqlStatements(prefix))await db.query(sql);
 await db.query(body);
 for(const sql of splitSqlStatements(suffix))await db.query(sql);
}
const prior={keep:{case:'Retained',nullable:null},clientSessionBookingRollout:{revision:9,entries:[{providerUserId:7,enabled:false}],history:[{event:'Original history'}],otherPolicy:{retained:true}}};
async function fixture(work){
 assert.equal(enabled,true);
 const db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:'',multipleStatements:true,dateStrings:true});let created=false;
 try{
  assert.match((await db.query('SELECT VERSION() version'))[0][0].version,/^8\.0\./);
  const [existing]=await db.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name IN('onboarding_stage','bulk1901_wrong_database')");assert.equal(existing.length,0,'Never replace a database not owned by this fixture');
  await db.query('CREATE DATABASE onboarding_stage CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE onboarding_stage');created=true;
  await db.query(`CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(80),feature_flags JSON)ENGINE=InnoDB;
   CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) NOT NULL UNIQUE,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success TINYINT DEFAULT 1,error_message TEXT)ENGINE=InnoDB;
   INSERT INTO migrations_log(migration_name,success)VALUES('1900_client_termination_transfers',1);`);
  await db.execute('INSERT INTO agencies VALUES(2,?,?),(3,?,?)',['itsco',JSON.stringify(prior),'nlu',JSON.stringify(prior)]);
  await work(db);
 }finally{
  if(created)await db.query('DROP DATABASE onboarding_stage;DROP DATABASE IF EXISTS bulk1901_wrong_database');
  await db.end();
 }
}
const read=async db=>(await db.query('SELECT id,slug,feature_flags FROM agencies ORDER BY id'))[0];
test('1901 guard changes one policy row, preserves history/settings and records one receipt',options,()=>fixture(async db=>{
 const before=await read(db);await apply(db);const rows=await read(db);assert.deepEqual(rows[1],before[1]);
 const f=rows[0].feature_flags;assert.deepEqual(f.keep,prior.keep);assert.deepEqual(f.clientSessionBookingRollout.otherPolicy,prior.clientSessionBookingRollout.otherPolicy);
 assert.equal(f.clientSessionBookingRollout.enabledForAllProviders,true);assert.equal(f.clientSessionBookingRollout.providerActivationRequired,false);assert.equal(f.clientSessionBookingRollout.revision,10);assert.deepEqual(f.clientSessionBookingRollout.entries,[]);
 assert.deepEqual(f.clientSessionBookingRollout.history[0],prior.clientSessionBookingRollout.history[0]);assert.deepEqual(f.clientSessionBookingRollout.history[1].previousEntries,prior.clientSessionBookingRollout.entries);
 assert.equal(f.clientSessionBookingRollout.history[1].actorType,'schema_migration');assert.equal(Object.hasOwn(f.clientSessionBookingRollout.history[1],'updatedByUserId'),false);
 assert.equal((await db.query("SELECT COUNT(*) n FROM migrations_log WHERE migration_name='1901_itsco_open_session_booking'AND success=1"))[0][0].n,1);
}));
test('1901 guard reruns preserve a later explicit pause and the original ledger',options,()=>fixture(async db=>{
 await apply(db);const f=(await read(db))[0].feature_flags;f.clientSessionBookingRollout.enabledForAllProviders=false;f.clientSessionBookingRollout.entries=[{providerUserId:7,enabled:false,note:'Later explicit pause'}];
 await db.execute('UPDATE agencies SET feature_flags=? WHERE id=2',[JSON.stringify(f)]);const [ledger]=await db.query('SELECT * FROM migrations_log ORDER BY id');await apply(db);
 assert.deepEqual((await read(db))[0].feature_flags,f);assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],ledger);
}));
test('1901 guard rejects a wrong database before touching agency data',options,()=>fixture(async db=>{
 await db.query('CREATE DATABASE bulk1901_wrong_database;USE bulk1901_wrong_database');await assert.rejects(apply(db),/WRONG_DATABASE/);
 assert.equal((await db.query("SELECT COUNT(*) n FROM onboarding_stage.migrations_log WHERE migration_name LIKE '1901_%'"))[0][0].n,0);
}));
test('1901 guard rejects the demo slug and preserves all flags',options,()=>fixture(async db=>{
 await db.query("UPDATE agencies SET slug='itscollc'WHERE id=2");const before=await read(db);await assert.rejects(apply(db),/EXACT_ITSCO_REQUIRED/);assert.deepEqual(await read(db),before);
}));
test('1901 guard requires the existing1900 receipt',options,()=>fixture(async db=>{
 await db.query('DELETE FROM migrations_log');const before=await read(db);await assert.rejects(apply(db),/PRIOR_RECEIPT_REQUIRED/);assert.deepEqual(await read(db),before);
}));
test('1901 guard keeps failed or colliding migration evidence intact',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success,error_message)VALUES('1901_old_attempt',0,'Original failure retained')");const [ledger]=await db.query('SELECT * FROM migrations_log ORDER BY id');const before=await read(db);
 await assert.rejects(apply(db),/HISTORY_CONFLICT/);assert.deepEqual(await read(db),before);assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],ledger);
}));
test('1901 guard rejects an inconsistent successful receipt',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success)VALUES('1901_itsco_open_session_booking',1)");const before=await read(db);await assert.rejects(apply(db),/RECEIPT_POLICY_MISMATCH/);assert.deepEqual(await read(db),before);
}));
test('1901 guard rejects malformed history instead of discarding it',options,()=>fixture(async db=>{
 const f=structuredClone(prior);f.clientSessionBookingRollout.history={original:'retained'};await db.execute('UPDATE agencies SET feature_flags=? WHERE id=2',[JSON.stringify(f)]);const before=await read(db);
 await assert.rejects(apply(db),/HISTORY_ARRAY_REQUIRED/);assert.deepEqual(await read(db),before);
}));
test('1901 guard rejects a marker without a canonical receipt',options,()=>fixture(async db=>{
 const f=structuredClone(prior);f.clientSessionBookingRollout.bookingOpenRelease='2026-11-30-all-providers';await db.execute('UPDATE agencies SET feature_flags=? WHERE id=2',[JSON.stringify(f)]);const before=await read(db);
 await assert.rejects(apply(db),/RECEIPT_POLICY_MISMATCH/);assert.deepEqual(await read(db),before);
}));
test('1901 guard initializes a missing policy without any user or client table',options,()=>fixture(async db=>{
 await db.query('UPDATE agencies SET feature_flags=NULL WHERE id=2');await apply(db);const p=(await read(db))[0].feature_flags.clientSessionBookingRollout;
 assert.equal(p.revision,1);assert.equal(p.enabledForAllProviders,true);assert.equal(p.providerActivationRequired,false);assert.equal(p.history.length,1);
}));
