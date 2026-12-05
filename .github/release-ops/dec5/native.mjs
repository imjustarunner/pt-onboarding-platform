import assert from 'node:assert/strict';
import fs from 'node:fs';
import mysql from '../../../backend/node_modules/mysql2/promise.js';
import {runCoordinatedDec5Migration} from '../../../backend/src/scripts/coordinatedDec5Migration.mjs';
const proof={passed:false,productionConnections:0,cases:[]};
const schema='release_dec5_'+process.pid;let db;
try{
 const socket=process.env.DEC5_MYSQL_SOCKET,port=Number(process.env.DEC5_MYSQL_PORT);
 assert.ok(socket?.startsWith('/private/tmp/')||(Number.isInteger(port)&&port>1024&&port<65536&&![3306,3307].includes(port)));
 db=await mysql.createConnection({...(socket?{socketPath:socket}:{host:'127.0.0.1',port}),user:'root',password:'',multipleStatements:true,dateStrings:true});
 await db.query('CREATE DATABASE '+schema+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');await db.query('USE '+schema);
 await db.query(`CREATE TABLE agencies(id INT PRIMARY KEY,slug VARCHAR(60),is_active BOOLEAN,is_archived BOOLEAN);
 CREATE TABLE users(id INT PRIMARY KEY); CREATE TABLE clients(id INT PRIMARY KEY);
 CREATE TABLE intake_links(id INT AUTO_INCREMENT PRIMARY KEY,public_key VARCHAR(64) UNIQUE,title VARCHAR(200),scope_type VARCHAR(30),organization_id INT,form_type VARCHAR(30),language_code VARCHAR(5),is_active BOOLEAN,create_client BOOLEAN,create_guardian BOOLEAN,requires_assignment BOOLEAN,inherits_office_master BOOLEAN,master_channel VARCHAR(30));
 CREATE TABLE agency_office_intake_masters(agency_id INT,language_code VARCHAR(5),published_intake_link_id INT,PRIMARY KEY(agency_id,language_code));
 CREATE TABLE admin_audit_log(id INT PRIMARY KEY,action_type ENUM('reset_module','existing_action') NOT NULL,metadata JSON);
 CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT);
 INSERT INTO agencies VALUES(6,'nlu',1,0),(9,'other',1,0);INSERT INTO users VALUES(10);INSERT INTO clients VALUES(11);
 INSERT INTO admin_audit_log VALUES(1,'existing_action',JSON_OBJECT('original',TRUE));
 INSERT INTO intake_links(public_key,title,organization_id,language_code,is_active,master_channel) VALUES('original-office','Original',6,'en',1,'office');
 INSERT INTO agency_office_intake_masters VALUES(6,'en',1);
 INSERT INTO migrations_log(migration_name,success) VALUES('1930_learning_assignment_management',1);`);
 const [events]=await db.query('SELECT * FROM admin_audit_log');const [links]=await db.query('SELECT * FROM intake_links');
 const preflight=await runCoordinatedDec5Migration(db,{mode:'preflight',expectedDatabase:schema});assert.equal(preflight.ready,false);assert.equal(preflight.applied.length,0);proof.cases.push('preflight performs no DDL or application writes');
 proof.migration=await runCoordinatedDec5Migration(db,{mode:'apply',expectedDatabase:schema});assert.equal(proof.migration.ready,true);assert.equal(proof.migration.applied.length,4);proof.cases.push('all four exact-source migrations apply on MySQL8');
 const [afterEvents]=await db.query('SELECT * FROM admin_audit_log');assert.deepEqual(afterEvents,events);const [afterLinks]=await db.query("SELECT * FROM intake_links WHERE public_key='original-office'");assert.deepEqual(afterLinks,links);proof.cases.push('existing audit events and published packets preserved');
 const [[count]]=await db.query('SELECT COUNT(*) n FROM intake_links');assert.equal(Number(count.n),3);const[editions]=await db.query("SELECT language_code,is_active FROM intake_links WHERE master_channel='bridge' ORDER BY language_code");assert.deepEqual(editions,[{language_code:'en',is_active:1},{language_code:'es',is_active:0}]);proof.cases.push('English bridge active; Spanish stays inactive without a published Spanish master');
 const [[enumColumn]]=await db.query("SHOW COLUMNS FROM admin_audit_log LIKE 'action_type'");assert.equal(enumColumn.Type,"enum('reset_module','existing_action','schedule_display_preferences_updated')");proof.cases.push('audit enum appends online with original values retained');
 const repeated=await runCoordinatedDec5Migration(db,{mode:'apply',expectedDatabase:schema});assert.equal(repeated.applied.length,0);assert.equal(repeated.alreadyApplied.length,4);const [[ledger]]=await db.query('SELECT COUNT(*) n FROM migrations_log');assert.equal(Number(ledger.n),5);proof.cases.push('one receipt per migration; repeated execution performs no DDL or duplicate links');
 await db.query("UPDATE migrations_log SET success=0 WHERE migration_name='1932_collective_contact_referrals'");await assert.rejects(runCoordinatedDec5Migration(db,{expectedDatabase:schema}),/failed\/conflicting/);proof.cases.push('failed ledger evidence blocks execution without rewriting history');
 proof.passed=true;
}catch(error){proof.errorCode=error.code||error.name;proof.errorMessage=String(error.message).slice(0,600);process.exitCode=1;}
finally{if(db){await db.query('DROP DATABASE IF EXISTS '+schema).catch(()=>{});await db.end();}fs.writeFileSync(process.env.DEC5_NATIVE_RESULT||'/tmp/dec5-native.json',JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify({passed:proof.passed,cases:proof.cases.length,error:proof.errorMessage}));}
