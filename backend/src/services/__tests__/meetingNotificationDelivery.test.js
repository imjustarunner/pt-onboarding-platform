import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),user:vi.fn(),people:vi.fn(),allowed:vi.fn(),gate:vi.fn(),send:vi.fn(),prepare:vi.fn(),note:vi.fn(),sms:vi.fn(),smsLog:vi.fn(),interview:vi.fn(),candidateEmail:vi.fn(),candidateSms:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../models/User.model.js',()=>({default:{findById:m.user}}));
vi.mock('../../models/Notification.model.js',()=>({default:{create:m.note}}));
vi.mock('../../models/NotificationSmsLog.model.js',()=>({default:{create:m.smsLog,updateStatus:vi.fn()}}));
vi.mock('../notificationGatekeeper.service.js',()=>({default:{decideChannels:m.gate}}));
vi.mock('../vonage.service.js',()=>({default:{sendSms:m.sms}}));
vi.mock('../meetingJoinPolicy.service.js',()=>({canJoinTeamMeeting:m.allowed,canJoinSupervision:m.allowed}));
vi.mock('../meetingRecipientIdentity.service.js',()=>({resolveMeetingRecipient:vi.fn(async()=>({email:'staff@example.test'}))}));
vi.mock('../meetingParticipants.service.js',()=>({meetingParticipantRows:m.people,meetingReplyTo:vi.fn(async()=>null)}));
vi.mock('../meetingInvitations.service.js',()=>({personalMeetingInvitation:vi.fn(async()=>({url:'https://example.test/join/invitation/private'}))}));
vi.mock('../supervisionEmail.service.js',()=>({prepareSupervisionEmail:m.prepare,supervisionEmailPeople:m.people}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendNotificationEmail:m.send,sendEmailFromIdentity:m.send}));
vi.mock('../smsCompliance.service.js',()=>({resolveRegisteredSmsSender:vi.fn(async()=>null),getSmsSender:vi.fn(),prepareSmsDelivery:vi.fn()}));
vi.mock('../../models/HiringInterview.model.js',()=>({default:{findByScheduleEventId:m.interview}}));
vi.mock('../hiringInterviewReminder.service.js',()=>({prepareHiringInterviewReminder:m.candidateEmail,prepareStaffInterviewEmail:vi.fn()}));
vi.mock('../hiringInterviewSms.service.js',()=>({sendHiringInterviewSmsReminder:m.candidateSms}));
vi.mock('../../utils/tenantMeetingUrl.js',()=>({tenantInterviewJoinUrl:vi.fn(async()=> 'https://example.test/interview/tenant/video/private-guest')}));
import {sendMeetingNotificationAttempt,sendCustomMeetingNotifications} from '../meetingNotificationDelivery.service.js';
let event,response,claimed;
const rule={id:'first',askConfirmation:true,message:''};
beforeEach(()=>{
 vi.resetAllMocks();event={id:7,agency_id:2,provider_id:10,title:'Town Hall',kind:'TEAM_MEETING',status:'ACTIVE',start_at:'2099-12-06 17:00:00',meeting_settings_json:{rsvpEnabled:true}};response='pending';claimed=true;
 m.execute.mockImplementation(async(sql)=>sql.startsWith('SELECT *')?[[{...event}]]:sql.startsWith('INSERT IGNORE')?[{insertId:30,affectedRows:Number(claimed)}]:sql.startsWith('SELECT sms_enabled')?[[{sms_enabled:0}]]:sql.startsWith('SELECT id FROM agencies')?[[{id:2}]]:[{affectedRows:1}]);
 m.user.mockResolvedValue({id:11,email:'staff@example.test'});m.people.mockImplementation(async()=>[{id:11,rsvp:response}]);m.allowed.mockResolvedValue(true);m.gate.mockResolvedValue({email:true,inApp:true,sms:true});
 m.send.mockResolvedValue({id:'transport-proof',communicationId:50});m.note.mockResolvedValue({id:80});m.prepare.mockResolvedValue({to:'staff@example.test',html:'ready'});
 m.interview.mockResolvedValue(null);m.candidateEmail.mockResolvedValue({to:'candidate@example.test',senderIdentityId:9,html:'candidate invitation'});m.candidateSms.mockResolvedValue({sid:'text-proof',recipientAddress:'+13035550123',smsLogId:99});
});
it.each(['team','supervision'])('stops declined %s recipients before claiming or sending',async type=>{
 response='declined';expect(await sendMeetingNotificationAttempt(type,7,11,rule,'email')).toMatchObject({skipped:true});expect(m.send).not.toHaveBeenCalled();expect(m.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);
});
it('includes a private RSVP in a pending reminder and records the transport receipt',async()=>{
 await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.send.mock.calls[0][0].html).toContain('rsvp=1');expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE meeting_notification_attempts'),['sent','staff@example.test',1,50,null,null,null,'sent',30]);
});
it('keeps accepted recipients receiving reminders without another RSVP request',async()=>{
 response='accepted';await sendMeetingNotificationAttempt('team',7,11,rule,'email');const email=m.send.mock.calls[0][0];expect(email.html).not.toContain('rsvp=1');expect(email.html).toContain('Your attendance is confirmed');
});
it.each([{askConfirmation:false},{setting:false}])('omits RSVP when disabled for the attempt or meeting: %j',async input=>{
 if(input.setting===false)event.meeting_settings_json.rsvpEnabled=false;
 await sendMeetingNotificationAttempt('team',7,11,{...rule,...input},'email');expect(m.send.mock.calls[0][0].html).not.toContain('rsvp=1');
});
it('re-renders an acceptance received while the email was being prepared',async()=>{
 event.kind='HUDDLE';m.prepare.mockImplementationOnce(async()=>{response='accepted';return {html:'stale RSVP'};}).mockResolvedValue({html:'attendance confirmed'});
 await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.prepare).toHaveBeenCalledTimes(2);expect(m.send).toHaveBeenCalledWith({html:'attendance confirmed'});
});
it('does not send when a recipient declines during preparation',async()=>{
 event.kind='HUDDLE';m.prepare.mockImplementation(async()=>{response='declined';return {html:'stale'};});await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.send).not.toHaveBeenCalled();
});
it('honors in-app only, recipient channel preferences and idempotency',async()=>{
 await sendMeetingNotificationAttempt('team',7,11,rule,'in_app');expect(m.note).toHaveBeenCalledWith(expect.objectContaining({userId:11,message:expect.stringContaining('rsvp=1')}));expect(m.send).not.toHaveBeenCalled();
 claimed=false;await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.send).not.toHaveBeenCalled();
 claimed=true;m.gate.mockResolvedValue({email:false});await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.send).not.toHaveBeenCalled();
});
it('does not send a text without current consent and an approved text route',async()=>{
 await sendMeetingNotificationAttempt('team',7,11,rule,'sms');expect(m.sms).not.toHaveBeenCalled();expect(m.execute).toHaveBeenCalledWith(expect.any(String),expect.arrayContaining(['text_unavailable_or_no_consent']));
});
it('retains uncertain delivery evidence instead of replaying or claiming a send',async()=>{
 m.send.mockRejectedValue(Object.assign(Error('network'),{communicationId:51}));await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE meeting_notification_attempts'),['review','staff@example.test',1,51,null,null,'delivery_failed','review',30]);
});
it('records a held transport as held, rather than sent',async()=>{
 m.send.mockResolvedValue({communicationId:52,blocked:true});await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE meeting_notification_attempts'),expect.arrayContaining(['held',52]));
});
it('uses distinct per-attempt keys and dispatches only the configured channels',async()=>{
 event.meeting_settings_json.notificationRules=[{id:'invitation',offsetMinutes:60,channels:['in_app'],askConfirmation:false}];
 await sendCustomMeetingNotifications('team',event,new Date('2099-12-06T16:00:00Z'));expect(m.note).toHaveBeenCalledTimes(1);expect(m.send).not.toHaveBeenCalled();expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT IGNORE'),expect.arrayContaining(['custom_invitation','in_app']));
});
it('keeps external interview candidates on the dedicated hiring email and consented text routes',async()=>{
 event.meeting_subtype='interview';m.allowed.mockResolvedValue(false);m.interview.mockResolvedValue({id:20,candidate_user_id:11,agency_id:2,status:'scheduled',guest_join_token:'private-guest'});response='accepted';
 await sendMeetingNotificationAttempt('team',7,11,rule,'email');expect(m.candidateEmail).toHaveBeenCalledWith(expect.objectContaining({id:7}),expect.objectContaining({id:11}),{requestRsvp:false,messageOverride:null});expect(m.send).toHaveBeenCalledWith(expect.objectContaining({html:'candidate invitation'}));
 await sendMeetingNotificationAttempt('team',7,11,rule,'sms');expect(m.candidateSms).toHaveBeenCalledWith(expect.objectContaining({id:7}),expect.objectContaining({id:11}),{requestRsvp:false,messageOverride:null,record:true});expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE meeting_notification_attempts'),expect.arrayContaining(['sent','+13035550123',99]));
});
it('never uses a staff invitation or staff text route for a declined interview candidate',async()=>{
 event.meeting_subtype='interview';m.interview.mockResolvedValue({id:20,candidate_user_id:11,status:'scheduled',guest_join_token:'private-guest'});response='declined';await sendMeetingNotificationAttempt('team',7,11,rule,'sms');expect(m.candidateSms).not.toHaveBeenCalled();expect(m.send).not.toHaveBeenCalled();
});
