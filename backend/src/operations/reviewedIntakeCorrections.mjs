import {open,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Compute} from 'google-auth-library';
import {isReviewedIntake,reviewedIntakeRoot,reviewedIntakeLeaf} from '../services/reviewedIntakeScope.service.js';

export function selectRecords({mode,agencyId,worklist,previous,leafHashes,check=isReviewedIntake}) {
  if (!['preview','validate','apply','verify'].includes(mode) || !Number.isSafeInteger(agencyId) || agencyId<=0
    || !Array.isArray(leafHashes) || !leafHashes.length || leafHashes.some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v)) || new Set(leafHashes).size!==leafHashes.length
    || !Array.isArray(worklist?.records)) throw Error('Invalid correction scope.');
  const selected=new Map();
  for (const row of worklist.records) {
    const match=/^(\d+):(\d+):intake_(confirmed|suggested):(\d+)$/.exec(row.key);
    if (!match) throw Error('Invalid protected worklist entry.');
    if (Number(match[1])!==agencyId || match[3]!=='confirmed') continue;
    const clientId=Number(match[2]),draftId=Number(match[4]);
    if (!leafHashes.includes(reviewedIntakeLeaf({agencyId,clientId,draftId,source:'confirmed'}))) continue;
    if (!check({agencyId,clientId,draftId,source:'confirmed',proof:row.proof}) || selected.has(draftId)) throw Error('Invalid or duplicate scope proof.');
    selected.set(draftId,{clientId,draftId,reviewProof:row.proof});
  }
  if(selected.size!==leafHashes.length) throw Error('The protected worklist does not contain all granted records.');
  if(mode==='preview')return [...selected.values()];
  const allowed={validate:['preview'],apply:['validate'],verify:['validate','apply']};
  if(previous?.root!==reviewedIntakeRoot || previous.agencyId!==agencyId || !allowed[mode].includes(previous.mode)
    || !Array.isArray(previous.results)) throw Error('A prior receipt for the same agency and operation is required.');
  const chosen=[],seen=new Set();
  for(const result of previous.results){
    const ref=selected.get(result.draftId);
    if(!ref || ref.clientId!==result.clientId || seen.has(ref.draftId))throw Error('Prior receipt differs from worklist.');
    seen.add(ref.draftId);
    if(!['draft_correction',...(mode==='verify'?['draft_corrected','verify_before_retry']:[])].includes(result.disposition))continue;
    if(!/^[a-f0-9]{64}$/.test(result.sourceHash || ''))throw Error('Prior receipt needs a snapshot hash.');
    chosen.push({...ref,sourceHash:result.sourceHash});
  }
  return chosen;
}

// Run only in the dedicated attached workload. No local user credential,
// password, key file or service account impersonation is used.
async function main([mode,agency,worklistPath,outputPath,priorPath]) {
  const agencyId=Number(agency);
  const audience=process.env.REVIEWED_INTAKE_AUTOMATION_AUDIENCE;
  const target=new URL(audience);
  if(target.protocol!=='https:' || target.username || target.password || target.search || target.hash
    || target.pathname!=='/api/codex-assistant/reviewed-intakes')throw Error('Invalid clinical correction audience.');
  const read=async path=>JSON.parse(await readFile(path,'utf8'));
  const leafHashes=JSON.parse(process.env.REVIEWED_INTAKE_AUTOMATION_LEAF_HASHES || '{}')[String(agencyId)];
  const records=selectRecords({mode,agencyId,leafHashes,worklist:await read(worklistPath),previous:priorPath?await read(priorPath):null});
  const output=await open(outputPath,'wx',0o600);
  const receipt={mode,agencyId,root:reviewedIntakeRoot,startedAt:new Date().toISOString(),requested:records.length,results:[]};
  const workload=new Compute();
  try{
    for(let start=0;start<records.length;start+=25){
      const batch=records.slice(start,start+25);
      const token=await workload.fetchIdToken(audience);
      const response=await fetch(audience+'/'+mode,{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),
        headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({agencyId,records:batch})});
      if(!response.ok)throw Error('Correction service returned a non-success status.');
      const {results}=await response.json();
      if(!Array.isArray(results)||results.length>batch.length)throw Error('Invalid correction receipt.');
      for(const [index,result] of results.entries()){
        const ref=batch[index];
        if(ref.clientId!==result.clientId || ref.draftId!==result.draftId)throw Error('Receipt scope differs from request.');
        receipt.results.push({...result,sourceHash:result.sourceHash || ref.sourceHash});
      }
      if(results.length!==batch.length || results.some(r=>['grant_expired','verify_before_retry'].includes(r.disposition)))throw Error('Batch interrupted.');
    }
    receipt.complete=true;
  } finally {
    receipt.completedAt=new Date().toISOString();
    try{await output.writeFile(JSON.stringify(receipt));await output.sync();}finally{await output.close();}
  }
  const counts={};
  for(const result of receipt.results)counts[result.disposition]=(counts[result.disposition]||0)+1;
  console.log(JSON.stringify({mode,requested:receipt.requested,counts}));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  main(process.argv.slice(2)).catch(()=>{console.error('Correction batch stopped. Keep the protected receipt and verify against the preceding validation before retrying any write.');process.exitCode=1;});
}
