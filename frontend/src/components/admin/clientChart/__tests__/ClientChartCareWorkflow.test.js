import {expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Menu from '../ClientChartTodoMenu.vue';
import ManualNote from '../ClientManualNoteForm.vue';
const mocks=vi.hoisted(()=>({post:vi.fn(async()=>({data:{}}))}));
vi.mock('../../../../services/api',()=>({default:mocks}));
it('shows the client to-do menu only for pending actions, including packet tasks',async()=>{
 const w=mount(Menu,{props:{alerts:[]},global:{stubs:{ClientPendingTasks:{name:'ClientPendingTasks',template:'<p>Packet tasks</p>'}}}});
 expect(w.attributes('style')).toContain('display: none');
 w.getComponent({name:'ClientPendingTasks'}).vm.$emit('summary-change',{count:2,unavailable:false});await flushPromises();
 expect(w.attributes('style') || '').not.toContain('display: none');expect(w.get('summary').text()).toContain('2');
 await w.setProps({alerts:[{id:'plan',label:'Prepare treatment plan to share'}]});
 expect(w.get('summary').text()).toContain('3');await w.get('.chart-todos__actions button').trigger('click');expect(w.emitted('alert-click')[0][0].id).toBe('plan');
});
it('saves a historical miscellaneous record date separately from creation time',async()=>{
 const w=mount(ManualNote,{props:{clientId:5,agencyId:2,noteKind:'misc'},global:{stubs:{ClinicalDictationButton:true}}});
 expect(w.get('input[type=date]').attributes('min')).toBeUndefined();
 await w.get('input[type=date]').setValue('2026-11-01');await w.get('textarea').setValue('Historical chart event');await w.get('form').trigger('submit');await flushPromises();
 expect(mocks.post).toHaveBeenCalledWith('/clients/5/notes',expect.objectContaining({record_date:'2026-11-01',meta:{note_form:'misc',record_date:'2026-11-01'}}),expect.anything());
});
