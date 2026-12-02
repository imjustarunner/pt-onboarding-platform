import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {communicationPathsChanged} from './check-communications-ci-release.mjs';

const deployments=new Set(['.github/workflows/deploy-backend.yml','.github/workflows/deploy-frontend.yml']);
const communications='.github/workflows/communications-read-regressions.yml';

export function mainValidationState(runs,candidate,{now=Date.now(),minimumIndexAgeMs=60000,requireCommunications=true}={}){
 const selected=runs.filter(r=>r.head_sha===candidate&&r.head_branch==='main'&&r.event==='push'&&!deployments.has(r.path));
 if(selected.some(r=>r.run_attempt>1))throw Error('A main validation was rerun at the same source; coordinator review is required.');
 const failed=selected.find(r=>r.status==='completed'&&r.conclusion!=='success');
 if(failed)throw Error(`Main validation ${failed.id} (${failed.name}) ${failed.conclusion}; production work is blocked.`);
 const critical=selected.filter(r=>r.path===communications);
 if(critical.length>1)throw Error('Duplicate main communications validations require coordinator review.');
 if(!selected.length||requireCommunications&&!critical.length)return {state:'pending',reason:'Exact required main validation is not indexed.'};
 if(new Set(selected.map(r=>r.path)).size!==selected.length)throw Error('Duplicate main validations require coordinator review.');
 const created=Math.min(...selected.map(r=>Date.parse(r.created_at)));
 if(!Number.isFinite(created)||now-created<minimumIndexAgeMs)return {state:'pending',reason:'Allow main validation indexing to settle.'};
 const pending=selected.filter(r=>r.status!=='completed');
 return pending.length?{state:'pending',pending:pending.map(r=>({id:r.id,name:r.name}))}
  :{state:'passed',runs:selected.map(r=>({id:r.id,path:r.path,name:r.name,head_sha:r.head_sha,event:r.event,conclusion:r.conclusion}))};
}

export async function verifyMainValidation({candidate,repository,token,fetchImpl=fetch,now=Date.now,
 pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),maxWaitMs=2700000,pollMs=10000,stableMs=30000,requireCommunications=true}={}){
 if(!/^[a-f0-9]{40}$/i.test(candidate||'')||!/^[-\w.]+\/[-\w.]+$/.test(repository||'')||!token)throw Error('Exact source, repository and scoped Actions token are required.');
 const started=now();let fingerprint=null,stableSince=now(),lastReport=0;
 while(true){
  const response=await fetchImpl(`https://api.github.com/repos/${repository}/actions/runs?head_sha=${candidate}&event=push&branch=main&per_page=100`,{
   headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw Error(`Main validation metadata unavailable (${response.status}); production work is blocked.`);
  const data=await response.json();
  if(!Array.isArray(data.workflow_runs)||Number(data.total_count)>100||Number(data.total_count)!==data.workflow_runs.length)throw Error('Complete main validation metadata is required; production work is blocked.');
  const state=mainValidationState(data.workflow_runs,candidate,{now:now(),requireCommunications});
  const current=data.workflow_runs.filter(r=>r.head_sha===candidate&&r.head_branch==='main'&&r.event==='push'&&!deployments.has(r.path)).map(r=>r.id).sort().join(',');
  if(current!==fingerprint){fingerprint=current;stableSince=now();}
  if(state.state==='passed'&&now()-stableSince>=stableMs)return {allObservedMainValidationsPassed:true,candidate,workflowCount:state.runs.length,indexStableMs:now()-stableSince,runs:state.runs};
  if(now()-started>=maxWaitMs)throw Error('Main validations are still missing or pending; production work is blocked.');
  if(now()-lastReport>=30000){console.log(JSON.stringify({mainValidationPending:true,candidate,pendingCount:state.pending?.length??null,indexSettled:now()-stableSince>=stableMs}));lastReport=now();}
  await pause(pollMs);
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const candidate=process.argv[2]||process.env.GITHUB_SHA;let requireCommunications=true;
  if(process.env.GITHUB_EVENT_NAME==='push'){
   const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
   if(/^[a-f0-9]{40}$/i.test(event.before||'')&&!/^0+$/.test(event.before))requireCommunications=communicationPathsChanged(execFileSync('git',['diff','--name-only',event.before,candidate],{encoding:'utf8',maxBuffer:4*1024*1024}).trim().split('\n'));
  }
  console.log(JSON.stringify(await verifyMainValidation({candidate,repository:process.env.GITHUB_REPOSITORY,token:process.env.GITHUB_TOKEN,requireCommunications})));
 }
 catch(error){console.error(error.message);process.exitCode=1;}
}
