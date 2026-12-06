// @vitest-environment-options {"url":"https://app.nextleveluplcc.com/"}
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import {createPinia} from 'pinia';
import View from '../PublicIntakeSigningView.vue';
const {get,post,route}=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),route:{params:{publicKey:'tutor-test'},query:{session:'qa-draft'},path:'/intake/tutor-test'}}));
vi.mock('../../services/api',()=>({default:{get,post,put:vi.fn(),defaults:{baseURL:'/api'}}}));
vi.mock('vue-router',()=>({useRoute:()=>route,useRouter:()=>({replace:vi.fn().mockResolvedValue(undefined),push:vi.fn()})}));
vi.mock('../../components/documents/PDFPreview.vue',()=>({default:{template:'<div/>'}}));
let w;
beforeEach(()=>{
 route.query={session:'qa-draft'};localStorage.clear();sessionStorage.clear();window.scrollTo=vi.fn();Element.prototype.scrollIntoView=vi.fn();post.mockReset().mockResolvedValue({data:{}});
 get.mockReset().mockImplementation(async url=>({data:url==='/public-intake/tutor-test'?{link:{id:1,form_type:'intake',scope_type:'agency',organization_id:453,master_channel:'tutoring',inherits_office_master:1,intake_fields:[],intake_steps:[{id:'counseling_dep_about_you',type:'questions',fields:[{key:'guardian_dob',required:true}]},{id:'counseling_dep_about_child',type:'questions',fields:[{key:'child_sex',required:true}]},{type:'packet_hipaa_notice'},{type:'smart_disclosure'}]},agency:{id:453,name:'NLU QA',slug:'nlu-qa-demo'},organization:{id:453,name:'NLU QA',slug:'nlu-qa-demo',organization_type:'agency'},templates:[]}:url.endsWith('/progress')?{submissionId:12,intakeData:null}:{}}));
});
afterEach(()=>w?.unmount());
async function render(learningStub=true){w=mount(View,{global:{plugins:[createPinia()],stubs:{DigitalFormShell:{template:'<main><slot/></main>'},SignaturePad:true,LearningEnrollmentQuestions:learningStub}}});await flushPromises();}
it('removes clinical inherited steps while keeping the learning and tutoring agreement',async()=>{
 await render();expect(w.vm.isTutoringEnrollment).toBe(true);expect(w.vm.isOfficeInDepthIntake).toBe(false);
 expect(w.vm.intakeSteps.map(s=>s.id)).toEqual(['learning-enrollment','tutoring_provider_preference','learning_supporting_documents','tutoring_services_agreement','tutoring_optional_media_release','tutoring_optional_school_release']);
 expect(w.vm.otherGuardianContactOk()).toBe(true);
 w.vm.intakeResponses.submission.other_guardian_portal_requested='yes';
 expect(w.vm.otherGuardianFieldBag()).toEqual({other_guardian_portal_requested:'yes',other_guardian_send_intake_link:'no'});
});
it('rejects malformed email before continuing and allows an omitted tutoring phone',async()=>{
 await render();w.vm.serviceSubject='dependent';w.vm.intakeForSelf=false;w.vm.guardianFirstName='Morgan';w.vm.guardianLastName='QA';w.vm.guardianRelationship='Parent';w.vm.guardianEmail='qa.nlu.parent@';w.vm.guardianPhone='';w.vm.clients=[{firstName:'Parker',lastName:'QA',dateOfBirth:'2016-04-12'}];
 await flushPromises();await w.vm.continueWhoFor();await flushPromises();
 expect(w.vm.consentErrors.guardianEmail).toContain('valid email');expect(w.vm.consentErrors.guardianPhone).toBeTruthy();expect(post.mock.calls.some(([url])=>url.endsWith('/consent'))).toBe(false);
});
it('submits the tutoring contact step with a phone and without a parent DOB or automatic co-guardian invitation',async()=>{
 await render();w.vm.serviceSubject='dependent';w.vm.intakeForSelf=false;w.vm.guardianFirstName='Morgan';w.vm.guardianLastName='QA';w.vm.guardianRelationship='Parent';w.vm.guardianEmail='qa.nlu.parent@example.com';w.vm.guardianPhone='7195550101';w.vm.clients=[{firstName:'Parker',lastName:'QA',dateOfBirth:'2016-04-12'}];
 w.vm.intakeResponses.submission.other_guardian_portal_requested='yes';await flushPromises();await w.vm.continueWhoFor();await flushPromises();
 expect(w.vm.consentErrors.guardianEmail).toBe('');expect(w.vm.consentErrors.guardianPhone).toBe('');
 const request=post.mock.calls.find(([url])=>url.endsWith('/consent'));
 expect(request).toBeTruthy();expect(request[1].signerEmail).toBe('qa.nlu.parent@example.com');
 expect(request[1].signerPhone).toMatch(/7195550101$/);expect(request[1].intakeData.responses.guardian.other_guardian_send_intake_link).toBe('no');
});

