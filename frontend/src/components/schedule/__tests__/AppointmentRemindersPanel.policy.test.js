import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import Panel from '../AppointmentRemindersPanel.vue';
it('offers only permitted manual channels and sends the selected channel immediately',async()=>{
 const w=mount(Panel,{props:{appointmentId:12,canPushExtra:true,manualChannels:['email']}});expect(w.text()).not.toContain('Text message');await w.findAll('button').find(button=>button.text()==='Send reminder now').trigger('click');expect(w.emitted('push-extra')).toEqual([[['email']]]);w.unmount();
});
it('blocks a manual push during its 24-hour cooldown and shows the next time',()=>{
 const w=mount(Panel,{props:{appointmentId:12,canPushExtra:false,manualChannels:['email','sms'],availableAt:'2026-11-15T20:00:00Z'}});expect(w.findAll('button').find(button=>button.text()==='Send reminder now').attributes('disabled')).toBeDefined();expect(w.text()).toContain('24-hour cooldown');w.unmount();
});

it('explicitly labels text unavailable without inventing another warning email',()=>{const w=mount(Panel,{props:{appointmentId:292,manualChannels:['email']}});expect(w.text()).toContain('Text reminders are disabled');expect(w.emitted('push-extra')).toBeUndefined();w.unmount();});

it('shows accepted deliveries separately from skipped notifications', async () => {
  const wrapper = mount(Panel, { props: { appointmentId: 12, planItems: [
    { id: 1, channel: 'email', status: 'sent', label: 'Booking confirmation' },
    { id: 2, channel: 'sms', status: 'skipped', label: 'Scheduled reminder', reason: 'Recorded text consent is missing.' }
  ] } });
  expect(wrapper.text()).toContain('Recorded text consent is missing.');
  await wrapper.findAll('button').find(button => button.text() === 'Sent').trigger('click');
  expect(wrapper.text()).toContain('Sent to delivery provider');
  expect(wrapper.text()).toContain('Booking Confirmation');
  expect(wrapper.text()).not.toContain('Recorded text consent is missing.');
  wrapper.unmount();
});
