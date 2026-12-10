import { shallowMount, flushPromises } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import Portal from '../CandidatePreHirePortalView.vue';
// Account readiness does not render PDFs; avoid loading PDF.js browser APIs in jsdom.
vi.mock('../../components/prehire/HireDocumentPreview.vue', () => ({ default: {
  name: 'HireDocumentPreview',
  props: ['fieldDefinitions', 'signatureData', 'editable'],
  emits: ['ready', 'opened', 'update:fieldValues', 'request-signature'],
  template: '<div />'
} }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../services/api', () => ({ default: api }));
vi.mock('axios', () => ({ default: { create: () => api } }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { token: 'fixture' }, query: {} }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../composables/useOnboardingActivity.js', () => ({ useOnboardingActivity: () => ({}) }));
let state;
beforeEach(() => {
  vi.clearAllMocks();
  state = { candidate: { status: 'ONBOARDING', workEmail: 'staff@example.invalid', passwordFinalized: false, canFinalizeLogin: false }, agency: { name: 'Fixture' }, hireAccountMode: 'group_password', journey: {}, workflow: { supervisor: {} }, tasks: [] };
  api.get.mockImplementation(async url => ({ data: url.includes('suggestions') ? { suggestions: [] } : state }));
});
async function mountAccount() {
  const wrapper = shallowMount(Portal, { global: { stubs: { HirePortalWorkspace: { template: '<div><slot name="account" /></div>' } } } });
  await flushPromises();
  return wrapper;
}
it('explains prerequisites and hides password entry until all required onboarding is ready', async () => {
  const wrapper = await mountAccount();
  expect(wrapper.text()).toContain('Complete all required onboarding steps first');
  expect(wrapper.find('input[autocomplete="new-password"]').exists()).toBe(false);
  wrapper.unmount();
});
it('shows password preparation at the final step without claiming that it activates login', async () => {
  state.candidate.canFinalizeLogin = true;
  const wrapper = await mountAccount();
  expect(wrapper.findAll('input[autocomplete="new-password"]')).toHaveLength(2);
  expect(wrapper.text()).toContain('when People Operations activates');
  wrapper.unmount();
});
it('keeps submitted onboarding read-only while staff activation is pending', async () => {
  state.journey.onboardingCompletedAt = '2026-09-26';
  state.candidate.passwordFinalized = true;
  const wrapper = await mountAccount();
  expect(wrapper.text()).toContain('activate your account after onboarding review');
  expect(wrapper.find('input[autocomplete="new-password"]').exists()).toBe(false);
  wrapper.unmount();
});
it('keeps a candidate contract iframe, consent stage and unsaved values intact while its handbook modal is read',async()=>{
 state.agency={id:6,name:'Next Level Up'};state.tasks=[{id:7,title:'Employment agreement',taskType:'document',actionType:'signature',status:'pending',metadata:{contractGeneration:true}}];
 api.get.mockImplementation(async url=>({data:url.endsWith('/tasks/7')?{document:{htmlContent:'<p>Approved contract terms.</p>'},metadata:{contractGeneration:true},auditTrail:{portalConsent:{given:true}}}:state}));
 const wrapper=shallowMount(Portal,{attachTo:document.body,global:{stubs:{HirePortalWorkspace:{props:['data'],template:'<button class="open-contract" @click="$emit(\'document\',data.tasks[0])">Open agreement</button>'},ContractHandbookModal:{props:['open','sectionSlug'],template:'<div v-if="open" class="handbook-modal-test"><span>{{sectionSlug}}</span><button @click="$emit(\'close\')">Close</button></div>'}}}});
 await flushPromises();await wrapper.get('.open-contract').trigger('click');await flushPromises();const frame=wrapper.get('iframe.contract-html-preview').element;expect(frame.getAttribute('sandbox')).toBe('allow-scripts');wrapper.vm.$.setupState.fieldValues={answer:'Unfinished candidate answer'};
 window.dispatchEvent(new MessageEvent('message',{origin:'null',source:window,data:{type:'contract-handbook-reference',agencyId:6,sectionSlug:'testing-services',expectedVersionId:42}}));await flushPromises();expect(wrapper.find('.handbook-modal-test').exists()).toBe(false);
 window.dispatchEvent(new MessageEvent('message',{origin:'null',source:frame.contentWindow,data:{type:'contract-handbook-reference',agencyId:6,sectionSlug:'testing-services',expectedVersionId:42}}));await flushPromises();expect(wrapper.get('.handbook-modal-test').text()).toContain('testing-services');await wrapper.get('.handbook-modal-test button').trigger('click');await flushPromises();
 expect(wrapper.get('iframe.contract-html-preview').element).toBe(frame);expect(wrapper.vm.$.setupState.panelStep).toBe('review');expect(wrapper.vm.$.setupState.fieldValues.answer).toBe('Unfinished candidate answer');expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
});
it('offers the same final password step for explicit app-only hires without claiming activation',async()=>{
  state.hireAccountMode='app_only';state.candidate.canFinalizeLogin=true;
  const wrapper=await mountAccount();expect(wrapper.findAll('input[autocomplete="new-password"]')).toHaveLength(2);
  expect(wrapper.text()).toContain('when People Operations activates');wrapper.unmount();
});
it.each(['app_only',null])('uses the normal reservation endpoint for non-group mode %s',async mode=>{
  state.hireAccountMode=mode;state.candidate.status='PREHIRE_OPEN';state.candidate.workEmail=null;state.portalPhase='account_setup';
  api.get.mockImplementation(async url=>({data:url.includes('suggestions')?{enabled:true,domain:'example.com',suggestions:[{email:'qa.nlu.casey.work@example.com'}]}:state}));
  const wrapper=shallowMount(Portal,{global:{stubs:{HirePortalWorkspace:{template:'<div><slot name="work-email" /></div>'}}}});
  await flushPromises();
  expect(api.get.mock.calls.some(([url])=>url.includes('account/suggestions'))).toBe(true);
  await wrapper.find('button.btn-primary').trigger('click');await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/prehire-portal/fixture/workflow/work-email',{email:'qa.nlu.casey.work@example.com'});
  expect(api.post.mock.calls.some(([url])=>url.includes('account/provision'))).toBe(false);wrapper.unmount();
});
it('keeps group username provisioning on its existing external-account route',async()=>{
  state.candidate.status='PREHIRE_OPEN';state.candidate.workEmail=null;state.portalPhase='account_setup';
  api.get.mockImplementation(async url=>({data:url.includes('suggestions')?{enabled:true,domain:'itsco.health',suggestions:[{email:'staff@itsco.health'}]}:state}));
  const wrapper=shallowMount(Portal,{global:{stubs:{HirePortalWorkspace:{template:'<div><slot name="work-email" /></div>'}}}});
  await flushPromises();await wrapper.find('button.btn-primary').trigger('click');await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/prehire-portal/fixture/account/provision',{workEmail:'staff@itsco.health'});wrapper.unmount();
});

it('keeps direct-deposit answers available when the embedded PDF is unavailable and confirms a retained signature', async () => {
  state.tasks = [{ id: 9, title: 'Direct deposit', taskType: 'document', actionType: 'signature', status: 'pending' }];
  const detail = {
    document: { templateType: 'pdf', fieldDefinitions: [
      { id: 'bank', type: 'text', label: 'Bank name', required: true, x: 20, y: 20, width: 150, height: 20 }
    ] },
    auditTrail: { portalConsent: { given: true } }
  };
  let posted = false;
  api.get.mockImplementation(async url => ({ data: url.endsWith('/tasks/9')
    ? (posted ? { ...detail, signedFileUrl: '/prehire-portal/fixture/tasks/9/signed-file' } : detail) : state }));
  api.post.mockImplementation(async () => { posted = true; throw new Error('Request timed out'); });
  const wrapper = shallowMount(Portal, { global: { stubs: {
    HirePortalWorkspace: { props: ['data'], template: '<button class="open-task" @click="$emit(\'document\',data.tasks[0])">Open form</button>' },
    AdaptiveSignatureCapture: { template: '<button class="signature-fixture" @click="$emit(\'update:modelValue\', \'Sample Employee\')">Sign fixture</button>' }
  } } });
  await flushPromises();
  await wrapper.get('.open-task').trigger('click');
  await flushPromises();
  await wrapper.findAll('.doc-entry-choice button').find(button => button.text() === 'Use separate form fields').trigger('click');
  const advance = () => wrapper.findAll('button').find(button => button.text().includes('Continue to signature'));
  expect(advance().attributes('disabled')).toBeDefined();
  await wrapper.get('#hire-doc-bank').setValue('Fictional Bank');
  await wrapper.get('.doc-entry-choice a').trigger('click');
  await wrapper.get('.doc-entry-choice input[type=checkbox]').setValue(true);
  await advance().trigger('click');
  await wrapper.get('.signature-fixture').trigger('click');
  await wrapper.findAll('button').find(button => button.text() === 'Submit signature').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/prehire-portal/fixture/tasks/9/sign',
    expect.objectContaining({ fieldValues: { bank: 'Fictional Bank' } }), { timeout: 90000 });
  expect(wrapper.get('.document-save-receipt').text()).toContain('Direct deposit was signed and saved');
  wrapper.unmount();
});


it('opens a mapped onboarding PDF on the page and submits its data with the applied signature', async () => {
  state.tasks = [{ id: 10, title: 'Employment eligibility', taskType: 'document', actionType: 'signature', status: 'pending' }];
  const fields = [
    { id: 'name', type: 'text', label: 'Legal name', required: true, x: 30, y: 150, width: 160, height: 16, page: 1 },
    { id: 'signature', type: 'signature', label: 'Employee signature', x: 30, y: 70, width: 160, height: 16, page: 1 }
  ];
  api.get.mockImplementation(async url => ({ data: url.endsWith('/tasks/10') ? {
    document: { templateType: 'pdf', fieldDefinitions: fields },
    auditTrail: { portalConsent: { given: true } }
  } : state }));
  api.post.mockResolvedValue({ data: { ok: true } });
  const wrapper = shallowMount(Portal, { global: { stubs: {
    HirePortalWorkspace: { props: ['data'], template: '<button class="open-task" @click="$emit(\'document\',data.tasks[0])">Open form</button>' },
    AdaptiveSignatureCapture: { template: '<button class="signature-fixture" @click="$emit(\'update:modelValue\', \'synthetic-signature\')">Sign fixture</button>' }
  } } });
  await flushPromises();
  await wrapper.get('.open-task').trigger('click');
  await flushPromises();
  const editor = wrapper.findComponent({ name: 'HireDocumentPreview' });
  const dialog = wrapper.get('dialog.inline-signature-dialog').element;
  dialog.showModal = vi.fn();
  dialog.close = () => dialog.dispatchEvent(new Event('close'));
  expect(editor.props('editable')).toBe(true);
  expect(editor.props('fieldDefinitions')).toEqual(fields);
  const submit = () => wrapper.findAll('button').find(button => button.text() === 'Submit signed document');
  expect(submit().attributes('disabled')).toBeDefined();

  editor.vm.$emit('ready', true);
  editor.vm.$emit('request-signature');
  await wrapper.vm.$nextTick();
  expect(dialog.showModal).toHaveBeenCalledTimes(1);
  await wrapper.get('.signature-fixture').trigger('click');
  await wrapper.findAll('button').find(button => button.text() === 'Apply to document').trigger('click');
  expect(editor.props('signatureData')).toBe('synthetic-signature');
  await submit().trigger('click');
  expect(wrapper.get('.review-actions [role=alert]').text()).toContain('complete all required fields');
  expect(api.post).not.toHaveBeenCalled();

  editor.vm.$emit('update:fieldValues', { name: 'Synthetic Hire' });
  await wrapper.vm.$nextTick();
  await submit().trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/prehire-portal/fixture/tasks/10/sign', {
    signatureData: 'synthetic-signature', fieldValues: { name: 'Synthetic Hire' }, documentAnnotations: []
  }, { timeout: 90000 });
  expect(wrapper.get('.document-save-receipt').text()).toContain('was signed and saved');
  wrapper.unmount();
});