it('renders the first tutoring form after starting instead of leaving an empty half-step',async()=>{
 route.query={};await render();w.vm.goToFirstFormStep();await flushPromises();
 expect(w.vm.step).toBe(0.5);expect(w.find('#guardianFirstName').exists()).toBe(true);expect(w.classes()).toContain('public-intake--compact-start');
 w.vm.intakeForSelf=false;await flushPromises();expect(w.text()).toContain('Are there any other guardians');
});
it('waits for tutoring context before fetching a requested provider',async()=>{
 route.query={providerId:'1496',serviceType:'tutoring',enrollmentSource:'provider'};await render();
 const calls=get.mock.calls.filter(([url])=>url.endsWith('/providers/1496'));
 expect(calls.length).toBeGreaterThan(0);expect(calls.every(([,config])=>config.params.serviceType==='tutoring')).toBe(true);
});

it('uses enrollment wording in tutoring copy, including a retained custom label',async()=>{
 await render();w.vm.link.custom_messages={beginIntake:'Begin intake'};expect(w.vm.t('beginIntake')).toBe('Begin enrollment');
});

it('opens the return-link dialog only after a server save and retains a failed draft for retry',async()=>{
 await render();
 post.mockRejectedValueOnce({response:{data:{error:{message:'Save unavailable'}}}});
 await w.vm.saveAndComeBackLater();await flushPromises();
 expect(w.vm.returnLinkOpen).toBe(false);expect(w.vm.progressSaveError).toBe('Save unavailable');
 expect(post.mock.calls.some(([url])=>url.endsWith('/resume-email'))).toBe(false);
 post.mockResolvedValue({data:{}});
 await w.vm.saveAndComeBackLater();await flushPromises();
 expect(w.vm.returnLinkOpen).toBe(true);expect(w.vm.progressSaveError).toBe('');
});
it('does not present a return link after the saved draft fails to load',async()=>{
 await render();w.vm.savedProgressLoadFailed=true;
 await w.vm.saveAndComeBackLater();
 expect(w.vm.returnLinkOpen).toBe(false);expect(post).not.toHaveBeenCalled();
});
it('requests the saved enrollment return email once after saving, without an arbitrary recipient',async()=>{
 await render();post.mockResolvedValue({data:{deliveryStatus:'pending'}});
 await w.vm.emailSavedEnrollment();await flushPromises();await w.vm.emailSavedEnrollment();
 const emails=post.mock.calls.filter(([url])=>url.endsWith('/resume-email'));
 expect(emails).toHaveLength(1);expect(emails[0][1]).toEqual({sessionToken:'qa-draft'});
 expect(w.vm.resumeEmailNotice).toContain('being processed');
 expect(post.mock.calls.findIndex(([url])=>url.endsWith('/progress'))).toBeLessThan(post.mock.calls.findIndex(([url])=>url.endsWith('/resume-email')));
});

