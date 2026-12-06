import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),release:vi.fn(),events:vi.fn(),resolve:vi.fn(),send:vi.fn(),prepare:vi.fn(),roster:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:async()=>({execute:m.execute,release:m.release})}}));
vi.mock('../meetingInvitations.service.js',()=>({invitationEvents:m.events}));
vi.mock('../meetingRecipientIdentity.service.js',()=>({resolveMeetingRecipient:m.resolve}));
vi.mock('../meetingParticipants.service.js',()=>({meetingParticipantRows:m.roster,meetingEmailDetails:async()=>'',meetingReplyTo:async()=> 'host@example.invalid'}));
vi.mock('../supervisionEmail.service.js',()=>({prepareSupervisionEmail:m.prepare}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendEmailFromIdentity:m.send,sendNotificationEmail:m.send}));
vi.mock('../../utils/tenantMeetingUrl.js',()=>({tenantMeetingBase:async()=> 'https://app.example.invalid'}));
vi.mock('../../utils/notificationTransportReceipt.js',()=>({notificationTransportReceipt:result=>({accepted:!!result?.id && !result.redirected})}));
import {personalCopyContent,queuePersonalMeetingCopy,sendDuePersonalMeetingCopies,validatePersonalInvitees} from '../meetingPersonalCopies.service.js';
const invitation={id:8,user_id:12,provider_id:10,event_id:7,agency_id:2,meeting_type:'team_meeting',join_token:'opaque-link'};
const event={id:7,agency_id:2,provider_id:10,kind:'HUDDLE',meeting_subtype:'cpa',status:'ACTIVE',end_at:'2099-12-06 21:00:00',notify_participants:1,meeting_settings_json:{personalEmailInviteeIds:[12]}};
let status,address;
beforeEach(()=>{vi.clearAllMocks();status='pending';address='personal@example.invalid';m.events.mockResolvedValue([event]);m.roster.mockResolvedValue([{id:12,rsvp:'pending'}]);m.resolve.mockResolvedValue({email:'work@example.invalid'});m.prepare.mockResolvedValue({senderIdentityId:9,userId:12,subject:'Invitation: CPA Meeting',text:'Meeting details and private link',html:'<p>Branded invitation</p>'});m.send.mockResolvedValue({id:'delivered',communicationId:44});m.execute.mockImplementation(async(sql,args)=>{
 if(sql.includes('FROM meeting_personal_invitation_copies c'))return [status==='pending'?[invitation]:[]];
 if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
 if(sql.startsWith('SELECT invitation_id'))return [status==='pending'?[{invitation_id:8}]:[]];
 if(sql.includes('FROM users WHERE id=?'))return [[{id:12,email:'work@example.invalid',personal_email:address,first_name:'Sample'}]];
 if(sql.startsWith('SELECT id,personal_email'))return [[{id:12,personal_email:address}]];
 if(sql.includes("delivery_status='sending'"))status='sending';
 if(sql.includes("delivery_status='review'"))status='review';
 if(sql.includes("delivery_status='cancelled'"))status='cancelled';
 if(sql.includes('SET delivery_status=?,communication_id'))status=args[0];
 return [{affectedRows:1}];
});});
describe('explicit additional invitation copies',()=>{
 it('queues only explicitly selected stored personal addresses without a second attendee identity',async()=>{
  await queuePersonalMeetingCopy(event,{...invitation,user_id:99});expect(m.execute).not.toHaveBeenCalled();
  await queuePersonalMeetingCopy({...event,notify_participants:0},invitation);expect(m.execute).not.toHaveBeenCalled();
  await queuePersonalMeetingCopy(event,invitation);expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT IGNORE'),[8]);
 });
 it('requires the recipient on the selected roster and an address on file',async()=>{
  await expect(validatePersonalInvitees({personalEmailInviteeIds:[12]},[10])).rejects.toMatchObject({status:400});
  address='';await expect(validatePersonalInvitees({personalEmailInviteeIds:[12]},[10,12])).rejects.toMatchObject({status:400});
 });
 it('sends two destinations as separate receipts and includes the exact work address and app location',async()=>{
  await sendDuePersonalMeetingCopies();await sendDuePersonalMeetingCopies();
  expect(m.send).toHaveBeenCalledTimes(1);expect(m.send).toHaveBeenCalledWith(expect.objectContaining({to:'personal@example.invalid',senderIdentityId:9,userId:12,text:expect.stringContaining('work@example.invalid')}));
  expect(m.send.mock.calls[0][0].html).toContain('My Schedule and My Meetings');
  expect(m.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE meeting_email_invitations'))).toBe(false);expect(status).toBe('sent');
 });
 it.each(['work@example.invalid','', 'bad address'])('does not deliver a duplicate or invalid destination (%s)',async value=>{address=value;await sendDuePersonalMeetingCopies();expect(m.send).not.toHaveBeenCalled();expect(status).toBe('cancelled');});
 it('rechecks roster, opt-in, notification switch, completion, and decline at send time',async()=>{
  m.events.mockResolvedValue([{...event,meeting_settings_json:{personalEmailInviteeIds:[]}}]);await sendDuePersonalMeetingCopies();expect(m.send).not.toHaveBeenCalled();
  status='pending';m.events.mockResolvedValue([{...event,notify_participants:0}]);await sendDuePersonalMeetingCopies();expect(m.send).not.toHaveBeenCalled();
  status='pending';m.events.mockResolvedValue([event]);m.roster.mockResolvedValue([{id:12,rsvp:'declined'}]);await sendDuePersonalMeetingCopies();expect(m.send).not.toHaveBeenCalled();
 });
 it('holds an uncertain personal send without retrying it or the primary work invitation',async()=>{
  m.send.mockRejectedValue(Object.assign(new Error('transport unavailable'),{code:'TEST_TRANSPORT'}));await sendDuePersonalMeetingCopies();await sendDuePersonalMeetingCopies();expect(status).toBe('review');expect(m.send).toHaveBeenCalledTimes(1);
 });
 it('escapes the work address in the personal-copy explanation',()=>{expect(personalCopyContent({text:'x',html:'<p>x</p>'},'<sample>').html).toContain('&lt;sample&gt;');});
});
