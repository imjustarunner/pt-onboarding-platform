import {describe,it,expect} from 'vitest';
import {meetingNotificationDecision,normalizeMeetingNotificationRules} from '../meetingNotificationPolicy.js';
import {defaultMeetingSettings,normalizeMeetingSettings} from '../meetingSettingsPolicy.js';
import {meetingInvitationContent} from '../meetingInvitationPolicy.js';
import {supervisionEmailBody} from '../../utils/supervisionEmailBody.js';
const event={id:7,kind:'HUDDLE',meeting_subtype:'cpa',title:'Synthetic onboarding',start_at:'2099-12-06 17:00:00',end_at:'2099-12-06 18:00:00',meeting_settings_json:{rsvpEnabled:true}};
describe('response-aware meeting notifications',()=>{
 it.each(['cpa','mentorship','general','training','town_hall','interview','evaluation','admin','supervision'])('defaults RSVP on, with an organizer off switch (%s)',type=>{
  expect(defaultMeetingSettings(type).rsvpEnabled).toBe(true);
  expect(meetingNotificationDecision({...event,meeting_settings_json:{rsvpEnabled:false}},{rsvp:'pending'})).toMatchObject({send:true,requestRsvp:false});
 });
 it('stops declined reminders while accepted participants still receive reminders without RSVP prompts',()=>{
  expect(meetingNotificationDecision(event,{rsvp:'declined'})).toMatchObject({send:false,requestRsvp:false});
  expect(meetingNotificationDecision(event,{rsvp:'accepted'})).toMatchObject({send:true,requestRsvp:false});
  expect(meetingNotificationDecision(event,{status:'SIGNED_UP'})).toMatchObject({send:true,requestRsvp:false});
  expect(meetingNotificationDecision(event,{rsvp:'pending'},{askConfirmation:false})).toMatchObject({send:true,requestRsvp:false});
  expect(meetingNotificationDecision(event,{rsvp:'pending'})).toMatchObject({send:true,requestRsvp:true});
 });
 it('supports channel and RSVP selections independently on multiple attempts',()=>{
  const rules=normalizeMeetingNotificationRules([{id:'first',offsetMinutes:1440,channels:['in_app'],askConfirmation:true},{id:'second',offsetMinutes:60,channels:['sms'],askConfirmation:false}]);
  expect(rules[0]).toMatchObject({channels:['in_app'],askConfirmation:true});expect(rules[1]).toMatchObject({channels:['sms'],askConfirmation:false});
  expect(normalizeMeetingSettings({notificationRules:null},{notificationRules:rules}).notificationRules).toBeUndefined();
 });
 it.each([[{id:'x',offsetMinutes:60,channels:[]}],[{id:'x',offsetMinutes:0,channels:['email']}],[{id:'x',offsetMinutes:60,channels:['phone']}],[{id:'x',offsetMinutes:60,channels:['email'],askConfirmation:'yes'}]])('rejects invalid notification attempts (%j)',input=>expect(()=>normalizeMeetingNotificationRules(input)).toThrow());
 it.each(['general','training','town_hall','cpa','mentorship'])('does not ask accepted attendees to RSVP again in email (%s)',type=>{
  const mail=meetingInvitationContent({events:[{...event,kind:type==='cpa'||type==='mentorship'?'HUDDLE':'TEAM_MEETING',meeting_subtype:type}],joinUrl:'https://example.invalid/join/invitation/private',recipientRsvp:'accepted'});
  expect(mail.html).not.toContain('RSVP attending or decline');expect(mail.text).not.toContain('Please RSVP');expect(mail.text).toContain('attendance is confirmed');
 });
 it('keeps the branded CPA/mentor reminder and removes RSVP actions after acceptance',()=>{
  const mail=supervisionEmailBody({session:event,recipient:{status:'SIGNED_UP'},recipientName:'Test person',hostNames:['Test CPA'],people:[],meetingTitle:'CPA Meeting',hostLabel:'Clinical Practice Assistant',calendar:{},joinUrl:'https://example.invalid/private',detailsUrl:'https://example.invalid/details',rsvpUrl:'https://example.invalid/rsvp'});
  expect(mail.html).toContain('attendance is confirmed');expect(mail.html).not.toContain('href="https://example.invalid/rsvp"');
 });
});
