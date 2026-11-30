import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {schedulingRevisionProblems} from './check-scheduling-revisions.mjs';

export function scopedWorkerProblems({candidate,service,version,revisions,now=Date.now(),minimumRetiredMs=60000,backendRun=null}){
 const errors=[];
 if(!/^[a-f0-9]{40}$/.test(candidate||''))return ['Valid source commit required.'];
 const live=(service.status?.traffic||[]).filter(t=>Number(t.percent)>0);
 if(live.length!==1||Number(live[0].percent)!==100)return ['Backend must have one100percent production revision.'];
 const current=live[0].revisionName;
 const currentConditions=revisions.find(r=>r.metadata?.name===current)?.status?.conditions||[];
 if(!currentConditions.some(c=>c.type==='Ready'&&c.status==='True')||!currentConditions.some(c=>c.type==='Active'&&c.status==='True'))errors.push('Current backend readiness and active infrastructure must be independently listed.');
 if(service.status?.latestReadyRevisionName!==current)errors.push('Backend production revision must be latest ready.');
 if(version?.ready!==true||version?.buildId!==candidate||version?.revision!==current)errors.push('Backend public readiness/source/revision mismatch.');
 if(backendRun&&(backendRun.status!=='completed'||backendRun.conclusion!=='success'||backendRun.head_sha!==candidate||!current.startsWith(`onboarding-backend-g${backendRun.id}a`)))errors.push('Matching backend deployment workflow must finish successfully first.');
 errors.push(...schedulingRevisionProblems(service,revisions));
 for(const revision of revisions){
  if(revision.metadata?.name===current)continue;
  const conditions=revision.status?.conditions||[];const active=conditions.find(c=>c.type==='Active');const ready=conditions.find(c=>c.type==='Ready');
  if(active?.status==='True')errors.push('A previous backend still has active infrastructure.');
  if(ready?.status==='True'){
   const retiredAt=Date.parse(active?.lastTransitionTime||'');
   if(active?.status!=='False'||active?.reason!=='Retired'||!Number.isFinite(retiredAt)||now-retiredAt<minimumRetiredMs)errors.push('Previous ready backend must be explicitly retired for60seconds.');
  }
 }
 return errors;
}
export async function waitScopedWorkerGate({read,candidate,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs=1200000,pollMs=5000,frontend=false,onWait=()=>{}}){
 const deadline=now()+timeoutMs;let attempts=0;
 do{
  try{const state=await read();const errors=scopedWorkerProblems({...state,candidate,now:now()});if(frontend&&!state.backendRun)errors.push('Backend workflow receipt required.');if(!errors.length)return {...state,verifiedAt:new Date(now()).toISOString(),attempts};onWait(errors[0]);}
  catch{onWait('Backend drain/readiness verification unavailable; frontend remains unpromoted.');}
  if(now()>=deadline)break;attempts++;await sleep(pollMs);
 }while(now()<=deadline);
 throw Error('Scope-aware backend/drained-worker barrier not satisfied. Frontend traffic must not be promoted.');
}
export function cloud(args,fields,{command='gcloud'}={}){
 // A mature service retains more than1000 revisions. Selected condition metadata
 // already exceeds Node's default1MiB child-process buffer; retain the full list.
 return JSON.parse(execFileSync(command,[...args,'--project=ptonboard-dev','--region=us-west3','--format=json('+fields+')'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024}));
}
async function readVersion(){const response=await fetch('https://app.itsco.health/api/app-version',{signal:AbortSignal.timeout(10000),headers:{'Cache-Control':'no-cache'}});if(!response.ok)throw Error('Backend readiness unavailable');return response.json();}
async function readBackendRun(candidate){
 const token=process.env.SCOPED_RELEASE_ACTIONS_TOKEN;if(!token)throw Error('Actions read token required.');
 const response=await fetch('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/workflows/deploy-backend.yml/runs?head_sha='+candidate+'&per_page=30',{signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Cache-Control':'no-cache'}});if(!response.ok)throw Error('Backend workflow metadata unavailable');
 const runs=(await response.json()).workflow_runs.filter(r=>r.head_sha===candidate&&r.head_branch==='main');if(!runs.length)throw Error('Backend workflow not indexed yet');const run=runs.sort((a,b)=>b.id-a.id)[0];
 if(run.status!=='completed'||run.conclusion!=='success')throw Error('Backend deployment/drain not complete.');
 return {id:run.id,status:run.status,conclusion:run.conclusion,head_sha:run.head_sha,html_url:run.html_url};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,candidate]=process.argv.slice(2);const frontend=mode==='frontend';
 try{
  if(!['backend','frontend'].includes(mode))throw Error('Choose backend or frontend barrier.');
  let lastNotice=0;
  const result=await waitScopedWorkerGate({candidate,frontend,read:async()=>{
   const backendRun=frontend?await readBackendRun(candidate):null;
   const service=cloud(['run','services','describe','onboarding-backend'],'status.traffic,status.latestReadyRevisionName,spec.template.metadata.annotations');
   const revisions=cloud(['run','revisions','list','--service=onboarding-backend'],'metadata.name,metadata.annotations,status.conditions');
   return {service,revisions,version:await readVersion(),backendRun};
  },onWait:message=>{if(Date.now()-lastNotice>=30000){console.log(message);lastNotice=Date.now();}}});
  const proof={verifiedAt:result.verifiedAt,sourceCommit:candidate,mode,backendRevision:result.version.revision,backendTrafficPercent:100,allOldReadyWorkersExplicitlyRetired:true,minimumRetiredSeconds:60,backendWorkflow:result.backendRun,retiredRevisions:result.revisions.filter(r=>r.metadata.name!==result.version.revision).map(r=>({name:r.metadata.name,active:(r.status?.conditions||[]).find(c=>c.type==='Active')})),applicationRecordsRead:false,resourceOrRecordWrites:0};
  fs.writeFileSync(`/tmp/scoped-termination-${mode}-barrier.json`,JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify({scopeAwareBackendBarrierPassed:true,mode,backendRevision:proof.backendRevision,oldWorkersRetired:true,minimumRetiredSeconds:60,backendWorkflowRunId:result.backendRun?.id||null}));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
