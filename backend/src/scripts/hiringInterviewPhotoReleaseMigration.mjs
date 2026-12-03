import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const name='1924_hiring_interview_photos';
const query=(db,sql,values=[])=>db.query({sql,values,timeout:12000});
export async function applyHiringInterviewPhotoReleaseMigration(db,{mode='verify'}={}){
 assert.ok(['verify','apply'].includes(mode));
 const [[lock]]=await query(db,"SELECT GET_LOCK('release:hiring-interview-photos:1924',8) AS held");
 assert.equal(Number(lock.held),1,'Migration operation already active');
 async function present(){
  const [columns]=await query(db,"SELECT COLUMN_NAME AS name,DATA_TYPE AS type,IS_NULLABLE AS nullable,EXTRA AS extra,CHARACTER_MAXIMUM_LENGTH AS maxLength FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hiring_interview_photos'");
  if(!columns.length)return false;
  const expected={id:'bigint',interview_id:'bigint',captured_by_user_id:'int',storage_key:'varchar',created_at:'timestamp'};
  assert.equal(columns.length,5,'Existing interview photo schema differs');
  for(const [key,type]of Object.entries(expected))assert.ok(columns.some(c=>c.name===key&&c.type===type),'Existing interview photo schema differs');
  assert.ok(columns.filter(c=>['interview_id','captured_by_user_id','storage_key'].includes(c.name)).every(c=>c.nullable==='NO'));
  assert.ok(columns.find(c=>c.name==='id').extra.includes('auto_increment'));
  assert.equal(Number(columns.find(c=>c.name==='storage_key').maxLength),255);
  const [primary]=await query(db,"SELECT COLUMN_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hiring_interview_photos' AND INDEX_NAME='PRIMARY' ORDER BY SEQ_IN_INDEX");
  assert.deepEqual(primary.map(c=>c.name),['id'],'Existing interview photo primary key differs');
  const [keys]=await query(db,"SELECT CONSTRAINT_NAME AS name,REFERENCED_TABLE_NAME AS target,REFERENCED_COLUMN_NAME AS targetColumn FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hiring_interview_photos' AND COLUMN_NAME='interview_id' AND REFERENCED_TABLE_NAME IS NOT NULL");
  assert.ok(keys.length===1&&keys[0].name==='fk_hiring_interview_photos_interview'&&keys[0].target==='hiring_interviews'&&keys[0].targetColumn==='id','Existing interview photo reference differs');
  const [index]=await query(db,"SELECT COLUMN_NAME AS name,SEQ_IN_INDEX AS position FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hiring_interview_photos' AND INDEX_NAME='idx_hiring_interview_photos_interview' ORDER BY SEQ_IN_INDEX");
  assert.deepEqual(index.map(x=>x.name),['interview_id','id'],'Existing interview photo index differs');
  return true;
 }
 try{
  const [ledger]=await query(db,'SELECT migration_name,success FROM migrations_log WHERE LEFT(migration_name,5)=?',['1924_']);
  assert.ok(ledger.length<=1&&ledger.every(r=>r.migration_name===name&&Number(r.success)===1),'Migration history requires review; never overwrite or replay a receipt');
  const before=await present();assert.equal(before,ledger.length===1,'Unreceipted or missing migration schema requires review');
  const sql=readFileSync(new URL('../../../database/migrations/'+name+'.sql',import.meta.url),'utf8');
  const proof={name,sourceSha256:createHash('sha256').update(sql).digest('hex'),alreadyApplied:before,applied:false,ready:before};
  if(mode==='apply'&&!before){
   try{
    await query(db,sql);assert.equal(await present(),true,'Applied interview photo schema differs');
    await query(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES (?,0,1,NULL)',[name]);proof.applied=true;proof.ready=true;
   }catch(error){
    await query(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES (?,0,0,?)',[name,'Release migration requires review: '+(/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'MIGRATION_GUARD_FAILED')]).catch(()=>{});throw error;
   }
  }
  return proof;
 }finally{await query(db,"SELECT RELEASE_LOCK('release:hiring-interview-photos:1924')").catch(()=>{});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let db;const result={startedAt:new Date().toISOString(),automationActor:'codex-release-coordinator:hiring-photo-migration',ownerApprover:'owner-designated-standing-release-authorization',passed:false,clientRecordsReadOrWritten:0,applicationIdentityUsed:false,grantsChanged:0,oldMigrationsReplayed:false};
 try{
  assert.equal(process.env.HIRING_PHOTO_RELEASE_APPROVAL,'owner-release-20261202');
  const mysql=(await import('mysql2/promise')).default;
  db=await mysql.createConnection({host:'127.0.0.1',port:15306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:'onboarding_stage',multipleStatements:true,connectTimeout:15000});
  const [[identity]]=await query(db,'SELECT DATABASE() AS db,CURRENT_USER() AS actor');assert.equal(identity.db,'onboarding_stage');result.database=identity.db;result.databaseIdentitySha256=createHash('sha256').update(identity.actor).digest('hex');result.mode=process.env.HIRING_PHOTO_RELEASE_OPERATION||'verify';result.migration=await applyHiringInterviewPhotoReleaseMigration(db,{mode:result.mode});assert.ok(result.migration.ready,'Migration is not yet applied');result.passed=true;
 }catch(error){result.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'HIRING_PHOTO_RELEASE_GUARD_FAILED';process.exitCode=1;}
 finally{if(db)await db.end().catch(()=>{});result.completedAt=new Date().toISOString();writeFileSync(process.env.HIRING_PHOTO_RELEASE_RESULT_FILE,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));}
}
