import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {migrationSources} from './coordinatedDec5MigrationSources.mjs';
export const sha256=value=>createHash('sha256').update(value).digest('hex');
const q=(db,sql,values=[])=>db.query({sql,values,timeout:15000});
const targets={
 '1931_people_followup_decisions':['hiring_followup_cases','hiring_followup_events','hiring_followup_drafts'],
 '1932_collective_contact_referrals':['collective_contact_referrals','collective_contact_referral_events']
};
async function shape(db,tables){
 const marks=tables.map(()=>'?').join(',');
 const [columns]=await q(db,`SELECT TABLE_NAME tableName,COLUMN_NAME name,COLUMN_TYPE kind,IS_NULLABLE nullable,COLUMN_DEFAULT defaultValue,EXTRA extra FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,ORDINAL_POSITION`,tables);
 const [indexes]=await q(db,`SELECT TABLE_NAME tableName,INDEX_NAME name,SEQ_IN_INDEX position,COLUMN_NAME columnName,NON_UNIQUE nonUnique FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${marks}) ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX`,tables);
 return {columns,indexes};
}
async function bridgeRows(db){
 const [rows]=await q(db,"SELECT l.public_key,l.organization_id,l.language_code,l.is_active,l.inherits_office_master,l.master_channel FROM intake_links l JOIN agencies a ON a.id=l.organization_id WHERE LOWER(a.slug) IN ('nlu','nextlevelup','nextleveluplcc') AND l.public_key=CONCAT('office-intake-bridge-',a.id,'-',l.language_code) ORDER BY l.organization_id,l.language_code");return rows;
}
async function assertApplied(db,name){
 if(targets[name]){
  const s=await shape(db,targets[name]);
  for(const table of targets[name]){assert.ok(s.columns.some(c=>c.tableName===table),'Missing receipted table');assert.ok(s.indexes.some(i=>i.tableName===table&&i.name==='PRIMARY'),'Missing primary key');}
  return {shape:s};
 }
 if(name==='1933_schedule_display_preferences_audit'){
  const [[c]]=await q(db,"SELECT COLUMN_TYPE kind,IS_NULLABLE nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_audit_log' AND COLUMN_NAME='action_type'");assert.ok(c?.kind.includes("'schedule_display_preferences_updated'"));assert.equal(c.nullable,'NO');return {auditEnumSha256:sha256(c.kind)};
 }
 const rows=await bridgeRows(db);assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.language_code),['en','es']);for(const row of rows){assert.ok([0,1].includes(Number(row.is_active)));assert.equal(Number(row.inherits_office_master),1);assert.equal(row.master_channel,'bridge');if(row.language_code==='en')assert.equal(Number(row.is_active),1);if(Number(row.is_active)===1){const [[published]]=await q(db,'SELECT COUNT(*) n FROM agency_office_intake_masters m JOIN intake_links l ON l.id=m.published_intake_link_id AND l.organization_id=m.agency_id AND l.is_active=1 WHERE m.agency_id=? AND m.language_code=?',[row.organization_id,row.language_code]);assert.equal(Number(published.n),1,'Active bridge requires a published master in the same language');}}return {bridgeLinks:rows};
}
export async function runCoordinatedDec5Migration(db,{mode='verify',expectedDatabase='onboarding_stage'}={}){
 assert.ok(['preflight','verify','apply'].includes(mode));
 const result={mode,ready:false,applied:[],alreadyApplied:[],migrations:[],oldMigrationsReplayed:false,applicationIdentityUsed:false,realEmailsSent:0};
 const [[who]]=await q(db,'SELECT DATABASE() db,CURRENT_USER() actor,VERSION() version');assert.equal(who.db,expectedDatabase);assert.match(who.version,/^8\./);result.database=who.db;result.databaseIdentitySha256=sha256(who.actor);result.mysqlVersion=who.version;
 let held=false;
 try{
  if(mode==='apply'){const [[lock]]=await q(db,"SELECT GET_LOCK('release:coordinated-dec5:1931-1934',8) held");assert.equal(Number(lock.held),1);held=true;await q(db,'SET SESSION lock_wait_timeout=8');}
  for(const item of migrationSources){
   assert.equal(sha256(item.sql),item.sha256,'Exact handed-off SQL hash must match');
   const prefix=item.name.slice(0,5);const [history]=await q(db,'SELECT migration_name,success FROM migrations_log WHERE LEFT(migration_name,5)=? ORDER BY id',[prefix]);
   assert.ok(history.length<=1&&history.every(h=>h.migration_name===item.name&&Number(h.success)===1),'Preserve failed/conflicting migration evidence; manual review required');
   const record={name:item.name,sourceSha256:item.sha256};result.migrations.push(record);
   if(history.length){record.verification=await assertApplied(db,item.name);result.alreadyApplied.push(item.name);continue;}
   if(targets[item.name]){
    const before=await shape(db,targets[item.name]);assert.equal(before.columns.length,0,'Unreceipted or partial tables must not be replayed');
   }else if(item.name==='1933_schedule_display_preferences_audit'){
    const [[c]]=await q(db,"SELECT COLUMN_TYPE kind,IS_NULLABLE nullable,COLUMN_DEFAULT defaultValue,EXTRA extra,COLUMN_COMMENT commentText FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_audit_log' AND COLUMN_NAME='action_type'");
    assert.ok(c?.kind.startsWith('enum('));assert.ok(!c.kind.includes("'schedule_display_preferences_updated'"),'Unreceipted audit schema requires review');assert.equal(c.nullable,'NO');assert.equal(c.defaultValue,null);assert.equal(c.extra,'');assert.equal(c.commentText,'');
    assert.ok((c.kind.match(/','/g)||[]).length+1<255,'Do not change enum storage width');record.auditEnumBefore=c.kind;
   }else{
    assert.equal((await bridgeRows(db)).length,0,'Unreceipted bridge links require review');
    const [agencies]=await q(db,"SELECT id FROM agencies WHERE LOWER(slug) IN ('nlu','nextlevelup','nextleveluplcc') AND is_active=1 AND is_archived=0");assert.equal(agencies.length,1,'Exactly one active NLU tenant required');
    record.agencyId=agencies[0].id;
   }
   if(mode!=='apply'){record.pending=true;continue;}
   const started=Date.now();
   if(item.name==='1933_schedule_display_preferences_audit'){
    // Append the enum value with unchanged storage width and explicitly forbid table copying or blocking writes.
    const kind=record.auditEnumBefore.slice(0,-1)+",'schedule_display_preferences_updated')";
    const sql='ALTER TABLE admin_audit_log MODIFY COLUMN action_type '+kind+' NOT NULL, ALGORITHM=INPLACE, LOCK=NONE';record.executionSqlSha256=sha256(sql);await q(db,sql);
   }else{
    const statements=item.sql.replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
    if(item.name==='1934_nlu_bridge_enrollment')await db.beginTransaction();
    try{for(const sql of statements)await q(db,sql);if(item.name==='1934_nlu_bridge_enrollment'){const verified=await assertApplied(db,item.name);record.verification=verified;await q(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,NULL)',[item.name,Date.now()-started]);await db.commit();result.applied.push(item.name);continue;}}
    catch(error){if(item.name==='1934_nlu_bridge_enrollment')await db.rollback();throw error;}
   }
   record.verification=await assertApplied(db,item.name);
   await q(db,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,NULL)',[item.name,Date.now()-started]);result.applied.push(item.name);
  }
  result.ready=!result.migrations.some(m=>m.pending);return result;
 }catch(error){error.migrationReceipt=result;throw error;}
 finally{if(held)await q(db,"SELECT RELEASE_LOCK('release:coordinated-dec5:1931-1934')").catch(()=>{});}
}
