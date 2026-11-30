import {pathToFileURL} from 'node:url';
export function draftReadinessProblem(version,commit,revision){
 if(version?.buildId!==commit||version.revision!==revision||version.ready!==true)return 'The candidate source/revision is not ready.';
 const draft=version.schedulingDraftStorage;
 if(draft?.migration!=='1903_scheduling_work_drafts'||draft.tableReady!==true||draft.encryptionReady!==true||draft.ready!==true)return 'Scheduling draft schema and existing encryption must be ready before promotion.';
 return null;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [url,commit,revision]=process.argv.slice(2);const parsed=new URL(url);if(parsed.protocol!=='https:')throw Error('HTTPS candidate URL required.');
 let problem;
 for(let attempt=0;attempt<18;attempt++){
  try{const response=await fetch(url.replace(/\/$/,'')+'/api/app-version',{redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Cache-Control':'no-cache'}});problem=response.ok?draftReadinessProblem(await response.json(),commit,revision):'Candidate version metadata is unavailable.';}catch{problem='Candidate version metadata is unavailable.';}
  if(!problem){console.log(JSON.stringify({schedulingDraftStorageVerified:true,migration:'1903_scheduling_work_drafts',commit,revision}));break;}
  if(attempt===17)throw Error(problem);
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
}
