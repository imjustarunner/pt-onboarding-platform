// Supplement the eventually consistent Actions list with the commit's check suites.
// Every discovered result is verified against its direct workflow record.
export async function releaseWorkflowInventory({candidate,repository,token,fetchImpl=fetch}={}){
 if(!/^[a-f0-9]{40}$/i.test(candidate||'')||!/^[-\w.]+\/[-\w.]+$/.test(repository||'')||!token)throw Error('Exact release identity required.');
 const base=`https://api.github.com/repos/${repository}/`;
 const get=async path=>{const r=await fetchImpl(base+path,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000),redirect:'error'});if(!r.ok)throw Error(`Cannot verify release workflows (${r.status}); production work is blocked.`);return r.json();};
 const [listed,suites]=await Promise.all([get(`actions/runs?head_sha=${candidate}&event=push&branch=main&per_page=100`),get(`commits/${candidate}/check-suites?per_page=100`)]);
 if(!Array.isArray(listed.workflow_runs)||listed.total_count!==listed.workflow_runs.length||listed.total_count>100||!Array.isArray(suites.check_suites)||suites.total_count!==suites.check_suites.length||suites.total_count>100)throw Error('Complete metadata with no verifiable truncation is required; production work is blocked.');
 const main=suites.check_suites.filter(s=>s.app?.slug==='github-actions'&&s.head_branch==='main');
 const unresolved=[];
 const discovered=await Promise.all(main.map(async suite=>{
  if(suite.head_sha!==candidate||!Number.isSafeInteger(suite.id))throw Error('Check suite belongs to another source; production work is blocked.');
  const checks=await get(`check-suites/${suite.id}/check-runs?per_page=100`);
  if(!Array.isArray(checks.check_runs)||checks.total_count!==checks.check_runs.length||checks.total_count>100)throw Error('Complete check records required; production work is blocked.');
  if(!checks.check_runs.length){unresolved.push(suite.id);return [];}
  const ids=new Set();
  for(const c of checks.check_runs){
   const u=new URL(c.details_url);const prefix=`/${repository}/actions/runs/`;if(u.origin!=='https://github.com'||!u.pathname.startsWith(prefix))throw Error('Untrusted workflow reference; production work is blocked.');
   const id=u.pathname.slice(prefix.length).split('/')[0];if(!/^[1-9][0-9]*$/.test(id))throw Error('Invalid workflow reference; production work is blocked.');ids.add(id);
  }
  return Promise.all([...ids].map(async id=>{const r=await get('actions/runs/'+id);if(String(r.id)!==id||r.head_sha!==candidate||r.head_branch!=='main'||r.check_suite_id!==suite.id)throw Error('Direct workflow does not match its exact main check suite; production work is blocked.');return r;}));
 }));
 const runs=new Map();
 for(const r of [...listed.workflow_runs,...discovered.flat()]){
  const old=runs.get(r.id);if(old&&['path','head_sha','head_branch','event','run_attempt'].some(k=>old[k]!==r[k]))throw Error('Inconsistent workflow identity; production work is blocked.');runs.set(r.id,r);
 }
 return{runs:[...runs.values()],unresolvedMainCheckSuites:unresolved};
}
