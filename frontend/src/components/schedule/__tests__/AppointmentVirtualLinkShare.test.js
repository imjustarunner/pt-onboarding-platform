import {afterEach,beforeEach,it,expect,vi} from 'vitest';import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));import api from '../../../services/api';import Share from '../AppointmentVirtualLinkShare.vue';
let wrapper;beforeEach(()=>vi.resetAllMocks());afterEach(()=>wrapper?.unmount());
it('queues only the selected permitted recipient and channel without exposing the private room URL',async()=>{
 api.get.mockResolvedValue({data:{recipients:[{userId:5,clientId:11,channel:'email',name:'Synthetic guardian'},{userId:5,clientId:11,channel:'sms',name:'Synthetic guardian'}]}});api.post.mockResolvedValue({data:{queued:1}});wrapper=mount(Share,{props:{appointmentId:1}});await flushPromises();await wrapper.get('select').setValue('5:11:sms');await wrapper.findAll('button').find(b=>b.text().startsWith('Send current')).trigger('click');await flushPromises();expect(api.post).toHaveBeenCalledWith('/appointments/1/virtual-room/send',{userId:5,clientId:11,channel:'sms'},{timeout:60000});expect(wrapper.text()).toContain('Check the delivery history');expect(wrapper.find('a').exists()).toBe(false);
});
it('shows an actionable empty state without offering a bypass when consent or care access is missing',async()=>{
 api.get.mockResolvedValue({data:{recipients:[]}});wrapper=mount(Share,{props:{appointmentId:1}});await flushPromises();expect(wrapper.find('select').exists()).toBe(false);expect(wrapper.text()).toContain('No permitted email or text recipient');expect(api.post).not.toHaveBeenCalled();
});
