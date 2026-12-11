import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({access:vi.fn(),chart:vi.fn(),coverage:vi.fn(),ledger:vi.fn(),audit:vi.fn(),db:{execute:vi.fn(),beginTransaction:vi.fn(),rollback:vi.fn(),commit:vi.fn()}}));
vi.mock('../../services/narrivaAccess.service.js',()=>({requireNarrivaClient:m.access}));
vi.mock('../../services/safetyPlans/access.js',()=>({clientAccess:m.chart}));
vi.mock('../../services/intakeDraftMutationLock.service.js',()=>({intakeDraftDatabase:()=>m.db,withIntakeDraftMutationLock:async(_id,fn)=>fn()}));
vi.mock('../../services/intakeSectionAmendment.service.js',()=>({readIntakeAmendments:m.ledger}));
vi.mock('../../services/clientPrimaryCoverage.service.js',()=>({clientPrimaryCoverage:m.coverage}));
vi.mock('../../services/noteAidChartAudit.service.js',()=>({logNoteAidChartEvent:m.audit}));
vi.mock('../../services/clinicalNoteCrypto.service.js',()=>({maybeDecryptNotePayload:x=>x,maybeEncryptNotePayload:()=>'<encrypted fixture>'}));
vi.mock('../../services/reviewedIntakeScope.service.js',async original=>({...await original(),isReviewedIntake:({proof})=>proof==='synthetic-scope'}));
import {importedIntakeDiagnosisRepair} from '../importedIntakeDiagnosisRepair.controller.js';
let row,stored,failed;
const invoke=async(extra={})=>{
 const req={user:{id:17,role:'admin'},params:{id:'2',draftId:'3'},body:{agencyId:4,source:'confirmed',reviewProof:'synthetic-scope',...extra}};
 const res={json:vi.fn(),set:vi.fn().mockReturnThis()},next=vi.fn();await importedIntakeDiagnosisRepair(req,res,next);
 return {data:res.json.mock.calls[0]?.[0],error:next.mock.calls[0]?.[0]};
};
beforeEach(()=>{
 vi.clearAllMocks();failed=false;stored=null;
 row={client_id:2,id:3,agency_id:4,status:'ready',session_context_enc:JSON.stringify({source:'client_records_import',dateOfService:'2026-12-01'}),
  service_code:'H0031',confirmed_dx_json:JSON.stringify({diagnoses:[{code:'90791'},{code:'R69',justification:'Synthetic documented rationale'}]})};
 m.chart.mockResolvedValue({agency_id:4});m.coverage.mockResolvedValue({program:'medicaid'});m.ledger.mockResolvedValue({sourceHash:'original',amendments:[]});
 m.db.execute.mockImplementation(async(sql,args)=>{
   if(sql.startsWith('SELECT *'))return [[row]];
   if(sql.includes('INTO security_evidence'))return [{insertId:271}];
   if(sql.includes('INTO user_activity_log'))return [{insertId:321}];
   if(sql.includes('INTO client_diagnosis_confirmations')){if(failed)throw Error('audit failure');return [{insertId:4}];}
   if(sql.startsWith('UPDATE client_intake')){stored=args[0];return [{affectedRows:1}];}
   if(sql.startsWith('SELECT confirmed_dx'))return [[{confirmed_dx_json:stored}]];
   throw Error('Unexpected query');
 });
});
it('writes and verifies a scoped draft with the signed-in actor and a protected before/after receipt',async()=>{
 const {data}=await invoke();expect(data.disposition).toBe('draft_correction');
 expect((await invoke({apply:true,sourceHash:data.sourceHash})).data).toMatchObject({auditId:321,disposition:'draft_corrected'});
 expect(m.db.execute).toHaveBeenCalledWith(expect.stringContaining('INTO user_activity_log'),[17,4,expect.stringContaining('encrypted fixture')]);
 expect(m.chart).toHaveBeenCalledWith(expect.objectContaining({id:17}),2,{write:true});
});
it('makes no write when coverage changes after preview',async()=>{
 const {data}=await invoke();m.coverage.mockResolvedValue({program:'commercial'});
 expect((await invoke({apply:true,sourceHash:data.sourceHash})).error.status).toBe(409);expect(stored).toBeNull();
});
it('retains original finalized and already-amended source records',async()=>{
 const {data}=await invoke();row.status='final';
 expect((await invoke()).data.disposition).toBe('signed_amendment_required');
 expect((await invoke({apply:true,sourceHash:data.sourceHash})).error.status).toBe(409);
 m.ledger.mockResolvedValue({amendments:[{approved_at:'2026-12-05',changes:[{key:'__diagnoses'}]}]});
 expect((await invoke()).data.reason).toBe('existing_diagnosis_or_pending_amendment');expect(stored).toBeNull();
});
it('rolls back if recording the correction history fails',async()=>{
 const {data}=await invoke();failed=true;
 expect((await invoke({apply:true,sourceHash:data.sourceHash})).error.message).toBe('audit failure');
 expect(m.db.rollback).toHaveBeenCalled();expect(stored).toBeNull();
});
it('denies a mismatched chart before opening a transaction',async()=>{
 m.chart.mockResolvedValue({agency_id:10});expect((await invoke()).error.status).toBe(403);expect(m.db.beginTransaction).not.toHaveBeenCalled();
});

it('rejects records outside the owner-reviewed worklist before chart access',async()=>{expect((await invoke({reviewProof:null})).error.status).toBe(403);expect(m.access).not.toHaveBeenCalled();});
