import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const out=path.dirname(fileURLToPath(import.meta.url)),repo=process.env.GITHUB_WORKSPACE;
const mysql=createRequire(path.join(repo,'backend/package.json'))('mysql2/promise');
const source=JSON.parse(fs.readFileSync(path.join(out,'release-receipt.json')));
const receipt={startedAt:new Date().toISOString(),applicationCommit:source.candidateCommit,automationActor:'codex-release-coordinator:assessment-first-readonly',approvedBy:'Owner standing release authorization and supplied handoff',executionIdentity:'github-deployer@ptonboard-dev.iam.gserviceaccount.com',passed:false,readOnlyTransactions:true,applicationIdentityUsed:false,clinicalRecordsReadOrWritten:0,recordsWritten:0,emailsSent:0,liveNarrivaCalls:0};
let main,clinical;
try{
  const config={host:'127.0.0.1',port:15306,multipleStatements:false,connectTimeout:15000};
  main=await mysql.createConnection({...config,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:'onboarding_stage'});
  clinical=await mysql.createConnection({...config,user:process.env.CLINICAL_DB_USER,password:process.env.CLINICAL_DB_PASSWORD,database:'onboarding_stage_clinical'});
  const q=(db,sql,values=[])=>db.query({sql,values,timeout:12000});
  receipt.databaseIdentities=[];
  for(const [db,expected] of [[main,'onboarding_stage'],[clinical,'onboarding_stage_clinical']]){
    await q(db,'SET SESSION TRANSACTION READ ONLY');await q(db,'START TRANSACTION READ ONLY');
    const [[identity]]=await q(db,'SELECT DATABASE() AS db,CURRENT_USER() AS actor');assert.equal(identity.db,expected);
    receipt.databaseIdentities.push({database:identity.db,identitySha256:crypto.createHash('sha256').update(identity.actor).digest('hex')});
  }
  const [rows]=await q(main,"SELECT id,name,slug,JSON_TYPE(JSON_EXTRACT(feature_flags,'$.narriva.writing')) AS writing_type,JSON_UNQUOTE(JSON_EXTRACT(feature_flags,'$.narriva.writing')) AS writing_value FROM agencies WHERE id IN (2,6,377) ORDER BY id");
  assert.deepEqual(rows.map(r=>r.slug),['itsco','nlu','tisi']);
  receipt.narrivaWriting=rows.map(r=>({agencyId:r.id,name:r.name,slug:r.slug,enabled:!(r.writing_type==='BOOLEAN'&&r.writing_value==='false'),explicitSavedSetting:r.writing_type==='BOOLEAN'?r.writing_value==='true':null}));
  const [columns]=await q(clinical,"SELECT DATA_TYPE AS kind,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS default_value FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='clinical_diagnoses' AND COLUMN_NAME='documentation_date'");
  assert.deepEqual(columns,[{kind:'date',nullable:'YES',default_value:null}]);
  const [history]=await q(clinical,"SELECT migration_name,success FROM clinical_migrations_log WHERE LEFT(migration_name,4)='044_'");
  assert.equal(history.length,1);assert.equal(history[0].migration_name,'044_diagnosis_documentation_date');assert.equal(Number(history[0].success),1);
  receipt.migration={name:history[0].migration_name,ready:true,column:'documentation_date',type:'DATE',nullable:true,sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(repo,'database/clinical_migrations/044_diagnosis_documentation_date.sql'))).digest('hex')};
  await q(main,'ROLLBACK');await q(clinical,'ROLLBACK');receipt.passed=true;
}catch(error){receipt.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'ASSESSMENT_FIRST_READONLY_VERIFICATION_FAILED';process.exitCode=1;}
finally{
  const retired=await Promise.allSettled([main?.end(),clinical?.end()]);receipt.databaseConnectionsRetired=retired.every(x=>x.status==='fulfilled');
  if(!receipt.databaseConnectionsRetired){receipt.passed=false;process.exitCode=1;}
  receipt.completedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'settings-and-schema-verification.json'),JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify(receipt));
}