it('starts tutoring directly on the contact form without a duplicate welcome/acknowledgment loop', async()=>{
 route.query={};await render();
 expect(w.vm.step).toBe(0.5);
 expect(w.find('#guardianFirstName').exists()).toBe(true);
});
it('renders structured agreement sections through the normal paged question renderer',async()=>{
 await render();w.vm.intakeForSelf=true;w.vm.serviceSubject='self';w.vm.step=2;await flushPromises();
 w.vm.currentFlowIndex=w.vm.flowSteps.findIndex(s=>(s.sourceId||s.id)==='tutoring_services_agreement');await flushPromises();
 expect(w.findAll('.tutoring-agreement-content details h3')).toHaveLength(8);
 expect(w.get('.tutoring-agreement-content details').attributes()).toHaveProperty('open');
 expect(w.get('[data-question-key="tutoring_service_agreement_2026_11_13"] label').text()).toContain('I have read and agree');
});
it('retains the first grade selection through other edits and back navigation',async()=>{
 await render(false);w.vm.intakeForSelf=false;w.vm.serviceSubject='dependent';w.vm.clients=[{firstName:'Demo',middleName:'Middle',lastName:'Learner',dateOfBirth:'2014-01-01'}];w.vm.step=2;await flushPromises();
 const index=w.vm.flowSteps.findIndex(s=>(s.sourceId||s.id)==='learning-enrollment');w.vm.currentFlowIndex=index;await flushPromises();
 await w.get('select[aria-required="true"]').setValue('7');
 await w.findAll('.learning-questions textarea')[0].setValue('Reading practice');await flushPromises();
 expect(w.vm.intakeResponses.clients[0].learning.grade).toBe('7');
 w.vm.currentFlowIndex=index+1;await flushPromises();w.vm.currentFlowIndex=index;await flushPromises();
 expect(w.get('select[aria-required="true"]').element.value).toBe('7');
 w.vm.setCurrentLearning({program:'tutoring',grade:''});await flushPromises();await w.vm.completeQuestionStep();
 expect(w.vm.currentFlowIndex).toBe(index);expect(w.vm.stepError).toContain('current grade');
});
it('shows school contact fields only after an explicit optional permission choice',async()=>{
 await render();w.vm.intakeForSelf=false;w.vm.serviceSubject='dependent';w.vm.clients=[{firstName:'Demo',lastName:'Learner',dateOfBirth:'2014-01-01'}];w.vm.step=2;await flushPromises();
 w.vm.currentFlowIndex=w.vm.flowSteps.findIndex(s=>(s.sourceId||s.id)==='tutoring_optional_school_release');await flushPromises();
 expect(w.find('[data-question-key="tutoring_school_contact"]').exists()).toBe(false);
 const choice=w.findAll('button').find(b=>b.text()==='Yes, for the uses I select');expect(choice).toBeTruthy();await choice.trigger('click');await flushPromises();
 expect(w.find('[data-question-key="tutoring_school_contact"]').exists()).toBe(true);
 expect(w.find('[data-question-key="tutoring_school_email"]').exists()).toBe(true);
});
it('puts tutoring success and receipt details before portal setup and useful next steps',async()=>{
 await render();w.vm.link.create_guardian=true;w.vm.step=3;await flushPromises();
 const success=w.get('.intake-thankyou-banner').element;
 const next=w.get('.tutoring-next-steps').element;
 const portal=w.get('.enrollment-portal').element;
 expect(success.compareDocumentPosition(next)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(success.compareDocumentPosition(portal)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(w.text()).toContain('We confirm support with you.');
 expect(post.mock.calls.some(([url])=>url.endsWith('/portal-credentials'))).toBe(false);
});
it('keeps the full texting disclosure accessible and opens it when tutoring texts are chosen',async()=>{
 await render();w.vm.link.intake_steps.push({id:'communications',type:'communications',label:'Communication choices'});w.vm.step=2;await flushPromises();
 w.vm.currentFlowIndex=w.vm.flowSteps.findIndex(s=>s.type==='communications');await flushPromises();
 expect(w.vm.currentFlowStep?.type).toBe('communications');
 const details=w.findAll('details').find(d=>d.text().includes('Read texting terms'));
 expect(details).toBeTruthy();expect(details.text()).toContain('Message frequency varies');
 w.vm.communications.smsPreference='scheduling_only';await flushPromises();expect(details.attributes()).toHaveProperty('open');
});
it('keeps an undecided tutoring format open to both modalities and refreshes after a format change',async()=>{
 await render();w.vm.intakeForSelf=false;w.vm.serviceSubject='dependent';w.vm.clients=[{firstName:'Demo',lastName:'Student',dateOfBirth:'2014-01-01'}];w.vm.intakeResponses.clients[0]={learning:{program:'tutoring',grade:'7',subject:'Math',format:''}};w.vm.step=2;await flushPromises();
 w.vm.currentFlowIndex=w.vm.flowSteps.findIndex(s=>s.type==='provider_match');await flushPromises();
 let requests=get.mock.calls.filter(([url])=>url.endsWith('/available-providers'));
 expect(requests.at(-1)[1].params).toMatchObject({programType:'ALL',gradeLevel:'7',subject:'Math'});
 await w.vm.changeEnrollmentModality('IN_PERSON');await flushPromises();
 requests=get.mock.calls.filter(([url])=>url.endsWith('/available-providers'));
 expect(requests.at(-1)[1].params.programType).toBe('IN_PERSON');expect(w.vm.intakeResponses.clients[0].learning).toMatchObject({grade:'7',subject:'Math',format:'in-person'});
});

it('uses and submits the tutoring email notice and requests a fresh signature for an older draft', async () => {
 await render();
 w.vm.communicationConsent = {version:'2026-10-06.2',emailNoticeVersion:'2026-10-28.1',tutoringEmailNoticeVersion:'2026-12-06.1',
  tutoringEmailText:'NLU offers optional tutoring emails.',officeEmailText:'Clinical insurance notice.',essentialText:'Essential messages are separate.',officeText:'Optional texts.'};
 w.vm.link.intake_steps.push({id:'communications',type:'communications',label:'Communication choices'});
 w.vm.intakeResponses.submission.communicationDraft={version:'2026-10-06.2',emailNoticeVersion:'2026-10-28.1',signatureAccepted:true,emailPreference:'no',smsPreference:'no',signerName:'Demo Parent'};
 w.vm.step=2;await flushPromises();w.vm.currentFlowIndex=w.vm.flowSteps.findIndex(s=>s.type==='communications');await flushPromises();
 expect(w.vm.communications.signatureAccepted).toBe(false);
 expect(w.vm.communicationsEmailDisclosure).toBe('NLU offers optional tutoring emails.');
 w.vm.communications.signatureAccepted=true;await w.vm.completeCommunicationsStep();await flushPromises();
 expect(w.vm.intakeResponses.submission.communicationPreferences).toMatchObject({emailNoticeVersion:'2026-12-06.1',emailDisclosure:'NLU offers optional tutoring emails.',displayedEmailDisclosure:'NLU offers optional tutoring emails.'});
});
it('broadens optional tutor filters while retaining every learner’s grade, program and goals', async () => {
 await render();w.vm.intakeResponses.clients=[{learning:{program:'tutoring',grade:'3',subject:'Math',format:'virtual',goals:'Fractions'}},{learning:{program:'tutoring',grade:'5',subject:'Reading',format:'virtual',goals:'Fluency'}}];
 await w.vm.broadenTutorPreferences();await flushPromises();
 const calls=get.mock.calls.filter(([url])=>url.endsWith('/available-providers')).slice(-2);
 expect(calls).toHaveLength(2);
 expect(calls.map(([,config])=>config.params)).toEqual(expect.arrayContaining([
  expect.objectContaining({learningProgram:'tutoring',gradeLevel:'3',programType:'ALL',subject:undefined}),
  expect.objectContaining({learningProgram:'tutoring',gradeLevel:'5',programType:'ALL',subject:undefined})]));
 expect(w.vm.intakeResponses.clients[0].learning).toMatchObject({subject:'Math',goals:'Fractions',grade:'3'});
 expect(w.vm.intakeResponses.clients[1].learning).toMatchObject({subject:'Reading',goals:'Fluency',grade:'5'});
});
