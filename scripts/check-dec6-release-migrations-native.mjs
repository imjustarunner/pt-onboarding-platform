import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mysql from '../backend/node_modules/mysql2/promise.js';
import {definitions,runDec6Migrations} from '../backend/src/scripts/dec6ReleaseMigrations.mjs';
import {assertIsolatedMysqlPort} from '../backend/src/services/__tests__/fixtures/isolatedMysqlPort.mjs';
const port=Number(process.env.WORKFLOW_MYSQL_ASSIGNED_PORT);
assertIsolatedMysqlPort({host:'127.0.0.1',port,legacyPorts:[]});
process.env.NODE_ENV='test';
const root=new URL('../',import.meta.url),suffix=crypto.randomBytes(6).toString('hex');
const databases={main:'codex_dec6_main_'+suffix,clinical:'codex_dec6_clinical_'+suffix};
const admin=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:'',multipleStatements:true});
const connections={},schemas=[],sources=Object.fromEntries(definitions.map(d=>[d.name,fs.readFileSync(new URL(d.path,root),'utf8')]));
let writes=0;
const open=async name=>{
 await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');schemas.push(name);
 const db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:'',database:name,multipleStatements:true,dateStrings:true});
 const original=db.query.bind(db);db.query=(sql,...args)=>{if(/^\s*(?:ALTER|CREATE|UPDATE|INSERT|DELETE|DROP)\b/i.test(typeof sql==='string'?sql:sql.sql))writes++;return original(sql,...args);};return db;
};
async function baseline(db,clinical=false){
 const log=clinical?'clinical_migrations_log':'migrations_log';
 await db.query(`CREATE TABLE ${log}(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) UNIQUE NOT NULL,execution_time_ms INT,success BOOLEAN,error_message TEXT,executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
 if(clinical)await db.query("CREATE TABLE clinical_treatment_plans(id INT PRIMARY KEY,status VARCHAR(40));INSERT INTO clinical_treatment_plans VALUES(1,'active'),(2,'final'),(3,'finalized'),(4,'draft'),(5,'superseded')");
 else await db.query(`CREATE TABLE meeting_email_invitations(id BIGINT UNSIGNED PRIMARY KEY);CREATE TABLE provider_schedule_events(id INT PRIMARY KEY);CREATE TABLE manual_meeting_logs(id INT PRIMARY KEY);
 CREATE TABLE client_notes(id INT PRIMARY KEY,category VARCHAR(40),message TEXT,created_at DATETIME,updated_at DATETIME);
 INSERT INTO client_notes VALUES(1,'general','Synthetic','2020-01-01 00:00:00','2020-01-02 00:00:00')`);
 if(!clinical){
  for(const [file,table]of [['1477_meeting_settings_and_delivery.sql','meeting_reminder_deliveries'],['1478_meeting_delivery_receipts.sql','meeting_change_deliveries']]){
   const source=fs.readFileSync(new URL('database/migrations/'+file,root),'utf8');const pattern=new RegExp('CREATE TABLE IF NOT EXISTS '+table+' \\([\\s\\S]*?;');const statement=source.match(pattern);assert(statement);await db.query(statement[0]);
  }
  await db.query("ALTER TABLE meeting_reminder_deliveries ADD COLUMN communication_id INT NULL,ADD COLUMN delivery_status VARCHAR(24) NOT NULL DEFAULT 'sent'");
 }
}
const proof={passed:false,syntheticOnly:true,mainAndClinicalSameServer:true,migrations:definitions.map(d=>d.name),checks:[],productionConnections:0};
try{
 for(const plane of ['main','clinical']){connections[plane]=await open(databases[plane]);await baseline(connections[plane],plane==='clinical');}
 writes=0;const initial=await runDec6Migrations(connections,{mode:'preflight',sources,databases,captureManifest:true});assert.equal(writes,0);assert.equal(initial.receipt.ready,false);proof.checks.push('preflight performs no schema/data writes');
 const applied=await runDec6Migrations(connections,{mode:'apply',sources,databases,captureManifest:true});assert.equal(applied.receipt.migrations.filter(m=>m.applied).length,5);proof.checks.push('all five distinct full filenames apply');
 const [mainLog]=await connections.main.query('SELECT migration_name FROM migrations_log ORDER BY migration_name');assert.equal(mainLog.length,4);assert.equal(mainLog.filter(r=>r.migration_name.startsWith('1936_')).length,2);proof.checks.push('both1936 ledger entries remain distinct');
 const [plans]=await connections.clinical.query('SELECT id,was_active FROM clinical_treatment_plans ORDER BY id');assert.deepEqual(plans.map(p=>p.was_active),[1,1,1,0,0]);proof.checks.push('only currently published plan statuses receive the flag');
 const [[note]]=await connections.main.query('SELECT record_date,created_at,updated_at FROM client_notes WHERE id=1');assert.equal(note.record_date,null);assert.equal(note.created_at,'2020-01-01 00:00:00');assert.equal(note.updated_at,'2020-01-02 00:00:00');proof.checks.push('historical note timestamps preserved');
 writes=0;const repeated=await runDec6Migrations(connections,{mode:'apply',sources,manifest:applied.manifest,databases});assert.equal(writes,0);assert(repeated.receipt.migrations.every(m=>m.alreadyApplied&&!m.applied));proof.checks.push('completed migrations are verified without replay');
 writes=0;const verified=await runDec6Migrations(connections,{mode:'verify',sources,manifest:applied.manifest,databases});assert(verified.receipt.ready);assert.equal(writes,0);proof.checks.push('read-only readiness verifies both schemas');
 writes=0;await assert.rejects(runDec6Migrations(connections,{mode:'apply',sources:{...sources,[definitions[0].name]:sources[definitions[0].name]+' '},manifest:applied.manifest,databases}),error=>error.code==='RELEASE_SCHEMA_SOURCE_HASH');assert.equal(writes,0);proof.checks.push('changed SQL is rejected before database writes');
 const partialName='codex_dec6_main_partial_'+suffix,partial=await open(partialName);connections.partial=partial;await baseline(partial);
 const first=sources[definitions[0].name].replace(/--[^\n]*/g,'').split(';').find(s=>s.trim());await partial.query(first);writes=0;
 await assert.rejects(runDec6Migrations({main:partial,clinical:connections.clinical},{mode:'apply',sources,manifest:applied.manifest,databases:{main:partialName,clinical:databases.clinical}}),error=>error.code==='RELEASE_SCHEMA_UNRECEIPTED_OR_MISSING');assert.equal(writes,0);proof.checks.push('partial unreceipted DDL blocks all further migration writes');
 const manifestFile=process.env.DEC6_SCHEMA_MANIFEST_OUT||new URL('./release/dec6-migration-manifest.json',import.meta.url);
 fs.mkdirSync(path.dirname(manifestFile instanceof URL?manifestFile.pathname:manifestFile),{recursive:true});fs.writeFileSync(manifestFile,JSON.stringify(applied.manifest,null,2)+'\n');proof.manifestSha256=crypto.createHash('sha256').update(JSON.stringify(applied.manifest)).digest('hex');proof.passed=true;
}catch(error){proof.errorCode=error.code||'NATIVE_DEC6_SCHEMA_FAILURE';proof.failure=error.message;}
finally{for(const db of Object.values(connections))await db.end().catch(()=>{});for(const name of schemas.reverse())await admin.query('DROP DATABASE `'+name+'`');await admin.end();}
const result=process.env.DEC6_SCHEMA_RESULTS;if(result)fs.writeFileSync(result,JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof));if(!proof.passed)process.exitCode=1;
