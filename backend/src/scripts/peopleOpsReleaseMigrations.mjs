import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const query=(db,sql,values=[])=>db.query({sql,values,timeout:12000});
const names=['1922_people_ops_course_tags','1923_people_ops_hire_followup'];
export async function applyPeopleOpsReleaseMigrations(db,{mode='verify'}={}) {
 assert.ok(['verify','apply'].includes(mode));
 const [[lock]]=await query(db,"SELECT GET_LOCK('release:people-ops:1922-1923',8) AS held");
 assert.equal(Number(lock.held),1,'Migration operation already active');
 const proofs=[];
 async function present(name) {
  const [columns]=await query(db,"SELECT TABLE_NAME AS tableName,COLUMN_NAME AS columnName,DATA_TYPE AS dataType,IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('training_tracks','hire_followup_settings','hire_followup','hire_monitor_notices')");
  if(name===names[0]) {
   const tags=columns.filter(c=>c.tableName==='training_tracks'&&c.columnName==='tags');
   if(tags.length)assert.ok(tags.length===1&&tags[0].dataType==='json'&&tags[0].nullable==='YES','Existing course tag schema differs');
   return tags.length===1;
  }
  const expected={hire_followup_settings:7,hire_followup:12,hire_monitor_notices:9};
  const found=Object.entries(expected).filter(([table])=>columns.some(c=>c.tableName===table));
  if(!found.length)return false;
  assert.equal(found.length,3,'Partial follow-up schema requires review');
  for(const [table,count]of found)assert.equal(columns.filter(c=>c.tableName===table).length,count,'Existing follow-up schema differs');
  return true;
 }
 try {
  const references={modules:'track_id',track_modules:'track_id',training_focus_steps:'training_focus_id',custom_checklist_items:'training_focus_id',user_tracks:'track_id',user_training_focus_progress:'training_focus_id',onboarding_package_training_focuses:'track_id',agency_public_training_focuses:'training_focus_id',notification_email_rules:'training_track_id'};
  const [available]=await query(db,'SELECT TABLE_NAME AS tableName,COLUMN_NAME AS columnName FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('+Object.keys(references).map(()=>'?').join(',')+')',Object.keys(references));
  assert.ok(Object.entries(references).every(([table,column])=>available.some(c=>c.tableName===table&&c.columnName===column)),'Existing course-use safeguards require schema readiness');
  for(const name of names) {
   const [ledger]=await query(db,'SELECT migration_name,success FROM migrations_log WHERE LEFT(migration_name,5)=?',[name.slice(0,4)+'_']);
   assert.ok(ledger.length<=1&&ledger.every(row=>row.migration_name===name&&Number(row.success)===1),'Migration history requires review; never replay or overwrite a receipt');
   const before=await present(name);assert.equal(before,ledger.length===1,'Unreceipted migration schema requires review');
   const sql=readFileSync(new URL('../../../database/migrations/'+name+'.sql',import.meta.url),'utf8');
   const proof={name,sourceSha256:createHash('sha256').update(sql).digest('hex'),alreadyApplied:before,applied:false};
   if(mode==='apply'&&!before) {
    try {
     await query(db,sql);assert.equal(await present(name),true,'Applied migration shape differs');
     await query(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES (?,0,1,NULL)',[name]);proof.applied=true;
    } catch(error) {
     await query(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES (?,0,0,?)',[name,'Release migration requires review: '+(/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'MIGRATION_GUARD_FAILED')]).catch(()=>{});
     throw error;
    }
   }
   proofs.push(proof);
  }
  return proofs;
 } finally {await query(db,"SELECT RELEASE_LOCK('release:people-ops:1922-1923')").catch(()=>{});}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 let db;
 const result={startedAt:new Date().toISOString(),automationActor:'codex-release-coordinator:people-ops-migrations',ownerApprover:'owner-designated-standing-release-authorization',passed:false,clientRecordsReadOrWritten:0,applicationIdentityUsed:false,grantsChanged:0,oldMigrationsReplayed:false};
 try {
  assert.equal(process.env.PEOPLE_OPS_RELEASE_APPROVAL,'owner-release-20261202');
  const mysql=(await import('mysql2/promise')).default;
  db=await mysql.createConnection({host:'127.0.0.1',port:15306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:'onboarding_stage',multipleStatements:true,connectTimeout:15000});
  const [[identity]]=await query(db,'SELECT DATABASE() AS db,CURRENT_USER() AS actor');assert.equal(identity.db,'onboarding_stage');
  result.database=identity.db;result.databaseIdentitySha256=createHash('sha256').update(identity.actor).digest('hex');
  result.mode=process.env.PEOPLE_OPS_RELEASE_OPERATION||'verify';result.migrations=await applyPeopleOpsReleaseMigrations(db,{mode:result.mode});result.passed=true;
 } catch(error) {result.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'PEOPLE_OPS_RELEASE_GUARD_FAILED';process.exitCode=1;}
 finally {
  if(db)await db.end().catch(()=>{});result.completedAt=new Date().toISOString();
  writeFileSync(process.env.PEOPLE_OPS_RELEASE_RESULT_FILE,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
 }
}
