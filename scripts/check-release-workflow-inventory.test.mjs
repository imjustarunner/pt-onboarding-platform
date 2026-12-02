import{test}from'node:test';import assert from'node:assert/strict';
import{releaseWorkflowInventory}from'./check-release-workflow-inventory.mjs';
const sha='a'.repeat(40),repository='owner/repo',base='https://api.github.com/repos/'+repository+'/';
const run=(id,extra={})=>({id,head_sha:sha,head_branch:'main',event:'push',path:'.github/workflows/check-'+id+'.yml',run_attempt:1,status:'completed',conclusion:'success',check_suite_id:id+100,...extra});
const suite=id=>({id:id+100,head_sha:sha,head_branch:'main',app:{slug:'github-actions'},status:'completed',conclusion:'success'});
function fixture({listed=[],suites=[],checks={},direct={}}={}){const calls=[];return{calls,state:new Map(),fetchImpl:async url=>{calls.push(url);const p=url.slice(base.length);let d;
 if(p.startsWith('actions/runs?'))d={total_count:listed.length,workflow_runs:listed};
 else if(p.startsWith('commits/'))d={total_count:suites.length,check_suites:suites};
 else if(p.startsWith('check-suites/')){const id=p.split('/')[1],rows=checks[id]||[];d={total_count:rows.length,check_runs:rows};}
 else if(p.startsWith('actions/runs/'))d=direct[p.split('/')[2]];
 if(!d)throw Error('Unexpected fetch '+p);return{ok:true,json:async()=>d};}};}
const check=id=>({details_url:'https://github.com/'+repository+'/actions/runs/'+id+'/job/1'});
const options={candidate:sha,repository,token:'synthetic only'};
test('finds omitted exact-main results through actual check suites and verified direct workflow records',async()=>{
 const f=fixture({listed:[run(1)],suites:[suite(1),suite(2)],checks:{101:[check(1)],102:[check(2)]},direct:{1:run(1),2:run(2)}});const r=await releaseWorkflowInventory({...options,...f});assert.deepEqual(r.runs.map(x=>x.id),[1,2]);assert.deepEqual(r.unresolvedMainCheckSuites,[]);
});
test('manual workflow identity is retained for the existing gates to exclude without creating a dependency cycle',async()=>{
 const f=fixture({suites:[suite(3)],checks:{103:[check(3)]},direct:{3:run(3,{event:'workflow_dispatch'})}});const r=await releaseWorkflowInventory({...options,...f});assert.equal(r.runs[0].event,'workflow_dispatch');
});
test('a queued main suite with no visible jobs cannot disappear from readiness',async()=>{
 const r=await releaseWorkflowInventory({...options,...fixture({listed:[run(1)],suites:[suite(2)]})});assert.deepEqual(r.unresolvedMainCheckSuites,[102]);
});
test('foreign-source, foreign-branch and mismatched check-suite workflow records fail closed',async()=>{
 for(const extra of [{head_sha:'b'.repeat(40)},{head_branch:'feature'},{check_suite_id:777}])await assert.rejects(releaseWorkflowInventory({...options,...fixture({suites:[suite(1)],checks:{101:[check(1)]},direct:{1:run(1,extra)}})}),/does not match/);
});
test('untrusted URLs cannot redirect token-bearing workflow discovery',async()=>{
 const f=fixture({suites:[suite(1)],checks:{101:[{details_url:'https://other.invalid/owner/repo/actions/runs/1'}]}});await assert.rejects(releaseWorkflowInventory({...options,...f}),/Untrusted/);assert.equal(f.calls.some(x=>x.includes('other.invalid')),false);
});
test('failure and rerun evidence survive discovery; contradictory identities are rejected',async()=>{
 const bad=run(1,{conclusion:'failure',run_attempt:2});const r=await releaseWorkflowInventory({...options,...fixture({suites:[suite(1)],checks:{101:[check(1)]},direct:{1:bad}})});assert.equal(r.runs[0].conclusion,'failure');assert.equal(r.runs[0].run_attempt,2);
 await assert.rejects(releaseWorkflowInventory({...options,...fixture({listed:[run(1)],suites:[suite(1)],checks:{101:[check(1)]},direct:{1:bad}})}),/Inconsistent/);
});
test('incomplete pagination and either API failure stop production rather than returning partial success',async()=>{
 for(const target of ['actions/runs?','commits/'])await assert.rejects(releaseWorkflowInventory({...options,fetchImpl:async url=>url.includes(target)?{ok:false,status:503}:{ok:true,json:async()=>url.includes('commits/')?{total_count:0,check_suites:[]}:{total_count:0,workflow_runs:[]}}}),/blocked/);
 await assert.rejects(releaseWorkflowInventory({...options,fetchImpl:async url=>({ok:true,json:async()=>url.includes('commits/')?{total_count:101,check_suites:[]}:{total_count:0,workflow_runs:[]}})}),/truncation/);
});

