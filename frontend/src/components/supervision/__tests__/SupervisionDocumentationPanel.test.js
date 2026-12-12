import { mount,flushPromises } from '@vue/test-utils';
import { beforeEach,describe,it,expect,vi } from 'vitest';
import SupervisionDocumentationPanel from '../SupervisionDocumentationPanel.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),put:vi.fn(),post:vi.fn(),patch:vi.fn()}}));
const settings={policy:{version:2,cosignTiming:'before_submission',cosignDueDays:7,nonBillableReview:'all',noteTypes:[]},canManage:true,canAttest:true,noteTypes:['TERMINATION','TREATMENT_PLAN']};
beforeEach(()=>{vi.resetAllMocks();api.get.mockResolvedValue({data:structuredClone(settings)});api.put.mockResolvedValue({data:{ok:true}});});
describe('supervisee documentation controls',()=>{
  it('lets the separate clinical supervisor review notes but not cosign or change the billing supervisor policy',async()=>{
    api.get.mockImplementation(url=>Promise.resolve({data:url.endsWith('/documentation-policy')?{...settings,canManage:false,canAttest:false,canReview:true,policy:{...settings.policy,supervisorUserId:9,supervisors:[{id:9,name:'Billing Supervisor'}]}}:url.endsWith('/document-reviews')?{documents:[{id:4,type:'note',title:'Progress',noteType:'PROGRESS'}]}:{content:'Shared clinical content',contentHash:'source'}}));
    const w=mount(SupervisionDocumentationPanel,{props:{agencyId:1,providerId:7}});await flushPromises();
    expect(w.text()).toContain('Billing Supervisor');expect(w.find('fieldset').attributes('disabled')).toBeDefined();expect(w.text()).not.toContain('Save supervision policy');
    await w.findAll('button').find(b=>b.text()==='Refresh documents').trigger('click');await flushPromises();await w.findAll('button').find(b=>b.text()==='Open').trigger('click');await flushPromises();
    expect(w.text()).toContain('Shared clinical content');expect(w.text()).toContain('Record clinical review');expect(w.text()).not.toContain('Cosign this note');expect(w.find('option[value="rendering_provider_oversight"]').exists()).toBe(false);w.unmount();
  });
  it('turns individual non-service types off without changing other types or mandatory amendments',async()=>{
    api.get.mockResolvedValue({data:{...structuredClone(settings),noteTypes:['TERMINATION','CONTACT_NOTE','TREATMENT_PLAN']}});
    const w=mount(SupervisionDocumentationPanel,{props:{agencyId:1,providerId:7}});await flushPromises();
    const toggles=w.findAll('.types input');expect(toggles).toHaveLength(3);expect(toggles.every(t=>t.element.checked)).toBe(true);
    await toggles[1].setValue(false);await w.find('textarea').setValue('Contact notes no longer need discretionary review');await w.find('form').trigger('submit');await flushPromises();
    expect(api.put).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({policy:expect.objectContaining({nonBillableReview:'selected',noteTypes:['TERMINATION','TREATMENT_PLAN']})}));
    expect(w.text()).toContain('Amendments and addenda always require supervisor sign-off.');w.unmount();
  });
  it('saves policy against its version and tenant, without financial fields',async()=>{
    const w=mount(SupervisionDocumentationPanel,{props:{agencyId:1,providerId:7}});await flushPromises();await w.find('select').setValue('after_submission');await w.find('textarea').setValue('Approved permitted deferred review workflow');await w.find('form').trigger('submit');await flushPromises();
    expect(api.put).toHaveBeenCalledWith('/supervision/supervisee/7/documentation-policy',expect.objectContaining({agencyId:1,version:2,policy:expect.objectContaining({cosignTiming:'after_submission'})}));expect(w.text()).not.toContain('Billed amount');w.unmount();
  });
  it('shows a supervisee read-only controls and no ability to attest on a supervisor’s behalf',async()=>{
    api.get.mockResolvedValue({data:{...settings,canManage:false,canAttest:false}});const w=mount(SupervisionDocumentationPanel,{props:{agencyId:1,providerId:7}});await flushPromises();
    expect(w.find('fieldset').attributes('disabled')).toBeDefined();expect(w.text()).not.toContain('Schedule review block');expect(w.text()).not.toContain('Save supervision policy');w.unmount();
  });
  it('hides clinical controls when access is denied',async()=>{
    api.get.mockRejectedValue({response:{status:403}});const w=mount(SupervisionDocumentationPanel,{props:{agencyId:1,providerId:7}});await flushPromises();expect(w.find('section').exists()).toBe(false);w.unmount();
  });
});

it('shows recorded, pending and applied co-sign time without exposing internal submitted status', async () => {
  api.get.mockImplementation(url => Promise.resolve({data:
    url.endsWith('/documentation-policy') ? structuredClone(settings) :
    url.endsWith('/cosign-time') ? {items: [
      {id: 1, note_id: 10, active_seconds: 60, claim_status: null},
      {id: 2, note_id: 11, active_seconds: 120, payroll_time_claim_id: 50, claim_status: 'submitted'},
      {id: 3, note_id: 12, active_seconds: 180, payroll_time_claim_id: 51, claim_status: 'approved', target_payroll_period_id: 4, applied_amount: 1.63}
    ]} : {items: []}
  }));
  const w = mount(SupervisionDocumentationPanel, {props: {agencyId: 1, providerId: 7}});
  await flushPromises();
  const timeSection = w.findAll('details').find(d => d.find('summary').text() === 'Documentation review time');
  timeSection.element.open = true;
  await timeSection.trigger('toggle'); await flushPromises();
  expect(timeSection.text()).toContain('Recorded — awaiting confirmation');
  expect(timeSection.text()).toContain('Awaiting payroll review');
  expect(timeSection.text()).toContain('Applied to payroll');
  expect(timeSection.text().toLowerCase()).not.toContain('submitted');
  expect(timeSection.findAll('button').filter(b => b.text() === 'Confirm recorded time')).toHaveLength(1);
  w.unmount();
});

