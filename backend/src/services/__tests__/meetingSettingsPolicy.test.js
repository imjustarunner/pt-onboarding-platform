import {describe,it,expect} from 'vitest';
import {defaultMeetingSettings,normalizeMeetingSettings} from '../meetingSettingsPolicy.js';
import {meetingReminderSchedule} from '../meetingReminderPolicy.js';
describe('meeting defaults and reminders',()=>{
 it('enables attendance, transcription and sharing and omits interview workspace sections',()=>{expect(defaultMeetingSettings('interview')).toMatchObject({attendance:true,transcription:true,screenShare:true,agenda:false,goals:false,actionItems:false});});
 it('preserves opt-outs and rejects malformed or excessive reminder values',()=>{expect(normalizeMeetingSettings({screenShare:false,reminders:[]})).toMatchObject({screenShare:false,reminders:[]});expect(()=>normalizeMeetingSettings({reminders:[-1]})).toThrow();expect(()=>normalizeMeetingSettings({attendance:'false'})).toThrow();});
 it('starts new trainings with attendance on and lets the organizer opt into transcription', () => {
   const defaults = defaultMeetingSettings('training');
   expect(defaults).toMatchObject({ attendance: true, transcription: false });
   expect(normalizeMeetingSettings({ transcription: true }, defaults).transcription).toBe(true);
   expect(defaultMeetingSettings('admin').transcription).toBe(true);
 });
 it('counts business days in the event timezone across a DST weekend',()=>{
  const schedule=meetingReminderSchedule({start_at:'2026-03-10 18:30:00',event_timezone:'America/Denver',meeting_settings_json:{reminders:['business_days_3',1440,5]}});
  expect(schedule.map(r=>r.at.toISOString())).toEqual(['2026-03-05T19:30:00.000Z','2026-03-09T18:30:00.000Z','2026-03-10T18:25:00.000Z']);
 });
 it('keeps explicit legacy reminder off',()=>expect(meetingReminderSchedule({start_at:'2026-09-22 18:30:00',reminder_minutes:null})).toEqual([]));
 it('preserves the explicit test-only reminder policy and rejects unknown policies',()=>{expect(normalizeMeetingSettings({trainingReminderMode:'configured_only',reminders:[60]})).toMatchObject({trainingReminderMode:'configured_only',reminders:[60]});expect(()=>normalizeMeetingSettings({trainingReminderMode:'invalid'})).toThrow();});
});

it('keeps configured training reminders when RSVP is turned off', () => {
  const event = { meeting_subtype: 'training', start_at: '2030-01-05 18:00:00',
    meeting_settings_json: { rsvpEnabled: false, reminders: [60, 5] } };
  expect(meetingReminderSchedule(event, { isRequired: false }).map(reminder => reminder.key)).toEqual(['60', '5']);
  expect(() => normalizeMeetingSettings({rsvpEnabled:'false'})).toThrow();
});
