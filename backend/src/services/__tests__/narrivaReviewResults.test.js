import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),clinical:vi.fn(),agency:vi.fn(),audit:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.clinical}}));
vi.mock('../narrivaAccess.service.js',()=>({requireNarrivaAgency:m.agency,positiveId:value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null,parseNarrivaObject:JSON.parse,narrivaError:(status,message)=>Object.assign(new Error(message),{status})}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeDecryptNotePayload:value=>value}));
vi.mock('../noteAidChartAudit.service.js',()=>({logNoteAidChartEvent:m.audit}));
import {listNarrivaReviewResults} from '../narrivaReviewResults.service.js';
beforeEach(()=>{vi.clearAllMocks();m.execute.mockResolvedValue([[{id:18,actor_user_id:7,draft_id:22,result_encrypted:JSON.stringify({clientId:12,phase:'output',documentationCode:'90791',status:'bypassed',manualEdited:true,scoring:{score:45},workingDraft:'Private clinical text must never be returned.',enrollmentPreview:{private:'Answers'},checks:[{id:'encounter_consent',status:'bypassed',findings:[{id:'consent',bypassed:true,message:'Private clinical detail'}]}]})}]]);});
it('includes a signed note with 100% narrative quality when mandatory encounter corrections remain at the maximum threshold',async()=>{
 const review={phase:'output',status:'action_required',scoring:{score:100},checks:[{id:'encounter_consent',status:'action_required',findings:[{id:'method_mismatch',message:'A private finding stays out of the result list.'}]}]};
 m.execute.mockResolvedValueOnce([[{id:18,actor_user_id:7,clinical_note_id:41,result_encrypted:JSON.stringify(review)}]]);
 m.clinical.mockResolvedValueOnce([[{id:41,author_id:7}]]);
 const result=await listNarrivaReviewResults({user:{id:9,role:'admin'},query:{agencyId:2,view:'signed',below:'100'}});
 expect(result.results).toEqual([expect.objectContaining({noteId:41,score:100,status:'action_required'})]);
 expect(JSON.stringify(result)).not.toContain('A private finding');
});
it('limits ordinary authors to their own reviews and returns scores without clinical prose',async()=>{
 const result=await listNarrivaReviewResults({user:{id:7,role:'provider'},query:{agencyId:2}});
 expect(m.agency).toHaveBeenCalledWith(expect.anything(),2);expect(m.execute.mock.calls[0][0]).toContain('AND actor_user_id=?');expect(m.execute.mock.calls[0][1]).toContain(7);
 expect(m.execute.mock.calls[0][0]).not.toContain('client_id');
 expect(result.results[0]).toMatchObject({clientId:12,score:45,manualEdited:true,keptAsWritten:[{checkId:'encounter_consent',id:'consent'}]});expect(JSON.stringify(result)).not.toContain('Private clinical');expect(JSON.stringify(result)).not.toContain('Answers');
});
it('lets an authorized agency reviewer see ordinary signature scores without purchasing an audit report',async()=>{
 await listNarrivaReviewResults({user:{id:9,role:'admin'},query:{agencyId:2}});expect(m.execute.mock.calls[0][0]).not.toContain('AND actor_user_id=?');expect(m.audit).toHaveBeenCalled();
});
it('allows an administrator to choose only their own results',async()=>{
 await listNarrivaReviewResults({user:{id:9,role:'admin'},query:{agencyId:2,scope:'mine',limit:2.8}});expect(m.execute.mock.calls[0][0]).toContain('AND actor_user_id=?');expect(m.execute.mock.calls[0][0]).toContain('LIMIT 2');
});

it('filters completed signed notes below the requested score and returns only actionable rubric descriptions',async()=>{
 const review={phase:'output',status:'action_required',scoring:{score:60,criteria:[
  {status:'missing',label:'Client response',message:'Describe the client’s response to the intervention.',evidence:['private excerpt']},
  {status:'met',label:'Plan',evidence:['private excerpt']}
 ]}};
 const row={id:18,actor_user_id:7,clinical_note_id:41,result_encrypted:JSON.stringify(review)};
 m.execute.mockResolvedValueOnce([[row,
  {...row,id:17,clinical_note_id:42,result_encrypted:JSON.stringify({...review,scoring:{score:70}})},
  {...row,id:16,clinical_note_id:43,result_encrypted:JSON.stringify({...review,status:'unavailable'})},
  {...row,id:15,clinical_note_id:44},
  {...row,id:14,actor_user_id:9}
 ]]);
 m.clinical.mockResolvedValueOnce([[{id:41,author_id:7},{id:42,author_id:7},{id:43,author_id:7}]]);
 const result=await listNarrivaReviewResults({user:{id:9,role:'admin'},query:{agencyId:2,view:'signed',below:'70'}});
 expect(m.execute.mock.calls[0][0]).toContain('clinical_note_id IS NOT NULL');
 expect(m.clinical).toHaveBeenCalledWith(expect.stringContaining('provider_signed_at IS NOT NULL'),[2,41,42,43,44]);
 expect(result.results).toEqual([expect.objectContaining({noteId:41,score:60,missing:[{label:'Client response',message:'Describe the client’s response to the intervention.'}]})]);
 expect(JSON.stringify(result)).not.toContain('private excerpt');
});

it('shows a scored treatment plan even when it has no clinical note ID', async () => {
  const review = { phase: 'treatment_plan', clientId: 12, planId: 49, status: 'action_required',
    planAuthorship: 'Manual writer', scoring: { score: 55, criteria: [
      { status: 'missing', label: 'Discharge criteria', message: 'Review discharge criteria.' }
    ] } };
  m.execute.mockResolvedValueOnce([[{ id: 19, actor_user_id: 7, rules_version: 'treatment-plan-v1',
    result_encrypted: JSON.stringify(review) }]]);
  m.clinical.mockResolvedValueOnce([[{ id: 49, client_id: 12, created_by_user_id: 7 }]]);
  const result = await listNarrivaReviewResults({ user: { id: 9, role: 'admin' },
    query: { agencyId: 2, view: 'signed', below: '70' } });
  expect(result.results).toEqual([expect.objectContaining({ planId: 49, score: 55, planAuthorship: 'Manual writer',
    missing: [{ label: 'Discharge criteria', message: 'Review discharge criteria.' }] })]);
});
