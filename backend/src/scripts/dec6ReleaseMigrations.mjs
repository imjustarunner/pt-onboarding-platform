import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const definitions=[
  {
    "path": "database/migrations/1936_staff_meeting_invitations_and_finalization.sql",
    "plane": "main",
    "name": "1936_staff_meeting_invitations_and_finalization",
    "sha256": "c6dab7beaebd5ec629fab4c467a00cbf942cc81f26853d678639cc9293a4e697",
    "tables": [
      "meeting_personal_invitation_copies",
      "scheduled_meeting_finalizations"
    ],
    "columns": {},
    "indexes": {},
    "requires": {
      "meeting_email_invitations": [
        "id"
      ],
      "provider_schedule_events": [
        "id"
      ],
      "manual_meeting_logs": [
        "id"
      ]
    },
    "parents": [
      [
        "meeting_email_invitations",
        "id",
        "bigint unsigned"
      ],
      [
        "provider_schedule_events",
        "id",
        "int"
      ],
      [
        "manual_meeting_logs",
        "id",
        "int"
      ]
    ]
  },
  {
    "path": "database/migrations/1937_meeting_notification_attempts.sql",
    "plane": "main",
    "name": "1937_meeting_notification_attempts",
    "sha256": "6b8564e61cd996166d5f71ded07e6ab74d1eee4a3dcb4772e650fa52a3d0887a",
    "tables": [
      "meeting_notification_attempts"
    ],
    "columns": {
      "meeting_change_deliveries": [
        "event_id",
        "communication_id",
        "delivery_status"
      ],
      "meeting_reminder_deliveries": [
        "sms_log_id"
      ]
    },
    "indexes": {
      "meeting_change_deliveries": [
        "ix_meeting_change_history"
      ]
    },
    "requires": {
      "meeting_change_deliveries": [
        "batch_key",
        "snapshot_hash",
        "user_id",
        "created_at"
      ],
      "meeting_reminder_deliveries": [
        "event_id",
        "user_id",
        "reminder_key",
        "start_at",
        "communication_id",
        "delivery_status"
      ]
    },
    "parents": []
  },
  {
    "path": "database/migrations/1936_client_note_record_dates.sql",
    "plane": "main",
    "name": "1936_client_note_record_dates",
    "sha256": "cb2035b1e7b337517e92ba0bad2ef1d48badb1cc954322e7dedd20c34eb8f207",
    "tables": [],
    "columns": {
      "client_notes": [
        "record_date"
      ]
    },
    "indexes": {},
    "requires": {
      "client_notes": [
        "category"
      ]
    },
    "parents": []
  },
  {
    "path": "database/clinical_migrations/048_treatment_plan_publication_history.sql",
    "plane": "clinical",
    "name": "048_treatment_plan_publication_history",
    "sha256": "5b0890cb8d341904c652e0981919cbd6336654eacade19dbc0a36978a133dd92",
    "tables": [],
    "columns": {
      "clinical_treatment_plans": [
        "was_active"
      ]
    },
    "indexes": {},
    "requires": {
      "clinical_treatment_plans": [
        "id",
        "status"
      ]
    },
    "parents": []
  },
  {
    "path": "database/migrations/1938_school_session_attendance.sql",
    "plane": "main",
    "name": "1938_school_session_attendance",
    "sha256": "211b7aece7f61a600d6c2717dfd6b883fe3b1f51942562d93b2e2fa0f2ea5066",
    "tables": [
      "school_session_attendance_events",
      "school_session_provider_notices"
    ],
    "columns": {},
    "indexes": {},
    "requires": {},
    "parents": [],
    "usesDatabaseCharset": true
  }
];
export const digest=value=>createHash('sha256').update(value).digest('hex');
const ensure=(condition,code)=>{if(!condition)throw Object.assign(new Error(code),{code});};
const query=(db,sql,values=[])=>db.query({sql,values,timeout:15000});
const tableNames=d=>[...new Set([...d.tables,...Object.keys(d.columns),...Object.keys(d.indexes)])];
const placeholders=names=>names.map(()=>'?').join(',');
export async function dec6MigrationShape(db,d){
 const names=tableNames(d),marks=placeholders(names);
 const [tables]=await query(db,`SELECT TABLE_NAME name,ENGINE engine,TABLE_COLLATION collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME`,names);
 const [allColumns]=await query(db,`SELECT TABLE_NAME tableName,COLUMN_NAME name,COLUMN_TYPE kind,IS_NULLABLE nullable,COLUMN_DEFAULT defaultValue,EXTRA extra,CHARACTER_SET_NAME charset,COLLATION_NAME collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,ORDINAL_POSITION`,names);
 const [allIndexes]=await query(db,`SELECT TABLE_NAME tableName,INDEX_NAME name,SEQ_IN_INDEX position,COLUMN_NAME columnName,NON_UNIQUE nonUnique FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`,names);
 const [foreignKeys]=d.tables.length?await query(db,`SELECT TABLE_NAME tableName,CONSTRAINT_NAME name,COLUMN_NAME columnName,REFERENCED_TABLE_NAME parentTable,REFERENCED_COLUMN_NAME parentColumn FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${placeholders(d.tables)}) AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME,CONSTRAINT_NAME,ORDINAL_POSITION`,d.tables):[[]];
 const created=tables.filter(t=>d.tables.includes(t.name)).map(t=>{ensure(t.engine==='InnoDB','RELEASE_SCHEMA_ENGINE');return{...t,...(d.usesDatabaseCharset?{collation:'database-default'}:{})};});
 const columns=allColumns.filter(c=>d.tables.includes(c.tableName)||d.columns[c.tableName]?.includes(c.name)).map(c=>({...c,...(d.usesDatabaseCharset&&c.charset?{collation:'database-default'}:{})}));
 const indexes=allIndexes.filter(i=>d.tables.includes(i.tableName)||d.indexes[i.tableName]?.includes(i.name)).map(i=>({...i,position:Number(i.position),nonUnique:Number(i.nonUnique)}));
 return {tables:created,columns,indexes,foreignKeys};
}
async function prerequisites(db,d){
 for(const [table,columns]of Object.entries(d.requires)){
  const [[row]]=await query(db,'SELECT ENGINE engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',[table]);ensure(row?.engine==='InnoDB','RELEASE_SCHEMA_PREREQUISITE_TABLE');
  const [rows]=await query(db,'SELECT COLUMN_NAME name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',[table]);ensure(columns.every(name=>rows.some(r=>r.name===name)),'RELEASE_SCHEMA_PREREQUISITE_COLUMN');
 }
 for(const [table,column,kind]of d.parents){const [[row]]=await query(db,'SELECT COLUMN_TYPE kind FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',[table,column]);ensure(row?.kind===kind,'RELEASE_SCHEMA_FOREIGN_KEY_TYPE');}
}
export async function runDec6Migrations(connections,{mode='verify',sources,manifest={},databases={main:'onboarding_stage',clinical:'onboarding_stage_clinical'},captureManifest=false}={}){
 ensure(['preflight','apply','verify'].includes(mode),'RELEASE_SCHEMA_MODE');
 const native=process.env.NODE_ENV==='test'&&/^codex_dec6_main_[a-z0-9_]+$/.test(databases.main)&&/^codex_dec6_clinical_[a-z0-9_]+$/.test(databases.clinical);
 ensure(native||(databases.main==='onboarding_stage'&&databases.clinical==='onboarding_stage_clinical'),'RELEASE_SCHEMA_DATABASE_SCOPE');
 ensure(!captureManifest||native,'RELEASE_SCHEMA_CAPTURE_FORBIDDEN');
 for(const d of definitions){ensure(typeof sources?.[d.name]==='string'&&digest(sources[d.name])===d.sha256,'RELEASE_SCHEMA_SOURCE_HASH');if(!captureManifest)ensure(manifest[d.name]?.sourceSha256===d.sha256,'RELEASE_SCHEMA_MANIFEST_HASH');}
 const receipt={mode,ready:false,automationActor:'codex-release-coordinator:dec6-migrations',humanApplicationActor:null,migrations:[],oldMigrationsReplayed:false,messagesSent:0,historicalAttendanceRowsAdded:0,appointmentRowsChanged:0,clinicalPublicationFlagsChanged:0};
 let locked=false,transaction=null;
 try{
  const identities=[];
  for(const plane of ['main','clinical']){
   const db=connections[plane];const [[identity]]=await query(db,'SELECT DATABASE() name,VERSION() version,@@server_uuid serverId');ensure(identity.name===databases[plane]&&/^8\.0\./.test(identity.version),'RELEASE_SCHEMA_DATABASE_IDENTITY');identities.push(identity.serverId);
   if(definitions.some(d=>d.plane===plane&&d.usesDatabaseCharset)){const [[charset]]=await query(db,'SELECT DEFAULT_CHARACTER_SET_NAME name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=DATABASE()');ensure(charset?.name==='utf8mb4','RELEASE_SCHEMA_DATABASE_CHARSET');}
   await query(db,mode==='apply'?'SET SESSION TRANSACTION READ WRITE':'SET SESSION TRANSACTION READ ONLY');await query(db,'SET SESSION lock_wait_timeout=8');await query(db,'SET SESSION innodb_lock_wait_timeout=12');
  }
  ensure(identities[0]===identities[1],'RELEASE_SCHEMA_PLANES_DIFFERENT_SERVERS');
  const [[lock]]=await query(connections.main,"SELECT GET_LOCK('codex:dec6:five-migrations',8) held");ensure(Number(lock.held)===1,'RELEASE_SCHEMA_LOCK');locked=true;
  // Check all five exact filenames and schema states before the first DDL.
  for(const d of definitions){
   receipt.currentMigration=d.name;const db=connections[d.plane];await prerequisites(db,d);
   const log=d.plane==='clinical'?'clinical_migrations_log':'migrations_log';
   const [history]=await query(db,`SELECT migration_name,success FROM ${log} WHERE migration_name IN (?,?)`,[d.name,d.name+'.sql']);
   ensure(history.length<=1&&history.every(r=>Number(r.success)===1),'RELEASE_SCHEMA_ORIGINAL_FAILED_HISTORY');
   const shape=await dec6MigrationShape(db,d),present=shape.tables.length+shape.columns.length+shape.indexes.length>0;
   ensure(present===(history.length===1),'RELEASE_SCHEMA_UNRECEIPTED_OR_MISSING');
   if(present){ensure(!!manifest[d.name]?.shape,'RELEASE_SCHEMA_EXPECTED_SHAPE_MISSING');assert.deepEqual(shape,manifest[d.name].shape,'Existing migration shape differs');}
   receipt.migrations.push({name:d.name,path:d.path,plane:d.plane,sourceSha256:d.sha256,alreadyApplied:present,applied:false,ready:present,ledgerName:history[0]?.migration_name||null});
  }
  if(mode==='apply')for(const [index,d]of definitions.entries()){
   const item=receipt.migrations[index];if(item.alreadyApplied)continue;receipt.currentMigration=d.name;const db=connections[d.plane],start=Date.now();
   const statements=sources[d.name].replace(/--[^\n]*/g,'').split(';').map(s=>s.trim()).filter(Boolean);
   for(const sql of statements){
    ensure(/^(CREATE TABLE IF NOT EXISTS|ALTER TABLE|UPDATE clinical_treatment_plans SET was_active=TRUE WHERE status IN)/i.test(sql),'RELEASE_SCHEMA_STATEMENT_SCOPE');
    if(/^UPDATE\b/i.test(sql)){await db.beginTransaction();transaction=db;}
    const [result]=await query(db,sql);
    if(/^UPDATE\b/i.test(sql))receipt.clinicalPublicationFlagsChanged+=Number(result.changedRows??result.affectedRows??0);
   }
   const shape=await dec6MigrationShape(db,d);
   if(captureManifest)manifest[d.name]={sourceSha256:d.sha256,shape};else assert.deepEqual(shape,manifest[d.name].shape,'Applied migration shape differs');
   for(const table of d.tables){const [[count]]=await query(db,`SELECT COUNT(*) total FROM \`${table}\``);ensure(Number(count.total)===0,'RELEASE_SCHEMA_UNEXPECTED_BACKFILL');}
   const log=d.plane==='clinical'?'clinical_migrations_log':'migrations_log';
   await query(db,`INSERT INTO ${log}(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,?)`,[d.name,Date.now()-start,'Codex release coordinator; AGENTS.md standing release authority; exact source sha256 '+d.sha256]);
   if(transaction){await transaction.commit();transaction=null;}
   item.applied=true;item.ready=true;item.ledgerName=d.name;
  }
  delete receipt.currentMigration;receipt.ready=receipt.migrations.every(m=>m.ready);
  if(mode==='verify')ensure(receipt.ready,'RELEASE_SCHEMA_NOT_READY');
  return {receipt,manifest};
 }catch(error){if(transaction)await transaction.rollback().catch(()=>{});error.migrationReceipt=receipt;throw error;}
 finally{if(locked)await query(connections.main,"SELECT RELEASE_LOCK('codex:dec6:five-migrations')").catch(()=>{});}
}
