import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const digest=value=>createHash('sha256').update(value).digest('hex');
const tableNames=d=>[...new Set([...d.tables,...Object.keys(d.columns),...Object.keys(d.indexes)])];
const placeholders=names=>names.map(()=>'?').join(',');
async function dec6MigrationShape(db,d){
 const names=tableNames(d),marks=placeholders(names);
 const [tables]=await query(db,`SELECT TABLE_NAME name,ENGINE engine,TABLE_COLLATION collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME`,names);
 const [allColumns]=await query(db,`SELECT TABLE_NAME tableName,COLUMN_NAME name,COLUMN_TYPE kind,IS_NULLABLE nullable,COLUMN_DEFAULT defaultValue,EXTRA extra,CHARACTER_SET_NAME charset,COLLATION_NAME collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,ORDINAL_POSITION`,names);
 const [allIndexes]=await query(db,`SELECT TABLE_NAME tableName,INDEX_NAME name,SEQ_IN_INDEX position,COLUMN_NAME columnName,NON_UNIQUE nonUnique FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`,names);
 const [foreignKeys]=d.tables.length?await query(db,`SELECT TABLE_NAME tableName,CONSTRAINT_NAME name,COLUMN_NAME columnName,REFERENCED_TABLE_NAME parentTable,REFERENCED_COLUMN_NAME parentColumn FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${placeholders(d.tables)}) AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME,CONSTRAINT_NAME,ORDINAL_POSITION`,d.tables):[[]];
 const created=tables.filter(t=>d.tables.includes(t.name)).map(t=>{ensure(t.engine==='InnoDB','RELEASE_SCHEMA_ENGINE');return{...t,...(d.usesDatabaseCharset?{collation:'database-default'}:{})};});
 const columns=allColumns.filter(c=>d.tables.includes(c.tableName)||d.columns[c.tableName]?.includes(c.name)).map(c=>({...c,...(d.usesDatabaseCharset&&c.charset==='utf8mb4'?{collation:'database-default'}:{})}));
 const indexes=allIndexes.filter(i=>d.tables.includes(i.tableName)||d.indexes[i.tableName]?.includes(i.name)).map(i=>({...i,position:Number(i.position),nonUnique:Number(i.nonUnique)}));
 return {tables:created,columns,indexes,foreignKeys};
}
export const definitions=[
  {
    "path": "database/migrations/1940_conversa_send_intents.sql",
    "plane": "main",
    "name": "1940_conversa_send_intents",
    "usesDatabaseCharset": true,
    "sha256": "daaeeebab24d986ad857805213cb6fd0d460f21137834e4dd558d1ca9369f81a",
    "tables": [
      "conversa_send_intents"
    ],
    "columns": {},
    "indexes": {},
    "requires": {
      "message_logs": [
        "id",
        "delivery_status",
        "metadata",
        "twilio_message_sid",
        "sms_thread_key"
      ],
      "hub_message_queue": [
        "id"
      ],
      "communication_private_chat_objects": [
        "object_key"
      ]
    }
  },
  {
    "path": "database/clinical_migrations/049_diagnosis_recorded_at.sql",
    "plane": "clinical",
    "name": "049_diagnosis_recorded_at",
    "sha256": "ae61b0c043b0d9f76f4fdd4f4c3c4649846ae7d437f659957103cd6de16e9821",
    "tables": [],
    "columns": {
      "clinical_client_context": [
        "diagnoses_recorded_at"
      ]
    },
    "indexes": {},
    "requires": {
      "clinical_client_context": [
        "agency_id",
        "client_id",
        "updated_at",
        "diagnoses_explicitly_set"
      ],
      "clinical_diagnoses": [
        "agency_id",
        "client_id",
        "is_active"
      ]
    }
  }
];
const ensure=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const query=(db,sql,values=[])=>db.query({sql,values,timeout:15000});
export async function runConversaClinicalMigrations(connections,{mode='verify',sources,manifest={},databases={main:'onboarding_stage',clinical:'onboarding_stage_clinical'},captureManifest=false}={}){
 ensure(['preflight','apply','verify'].includes(mode),'COORDINATED_SCHEMA_MODE');
 const native=process.env.NODE_ENV==='test'&&/^codex_dec6_main_[a-z0-9_]+$/.test(databases.main)&&/^codex_dec6_clinical_[a-z0-9_]+$/.test(databases.clinical);
 ensure(native||(databases.main==='onboarding_stage'&&databases.clinical==='onboarding_stage_clinical'),'COORDINATED_SCHEMA_SCOPE');ensure(!captureManifest||native,'COORDINATED_SCHEMA_CAPTURE');
 for(const d of definitions){ensure(digest(sources?.[d.name]||'')===d.sha256,'COORDINATED_SCHEMA_SOURCE_HASH');if(!captureManifest)ensure(manifest[d.name]?.sourceSha256===d.sha256,'COORDINATED_SCHEMA_MANIFEST_HASH');}
 const receipt={mode,ready:false,automationActor:'codex-release-coordinator:conversa0203-clinical049',humanApplicationActor:null,migrations:[],oldMigrationsReplayed:false,migration1941Applied:false,projectionWorkerRequired:false,messagesSent:0,clinicalChronologyBackfillRows:0};let locked=false,transaction=null;
 try{
  const identities=[];
  for(const plane of ['main','clinical']){const db=connections[plane];const [[id]]=await query(db,'SELECT DATABASE() name,VERSION() version,@@server_uuid serverId');ensure(id.name===databases[plane]&&/^8[.]0[.]/.test(id.version),'COORDINATED_SCHEMA_IDENTITY');identities.push(id.serverId);await query(db,mode==='apply'?'SET SESSION TRANSACTION READ WRITE':'SET SESSION TRANSACTION READ ONLY');await query(db,'SET SESSION lock_wait_timeout=8');await query(db,'SET SESSION innodb_lock_wait_timeout=12');}
  ensure(identities[0]===identities[1],'COORDINATED_SCHEMA_SERVER');
  const [[lock]]=await query(connections.main,"SELECT GET_LOCK('codex:conversa0203:clinical049',8) held");ensure(Number(lock.held)===1,'COORDINATED_SCHEMA_LOCK');locked=true;
  const [deferred]=await query(connections.main,"SELECT migration_name FROM migrations_log WHERE migration_name REGEXP '^1941_'");ensure(deferred.length===0,'COORDINATED_1941_UNEXPECTED_LEDGER');
  const [[capture]]=await query(connections.main,"SELECT COUNT(*) total FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='conversa_ticket_projection_work'");ensure(Number(capture.total)===0,'COORDINATED_1941_UNEXPECTED_CAPTURE');
  const [[triggers]]=await query(connections.main,"SELECT COUNT(*) total FROM information_schema.triggers WHERE trigger_schema=DATABASE() AND trigger_name REGEXP '^conversa_projection_'");ensure(Number(triggers.total)===0,'COORDINATED_1941_UNEXPECTED_TRIGGER');
  for(const d of definitions){receipt.currentMigration=d.name;const db=connections[d.plane];for(const [table,columns]of Object.entries(d.requires)){const [rows]=await query(db,'SELECT COLUMN_NAME name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=?',[table]);ensure(columns.every(c=>rows.some(r=>r.name===c)),'COORDINATED_SCHEMA_PREREQUISITE');}
   const log=d.plane==='main'?'migrations_log':'clinical_migrations_log';
   const [history]=await query(db,`SELECT migration_name,success FROM ${log} WHERE migration_name REGEXP ?`,['^'+d.name.split('_')[0]+'_' ]);
   ensure(history.length<=1&&history.every(r=>[d.name,d.name+'.sql'].includes(r.migration_name)&&Number(r.success)===1),'COORDINATED_SCHEMA_LEDGER_CONFLICT');
   const shape=await dec6MigrationShape(db,d),present=shape.tables.length+shape.columns.length+shape.indexes.length>0;ensure(present===(history.length===1),'COORDINATED_SCHEMA_UNRECEIPTED');if(present)assert.deepEqual(shape,manifest[d.name]?.shape,'Existing migration shape differs');
   receipt.migrations.push({name:d.name,path:d.path,plane:d.plane,sourceSha256:d.sha256,alreadyApplied:present,applied:false,ready:present,ledgerName:history[0]?.migration_name||null});
  }
  if(mode==='apply')for(const [i,d]of definitions.entries()){const item=receipt.migrations[i];if(item.alreadyApplied)continue;receipt.currentMigration=d.name;const db=connections[d.plane],start=Date.now();const statements=sources[d.name].replace(/--[^\n]*/g,'').split(';').map(s=>s.trim()).filter(Boolean);
   for(const sql of statements){if(/^UPDATE /i.test(sql)){ensure(d.plane==='clinical'&&d.name==='049_diagnosis_recorded_at','COORDINATED_BACKFILL_SCOPE');await db.beginTransaction();transaction=db;}const [result]=await query(db,sql);if(/^UPDATE /i.test(sql))receipt.clinicalChronologyBackfillRows+=Number(result.changedRows??result.affectedRows??0);}
   const shape=await dec6MigrationShape(db,d);if(captureManifest)manifest[d.name]={sourceSha256:d.sha256,shape};else assert.deepEqual(shape,manifest[d.name].shape,'Applied migration shape differs');
   if(d.plane==='main'){const [[count]]=await query(db,'SELECT COUNT(*) total FROM conversa_send_intents');ensure(Number(count.total)===0,'COORDINATED_SEND_INTENTS_BACKFILL');}
   const log=d.plane==='main'?'migrations_log':'clinical_migrations_log';await query(db,`INSERT INTO ${log}(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,?)`,[d.name,Date.now()-start,'Codex release coordinator; owner standing authorization; source sha256 '+d.sha256]);if(transaction){await transaction.commit();transaction=null;}Object.assign(item,{applied:true,ready:true,ledgerName:d.name});
  }
  delete receipt.currentMigration;receipt.ready=receipt.migrations.every(m=>m.ready);if(mode==='verify')ensure(receipt.ready,'COORDINATED_SCHEMA_NOT_READY');return {receipt,manifest};
 }catch(error){if(transaction)await transaction.rollback().catch(()=>{});error.migrationReceipt=receipt;throw error;}
 finally{if(locked)await query(connections.main,"SELECT RELEASE_LOCK('codex:conversa0203:clinical049')").catch(()=>{});}
}
