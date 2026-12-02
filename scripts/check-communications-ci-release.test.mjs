import {test} from 'node:test';import assert from 'node:assert/strict';
import {communicationPathsChanged,communicationRunState,verifyCommunicationCi as implementation} from './check-communications-ci-release.mjs';
const verifyCommunicationCi=options=>implementation({...options,fetchImpl:async(url,init)=>url.includes('/check-suites?')?{ok:true,json:async()=>({total_count:0,check_suites:[]})}:options.fetchImpl(url,init)});
const sha='a'.repeat(40),base={id:1,path:'.github/workflows/communications-read-regressions.yml',event:'push',head_branch:'main',head_sha:sha,run_attempt:1,status:'completed',conclusion:'success',html_url:'https://example.invalid/1'};
const options={candidate:sha,repository:'owner/repository',token:'synthetic-only',pause:async()=>{}};
const response=runs=>({ok:true,json:async()=>({total_count:runs.length,workflow_runs:runs})});
test('maps the communications workflow input paths without requiring unrelated frontend changes',()=>{
 for(const p of ['backend/src/services/mobile/conversa.service.js','backend/src/models/CommunicationConversation.model.js','backend/vitest.communications-read.config.js','frontend/src/components/messages/X.vue','.github/workflows/communications-read-regressions.yml'])assert.equal(communicationPathsChanged([p]),true);
 assert.equal(communicationPathsChanged(['frontend/src/components/schedule/X.vue','docs/note.txt']),false);
});
test('requires the exact main push source and ignores a passing manual or other-branch run',()=>{
 assert.deepEqual(communicationRunState([{...base,head_sha:'b'.repeat(40)},{...base,event:'workflow_dispatch'},{...base,head_branch:'feature'}],sha),{state:'missing'});assert.equal(communicationRunState([base],sha).state,'passed');
});
test('blocks every failed, cancelled, skipped or timed-out required workflow',()=>{
 for(const conclusion of ['failure','cancelled','skipped','timed_out'])assert.throws(()=>communicationRunState([{...base,conclusion}],sha),/blocked/);
});
test('does not select a passing duplicate or a rerun to erase original failed evidence',()=>{
 assert.throws(()=>communicationRunState([{...base,conclusion:'failure'},{...base,id:2}],sha),/blocked/);assert.throws(()=>communicationRunState([{...base,run_attempt:2}],sha),/original failure/);
});
test('waits for the existing exact run and returns its saved successful reference',async()=>{
 let calls=0;const rows=[[],[{...base,status:'queued',conclusion:null}],[base]];
 const result=await verifyCommunicationCi({...options,fetchImpl:async()=>response(rows[calls++])});assert.equal(calls,3);assert.equal(result.runId,1);assert.equal(result.communicationsMainCiPassed,true);
});
test('permits an absent workflow only when source-path verification says it is unnecessary',async()=>{
 const result=await verifyCommunicationCi({...options,required:false,fetchImpl:async()=>response([])});assert.equal(result.communicationsMainCiRequired,false);
 await assert.rejects(verifyCommunicationCi({...options,required:false,fetchImpl:async()=>response([{...base,conclusion:'failure'}])}),/blocked/);
});
test('times out missing required validation without granting permission to deploy',async()=>{
 await assert.rejects(verifyCommunicationCi({...options,maxWaitMs:0,fetchImpl:async()=>response([])}),/blocked/);
});
test('fails closed on unavailable or malformed Actions metadata without exposing the token',async()=>{
 await assert.rejects(verifyCommunicationCi({...options,fetchImpl:async()=>({ok:false,status:403})}),/403/);
 await assert.rejects(verifyCommunicationCi({...options,fetchImpl:async()=>({ok:true,json:async()=>({})})}),/no verifiable/);
});
