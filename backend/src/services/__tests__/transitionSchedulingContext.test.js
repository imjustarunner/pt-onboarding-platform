import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({grant:vi.fn(),execute:vi.fn(),care:vi.fn(),service:vi.fn(),policy:vi.fn(),testing:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../transitionClientImportAccess.service.js',()=>({hasTransitionClientImportAccess:m.grant}));
vi.mock('../staffCareEligibility.service.js',()=>({readStaffCareEligibility:m.care}));
vi.mock('../../models/TenantService.model.js',()=>({default:{findById:m.service,listForAgency:vi.fn(async()=>[])}}));
vi.mock('../billingPolicy.service.js',()=>({resolvePolicyRuleForServiceCode:m.policy,isServiceCodeEnabledForAgency:vi.fn(async()=>true)}));
vi.mock('../testingEligibility.service.js',()=>({requireTestingEligibility:m.testing,approvedTestingCodeAssignments:vi.fn(async()=>[])}));
import {canUseTransitionScheduleImport,withTransitionSchedulingContext,isTransitionSchedulingSelection} from '../transitionSchedulingContext.service.js';
import {validateSchedulingSelection} from '../schedulingTaxonomy.service.js';
const row={agencyId:2,providerId:19,tenantServiceId:37,serviceCode:'90837'};
const selection={...row,actorUserId:7,appointmentTypeCode:'SESSION',scheduledStartAt:'2026-12-01 16:00:00',scheduledEndAt:'2026-12-01 17:00:00'};
beforeEach(()=>{
 vi.clearAllMocks();m.grant.mockResolvedValue(false);m.care.mockResolvedValue({canProvideCare:true,credentialTier:'unknown'});
 m.service.mockResolvedValue({id:37,isActive:true,isStaffBookable:true,allowsIndividual:true,serviceCode:'90837'});
 m.policy.mockResolvedValue({enabledForAgency:true,allowedForCredentialTier:false});
 m.testing.mockResolvedValue();m.execute.mockImplementation(async sql=>sql.includes('FROM appointment_types')?[[{code:'SESSION'}]]:[[]]);
});
it.each(['super_admin','superadmin','admin'])('allows %s transition scheduling of the configured service without changing clinical eligibility',async role=>{
 const actor={id:7,role};
 await expect(withTransitionSchedulingContext({actor,row,transitionImport:true},()=>validateSchedulingSelection(selection))).resolves.toMatchObject({serviceCode:'90837',credentialTier:'unknown'});
 expect(isTransitionSchedulingSelection(selection)).toBe(false);
 await expect(validateSchedulingSelection(selection)).rejects.toMatchObject({code:'SERVICE_CODE_NOT_ALLOWED'});
});
it('honors an explicit staff transition grant only in its agency and preserves the real actor',async()=>{
 const actor={id:7,role:'provider_plus'};m.grant.mockImplementation(async(_user,aid)=>aid===2);
 expect(await canUseTransitionScheduleImport(actor,2)).toBe(true);expect(await canUseTransitionScheduleImport(actor,6)).toBe(false);
 await withTransitionSchedulingContext({actor,row,transitionImport:true},async()=>{
  expect(isTransitionSchedulingSelection(selection)).toBe(true);
  for(const patch of [{actorUserId:8},{agencyId:6},{providerId:20},{tenantServiceId:38},{serviceCode:'90791'}])expect(isTransitionSchedulingSelection({...selection,...patch})).toBe(false);
  await expect(validateSchedulingSelection(selection)).resolves.toMatchObject({serviceCode:'90837'});
 });
 expect(actor).toEqual({id:7,role:'provider_plus'});
});
it('does not grant the transition exception to normal provider planning, absent grants, or body flags',async()=>{
 await expect(withTransitionSchedulingContext({actor:{id:7,role:'provider'},row,transitionImport:true},()=>validateSchedulingSelection(selection))).rejects.toMatchObject({code:'TRANSITION_SCHEDULING_REQUIRED'});
 await expect(withTransitionSchedulingContext({actor:{id:7,role:'super_admin'},row},()=>validateSchedulingSelection({...selection,transitionImport:true}))).rejects.toMatchObject({code:'SERVICE_CODE_NOT_ALLOWED'});
});
it.each([{isActive:false},{isStaffBookable:false},{allowsIndividual:false},{serviceCode:'90834'}])('rejects an unavailable or mismatched configured service: %j',async patch=>{
 m.service.mockResolvedValue({...await m.service(),...patch});
 await expect(withTransitionSchedulingContext({actor:{id:7,role:'super_admin'},row,transitionImport:true},()=>validateSchedulingSelection(selection))).rejects.toMatchObject({code:'TRANSITION_SERVICE_UNAVAILABLE'});
});
it('retains agency-disabled codes, duration rules and testing restrictions',async()=>{
 const run=patch=>withTransitionSchedulingContext({actor:{id:7,role:'super_admin'},row,transitionImport:true},()=>validateSchedulingSelection({...selection,...patch}));
 m.policy.mockResolvedValue({enabledForAgency:false,allowedForCredentialTier:false});await expect(run()).rejects.toMatchObject({code:'SERVICE_CODE_DISABLED_BY_AGENCY'});
 m.policy.mockResolvedValue({enabledForAgency:true,allowedForCredentialTier:false});await expect(run({scheduledEndAt:'2026-12-01 16:30:00'})).rejects.toMatchObject({code:'SERVICE_CODE_MIN_DURATION'});
 m.testing.mockRejectedValue(Object.assign(new Error('Testing role required'),{status:403}));await expect(run()).rejects.toThrow('Testing role required');
});
it('never enables direct care just because transition staff may arrange a schedule',async()=>{
 m.care.mockResolvedValue({canProvideCare:false,credentialTier:'intern_plus'});
 await expect(withTransitionSchedulingContext({actor:{id:7,role:'super_admin'},row,transitionImport:true},()=>validateSchedulingSelection(selection))).rejects.toMatchObject({code:'CARE_PROVIDER_ASSIGNMENT_REQUIRED'});
});
