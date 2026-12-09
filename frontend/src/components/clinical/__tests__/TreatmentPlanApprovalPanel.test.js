import { beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
import api from '../../../services/api';
import Panel from '../TreatmentPlanApprovalPanel.vue';
beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: { approval: { contentHash: 'current-hash', providerApproved: false, supervisorApproved: false, ready: false }, canProviderSign: true } });
  api.post.mockResolvedValue({ data: { approval: { contentHash: 'current-hash', providerApproved: true, supervisorApproved: false, ready: false } } });
});
it('shows the supervisor change request to the plan author with the recorded feedback', async () => {
  api.get.mockResolvedValue({data:{approval:{providerApproved:true,changesRequested:true,changeRequest:{feedback:'Clarify the measurable frequency for objective 1.'}},canProviderSign:true}});
  const wrapper=mount(Panel,{props:{agencyId:4,clientId:50,planId:10}});
  await flushPromises();
  expect(wrapper.get('[aria-label="Treatment plan changes requested"]').text()).toContain('Clarify the measurable frequency');
  expect(wrapper.text()).not.toContain('Clinical approval is complete');
  wrapper.unmount();
});
it('requires an explicit provider attestation and preserves the supervisor review step', async () => {
  const wrapper = mount(Panel, { props: { agencyId: 4, clientId: 50, planId: 10 } });
  await flushPromises();
  const button = wrapper.findAll('button').find(item => item.text().includes('Sign plan'));
  expect(button.attributes('disabled')).toBeDefined();
  expect(wrapper.text()).not.toMatch(/quick sign/i);
  await wrapper.find('input[type=checkbox]').setValue(true);
  await button.trigger('click'); await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/medical-billing/treatment-plans/10/provider-review', { agencyId: 4, clientId: 50, contentHash: 'current-hash', reviewedAndAccurate: true });
  expect(wrapper.text()).toContain('Supervisor: Review required');
  expect(wrapper.emitted('updated')).toHaveLength(1);
  wrapper.unmount();
});
it('never offers another user a provider signing button', async () => {
  api.get.mockResolvedValue({ data: { approval: { providerApproved: false, supervisorApproved: false }, canProviderSign: false } });
  const wrapper = mount(Panel, { props: { agencyId: 4, clientId: 50, planId: 10 } });
  await flushPromises();
  expect(wrapper.find('input[type=checkbox]').exists()).toBe(false);
  expect(wrapper.text()).toContain('assigned supervisor');
  wrapper.unmount();
});

it('discards an approval response when the authorized client or plan changes', async () => {
  let finishOld;
  api.get.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
  const wrapper = mount(Panel, { props: { agencyId: 4, clientId: 50, planId: 10 } });
  await wrapper.setProps({ clientId: 51, planId: 11 }); await flushPromises();
  finishOld({ data: { approval: { contentHash: 'old-client-hash', providerApproved: true, supervisorApproved: true, ready: true }, canProviderSign: false } }); await flushPromises();
  expect(wrapper.text()).toContain('Provider: Review required');
  await wrapper.find('input[type=checkbox]').setValue(true);
  await wrapper.findAll('button').find(item => item.text().includes('Sign plan')).trigger('click'); await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/medical-billing/treatment-plans/11/provider-review', { agencyId: 4, clientId: 51, contentHash: 'current-hash', reviewedAndAccurate: true });
  wrapper.unmount();
});


it('shows the saved score, missing criteria, and missing supervisor on a signed plan', async () => {
  api.get.mockResolvedValue({ data: {
    approval: { providerApproved: true, supervisorApproved: false, supervisorUserId: null },
    documentationReview: { score: 90, missing: [{ label: 'Discharge criteria', message: 'Review against the current goals.' }] }
  } });
  const wrapper = mount(Panel, { props: { agencyId: 4, clientId: 50, planId: 10 } });
  await flushPromises();
  expect(wrapper.text()).toContain('Signed and reviewed');
  expect(wrapper.text()).toContain('No clinical supervisor is assigned');
  expect(wrapper.text()).toContain('90%');
  expect(wrapper.text()).toContain('Review against the current goals.');
  wrapper.unmount();
});

it('allows an independent provider to activate their previously signed draft and share it', async () => {
  const approval = { contentHash: 'current-hash', providerApproved: true, supervisorApproved: false, supervisorRequired: false, ready: true };
  api.get.mockResolvedValue({ data: { approval, planStatus: 'draft', canProviderSign: true } });
  api.post.mockResolvedValue({ data: { approval, planStatus: 'active' } });
  const wrapper = mount(Panel, { props: { agencyId: 4, clientId: 50, planId: 10 } });
  await flushPromises();
  expect(wrapper.text()).not.toMatch(/supervisor/i);
  expect(wrapper.find('input[type=checkbox]').exists()).toBe(false);
  await wrapper.findAll('button').find(item => item.text() === 'Complete plan approval').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/medical-billing/treatment-plans/10/provider-review', {
    agencyId: 4, clientId: 50, contentHash: 'current-hash', reviewedAndAccurate: true
  });
  expect(wrapper.text()).toContain('Clinical approval is complete');
  wrapper.unmount();
});

it.each([true,false])('explains who must finalize independent author approval (author=%s)',async canProviderSign=>{
 api.get.mockResolvedValue({data:{approval:{providerApproved:true,supervisorRequired:false,ready:true},planStatus:'draft',canProviderSign}});
 const wrapper=mount(Panel,{props:{agencyId:4,clientId:50,planId:10}});await flushPromises();
 expect(wrapper.text()).toContain('must complete plan approval');expect(wrapper.text()).toContain(canProviderSign?'you, as the plan author':'the plan author');
 expect(wrapper.findAll('button').some(b=>b.text()==='Complete plan approval')).toBe(canProviderSign);wrapper.unmount();
});
it('names the assigned clinical supervisor waiting to approve the plan',async()=>{
 api.get.mockResolvedValue({data:{approval:{providerApproved:true,supervisorApproved:false,supervisorRequired:true,supervisorUserId:8,supervisorName:'QA Supervisor'},planStatus:'draft',canProviderSign:false}});
 const wrapper=mount(Panel,{props:{agencyId:4,clientId:50,planId:10}});await flushPromises();expect(wrapper.text()).toContain('QA Supervisor must review');wrapper.unmount();
});

it.each(['enter','acknowledge'])('offers an inline choice for a missing precipitating event date (%s)',async path=>{
  api.get.mockResolvedValue({data:{approval:{contentHash:'revision',providerApproved:false,eventMonths:[{code:'F43.22',description:'Synthetic diagnosis',month:''}]},planStatus:'draft',canProviderSign:true}});
  const wrapper=mount(Panel,{props:{agencyId:4,clientId:50,planId:10}});
  await flushPromises();
  expect(wrapper.text()).toContain('F43.22');
  const button=label=>wrapper.findAll('button').find(item=>item.text().includes(label));
  expect(button('Acknowledge and sign').attributes('disabled')).toBeDefined();
  await wrapper.get('[type=checkbox]').setValue(true);
  if(path==='enter'){
    await button('Enter month and year').trigger('click');
    await wrapper.get('[type=month]').setValue('2026-09');
    await button('Sign plan').trigger('click');
  }else await button('Acknowledge and sign').trigger('click');
  expect(api.post).toHaveBeenCalledWith('/medical-billing/treatment-plans/10/provider-review',
    {agencyId:4,clientId:50,contentHash:'revision',reviewedAndAccurate:true,...(path==='enter'?{eventMonths:[{code:'F43.22',month:'2026-09'}]}:{acknowledgedEventMonths:['F43.22']})});
  wrapper.unmount();
});
