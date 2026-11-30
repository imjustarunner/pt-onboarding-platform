import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
import api from '../../../services/api';
import Setup from '../CoachingPracticeSetup.vue';
const ready={serviceCategories:['clinical','learning','coaching'],inquiry:{configured:true,path:'/intake/inquiry'},enrollment:{configured:true,path:'/intake/enroll',agreementCount:3},sender:{configured:false},availability:{configured:false},testInbox:'testing@itsco.health'};
it('shows real configuration gaps and the existing example.com test inbox',async()=>{
  api.get.mockResolvedValue({data:ready});const w=mount(Setup,{props:{agencyId:432,slug:'kimi'}});await flushPromises();
  expect(api.get).toHaveBeenCalledWith('/agencies/432/coaching-setup',{skipGlobalLoading:true});
  expect(w.text()).toContain('clinical · learning · coaching');expect(w.text()).toContain('sender is not configured');expect(w.text()).toContain('3 active coaching agreements');expect(w.text()).toContain('testing@itsco.health');
  expect(w.text()).not.toContain('ready to launch');w.unmount();
});
it('clears old practice readiness on a tenant change and shows request failures',async()=>{
  let finish;api.get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockRejectedValueOnce(Error('offline'));
  const w=mount(Setup,{props:{agencyId:432,slug:'kimi'}});await w.setProps({agencyId:999,slug:'other'});await flushPromises();
  finish({data:ready});await flushPromises();expect(w.find('[role=alert]').text()).toContain('Unable to check');expect(w.text()).not.toContain('3 active coaching agreements');w.unmount();
});
it('shows completed inquiries with their contact details, goals and preferred times',async()=>{
  api.get.mockResolvedValue({data:{...ready,inquiries:[{id:77,name:'Sample Person',email:'sample@example.com',goals:'Build confidence',availability:'Monday afternoon',format:'phone'}]}});
  const w=mount(Setup,{props:{agencyId:432,slug:'kimi'}});await flushPromises();
  expect(w.get('#consultation-requests').text()).toContain('Request #77');expect(w.text()).toContain('sample@example.com');expect(w.text()).toContain('Monday afternoon');expect(w.text()).toContain('Build confidence');w.unmount();
});
