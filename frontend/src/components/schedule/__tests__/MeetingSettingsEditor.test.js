import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import MeetingSettingsEditor from '../MeetingSettingsEditor.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: api }));

const settings = () => ({ agenda: true, goals: true, actionItems: true, attendance: true, transcription: true, screenShare: true, compensation: true, reminders: ['business_days_3', 1440, 5, 30] });
const button = (wrapper, label) => wrapper.findAll('button').find(item => item.text() === label);
beforeEach(() => { vi.clearAllMocks(); api.put.mockResolvedValue({ data: {} }); });

async function mountEditor(canEdit = true, extraProps = {}) {
  api.get.mockResolvedValue({ data: { canEdit, types: [{ key: 'general', settings: settings() }] } });
  const wrapper = mount(MeetingSettingsEditor, { props: { agencyId: 2, modelValue: settings(), ...extraProps } });
  await flushPromises();
  return wrapper;
}

it('clears every editable meeting option and preset/custom reminder in one update', async () => {
  const wrapper = await mountEditor();
  await button(wrapper, 'Deselect all').trigger('click');
  expect(wrapper.emitted('update:modelValue')).toEqual([[{
    dialIn: false, includeGoogleDialIn:false, agenda: false, goals: false, actionItems: false, attendance: false,
    transcription: false, screenShare: false, compensation: false, rsvpEnabled: false, reminders: []
  }]]);
  expect(api.put).not.toHaveBeenCalled();
  wrapper.unmount();
});

it('preserves a compensation setting the user cannot edit and respects disabled forms', async () => {
  const wrapper = await mountEditor(false);
  await button(wrapper, 'Deselect all').trigger('click');
  expect(wrapper.emitted('update:modelValue')[0][0]).toMatchObject({ attendance: false, compensation: true, reminders: [] });
  await wrapper.setProps({ disabled: true });
  await button(wrapper, 'Deselect all').trigger('click');
  expect(wrapper.emitted('update:modelValue')).toHaveLength(1);
  wrapper.unmount();
});
it('shows the interview staff-time policy and keeps it during Deselect all',async()=>{
 const wrapper=await mountEditor(true,{type:'interview',modelValue:{...settings(),compensation:false}});
 expect(wrapper.text()).toContain('Interview staff time uses recorded attendance');
 const input=wrapper.findAll('label').find(label=>label.text().includes('Attendance time claims')).find('input');
 expect(input.element.checked).toBe(true);expect(input.element.disabled).toBe(true);
 await button(wrapper,'Deselect all').trigger('click');
 expect(wrapper.emitted('update:modelValue').at(-1)[0].compensation).toBe(true);wrapper.unmount();
});

it('clears the type-default draft without changing this meeting or saving until requested', async () => {
  const wrapper = await mountEditor();
  await button(wrapper, 'Edit meeting type defaults').trigger('click');
  await button(wrapper, 'Deselect all').trigger('click');
  expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  expect(api.put).not.toHaveBeenCalled();
  await button(wrapper, 'Save type defaults').trigger('click');
  await flushPromises();
  expect(api.put).toHaveBeenCalledWith('/team-meetings/types/general', {
    agencyId: 2, settings: expect.objectContaining({ agenda: false, compensation: false, reminders: [] })
  });
  wrapper.unmount();
});

it('can turn off all reminder emails while email invitations stay enabled', async () => {
  const wrapper = await mountEditor();
  await button(wrapper, 'Turn off all reminder emails').trigger('click');
  expect(wrapper.emitted('update:modelValue').at(-1)[0]).toEqual({ ...settings(), reminders: [] });
  await wrapper.setProps({ notifyParticipants: false });
  expect(button(wrapper, 'Turn off all reminder emails')).toBeUndefined();
  wrapper.unmount();
});
it('preserves the off state of a legacy meeting without stored settings', async () => {
  const wrapper = await mountEditor(true, { modelValue: null, legacyReminders: [] });
  expect(wrapper.emitted('update:modelValue').at(-1)[0].reminders).toEqual([]);
  wrapper.unmount();
});

it('turns off RSVP without changing the configured reminder times', async () => {
  const wrapper = await mountEditor();
  const input = wrapper.findAll('label').find(label => label.text().includes('Allow participants to RSVP')).find('input');
  expect(input.element.checked).toBe(true);
  await input.setValue(false);
  expect(wrapper.emitted('update:modelValue').at(-1)[0]).toEqual({ ...settings(), rsvpEnabled: false });
  wrapper.unmount();
});

it('offers an explicit additional personal invitation only for selected people with an address on file',async()=>{
 const wrapper=await mountEditor(false,{type:'cpa',invitees:[{id:101,firstName:'Test',lastName:'Provider',hasPersonalEmail:true},{id:102,firstName:'Test',lastName:'Intern',hasPersonalEmail:false}]});
 const labels=wrapper.findAll('label').filter(label=>label.text().includes('Also invite their personal email also'));
 expect(labels).toHaveLength(2);expect(labels[0].get('input').element.checked).toBe(false);expect(labels[1].get('input').element.disabled).toBe(true);
 await labels[0].get('input').setValue(true);expect(wrapper.emitted('update:modelValue').at(-1)[0].personalEmailInviteeIds).toEqual([101]);expect(api.put).not.toHaveBeenCalled();wrapper.unmount();
});
it('includes optional invitation text and an in-person meeting point without requiring a room',async()=>{
 const wrapper=await mountEditor(false,{type:'mentorship',format:'IN_PERSON'});expect(wrapper.text()).toContain('A room reservation is optional and separate');expect(wrapper.text()).toContain('existing unpaid-intern');
 await wrapper.get('textarea').setValue('Please bring your onboarding questions.');expect(wrapper.emitted('update:modelValue').at(-1)[0].invitationMessage).toBe('Please bring your onboarding questions.');
 const location=wrapper.findAll('label').find(label=>label.text().includes('Where are you meeting?'));await location.get('input').setValue('Reception desk');expect(wrapper.emitted('update:modelValue').at(-1)[0].locationText).toBe('Reception desk');wrapper.unmount();
});
