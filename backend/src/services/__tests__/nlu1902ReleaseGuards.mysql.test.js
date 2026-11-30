import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
const port=Number(process.env.NLU_GUARD_TEST_MYSQL_PORT);
const enabled=process.env.CI==='true'&&port===33326;
const options={skip:!enabled};
const source=await fs.readFile(new URL('../../../../database/migrations/1902_melissa_nlu_clinical_and_learning.sql',import.meta.url),'utf8');
const body=source.split('START TRANSACTION;\n')[1].split('COMMIT;')[0];
const wrapper=await fs.readFile(new URL('../../../../database/release/1902_melissa_nlu_clinical_and_learning_guarded.sql',import.meta.url),'utf8');
assert.equal(wrapper.split(body).length-1,2,'Exact source body must appear twice; only transaction boundaries move');
async function apply(db){
 const [prefix,rest]=wrapper.split('DELIMITER $$\n');const [routine,suffix]=rest.split('$$\nDELIMITER ;\n');
 for(const sql of splitSqlStatements(prefix))await db.query(sql);
 await db.query(routine);
 for(const sql of splitSqlStatements(suffix))await db.query(sql);
}
async function fixture(work){
 assert.equal(enabled,true);
 const db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:'',multipleStatements:true});let created=false;
 try{
  assert.match((await db.query('SELECT VERSION() version'))[0][0].version,/^8\.0\./);
  assert.equal((await db.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name IN('onboarding_stage','nlu1902_wrong_database')"))[0].length,0,'Never replace an existing database');
  await db.query('CREATE DATABASE onboarding_stage CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE onboarding_stage');created=true;
  await db.query(`CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(80),last_name VARCHAR(80),role VARCHAR(30),credential VARCHAR(80),status VARCHAR(30),is_active BOOLEAN,is_archived BOOLEAN,is_demo BOOLEAN,pay_setting VARCHAR(40))ENGINE=InnoDB;
   CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(80),feature_flags JSON)ENGINE=InnoDB;
   CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN,agency_role VARCHAR(64),agency_position VARCHAR(120),include_on_disclosure BOOLEAN,PRIMARY KEY(user_id,agency_id))ENGINE=InnoDB;
   CREATE TABLE provider_public_profiles(user_id INT PRIMARY KEY,public_details_json JSON)ENGINE=InnoDB;
   CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255)NOT NULL UNIQUE,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success TINYINT,error_message TEXT)ENGINE=InnoDB;
   INSERT INTO migrations_log(migration_name,success)VALUES('1901_itsco_open_session_booking',1);
   INSERT INTO users VALUES(7,'Melissa','Mendez','staff','LPC','ACTIVE_EMPLOYEE',1,0,0,'preserve'),(8,'Other','Provider','provider','LCSW','ACTIVE',1,0,0,'preserve-other');
   INSERT INTO agencies VALUES(2,'itsco',JSON_OBJECT('keep',1)),(6,'nextlevelup',JSON_OBJECT('keep',2,'providerCareCorrections',JSON_OBJECT('old',JSON_OBJECT('retained',JSON_EXTRACT('true','$')))));
   INSERT INTO user_agencies VALUES(7,2,1,'admin','Credentialing',0),(7,6,1,'tutor','Tutor',1),(8,6,1,'provider','Other',1);`);
  await db.execute('INSERT INTO provider_public_profiles VALUES(7,?),(8,?)',[JSON.stringify({keep:true,serviceOfferingsByAgency:{'2':['coaching'],'6':['tutoring']},availabilityByAgency:{'2':{seesClients:false},'6':{seesClients:false,acceptingNewClients:false,virtual:true}},onlineScheduling:{enabled:false}}),JSON.stringify({keep:'other'})]);
  await work(db);
 }finally{if(created)await db.query('DROP DATABASE onboarding_stage;DROP DATABASE IF EXISTS nlu1902_wrong_database');await db.end();}
}
const state=async db=>Object.fromEntries(await Promise.all(['users','agencies','user_agencies','provider_public_profiles','migrations_log'].map(async t=>[t,(await db.query('SELECT * FROM '+t+' ORDER BY 1,2'))[0]])));
test('1902 guard changes only the intended membership/profile/annotation and records one receipt',options,()=>fixture(async db=>{
 const before=await state(db);await apply(db);const after=await state(db);
 assert.deepEqual(after.users,before.users);assert.deepEqual(after.agencies[0],before.agencies[0]);assert.deepEqual(after.user_agencies.filter(r=>r.agency_id!==6||r.user_id!==7),before.user_agencies.filter(r=>r.agency_id!==6||r.user_id!==7));
 assert.equal(after.user_agencies.find(r=>r.user_id===7&&r.agency_id===6).agency_role,'provider');
 const details=after.provider_public_profiles.find(r=>r.user_id===7).public_details_json;assert.deepEqual(details.serviceOfferingsByAgency['6'],['counseling','tutoring']);assert.deepEqual(details.availabilityByAgency['6'],{seesClients:true,acceptingNewClients:false,virtual:true});assert.deepEqual(details.serviceOfferingsByAgency['2'],['coaching']);assert.deepEqual(details.onlineScheduling,{enabled:false});
 const annotation=after.agencies[1].feature_flags.providerCareCorrections.melissa20261130;assert.equal(annotation.actorType,'schema_migration');assert.equal(annotation.previousAgencyRole,'tutor');assert.equal(annotation.previousSeesClients,false);assert.deepEqual(annotation.previousServiceOfferings,['tutoring']);assert.equal(Object.hasOwn(annotation,'updatedByUserId'),false);assert.deepEqual(after.agencies[1].feature_flags.providerCareCorrections.old,{retained:true});
 assert.equal(after.migrations_log.filter(r=>r.migration_name==='1902_melissa_nlu_clinical_and_learning'&&r.success===1).length,1);
}));
test('1902 guard preserves later role, service and availability edits on rerun',options,()=>fixture(async db=>{
 await apply(db);await db.query("UPDATE user_agencies SET agency_role='supervisor'WHERE user_id=7 AND agency_id=6;UPDATE provider_public_profiles SET public_details_json=JSON_SET(public_details_json,'$.serviceOfferingsByAgency.\"6\"',JSON_ARRAY('tutoring'),'$.availabilityByAgency.\"6\".seesClients',JSON_EXTRACT('false','$'))WHERE user_id=7");
 const before=await state(db);await apply(db);assert.deepEqual(await state(db),before);
}));
test('1902 guard initializes a missing profile without changing qualifications or pay',options,()=>fixture(async db=>{
 await db.query('DELETE FROM provider_public_profiles WHERE user_id=7');const people=(await state(db)).users;await apply(db);assert.deepEqual((await state(db)).users,people);
}));
test('1902 guard refuses duplicate active identities without writing a receipt',options,()=>fixture(async db=>{
 await db.query("UPDATE users SET first_name='Melissa',last_name='Mendez'WHERE id=8");const before=await state(db);await assert.rejects(apply(db),/EXACT_ONE_ACTIVE_MEMBERSHIP_REQUIRED/);assert.deepEqual(await state(db),before);
}));
test('1902 guard refuses an inactive membership',options,()=>fixture(async db=>{
 await db.query('UPDATE user_agencies SET is_active=0 WHERE user_id=7 AND agency_id=6');const before=await state(db);await assert.rejects(apply(db),/EXACT_ONE_ACTIVE_MEMBERSHIP_REQUIRED/);assert.deepEqual(await state(db),before);
}));
test('1902 guard refuses a different agency identity',options,()=>fixture(async db=>{
 await db.query("UPDATE agencies SET slug='different'WHERE id=6");const before=await state(db);await assert.rejects(apply(db),/EXACT_NLU_REQUIRED/);assert.deepEqual(await state(db),before);
}));
test('1902 guard refuses a wrong database',options,()=>fixture(async db=>{
 await db.query('CREATE DATABASE nlu1902_wrong_database;USE nlu1902_wrong_database');await assert.rejects(apply(db),/WRONG_DATABASE/);
}));
test('1902 guard preserves failed migration evidence',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success,error_message)VALUES('1902_previous_attempt',0,'Original retained')");const before=await state(db);await assert.rejects(apply(db),/LEDGER_CONFLICT/);assert.deepEqual(await state(db),before);
}));
test('1902 guard refuses a receipt without its original annotation',options,()=>fixture(async db=>{
 await db.query("INSERT INTO migrations_log(migration_name,success)VALUES('1902_melissa_nlu_clinical_and_learning',1)");const before=await state(db);await assert.rejects(apply(db),/RECEIPT_ANNOTATION_MISMATCH/);assert.deepEqual(await state(db),before);
}));
test('1902 guard rolls back malformed agency profile maps',options,()=>fixture(async db=>{
 await db.query("UPDATE provider_public_profiles SET public_details_json=JSON_OBJECT('availabilityByAgency',JSON_ARRAY('retained'))WHERE user_id=7");const before=await state(db);await assert.rejects(apply(db),/AGENCY_PROFILE_MAP_REQUIRED/);assert.deepEqual(await state(db),before);
}));
