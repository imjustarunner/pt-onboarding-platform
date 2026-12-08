import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import Opening from '../OpenSlotPlusOfficeRequestBody.vue';
const options=[{value:'tutoring',label:'Tutoring'},{value:'counseling',label:'Counseling'},{value:'childcare',label:'Childcare'}];
it('uses tutoring wording without clinical care types, preserving new/current student availability',async()=>{
 const w=mount(Opening,{props:{serviceType:'tutoring',serviceOptions:options,frequency:'ONCE',availableForIntake:true}});
 expect(w.text()).not.toMatch(/COUPLES|FAMILY|Single intake|care team/);expect(w.text()).toContain('One-time tutoring');expect(w.text()).toContain('student');
 await w.find('select').setValue('counseling');expect(w.emitted('update:serviceType')[0]).toEqual(['counseling']);await w.setProps({serviceType:'counseling'});expect(w.text()).toContain('COUPLES');w.unmount();
});
it('routes childcare to shifts rather than publishing patient availability',async()=>{
 const w=mount(Opening,{props:{serviceType:'childcare',serviceOptions:options}});expect(w.text()).toContain('planned child count');expect(w.find('input[type=checkbox]').exists()).toBe(false);await w.get('button').trigger('click');expect(w.emitted('open-childcare')).toHaveLength(1);w.unmount();
});

it('resolves zero, one, and multiple offerings as the selected provider or organization changes',async()=>{
 const w=mount(Opening,{props:{serviceOptions:[],serviceType:''}});
 expect(w.text()).not.toContain('Counseling appointment types');
 expect(w.emitted('update:serviceType')).toBeUndefined();
 await w.setProps({serviceOptions:[options[1]]});
 expect(w.emitted('update:serviceType').at(-1)).toEqual(['counseling']);
 await w.setProps({serviceType:'counseling',serviceOptions:[options[0]]});
 expect(w.emitted('update:serviceType').at(-1)).toEqual(['tutoring']);
 await w.setProps({serviceOptions:options.slice(0,2),serviceType:''});
 expect(w.get('.osorb-service select').element.value).toBe('');
 await w.setProps({serviceType:'tutoring',serviceOptions:[...options]});
 expect(w.get('.osorb-service select').element.value).toBe('tutoring');
 w.unmount();
});
it('requires an explicit change before replacing a saved opening’s unavailable service',()=>{
 const w=mount(Opening,{props:{serviceOptions:[options[0]],serviceType:'counseling',preserveService:true}});
 expect(w.emitted('update:serviceType')).toBeUndefined();
 expect(w.find('.osorb-service select').exists()).toBe(true);
 w.unmount();
});
