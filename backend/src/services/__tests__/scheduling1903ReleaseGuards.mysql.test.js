import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
const port=Number(process.env.DRAFT_GUARD_TEST_MYSQL_PORT),enabled=process.env.CI==='true'&&port===33326;
const options={skip:!enabled};
const source=await fs.readFile(new URL('../../../../database/migrations/1903_scheduling_work_drafts.sql',import.meta.url),'utf8');
const wrapper=await fs.readFile(new URL('../../../../database/release/1903_scheduling_work_drafts_guarded.sql',import.meta.url),'utf8');
assert.equal(wrapper.split(source).length-1,2);
async function apply(db){const [prefix,rest]=wrapper.split('DELIMITER $$\n');const [routine,suffix]=rest.split('$$\nDELIMITER ;\n');for(const sql of splitSqlStatements(prefix))await db.query(sql);await db.query(routine);for(const sql of splitSqlStatements(suffix))await db.query(sql);}
async function fixture(work){
 assert.equal(enabled,true);const db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:'',multipleStatements:true});let created=false;
 try{
  assert.match((await db.query('SELECT VERSION() version'))[0][0].version,/^8\.0\./);
  assert.equal((await db.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name IN('onboarding_stage','draft1903_wrong_database')"))[0].length,0,'Never replace a database not owned by this fixture');
  await db.query('CREATE DATABASE onboarding_stage;USE onboarding_stage');created=true;
  await db.query(`CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255)NOT NULL UNIQUE,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success TINYINT,error_message TEXT)ENGINE=InnoDB;INSERT INTO migrations_log(migration_name,success)VALUES('1902_melissa_nlu_clinical_and_learning',1)`);
  await work(db);
 }finally{if(created)await db.query('DROP DATABASE onboarding_stage;DROP DATABASE IF EXISTS draft1903_wrong_database');await db.end();}
}
const receipt=async db=>(await db.query("SELECT * FROM migrations_log WHERE migration_name='1903_scheduling_work_drafts'"))[0];
test('1903 guard creates the exact scoped encrypted-draft table and one canonical receipt',options,()=>fixture(async db=>{
 await apply(db);assert.equal((await receipt(db)).length,1);assert.equal((await receipt(db))[0].success,1);assert.equal((await db.query('SELECT COUNT(*) n FROM scheduling_work_drafts'))[0][0].n,0);
 const [pk]=await db.query("SELECT column_name AS name FROM information_schema.statistics WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND index_name='PRIMARY'ORDER BY seq_in_index");assert.deepEqual(pk.map(r=>r.name),['actor_user_id','agency_id','provider_user_id','tool']);
}));
test('1903 repeat preserves encrypted existing rows and original ledger timestamps',options,()=>fixture(async db=>{
 await apply(db);await db.execute('INSERT INTO scheduling_work_drafts(actor_user_id,agency_id,provider_user_id,tool,revision,payload_json)VALUES(1,2,3,?,4,?)',['agenda',JSON.stringify({ciphertextB64:'synthetic-cipher',ivB64:'synthetic-iv',authTagB64:'synthetic-tag',keyId:'synthetic-key'})]);const [before]=await db.query('SELECT * FROM scheduling_work_drafts');const log=await receipt(db);await apply(db);assert.deepEqual((await db.query('SELECT * FROM scheduling_work_drafts'))[0],before);assert.deepEqual(await receipt(db),log);
}));
test('1903 guard refuses the wrong database',options,()=>fixture(async db=>{await db.query('CREATE DATABASE draft1903_wrong_database;USE draft1903_wrong_database');await assert.rejects(apply(db),/WRONG_DATABASE/);}));
test('1903 guard requires the prior1902 receipt without creating the table',options,()=>fixture(async db=>{await db.query('DELETE FROM migrations_log');await assert.rejects(apply(db),/PRIOR1902_RECEIPT_REQUIRED/);assert.equal((await db.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'"))[0][0].n,0);}));
test('1903 guard preserves failed migration evidence',options,()=>fixture(async db=>{await db.query("INSERT INTO migrations_log(migration_name,success,error_message)VALUES('1903_prior_attempt',0,'Retained')");const [before]=await db.query('SELECT * FROM migrations_log');await assert.rejects(apply(db),/LEDGER_CONFLICT/);assert.deepEqual((await db.query('SELECT * FROM migrations_log'))[0],before);}));
test('1903 guard refuses an incompatible existing payload column without dropping data',options,()=>fixture(async db=>{await db.query(source);await db.query('ALTER TABLE scheduling_work_drafts MODIFY payload_json TEXT NULL');await assert.rejects(apply(db),/COLUMN_DEFINITION_INVALID/);assert.equal((await receipt(db)).length,0);assert.equal((await db.query("SELECT data_type AS type FROM information_schema.columns WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND column_name='payload_json'"))[0][0].type,'text');}));
test('1903 guard refuses an incomplete scope key',options,()=>fixture(async db=>{await db.query(source);await db.query('ALTER TABLE scheduling_work_drafts DROP PRIMARY KEY,ADD PRIMARY KEY(actor_user_id,agency_id,provider_user_id)');await assert.rejects(apply(db),/SCOPE_PRIMARY_KEY_INVALID/);assert.equal((await receipt(db)).length,0);}));
test('1903 guard keeps unexpected plaintext data intact and refuses adoption',options,()=>fixture(async db=>{await db.query(source);await db.query(`INSERT INTO scheduling_work_drafts(actor_user_id,agency_id,provider_user_id,tool,payload_json)VALUES(1,2,3,'agenda',JSON_OBJECT('text','synthetic plaintext'))`);const [before]=await db.query('SELECT * FROM scheduling_work_drafts');await assert.rejects(apply(db),/ENCRYPTED_ENVELOPES_REQUIRED/);assert.deepEqual((await db.query('SELECT * FROM scheduling_work_drafts'))[0],before);assert.equal((await receipt(db)).length,0);}));
