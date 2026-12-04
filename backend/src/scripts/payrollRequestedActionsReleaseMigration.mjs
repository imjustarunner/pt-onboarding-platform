import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const migrationName='1926_payroll_requested_actions';
export const sourceSha256='e1cb7b45e50c753fb79e418ce18ab2707c826aa7659975da9b740310538f7385';
export const hash=v=>createHash('sha256').update(v).digest('hex');
export const q=(db,sql,values=[])=>db.query({sql,timeout:60000},values);
export async function snapshot(db){
 const [columns]=await q(db,`SELECT TABLE_NAME AS tableName,COLUMN_NAME AS name,COLUMN_TYPE AS columnType,IS_NULLABLE AS nullable,EXTRA AS extra,GENERATION_EXPRESSION AS expression FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND ((TABLE_NAME='payroll_time_claims' AND COLUMN_NAME IN ('payroll_notice_json','payroll_notice_requested')) OR (TABLE_NAME='payroll_bonus_notifications' AND COLUMN_NAME IN ('actor_user_id','automation_subject','approved_by_name','approval_reference')) OR TABLE_NAME IN ('payroll_requested_actions','payroll_time_claim_notifications')) ORDER BY TABLE_NAME,ORDINAL_POSITION`);
 const [indexes]=await q(db,`SELECT TABLE_NAME AS tableName,INDEX_NAME AS name,SEQ_IN_INDEX AS position,COLUMN_NAME AS columnName,NON_UNIQUE AS nonUnique FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND ((TABLE_NAME='payroll_time_claims' AND INDEX_NAME='idx_time_claim_notice_requested') OR TABLE_NAME IN ('payroll_requested_actions','payroll_time_claim_notifications')) ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`);
 return {columns,indexes};
}
export async function run1926(db,{sql,manifest,mode='verify',database='onboarding_stage'}={}){
 assert.ok(['verify','apply'].includes(mode));assert.equal(hash(sql),sourceSha256);assert.equal(manifest.sourceSha256,sourceSha256);
 if(database!=='onboarding_stage')assert.ok(process.env.NODE_ENV==='test'&&/^payroll1926_test_[a-z0-9_]+$/.test(database));
 const [[who]]=await q(db,'SELECT DATABASE() AS db,CURRENT_USER() AS actor,VERSION() AS version,@@SESSION.lock_wait_timeout AS originalWait');assert.equal(who.db,database);assert.ok(who.version.startsWith('8.0.'));
 const receipt={name:migrationName,sourceSha256,mode,database,actualDatabaseIdentitySha256:hash(who.actor),mysqlVersion:who.version,alreadyApplied:false,applied:false,ready:false,backfillRowsWritten:0};
 const [[lock]]=await q(db,"SELECT GET_LOCK('release:payroll:1926',8) AS held");assert.equal(Number(lock.held),1);
 try{
  const [history]=await q(db,"SELECT migration_name,success FROM migrations_log WHERE LEFT(migration_name,5)='1926_'");assert.ok(history.length<=1&&history.every(r=>r.migration_name===migrationName&&Number(r.success)===1),'Preserve conflicting or failed migration history');
  const before=await snapshot(db);receipt.beforeSchema=before;
  if(history.length){assert.deepEqual(before,manifest.shape);return {...receipt,alreadyApplied:true,ready:true};}
  assert.equal(before.columns.length,1,'Partial or unreceipted DDL requires review of original evidence');assert.equal(before.columns[0].name,'actor_user_id');assert.equal(before.columns[0].nullable,'NO');assert.equal(before.indexes.length,0);
  if(mode==='verify')return receipt;
  await q(db,'SET SESSION lock_wait_timeout=10');const started=Date.now();
  // Execute this checksum-pinned migration only; no migration glob or old migration replay.
  for(const statement of sql.replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean))await q(db,statement);
  receipt.afterSchema=await snapshot(db);assert.deepEqual(receipt.afterSchema,manifest.shape);
  await q(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,NULL)',[migrationName,Date.now()-started]);return {...receipt,applied:true,ready:true};
 }catch(error){receipt.afterFailureSchema=await snapshot(db).catch(()=>null);error.migrationReceipt=receipt;throw error;}
 finally{await q(db,'SET SESSION lock_wait_timeout='+Number(who.originalWait)).catch(()=>{});await q(db,"SELECT RELEASE_LOCK('release:payroll:1926')").catch(()=>{});}
}
