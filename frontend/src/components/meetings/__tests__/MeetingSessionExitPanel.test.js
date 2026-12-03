import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import MeetingSessionExitPanel from '../MeetingSessionExitPanel.vue';
it('prevents conflicting exit actions while ending is pending, then restores them after a failure', async () => {
  const wrapper = mount(MeetingSessionExitPanel, { props: { variant: 'left', canRejoin: true, canEndMeeting: true, ending: true } });
  for (const button of wrapper.findAll('button')) {
    expect(button.element.disabled).toBe(true);
    await button.trigger('click');
  }
  expect(wrapper.emitted('rejoin')).toBeUndefined();
  expect(wrapper.emitted('go-to-schedule')).toBeUndefined();
  await wrapper.setProps({ ending: false, actionError: 'Could not end the session. Try again.' });
  expect(wrapper.get('[role="alert"]').text()).toContain('Try again');
  expect(wrapper.findAll('button').every(button => !button.element.disabled)).toBe(true);
  wrapper.unmount();
});
it.each(['left','alone-timeout','connection-lost'])('offers explicit End to a server-authorized host after %s',async variant=>{
 const w=mount(MeetingSessionExitPanel,{props:{variant,canEndMeeting:true,canRejoin:true}});const end=w.findAll('button').find(b=>b.text()==='End meeting for everyone');expect(end).toBeTruthy();await end.trigger('click');expect(w.emitted('end-meeting')).toHaveLength(1);w.unmount();
});
it.each(['host-ended','ended-by-you'])('never offers End again after %s',variant=>{
 const w=mount(MeetingSessionExitPanel,{props:{variant,canEndMeeting:true}});expect(w.findAll('button').some(b=>b.text()==='End meeting for everyone')).toBe(false);w.unmount();
});

describe('MeetingSessionExitPanel', () => {
  it('distinguishes a lost connection from a host closing the session',()=>{
    const wrapper=mount(MeetingSessionExitPanel,{props:{variant:'connection-lost',canRejoin:true,sessionKind:'supervision'}});
    expect(wrapper.get('h2').text()).toBe('Your video connection was interrupted');
    expect(wrapper.text()).toContain('Try rejoining');
    expect(wrapper.text()).not.toContain('Session was closed');
    wrapper.unmount();
  });
  it('prominently identifies who closed a team meeting and when', () => {
    const wrapper = mount(MeetingSessionExitPanel, {
      props: {
        variant: 'host-ended',
        canRejoin: false,
        closedByName: 'Morgan Admin',
        closedAt: '2026-08-04T13:38:00Z'
      }
    });

    expect(wrapper.get('h2').text()).toBe('Team meeting was closed');
    expect(wrapper.get('.mse__closure').text()).toContain('Team meeting was closed by Morgan Admin.');
    expect(wrapper.get('.mse__closure').text()).toContain('2026');
    expect(wrapper.find('button.btn-primary').text()).toBe('Back to portal');
    expect(wrapper.text()).not.toContain('Rejoin meeting');
  });
});


it('offers rejoin after a solo timeout and keeps ending the meeting an explicit host action', async () => {
  const wrapper=mount(MeetingSessionExitPanel,{props:{variant:'alone-timeout',canRejoin:true,canEndMeeting:true}});
  expect(wrapper.text()).toContain('meeting has not been marked complete');
  expect(wrapper.emitted('end-meeting')).toBeUndefined();
  await wrapper.findAll('button').find(b=>b.text()==='End meeting for everyone').trigger('click');
  expect(wrapper.emitted('end-meeting')).toHaveLength(1);
  await wrapper.setProps({canEndMeeting:false});
  expect(wrapper.text()).not.toContain('End meeting for everyone');
  wrapper.unmount();
});
