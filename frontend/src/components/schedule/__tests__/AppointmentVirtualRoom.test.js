import {afterEach,beforeEach,it,expect,vi} from 'vitest';import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
import api from '../../../services/api';import Room from '../AppointmentVirtualRoom.vue';
let wrapper;const details={available:true,recurring:true,ready:true,type:'google_meet',revision:1,canReveal:true,canReplace:true,scopeLabel:'This client’s recurring series'};
const button=text=>wrapper.findAll('button').find(b=>b.text().includes(text));
beforeEach(()=>{vi.resetAllMocks();api.get.mockResolvedValue({data:details});});afterEach(()=>wrapper?.unmount());
it('reveals the provider link only after an explicit authorized request',async()=>{
 wrapper=mount(Room,{props:{appointmentId:1}});await flushPromises();expect(wrapper.find('a').exists()).toBe(false);
 api.get.mockResolvedValueOnce({data:{...details,url:'https://meet.google.com/abc-defg-hij'}});await button('Reveal').trigger('click');await flushPromises();expect(api.get).toHaveBeenLastCalledWith('/appointments/1/virtual-room',{params:{reveal:1},skipGlobalLoading:true});expect(wrapper.get('a').attributes('href')).toBe('https://meet.google.com/abc-defg-hij');
});
it('gives support preparation status and Notifications instructions without provider-only controls',async()=>{
 api.get.mockResolvedValue({data:{...details,canReveal:false,canReplace:false}});wrapper=mount(Room,{props:{appointmentId:1}});await flushPromises();expect(button('Reveal')).toBeUndefined();expect(button('Doxy')).toBeUndefined();expect(wrapper.text()).toContain('Notifications');expect(wrapper.find('a').exists()).toBe(false);
});
it('requires confirmation and the current room revision before replacing future links',async()=>{
 api.put.mockResolvedValue({data:{...details,type:'doxy',revision:2}});wrapper=mount(Room,{props:{appointmentId:1,editable:true}});await flushPromises();await button('Use my Doxy').trigger('click');await wrapper.get('input[type=url]').setValue('https://doxy.me/provider');expect(button('Save future').attributes('disabled')).toBeDefined();await wrapper.get('input[type=checkbox]').setValue(true);await wrapper.get('form').trigger('submit');await flushPromises();expect(api.put).toHaveBeenCalledWith('/appointments/1/virtual-room',{url:'https://doxy.me/provider',revision:1,confirmFuture:true});expect(wrapper.text()).toContain('Earlier visits retain');
});
it('does not show a late room response after selecting another appointment',async()=>{
 let resolve;api.get.mockImplementationOnce(()=>new Promise(r=>resolve=r));wrapper=mount(Room,{props:{appointmentId:1}});await wrapper.setProps({appointmentId:2});await flushPromises();resolve({data:{...details,scopeLabel:'OLD APPOINTMENT'}});await flushPromises();expect(wrapper.text()).not.toContain('OLD APPOINTMENT');
});
it('can prepare missing rooms without altering appointments',async()=>{
 api.get.mockResolvedValue({data:{...details,ready:false}});api.post.mockResolvedValue({data:details});wrapper=mount(Room,{props:{appointmentId:1}});await flushPromises();await button('Prepare room').trigger('click');await flushPromises();expect(api.post).toHaveBeenCalledWith('/appointments/1/virtual-room/prepare',{}, {timeout:60000});expect(api.put).not.toHaveBeenCalled();
});
it('keeps Doxy replacement out of Info while preserving link reveal',async()=>{
 wrapper=mount(Room,{props:{appointmentId:1}});await flushPromises();expect(button('Use my Doxy')).toBeUndefined();expect(button('Reveal')).toBeDefined();
});
