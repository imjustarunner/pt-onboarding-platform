import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const q=(db,sql,values=[])=>db.query({sql,values,timeout:12000});
const mainName='1913_secure_referral_consent',clinicalNames=['040_single_active_treatment_plan','043_provider_treatment_plan_assignments'];
export async function applyProviderReferralMigrations(main,clinical,{mode='verify'}={}){
 assert.ok(['verify','apply'].includes(mode));const proofs=[];
 const [[lock]]=await q(main,"SELECT GET_LOCK('release:provider-referrals:1913-040-043',8) AS held");assert.equal(Number(lock.held),1);
 const definitions=[{db:main,name:mainName,ledger:'migrations_log',folder:'migrations'},...clinicalNames.map(name=>({db:clinical,name,ledger:'clinical_migrations_log',folder:'clinical_migrations'}))];
 async function present({db,name}){
  if(name===clinicalNames[0])return null; // Data migration readiness is determined only by its original ledger.
  const tables=name===mainName?['referral_directory_entries','secure_referral_requests','secure_referral_events']:['clinical_provider_treatment_plan_assignments'];
  const [cols]=await q(db,'SELECT TABLE_NAME AS t,COLUMN_NAME AS c,DATA_TYPE AS kind FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('+tables.map(()=>'?').join(',')+')',tables);
  if(name===mainName){
   const listing=cols.some(c=>c.t==='referral_directory_entries'&&c.c==='is_public_listing'),requests=cols.filter(c=>c.t==='secure_referral_requests'),events=cols.filter(c=>c.t==='secure_referral_events');
   if(!listing&&!requests.length&&!events.length)return false;
   assert.ok(listing&&requests.length===17&&events.length===7,'Partial or different referral schema requires review');
   assert.ok(requests.some(c=>c.c==='payload_encrypted'&&c.kind==='longblob')&&requests.some(c=>c.c==='encryption_metadata'&&c.kind==='json')&&events.some(c=>c.c==='actor_user_id'),'Encrypted schema or automation attribution differs');
  }else{
   if(!cols.length)return false;assert.equal(cols.length,9,'Provider assignment schema differs');
   for(const c of ['agency_id','client_id','provider_user_id','treatment_plan_id','effective_from','effective_to','assigned_by_user_id'])assert.ok(cols.some(x=>x.c===c),'Provider assignment history schema differs');
  }
  return true;
 }
 try{
  // Readiness checks expose column names only, never client rows or configuration values.
  await q(main,'SELECT id FROM agencies LIMIT 0');await q(main,'SELECT id FROM support_tickets LIMIT 0');await q(main,'SELECT id FROM clients LIMIT 0');await q(main,'SELECT id FROM referral_directory_entries LIMIT 0');
  await q(clinical,'SELECT id,agency_id,client_id,created_by_user_id,status,created_at,updated_at FROM clinical_treatment_plans LIMIT 0');
  // Inspect every original receipt and schema before executing any DDL.
  for(const d of definitions){
   const [ledger]=await q(d.db,`SELECT migration_name,success FROM ${d.ledger} WHERE LEFT(migration_name,${d.name.indexOf('_')+1})=?`,[d.name.slice(0,d.name.indexOf('_')+1)]);
   assert.ok(ledger.length<=1&&ledger.every(x=>x.migration_name===d.name&&Number(x.success)===1),'Existing failed, conflicting or duplicate migration history requires review');
   const shape=await present(d);if(shape!==null)assert.equal(shape,ledger.length===1,'Unreceipted schema requires review');
   const sql=readFileSync(new URL('../../../database/'+d.folder+'/'+d.name+'.sql',import.meta.url),'utf8');
   proofs.push({name:d.name,sourceSha256:createHash('sha256').update(sql).digest('hex'),alreadyApplied:ledger.length===1,applied:false});
  }
  for(let i=0;i<definitions.length;i++){
   const d=definitions[i],proof=proofs[i];if(mode!=='apply'||proof.alreadyApplied)continue;
   const sql=readFileSync(new URL('../../../database/'+d.folder+'/'+d.name+'.sql',import.meta.url),'utf8');
   try{await q(d.db,sql);const shape=await present(d);assert.ok(shape===null||shape===true);await q(d.db,`INSERT INTO ${d.ledger}(migration_name,execution_time_ms,success,error_message) VALUES(?,0,1,NULL)`,[d.name]);proof.applied=true;}
   catch(error){await q(d.db,`INSERT INTO ${d.ledger}(migration_name,execution_time_ms,success,error_message) VALUES(?,0,0,?)`,[d.name,'Release migration requires review: '+(/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'MIGRATION_GUARD_FAILED')]).catch(()=>{});throw error;}
  }
  return proofs;
 }finally{await q(main,"SELECT RELEASE_LOCK('release:provider-referrals:1913-040-043')").catch(()=>{});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let main,clinical;const result={startedAt:new Date().toISOString(),automationActor:'codex-release-coordinator:provider-referral-migrations',ownerApprover:'owner-designated-standing-release-authorization',passed:false,applicationIdentityUsed:false,grantsChanged:0,oldMigrationsReplayed:false,clientDataExported:false};
 try{
  assert.equal(process.env.PROVIDER_REFERRALS_RELEASE_APPROVAL,'owner-release-20261202');const mysql=(await import('mysql2/promise')).default;
  main=await mysql.createConnection({host:'127.0.0.1',port:15306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:'onboarding_stage',multipleStatements:true,connectTimeout:15000});
  clinical=await mysql.createConnection({host:'127.0.0.1',port:15306,user:process.env.CLINICAL_DB_USER,password:process.env.CLINICAL_DB_PASSWORD,database:'onboarding_stage_clinical',multipleStatements:true,connectTimeout:15000});
  result.databases=[];for(const [db,expected]of [[main,'onboarding_stage'],[clinical,'onboarding_stage_clinical']]){const [[x]]=await q(db,'SELECT DATABASE() AS db,CURRENT_USER() AS actor');assert.equal(x.db,expected);result.databases.push({database:x.db,identitySha256:createHash('sha256').update(x.actor).digest('hex')});}
  result.mode=process.env.PROVIDER_REFERRALS_RELEASE_OPERATION||'verify';result.migrations=await applyProviderReferralMigrations(main,clinical,{mode:result.mode});result.passed=true;
 }catch(e){result.errorCode=/^[A-Z0-9_]+$/.test(e.code||'')?e.code:'PROVIDER_REFERRALS_RELEASE_GUARD_FAILED';process.exitCode=1;}
 finally{await main?.end().catch(()=>{});await clinical?.end().catch(()=>{});result.completedAt=new Date().toISOString();writeFileSync(process.env.PROVIDER_REFERRALS_RELEASE_RESULT_FILE,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));}
}
