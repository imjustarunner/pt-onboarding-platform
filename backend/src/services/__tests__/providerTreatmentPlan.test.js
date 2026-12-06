import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import {providerDocumentationPlans,assignProviderTreatmentPlan} from '../providerTreatmentPlan.service.js';
import { normalizeRenewalPolicy } from '../treatmentPlanRenewal.service.js';
import {assertEncounterTreatmentPlanEligibility, loadEncounterTreatmentPlanEligibility} from '../treatmentPlanEncounterEligibility.service.js';
const plans=[{id:10,agency_id:1,client_id:2,created_by_user_id:7,status:'active',effective_date:'2026-11-10',goals:[]},{id:11,agency_id:1,client_id:2,created_by_user_id:8,status:'active',effective_date:'2026-11-20',goals:[]}];
let db,database,providers,today;
it('loads the Dec 7 active plan for a Dec 4 session and permits a per-note alternative without date changes',async()=>{
 const later={...plans[1],effective_date:'2026-12-07'};
 const options={agencyId:1,clientId:2,providerUserId:7,dateOfService:'2026-12-04',includePlan:true,
  scopePlans:async()=>[plans[0],later],planModel:{listByClient:async()=>[plans[0],later],findById:async id=>id===11?later:plans[0]},policyLoader:async()=>({renewAfterDays:90})};
 expect(await loadEncounterTreatmentPlanEligibility(options)).toMatchObject({eligible:true,planId:11,planDate:'2026-12-07',dateOfService:'2026-12-04',lateByDays:3});
 expect(await loadEncounterTreatmentPlanEligibility({...options,dateOfService:'2026-11-01'})).toMatchObject({eligible:true,planId:11});
 expect(await loadEncounterTreatmentPlanEligibility({...options,referencePlanId:10})).toMatchObject({eligible:true,planId:10,plan:{id:10}});
 expect(later.effective_date).toBe('2026-12-07');
});
beforeEach(()=>{db={execute:vi.fn(async()=>[[]]),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};database={getConnection:async()=>db};providers=async()=>[{id:7},{id:8}];today=async()=> '2026-12-02';});
it.each([7,8,9])('offers active chart plans for provider %s while preserving draft authorship',async providerUserId=>{
 const selected=await providerDocumentationPlans({agencyId:1,clientId:2,providerUserId,dateOfService:'2026-12-02',plans},db);
 expect(selected.map(row=>row.id)).toEqual([10,11]);
});
it('uses a reviewed explicit plan assignment and scopes its lookup to the service date',async()=>{
 db.execute.mockResolvedValue([[{treatment_plan_id:11}]]);
 expect((await providerDocumentationPlans({agencyId:1,clientId:2,providerUserId:7,dateOfService:'2026-12-02',plans},db)).map(row=>row.id)).toEqual([11]);
 expect(db.execute.mock.calls[0][1]).toEqual([1,2,7,'2026-12-02','2026-12-02']);
});
it('defaults to the current active chart plan when no explicit assignment exists',async()=>{
 const result=await loadEncounterTreatmentPlanEligibility({agencyId:1,clientId:2,providerUserId:7,dateOfService:'2026-12-02',includePlan:true,scopePlans:input=>providerDocumentationPlans(input,db),planModel:{listByClient:async()=>plans,findById:async id=>plans.find(plan=>plan.id===id)},policyLoader:async()=>({renewAfterDays:90})});
 expect(result.planId).toBe(11);expect(result.plan.created_by_user_id).toBe(8);
});
it('uses the active chart plan even when the provider has no authored plan',async()=>{
 const result=await loadEncounterTreatmentPlanEligibility({agencyId:1,clientId:2,providerUserId:9,dateOfService:'2026-12-02',policyLoader:async()=>({renewAfterDays:90}),scopePlans:input=>providerDocumentationPlans(input,db),planModel:{listByClient:async()=>plans,findById:async id=>plans.find(plan=>plan.id===id)}});
 expect(result).toMatchObject({eligible:true,planId:11});
});
it('stores assignment history atomically and uses the agency’s current date',async()=>{
 db.execute.mockImplementation(async sql=>sql.startsWith('SELECT id,status')?[[{id:11,status:'active'}]]:[[]]);
 await assignProviderTreatmentPlan({agencyId:1,clientId:2,providerUserId:7,planId:11,actorUserId:7},{database,providers,today});
 expect(db.commit).toHaveBeenCalledOnce();expect(db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT'))[1]).toEqual([1,2,7,11,'2026-12-02',7]);
});
it('rolls back an inactive-plan choice and rejects a provider without an active client assignment',async()=>{
 db.execute.mockResolvedValue([[{id:11,status:'inactive'}]]);
 await expect(assignProviderTreatmentPlan({agencyId:1,clientId:2,providerUserId:7,planId:11,actorUserId:7},{database,providers,today})).rejects.toHaveProperty('status',409);expect(db.rollback).toHaveBeenCalledOnce();
 await expect(assignProviderTreatmentPlan({agencyId:1,clientId:2,providerUserId:9,planId:11,actorUserId:7},{database,providers,today})).rejects.toHaveProperty('status',403);
});

it('allows shared history ratings without replacing the provider documentation default',async()=>{
 const result=await loadEncounterTreatmentPlanEligibility({agencyId:1,clientId:2,providerUserId:7,dateOfService:'2026-12-02',includePlan:true,referencePlanId:10,scopePlans:input=>providerDocumentationPlans(input,db),planModel:{listByClient:async()=>plans,findById:async id=>plans.find(p=>p.id===id)},policyLoader:async()=>({renewAfterDays:90})});
 expect(result.planId).toBe(10);expect(result.plan.created_by_user_id).toBe(7);expect(result.referencePlan.id).toBe(10);
});
it('rejects a history reference from another chart without broadening the provider default',async()=>{
 const rows=[...plans,{...plans[1],id:12,client_id:99}];
 await expect(loadEncounterTreatmentPlanEligibility({agencyId:1,clientId:2,providerUserId:7,dateOfService:'2026-12-02',includePlan:true,referencePlanId:12,scopePlans:input=>providerDocumentationPlans(input,db),planModel:{listByClient:async()=>rows,findById:async id=>rows.find(p=>p.id===id)},policyLoader:async()=>({renewAfterDays:90})})).rejects.toHaveProperty('status',409);
});
it('uses the newest effective active version across chart providers',async()=>{
 const rows=[...plans,{...plans[0],id:12}];const result=await loadEncounterTreatmentPlanEligibility({agencyId:1,clientId:2,providerUserId:7,dateOfService:'2026-12-02',scopePlans:input=>providerDocumentationPlans(input,db),planModel:{listByClient:async()=>rows,findById:async id=>rows.find(p=>p.id===id)},policyLoader:async()=>({renewAfterDays:90})});expect(result.planId).toBe(11);
});

it('uses an explicitly selected approved chart plan when the provider has no default', async () => {
 const options = { agencyId:1, clientId:2, providerUserId:9, dateOfService:'2026-12-02', referencePlanId:11,
  scopePlans: async () => [], planModel:{listByClient:async()=>plans,findById:async id=>plans.find(plan=>plan.id===id)},
  policyLoader:async()=>({renewAfterDays:90}) };
 expect(await loadEncounterTreatmentPlanEligibility(options)).toMatchObject({ eligible:true, planId:11 });
 expect(await loadEncounterTreatmentPlanEligibility({...options,dateOfService:'2027-04-01'})).toMatchObject({ eligible:false,code:'treatment_plan_expired' });
});

it.each(['itsco', 'nlu', 'tisi'])('defaults %s to acknowledgment and respects an explicit strict setting', agency => {
  expect(normalizeRenewalPolicy({ slug: agency }).requireApprovedPlanForNotes).toBe(false);
  expect(normalizeRenewalPolicy({ slug: agency, feature_flags:{ treatmentPlanRenewal:{ requireApprovedPlanForNotes:true } } }).requireApprovedPlanForNotes).toBe(true);
  expect(normalizeRenewalPolicy({ slug:'other' }).requireApprovedPlanForNotes).toBe(true);
});

it('accepts only an explicit exception in an agency that allows it and preserves missing-plan evidence', async () => {
  const options = {
    agencyId: 1, clientId: 2, providerUserId: 7, dateOfService: '2026-12-02',
    scopePlans: async () => [], planModel: { listByClient: async () => [] },
    policyLoader: async () => ({ requireApprovedPlanForNotes: false })
  };
  await expect(assertEncounterTreatmentPlanEligibility(options)).rejects.toMatchObject({ status:422 });
  await expect(assertEncounterTreatmentPlanEligibility({ ...options, acknowledgePlanException:'true' })).rejects.toMatchObject({ status:422 });
  await expect(assertEncounterTreatmentPlanEligibility({ ...options, acknowledgePlanException:true })).resolves.toMatchObject({
    eligible:false, exceptionAcknowledged:true, code:'treatment_plan_required'
  });
  await expect(assertEncounterTreatmentPlanEligibility({
    ...options, acknowledgePlanException:true, policyLoader: async () => ({ requireApprovedPlanForNotes:true })
  })).rejects.toMatchObject({ status:422 });
  await expect(assertEncounterTreatmentPlanEligibility({
    ...options, dateOfService:null, acknowledgePlanException:true
  })).rejects.toMatchObject({ status:422, code:'treatment_plan_service_date_required' });
});

it('uses the exact provider-signed plan for the note after acknowledgment without approving it', async () => {
 const pending = {...plans[0],status:'draft',effective_date:'2026-12-03',goals:[{id:21,objectives:[{id:31}]}]};
 const options = {
   agencyId:1,clientId:2,providerUserId:7,dateOfService:'2026-12-02',referencePlanId:10,includePlan:true,
   scopePlans: async ({plans}) => plans.filter(row=>row.created_by_user_id===7),
   planModel:{listByClient:async()=>[pending,...plans.slice(1)],findById:async()=>pending},
   policyLoader:async()=>({requireApprovedPlanForNotes:false}),
   loadApproval:async()=>({providerApproved:true,supervisorApproved:false})
 };
 await expect(assertEncounterTreatmentPlanEligibility(options)).rejects.toMatchObject({status:422,code:'treatment_plan_pending_supervisor'});
 const result=await assertEncounterTreatmentPlanEligibility({...options,acknowledgePlanException:true});
 expect(result).toMatchObject({eligible:false,exceptionAcknowledged:true,pendingPlanId:10,lateByDays:1,referencePlan:{status:'draft',goals:pending.goals}});
 expect(pending.status).toBe('draft');
 for (const variation of [
   {loadApproval:async()=>({providerApproved:false})},
   {loadApproval:async()=>({providerApproved:true,changesRequested:true})},
   {policyLoader:async()=>({requireApprovedPlanForNotes:true})},
   {providerUserId:8}
 ]) {
   await expect(assertEncounterTreatmentPlanEligibility({...options,acknowledgePlanException:true,...variation})).rejects.toMatchObject({status:409});
 }
});
