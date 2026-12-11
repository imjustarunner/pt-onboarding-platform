import {mount,flushPromises} from '@vue/test-utils';
import {it,expect,vi,beforeEach} from 'vitest';
import ClientInsuranceEditor from '../ClientInsuranceEditor.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),put:vi.fn(),post:vi.fn()}}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:1,role:'staff'}})}));
vi.mock('../../../config/medicalBillingAccess.js',()=>({canAccessMedicalBilling:vi.fn(()=>true)}));
import { canAccessMedicalBilling } from '../../../config/medicalBillingAccess.js';
const demographic={firstName:'Test',lastName:'Patient',dateOfBirth:'1996-10-01',addressLine1:'123 Synthetic St',city:'Test City',state:'CO',postalCode:'80000',sex:'F'};
beforeEach(()=>{vi.clearAllMocks();canAccessMedicalBilling.mockReturnValue(true);api.get.mockResolvedValue({data:{insurance:null,demographics:demographic,missingClaimFields:['Member ID is missing']}});api.put.mockResolvedValue({data:{missingClaimFields:['Member ID is missing']}});});
async function setup(props={}){const w=mount(ClientInsuranceEditor,{props:{clientId:5,agencyId:377,...props},global:{stubs:{ClientCoverageVerification:true,ClientDocumentationReadiness:true}}});await w.find('button').trigger('click');await flushPromises();return w;}
it('shows returned other insurance and every nested payer field within the billing profile',async()=>{
 api.get.mockResolvedValue({data:{insurance:{primary:{},patient:demographic},eligibilityFindings:[{id:17,payerId:'SKCO0',slot:'primary',serviceDate:'2026-11-10',status:'active_reported',identityMatches:true,otherCoverageReported:true,otherInsurers:[{entity_name:'Synthetic other insurer'}],response:{elig:{ins_number:'SYNTHETIC',benefit:[{entity_name:'Synthetic other insurer',extra_payer_field:{coverage_detail:'Retained detail'}}]}}}]}});
 const w=await setup();const findings=w.find('[aria-label="Information returned by insurers"]');
 expect(findings.text()).toContain('Other insurance reported');expect(findings.text()).toContain('Synthetic other insurer');expect(findings.text()).toContain('Retained detail');expect(findings.text()).toContain('Member ID');
 expect(api.put).not.toHaveBeenCalled();w.unmount();
});
it('prefills empty chart identity without replacing saved insurance-specific identity',async()=>{
 api.get.mockResolvedValue({data:{insurance:{patient:{firstName:'Policy name'},primary:{}},demographics:demographic}});const w=await setup();const fields=w.findAll('.identity-fields input');expect(fields[0].element.value).toBe('Policy name');expect(fields[2].element.value).toBe('1996-10-01');expect(fields[4].element.value).toBe('123 Synthetic St');w.unmount();
});
it('allows incomplete drafts to save and confirms persisted but incomplete status',async()=>{
 const w=await setup();expect(w.find('form').attributes()).toHaveProperty('novalidate');expect(w.findAll('input[required]')).toHaveLength(0);await w.find('form').trigger('submit');await flushPromises();expect(api.put).toHaveBeenCalledWith('/medical-billing/clients/5/insurance',expect.objectContaining({agencyId:377,patient:expect.objectContaining({dateOfBirth:'1996-10-01'}),verifiedForClaims:false}));expect(w.find('[role="status"]').text()).toContain('Insurance saved');expect(w.find('[role="status"]').text()).toContain('before submission');w.unmount();
});
it('uses patient identity for self subscribers and tracks later identity corrections',async()=>{
 const w=await setup();await w.find('select[aria-label="Relationship to subscriber"]').setValue('self');await flushPromises();expect(w.text()).toContain('no duplicate entry');expect(w.text()).not.toContain('Subscriber legal first name');await w.findAll('.identity-fields input')[0].setValue('Corrected');await w.find('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[0][1].primary).toMatchObject({relationshipToSubscriber:'self',subscriberFirstName:'Corrected',subscriberDob:'1996-10-01',subscriberAddressLine1:'123 Synthetic St'});w.unmount();
});
it('does not report a failed save as successful',async()=>{api.put.mockRejectedValue({response:{data:{error:{message:'Permission changed'}}}});const w=await setup();await w.find('form').trigger('submit');await flushPromises();expect(w.find('[role="alert"]').text()).toBe('Permission changed');expect(w.find('[role="status"]').exists()).toBe(false);w.unmount();});
it('discards late reads after switching client',async()=>{let resolve;api.get.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));const w=mount(ClientInsuranceEditor,{props:{clientId:5,agencyId:377}});await w.find('button').trigger('click');await w.setProps({clientId:6});resolve({data:{demographics:demographic}});await flushPromises();expect(w.find('form').exists()).toBe(false);w.unmount();});
it('combines parents’ policies independently, preserves source references, and swaps billing order',async()=>{
 const first={insurerName:'Parent One Coverage',memberId:'FIRST'},second={insurerName:'Parent Two Coverage',memberId:'SECOND'};
 api.get.mockResolvedValue({data:{insurance:{primary:first},demographics:demographic,policies:[{id:11,submittedBy:'First parent',primary:first,cardEvidence:{primary_front:true}},{id:22,submittedBy:'Second parent',primary:second,cardEvidence:{primary_front:true,primary_back:true}}]}});
 const w=await setup();const choices=w.findAll('.coverage-review select');await choices[0].setValue('11:primary');await w.findAll('button').find(b=>b.text()==='Use submitted insurance details').trigger('click');await choices[1].setValue('22:primary');await w.findAll('button').find(b=>b.text()==='Use submitted insurance details').trigger('click');
 await w.find('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[0][1]).toMatchObject({primary:first,secondary:second,coverageSources:{primary:{profileId:11,slot:'primary'},secondary:{profileId:22,slot:'primary'}},verifiedForClaims:false});
 await w.findAll('button').find(b=>b.text()==='Swap primary and secondary').trigger('click');await w.find('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[1][1]).toMatchObject({primary:second,secondary:first,profileId:22,coverageSources:{primary:{profileId:22,slot:'primary'},secondary:{profileId:11,slot:'primary'}}});
 expect(w.findAll('.coverage-evidence')).toHaveLength(2);expect(w.findAll('.coverage-evidence button')).toHaveLength(3);w.unmount();
});

it('allows support insurance entry without mounting claim verification or billing readiness',async()=>{
 canAccessMedicalBilling.mockReturnValue(false);
 const w=mount(ClientInsuranceEditor,{props:{clientId:5,agencyId:377,accountSupport:true},global:{stubs:{ClientCoverageVerification:true,ClientDocumentationReadiness:true}}});
 await w.find('button').trigger('click');await flushPromises();
 expect(api.get).toHaveBeenCalledWith('/clients/5/account-support/insurance',{params:{agencyId:377},skipGlobalLoading:true});
 expect(w.find('client-coverage-verification-stub').exists()).toBe(false);
 expect(w.find('client-documentation-readiness-stub').exists()).toBe(false);
 expect(w.text()).not.toContain('verified coverage for claim preparation');
 expect(w.text()).not.toContain('Provider accepts assignment');
 await w.find('form').trigger('submit');await flushPromises();
 const [path,payload]=api.put.mock.calls[0];expect(path).toBe('/clients/5/account-support/insurance');
 expect(payload).not.toHaveProperty('verifiedForClaims');expect(payload).not.toHaveProperty('acceptAssignment');
 expect(w.find('[role="status"]').text()).toBe('Insurance information saved for billing review.');w.unmount();
});
it('hides insurance without billing or support access and discards data when support access is revoked',async()=>{
 canAccessMedicalBilling.mockReturnValue(false);
 const w=mount(ClientInsuranceEditor,{props:{clientId:5,agencyId:377}});expect(w.find('button').exists()).toBe(false);expect(api.get).not.toHaveBeenCalled();
 await w.setProps({accountSupport:true});await w.find('button').trigger('click');await flushPromises();expect(w.find('form').exists()).toBe(true);
 await w.setProps({accountSupport:false});expect(w.find('form').exists()).toBe(false);w.unmount();
});

it('opens assignment corrections directly without separate claim, coverage or documentation review forms',async()=>{
 const w=mount(ClientInsuranceEditor,{props:{clientId:5,agencyId:377,assignmentReview:true,startOpen:true},global:{stubs:{ClientCoverageVerification:true,ClientDocumentationReadiness:true}}});await flushPromises();
 expect(w.find('form').exists()).toBe(true);expect(w.find('client-coverage-verification-stub').exists()).toBe(false);expect(w.find('client-documentation-readiness-stub').exists()).toBe(false);
 expect(w.text()).not.toContain('verified coverage for claim preparation');expect(w.text()).not.toContain('Provider accepts assignment');
 await w.find('form').trigger('submit');await flushPromises();expect(w.emitted('saved')).toHaveLength(1);expect(api.put.mock.calls[0][1].verifiedForClaims).toBe(false);w.unmount();
});
function profileData(){return {insuranceFingerprint:'a'.repeat(64),insurance:{primary:{insurerName:'Existing payer',payerId:'TEST',memberId:'MEMBER',planName:'Saved plan'},patient:demographic},demographics:demographic,payers:[],eligibilityFindings:[{id:317,payerId:'TEST',slot:'primary',serviceDate:'2026-11-22',status:'active_reported',identityMatches:true,isCurrent:true,otherCoverageReported:true,otherInsurers:[],response:{elig:{ins_number:'MEMBER'}},details:{policies:[{memberIndex:0,planName:'Returned plan'}],benefits:[],otherCoverageReported:true,otherInsurance:[{id:'0:1:0',name:'Other payer',canDraft:true,policy:{insurerName:'Other payer'}}]}}]};}
const profileStubs={ClientCoverageVerification:true,ClientDocumentationReadiness:true,InsuranceDiscoveryPanel:true,CoordinationOfBenefitsPanel:true};
it('starts the billing profile with coverage and a next action, keeps editing separate, and preserves unsaved edits across sections',async()=>{
 api.get.mockResolvedValue({data:profileData()});const w=mount(ClientInsuranceEditor,{props:{clientId:5,agencyId:377,profileLayout:true,startOpen:true},global:{stubs:profileStubs}});await flushPromises();
 expect(w.get('[aria-label="Coverage overview"]').text()).toContain('Existing payer');expect(w.get('[aria-label="Next insurance action"]').text()).toContain('Review other coverage');expect(w.get('form').isVisible()).toBe(false);expect(w.find('[aria-label="Information returned by insurers"]').exists()).toBe(false);
 await w.findAll('.insurance-sections button').find(b=>b.text()==='Edit insurance').trigger('click');expect(w.get('form').element.style.display).toBe('');
 const plan=w.findAll('input').find(input=>input.element.value==='Saved plan');await plan.setValue('Keep my unsaved edit');
 await w.findAll('.insurance-sections button').find(b=>b.text()==='Benefits & other coverage').trigger('click');await flushPromises();
 expect(w.findAll('button').find(b=>b.text().startsWith('Fill missing policy')).attributes('disabled')).toBeDefined();
 await w.findAll('.insurance-sections button').find(b=>b.text()==='Edit insurance').trigger('click');expect(plan.element.value).toBe('Keep my unsaved edit');expect(api.put).not.toHaveBeenCalled();expect(api.post).not.toHaveBeenCalled();w.unmount();
});
it('imports only a saved check reference and fingerprint, then opens a newly saved secondary draft for review',async()=>{
 const data=profileData();api.get.mockImplementation(async()=>({data:structuredClone(data)}));api.post.mockImplementation(async(path,payload)=>{expect(path).toBe('/medical-billing/clients/5/insurance/eligibility-import');data.insurance.secondary={insurerName:'Other payer',reportedPolicyNumber:'REFERENCE'};return {data:{message:'Reported insurer saved as a secondary draft.'}};});
 const w=mount(ClientInsuranceEditor,{props:{clientId:5,agencyId:377,profileLayout:true,startOpen:true},global:{stubs:profileStubs}});await flushPromises();await w.findAll('.insurance-sections button').find(b=>b.text()==='Benefits & other coverage').trigger('click');
 await w.findAll('button').find(b=>b.text()==='Add as secondary draft').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/medical-billing/clients/5/insurance/eligibility-import',{agencyId:377,checkId:317,insuranceFingerprint:'a'.repeat(64),mode:'reported_coverage',candidateId:'0:1:0',slot:'secondary'},{skipGlobalLoading:true});
 expect(api.post.mock.calls[0][1]).not.toHaveProperty('policy');expect(api.post.mock.calls[0][1]).not.toHaveProperty('actorUserId');expect(w.get('form').isVisible()).toBe(true);expect(w.text()).toContain('Source: Claim.MD check #317');expect(w.findAll('input').some(input=>input.element.value==='REFERENCE')).toBe(true);w.unmount();
});

it('preserves a saved identity review when reopening unchanged insurance, but invalidates it after an edit',async()=>{
 api.get.mockResolvedValue({data:{insurance:{patient:demographic,primary:{payerId:'COCHA',relationshipToSubscriber:'self',subscriberFirstName:'Test',subscriberLastName:'Patient',subscriberDob:demographic.dateOfBirth,subscriberSex:'F',subscriberAddressLine1:demographic.addressLine1,subscriberCity:demographic.city,subscriberState:'CO',subscriberPostalCode:demographic.postalCode},verifiedForClaims:true,acceptAssignment:true},demographics:demographic}});
 const w=await setup();const confirmation=()=>w.findAll('label').find(l=>l.text().includes('I reviewed this client')).find('input');
 expect(confirmation().element.checked).toBe(true);
 await w.find('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[0][1].verifiedForClaims).toBe(true);
 await w.findAll('.identity-fields input')[0].setValue('Changed');expect(confirmation().element.checked).toBe(false);
 await w.find('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[1][1].verifiedForClaims).toBe(false);
 await confirmation().setValue(true);await w.find('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[2][1].verifiedForClaims).toBe(true);w.unmount();
});
it('requires a fresh review if demographics fill missing identity on an older verified record',async()=>{
 api.get.mockResolvedValue({data:{insurance:{patient:{firstName:'Test'},primary:{},verifiedForClaims:true},demographics:demographic}});
 const w=await setup();await w.find('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[0][1].verifiedForClaims).toBe(false);w.unmount();
});

it('lets the paper workflow await a failed save without marking policy details saved',async()=>{
 const w=await setup();api.put.mockRejectedValueOnce(new Error('offline'));expect(await w.vm.save()).toBe(false);expect(w.emitted('saved')).toBeUndefined();
 expect(await w.vm.save()).toBe(true);expect(w.emitted('saved')).toHaveLength(1);w.unmount();
});

it('preserves partial paper details for billing follow-up and accepts a later corrected number',async()=>{
 api.get.mockResolvedValue({data:{insurance:{primary:{insurerName:'QA Commercial',memberId:'PRIMARY',relationshipToSubscriber:'child',subscriberFirstName:'QA',subscriberLastName:'Parent'},secondary:{insurerName:'QA Medicaid',memberId:'',relationshipToSubscriber:'self',isMedicaid:true},patient:demographic},demographics:demographic}});
 const w=await setup();expect(await w.vm.save({paperEntry:true})).toMatchObject({saved:true,followUpRequired:true});expect(api.put.mock.calls[0][1].secondary.memberId).toBe('');
 const secondary=w.findAllComponents({name:'InsurancePolicyFields'})[1];expect(secondary.props('modelValue').insurerName).toBe('QA Medicaid');
 secondary.vm.$emit('update:modelValue',{...secondary.props('modelValue'),memberId:'SECONDARY'});await flushPromises();
 expect(await w.vm.save({paperEntry:true})).toMatchObject({saved:true,followUpRequired:false});expect(api.put).toHaveBeenCalledTimes(2);expect(api.put.mock.calls[1][1]).toMatchObject({primary:{memberId:'PRIMARY'},secondary:{memberId:'SECONDARY',isMedicaid:true}});w.unmount();
});
it('retains ordinary partial-save support without marking it as complete paper coverage',async()=>{
 api.get.mockResolvedValue({data:{insurance:{primary:{insurerName:'QA Partial'},secondary:{insurerName:'QA Secondary'}},demographics:demographic}});
 const w=await setup();expect(await w.vm.save()).toBe(true);expect(api.put).toHaveBeenCalledTimes(1);
 expect(await w.vm.save({paperEntry:true})).toMatchObject({saved:true,followUpRequired:true});expect(api.put).toHaveBeenCalledTimes(2);w.unmount();
});
it('records incomplete paper details without a processor verification checkbox or payer request',async()=>{
 api.get.mockResolvedValue({data:{insurance:{primary:{insurerName:'QA Commercial',memberId:'PRIMARY',relationshipToSubscriber:'self'},secondary:{insurerName:'QA Medicaid',memberId:'',relationshipToSubscriber:'self',isMedicaid:true},patient:demographic},demographics:demographic}});
 const w=await setup({paperEntry:true});expect(w.text()).toContain('Some insurance details need follow-up');expect(w.text()).toContain('Secondary Member ID is missing');expect(w.text()).not.toContain('This is all the insurance information I have or know.');
 expect(await w.vm.save({paperEntry:true})).toMatchObject({saved:true,followUpRequired:true});expect(api.put.mock.calls[0][1]).toMatchObject({secondary:{memberId:'',isMedicaid:true},verifiedForClaims:false,checkCoverage:false});w.unmount();
});

it.each([
 ['queued',[],'queued and normally runs within five minutes'],
 ['already_queued',[],'already have an automatic eligibility request'],
 ['waiting_for_information',[{slot:'primary',message:'Save the member ID and date of birth'}],'Primary: Save the member ID and date of birth']
])('explains automatic eligibility status %s after saving',async(status,missing,message)=>{
 api.put.mockResolvedValue({data:{automaticEligibility:{status,missing}}});
 const w=await setup();await w.find('form').trigger('submit');await flushPromises();
 expect(w.find('[role="status"]').text()).toContain(message);w.unmount();
});

it('keeps saved staff corrections authoritative and leaves the reader output collapsed',async()=>{
 api.get.mockResolvedValue({data:{insurance:{primary:{insurerName:'Saved staff coverage',memberId:'CORRECTED'},paperDraftSaved:true},demographics:demographic,payers:[],paperCoverage:{primary:{insurerName:'Packet primary',memberId:'OCR-ERROR',paperSubscriberName:'Taylor Example'},secondary:{insurerName:'Colorado Medicaid',memberId:'A123456',paperSubscriberName:'Morgan Example',relationshipToSubscriber:'self'}}}});
 const w=await setup({paperEntry:true,paperDocumentId:9});const original=w.get('[aria-label="Original insurance reader output"]');expect(original.attributes('open')).toBeUndefined();expect(original.text()).toContain('OCR-ERROR');expect(w.get('[aria-label="Current paper insurance details"]').text()).toContain('CORRECTED');expect(w.text()).not.toContain('Reconcile the two positions');
 await w.get('form').trigger('submit');await flushPromises();expect(api.put.mock.calls[0][1]).toMatchObject({paperReviewConfirmed:false,primary:{memberId:'CORRECTED'},secondary:{memberId:'',paperReportedMemberId:'A123456'}});expect(w.findAll('.paper-coverage button')).toHaveLength(0);w.unmount();
});
