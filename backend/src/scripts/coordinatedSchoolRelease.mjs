import mysql from 'mysql2/promise';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
assert.equal(process.env.COORDINATED_RELEASE_APPROVAL,'owner-release-20261202');
const mode=process.env.COORDINATED_RELEASE_OPERATION||'verify';assert.ok(['verify','apply'].includes(mode));
const approval='owner-chat-20261201-transition-50-total-0900-1500-MT';
const config={host:'127.0.0.1',port:15306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:'onboarding_stage',connectTimeout:15000,multipleStatements:true};
const table='release_school_'+randomUUID().replaceAll('-','');
const result={startedAt:new Date().toISOString(),mode,automationActor:'codex-release-coordinator:school-workspace-hiring',passed:false,applicationIdentityUsed:false,clientRecordsReadOrWritten:0,grantsChanged:0,oldMigrationsReplayed:false,migrations:[]};
let main,clinical,fixture=false,phase='connect';
const q=(db,sql,args)=>db.query({sql,values:args,timeout:12000});
try{
 main=await mysql.createConnection(config);
 clinical=await mysql.createConnection({...config,user:process.env.CLINICAL_DB_USER||config.user,password:process.env.CLINICAL_DB_PASSWORD||config.password,database:'onboarding_stage_clinical'});
 const [[a]]=await q(main,'SELECT @@server_uuid AS server,DATABASE() AS db,CURRENT_USER() AS actor');
 const [[b]]=await q(clinical,'SELECT @@server_uuid AS server,DATABASE() AS db,CURRENT_USER() AS actor');
 assert.equal(a.server,b.server);assert.equal(a.db,'onboarding_stage');assert.equal(b.db,'onboarding_stage_clinical');
 result.sameServerVerified=true;result.databaseIdentities=[a,b].map(x=>({database:x.db,identitySha256:createHash('sha256').update(x.actor).digest('hex')}));
 phase='cross-schema-synthetic-permissions';
 await q(clinical,`CREATE TABLE \`${table}\` (id INT PRIMARY KEY,value INT NOT NULL) ENGINE=InnoDB`);fixture=true;
 const qualified='`onboarding_stage_clinical`.`'+table+'`';
 await main.beginTransaction();await q(main,`INSERT INTO ${qualified} VALUES(1,1)`);await main.rollback();
 assert.equal(Number((await q(clinical,`SELECT COUNT(*) AS n FROM \`${table}\``))[0][0].n),0);
 await main.beginTransaction();await q(main,`INSERT INTO ${qualified} VALUES(1,1)`);await q(main,`UPDATE ${qualified} SET value=2 WHERE id=1`);await main.commit();
 assert.equal(Number((await q(clinical,`SELECT value FROM \`${table}\` WHERE id=1`))[0][0].value),2);
 await q(main,`DELETE FROM ${qualified} WHERE id=1`);
 result.mainIdentityClinicalReadWriteAndAtomicRollbackVerified=true;
 phase='migration-shape-and-ledger';
 const definitions=[
  {name:'1911_school_client_reconciliation_document_context',present:async()=>Number((await q(main,"SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_phi_documents' AND column_name='encryption_source_client_id' AND data_type='int' AND is_nullable='YES'"))[0][0].n)===1},
  {name:'1912_hiring_portal_reminders',present:async()=>Number((await q(main,"SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='hiring_portal_reminders'"))[0][0].n)===11}
 ];
 for(const item of definitions){
  const [ledger]=await q(main,'SELECT migration_name,success FROM migrations_log WHERE migration_name LIKE ?',[item.name.slice(0,4)+'\\_%']);
  assert.ok(ledger.length<=1&&ledger.every(r=>r.migration_name===item.name&&Number(r.success)===1),'Migration history requires review');
  const before=await item.present();assert.equal(before,ledger.length===1,'Unreceipted schema requires review');
  const sql=readFileSync(new URL('../../../database/migrations/'+item.name+'.sql',import.meta.url),'utf8');
  const proof={name:item.name,sourceSha256:createHash('sha256').update(sql).digest('hex'),alreadyApplied:before,applied:false};
  if(mode==='apply'&&!before){await q(main,sql);assert.equal(await item.present(),true);await q(main,'INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES (?,0,1,NULL)',[item.name]);proof.applied=true;}
  result.migrations.push(proof);
 }
 const [queue]=await q(main,`SELECT LOWER(a.slug) AS agency,q.state,COUNT(*) AS count,SUM(q.external_message_id IS NOT NULL AND q.sent_at IS NOT NULL) AS providerReceipts FROM portal_transition_campaign_queue q JOIN agencies a ON a.id=q.agency_id WHERE q.approval_reference=? AND LOWER(a.slug) IN ('itsco','nlu','nextlevelup','nextleveluplcc','next-level-up') GROUP BY LOWER(a.slug),q.state`,[approval]);
 const [windows]=await q(main,'SELECT window_key,attempts,started_at,completed_at FROM portal_transition_campaign_windows ORDER BY window_key DESC LIMIT 6');
 result.campaign={queue,windows,actualProviderReceipts:queue.reduce((n,r)=>n+Number(r.providerReceipts),0),mailboxReceiptOrReadingVerified:false};
 result.passed=true;
}catch(error){result.failedPhase=phase;result.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'RELEASE_READINESS_GUARD_FAILED';result.errno=Number.isInteger(error.errno)?error.errno:null;process.exitCode=1;}
finally{
 if(main)await main.rollback().catch(()=>{});
 if(fixture){try{await q(clinical,`DROP TABLE \`${table}\``);fixture=false;}catch{result.passed=false;process.exitCode=1;}}
 if(main)await main.end().catch(()=>{});if(clinical)await clinical.end().catch(()=>{});
 result.syntheticFixtureRetired=!fixture;result.completedAt=new Date().toISOString();
 writeFileSync(process.env.COORDINATED_RELEASE_RESULT_FILE,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}
