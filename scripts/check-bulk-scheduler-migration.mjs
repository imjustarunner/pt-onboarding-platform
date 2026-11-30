import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const migrationAnchor='7801690b8636399e5b672ce3fd7bbda849645497';
export const migrationContext='release/ptonboard-dev/migration1901';
export const migrationSourceHash=createHash('sha256').update(fs.readFileSync(new URL('../database/migrations/1901_itsco_open_session_booking.sql',import.meta.url))).digest('hex');
export const migrationDescription=`1901 verified; source sha256 ${migrationSourceHash}`;

export function migrationStatusProblem(statuses){
 if(!Array.isArray(statuses))return 'Migration status response is invalid.';
 const matching=statuses.filter(s=>s?.context===migrationContext).sort((a,b)=>Number(b.id)-Number(a.id));
 const current=matching[0];
 if(!current || current.state!=='success')return 'Verified production migration1901 is pending.';
 if(current.creator?.login!=='imjustarunner')return 'Migration status has an unexpected execution identity.';
 if(current.description!==migrationDescription)return 'Migration status does not match the exact committed SQL.';
 try{
  const link=new URL(current.target_url);
  if(link.origin!=='https://console.cloud.google.com' || link.pathname!=='/sql/instances/ptonboard-mysql/operations' || link.searchParams.get('project')!=='ptonboard-dev')return 'Migration status has the wrong production target.';
 }catch{return 'Migration operation reference is missing.';}
 return null;
}

export async function waitForMigration({token,fetcher=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs=20*60*1000}={}){
 if(!token)throw Error('A scoped GitHub statuses-read token is required.');
 const end=Date.now()+timeoutMs;let last;
 do{
  let problem='Migration verification metadata is temporarily unavailable.';
  try{
   const response=await fetcher(`https://api.github.com/repos/imjustarunner/pt-onboarding-platform/commits/${migrationAnchor}/statuses?per_page=100&release_check=${Date.now()}`,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','Cache-Control':'no-cache'}});
   if(response.ok)problem=migrationStatusProblem(await response.json());
  }catch{}
  if(!problem){console.log(JSON.stringify({bulkSchedulerMigration1901Verified:true,sourceSha256:migrationSourceHash,environment:'ptonboard-dev',migrationAnchor}));return true;}
  if(problem!==last){console.log(problem);last=problem;}
  if(Date.now()>=end)break;
  await pause(10000);
 }while(Date.now()<end);
 throw Error('Frontend remains unpromoted: verified production migration1901 is required after backend promotion.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 await waitForMigration({token:process.env.SCOPED_RELEASE_ACTIONS_TOKEN});
}
