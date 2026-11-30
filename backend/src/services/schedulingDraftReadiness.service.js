import pool from '../config/database.js';
import {isChatEncryptionConfigured} from './chatEncryption.service.js';
export const schedulingDraftMigration='1903_scheduling_work_drafts';

function schemaValid(columns,primary,tables){
 const c=Object.fromEntries(columns.map(row=>[row.name,row]));
 return tables.length===1&&tables[0].engine==='InnoDB'&&columns.length===7
  &&['actor_user_id','agency_id','provider_user_id','revision'].every(name=>c[name]?.dataType==='int'&&c[name]?.nullable==='NO')
  &&c.revision.columnType.includes('unsigned')&&String(c.revision.defaultValue)==='0'
  &&c.tool?.dataType==='varchar'&&Number(c.tool.maxLength)===16&&c.tool.nullable==='NO'
  &&c.payload_json?.dataType==='json'&&c.payload_json.nullable==='YES'
  &&c.updated_at?.dataType==='timestamp'&&c.updated_at.nullable==='NO'
  &&/^current_timestamp/i.test(c.updated_at.defaultValue||'')&&/on update current_timestamp/i.test(c.updated_at.extra||'')
  &&primary.map(row=>row.name).join(',')==='actor_user_id,agency_id,provider_user_id,tool';
}
export function createSchedulingDraftReadiness({db=pool,configured=isChatEncryptionConfigured,cacheMs=60000,timeoutMs=2000}={}){
 let tableReady=false,expires=0,inflight=null;
 async function inspect(){
  const [[columns],[primary],[tables]]=await Promise.all([
   db.execute(`SELECT COLUMN_NAME AS name,DATA_TYPE AS dataType,COLUMN_TYPE AS columnType,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS defaultValue,CHARACTER_MAXIMUM_LENGTH AS maxLength,EXTRA AS extra FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='scheduling_work_drafts' ORDER BY ORDINAL_POSITION`),
   db.execute(`SELECT COLUMN_NAME AS name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='scheduling_work_drafts' AND index_name='PRIMARY' ORDER BY SEQ_IN_INDEX`),
   db.execute(`SELECT ENGINE AS engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='scheduling_work_drafts'`)
  ]);return schemaValid(columns,primary,tables);
 }
 return async()=>{
  if(Date.now()>=expires&&!inflight){
   let timer;
   inflight=Promise.race([inspect(),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);timer.unref?.();})])
    .catch(()=>false).then(valid=>{tableReady=valid;expires=Date.now()+cacheMs;})
    .finally(()=>{clearTimeout(timer);inflight=null;});
  }
  if(inflight)await inflight;
  let encryptionReady=false;try{encryptionReady=configured()===true;}catch{/* Return only non-secret readiness. */}
  return {migration:schedulingDraftMigration,tableReady,encryptionReady,ready:tableReady&&encryptionReady};
 };
}
export const schedulingDraftStorageReadiness=createSchedulingDraftReadiness();
