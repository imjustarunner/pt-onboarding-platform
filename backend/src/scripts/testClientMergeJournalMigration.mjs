import mysql from 'mysql2/promise';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
assert.equal(process.env.MIGRATION_GUARD_SYNTHETIC_ONLY,'1');
assert.equal(process.env.DB_HOST,'127.0.0.1');
assert.equal(process.env.DB_USER,'root');
const db=await mysql.createConnection({host:'127.0.0.1',port:Number(process.env.DB_PORT),user:'root',multipleStatements:true});
const folder=mkdtempSync(join(tmpdir(),'migration1910-guard-'));
try{
 await db.query('CREATE DATABASE onboarding_stage;USE onboarding_stage;CREATE TABLE migrations_log(id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT) ENGINE=InnoDB');
 const run=()=>{
  const receipt=join(folder,'result.json');
  const r=spawnSync(process.execPath,[fileURLToPath(new URL('./applyClientMergeJournalMigration.mjs',import.meta.url))],{
   env:{...process.env,DB_NAME:'onboarding_stage',DB_PASSWORD:'',CLIENT_MERGE_MIGRATION_APPROVAL:'owner-release-20261202-1910',CLIENT_MERGE_MIGRATION_RESULT_FILE:receipt},encoding:'utf8'});
  return {status:r.status,result:JSON.parse(readFileSync(receipt,'utf8'))};
 };
 const first=run();assert.equal(first.status,0);assert.equal(first.result.passed,true);assert.equal(first.result.alreadyApplied,false);
 const repeat=run();assert.equal(repeat.status,0);assert.equal(repeat.result.passed,true);assert.equal(repeat.result.alreadyApplied,true);
 const [[ledger]]=await db.query('SELECT COUNT(*) AS n FROM migrations_log');assert.equal(ledger.n,1);
 await db.query('DROP TABLE client_merge_operations;CREATE TABLE client_merge_operations(id INT PRIMARY KEY)');
 const mismatch=run();assert.equal(mismatch.status,1);assert.equal(mismatch.result.passed,false);
 const [[unchanged]]=await db.query('SELECT COUNT(*) AS n FROM migrations_log');assert.equal(unchanged.n,1);
 console.log(JSON.stringify({passed:true,cases:3,firstApplicationVerified:true,repeatSkippedWithoutReplayingSql:true,shapeMismatchBlocked:true,originalLedgerRetained:true,productionAccess:false}));
}finally{await db.query('DROP DATABASE onboarding_stage');await db.end();rmSync(folder,{recursive:true});}