describe('separate supervision workspace tabs', () => {
  it('keeps settings separate without loading case, queue, time, or service billing data', async () => {
    const w = mount(SupervisionDocumentationPanel, {props: {agencyId: 1, providerId: 7, mode: 'settings'}});
    await flushPromises();
    expect(w.text()).toContain('Documentation settings');
    expect(w.text()).toContain('Save supervision policy');
    expect(w.find('.review-queue').exists()).toBe(false);
    expect(w.find('.review-time').exists()).toBe(false);
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(['/supervision/supervisee/7/documentation-policy']);
    expect(api.get).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({skipGlobalLoading: true}));
    w.unmount();
  });

  it('loads the documentation queue only when selected and retains it on tab return', async () => {
    api.get.mockImplementation(url => Promise.resolve({data: url.endsWith('/documentation-policy') ? structuredClone(settings) : {documents: [{id: 4, type: 'note', title: 'Progress note', noteType: 'PROGRESS', reviewRequested: true}]}}));
    const w = mount(SupervisionDocumentationPanel, {props: {agencyId: 1, providerId: 7, mode: 'settings'}});
    await flushPromises();
    await w.setProps({mode: 'queue'}); await flushPromises();
    expect(w.text()).toContain('Progress note');
    expect(w.text()).not.toContain('Save supervision policy');
    expect(w.find('.review-time').exists()).toBe(false);
    const queueCalls = () => api.get.mock.calls.filter(([url]) => url.endsWith('/document-reviews'));
    expect(queueCalls()).toHaveLength(1);
    expect(queueCalls()[0][1]).toMatchObject({skipGlobalLoading: true, params: {agencyId: 1}});
    await w.setProps({mode: 'settings'}); await w.setProps({mode: 'queue'}); await flushPromises();
    expect(queueCalls()).toHaveLength(1);
    w.unmount();
  });

  it('loads tracked and manual review time in its own tab with the activity explained', async () => {
    api.get.mockImplementation(url => Promise.resolve({data: url.endsWith('/documentation-policy') ? structuredClone(settings) : {items: []}}));
    const w = mount(SupervisionDocumentationPanel, {props: {agencyId: 1, providerId: 7, mode: 'time'}});
    await flushPromises();
    expect(w.text()).toContain('Documentation review time');
    expect(w.text()).toContain('Rendering provider oversight means');
    expect(w.text()).not.toContain('RPO');
    expect(w.find('fieldset').exists()).toBe(false);
    expect(w.find('.review-queue').exists()).toBe(false);
    expect(api.get.mock.calls.map(([url]) => url)).toEqual([
      '/supervision/supervisee/7/documentation-policy',
      '/supervision/supervisee/7/cosign-time',
      '/supervision/supervisee/7/review-time'
    ]);
    expect(api.get.mock.calls.every(([, options]) => options.skipGlobalLoading)).toBe(true);
    w.unmount();
  });

  it('does not leak another provider’s queue when the selection changes mid-request', async () => {
    let finishOld;
    api.get.mockImplementation(url => {
      if (url.endsWith('/documentation-policy')) return Promise.resolve({data: structuredClone(settings)});
      if (url.includes('/7/document-reviews')) return new Promise(resolve => {finishOld = resolve;});
      return Promise.resolve({data: {documents: [{id: 8, type: 'note', title: 'New provider note'}]}});
    });
    const w = mount(SupervisionDocumentationPanel, {props: {agencyId: 1, providerId: 7, mode: 'queue'}});
    await flushPromises();
    await w.setProps({providerId: 9}); await flushPromises();
    finishOld({data: {documents: [{id: 4, type: 'note', title: 'Old provider note'}]}}); await flushPromises();
    expect(w.text()).toContain('New provider note');
    expect(w.text()).not.toContain('Old provider note');
    w.unmount();
  });
});

it('opens the selected signed plan and submits the reviewed version after explicit attestation',async()=>{
  api.get.mockImplementation(url=>Promise.resolve({data:url.endsWith('/documentation-policy') ?
    {...settings,canReview:true} : url.endsWith('/treatment_plan/24') ?
    {type:'treatment_plan',id:24,content:'Synthetic treatment plan',contentHash:'reviewed-plan-24',canReviewPlan:true} : {documents:[]}}));
  api.post.mockResolvedValue({data:{}});
  const wrapper=mount(SupervisionDocumentationPanel,{props:{mode:'queue',initialPlanId:24,agencyId:1,providerId:7}});
  await flushPromises();
  const approval=wrapper.findAll('button').find(button=>button.text()==='Approve and sign treatment plan');
  expect(approval.element.disabled).toBe(true);
  await wrapper.get('.review-queue form input[type=checkbox]').setValue(true);
  await wrapper.get('.review-queue form').trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/supervision/supervisee/7/document-reviews',expect.objectContaining({
    documentType:'treatment_plan',documentId:24,contentHash:'reviewed-plan-24',outcome:'approved',attested:true
  }));
  expect(wrapper.emitted('plan-reviewed')).toHaveLength(1);
  wrapper.unmount();
});
