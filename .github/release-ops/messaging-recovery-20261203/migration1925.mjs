import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const migrationName='1925_inbox_evidence_lookup_indexes';
export const sourceSha256='f600647444cd703d06af787841b74989603dba66be321bb9ba8eb1bae12489f2';
export const hash=v=>createHash('sha256').update(v).digest('hex');
export const q=(db,sql,values=[])=>db.query({sql,values,timeout:15000});
export async function snapshot(db){
 const [c]=await q(db,"SELECT COLUMN_NAME AS name,DATA_TYPE AS kind,COLUMN_TYPE AS columnType,IS_NULLABLE AS nullable,EXTRA AS extra,GENERATION_EXPRESSION AS expression FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_communications' AND COLUMN_NAME IN ('inbox_thread_key','inbox_message_key') ORDER BY COLUMN_NAME");
 const [i]=await q(db,"SELECT INDEX_NAME AS name,SEQ_IN_INDEX AS position,COLUMN_NAME AS columnName,NON_UNIQUE AS nonUnique,IS_VISIBLE AS visible FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_communications' AND INDEX_NAME IN ('idx_communications_inbox_thread','idx_communications_inbox_message') ORDER BY INDEX_NAME,SEQ_IN_INDEX");
 return {columns:c.map(r=>({name:r.name,kind:r.kind,columnType:r.columnType,nullable:r.nullable,extra:r.extra,expression:r.expression})),indexes:i.map(r=>({name:r.name,position:Number(r.position),columnName:r.columnName,nonUnique:Number(r.nonUnique),visible:r.visible}))};
}
export function shapeMatches(shape,manifest){
 assert.equal(manifest.sourceSha256,sourceSha256);assert.equal(manifest.shape.columns.length,2);assert.equal(manifest.shape.indexes.length,4);
 for(const c of shape.columns)assert.deepEqual(c,manifest.shape.columns.find(r=>r.name===c.name),'Generated column differs from actual MySQL8 approved SQL');
 for(const name of new Set(shape.indexes.map(r=>r.name)))assert.deepEqual(shape.indexes.filter(r=>r.name===name),manifest.shape.indexes.filter(r=>r.name===name),'Existing index differs');
 return shape.columns.length===2&&shape.indexes.length===4;
}
export async function run1925(db,{sql,manifest,mode='verify',database='onboarding_stage',testLockWait=null}={}){
 assert.ok(['verify','apply'].includes(mode));assert.equal(hash(sql),sourceSha256);
 if(database!=='onboarding_stage')assert.ok(process.env.NODE_ENV==='test'&&/^inbox1925_guard_[a-z0-9_]+$/.test(database));
 if(testLockWait!==null)assert.equal(process.env.NODE_ENV,'test');
 const [[who]]=await q(db,'SELECT DATABASE() AS db,CURRENT_USER() AS actor,VERSION() AS version,@@SESSION.lock_wait_timeout AS originalWait');assert.equal(who.db,database);assert.ok(who.version.startsWith(manifest.mysqlVersion.split('-')[0]));
 const receipt={name:migrationName,sourceSha256,mode,database:who.db,databaseIdentitySha256:hash(who.actor),mysqlVersion:who.version,alreadyApplied:false,applied:false,ready:false,backfillRowsWritten:0,phase:'preflight'};
 const [[lock]]=await q(db,"SELECT GET_LOCK('release:inbox-evidence:1925',8) AS held");assert.equal(Number(lock.held),1);
 try{
  const [base]=await q(db,"SELECT DATA_TYPE AS kind FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_communications' AND COLUMN_NAME='metadata'");assert.deepEqual(base.map(r=>r.kind),['json']);
  const [history]=await q(db,"SELECT migration_name,success FROM migrations_log WHERE LEFT(migration_name,5)='1925_'");assert.ok(history.length<=1&&history.every(r=>r.migration_name===migrationName&&Number(r.success)===1),'Failed/conflicting original history must be preserved and reviewed');
  const before=await snapshot(db);const complete=shapeMatches(before,manifest);receipt.beforeSchema=before;receipt.alreadyApplied=history.length===1;receipt.ready=receipt.alreadyApplied&&complete;
  if(history.length){assert.ok(complete,'Original ledger and schema disagree');return receipt;}
  if(mode==='verify')return receipt;
  assert.equal(before.columns.length+before.indexes.length,0,'Partial or unreceipted DDL requires its original attempt evidence before resuming');receipt.phase='named-online-ddl';
  try{
   const started=Date.now();await db.query({sql:testLockWait===null?sql:sql.replace('lock_wait_timeout=10','lock_wait_timeout='+Number(testLockWait)),timeout:600000});receipt.afterSchema=await snapshot(db);assert.ok(shapeMatches(receipt.afterSchema,manifest));
   await q(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,NULL)',[migrationName,Date.now()-started]);receipt.applied=true;receipt.ready=true;receipt.phase='complete';return receipt;
  }catch(error){receipt.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'MIGRATION_GUARD_FAILED';receipt.afterFailureSchema=await snapshot(db).catch(()=>null);error.migrationReceipt=receipt;throw error;}
 }finally{
  const wait=Number(who.originalWait);if(Number.isSafeInteger(wait)&&wait>0&&wait<=2147483647)await q(db,'SET SESSION lock_wait_timeout='+wait).catch(()=>{});
  await q(db,"SELECT RELEASE_LOCK('release:inbox-evidence:1925')").catch(()=>{});
 }
}
