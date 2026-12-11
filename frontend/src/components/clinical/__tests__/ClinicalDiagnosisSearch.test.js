import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Search from '../ClinicalDiagnosisSearch.vue';
const api=vi.hoisted(()=>({post:vi.fn()}));vi.mock('../../../services/api',()=>({default:api}));
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers();api.post.mockResolvedValue({data:{items:[{code:'F41.1',description:'Generalized anxiety disorder'}]}});});
afterEach(()=>vi.useRealTimers());
it('shows ranked codes and descriptions for partial input and selects only on an explicit keyboard action',async()=>{
 const w=mount(Search,{props:{agencyId:2,modelValue:'',dateOfService:'2026-11-09'}});
 await w.get('input').setValue('gene');await vi.advanceTimersByTimeAsync(250);await vi.dynamicImportSettled();await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/clinical-notes/diagnosis-search',{agencyId:2,query:'gene',dateOfService:'2026-11-09'},expect.objectContaining({skipGlobalLoading:true}));
 expect(w.get('[role=listbox]').text()).toContain('F41.1 — Generalized anxiety disorder');expect(w.emitted('select')).toBeUndefined();
 await w.get('input').trigger('keydown',{key:'ArrowDown'});await w.get('input').trigger('keydown',{key:'Enter'});
 expect(w.emitted('select')[0][0].code).toBe('F41.1');expect(w.emitted('update:modelValue').at(-1)[0]).toBe('F41.1');
 await w.setProps({modelValue:'F41.1'});await w.setProps({modelValue:''});expect(w.get('input').element.value).toBe('');w.unmount();
});
it('ignores stale results and retains typed text after a search failure',async()=>{
 let reply;api.post.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));const w=mount(Search,{props:{agencyId:2,modelValue:''}});
 await w.get('input').setValue('gene');await vi.advanceTimersByTimeAsync(250);await vi.dynamicImportSettled();await w.get('input').setValue('depress');reply({data:{items:[{code:'F41.1',description:'Stale match'}]}});await flushPromises();expect(w.text()).not.toContain('Stale match');
 api.post.mockRejectedValueOnce({response:{data:{error:{message:'Search unavailable'}}}});await vi.advanceTimersByTimeAsync(250);await vi.dynamicImportSettled();await flushPromises();expect(w.get('input').element.value).toBe('depress');expect(w.text()).toContain('Search unavailable');w.unmount();
});

it('browses common choices while respecting the encounter diagnosis filter', async () => {
 const search = vi.fn(async () => ({ items: [
   { code: 'F41.9', description: 'Anxiety disorder, unspecified' },
   { code: 'R45.89', description: 'Other symptoms involving emotional state' },
   { code: 'Z59.41', description: 'Food insecurity' }
 ] }));
 const wrapper = mount(Search, { props: {
   agencyId: 2, modelValue: '', dateOfService: '2026-12-03', showCommon: true,
   search, filterResults: item => /^[RZ]/.test(item.code)
 } });
 wrapper.get('details').element.open = true;
 await wrapper.get('details').trigger('toggle');
 await flushPromises();
 expect(search).toHaveBeenCalledWith(expect.objectContaining({ common: true, dateOfService: '2026-12-03' }));
 expect(wrapper.text()).not.toContain('F41.9');
 expect(wrapper.text()).toContain('R45.89');
 await wrapper.findAll('button').find(button => button.text().includes('Z59.41')).trigger('click');
 expect(wrapper.emitted('select')[0][0].code).toBe('Z59.41');
 expect(wrapper.get('details').element.open).toBe(false);
 wrapper.unmount();
});

it('shows the clinical terminology alongside the ICD descriptor for F43.9 and keeps the selected code', async () => {
 const item = { code:'F43.9', description:'Reaction to severe stress, unspecified', clinicalTerm:'Unspecified trauma- and stressor-related disorder' };
 const wrapper = mount(Search, { props: { agencyId:2, modelValue:'', search:async () => ({items:[item]}) } });
 await wrapper.get('input').setValue('unspecified trauma');
 await vi.advanceTimersByTimeAsync(250);
 await flushPromises();
 expect(wrapper.get('[role=listbox]').text()).toContain(item.description);
 expect(wrapper.get('[role=listbox]').text()).toContain(item.clinicalTerm);
 await wrapper.get('[role=listbox] button').trigger('click');
 expect(wrapper.emitted('select')[0][0]).toEqual(item);
 expect(wrapper.emitted('update:modelValue').at(-1)[0]).toBe('F43.9');
 wrapper.unmount();
});

it('offers common codes when the empty field opens and accepts a keyboard choice', async () => {
 const w=mount(Search,{props:{agencyId:2,modelValue:'',showCommon:true}});
 const input=w.get('[role="combobox"]');
 await input.trigger('focus'); await flushPromises();
 expect(w.get('[role="listbox"]').text()).toContain('F41.1');
 await input.trigger('keydown',{key:'ArrowDown'});await input.trigger('keydown',{key:'Enter'});
 expect(w.emitted('select')[0][0].code).toBe('F41.1');
 w.unmount();
});
