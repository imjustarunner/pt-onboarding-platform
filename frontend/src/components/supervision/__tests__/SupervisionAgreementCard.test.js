import {it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Card from '../SupervisionAgreementCard.vue';
it('sends the reviewed agreement from the visible Sign button and prevents duplicate submissions',async()=>{
 let complete;const http={post:vi.fn(()=>new Promise(resolve=>{complete=resolve;}))};
 const agreement={id:413,myRole:'supervisee',documentHash:'reviewed-hash',html:'<p>Agreement</p>',document:{agencyName:'ITSCOLLC',parties:[{name:'Alex QA'},{name:'Cameron QA'}]}};
 const w=mount(Card,{props:{agreement,http}});expect(w.text()).toContain('#413');
 const button=w.find('button.btn-primary');expect(button.attributes('disabled')).toBeDefined();
 await w.find('input[type=checkbox]').setValue(true);await w.find('input.typed').setValue('Alex QA');await button.trigger('click');await w.find('form').trigger('submit');
 expect(http.post).toHaveBeenCalledOnce();expect(http.post).toHaveBeenCalledWith('/supervision/agreements/413/sign',{accepted:true,typedName:'Alex QA',signatureData:null,documentHash:'reviewed-hash'});
 complete({data:{...agreement,supervisorSignedAt:'2026-12-01',superviseeSignedAt:'2026-12-01',complete:true}});await flushPromises();expect(w.emitted('signed')[0][0].complete).toBe(true);expect(w.find('form').exists()).toBe(false);w.unmount();
});

it('shows a saved signature immediately and waits for the other named signer',async()=>{
 const agreement={id:503,myRole:'supervisee',documentHash:'hash',html:'<p>Reviewed</p>',document:{agencyName:'QA',parties:[{name:'QA Supervisor'},{name:'QA Hire'}]}};const http={post:vi.fn(async()=>({data:{...agreement,superviseeSignedAt:'2026-12-01'}}))};const w=mount(Card,{props:{agreement,http}});await w.get('input[type=checkbox]').setValue(true);await w.get('input.typed').setValue('QA Hire');await w.get('form').trigger('submit');await flushPromises();expect(w.text()).toContain('Your signature is saved. Waiting for QA Supervisor');expect(w.find('form').exists()).toBe(false);await w.findAll('button').find(b=>b.text().includes('Refresh signature status')).trigger('click');expect(w.emitted('refresh')).toHaveLength(1);w.unmount();
});
it('clears old signature inputs when a different agreement is opened',async()=>{const agreement={id:1,myRole:'supervisor',documentHash:'one',html:'',document:{agencyName:'QA',parties:[{name:'QA Supervisor'},{name:'QA Hire'}]}};const w=mount(Card,{props:{agreement}});await w.get('input[type=checkbox]').setValue(true);await w.get('input.typed').setValue('QA Supervisor');await w.setProps({agreement:{...agreement,id:2,documentHash:'two'}});expect(w.get('input.typed').element.value).toBe('');expect(w.get('input[type=checkbox]').element.checked).toBe(false);w.unmount();});
