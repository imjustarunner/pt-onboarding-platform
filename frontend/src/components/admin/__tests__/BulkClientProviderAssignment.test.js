import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
import api from '../../../services/api';
import Bulk from '../BulkClientProviderAssignment.vue';
import ProviderSearchSelect from '../../clients/ProviderSearchSelect.vue';
let wrapper;
const clients=[{id:1,agency_id:4,agency_name:'Synthetic Agency',full_name:'Student One'},{id:2,agency_id:4,full_name:'Student Two'}];
const items=[{clientId:1,status:'ready',previewToken:'a'.repeat(64),days:['Tuesday']},{clientId:2,status:'blocked',message:'Upcoming appointments need transfer.'}];
beforeEach(()=>{api.get.mockReset().mockResolvedValue({data:{providers:[{id:9,name:'New Provider',assignmentServicesByAgency:{4:['counseling']}}]}});api.post.mockReset().mockImplementation(async path=>({data:path.endsWith('provider-preview')?{items}:{items:[{clientId:1,status:'updated'}],updated:1,unchanged:0,failed:0}}));});
afterEach(()=>wrapper?.unmount());
async function render(){wrapper=mount(Bulk,{props:{clients}});await flushPromises();await wrapper.findComponent(ProviderSearchSelect).vm.$emit('update:modelValue',9);await flushPromises();}
it('reviews the selected clients and preserves each school day before applying any writes',async()=>{
 await render();await wrapper.findAll('button').find(button=>button.text()==='Review provider changes').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/bulk/provider-preview',{agencyId:4,providerId:9,serviceKind:'counseling',serviceDay:'keep',clientIds:[1,2]},expect.objectContaining({headers:{'X-Agency-Id':'4'}}));
 expect(wrapper.text()).toContain('Student One');expect(wrapper.text()).toContain('Student Two');expect(wrapper.text()).toContain('Upcoming appointments need transfer.');
 expect(wrapper.findAll('button').find(button=>button.text()==='Apply to 1 clients').element.disabled).toBe(true);
});
it('applies only reviewed eligible clients and reports exactly which selections were updated',async()=>{
 await render();await wrapper.findAll('button').find(button=>button.text()==='Review provider changes').trigger('click');await flushPromises();
 await wrapper.findAll('input[type="checkbox"]')[0].setValue(true);await wrapper.findAll('button').find(button=>button.text()==='Apply to 1 clients').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenLastCalledWith('/clients/bulk/provider-assignments',{agencyId:4,providerId:9,serviceKind:'counseling',serviceDay:'keep',clientIds:[1],items:[{clientId:1,previewToken:'a'.repeat(64)}],confirm:true},expect.objectContaining({timeout:120000}));
 expect(wrapper.get('[role="status"]').text()).toContain('1 updated');expect(wrapper.emitted('updated')[0][0].successfulIds).toEqual([1]);expect(wrapper.text()).toContain('Blocked');
});
it('clears a previous review when the provider day changes',async()=>{
 await render();await wrapper.findAll('button').find(button=>button.text()==='Review provider changes').trigger('click');await flushPromises();
 await wrapper.findAll('select').at(-1).setValue('Thursday');expect(wrapper.text()).not.toContain('Apply to 1 clients');
});
it('keeps failed clients visible in the receipt for a deliberate retry',async()=>{
 api.post.mockImplementation(async path=>({data:path.endsWith('provider-preview')?{items}:{items:[{clientId:1,status:'failed',message:'Capacity changed.'}],updated:0,unchanged:0,failed:1}}));
 await render();await wrapper.findAll('button').find(button=>button.text()==='Review provider changes').trigger('click');await flushPromises();await wrapper.find('input[type="checkbox"]').setValue(true);
 await wrapper.findAll('button').find(button=>button.text()==='Apply to 1 clients').trigger('click');await flushPromises();expect(wrapper.text()).toContain('Capacity changed.');expect(wrapper.emitted('updated')[0][0].successfulIds).toEqual([]);
});
