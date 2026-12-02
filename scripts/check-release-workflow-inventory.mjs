// Supplement delayed Actions listings without polling every completed job.
// Cached records are provisional: final approval always refreshes exact run records.
const processState=new Map();
const deployments=new Set(['.github/workflows/deploy-backend.yml','.github/workflows/deploy-frontend.yml']);
export async function releaseWorkflowInventory({candidate,repository,token,fetchImpl=fetch,state=processState,requiredPaths=null,minimumPollMs=fetchImpl===globalThis.fetch?30000:0,now=Date.now,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(!/^[a-f0-9]{40}$/i.test(candidate||'')||!/^[-\w.]+\/[-\w.]+$/.test(repository||'')||!token)throw Error('Exact release identity required.');
 const pollKey=`${repository}:${candidate}:last-read-start`,previousRead=state.get(pollKey);if(Number.isFinite(previousRead)&&now()-previousRead<minimumPollMs)await pause(minimumPollMs-(now()-previousRead));state.set(pollKey,now());
 const base=`https://api.github.com/repos/${repository}/`;
 const get=async path=>{
  let r;
  for(let attempt=0;;attempt++){
   try{r=await fetchImpl(base+path,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000),redirect:'error'});break;}
   catch(error){
    if(!['TypeError','AbortError','TimeoutError'].includes(error?.name))throw error;
    if(attempt===2)throw Object.assign(Error('Cannot verify release workflows (transport); production work is blocked.'),{code:'GITHUB_METADATA_UNAVAILABLE',category:'transport'});
    console.warn(`GitHub metadata transport unavailable; retrying verified GET (${attempt+1}/2).`);
    await pause(1000*(attempt+1));
   }
  }
  if(!r.ok){
   let message='';try{message=String((await r.json()).message||'').toLowerCase();}catch{}
   const value=name=>{const s=r.headers?.get?.(name);return /^[0-9]{1,16}$/.test(s||'')?Number(s):null;};
   const remaining=value('x-ratelimit-remaining'),reset=value('x-ratelimit-reset'),retryAfter=value('retry-after');
   const category=remaining===0?'rate_limit':message.includes('secondary rate limit')?'secondary_rate_limit':message.includes('resource not accessible')?'permission':r.status===401?'authentication':'http_error';
   throw Object.assign(Error(`Cannot verify release workflows (${r.status}; ${category}); production work is blocked.`),{code:'GITHUB_METADATA_UNAVAILABLE',httpStatus:r.status,category,rateRemaining:remaining,rateReset:reset,retryAfter});
  }
  return r.json();
 };
 const [listed,suites]=await Promise.all([get(`actions/runs?head_sha=${candidate}&event=push&branch=main&per_page=100`),get(`commits/${candidate}/check-suites?per_page=100`)]);
 if(!Array.isArray(listed.workflow_runs)||listed.total_count!==listed.workflow_runs.length||listed.total_count>100||!Array.isArray(suites.check_suites)||suites.total_count!==suites.check_suites.length||suites.total_count>100)throw Error('Complete metadata with no verifiable truncation is required; production work is blocked.');
 const main=suites.check_suites.filter(s=>s.app?.slug==='github-actions'&&s.head_branch==='main'),unresolved=[],fresh=new Set(),owners=new Map();
 const direct=async(id,suite)=>{
  const r=await get('actions/runs/'+id);if(String(r.id)!==String(id)||r.head_sha!==candidate||r.head_branch!=='main'||r.check_suite_id!==suite.id)throw Error('Direct workflow does not match its exact main check suite; production work is blocked.');fresh.add(r.id);return r;
 };
 const discovered=await Promise.all(main.map(async suite=>{
  if(suite.head_sha!==candidate||!Number.isSafeInteger(suite.id))throw Error('Check suite belongs to another source; production work is blocked.');
  const key=`${repository}:${candidate}:${suite.id}`;let saved=state.get(key);
  if(!saved){
   const checks=await get(`check-suites/${suite.id}/check-runs?per_page=100`);
   if(!Array.isArray(checks.check_runs)||checks.total_count!==checks.check_runs.length||checks.total_count>100)throw Error('Complete check records required; production work is blocked.');
   if(!checks.check_runs.length){unresolved.push(suite.id);return [];}
   const ids=new Set();for(const c of checks.check_runs){const u=new URL(c.details_url),prefix=`/${repository}/actions/runs/`;if(u.origin!=='https://github.com'||!u.pathname.startsWith(prefix))throw Error('Untrusted workflow reference; production work is blocked.');const id=u.pathname.slice(prefix.length).split('/')[0];if(!/^[1-9][0-9]*$/.test(id))throw Error('Invalid workflow reference; production work is blocked.');ids.add(id);}
   saved=await Promise.all([...ids].map(id=>direct(id,suite)));state.set(key,saved);
  }
  for(const r of saved)owners.set(r.id,{suite,key});
  return saved.map(r=>fresh.has(r.id)?r:{...r,status:suite.status||r.status,conclusion:suite.conclusion===undefined?r.conclusion:suite.conclusion});
 }));
 const runs=new Map();for(const r of [...listed.workflow_runs,...discovered.flat()]){
  const old=runs.get(r.id);if(old&&['path','head_sha','head_branch','event','run_attempt'].some(k=>old[k]!==r[k]))throw Error('Inconsistent workflow identity; production work is blocked.');
  if(old?.status==='completed'&&old.conclusion&&old.conclusion!=='success'&&r.status==='completed'&&r.conclusion==='success')throw Error('Contradictory terminal workflow outcomes; production work is blocked.');runs.set(r.id,r);
 }
 const relevant=[...runs.values()].filter(r=>r.head_sha===candidate&&r.head_branch==='main'&&r.event==='push'&&!deployments.has(r.path)&&(!requiredPaths||requiredPaths.includes(r.path)));
 // Waiting on other jobs uses fresh suite state, not repeated full job scans.
 // At the moment approval could pass, refresh every relevant cached run so a
 // rerun, permission revocation or late failure cannot hide behind the cache.
 const allReady=relevant.length&&relevant.every(r=>r.status==='completed'&&r.conclusion==='success')&&(!unresolved.length||requiredPaths);
 const mustRefresh=allReady?relevant:relevant.filter(r=>r.path==='.github/workflows/communications-read-regressions.yml'&&r.status==='completed'&&r.conclusion==='success');
 await Promise.all(mustRefresh.filter(r=>owners.has(r.id)&&!fresh.has(r.id)).map(async r=>{const owner=owners.get(r.id),latest=await direct(r.id,owner.suite);runs.set(r.id,latest);const saved=state.get(owner.key);state.set(owner.key,saved.map(x=>x.id===r.id?latest:x));}));
 return{runs:[...runs.values()],unresolvedMainCheckSuites:unresolved};
}
