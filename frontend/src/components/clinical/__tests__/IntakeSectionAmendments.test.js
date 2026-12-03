import {beforeEach,it,expect,vi} from 'vitest';
import {shallowMount,flushPromises} from '@vue/test-utils';
import Amendments from '../IntakeSectionAmendments.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:99}})}));
const data={sourceHash:'signed-source',sections:[{key:'problem',label:'Presenting problem',body:'Original concern'},{key:'history',label:'History',body:'Source history'}],amendments:[]};
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data});api.post.mockResolvedValue({data:{amendmentId:1,awaitingSupervisor:true}});});
const setup=async()=>{const w=shallowMount(Amendments,{props:{agencyId:2,clientId:7,intakeDraftId:21}});await flushPromises();return w;};
it('opens the saved intake sections directly for manual correction',async()=>{
 const w=await setup();await w.get('button').trigger('click');await flushPromises();
 expect(w.findAll('textarea').map(t=>t.element.value)).toEqual(['Original concern','Source history','']);w.unmount();
});
it('signs the exact source and keeps supervisor review visible',async()=>{
 const w=await setup();await w.get('button').trigger('click');await flushPromises();
 await w.get('textarea').setValue('Corrected concern');await w.findAll('textarea').at(-1).setValue('Correct the recorded history');
 await w.findAll('input[type=checkbox]').at(-1).setValue(true);await w.get('form').trigger('submit');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/clients/7/intake-note/21/amendments',expect.objectContaining({sourceHash:'signed-source',reason:'Correct the recorded history',attested:true,sections:expect.arrayContaining([{key:'problem',label:'Presenting problem',body:'Corrected concern'}])}),expect.any(Object));
 expect(w.text()).toContain('awaiting supervisor review');expect(w.emitted('updated')).toHaveLength(1);w.unmount();
});
it('preserves manual text if signing fails',async()=>{
 const w=await setup();await w.get('button').trigger('click');await flushPromises();
 await w.get('textarea').setValue('Correction');await w.findAll('textarea').at(-1).setValue('Reason');await w.findAll('input').at(-1).setValue(true);
 api.post.mockRejectedValue(new Error('offline'));await w.get('form').trigger('submit');await flushPromises();
 expect(w.get('textarea').element.value).toBe('Correction');expect(w.text()).toContain('Your edits are preserved');w.unmount();
});
it('shows prior and corrected text while approval is pending',async()=>{
 api.get.mockResolvedValue({data:{...data,amendments:[{id:3,author_user_id:12,supervisor_user_id:99,signed_at:'2026-12-03T17:00:00Z',reason:'Correct source',changes:[{key:'history',label:'History',before:'Old history',after:'Reviewed history'}]}]}});
 const w=await setup();expect(w.text()).toContain('Old history');expect(w.text()).toContain('Reviewed history');expect(w.text()).toContain('Awaiting supervisor');expect(w.text()).toContain('Review and cosign');w.unmount();
});
