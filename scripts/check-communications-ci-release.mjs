import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const workflow='.github/workflows/communications-read-regressions.yml';
export function communicationPathsChanged(paths){
 return paths.some(p=>p.startsWith('backend/src/services/')||/^backend\/src\/models\/Communication[^/]*\.js$/.test(p)||/^backend\/vitest\.communications-read[^/]*\.js$/.test(p)||p.startsWith('frontend/src/components/messages/')||p==='frontend/vitest.communications-read.config.js'||p===workflow);
}
export function communicationRunState(runs,candidate){
 const matching=runs.filter(r=>r.path===workflow&&r.event==='push'&&r.head_branch==='main'&&r.head_sha===candidate);
 if(matching.some(r=>r.run_attempt>1))throw Error('Communications validation was rerun at the same source commit. Review its original failure before release.');
 const failed=matching.find(r=>r.status==='completed'&&r.conclusion!=='success');
 if(failed)throw Error(`Communications validation ${failed.id} ${failed.conclusion}; production promotion is blocked.`);
 if(matching.length>1)throw Error('Multiple main communications runs require coordinator review.');
 if(!matching.length)return {state:'missing'};
 const run=matching[0];return run.status==='completed'?{state:'passed',runId:run.id,url:run.html_url}:{state:'pending',runId:run.id};
}
export async function verifyCommunicationCi({candidate,repository,token,required=true,fetchImpl=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,maxWaitMs=900000,pollMs=10000}={}){
 if(!/^[a-f0-9]{40}$/i.test(candidate||'')||!/^[-\w.]+\/[-\w.]+$/.test(repository||'')||!token)throw Error('Exact source, repository and scoped Actions token are required.');
 const started=now();
 while(true){
  const response=await fetchImpl(`https://api.github.com/repos/${repository}/actions/runs?head_sha=${candidate}&event=push&per_page=100`,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw Error(`Cannot verify communications CI (${response.status}); production promotion is blocked.`);
  const data=await response.json();if(!Array.isArray(data.workflow_runs))throw Error('Actions returned no verifiable workflow result.');
  const state=communicationRunState(data.workflow_runs,candidate);
  if(state.state==='passed')return {communicationsMainCiPassed:true,candidate,runId:state.runId,url:state.url};
  if(state.state==='missing'&&!required)return {communicationsMainCiRequired:false,candidate,reason:'No communications inputs changed and no main communications run exists.'};
  if(now()-started>=maxWaitMs)throw Error('Communications main CI is still missing or pending; production promotion is blocked.');
  await pause(pollMs);
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const candidate=process.argv[2]||process.env.GITHUB_SHA;let required=true;
  if(process.env.GITHUB_EVENT_NAME==='push'){
   const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
   if(/^[a-f0-9]{40}$/i.test(event.before||'')&&!/^0+$/.test(event.before)){
    const paths=execFileSync('git',['diff','--name-only',event.before,candidate],{encoding:'utf8',maxBuffer:4*1024*1024}).trim().split('\n');required=communicationPathsChanged(paths);
   }
  }
  const result=await verifyCommunicationCi({candidate,repository:process.env.GITHUB_REPOSITORY,token:process.env.GITHUB_TOKEN,required});console.log(JSON.stringify(result));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