test('a long pending interval stays within a bounded request budget and refreshes every final result',async()=>{
 let done=false,calls=0,directCalls=0;const state=new Map(),ids=Array.from({length:13},(_,i)=>i+1);
 const fetchImpl=async url=>{calls++;const p=url.slice(base.length);let value;
  if(p.startsWith('actions/runs?'))value={total_count:0,workflow_runs:[]};
  else if(p.startsWith('commits/'))value={total_count:ids.length,check_suites:ids.map(id=>({...suite(id),...(id===13&&!done?{status:'in_progress',conclusion:null}:{})}))};
  else if(p.startsWith('check-suites/')){const id=Number(p.split('/')[1])-100;value={total_count:1,check_runs:[check(id)]};}
  else{directCalls++;const id=Number(p.split('/')[2]);value=run(id,{...(id===1?{path:'.github/workflows/communications-read-regressions.yml'}:{}),...(id===13&&!done?{status:'in_progress',conclusion:null}:{})});}
  return{ok:true,json:async()=>value};};
 for(let i=0;i<50;i++){const r=await releaseWorkflowInventory({...options,state,fetchImpl});assert.equal(r.runs.find(x=>x.id===13).status,'in_progress');}
 assert.ok(calls<200,`Unexpected request amplification: ${calls}`);done=true;const before=directCalls,r=await releaseWorkflowInventory({...options,state,fetchImpl});assert.equal(directCalls-before,13);assert.ok(r.runs.every(x=>x.conclusion==='success'));
});
test('a rerun that completes between pending polls is freshly observed before approval',async()=>{
 let finished=false;const state=new Map();const fetchImpl=async url=>{const p=url.slice(base.length);let d;if(p.startsWith('actions/runs?'))d={total_count:0,workflow_runs:[]};else if(p.startsWith('commits/'))d={total_count:1,check_suites:[{...suite(1),...(!finished?{status:'in_progress',conclusion:null}:{})}]};else if(p.startsWith('check-suites/'))d={total_count:1,check_runs:[check(1)]};else d=run(1,finished?{run_attempt:2}:{status:'in_progress',conclusion:null});return{ok:true,json:async()=>d};};
 await releaseWorkflowInventory({...options,state,fetchImpl});finished=true;const latest=await releaseWorkflowInventory({...options,state,fetchImpl});assert.equal(latest.runs[0].run_attempt,2);
});
test('HTTP failures classify safe rate/permission metadata without printing raw response content',async()=>{
 for(const [message,remaining,category]of [['private synthetic secret', '0','rate_limit'],['Resource not accessible by integration private synthetic', '10','permission'],['You have exceeded a secondary rate limit private synthetic','10','secondary_rate_limit']]){
  await assert.rejects(releaseWorkflowInventory({...options,state:new Map(),fetchImpl:async()=>({ok:false,status:403,headers:{get:n=>n==='x-ratelimit-remaining'?remaining:null},json:async()=>({message})})}),e=>e.category===category&&!e.message.includes('private synthetic'));
 }
});

test('real-network poll cadence is bounded without delaying injected test clocks',async()=>{
 let clock=0;const delays=[],f=fixture();const opts={...options,...f,minimumPollMs:30000,now:()=>clock,pause:async ms=>{delays.push(ms);clock+=ms;}};
 await releaseWorkflowInventory(opts);clock+=10000;await releaseWorkflowInventory(opts);assert.deepEqual(delays,[20000]);
});

test('a transient GET transport failure retries the actual request without returning cached success',async()=>{
 const f=fixture(),delays=[];let attempts=0;
 const fetchImpl=async url=>{if(url.includes('actions/runs?')&&attempts++===0)throw new TypeError('fetch failed');return f.fetchImpl(url);};
 const r=await releaseWorkflowInventory({...options,state:f.state,fetchImpl,pause:async ms=>delays.push(ms)});
 assert.equal(attempts,2);assert.deepEqual(delays,[1000]);assert.deepEqual(r.runs,[]);
});

test('transport exhaustion stops after two retries and keeps raw error content out of diagnostics',async()=>{
 const f=fixture(),delays=[];let attempts=0;
 const fetchImpl=async url=>{if(url.includes('actions/runs?')){attempts++;throw new TypeError('private synthetic token');}return f.fetchImpl(url);};
 await assert.rejects(releaseWorkflowInventory({...options,state:f.state,fetchImpl,pause:async ms=>delays.push(ms)}),e=>e.code==='GITHUB_METADATA_UNAVAILABLE'&&e.category==='transport'&&!e.message.includes('private synthetic'));
 assert.equal(attempts,3);assert.deepEqual(delays,[1000,2000]);
});

test('HTTP permission failure is never retried as a transport failure',async()=>{
 const f=fixture(),delays=[];let attempts=0;
 const fetchImpl=async url=>{if(url.includes('actions/runs?')){attempts++;return{ok:false,status:403,headers:{get:()=>null},json:async()=>({message:'Resource not accessible by integration'})};}return f.fetchImpl(url);};
 await assert.rejects(releaseWorkflowInventory({...options,state:f.state,fetchImpl,pause:async ms=>delays.push(ms)}),e=>e.category==='permission');
 assert.equal(attempts,1);assert.deepEqual(delays,[]);
});

test('a retried final direct refresh still exposes a validation failure instead of cached success',async()=>{
 const suites=[{...suite(1),status:'in_progress',conclusion:null}],direct={1:run(1,{status:'in_progress',conclusion:null})};
 const f=fixture({suites,checks:{101:[check(1)]},direct}),delays=[];let done=false,retries=0;
 const fetchImpl=async url=>{if(done&&url.endsWith('actions/runs/1')&&retries++===0)throw new TypeError('fetch failed');return f.fetchImpl(url);};
 await releaseWorkflowInventory({...options,state:f.state,fetchImpl,pause:async ms=>delays.push(ms)});
 done=true;suites[0]=suite(1);direct[1]=run(1,{conclusion:'failure'});
 const r=await releaseWorkflowInventory({...options,state:f.state,fetchImpl,pause:async ms=>delays.push(ms)});
 assert.equal(r.runs[0].conclusion,'failure');assert.deepEqual(delays,[1000]);assert.equal(retries,2);
});
