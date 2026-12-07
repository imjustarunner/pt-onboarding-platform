import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {definitions} from '../backend/src/scripts/conversaClinicalReleaseMigrations.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),mode=process.argv[2],sha=process.argv[3];
assert(['preflight','apply','verify','gate'].includes(mode));assert.match(sha||'',/^[a-f0-9]{40}$/);
const project='ptonboard-dev',region='us-west3',job='private-paper-packet-scan';
const output=path.resolve(process.env.DEC6_SCHEMA_OUTPUT||'/tmp/dec6-schema-'+mode+'-'+sha.slice(0,12));
fs.mkdirSync(output,{recursive:true});
if(mode==='gate'){
 const run=operation=>{
  const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),operation,sha],{env:{...process.env,DEC6_SCHEMA_OUTPUT:path.join(output,operation)},encoding:'utf8',timeout:360000,maxBuffer:2*1024*1024});
  fs.writeFileSync(path.join(output,operation+'-transport.json'),JSON.stringify({exitCode:child.status,stdout:child.stdout,stderr:child.stderr},null,2)+'\n');
  assert.equal(child.status,0,'Inspect original '+operation+' evidence before any retry');
  return JSON.parse(fs.readFileSync(path.join(output,operation,'result.json')));
 };
 const preflight=run('preflight');let result=preflight,applied=false;
 if(!preflight.migrationReceipt.ready){result=run('apply');applied=true;}
 assert(result.passed&&result.migrationReceipt.ready,'Schema is not ready for new backend traffic');
 fs.writeFileSync(path.join(output,'gate-result.json'),JSON.stringify({passed:true,releaseCommit:sha,applied,ready:true,execution:result.execution,preflightExecution:preflight.execution,migrationReceipt:result.migrationReceipt},null,2)+'\n');
 console.log(JSON.stringify({event:'dec6_schema_gate_completed',passed:true,applied,ready:true,releaseCommit:sha,execution:result.execution}));process.exit(0);
}
const intent=path.join(output,'execution-intent.json');assert(!fs.existsSync(intent),'Inspect the original schema execution before retrying');
if(mode==='apply'){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GITHUB_REF,'refs/heads/main');assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_SHA,sha);
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),sha);
 assert.equal(execFileSync('git',['ls-remote','origin','refs/heads/main'],{cwd:root,encoding:'utf8'}).trim().split(/\s/)[0],sha);
}
const operator=execFileSync('gcloud',['auth','list','--filter=status:ACTIVE','--format=value(account)'],{encoding:'utf8'}).trim();
assert(['michael@plottwistco.com','github-deployer@ptonboard-dev.iam.gserviceaccount.com'].includes(operator));
const cloud=(args,fields)=>JSON.parse(execFileSync('gcloud',[...args,'--project='+project,'--region='+region,'--format=json('+fields+')'],{encoding:'utf8',maxBuffer:2*1024*1024}));
const fields='metadata.labels,spec.template.spec.template.spec.serviceAccountName,spec.template.spec.template.spec.maxRetries,spec.template.spec.template.spec.containers[0].image,spec.template.spec.template.spec.containers[0].resources,spec.template.spec.template.spec.containers[0].command,spec.template.spec.template.spec.containers[0].args';
const envFields='spec.template.spec.template.spec.containers.env.name,spec.template.spec.template.spec.containers.env.valueFrom';
const before=cloud(['run','jobs','describe',job],fields),spec=before.spec.template.spec.template.spec;
assert.equal(spec.serviceAccountName,'378990906760-compute@developer.gserviceaccount.com');assert.equal(spec.maxRetries,0);
const refs=cloud(['run','jobs','describe',job,'--flatten=spec.template.spec.template.spec.containers[].env[]'],envFields);
const hash=value=>createHash('sha256').update(value).digest('hex');
const sources=Object.fromEntries(definitions.map(d=>{const sql=fs.readFileSync(path.join(root,d.path),'utf8');assert.equal(hash(sql),d.sha256);return[d.name,sql];}));
const manifest=JSON.parse(fs.readFileSync(path.join(root,'scripts/release/conversa-clinical-migration-manifest.json')));
let code=fs.readFileSync(path.join(root,'backend/src/scripts/conversaClinicalReleaseMigrations.mjs'),'utf8').replace(/^export /gm,'');
const runnerHash=hash(code);
code+=`\nimport mysql from 'mysql2/promise';\nconst SOURCES=${JSON.stringify(sources)},MANIFEST=${JSON.stringify(manifest)},MODE=${JSON.stringify(mode)},RELEASE=${JSON.stringify(sha)};\n`;
code+=String.raw`
const proof={event:'codex_conversa_clinical_release_schema',releaseCommit:RELEASE,mode:MODE,automationActor:'codex-release-coordinator:conversa0203-clinical049',humanApplicationActor:null,ownerApproval:'AGENTS.md standing authority and owner-supplied migrations1940 and clinical049',passed:false,messagesSent:0,oldMigrationsReplayed:false};
const connections={};
try{
 assert.equal(Number(process.env.CLOUD_RUN_TASK_ATTEMPT||0),0);
 assert.equal(process.env.DEC6_SCHEMA_RELEASE_SHA,RELEASE);
 const main=process.env.DB_HOST;assert(main&&process.env.DB_USER&&process.env.DB_PASSWORD);
 assert.equal(process.env.DB_NAME||'onboarding_stage','onboarding_stage');
 assert.equal(process.env.CLINICAL_DB_NAME||'onboarding_stage_clinical','onboarding_stage_clinical');
 let clinical=process.env.CLINICAL_DB_HOST||main;
 if(['localhost','127.0.0.1','::1'].includes(clinical)&&!['localhost','127.0.0.1','::1'].includes(main))clinical=main;
 for(const plane of ['main','clinical']){
  const host=plane==='main'?main:clinical;
  connections[plane]=await mysql.createConnection({...(host.startsWith('/')?{socketPath:host}:{host,port:Number(plane==='main'?process.env.DB_PORT:process.env.CLINICAL_DB_PORT||process.env.DB_PORT)||3307}),
   user:plane==='main'?process.env.DB_USER:process.env.CLINICAL_DB_USER||process.env.DB_USER,
   password:plane==='main'?process.env.DB_PASSWORD:process.env.CLINICAL_DB_PASSWORD||process.env.DB_PASSWORD,
   database:plane==='main'?'onboarding_stage':'onboarding_stage_clinical',dateStrings:true,connectTimeout:15000,charset:'utf8mb4_unicode_ci'});
 }
 const result=await runConversaClinicalMigrations(connections,{mode:MODE,sources:SOURCES,manifest:MANIFEST});proof.migrationReceipt=result.receipt;
 proof.passed=true;
}catch(error){proof.errorCode=/^[A-Z0-9_]+$/.test(error.code||'')?error.code:'DEC6_SCHEMA_REVIEW_REQUIRED';if(error.migrationReceipt)proof.migrationReceipt=error.migrationReceipt;}
finally{for(const db of Object.values(connections))await db.end().catch(()=>{});proof.completedAt=new Date().toISOString();console.log(JSON.stringify(proof));process.exit(proof.passed?0:1);}
`;
const separator='_CODEX_DEC6_SCHEMA_ARGS_';assert(!code.includes(separator));
fs.writeFileSync(intent,JSON.stringify({at:new Date().toISOString(),mode,releaseCommit:sha,cloudOperator:operator,runtimeIdentity:spec.serviceAccountName,runnerSha256:runnerHash,executionCodeSha256:hash(code),migrationSources:definitions.map(({name,path,sha256,plane})=>({name,path,sha256,plane})),persistentJobConfigurationChanges:0,secretValuesInspected:false},null,2)+'\n');
const response=spawnSync('gcloud',['run','jobs','execute',job,'--project='+project,'--region='+region,'--args=^'+separator+'^'+['node','--input-type=module','-e',code].join(separator),'--update-env-vars=DEC6_SCHEMA_RELEASE_SHA='+sha+',SKIP_DB_CONNECT=1,SKIP_CLINICAL_DB_CONNECT=1','--wait','--quiet','--format=json(metadata.name,status.conditions,status.completionTime,status.succeededCount,status.failedCount)'],{encoding:'utf8',timeout:300000,maxBuffer:2*1024*1024});
fs.writeFileSync(path.join(output,'transport.json'),JSON.stringify({exitCode:response.status,stdout:response.stdout,stderr:response.stderr},null,2)+'\n');
let execution;try{execution=JSON.parse(response.stdout).metadata.name;}catch{const matches=[...new Set((response.stderr||'').match(/private-paper-packet-scan-[a-z0-9]+/g))];assert.equal(matches.length,1,'Inspect original execution; do not replay');execution=matches[0];}
const completed=cloud(['run','jobs','executions','describe',execution],'metadata.name,metadata.creationTimestamp,status.conditions,status.completionTime,status.succeededCount,status.failedCount');
let proofs=[];
for(let i=0;i<12;i++){
 const rows=JSON.parse(execFileSync('gcloud',['logging','read','resource.type="cloud_run_job" AND labels."run.googleapis.com/execution_name"="'+execution+'" AND jsonPayload.event="codex_conversa_clinical_release_schema"','--project='+project,'--limit=5','--format=json(jsonPayload)'],{encoding:'utf8'}));proofs=rows.map(r=>r.jsonPayload);
 if(proofs.length)break;await new Promise(resolve=>setTimeout(resolve,5000));
}
assert.equal(proofs.length,1,'Inspect original execution; do not replay');
const result={...proofs[0],execution,cloudExecution:completed,cloudOperator:operator,persistentJobConfigurationUnchanged:JSON.stringify(before)===JSON.stringify(cloud(['run','jobs','describe',job],fields)),persistentSecretReferencesUnchanged:JSON.stringify(refs)===JSON.stringify(cloud(['run','jobs','describe',job,'--flatten=spec.template.spec.template.spec.containers[].env[]'],envFields)),secretValuesInspected:false,newIamGrants:0};
fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2)+'\n');
assert(result.persistentJobConfigurationUnchanged&&result.persistentSecretReferencesUnchanged);assert(result.passed,'Schema operation failed; inspect retained original evidence');
assert.equal(response.status,0);
console.log(JSON.stringify({event:'dec6_schema_operation_completed',mode,passed:true,releaseCommit:sha,execution,receipt:result.migrationReceipt,output}));
