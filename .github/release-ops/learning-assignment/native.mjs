import assert from 'node:assert/strict';
import fs from 'node:fs';
import mysql from '../../../backend/node_modules/mysql2/promise.js';
import {runLearningAssignmentMigration,sha256,sourceSha256,migrationName} from '../../../backend/src/scripts/learningAssignmentMigration.mjs';
const result={passed:false,productionConnections:0,cases:[],sourceSha256};
const name='release_learning1930_'+process.pid;let db;
const save=()=>fs.writeFileSync(process.env.LEARNING_NATIVE_RESULT||'/tmp/learning1930-native.json',JSON.stringify(result,null,2)+'\n');
try{
 const source=fs.readFileSync(new URL('../../../database/migrations/1930_learning_assignment_management.sql',import.meta.url),'utf8');assert.equal(sha256(source),sourceSha256);
 const socket=process.env.LEARNING_MYSQL_SOCKET,port=Number(process.env.LEARNING_MYSQL_PORT);
 assert.ok(socket?.startsWith('/private/tmp/')||(Number.isInteger(port)&&port>0&&port<65536));
 db=await mysql.createConnection({...(socket?{socketPath:socket}:{host:'127.0.0.1',port}),user:'root',password:'',dateStrings:true,multipleStatements:true});
 await db.query('CREATE DATABASE '+name+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');await db.query('USE '+name);
 await db.query(fs.readFileSync(new URL('../../../database/migrations/1606_company_document_learning.sql',import.meta.url),'utf8'));
 await db.query('CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT)');
 await db.query("INSERT INTO migrations_log(migration_name,success) VALUES('1927_training_package_registry_and_checkpoints',1)");
 const definition=JSON.stringify({title:'Synthetic course',requiredSections:['one']});
 for(const[id,status]of[[1,'in_progress'],[2,'completed']])await db.execute(`INSERT INTO company_document_learning(id,agency_id,user_id,document_key,version_id,course_revision,definition_json,assignment_key,purpose,status,read_sections_json,assigned_by_user_id) VALUES(?,2,7,'synthetic',14,'revision',?,?,'assigned',?,JSON_ARRAY('one'),9)`,[id,definition,'assigned:synthetic'+id,status]);
 await db.query("INSERT INTO company_document_learning_time VALUES(1,'2026-12-04',60,60,JSON_ARRAY(41))");
 const [before]=await db.query('SELECT * FROM company_document_learning ORDER BY id');const [beforeTime]=await db.query('SELECT * FROM company_document_learning_time');
 assert.equal((await runLearningAssignmentMigration(db,{expectedDatabase:name})).ready,false);result.cases.push('verify performs no DDL');
 result.migration=await runLearningAssignmentMigration(db,{mode:'apply',expectedDatabase:name});assert.ok(result.migration.ready&&result.migration.applied);result.cases.push('MySQL8 instant columns and online index');
 const [after]=await db.query('SELECT * FROM company_document_learning ORDER BY id');for(const row of after){assert.equal(row.unassigned_at,null);assert.equal(row.unassigned_by_user_id,null);assert.equal(row.assignment_email_status,null);delete row.unassigned_at;delete row.unassigned_by_user_id;delete row.assignment_email_status;}assert.deepEqual(after,before);result.cases.push('all original learning records preserved; no historical emails queued');
 const [afterTime]=await db.query('SELECT * FROM company_document_learning_time');assert.deepEqual(afterTime,beforeTime);result.cases.push('recorded/submitted time and claim references preserved');
 const repeated=await runLearningAssignmentMigration(db,{mode:'apply',expectedDatabase:name});assert.ok(repeated.alreadyApplied&&!repeated.applied);const [[ledger]]=await db.query('SELECT COUNT(*) n FROM migrations_log WHERE migration_name=?',[migrationName]);assert.equal(Number(ledger.n),1);result.cases.push('migration ledger once; repeated guard never replays DDL');
 const [[old]]=await db.query("SELECT COUNT(*) n FROM migrations_log WHERE migration_name='1927_training_package_registry_and_checkpoints' AND success=1");assert.equal(Number(old.n),1);result.cases.push('older ledger untouched');
 await db.query("UPDATE company_document_learning SET unassigned_at=UTC_TIMESTAMP(3),unassigned_by_user_id=9 WHERE id=1");const [withdrawn]=await db.query('SELECT * FROM company_document_learning_time');assert.deepEqual(withdrawn,beforeTime);const [[original]]=await db.query('SELECT status,definition_json,read_sections_json FROM company_document_learning WHERE id=1');assert.equal(original.status,'in_progress');assert.deepEqual(original.definition_json,before[0].definition_json);result.cases.push('withdrawal metadata preserves original learning and time history');
 result.passed=true;
}catch(error){result.errorCode=error.code||error.name;result.errorMessage=String(error.message).slice(0,700);if(error.migrationReceipt)result.migration=error.migrationReceipt;process.exitCode=1;}
finally{if(db){await db.query('DROP DATABASE IF EXISTS '+name).catch(()=>{});await db.end();}save();console.log(JSON.stringify({passed:result.passed,cases:result.cases.length,error:result.errorMessage}));}
