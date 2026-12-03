import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const name='044_diagnosis_documentation_date';
const q=(db,sql,values=[])=>db.query({sql,values,timeout:15000});
export async function assessmentFirstReleaseMigration(db,{mode='verify'}={}){
  assert.ok(['verify','apply'].includes(mode));
  const sql=readFileSync(new URL('../../../database/clinical_migrations/'+name+'.sql',import.meta.url),'utf8');
  const statement=sql.replace(/^--.*$/gm,'').trim();
  assert.equal(statement,'ALTER TABLE clinical_diagnoses ADD COLUMN documentation_date DATE NULL;');
  const result={name,sourceSha256:createHash('sha256').update(sql).digest('hex'),alreadyApplied:false,applied:false,ready:false,backfillRowsWritten:0};
  const [[lock]]=await q(db,"SELECT GET_LOCK('release:clinical-diagnosis-date:044',8) AS held");
  assert.equal(Number(lock.held),1,'Another operation holds this migration lock');
  async function present(){
    const [rows]=await q(db,"SELECT DATA_TYPE AS kind,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='clinical_diagnoses' AND COLUMN_NAME='documentation_date'");
    assert.ok(rows.length<=1);
    if(!rows.length)return false;
    assert.equal(rows[0].kind,'date','Existing documentation date column differs');
    assert.equal(rows[0].nullable,'YES','Documentation date must permit legacy NULL values');
    assert.equal(rows[0].defaultValue,null);
    return true;
  }
  try{
    await q(db,'SELECT id,agency_id,client_id,icd10_code,is_primary,is_active,created_at,updated_at FROM clinical_diagnoses LIMIT 0');
    const [history]=await q(db,"SELECT migration_name,success FROM clinical_migrations_log WHERE LEFT(migration_name,4)='044_'");
    assert.ok(history.length<=1&&history.every(row=>row.migration_name===name&&Number(row.success)===1),'Original failed, duplicate or conflicting migration evidence requires review');
    const before=await present();
    assert.equal(before,history.length===1,'Schema and original migration receipt disagree; do not replay or invent history');
    result.alreadyApplied=before;result.ready=before;
    if(mode==='apply'&&!before){
      const started=Date.now();
      await q(db,'SET SESSION lock_wait_timeout=10');
      try{
        await q(db,statement.slice(0,-1)+', ALGORITHM=INSTANT');
        assert.equal(await present(),true);
        await q(db,'INSERT INTO clinical_migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,NULL)',[name,Date.now()-started]);
        result.applied=true;result.ready=true;result.algorithm='INSTANT';
      }catch(error){
        await q(db,'INSERT INTO clinical_migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,0,?)',[name,Date.now()-started,'Assessment-first migration requires review: '+(/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'MIGRATION_GUARD_FAILED')]).catch(()=>{});
        throw error;
      }
    }
    return result;
  }finally{await q(db,"SELECT RELEASE_LOCK('release:clinical-diagnosis-date:044')").catch(()=>{});}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  let db;
  const result={startedAt:new Date().toISOString(),automationActor:'codex-release-coordinator:assessment-first-migration-044',ownerApprover:'owner-designated-standing-release-authorization',passed:false,applicationIdentityUsed:false,clientRecordsReadOrWritten:0,oldMigrationsReplayed:false,newIamGrants:0};
  try{
    assert.equal(process.env.ASSESSMENT_FIRST_RELEASE_APPROVAL,'owner-release-20261203');
    const mysql=(await import('mysql2/promise')).default;
    db=await mysql.createConnection({host:'127.0.0.1',port:15306,user:process.env.CLINICAL_DB_USER,password:process.env.CLINICAL_DB_PASSWORD,database:'onboarding_stage_clinical',multipleStatements:false,connectTimeout:15000});
    const [[identity]]=await q(db,'SELECT DATABASE() AS db,CURRENT_USER() AS actor,VERSION() AS version');
    assert.equal(identity.db,'onboarding_stage_clinical');
    result.database=identity.db;result.databaseIdentitySha256=createHash('sha256').update(identity.actor).digest('hex');result.mysqlVersion=identity.version;
    result.mode=process.env.ASSESSMENT_FIRST_RELEASE_OPERATION||'verify';
    result.migration=await assessmentFirstReleaseMigration(db,{mode:result.mode});
    result.passed=result.mode==='verify'||result.migration.ready;
  }catch(error){result.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'ASSESSMENT_FIRST_MIGRATION_GUARD_FAILED';process.exitCode=1;}
  finally{await db?.end().catch(()=>{});result.completedAt=new Date().toISOString();writeFileSync(process.env.ASSESSMENT_FIRST_RELEASE_RESULT_FILE,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));}
}
