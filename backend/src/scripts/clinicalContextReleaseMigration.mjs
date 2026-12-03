import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export const hash=x=>createHash('sha256').update(x).digest('hex');
export const definitions=[
 {name:'045_current_clinical_context',sha:'f8ae82a516d125e7c473d4c25a00e14ac97e43089cb36253228ad69f5be037ec',tables:['clinical_client_context'],triggers:[]},
 {name:'046_intake_section_amendments',sha:'538a4b5735a8dd64e30c91a15e8a3bcb9adc49e4a32f257b7e705aca761ba75d',tables:['clinical_intake_amendment_heads','clinical_intake_amendments','clinical_intake_amendment_approvals'],triggers:['clinical_intake_amendments_no_update','clinical_intake_amendments_no_delete','clinical_intake_amendment_approvals_no_update','clinical_intake_amendment_approvals_no_delete']}
];
export const source=d=>{const sql=readFileSync(new URL('../../../database/clinical_migrations/'+d.name+'.sql',import.meta.url),'utf8');assert.equal(hash(sql),d.sha);return sql;};
export const q=(db,sql,values=[])=>db.query({sql,values,timeout:15000});
export async function snapshot(db,d){
 const marks=d.tables.map(()=>'?').join(',');
 const [tables]=await q(db,`SELECT TABLE_NAME AS name,ENGINE AS engine,TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME`,d.tables);
 const [columns]=await q(db,`SELECT TABLE_NAME AS tableName,COLUMN_NAME AS name,ORDINAL_POSITION AS position,COLUMN_TYPE AS kind,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS value,EXTRA AS extra,CHARACTER_SET_NAME AS charset FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,ORDINAL_POSITION`,d.tables);
 const [indexes]=await q(db,`SELECT TABLE_NAME AS tableName,INDEX_NAME AS name,SEQ_IN_INDEX AS position,COLUMN_NAME AS columnName,NON_UNIQUE AS nonUnique FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`,d.tables);
 const [triggers]=d.triggers.length?await q(db,`SELECT TRIGGER_NAME AS name,EVENT_MANIPULATION AS event,ACTION_TIMING AS timing,EVENT_OBJECT_TABLE AS tableName,ACTION_STATEMENT AS body FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME IN (${d.triggers.map(()=>'?').join(',')}) ORDER BY TRIGGER_NAME`,d.triggers):[[]];
 return {tables:tables.map(t=>{assert.equal(t.engine,'InnoDB');if(d.name.startsWith('046_')){assert.match(t.collation,/^utf8mb4_/);t.collation='utf8mb4-default';}return {...t};}),columns:columns.map(c=>({...c,position:Number(c.position)})),indexes:indexes.map(i=>({...i,position:Number(i.position),nonUnique:Number(i.nonUnique)})),triggers:triggers.map(t=>({...t}))};
}
export async function runClinicalContextMigrations(db,{mode='verify',manifest,database='onboarding_stage_clinical'}={}){
 assert.ok(['verify','apply'].includes(mode));if(database!=='onboarding_stage_clinical')assert.ok(process.env.NODE_ENV==='test'&&/^clinical_context_guard_[a-z0-9_]+$/.test(database));
 const [[identity]]=await q(db,'SELECT DATABASE() AS db,VERSION() AS version,@@SESSION.lock_wait_timeout AS originalWait');assert.equal(identity.db,database);assert.match(identity.version,/^8\.0\.44/);
 const [[lock]]=await q(db,"SELECT GET_LOCK('release:clinical-context:045-046',8) AS held");assert.equal(Number(lock.held),1);
 const receipt={mode,database,mysqlVersion:identity.version,migrations:[],ready:false,backfillRowsWritten:0};
 try{
  // Preflight BOTH migrations before any DDL. Never replay immutable triggers or overwrite failed history.
  for(const d of definitions){
   source(d);assert.equal(manifest[d.name].sourceSha256,d.sha);
   const [history]=await q(db,'SELECT migration_name,success FROM clinical_migrations_log WHERE LEFT(migration_name,4)=?',[d.name.slice(0,4)]);
   assert.ok(history.length<=1&&history.every(r=>r.migration_name===d.name&&Number(r.success)===1),'Original failed/conflicting migration evidence requires review');
   const shape=await snapshot(db,d),present=shape.tables.length+shape.triggers.length>0;
   if(present)assert.deepEqual(shape,manifest[d.name].shape,'Partial or different schema requires original attempt review');
   assert.equal(present,history.length===1,'Unreceipted schema must not be replayed or silently adopted');
   receipt.migrations.push({name:d.name,sourceSha256:d.sha,alreadyApplied:present,applied:false,ready:present});
  }
  if(mode==='apply')for(let index=0;index<definitions.length;index++){
   const d=definitions[index],item=receipt.migrations[index];if(item.alreadyApplied)continue;
   const start=Date.now();await q(db,'SET SESSION lock_wait_timeout=10');
   for(const statement of source(d).split(';').filter(s=>s.trim()))await q(db,statement);
   assert.deepEqual(await snapshot(db,d),manifest[d.name].shape);
   await q(db,'INSERT INTO clinical_migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,NULL)',[d.name,Date.now()-start]);item.applied=true;item.ready=true;
  }
  receipt.ready=receipt.migrations.every(r=>r.ready);return receipt;
 }catch(error){error.migrationReceipt=receipt;throw error;}
 finally{await q(db,'SET SESSION lock_wait_timeout='+Number(identity.originalWait)).catch(()=>{});await q(db,"SELECT RELEASE_LOCK('release:clinical-context:045-046')").catch(()=>{});}
}
