import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const migration1935Name='1935_h0004_booking_duration';
const digest=value=>createHash('sha256').update(value).digest('hex');
const canonical="UPDATE tenant_services SET default_duration_minutes = 60 WHERE UPPER(TRIM(service_code)) = 'H0004' AND business_type = 'mental_health' AND default_duration_minutes = 15";
export async function runH0004DurationMigration(db,{mode='verify',sql,sourceSha256,expectedDatabase='onboarding_stage'}={}) {
 assert.ok(['preflight','apply','verify'].includes(mode));assert.equal(digest(sql),sourceSha256);
 assert.equal(sql.replace(/--[^\n]*/g,'').replace(/\s+/g,' ').trim().replace(/;$/,''),canonical);
 const q=async(text,values=[])=>{const [rows]=await db.execute({sql:text,values,timeout:12000});return rows;};
 const [[identity]]=await db.query('SELECT DATABASE() name,VERSION() version');assert.equal(identity.name,expectedDatabase);assert.match(identity.version,/^8\./);
 await db.query(mode==='apply'?'SET SESSION TRANSACTION READ WRITE':'SET SESSION TRANSACTION READ ONLY');
 const [{locked}]=await q("SELECT GET_LOCK('codex-release-migration-1935',10) locked");assert.equal(Number(locked),1);
 let transaction=false;
 try {
  const engines=await q("SELECT TABLE_NAME name,ENGINE engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('tenant_services','migrations_log')");assert.equal(engines.length,2);assert.ok(engines.every(t=>t.engine==='InnoDB'));
  if(mode==='apply'){await db.beginTransaction();transaction=true;}
  const history=await q("SELECT migration_name,success FROM migrations_log WHERE migration_name LIKE '1935%'");
  assert.ok(history.length===0 || (history.length===1&&history[0].migration_name===migration1935Name&&Number(history[0].success)===1),'Review existing1935 history; do not overwrite or replay');
  const columns=await q("SELECT COLUMN_NAME name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tenant_services' AND (COLUMN_NAME IN ('id','service_code','business_type','default_duration_minutes') OR COLUMN_NAME REGEXP 'unit|payroll|billing|rate|price') ORDER BY ORDINAL_POSITION");
  assert.ok(columns.every(c=>/^[A-Za-z0-9_]+$/.test(c.name)));assert.ok(['id','service_code','business_type','default_duration_minutes'].every(n=>columns.some(c=>c.name===n)));
  const selected=columns.map(c=>'`'+c.name+'`').join(',');
  const select=()=>q(`SELECT ${selected} FROM tenant_services WHERE UPPER(TRIM(service_code))='H0004' AND business_type='mental_health' ORDER BY id${transaction?' FOR UPDATE':''}`);
  const before=await select();assert.ok(before.length<=2000);const candidates=before.filter(row=>Number(row.default_duration_minutes)===15);
  const pricing=rows=>digest(JSON.stringify(rows.map(({default_duration_minutes,...rest})=>rest)));
  const proof={name:migration1935Name,mode,sourceSha256,ready:false,alreadyApplied:history.length===1,applied:false,oldMigrationsReplayed:false,targetCatalogRows:before.length,legacy15MinuteDefaults:candidates.length,changedDefaults:0,nonDurationColumns:columns.map(c=>c.name).filter(n=>n!=='default_duration_minutes'),beforePricingAndUnitsSha256:pricing(before),appointmentRecordsReadOrChanged:0,clinicalRecordsReadOrChanged:0};
  if(history.length){assert.equal(candidates.length,0,'Applied1935 has legacy defaults; review rather than replay');proof.ready=true;}
  else if(mode==='apply'){
   const [updated]=await db.query(sql);assert.equal(updated.affectedRows,candidates.length);
   const after=await select();assert.equal(after.length,before.length);assert.equal(pricing(after),pricing(before));
   for(let i=0;i<before.length;i++){assert.equal(after[i].id,before[i].id);assert.equal(Number(after[i].default_duration_minutes),Number(before[i].default_duration_minutes)===15?60:Number(before[i].default_duration_minutes));}
   await q('INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,0,1,?)',[migration1935Name,'Codex release coordinator; standing release authorization; catalog duration only; source sha256 '+sourceSha256]);
   await db.commit();transaction=false;proof.applied=true;proof.ready=true;proof.changedDefaults=candidates.length;proof.afterPricingAndUnitsSha256=pricing(after);
  }else if(mode==='verify'){assert.fail('Migration1935 is not recorded as applied');}
  if(transaction){await db.commit();transaction=false;}
  return proof;
 } catch(error){if(transaction)await db.rollback();throw error;}
 finally {await q("SELECT RELEASE_LOCK('codex-release-migration-1935') released");}
}
