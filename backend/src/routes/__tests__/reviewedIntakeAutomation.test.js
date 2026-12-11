import express from 'express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { selectRecords } from '../../operations/reviewedIntakeCorrections.mjs';
import {createHash} from 'node:crypto';
import { reviewedIntakeRoot,reviewedIntakeLeaf,isReviewedIntake } from '../../services/reviewedIntakeScope.service.js';
import { reviewedIntakeAutomationRouter } from '../reviewedIntakeAutomation.routes.js';

const leaf=draftId=>reviewedIntakeLeaf({agencyId:2,clientId:5,draftId,source:'confirmed'});
const grant = { agencyId:2, subject:'81111', email:'synthetic@synthetic.iam.gserviceaccount.com',
  root:reviewedIntakeRoot, leafHashes:[leaf(7),leaf(8)], expiresAt:'2099-01-01', operations:['preview','validate','apply','verify'] };
const audience = 'https://synthetic.invalid/api/codex-assistant/reviewed-intakes';
let env, server, origin, identity;
const digest='a'.repeat(64);
const inputs=[{clientId:5,draftId:7,reviewProof:['synthetic'],sourceHash:digest}];
const execute=vi.fn(), verify=vi.fn(),checkProof=vi.fn();
const request=(mode,records=inputs,agencyId=2)=>fetch(origin+'/'+mode,{method:'POST',
  headers:{authorization:'Bearer synthetic-fixture','content-type':'application/json'},
  body:JSON.stringify({agencyId,records})});
beforeAll(async()=>{
  env={REVIEWED_INTAKE_AUTOMATION_ENABLED:'true',REVIEWED_INTAKE_AUTOMATION_AUDIENCE:audience};
  const app=express();
  app.use(express.json());
  app.use(reviewedIntakeAutomationRouter({env,identityVerifier:async(_t,a)=>a===audience?identity:null,
    checkProof,execute,verify}));
  await new Promise((resolve,reject)=>{server=app.listen(0,'127.0.0.1',resolve);server.on('error',reject)});
  origin='http://127.0.0.1:'+server.address().port;
});
afterAll(async()=>{if(server?.listening)await new Promise(resolve=>server.close(resolve));});
beforeEach(()=>{
  vi.clearAllMocks();
  checkProof.mockImplementation(({agencyId,proof,source})=>agencyId===2 && proof?.[0]==='synthetic' && source==='confirmed');
  env.REVIEWED_INTAKE_AUTOMATION_ENABLED='true';
  env.REVIEWED_INTAKE_AUTOMATION_GRANTS=JSON.stringify([grant]);
  identity={email:grant.email,sub:grant.subject,email_verified:true,exp:Date.now()/1000+300};
  execute.mockResolvedValue({disposition:'draft_correction',sourceHash:digest,diagnoses:[{code:'sensitive fixture'}],removedPositions:[1,2]});
});
it('checks the complete batch before a write and rejects duplicate intake references',async()=>{
  expect((await request('apply',[...inputs,{...inputs[0],draftId:8,reviewProof:[]}])).status).toBe(403);
  expect((await request('apply',[...inputs,...inputs])).status).toBe(400);
  expect(execute).not.toHaveBeenCalled();
});
it.each([{agencyId:4},{email:'wrong@synthetic.iam.gserviceaccount.com'},{subject:'911'},{expiresAt:'2000-01-01'},{root:'other'},{operations:['verify']}])('enforces each grant restriction %j',async(change)=>{
  env.REVIEWED_INTAKE_AUTOMATION_GRANTS=JSON.stringify([{...grant,...change}]);
  expect((await request('apply')).status).toBe(403);
  expect(execute).not.toHaveBeenCalled();
});
it.each([{exp:0},{exp:undefined},{sub:'1'},{email_verified:false},{email:'synthetic@example.test'}])('requires a current verified machine identity %j',async(change)=>{
  identity={...identity,...change};
  expect((await request('preview')).status).toBe(403);
  expect(execute).not.toHaveBeenCalled();
});
it('is disabled unless explicitly enabled and cannot accept a suggested list',async()=>{
  env.REVIEWED_INTAKE_AUTOMATION_ENABLED='false';
  expect((await request('preview')).status).toBe(404);
  env.REVIEWED_INTAKE_AUTOMATION_ENABLED='true';
  expect((await request('preview',[{...inputs[0],source:'suggested'}])).status).toBe(403);
  expect(execute).not.toHaveBeenCalled();
});
it('bulk previews and validates the snapshot, and suppresses diagnosis text in the receipt',async()=>{
  const response=await request('preview',[...inputs,{...inputs[0],draftId:8}]);
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body.results).toHaveLength(2);
  expect(body.results[0]).toMatchObject({disposition:'draft_correction',removedCount:2});
  expect(body.results[0].diagnoses).toBeUndefined();
  const changed=await (await request('validate',[{...inputs[0],sourceHash:'b'.repeat(64)}])).json();
  expect(changed.results[0].disposition).toBe('source_changed');
});
it('passes the verified actor to execution and verifies the committed receipt under the same principal',async()=>{
  const actor={kind:'google_service_account',userId:null,subject:grant.subject,email:grant.email};
  await request('apply');
  expect(execute).toHaveBeenCalledWith(expect.objectContaining({actor,apply:true,sourceHash:digest,source:'confirmed'}));
  verify.mockResolvedValue({disposition:'persisted',auditId:12});
  const result=await (await request('verify')).json();
  expect(result.results[0]).toMatchObject({disposition:'persisted',auditId:12});
  expect(verify).toHaveBeenCalledWith(expect.objectContaining({actor,sourceHash:digest}));
});
it('ends an uncertain batch at the affected record and supports independent verification before retry',async()=>{
  execute.mockRejectedValueOnce(Error('simulated interrupted response'));
  const result=await (await request('apply',[...inputs,{...inputs[0],draftId:8}])).json();
  expect(result.results).toEqual([{clientId:5,draftId:7,disposition:'verify_before_retry'}]);
  expect(execute).toHaveBeenCalledTimes(1);
});

