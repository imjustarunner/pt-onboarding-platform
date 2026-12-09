import {it,expect} from 'vitest';
import {mount} from '@vue/test-utils';
import Header from '../AppointmentHeaderFields.vue';
it('reveals additional eligible services while retaining the selected service and its duration',async()=>{
 const wrapper=mount(Header,{props:{showPrimaryServiceCode:true,primaryServiceCode:'90837',primaryServiceCodeOptions:[{code:'90837',defaultDurationMinutes:60},{code:'90832',defaultDurationMinutes:30},{code:'90834',defaultDurationMinutes:45},{code:'CUSTOM',defaultDurationMinutes:75}]},global:{stubs:{ServiceInformation:true}}});
 const trigger = wrapper.get('[aria-label="Service code"]');
 expect(trigger.text()).toContain('90837 — Psychotherapy (53–74 min)');
 await trigger.trigger('click');
 const choices = wrapper.get('[aria-label="Available service codes"]');
 expect(choices.text()).toContain('90832 — Psychotherapy (16–37 min)');
 expect(choices.text()).toContain('90834 — Psychotherapy (38–52 min)');
 await choices.findAll('button').find(button => button.text() === '90832 — Psychotherapy (16–37 min)').trigger('click');
 expect(wrapper.emitted('update:primaryServiceCode').at(-1)).toEqual(['90832']);
 expect(trigger.attributes('aria-expanded')).toBe('false');
 await wrapper.setProps({primaryServiceCode:'90832'});
 expect(wrapper.text()).toContain('Default duration · 30 min');
 wrapper.unmount();
});
