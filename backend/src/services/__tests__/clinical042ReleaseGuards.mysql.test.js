import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {splitSqlStatements} from '../../../../database/migrationSqlUtils.js';
const socket=process.env.EARLY_RETEST_MYSQL_SOCKET;
const enabled=process.env.CI==='true'&&socket==='/private/tmp/pt-early-retest-mysql-20261130/mysql.sock';
const load=name=>fs.readFile(new URL('../../../../database/'+name,import.meta.url),'utf8');
const wrapper=await load('release/042_objective_observation_notes_guarded.sql');
assert.ok(wrapper.includes(await load('clinical_migrations/042_objective_observation_notes.sql')));
const transition=await load('migrations/1786_school_appointment_transition.sql');
const identity=await load('migrations/1858_client_chart_identity_members.sql');
const trigger=splitSqlStatements(transition).find(sql=>sql.includes('CREATE TRIGGER school_schedule_slot_identity_detach'));
async function apply(db){const [before,rest]=wrapper.split('DELIMITER $$\n');const [body,after]=rest.split('$$\nDELIMITER ;\n');for(const sql of splitSqlStatements(before))await db.query(sql);await db.query(body);for(const sql of splitSqlStatements(after))await db.query(sql);}
async function fixture(run){
 assert.equal(enabled,true);
 const db=await mysql.createConnection({socketPath:socket,user:'root',multipleStatements:true,dateStrings:true,timezone:'+00:00'});
 const [[v]]=await db.query('SELECT VERSION() AS version');assert.match(v.version,/^8\.0\./);
 const [existing]=await db.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name IN('onboarding_stage','onboarding_stage_clinical','clinical042_wrong_database')");assert.equal(existing.length,0,'Never replace a database not created by this test.');
 try{
  await db.query(`CREATE DATABASE onboarding_stage CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE onboarding_stage;
   CREATE TABLE agencies(id INT PRIMARY KEY) ENGINE=InnoDB;CREATE TABLE users(id INT PRIMARY KEY) ENGINE=InnoDB;CREATE TABLE clients(id INT PRIMARY KEY) ENGINE=InnoDB;CREATE TABLE appointments(id INT UNSIGNED PRIMARY KEY) ENGINE=InnoDB;
   CREATE TABLE soft_schedule_slots(id INT PRIMARY KEY,client_id INT NULL,school_organization_id INT NOT NULL,provider_user_id INT NOT NULL,weekday VARCHAR(12) NOT NULL) ENGINE=InnoDB;`);
  for(const sql of splitSqlStatements(transition))await db.query(sql);await db.query(identity);
  await db.query(`CREATE DATABASE onboarding_stage_clinical CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;USE onboarding_stage_clinical;
   CREATE TABLE clinical_migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) NOT NULL UNIQUE,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success BOOLEAN DEFAULT TRUE,error_message TEXT) ENGINE=InnoDB;
   INSERT INTO clinical_migrations_log(migration_name,success) VALUES('040_single_active_treatment_plan',1),('041_treatment_plan_template_selection',1);
   CREATE TABLE clinical_treatment_plan_objectives(id BIGINT PRIMARY KEY) ENGINE=InnoDB;INSERT INTO clinical_treatment_plan_objectives VALUES(9);`);
  const rating=splitSqlStatements(await load('clinical_migrations/005_objective_ratings_and_lineage.sql')).find(sql=>sql.includes('CREATE TABLE IF NOT EXISTS clinical_treatment_objective_ratings'));
  await db.query(rating);for(const sql of splitSqlStatements(await load('clinical_migrations/009_objective_rater_kind_and_kiosk_prompt.sql')))await db.query(sql);
  await db.query(`INSERT INTO clinical_treatment_objective_ratings(agency_id,client_id,objective_id,rated_by_user_id,scale_value,disposition,clinical_note_id,notes) VALUES(2,7,9,12,5,'rated',101,'Original encrypted envelope retained'),(2,7,9,12,NULL,'deferred',NULL,NULL);`);
  await run(db);
 }finally{await db.query('DROP DATABASE onboarding_stage_clinical;DROP DATABASE onboarding_stage;DROP DATABASE IF EXISTS clinical042_wrong_database');await db.end();}
}
const options={skip:!enabled};
test('042 widens exact observation storage without changing scores, history, actors or school dates',options,()=>fixture(async db=>{
 const [before]=await db.query('SELECT * FROM clinical_treatment_objective_ratings ORDER BY id');await apply(db);assert.deepEqual((await db.query('SELECT * FROM clinical_treatment_objective_ratings ORDER BY id'))[0],before);
 const [[col]]=await db.query("SELECT data_type AS storage_type FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='notes'");assert.equal(col.storage_type,'text');
 assert.equal((await db.query("SELECT COUNT(*) n FROM clinical_migrations_log WHERE migration_name='042_objective_observation_notes' AND success=1"))[0][0].n,1);
 assert.equal((await db.query('SELECT COUNT(*) n FROM onboarding_stage.school_schedule_transitions'))[0][0].n,0);
}));
test('042 retry preserves long Unicode envelopes and the original canonical receipt',options,()=>fixture(async db=>{
 await apply(db);await db.execute('UPDATE clinical_treatment_objective_ratings SET notes=?,disposition=? WHERE id=2',['synthetic-ciphertext:'+ '練習😀'.repeat(400),'measured']);const [rows]=await db.query('SELECT * FROM clinical_treatment_objective_ratings ORDER BY id');const [ledger]=await db.query('SELECT * FROM clinical_migrations_log ORDER BY id');await apply(db);assert.deepEqual((await db.query('SELECT * FROM clinical_treatment_objective_ratings ORDER BY id'))[0],rows);assert.deepEqual((await db.query('SELECT * FROM clinical_migrations_log ORDER BY id'))[0],ledger);
}));
test('042 rejects another database before any clinical DDL',options,()=>fixture(async db=>{await db.query('CREATE DATABASE clinical042_wrong_database;USE clinical042_wrong_database');await assert.rejects(apply(db),/WRONG_DATABASE/);assert.equal((await db.query('SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE()'))[0][0].n,0);}));
test('042 requires the earlier clinical041 receipt',options,()=>fixture(async db=>{await db.query("DELETE FROM clinical_migrations_log WHERE migration_name='041_treatment_plan_template_selection'");await assert.rejects(apply(db),/PREVIOUS_RECEIPT_REQUIRED/);assert.equal((await db.query("SELECT data_type AS storage_type FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='notes'"))[0][0].storage_type,'varchar');}));
test('042 retains failed or colliding migration evidence',options,()=>fixture(async db=>{await db.query("INSERT INTO clinical_migrations_log(migration_name,success,error_message)VALUES('042_other_attempt',0,'Original failed evidence')");const [before]=await db.query('SELECT * FROM clinical_migrations_log ORDER BY id');await assert.rejects(apply(db),/HISTORY_CONFLICT/);assert.deepEqual((await db.query('SELECT * FROM clinical_migrations_log ORDER BY id'))[0],before);}));
test('042 refuses a successful receipt with incompatible schema',options,()=>fixture(async db=>{await db.query("INSERT INTO clinical_migrations_log(migration_name,success)VALUES('042_objective_observation_notes',1)");await assert.rejects(apply(db),/RECEIPT_SCHEMA_MISMATCH/);}));
test('042 never shrinks an unexpectedly larger observation column',options,()=>fixture(async db=>{await db.query('ALTER TABLE clinical_treatment_objective_ratings MODIFY notes LONGTEXT NULL');await assert.rejects(apply(db),/NOTES_COLUMN_CONFLICT/);assert.equal((await db.query("SELECT data_type AS storage_type FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='notes'"))[0][0].storage_type,'longtext');}));
test('042 requires the school1786 safety trigger and reviewed chart1858 identity schema',options,()=>fixture(async db=>{
 await db.query('DROP TRIGGER onboarding_stage.school_schedule_slot_identity_detach');await assert.rejects(apply(db),/SCHOOL_IDENTITY_TRIGGER_REQUIRED/);await db.query('USE onboarding_stage');await db.query(trigger);await db.query('ALTER TABLE client_chart_identity_members MODIFY identity_id CHAR(35) CHARACTER SET ascii NOT NULL');await db.query('USE onboarding_stage_clinical');await assert.rejects(apply(db),/CHART_IDENTITY_SCHEMA_INVALID/);
 assert.equal((await db.query("SELECT COUNT(*) n FROM clinical_migrations_log WHERE migration_name LIKE '042_%'"))[0][0].n,0);
}));
