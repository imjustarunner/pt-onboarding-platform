import mysql from 'mysql2/promise';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

assert.equal(process.env.CLIENT_MERGE_MIGRATION_APPROVAL,'owner-release-20261202-1910');
assert.equal(process.env.DB_NAME,'onboarding_stage');
const name='1910_client_merge_operations',table='client_merge_operations';
const sql=readFileSync(new URL('../../../database/migrations/1910_client_merge_operations.sql',import.meta.url),'utf8');
const proof={migration:name,sourceSha256:createHash('sha256').update(sql).digest('hex'),startedAt:new Date().toISOString(),
  automationActor:'codex-release-coordinator:migration1910',database:process.env.DB_NAME,passed:false,
  existingMigrationsReplayed:false,clientRecordsModified:0,applicationIdentityUsed:false,grantsChanged:0};
let db,locked=false,phase='connect';
try{
 db=await mysql.createConnection({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,
  user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectTimeout:15000});
 const [[lock]]=await db.query("SELECT GET_LOCK('codex-release:migration1910',0) AS acquired");assert.equal(Number(lock.acquired),1);locked=true;
 const [[identity]]=await db.query('SELECT CURRENT_USER() AS actor,DATABASE() AS db');assert.equal(identity.db,'onboarding_stage');
 proof.databaseIdentitySha256=createHash('sha256').update(identity.actor).digest('hex');
 const [ledger]=await db.execute("SELECT migration_name,success FROM migrations_log WHERE migration_name LIKE '1910\\_%'");
 assert.ok(ledger.length<=1&&ledger.every(r=>r.migration_name===name&&Number(r.success)===1),'Migration history requires review');
 const [[exists]]=await db.execute("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?",[table]);
 assert.equal(Number(exists.n),ledger.length,'Unreceipted or inconsistent schema requires review');
 phase='apply';proof.alreadyApplied=ledger.length===1;
 if(!ledger.length){await db.query(sql);proof.schemaCreated=true;}
 phase='verify-shape';
 const [columns]=await db.execute("SELECT column_name,column_type,is_nullable FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? ORDER BY ordinal_position",[table]);
 const expected=[['id','char(36)'],['keep_client_id','int'],['source_client_ids_json','json'],['actor_user_id','int'],['state','varchar(32)'],['main_xid','varchar(80)'],['clinical_xid','varchar(80)'],['manifest_json','json'],['created_at','timestamp'],['updated_at','timestamp']];
 assert.deepEqual(columns.map(c=>[c.COLUMN_NAME||c.column_name,(c.COLUMN_TYPE||c.column_type).toLowerCase()]),expected);
 assert.ok(columns.every(c=>(c.IS_NULLABLE||c.is_nullable)==='NO'));
 const [indexes]=await db.execute("SELECT index_name,column_name,non_unique FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? ORDER BY index_name,seq_in_index",[table]);
 assert.deepEqual(indexes.map(r=>[r.INDEX_NAME||r.index_name,r.COLUMN_NAME||r.column_name,Number(r.NON_UNIQUE??r.non_unique)]),[['ix_client_merge_pending','keep_client_id',1],['ix_client_merge_pending','state',1],['PRIMARY','id',0]]);
 const [[engine]]=await db.execute("SELECT engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?",[table]);assert.equal(engine.ENGINE||engine.engine,'InnoDB');
 if(!ledger.length){
  const [[empty]]=await db.query('SELECT COUNT(*) AS n FROM client_merge_operations');assert.equal(Number(empty.n),0);
  phase='append-ledger';await db.execute('INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES (?,0,1,NULL)',[name]);
 }
 const [[receipt]]=await db.execute('SELECT COUNT(*) AS n FROM migrations_log WHERE migration_name=? AND success=1',[name]);assert.equal(Number(receipt.n),1);
 proof.passed=true;proof.canonicalSuccessfulReceiptCount=1;proof.schemaShapeVerified=true;
}catch(error){proof.failedPhase=phase;proof.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'MIGRATION_GUARD_FAILED';process.exitCode=1;}
finally{
 if(locked)await db.query("SELECT RELEASE_LOCK('codex-release:migration1910')").catch(()=>{});
 if(db)await db.end().catch(()=>{});
 proof.completedAt=new Date().toISOString();writeFileSync(process.env.CLIENT_MERGE_MIGRATION_RESULT_FILE,JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof));
}
