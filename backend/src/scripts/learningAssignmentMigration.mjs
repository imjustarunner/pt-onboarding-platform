import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
export const migrationName = '1930_learning_assignment_management';
export const sourceSha256 = '1d46de6274415b0b71d9216fd7274a60a3e6f0d309f11ff1a320b0d7adcf3ef7';
export const targetColumns = ['unassigned_at','unassigned_by_user_id','assignment_email_status'];
export const columnsSql = `ALTER TABLE company_document_learning ADD COLUMN unassigned_at DATETIME(3) NULL, ADD COLUMN unassigned_by_user_id INT NULL, ADD COLUMN assignment_email_status ENUM('queued','sending','sent','pending','failed','cancelled') NULL, ALGORITHM=INSTANT`;
export const indexSql = `ALTER TABLE company_document_learning ADD INDEX document_learning_assignment_email (assignment_email_status, id), ALGORITHM=INPLACE, LOCK=NONE`;
export const sha256 = value => createHash('sha256').update(value).digest('hex');
const q=(db,sql,values=[])=>db.query({sql,values,timeout:15000});
async function shape(db){
 const [columns]=await q(db,"SELECT COLUMN_NAME name,COLUMN_TYPE kind,IS_NULLABLE nullable,COLUMN_DEFAULT defaultValue,DATETIME_PRECISION datePrecision,EXTRA extra FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_document_learning' ORDER BY ORDINAL_POSITION");
 const [indexes]=await q(db,"SELECT INDEX_NAME name,SEQ_IN_INDEX position,COLUMN_NAME columnName,NON_UNIQUE nonUnique FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_document_learning' ORDER BY INDEX_NAME,SEQ_IN_INDEX");
 return {columns,indexes};
}
function assertTarget(s){
 const c=s.columns.filter(x=>targetColumns.includes(x.name));assert.deepEqual(c.map(x=>x.name),targetColumns);
 for(const x of c){assert.equal(x.nullable,'YES');assert.equal(x.defaultValue,null);}
 assert.equal(c[0].kind,'datetime(3)');assert.match(c[1].kind,/^int(?:\(11\))?$/);assert.equal(c[2].kind,"enum('queued','sending','sent','pending','failed','cancelled')");
 assert.deepEqual(s.indexes.filter(x=>x.name==='document_learning_assignment_email').map(x=>[Number(x.position),x.columnName,Number(x.nonUnique)]),[[1,'assignment_email_status',1],[2,'id',1]]);
}
export async function runLearningAssignmentMigration(db,{mode='verify',expectedDatabase='onboarding_stage',sourceHash=sourceSha256}={}){
 assert.equal(sourceHash,sourceSha256);assert.ok(['verify','apply'].includes(mode));
 const result={migrationName,sourceSha256,executionSqlSha256:[sha256(columnsSql),sha256(indexSql)],mode,ready:false,applied:false,oldMigrationsReplayed:false,backfillRowsWritten:0,realEmailsSent:0};
 const [[who]]=await q(db,'SELECT DATABASE() db,CURRENT_USER() actor,VERSION() version,@@lock_wait_timeout waitTimeout');assert.equal(who.db,expectedDatabase);assert.match(who.version,/^8\./);Object.assign(result,{database:who.db,databaseIdentitySha256:sha256(who.actor),mysqlVersion:who.version});
 const [[lock]]=await q(db,"SELECT GET_LOCK('release:learning-assignment:1930',8) held");assert.equal(Number(lock.held),1);
 try{
  const before=await shape(db);result.beforeShape=before;assert.ok(['id','agency_id','user_id','document_key','status','definition_json','started_at'].every(n=>before.columns.some(c=>c.name===n)));
  const [history]=await q(db,"SELECT migration_name,success FROM migrations_log WHERE LEFT(migration_name,5)='1930_' ORDER BY id");
  assert.ok(history.length<=1&&history.every(h=>h.migration_name===migrationName&&Number(h.success)===1),'Original failed/conflicting migration evidence requires review');
  if(history.length){assertTarget(before);return {...result,ready:true,alreadyApplied:true};}
  assert.equal(before.columns.filter(c=>targetColumns.includes(c.name)).length,0,'Unreceipted/partial columns require review; never replay');assert.equal(before.indexes.some(i=>i.name==='document_learning_assignment_email'),false,'Unreceipted index requires review');
  const [[count]]=await q(db,'SELECT COUNT(*) n FROM company_document_learning');result.beforeRows=Number(count.n);if(mode==='verify')return result;assert.ok(result.beforeRows<=100000,'Online schema size requires review');
  const [[size]]=await q(db,"SELECT COALESCE(DATA_LENGTH,0)+COALESCE(INDEX_LENGTH,0) bytes FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_document_learning'");result.beforeBytes=Number(size.bytes);assert.ok(result.beforeBytes<=64*1024*1024,'Online schema byte size requires review');
  await q(db,'SET SESSION lock_wait_timeout=8');const started=Date.now();
  // Add nullable columns without copying data; build the index online separately.
  await q(db,columnsSql);result.columnsApplied=true;await q(db,indexSql);result.indexApplied=true;
  const after=await shape(db);assertTarget(after);assert.deepEqual(after.columns.filter(c=>!targetColumns.includes(c.name)),before.columns);assert.deepEqual(after.indexes.filter(i=>i.name!=='document_learning_assignment_email'),before.indexes);
  const [[state]]=await q(db,'SELECT COUNT(*) n,SUM(unassigned_at IS NOT NULL OR unassigned_by_user_id IS NOT NULL OR assignment_email_status IS NOT NULL) populated FROM company_document_learning');result.afterRows=Number(state.n);result.preexistingRowsWithNewState=Number(state.populated)||0;assert.equal(result.preexistingRowsWithNewState,0,'Historical state must not be backfilled');
  await q(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,NULL)',[migrationName,Date.now()-started]);return {...result,ready:true,applied:true,afterShape:after};
 }catch(error){error.migrationReceipt=result;throw error;}
 finally{await q(db,'SET SESSION lock_wait_timeout='+Number(who.waitTimeout)).catch(()=>{});await q(db,"SELECT RELEASE_LOCK('release:learning-assignment:1930')").catch(()=>{});}
}
