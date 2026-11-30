import { it, expect } from 'vitest';
import { shallowMount } from '@vue/test-utils';
import AppointmentEditorShell from '../AppointmentEditorShell.vue';
import AppointmentHeaderFields from '../AppointmentHeaderFields.vue';
it('carries ranked room preferences and explicit any-room intent through the editor', async () => {
 const wrapper=shallowMount(AppointmentEditorShell,{props:{multipleRoomPreferences:true,preferredRoomIds:[7,6],roomPreferenceAcknowledged:true}});
 const header=wrapper.findComponent(AppointmentHeaderFields);
 expect(header.props('multipleRoomPreferences')).toBe(true);
 expect(header.props('preferredRoomIds')).toEqual([7,6]);
 expect(header.props('roomPreferenceAcknowledged')).toBe(true);
 header.vm.$emit('update:preferredRoomIds',[7]);
 header.vm.$emit('update:roomPreferenceAcknowledged',true);
 expect(wrapper.emitted('update:preferredRoomIds')).toEqual([[[7]]]);
 expect(wrapper.emitted('update:roomPreferenceAcknowledged')).toEqual([[true]]);
 wrapper.unmount();
});
it('retains the old external meeting label while offering only Hub and Meet for selection',()=>{
 const w=shallowMount(AppointmentHeaderFields,{props:{showModality:true,modality:'TELEHEALTH',appointmentType:'tutoring',videoRoomMode:'external',externalMeetingsEnabled:true,nluVideoChoice:true,bookSessionLayout:true}});
 const select=w.get('#tutoring-video-option');
 expect(select.findAll('option:not(:disabled)').map(row=>row.attributes('value'))).toEqual(['unique_session','google_meet']);
 expect(select.get('option[value=external]').attributes('disabled')).toBeDefined();
 w.unmount();
});
it('offers a private Google Meet link for each counseling session',()=>{
 const w=shallowMount(AppointmentHeaderFields,{props:{showModality:true,modality:'TELEHEALTH',videoRoomMode:'google_meet',recurrenceFrequency:'WEEKLY'}});
 expect(w.findAll('option').some(option=>option.attributes('value')==='external')).toBe(false);expect(w.text()).toContain('Each upcoming session gets its own link.');expect(w.findAll('option').some(option=>option.attributes('value')==='my_room')).toBe(false);w.unmount();
});
it('offers Google phone instructions only after availability is verified and forwards the saved preference',async()=>{
 const w=shallowMount(AppointmentHeaderFields,{props:{showModality:true,modality:'TELEHEALTH',googleDialInStatus:'available'}});
 const checkbox=w.findAll('label').find(label=>label.text().includes('Include dial-in')).get('input');
 await checkbox.setValue(true);expect(w.emitted('update:includeGoogleDialIn')).toEqual([[true]]);w.unmount();
 const shell=shallowMount(AppointmentEditorShell,{props:{includeGoogleDialIn:true,googleDialInStatus:'available'}});
 const header=shell.getComponent(AppointmentHeaderFields);expect(header.props('includeGoogleDialIn')).toBe(true);header.vm.$emit('update:includeGoogleDialIn',false);expect(shell.emitted('update:includeGoogleDialIn')).toEqual([[false]]);shell.unmount();
});

it('explains past booking dates with a status message', async () => {
 const header = shallowMount(AppointmentHeaderFields, { props: { seriesStarted: true, historicalBooking: true, showModality: true, modality: 'TELEHEALTH' } });
 expect(header.get('.ahf-past-date').text()).toContain('booking an appointment in the past');
 expect(header.text()).toContain('An upcoming session is required');
 await header.setProps({recurrenceFrequency:'WEEKLY', historicalBooking:false, videoRoomMode:'google_meet'});
 expect(header.get('.ahf-past-date').text()).toContain('This recurring series starts in the past');
 expect(header.text()).toContain('Each upcoming session gets its own link.');
 header.unmount();
});

it('keeps another agency’s tutoring choices and counseling Google generation unchanged',()=>{
 const w=shallowMount(AppointmentHeaderFields,{props:{showModality:true,modality:'TELEHEALTH',appointmentType:'tutoring',videoRoomMode:'unique_session'}});
 expect(w.findAll('#tutoring-video-option option').map(row=>row.attributes('value'))).toEqual(['none','unique_session']);w.unmount();
 const shell=shallowMount(AppointmentEditorShell,{props:{nluVideoChoice:true}});expect(shell.getComponent(AppointmentHeaderFields).props('nluVideoChoice')).toBe(true);shell.unmount();
});

it('offers the full NLU Learning Hub independently of a non-tutoring service selection',async()=>{
 const w=shallowMount(AppointmentHeaderFields,{props:{nluVideoChoice:true,learning:false,appointmentType:'mental_health',showModality:true,modality:'TELEHEALTH',videoRoomMode:'google_meet'}});
 const options=w.get('#tutoring-video-option').findAll('option').map(o=>o.attributes('value'));expect(options).toContain('unique_session');expect(options).toContain('google_meet');
 await w.get('#tutoring-video-option').setValue('unique_session');expect(w.emitted('update:videoRoomMode')).toEqual([['unique_session']]);expect(w.emitted('update:appointmentType')).toBeUndefined();w.unmount();
});
