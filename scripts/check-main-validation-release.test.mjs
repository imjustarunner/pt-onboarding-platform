import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mainValidationState,verifyMainValidation as implementation} from './check-main-validation-release.mjs';
const verifyMainValidation=options=>implementation({...options,fetchImpl:async(url,init)=>url.includes('/check-suites?')?{ok:true,json:async()=>({total_count:0,check_suites:[]})}:options.fetchImpl(url,init)});
const sha='a'.repeat(40),created='2026-12-01T12:00:00Z',now=Date.parse(created)+120000;
const run=(id,path,extra={})=>({id,name:path,path,head_sha:sha,head_branch:'main',event:'push',status:'completed',conclusion:'success',run_attempt:1,created_at:created,...extra});
const comm=()=>run(1,'.github/workflows/communications-read-regressions.yml');
test('a failed clinical or other main validation blocks production despite passing Communications',()=>{
 for(const conclusion of ['failure','cancelled','timed_out','skipped'])assert.throws(()=>mainValidationState([comm(),run(2,'.github/workflows/clinical-work-archives.yml',{conclusion})],sha,{now}),/production work is blocked/);
});
test('pending validators block while the two deployment workflows cannot create a dependency cycle',()=>{
 const deployment=run(3,'.github/workflows/deploy-backend.yml',{status:'in_progress',conclusion:null});
 assert.equal(mainValidationState([comm(),deployment,run(2,'validation.yml',{status:'queued',conclusion:null})],sha,{now}).state,'pending');
 assert.equal(mainValidationState([comm(),deployment],sha,{now}).state,'passed');
 assert.equal(mainValidationState([run(2,'frontend.yml')],sha,{now,requireCommunications:false}).state,'passed');
});
test('manual, other-branch and other-source successes cannot substitute for exact main push results',()=>{
 for(const extra of [{event:'workflow_dispatch'},{head_branch:'feature'},{head_sha:'b'.repeat(40)}])assert.equal(mainValidationState([run(1,'.github/workflows/communications-read-regressions.yml',extra)],sha,{now}).state,'pending');
 assert.equal(mainValidationState([comm()],sha,{now:Date.parse(created)+5000}).state,'pending');
 assert.throws(()=>mainValidationState([run(1,'.github/workflows/communications-read-regressions.yml',{run_attempt:2})],sha,{now}),/coordinator review/);
 assert.throws(()=>mainValidationState([comm(),run(1,'.github/workflows/communications-read-regressions.yml')],sha,{now}),/pending|Duplicate|uniquely/);
});
test('a late-indexed validator resets the stable set and its failure stops the gate',async()=>{
 let clock=now,calls=0;const fetchImpl=async()=>({ok:true,json:async()=>({total_count:++calls===1?1:2,workflow_runs:calls===1?[comm()]:[comm(),run(2,'late.yml',{conclusion:'failure'})]})});
 await assert.rejects(verifyMainValidation({candidate:sha,repository:'owner/repo',token:'synthetic',fetchImpl,now:()=>clock,pause:async()=>{clock+=10000;}}),/production work is blocked/);assert.equal(calls,2);
});
test('only a settled complete successful main set passes and API failures fail closed',async()=>{
 let clock=now;const fetchImpl=async()=>({ok:true,json:async()=>({total_count:2,workflow_runs:[comm(),run(2,'clinical.yml')]})});
 const result=await verifyMainValidation({candidate:sha,repository:'owner/repo',token:'synthetic',fetchImpl,now:()=>clock,pause:async()=>{clock+=10000;}});
 assert.equal(result.workflowCount,2);assert.ok(result.indexStableMs>=30000);
 await assert.rejects(verifyMainValidation({candidate:sha,repository:'owner/repo',token:'synthetic',fetchImpl:async()=>({ok:false,status:503})}),/production work is blocked/);
});
