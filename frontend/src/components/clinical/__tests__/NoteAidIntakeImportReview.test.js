import {mount,flushPromises} from '@vue/test-utils';
import {describe,it,expect,vi,beforeEach} from 'vitest';
import Review from '../NoteAidIntakeImportReview.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{post:vi.fn()}}));
const data={fingerprint:'version',text:'Coverage/condition: Meridian\nDiagnosis: F99',diagnoses:[{code:'F99',sourceLine:2}],unresolved:[{line:1}],sourceDate:null};
function make(){return mount(Review,{props:{open:true,clientId:4,ocrRequest:{id:5,phi_document_id:6}},global:{stubs:{Teleport:true}}});}
beforeEach(()=>vi.clearAllMocks());
describe('intake source review',()=>{
 it('requires a service, preview and deliberate comparison before saving an unsigned draft',async()=>{
  api.post.mockResolvedValueOnce({data}).mockResolvedValueOnce({data:{draftId:8,reused:false,status:'draft'}});
  const w=make();expect(w.find('.na-btn-outline').element.disabled).toBe(true);
  await w.find('select').setValue('90791');await w.find('.na-btn-outline').trigger('click');await flushPromises();
  expect(w.text()).toContain('Line 1 · Coverage/condition: Meridian');expect(w.find('.na-btn-primary').element.disabled).toBe(true);
  await w.find('[type=checkbox]').setValue(true);await w.find('.na-btn-primary').trigger('click');await flushPromises();
  expect(api.post.mock.calls[1][1]).toEqual({serviceCode:'90791',documentId:6,requestId:5,fingerprint:'version',sourceReviewed:true});expect(w.emitted('imported')[0][0].draftId).toBe(8);w.unmount();
 });
 it('ignores a late response after a client switch and clears prior source material',async()=>{
  let finish;api.post.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));const w=make();
  await w.find('select').setValue('H0031');await w.find('.na-btn-outline').trigger('click');await w.setProps({clientId:9});
  finish({data});await flushPromises();expect(w.text()).not.toContain('Meridian');expect(w.find('[type=checkbox]').exists()).toBe(false);w.unmount();
 });
 it('requires a fresh comparison after a stale response',async()=>{
  api.post.mockResolvedValueOnce({data}).mockRejectedValueOnce({response:{status:409,data:{error:{message:'Source changed.'}}}});
  const w=make();await w.find('select').setValue('H0031');await w.find('.na-btn-outline').trigger('click');await flushPromises();
  await w.find('[type=checkbox]').setValue(true);await w.find('.na-btn-primary').trigger('click');await flushPromises();
  expect(w.text()).toContain('Source changed.');expect(w.find('[type=checkbox]').exists()).toBe(false);expect(w.emitted('imported')).toBeUndefined();w.unmount();
 });
});
