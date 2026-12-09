import { beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import Preview from '../IssuedAgreementPreview.vue';
import Requirements from '../../admin/PrehireRequirementOverrides.vue';
const api=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock('../../../services/api',()=>({default:api}));
const props={userId:8,agencyId:2,taskId:12,title:'Employment agreement'};
const html=value=>({data:{type:'application/json',text:async()=>JSON.stringify({html:value,copy:'issued'})}});
beforeEach(()=>{
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new Event('close'));};
  URL.createObjectURL=vi.fn(()=> 'blob:issued-pdf'); URL.revokeObjectURL=vi.fn();
});
it('opens the assigned agreement from the actual required pre-hire row as a read-only dialog',async()=>{
  api.get.mockImplementation(async url=>url.endsWith('prehire-requirements') ? {data:{editable:false,steps:[{key:'task-12',title:props.title,agreementTaskId:12}]}} : html('<p>Original offer terms</p>'));
  const w=mount(Requirements,{props});
  await flushPromises();await w.get('button').trigger('click');await flushPromises();
  expect(w.get('dialog').element.open).toBe(true);expect(w.get('article').text()).toBe('Original offer terms');
  expect(api.get).toHaveBeenLastCalledWith('/hiring/candidates/8/hire-artifacts/agreement/12',expect.objectContaining({params:{agencyId:2}}));
  expect(api.post).not.toHaveBeenCalled();w.unmount();
});
it('shows a retry for missing issued terms and recovers using the same task',async()=>{
  api.get.mockRejectedValueOnce({response:{status:409,data:{error:{message:'Issued copy unavailable'}}}}).mockResolvedValueOnce(html('<h2>Original terms</h2>'));
  const w=mount(Preview,{props:{...props,autoOpen:true}});await flushPromises();
  expect(w.get('[role=alert]').text()).toContain('Issued copy unavailable');
  await w.get('[role=alert] button').trigger('click');await flushPromises();expect(w.get('article').text()).toBe('Original terms');w.unmount();
});
it('clears the previous person’s pending response when the record changes',async()=>{
  let finish;api.get.mockImplementationOnce(()=>new Promise(r=>finish=r));
  const w=mount(Preview,{props:{...props,autoOpen:true}});await w.setProps({userId:9});
  finish(html('<p>Previous candidate</p>'));await flushPromises();
  expect(w.find('article').exists()).toBe(false);expect(w.get('dialog').element.open).toBe(false);w.unmount();
});
it('opens the saved PDF in place and offers a user-clicked full-PDF link',async()=>{
  api.get.mockResolvedValue({headers:{'x-hire-agreement-copy':'signed'},data:new Blob(['%PDF-1.4 fixture'],{type:'application/pdf'})});
  const w=mount(Preview,{props,global:{stubs:{PDFPreview:true}}});await w.get('button').trigger('click');await flushPromises();
  expect(w.get('dialog').text()).toContain('Saved signed PDF');expect(w.get('a').attributes('href')).toBe('blob:issued-pdf');
  w.unmount();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:issued-pdf');
});