it.each(['Colorado pregnancy accommodation notice', 'Colorado FAMLI program notice (2026)'])(
  'allows explicit acknowledgement after reading the full PDF for an issued %s', async title => {
    const notice = { id: 21, title, taskType: 'document', actionType: 'review', status: 'pending' };
    const next = { ...notice, id: 22, title: 'Next notice' };
    state.tasks = [notice, next];
    api.get.mockImplementation(async url => ({ data: url.includes('/tasks/')
      ? { document: { templateType: 'pdf' }, auditTrail: { portalConsent: { given: true } } } : state }));
    api.post.mockImplementation(async () => { notice.status = 'completed'; return { data: { ok: true } }; });
    const open = async () => {
      const wrapper = shallowMount(Portal, { global: { stubs: { HirePortalWorkspace: {
        props: ['data'], template: '<div><button v-for="t in data.tasks" class="open-review" @click="$emit(\'document\',t)">{{ t.title }} {{ t.status }}</button></div>'
      } } } });
      await flushPromises();
      return wrapper;
    };
    const wrapper = await open();
    await wrapper.get('.open-review').trigger('click');
    await flushPromises();
    const viewer = wrapper.getComponent({ name: 'HireDocumentPreview' });
    viewer.vm.$emit('ready', false);
    const acknowledge = () => wrapper.get('.review-actions button');
    expect(acknowledge().element.disabled).toBe(true);
    viewer.vm.$emit('opened');
    await flushPromises();
    expect(acknowledge().element.disabled).toBe(true);
    await wrapper.get('.review-actions input').setValue(true);
    expect(api.post).not.toHaveBeenCalled();
    await acknowledge().trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/prehire-portal/fixture/tasks/21/acknowledge');
    wrapper.unmount();
    const refreshed = await open();
    expect(refreshed.get('.open-review').text()).toContain('completed');
    await refreshed.findAll('.open-review')[1].trigger('click');
    await flushPromises();
    expect(refreshed.get('.review-actions button').element.disabled).toBe(true);
    expect(refreshed.find('.review-actions input').exists()).toBe(false);
    refreshed.unmount();
  }
);

it('reopens an interrupted group selection and retries the retained address', async () => {
  const address = 'chosen@tenant.test';
  state.candidate.workEmail = address;
  state.workflow.groupEmailSetup = { pending: true, email: address };
  api.post.mockImplementationOnce(async () => {
    state = { ...state, candidate: { ...state.candidate, usernameChosen: true },
      workflow: { ...state.workflow, groupEmailSetup: { pending: false, email: address } } };
  });
  const wrapper = shallowMount(Portal, { global: { stubs: {
    HirePortalWorkspace: { template: '<div><slot name="work-email" /></div>' }
  } } });
  await flushPromises();
  expect(wrapper.text()).toContain('Finish work email setup');
  expect(api.get.mock.calls.some(([url]) => url.includes('/suggestions'))).toBe(false);
  await wrapper.get('button.btn-primary').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/prehire-portal/fixture/account/provision', { workEmail: address });
  expect(wrapper.text()).toContain('Your username is saved');
  expect(wrapper.text()).not.toContain('Retry email setup');
  wrapper.unmount();
});
