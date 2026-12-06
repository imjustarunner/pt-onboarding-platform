import {describe,it,expect} from 'vitest';
import {inPersonMeeting,staffMeetingNeedsFinalization,meetingLocation} from '../staffMeetingPolicy.js';
const now=new Date('2026-12-06T18:00:00Z');
const event={kind:'HUDDLE',meeting_subtype:'cpa',status:'ACTIVE',start_at:'2026-12-05 17:00:00',platform_video_link:0,meeting_settings_json:{modality:'IN_PERSON',locationText:'Main lobby'}};
describe('scheduled in-person staff meeting policy',()=>{
 it('marks ended or started CPA and mentor meetings pending without requiring a room',()=>{
  expect(staffMeetingNeedsFinalization(event,now)).toBe(true);expect(meetingLocation(event)).toBe('Main lobby');
  expect(staffMeetingNeedsFinalization({...event,meeting_subtype:'mentorship'},now)).toBe(true);
 });
 it.each([{meeting_completed_at:'2026-12-05 18:00:00'},{manual_meeting_logged:1},{status:'CANCELLED'},{kind:'TEAM_MEETING'},{meeting_subtype:'interview'},{start_at:'2026-12-07 18:00:00'},{meeting_settings_json:{modality:'VIRTUAL'}}])('keeps completed, canceled, future, virtual, and other meetings out of pending work (%j)',patch=>expect(staffMeetingNeedsFinalization({...event,...patch},now)).toBe(false));
 it('honors explicit format over an old video URL and recognizes legacy in-person entries',()=>{
  expect(inPersonMeeting({...event,google_meet_link:'https://example.invalid/old'})).toBe(true);
  expect(inPersonMeeting({platform_video_link:0})).toBe(true);
  expect(inPersonMeeting({platform_video_link:0,meeting_settings_json:{modality:'VIRTUAL'}})).toBe(false);
 });
});
