import {it,expect} from 'vitest';
import {mount} from '@vue/test-utils';
import NextSteps from '../TutoringEnrollmentNextSteps.vue';
it.each([false,true])('explains the next steps and gives an explicit contact action (Spanish: %s)',async es=>{
 const w=mount(NextSteps,{props:{es,phone:'202-555-0142',phoneTel:'+12025550142',email:'support@example.test'}});
 expect(w.findAll('li')).toHaveLength(3);expect(w.text()).toContain(es?'precio':'price');expect(w.get('a[href="tel:+12025550142"]').exists()).toBe(true);
 await w.get('button').trigger('click');expect(w.emitted('support')).toHaveLength(1);w.unmount();
});
