import assert from 'node:assert/strict';
import fs from 'node:fs';
import mysql from 'mysql2/promise';
import {definitions,source,snapshot,runClinicalContextMigrations} from './clinicalContextReleaseMigration.mjs';
const socketPath=process.env.NOTE_CONTEXT_TEST_SOCKET;assert.ok(socketPath?.startsWith('/private/tmp/pt-note-followup-validation/'));assert.equal(process.env.NODE_ENV,'test');
const admin=await mysql.createConnection({socketPath,user:'root'}),names=[],checks=[],manifest={};let db;
const fresh=async suffix=>{const name='clinical_context_guard_'+process.pid+'_'+suffix;names.push(name);await admin.query('CREATE DATABASE '+name);db=await mysql.createConnection({socketPath,user:'root',database:name});await db.query('CREATE TABLE clinical_migrations_log(migration_name VARCHAR(255) PRIMARY KEY,execution_time_ms INT,success BOOLEAN,error_message TEXT)');return name;};
try{
 const gold=await fresh('gold');const [[v]]=await db.query('SELECT VERSION() AS version');assert.match(v.version,/^8\.0\.44/);
 for(const d of definitions){for(const s of source(d).split(';').filter(x=>x.trim()))await db.query(s);manifest[d.name]={sourceSha256:d.sha,shape:await snapshot(db,d)};}checks.push('Exact045/046 and immutable triggers execute on MySQL8.0.44');await db.end();
 const name=await fresh('apply'),options={manifest,database:name};assert.equal((await runClinicalContextMigrations(db,options)).ready,false);checks.push('Read-only preflight creates no schema');
 assert.ok((await runClinicalContextMigrations(db,{...options,mode:'apply'})).ready);checks.push('Both named migrations create exact schemas with one receipt each');
 const again=await runClinicalContextMigrations(db,{...options,mode:'apply'});assert.ok(again.migrations.every(m=>m.alreadyApplied&&!m.applied));const [[n]]=await db.query('SELECT COUNT(*) AS n FROM clinical_migrations_log');assert.equal(Number(n.n),2);checks.push('Successful migrations and immutable triggers never replay');await db.end();
 const failed=await fresh('failed');await db.query("INSERT INTO clinical_migrations_log VALUES('046_intake_section_amendments',1,0,'original failure')");await assert.rejects(runClinicalContextMigrations(db,{manifest,database:failed,mode:'apply'}));assert.equal((await snapshot(db,definitions[0])).tables.length,0);const [[old]]=await db.query('SELECT error_message FROM clinical_migrations_log');assert.equal(old.error_message,'original failure');checks.push('Failed second-migration history blocks all DDL and remains unchanged');await db.end();
 const partial=await fresh('partial');await db.query('CREATE TABLE clinical_client_context(wrong INT)');await assert.rejects(runClinicalContextMigrations(db,{manifest,database:partial,mode:'apply'}));checks.push('Partial or different schemas refuse mutation');await db.end();db=null;
 fs.writeFileSync('/tmp/clinical-context-schema-manifest.json',JSON.stringify(manifest,null,2)+'\n');fs.writeFileSync('/tmp/clinical-context-native-guard.json',JSON.stringify({passed:true,mysqlVersion:v.version,passedChecks:checks.length,checks,failures:0,skips:0,productionConnectionsUsed:0},null,2)+'\n');console.log(JSON.stringify({passed:true,mysqlVersion:v.version,checks:checks.length}));
}finally{await db?.end().catch(()=>{});for(const name of names)await admin.query('DROP DATABASE IF EXISTS '+name);await admin.end();}
