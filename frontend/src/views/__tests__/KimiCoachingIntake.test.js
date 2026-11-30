import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import Intake from '../PublicIntakeSigningView.vue';
import { setPublicLocale } from '../../i18n';
const { get, post, route }=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),route:{params:{publicKey:'kimi-coaching-inquiry'},query:{},path:'/intake/kimi-coaching-inquiry'}}));
vi.mock('../../services/api',()=>({default:{get,post,put:vi.fn(),defaults:{baseURL:'/api'}}}));
vi.mock('vue-router',()=>({useRoute:()=>route,useRouter:()=>({replace:vi.fn(),push:vi.fn()})}));
vi.mock('../../components/documents/PDFPreview.vue',()=>({default:{template:'<div/>'}}));
let wrapper;
beforeEach(()=>{localStorage.clear();sessionStorage.clear();setPublicLocale('en');window.scrollTo=vi.fn();Element.prototype.scrollIntoView=vi.fn();post.mockReset().mockResolvedValue({data:{submission:{id:100},downloadUrl:'/synthetic-receipt.pdf'}});});
afterEach(()=>{wrapper?.unmount();setPublicLocale('en');});
async function render(enrollment=false,fields=true,mutate=()=>{}){
  route.params.publicKey=enrollment?'kimi-coaching-enrollment':'kimi-coaching-inquiry';
  const templates=enrollment?[1,2,3].map(id=>({id,name:`Coaching agreement ${id}`,template_type:'html',document_action_type:'signature',html_content:'<p>Coaching agreement for test</p>'})):[];
  const data={link:{id:9,form_type:enrollment?'intake':'public_form',scope_type:'agency',organization_id:432,create_client:enrollment?1:0,create_guardian:0,custom_messages:{serviceScope:'coaching'},
    intake_fields:fields?[{key:'goals',label:'Life goals for coaching',type:'textarea',scope:'submission',required:false},
      {key:'adult_confirmation',label:'Adult self enrollment',type:'checkbox',scope:'submission',required:true},
      {key:'coaching_scope',label:'Life coaching scope',type:'checkbox',scope:'submission',required:true}]:[],
    intake_steps:templates.map(t=>({id:`doc-${t.id}`,type:'document',templateId:t.id}))},templates,
    organization:{id:432,name:'Kimi Cain Life Coaching',organization_type:'life_coach'},agency:{id:432,name:'Kimi Cain Life Coaching'}};
  mutate(data);
  get.mockReset().mockImplementation(async url=>({data:url===`/public-intake/${route.params.publicKey}`?data:{}}));
  wrapper=mount(Intake,{global:{plugins:[createPinia()],stubs:{DigitalFormShell:{template:'<main><slot /></main>'},SignaturePad:true,SecureCardSetup:true}}});
  await flushPromises();
}
it('opens a document-free consultation inquiry and sends its goals and preferences without a signature',async()=>{
  await render();expect(wrapper.vm.fatalError).toBe('');expect(wrapper.vm.intakeForSelf).toBe(true);
  wrapper.vm.guardianFirstName='Sample';wrapper.vm.guardianLastName='Person';wrapper.vm.guardianEmail='kimi-consultation-01@example.com';
  wrapper.vm.sessionToken='synthetic-session';wrapper.vm.step=1;wrapper.vm.intakeResponses.submission.goals='Build confidence and set life goals';
  wrapper.vm.intakeResponses.submission.adult_confirmation=true;wrapper.vm.intakeResponses.submission.coaching_scope=true;
  await wrapper.vm.submitConsent();await flushPromises();expect(wrapper.vm.error).toBe('');expect(wrapper.vm.stepError).toBe('');expect(wrapper.vm.step).toBe(2);
  expect(post).toHaveBeenCalledWith('/public-intake/kimi-coaching-inquiry/consent',expect.objectContaining({signerEmail:'kimi-consultation-01@example.com'}));
  expect(wrapper.text()).toContain('Review your request');expect(wrapper.vm.currentFlowContinueLabel).toBe('Send request');
  await wrapper.vm.handleCurrentFlowContinue();await flushPromises();
  expect(post).toHaveBeenCalledWith('/public-intake/kimi-coaching-inquiry/100/finalize',expect.objectContaining({intakeData:expect.objectContaining({responses:expect.objectContaining({submission:expect.objectContaining({goals:'Build confidence and set life goals'})})})}),expect.anything());
  expect(wrapper.vm.step).toBe(3);
});
it('confirms an unscheduled request without polling for a nonexistent PDF',async()=>{
  await render();wrapper.vm.sessionToken='synthetic-session';wrapper.vm.submissionId=100;wrapper.vm.step=2;
  post.mockResolvedValue({data:{success:true,status:'submitted',submissionId:100,documentFreeSubmission:true}});
  await wrapper.vm.handleCurrentFlowContinue();await flushPromises();expect(wrapper.text()).toContain('Your consultation request has been received');
  expect(wrapper.vm.pollingForDownload).toBe(false);expect(get.mock.calls.some(([url])=>url.includes('/100/status'))).toBe(false);
});
it('still rejects an unconfigured empty form',async()=>{await render(false,false);expect(wrapper.vm.fatalError).toContain('No documents configured');});
it('requires adult and coaching scope choices before accepting a request',async()=>{
  await render();wrapper.vm.step=1;await wrapper.vm.submitConsent();expect(wrapper.vm.stepError).toContain('Adult self enrollment');expect(post).not.toHaveBeenCalled();
  wrapper.vm.intakeResponses.submission.adult_confirmation=true;await wrapper.vm.submitConsent();expect(wrapper.vm.stepError).toContain('Life coaching scope');expect(post).not.toHaveBeenCalled();
});
it('keeps coaching enrollment separate from clinical questions and requires all coaching signatures',async()=>{
  await render(true);expect(wrapper.vm.fatalError).toBe('');expect(wrapper.vm.looksLikeOfficeIntake).toBe(false);
  expect(wrapper.vm.flowSteps.map(s=>s.type)).toEqual(['document','document','document']);
  wrapper.vm.sessionToken='synthetic-session';wrapper.vm.submissionId=100;wrapper.vm.step=2;
  await wrapper.vm.finalizePacket();await flushPromises();
  expect(wrapper.vm.stepError).toContain('review and sign');expect(post.mock.calls.some(([url])=>url.endsWith('/finalize'))).toBe(false);
});
it('resolves legacy document references and walks each required agreement without an empty document page',async()=>{
  await render(true,true,data=>{data.link.intake_steps=data.templates.map(t=>({id:`doc-${t.id}`,type:'document',template_id:String(t.id)}));});
  wrapper.vm.sessionToken='synthetic-session';wrapper.vm.submissionId=100;wrapper.vm.step=2;
  await flushPromises();
  for(const id of [1,2,3]) {
    expect(wrapper.vm.currentDoc.id).toBe(id);
    expect(wrapper.vm.currentDocumentUnavailable).toBe(false);
    expect(wrapper.find('.html-preview').text()).toContain('Coaching agreement for test');
    wrapper.vm.signatureData='data:image/png;base64,c3ludGhldGlj';
    await wrapper.vm.completeCurrentDocument();await flushPromises();
    expect(post).toHaveBeenCalledWith(`/public-intake/kimi-coaching-enrollment/100/document/${id}/sign`,expect.objectContaining({signatureData:expect.stringContaining('data:image/png')}));
    expect(wrapper.vm.stepError).toBe('');
  }
  expect([1,2,3].every(id=>wrapper.vm.docStatus[id])).toBe(true);
  expect(wrapper.text()).not.toContain('No document selected');
});
it('offers document recovery without losing answers or bypassing a required signature',async()=>{
  await render(true,true,data=>{data.templates.splice(1,1);});
  wrapper.vm.step=2;wrapper.vm.currentFlowIndex=1;
  wrapper.vm.intakeResponses.submission.goals='My saved coaching goal';
  await flushPromises();
  expect(wrapper.text()).toContain('Document unavailable');
  expect(wrapper.text()).not.toContain('Untitled');
  expect(wrapper.find('.doc-nav button').element.disabled).toBe(false);
  await wrapper.vm.completeCurrentDocument();expect(post).not.toHaveBeenCalled();
  get.mockImplementation(async url=>({data:url.endsWith('/kimi-coaching-enrollment')?{link:{id:9},templates:[1,2,3].map(id=>({id,name:`Coaching agreement ${id}`,template_type:'html',document_action_type:'signature',html_content:'<p>Recovered agreement</p>'}))}:{}}));
  await wrapper.findAll('button').find(b=>b.text()==='Try loading the agreement again').trigger('click');await flushPromises();
  expect(wrapper.vm.currentDoc.id).toBe(2);expect(wrapper.vm.currentFlowIndex).toBe(1);
  expect(wrapper.vm.intakeResponses.submission.goals).toBe('My saved coaching goal');
  expect(wrapper.vm.currentDocumentUnavailable).toBe(false);
  await wrapper.vm.completeCurrentDocument();expect(wrapper.vm.stepError).toMatch(/signature/i);
  expect(post).not.toHaveBeenCalled();
});
it('refuses to sign an HTML agreement whose text failed to load',async()=>{
  await render(true,true,data=>{data.templates[0].html_content='';});
  wrapper.vm.step=2;await flushPromises();wrapper.vm.signatureData='data:image/png;base64,c3ludGhldGlj';
  await wrapper.vm.completeCurrentDocument();
  expect(wrapper.vm.stepError).toContain('could not be loaded');
  expect(post).not.toHaveBeenCalled();expect(wrapper.vm.currentFlowIndex).toBe(0);
});
it('a coaching channel without custom messages still has no clinical provider, insurance or gender flow',async()=>{
 await render(true,true,data=>{data.link.master_channel='coaching';data.link.custom_messages=null;data.link.inherits_office_master=1;});
 expect(wrapper.vm.looksLikeOfficeIntake).toBe(false);
 expect(wrapper.vm.flowSteps.map(s=>s.type)).toEqual(['document','document','document']);
 wrapper.vm.step=2;await flushPromises();
 expect(wrapper.find('#enrollment-therapist-gender').exists()).toBe(false);
 expect(wrapper.find('#enrollment-service-location').exists()).toBe(false);
 expect(wrapper.text()).not.toContain('Use Insurance');
});