it('builds the executable manifest only from validated unsigned confirmed members of the approved practice',()=>{
  const worklist={records:['2:5:intake_confirmed:7','2:5:intake_suggested:7','4:6:intake_confirmed:8','2:8:intake_confirmed:9'].map(key=>({key,proof:['synthetic']}))};
  const common={agencyId:2,worklist,leafHashes:[leaf(7),reviewedIntakeLeaf({agencyId:2,clientId:8,draftId:9,source:'confirmed'})],check:()=>true};
  expect(selectRecords({...common,mode:'preview'})).toHaveLength(2);
  expect(selectRecords({...common,mode:'preview',leafHashes:[leaf(7)]})).toHaveLength(1);
  expect(()=>selectRecords({...common,mode:'preview',leafHashes:[leaf(8)]})).toThrow('does not contain all granted records');
  const previous={agencyId:2,root:reviewedIntakeRoot,mode:'validate',results:[
    {clientId:5,draftId:7,sourceHash:digest,disposition:'draft_correction'},
    {clientId:8,draftId:9,sourceHash:digest,disposition:'signed_amendment_required'}]};
  expect(selectRecords({...common,mode:'apply',previous})).toEqual([{clientId:5,draftId:7,reviewProof:['synthetic'],sourceHash:digest}]);
  expect(()=>selectRecords({...common,mode:'apply',previous:{...previous,mode:'preview'}})).toThrow();
  expect(selectRecords({...common,mode:'verify',previous})).toHaveLength(1);
});

it.each(['preview','validate','apply','verify'])('rejects a second valid proof outside the exact workload grant before any chart lookup in %s',async(mode)=>{
 const other=leaf(8),authorized=leaf(7);
 const root=createHash('sha256').update('pair:'+ [authorized,other].sort().join(':')).digest('hex');
 // Exercise real Merkle proofs against a synthetic root and the actual grant middleware.
 const valid=(draftId,proof)=>isReviewedIntake({agencyId:2,clientId:5,draftId,source:'confirmed',proof},root);
 expect(valid(7,[other])).toBe(true);
 expect(valid(8,[authorized])).toBe(true);
 env.REVIEWED_INTAKE_AUTOMATION_GRANTS=JSON.stringify([{...grant,leafHashes:[authorized]}]);
 checkProof.mockImplementation(candidate=>isReviewedIntake(candidate,root));
 const batch=[{...inputs[0],reviewProof:[other]},{...inputs[0],draftId:8,reviewProof:[authorized]}];
 expect((await request(mode,batch)).status).toBe(403);
 expect(execute).not.toHaveBeenCalled();
 expect(verify).not.toHaveBeenCalled();
});
it.each([null,[],['malformed']].map(value=>[value]))('refuses a grant without explicit valid leaf hashes',async(leafHashes)=>{
 env.REVIEWED_INTAKE_AUTOMATION_GRANTS=JSON.stringify([{...grant,leafHashes}]);
 expect((await request('apply')).status).toBe(403);
 expect(execute).not.toHaveBeenCalled();
});
