import {beforeEach,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import InsuranceCardTasks from '../InsuranceCardTasks.vue';
import GuardianBillingNeeds from '../GuardianBillingNeeds.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
const task=()=>({profileId:5,cycle:'synthetic-cycle',clients:[{id:101,name:'Synthetic Child'}],state:'missing',emailEnabled:true,missingSlots:['primary_back'],slots:{primary_front:{required:true,received:true},primary_back:{required:true,received:false}}});
beforeEach(()=>{vi.resetAllMocks();api.get.mockResolvedValue({data:{tasks:[task()]}});api.post.mockResolvedValue({data:{uploaded:true}});});
it('shows each side and uploads a chosen side to the authenticated profile scope',async()=>{
 const w=mount(InsuranceCardTasks,{props:{agencyId:1,clientId:101}});await flushPromises();expect(w.text()).toContain('Primary card · front');expect(w.text()).toContain('Primary card · back');expect(w.text()).toContain('Optional');
 const input=w.findAll('input[type=file]')[1];Object.defineProperty(input.element,'files',{value:[new File(['%PDF-fixture'],'synthetic.pdf',{type:'application/pdf'})]});await input.trigger('change');await flushPromises();const [path,form,options]=api.post.mock.calls[0];expect(path).toBe('/family-billing/insurance-cards/5/upload');expect(form.get('slot')).toBe('primary_back');expect(form.get('cycle')).toBe('synthetic-cycle');expect(options.params.agencyId).toBe(1);expect(w.text()).toContain('uploaded securely');w.unmount();
});
it('clears old patient details and discards late replies after switching practices',async()=>{
 let resolve;api.get.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce({data:{tasks:[]}});const w=mount(InsuranceCardTasks,{props:{agencyId:1}});await w.setProps({agencyId:2});await flushPromises();resolve({data:{tasks:[task()]}});await flushPromises();expect(w.text()).not.toContain('Synthetic Child');w.unmount();
});
it('help requests and opt-out updates are scoped to the current profile version',async()=>{
 const w=mount(InsuranceCardTasks,{props:{agencyId:1}});await flushPromises();await w.findAll('button').find(b=>b.text().includes('I need help')).trigger('click');await flushPromises();expect(api.post).toHaveBeenCalledWith('/family-billing/insurance-cards/5/action',expect.objectContaining({agencyId:1,cycle:'synthetic-cycle',action:'help'}));await w.find('input[type=checkbox]').setValue(false);await flushPromises();expect(api.post).toHaveBeenLastCalledWith('/family-billing/insurance-cards/5/action',expect.objectContaining({action:'email_preference',enabled:false}));w.unmount();
});
it('surfaces a guardian’s balance, split acceptance and card task directly on home',async()=>{
 api.get.mockResolvedValue({data:{dueCents:4000,pendingPayments:0,splitRequests:1,paymentTasks:[],insuranceCards:[{state:'missing'}]}});const w=mount(GuardianBillingNeeds,{props:{agencyId:1,clientId:101},global:{stubs:{RouterLink:true}}});await flushPromises();expect(w.text()).toContain('$40.00');expect(w.text()).toContain('shared payment request');expect(w.text()).toContain('Optional insurance card upload');await w.findAll('button')[2].trigger('click');expect(w.emitted('navigate')).toEqual([['payment_methods']]);w.unmount();
});

it('keeps optional uploads available after verification without reminder controls',async()=>{
 const t=task();t.state='not_required';t.coverageVerified=true;t.missingSlots=[];t.slots={primary_front:{required:false,encouraged:true,received:false},primary_back:{required:false,encouraged:true,received:false}};
 api.get.mockResolvedValue({data:{tasks:[t]}});
 const w=mount(InsuranceCardTasks,{props:{agencyId:1}});await flushPromises();
 expect(w.text()).toContain('Card-upload reminders have stopped');expect(w.findAll('input[type=file]')).toHaveLength(2);expect(w.findAll('input[type=checkbox]')).toHaveLength(0);w.unmount();
});
it('requests only the commercial card sides when secondary Medicaid is present',async()=>{
 const t=task();t.slots={primary_front:{encouraged:true,received:true},primary_back:{encouraged:true,received:false},secondary_front:{encouraged:false,received:false},secondary_back:{encouraged:false,received:false}};
 api.get.mockResolvedValue({data:{tasks:[t]}});
 const w=mount(InsuranceCardTasks,{props:{agencyId:1}});await flushPromises();
 expect(w.findAll('input[type=file]')).toHaveLength(2);
 expect(w.findAll('.side').filter(side=>side.isVisible()).map(side=>side.find('strong').text())).toEqual(['Primary card · front','Primary card · back']);
 expect(w.text()).toContain('Medicaid cards are not needed.');w.unmount();
});

it('folds agency-wide card requests and opens a visible private preview with no global loading overlay',async()=>{
 const row=task();api.get.mockResolvedValueOnce({data:{rows:[row]}}).mockResolvedValueOnce({data:new Blob(['synthetic image'],{type:'image/png'})});URL.createObjectURL=vi.fn(()=> 'blob:synthetic-card');URL.revokeObjectURL=vi.fn();
 const w=mount(InsuranceCardTasks,{props:{agencyId:1,staff:true,collapsed:true},attachTo:document.body});await flushPromises();expect(w.find('.card-task-content').isVisible()).toBe(false);await w.findAll('button').find(b=>b.text().startsWith('Review insurance cards')).trigger('click');expect(w.find('.policy').element.open).toBe(false);w.find('.policy').element.open=true;await w.findAll('button').find(b=>b.text().startsWith('View primary card')).trigger('click');await flushPromises();const dialog=document.querySelector('[aria-labelledby="insurance-preview-title"]');expect(dialog).not.toBeNull();expect(dialog.querySelector('img').src).toBe('blob:synthetic-card');expect(api.get.mock.calls.at(-1)[1]).toMatchObject({skipGlobalLoading:true,responseType:'blob',params:{agencyId:1}});dialog.querySelector('button').click();await flushPromises();expect(document.querySelector('[aria-labelledby="insurance-preview-title"]')).toBeNull();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-card');w.unmount();
});
it('does not reopen a closed preview when its late private-file response arrives',async()=>{
 let resolve;api.get.mockResolvedValueOnce({data:{tasks:[task()]}}).mockImplementationOnce(()=>new Promise(r=>resolve=r));URL.createObjectURL=vi.fn();URL.revokeObjectURL=vi.fn();
 const w=mount(InsuranceCardTasks,{props:{agencyId:1},attachTo:document.body});await flushPromises();await w.findAll('button').find(b=>b.text().startsWith('View primary card')).trigger('click');await flushPromises();document.querySelector('[aria-labelledby="insurance-preview-title"] button').click();await flushPromises();resolve({data:new Blob(['synthetic'],{type:'image/png'})});await flushPromises();expect(document.querySelector('[aria-labelledby="insurance-preview-title"]')).toBeNull();expect(URL.createObjectURL).not.toHaveBeenCalled();w.unmount();
});
it('tells billing staff when card images belong to the designated review team',async()=>{
 api.get.mockResolvedValue({data:{rows:[],enabled:false,nextAfter:null}});
 const w=mount(InsuranceCardTasks,{props:{agencyId:450,staff:true,collapsed:true}});await flushPromises();
 expect(w.text()).toContain('designated review team');
 expect(w.text()).not.toContain('Review insurance cards (0)');
 w.unmount();
});
it('shows a card file error inside the preview instead of leaving a blank frame',async()=>{
 api.get.mockResolvedValueOnce({data:{tasks:[task()]}}).mockResolvedValueOnce({data:new Blob(['<html>not a card</html>'],{type:'text/html'})});const w=mount(InsuranceCardTasks,{props:{agencyId:1},attachTo:document.body});await flushPromises();await w.findAll('button').find(b=>b.text().startsWith('View primary card')).trigger('click');await flushPromises();expect(document.querySelector('[aria-labelledby="insurance-preview-title"] [role="alert"]').textContent).toContain('not an image or PDF');expect(document.querySelector('[aria-labelledby="insurance-preview-title"] iframe')).toBeNull();w.unmount();
});

it('lists stored card sides in Documents without starting follow-up or loading the file', async () => {
  api.get.mockResolvedValue({data:{documents:[{profileId:32,slot:'primary_front'}]}});
  const w=mount(InsuranceCardTasks,{props:{agencyId:1,clientId:101,staff:true,documentsOnly:true}});
  await flushPromises();
  expect(w.text()).toContain('Primary card · front');
  expect(api.get.mock.calls.map(([path])=>path)).toEqual(['/clients/101/insurance-card']);
  expect(api.get.mock.calls[0][1].params).toEqual({view:'documents'});
  expect(api.post).not.toHaveBeenCalled();
  w.unmount();
});
