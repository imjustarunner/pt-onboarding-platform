import {beforeEach,it,expect,vi} from 'vitest';
import {shallowMount,flushPromises} from '@vue/test-utils';
import Editor from '../ClientClinicalContextEditor.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),patch:vi.fn()}}));
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data:{revision:4,presentingProblem:'Current concern',diagnoses:[{icd10_code:'F41.9',description:'Synthetic anxiety',justification:'Documented effects'}]}});});
const open=async()=>{const w=shallowMount(Editor,{props:{agencyId:2,clientId:7,presentingProblem:'Earlier concern'}});await w.get('button').trigger('click');await flushPromises();return w;};
it('loads and edits current chart fields with the source revision',async()=>{
 const w=await open();api.patch.mockResolvedValue({data:{revision:5,presentingProblem:'Updated concern',diagnoses:[]}});
 await w.findAll('textarea')[0].setValue('Updated concern');await w.get('form').trigger('submit');await flushPromises();
 expect(api.patch).toHaveBeenCalledWith('/medical-billing/clients/7/clinical-context',expect.objectContaining({agencyId:2,revision:4,presentingProblem:'Updated concern',diagnoses:[expect.objectContaining({icd10Code:'F41.9',isPrimary:true})]}),expect.any(Object));
 expect(w.emitted('saved')[0][0].revision).toBe(5);w.unmount();
});
it('shows a load failure while the editor is still closed',async()=>{
 api.get.mockRejectedValue(new Error('offline'));const w=await open();expect(w.get('[role=alert]').text()).toContain('Could not load');w.unmount();
});
it('preserves edits on a concurrent-save conflict',async()=>{
 const w=await open();api.patch.mockRejectedValue({response:{data:{error:{message:'The clinical context changed. Reload it before saving your edits.'}}}});
 await w.get('textarea').setValue('Unsaved correction');await w.get('form').trigger('submit');await flushPromises();
 expect(w.get('textarea').element.value).toBe('Unsaved correction');expect(w.text()).toContain('Reload');expect(w.emitted('saved')).toBeUndefined();w.unmount();
});
it('ignores an old client response after switching records',async()=>{
 let finish;api.get.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const w=shallowMount(Editor,{props:{agencyId:2,clientId:7}});await w.get('button').trigger('click');
 await w.setProps({clientId:8});finish({data:{revision:4,presentingProblem:'Old client',diagnoses:[]}});await flushPromises();
 expect(w.find('form').exists()).toBe(false);expect(w.text()).not.toContain('Old client');w.unmount();
});
