import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),clinical:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../supervisionAgreement.service.js',()=>({isMentalHealthAgency:m.clinical}));
import {contractOnboardingChoices,hireContractOnboardingDefaults,assertContractSupervisorAssigned} from '../hireContractOnboarding.service.js';
beforeEach(()=>{vi.clearAllMocks();m.clinical.mockResolvedValue(true);});
it('maps the signed contract choices to supervision and service-profile forms without inferring credentials',()=>{
 expect(contractOnboardingChoices({INCLUDE_SUPERVISION:'1',SUPERVISOR_NAME:'QA Supervisor',CONTRACT_SERVICE_ROLES:['tutoring','psychotherapy','testing']},{onboardingSupervisorUserId:20})).toEqual({supervisionRequired:true,supervisorUserId:20,supervisorName:'QA Supervisor',serviceProfiles:['tutoring','clinical','testing']});
 expect(contractOnboardingChoices({INCLUDE_SUPERVISION:'0',SUPERVISOR_NAME:'QA Supervisor',ROLE_LABEL:'Intern'}).supervisionRequired).toBe(false);
 expect(contractOnboardingChoices({SUPERVISOR_NAME:'QA Supervisor'}).supervisionRequired).toBe(true);
 expect(contractOnboardingChoices({ROLE_LABEL:'Provider'})).toMatchObject({supervisionRequired:null,serviceProfiles:null});
 expect(contractOnboardingChoices({CONTRACT_SERVICE_ROLES:['childcare']})).toMatchObject({serviceProfiles:[]});
});
it('reads only the selected person/company’s completed pre-hire contract, not an ongoing amendment',async()=>{
 m.execute.mockResolvedValue([[{id:3,task_id:4,token_values_json:{INCLUDE_SUPERVISION:'1'},metadata:{onboardingSupervisorUserId:20}}]]);
 expect(await hireContractOnboardingDefaults(8,2)).toMatchObject({source:{generationId:3,taskId:4},supervisionRequired:true,supervisorUserId:20});
 const [sql,params]=m.execute.mock.calls[0];expect(params).toEqual([8,2]);expect(sql).toContain("t.status='completed'");expect(sql).toContain('FROM signed_documents sd');expect(sql).toContain('sd.signed_pdf_path IS NOT NULL');expect(sql).toContain("<>'provider_update'");expect(sql).toContain("='pre_hire'");
});
it('retains the reviewed onboarding snapshot when a later contract is edited',async()=>{
 const saved={source:{generationId:3},supervisionRequired:true};expect(await hireContractOnboardingDefaults(8,2,{onboardingContractDefaults:saved})).toBe(saved);expect(m.execute).not.toHaveBeenCalled();
});
it('does not invent a signed contract for a legacy hire',async()=>{m.execute.mockResolvedValue([[]]);expect(await hireContractOnboardingDefaults(8,2)).toBeNull();});
it('blocks a missing, inactive or mismatched contracted supervisor before onboarding can advance',async()=>{
 m.execute.mockResolvedValue([[]]);await expect(assertContractSupervisorAssigned(8,2,{supervisionRequired:true})).rejects.toMatchObject({status:409});
 m.execute.mockResolvedValue([[{supervisor_id:21}]]);await expect(assertContractSupervisorAssigned(8,2,{supervisionRequired:true,supervisorUserId:20})).rejects.toMatchObject({status:409});
 m.execute.mockResolvedValue([[{supervisor_id:20}]]);await expect(assertContractSupervisorAssigned(8,2,{supervisionRequired:true,supervisorUserId:20})).resolves.toBeUndefined();expect(m.execute.mock.calls.at(-1)[1]).toEqual([8,2]);
});
it('leaves nonclinical contract supervision and legacy assignment rules separate',async()=>{
 await assertContractSupervisorAssigned(8,2,{supervisionRequired:false});expect(m.execute).not.toHaveBeenCalled();m.clinical.mockResolvedValue(false);await assertContractSupervisorAssigned(8,6,{supervisionRequired:true});expect(m.execute).not.toHaveBeenCalled();
});
