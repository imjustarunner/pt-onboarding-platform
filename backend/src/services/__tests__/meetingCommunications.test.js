import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),member:vi.fn(),hiring:vi.fn(),access:vi.fn(),record:vi.fn(),save:vi.fn(),people:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../models/UserCommunication.model.js',()=>({default:{findById:m.record}}));
vi.mock('../../models/User.model.js',()=>({default:{findById:vi.fn()}}));
vi.mock('../../models/HiringInterview.model.js',()=>({default:{findByScheduleEventId:m.hiring}}));
vi.mock('../hiringInterviewAccess.service.js',()=>({canAccessHiringInterview:m.access}));
vi.mock('../meetingJoinPolicy.service.js',()=>({hasActiveMeetingMembership:m.member}));
vi.mock('../meetingSettings.service.js',()=>({saveEventMeetingSettings:m.save}));
vi.mock('../meetingParticipants.service.js',()=>({meetingParticipantRows:m.people}));
vi.mock('../supervisionEmail.service.js',()=>({supervisionEmailPeople:m.people}));
vi.mock('../meetingNotificationDelivery.service.js',()=>({meetingTextRoute:vi.fn(async()=>null)}));
import {authorizeMeetingNotifications,meetingCommunicationQuery,readMeetingCommunications,savedMeetingEmail,saveMeetingNotificationSettings} from '../meetingCommunications.service.js';
const actor={id:10,role:'provider'},event={id:7,agency_id:2,provider_id:10,kind:'TEAM_MEETING',meeting_settings_json:{rsvpEnabled:true}};
beforeEach(()=>{vi.resetAllMocks();m.member.mockResolvedValue(true);m.hiring.mockResolvedValue(null);m.execute.mockResolvedValue([[event]]);m.people.mockResolvedValue([]);});
it('restricts a single meeting to its organizer or authorized scheduling staff with active membership',async()=>{
 await expect(authorizeMeetingNotifications('team',7,{id:11,role:'provider'})).rejects.toMatchObject({status:403});
 expect(await authorizeMeetingNotifications('team',7,{id:11,role:'support'})).toEqual(event);
 m.member.mockResolvedValue(false);await expect(authorizeMeetingNotifications('team',7,{id:10,role:'super_admin'})).rejects.toMatchObject({status:403});
});
it('keeps hiring records restricted, including relabeled interviews',async()=>{
 m.hiring.mockResolvedValue({id:22});m.access.mockResolvedValue(false);await expect(authorizeMeetingNotifications('team',7,actor)).rejects.toMatchObject({status:403});
});
it('binds agency, organizer, series and search parameters without interpolating searches',()=>{
 const search="%') OR 1=1 --";const query=meetingCommunicationQuery({agencyId:2,actor,search,channel:'sms',from:'2026-12-01',offset:100});
 expect(query.sql).not.toContain(search);expect(query.params).toContain(`%${search}%`);expect(query.sql).toContain('e.provider_id=?');expect(query.sql).toContain('e.co_facilitator_user_id=?');expect(query.sql).toContain("e.kind IN ('TEAM_MEETING','HUDDLE')");
 expect(query.sql).toContain('h.recordedAddress');expect(query.sql).not.toContain('u.email');expect(query.sql).toContain('LIMIT 101 OFFSET 100');
 const single=meetingCommunicationQuery({type:'team',event:{...event,recurrence_series_id:'series'},actor});expect(single.params.slice(0,5)).toEqual([2,10,7,'series','series']);
});
it('retains separate work/personal receipts and deduplicates the same actual email',async()=>{
 const receipt={meetingType:'team',meetingId:7,userId:11,kind:'invitation',channel:'email',deliveryStatus:'sent',sentAt:'2026-12-06 10:00:00',openTrackingAvailable:1,emailRecordAvailable:1};
 m.execute.mockResolvedValue([[
  {...receipt,communicationId:50,recipientAddress:'work@example.test',copyKind:'work'},
  {...receipt,communicationId:51,recipientAddress:'personal@example.test',copyKind:'personal',openedAt:'2026-12-06 10:05:00'},
  {...receipt,communicationId:50},
 ]]);const result=await readMeetingCommunications({agencyId:2,actor});expect(result.items).toHaveLength(2);expect(result.items[0].openedAt).toBeNull();expect(result.items[1]).toMatchObject({recipientAddress:'personal@example.test',openedAt:'2026-12-06T10:05:00.000Z'});expect(m.hiring).toHaveBeenCalledTimes(1);
});
it('does not expose another meeting’s email by guessing its communication id',async()=>{
 m.execute.mockResolvedValueOnce([[event]]).mockResolvedValueOnce([[]]);await expect(savedMeetingEmail('team',7,99,actor)).rejects.toMatchObject({status:404});expect(m.record).not.toHaveBeenCalled();
});
it('loads the saved original body only after matching the meeting, agency and recipient',async()=>{
 m.execute.mockResolvedValueOnce([[event]]).mockResolvedValueOnce([[{userId:11,meetingId:7}]]);m.record.mockResolvedValue({id:50,user_id:11,agency_id:2,channel:'email',body:'<p>Original saved body</p>',recipient_address:'work@example.test'});
 expect(await savedMeetingEmail('team',7,50,actor)).toMatchObject({html:'<p>Original saved body</p>'});
 expect(m.execute.mock.calls[1][0]).toContain('AND h.communicationId=?');expect(m.execute.mock.calls[1][1].at(-1)).toBe(50);expect(m.execute.mock.calls[1][0]).toContain('LIMIT 1 OFFSET 0');
});
it('does not allow notification edits to change compensation or other meeting options',async()=>{
 await expect(saveMeetingNotificationSettings('team',7,actor,{settings:{compensation:false}})).rejects.toMatchObject({status:400});expect(m.save).not.toHaveBeenCalled();
});
