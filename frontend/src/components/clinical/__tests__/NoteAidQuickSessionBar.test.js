import {it,expect} from 'vitest';
import {shallowMount} from '@vue/test-utils';
import Bar from '../NoteAidQuickSessionBar.vue';
it('uses AM/PM in the initial read-only encounter summary',()=>{
 const w=shallowMount(Bar,{props:{editable:false,startTime:'16:00',endTime:'17:00'}});
 expect(w.text()).toContain('4:00 PM');expect(w.text()).toContain('5:00 PM');expect(w.text()).not.toContain('16:00');w.unmount();
});
