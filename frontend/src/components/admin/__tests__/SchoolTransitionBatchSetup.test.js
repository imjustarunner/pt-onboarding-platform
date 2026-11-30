import { beforeEach,expect,it,vi } from 'vitest';
import { mount,flushPromises } from '@vue/test-utils';
import Setup from '../SchoolTransitionBatchSetup.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{post:vi.fn()}}));
const providers=[{id:10,first_name:'Jade',last_name:'QA'},{id:11,first_name:'Destiny',last_name:'QA'}];
const button=(wrapper,text)=>wrapper.findAll('button').find(b=>b.text().includes(text));
beforeEach(()=>{vi.clearAllMocks();api.post.mockResolvedValue({data:{ready:2,rows:[{providerId:10,providerName:'Jade QA',schoolId:451,schoolName:'QA School',status:'ready'}],fingerprint:'reviewed'}});});
it('preselects the requested roster, requires review, and submits the dated school batch with tenant scope',async()=>{
 const w=mount(Setup,{props:{agencyId:2,providers}});
 await button(w,'Select November').trigger('click');expect(w.find('input[type=date]').element.value).toBe('2026-11-30');
 await button(w,'Review schools').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenLastCalledWith('/school-appointment-transition/batch/preview',{agencyId:2,providerIds:[10,11],effectiveDate:'2026-11-30'},{timeout:180000,headers:{'X-Agency-Id':'2'}});
 expect(button(w,'Save 2').element.disabled).toBe(true);await w.findAll('input[type=checkbox]').at(-1).setValue(true);
 api.post.mockResolvedValueOnce({data:{ready:0,saved:2,blocked:0,rows:[]}});await button(w,'Save 2').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenLastCalledWith('/school-appointment-transition/batch/apply',expect.objectContaining({fingerprint:'reviewed',reviewed:true,effectiveDate:'2026-11-30'}),expect.anything());expect(w.text()).toContain('Saved 2 school dates');w.unmount();
});
it('invalidates the preview when selections or the date change, and clears it across agencies',async()=>{
 const w=mount(Setup,{props:{agencyId:2,providers}});await button(w,'Select November').trigger('click');await button(w,'Review schools').trigger('click');await flushPromises();
 await w.find('input[type=date]').setValue('2026-12-01');expect(button(w,'Save 2')).toBeUndefined();
 await w.setProps({agencyId:6});expect(w.findAll('input[type=checkbox]').filter(b=>b.element.checked)).toHaveLength(0);w.unmount();
});
