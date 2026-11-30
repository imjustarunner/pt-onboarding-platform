import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
const enabled=process.env.CI==='true'&&process.env.DB_HOST==='127.0.0.1'&&process.env.DB_PORT==='33316';
const scripts=Object.fromEntries(await Promise.all(['040_041_pm_clinical_guarded.sql','1896_kimi_support_group_routing_guarded.sql'].map(async name=>[name,await fs.readFile(new URL('../../../../database/release/'+name,import.meta.url),'utf8')])));
async function apply(db,name){
 const [before,rest]=scripts[name].split('DELIMITER $$\n');assert.ok(rest);
 const [body,after]=rest.split('$$\nDELIMITER ;\n');assert.ok(after);
 for(const sql of splitSqlStatements(before))await db.query(sql);
 await db.query(body);
 for(const sql of splitSqlStatements(after))await db.query(sql);
}
async function fixture(kind){
 assert.equal(enabled,true);
 const db=await mysql.createConnection({host:'127.0.0.1',port:33316,user:'root',multipleStatements:true});
 const database=kind==='clinical'?'onboarding_stage_clinical':'onboarding_stage';
 await db.query(`DROP DATABASE IF EXISTS ${database};CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE ${database}`);
 if(kind==='clinical')await db.query(`CREATE TABLE clinical_treatment_plans(id INT PRIMARY KEY,agency_id INT,client_id INT,status VARCHAR(32),created_at DATETIME,updated_at DATETIME,title VARCHAR(255)) ENGINE=InnoDB;
 INSERT INTO clinical_treatment_plans VALUES(1,2,5,'active','2026-01-01',NULL,'Signed original'),(2,2,5,'final','2026-02-01',NULL,'Signed latest'),(3,2,5,'draft','2026-03-01',NULL,'Pending draft'),(4,3,5,'active','2026-01-01',NULL,'Other agency'),(5,2,6,'final','2026-01-01',NULL,'Tied original'),(6,2,6,'finalized','2026-01-01',NULL,'Tied latest');SET @release_expected_superseded=2;`);
 else await db.query(`CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(100),organization_type VARCHAR(40),account_owner_user_id INT,is_active INT,is_archived INT,support_team_email VARCHAR(255)) ENGINE=InnoDB;
 CREATE TABLE user_agencies(agency_id INT,user_id INT,is_active INT) ENGINE=InnoDB;
 CREATE TABLE email_sender_identities(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,identity_key VARCHAR(100),display_name VARCHAR(255),from_email VARCHAR(255),reply_to VARCHAR(255),inbound_addresses_json JSON,is_active INT,UNIQUE KEY(agency_id,identity_key)) ENGINE=InnoDB;
 CREATE TABLE email_inbound_routes(id INT AUTO_INCREMENT PRIMARY KEY,sender_identity_id INT,email_address VARCHAR(255) UNIQUE,is_active INT) ENGINE=InnoDB;
 CREATE TABLE communication_inboxes(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,sender_identity_id INT,kind VARCHAR(40),identity_key VARCHAR(100),display_name VARCHAR(255),from_email VARCHAR(255),is_active INT,owner_user_id INT,UNIQUE KEY(agency_id,identity_key)) ENGINE=InnoDB;
 CREATE TABLE agency_email_settings(agency_id INT PRIMARY KEY,default_sender_identity_id INT,updated_by_user_id INT,notifications_enabled INT DEFAULT 1) ENGINE=InnoDB;
 CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) UNIQUE,execution_time_ms INT,success BOOLEAN,error_message TEXT) ENGINE=InnoDB;
 CREATE TABLE support_tickets(id INT PRIMARY KEY,agency_id INT,target_scope VARCHAR(20),history TEXT) ENGINE=InnoDB;
 INSERT INTO agencies VALUES(432,'kimi','life_coach',532,1,0,NULL),(6,'nlu','agency',1,1,0,'prior@nlu.test');
 INSERT INTO user_agencies VALUES(432,532,1);INSERT INTO migrations_log(migration_name,success) VALUES('1895_kimi_agency_client_categories',1);
 INSERT INTO email_sender_identities(agency_id,identity_key,from_email,reply_to,is_active) VALUES(432,'support','legacy@kimicain.test','legacy@kimicain.test',1);
 INSERT INTO communication_inboxes(agency_id,sender_identity_id,kind,identity_key,from_email,is_active,owner_user_id) VALUES(432,1,'personal','support','legacy@kimicain.test',1,532);
 INSERT INTO agency_email_settings VALUES(6,NULL,NULL,0),(432,1,NULL,0);INSERT INTO support_tickets VALUES(1,6,'tenant','Original audit history');`);
 return{db,database};
}
async function clean(db,database){await db.query(`DROP DATABASE ${database}`);await db.end();}
test('clinical wrapper preserves signed content, drafts and other charts, uses canonical ordered logs, and skips completed migrations',{skip:!enabled},async()=>{
 const{db,database}=await fixture('clinical');try{
  const [before]=await db.query('SELECT id,title FROM clinical_treatment_plans ORDER BY id');
  await apply(db,'040_041_pm_clinical_guarded.sql');
  assert.deepEqual((await db.query('SELECT id,title FROM clinical_treatment_plans ORDER BY id'))[0],before);
  assert.deepEqual((await db.query('SELECT status FROM clinical_treatment_plans ORDER BY id'))[0].map(x=>x.status),['superseded','final','draft','active','superseded','finalized']);
  const [logs]=await db.query('SELECT * FROM clinical_migrations_log ORDER BY id');assert.deepEqual(logs.map(x=>x.migration_name),['040_single_active_treatment_plan','041_treatment_plan_template_selection']);
  await apply(db,'040_041_pm_clinical_guarded.sql');assert.deepEqual((await db.query('SELECT * FROM clinical_migrations_log ORDER BY id'))[0],logs);
  assert.equal((await db.query("SELECT COUNT(*) count FROM information_schema.routines WHERE routine_schema=DATABASE()"))[0][0].count,0);
 }finally{await clean(db,database);}
});
for(const[name,sql,error]of[
 ['stale preflight count','SET @release_expected_superseded=1',/PREFLIGHT_STATE_CHANGED/],
 ['incompatible existing selected-template column','ALTER TABLE clinical_treatment_plans ADD COLUMN plan_aid_id INT',/TEMPLATE_COLUMN_CONFLICT/]
])test('clinical guard rejects '+name+' before changing a plan',{skip:!enabled},async()=>{
 const{db,database}=await fixture('clinical');try{await db.query(sql);const [before]=await db.query('SELECT * FROM clinical_treatment_plans ORDER BY id');await assert.rejects(apply(db,'040_041_pm_clinical_guarded.sql'),error);assert.deepEqual((await db.query('SELECT * FROM clinical_treatment_plans ORDER BY id'))[0],before);}finally{await clean(db,database);}
});
test('support wrapper records one canonical migration and preserves unrelated settings and original ticket history',{skip:!enabled},async()=>{
 const{db,database}=await fixture('main');try{
  const [tickets]=await db.query('SELECT * FROM support_tickets');
  const [legacySender]=await db.query('SELECT * FROM email_sender_identities WHERE id=1');
  const [legacyInbox]=await db.query('SELECT * FROM communication_inboxes WHERE id=1');
  await apply(db,'1896_kimi_support_group_routing_guarded.sql');
  const [[route]]=await db.query('SELECT target_scope FROM email_inbound_routes');assert.equal(route.target_scope,'platform');
  const [logs]=await db.query('SELECT * FROM migrations_log ORDER BY id');assert.equal(logs.length,2);
  await apply(db,'1896_kimi_support_group_routing_guarded.sql');assert.deepEqual((await db.query('SELECT * FROM migrations_log ORDER BY id'))[0],logs);
  assert.deepEqual((await db.query('SELECT * FROM support_tickets'))[0],tickets);
  assert.deepEqual((await db.query('SELECT * FROM email_sender_identities WHERE id=1'))[0],legacySender);
  assert.deepEqual((await db.query('SELECT * FROM communication_inboxes WHERE id=1'))[0],legacyInbox);
  assert.equal((await db.query('SELECT notifications_enabled FROM agency_email_settings WHERE agency_id=432'))[0][0].notifications_enabled,0);
  assert.equal((await db.query('SELECT notifications_enabled FROM agency_email_settings WHERE agency_id=6'))[0][0].notifications_enabled,0);
  assert.equal((await db.query("SELECT COUNT(*) count FROM information_schema.routines WHERE routine_schema=DATABASE()"))[0][0].count,0);
 }finally{await clean(db,database);}
});
for(const[name,sql,error]of[
 ['missing dependency receipt',"DELETE FROM migrations_log WHERE migration_name='1895_kimi_agency_client_categories'",/1895_RECEIPT_REQUIRED/],
 ['disabled sender',"INSERT INTO email_sender_identities(agency_id,identity_key,from_email,is_active) VALUES(432,'support_group','support@kimicain.com',0)",/DISABLED_SENDER_OR_ROUTE/],
 ['changed owner','UPDATE agencies SET account_owner_user_id=999 WHERE id=432',/check constraint|violated/i],
 ['foreign inbound route',"INSERT INTO email_sender_identities(agency_id,identity_key,from_email,is_active) VALUES(6,'support','foreign@nlu.test',1);INSERT INTO email_inbound_routes(sender_identity_id,email_address,is_active) VALUES(LAST_INSERT_ID(),'support@kimicain.com',1)",/check constraint|violated/i],
 ['late configuration failure','ALTER TABLE agency_email_settings ADD CONSTRAINT reject_sender CHECK(default_sender_identity_id IS NULL OR default_sender_identity_id=1)',/check constraint|violated/i]
])test('support guard rejects '+name+' without rewriting tenant configuration or audit history',{skip:!enabled},async()=>{
 const{db,database}=await fixture('main');try{
  await db.query(sql);const tables=['agencies','user_agencies','email_sender_identities','communication_inboxes','agency_email_settings','migrations_log','support_tickets'];const before={};for(const table of tables)before[table]=(await db.query(`SELECT * FROM ${table}`))[0];
  const [routes]=await db.query('SELECT id,sender_identity_id,email_address,is_active FROM email_inbound_routes ORDER BY id');
  await assert.rejects(apply(db,'1896_kimi_support_group_routing_guarded.sql'),error);
  for(const table of tables)assert.deepEqual((await db.query(`SELECT * FROM ${table}`))[0],before[table],table);
  assert.deepEqual((await db.query('SELECT id,sender_identity_id,email_address,is_active FROM email_inbound_routes ORDER BY id'))[0],routes);
 }finally{await clean(db,database);}
});
