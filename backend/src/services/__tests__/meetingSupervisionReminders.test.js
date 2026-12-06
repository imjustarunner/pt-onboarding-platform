import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),db:vi.fn(),send:vi.fn(),sms:vi.fn(),sender:vi.fn(),gate:vi.fn(),release:vi.fn(),attempt:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:async()=>({execute:m.db,release:m.release})}}));
vi.mock('../../models/User.model.js',()=>({default:{findById:async id=>({id,email:`person${id}@example.test`,personal_phone:'+13035550101'})}}));
vi.mock('../../models/PhoneNumber.model.js',()=>({default:{normalizePhone:v=>v}}));
vi.mock('../vonage.service.js',()=>({default:{sendSms:m.sms}}));
vi.mock('../smsCompliance.service.js',()=>({resolveRegisteredSmsSender:m.sender}));
vi.mock('../communicationRouting.service.js',()=>({resolveReminderNumber:vi.fn()}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendNotificationEmail:vi.fn()}));
vi.mock('../notificationGatekeeper.service.js',()=>({default:{decideChannels:m.gate}}));
vi.mock('../video.service.js',()=>({isVideoConfigured:()=>true}));
vi.mock('../emailSettings.service.js',()=>({getAgencyEmailSettings:async()=>({quickViewEnabled:false})}));
vi.mock('../meetingInvitations.service.js',()=>({personalMeetingInvitation:async()=>({url:'https://tenant.test/join/invitation/personal'})}));
vi.mock('../meetingParticipants.service.js',()=>({meetingReplyTo:async()=> 'host@tenant.test'}));
vi.mock('../../utils/tenantMeetingUrl.js',()=>({tenantMeetingBase:async()=> 'https://tenant.test'}));
vi.mock('../supervisionEmail.service.js',()=>({sendSupervisionEmail:m.send}));
vi.mock('../meetingNotificationDelivery.service.js',()=>({sendMeetingNotificationAttempt:m.attempt}));
import {runJoinReminderTick} from '../joinReminder.service.js';
let session,sent,attendees;
beforeEach(()=>{
 vi.clearAllMocks();sent=new Set();attendees=[];m.gate.mockResolvedValue({email:true,sms:false});m.sender.mockResolvedValue('+13035550100');m.sms.mockResolvedValue({sid:'test-only'});
 session={id:10,agency_id:2,session_type:'individual',supervisor_user_id:7,supervisee_user_id:8,notify_participants:1,start_at:'2026-10-05 18:00:00',reminder_minutes:5,meeting_settings_json:JSON.stringify({reminders:[1440,30,5]}),event_timezone:'America/Denver'};
 m.execute.mockImplementation(async(sql,args)=>{
  if(sql.includes('FROM supervision_session_attendees'))return [attendees];
  if(sql.includes('FROM supervision_sessions'))return [[session]];
  if(sql.includes('SELECT 1 FROM join_reminder_sent'))return [sent.has(args.join('|'))?[{sent:1}]:[]];
  if(sql.includes('INSERT INTO join_reminder_sent')){sent.add([args[0],args[1],args[3]].join('|'));return [{}];}
  return [[]];
 });
 m.attempt.mockImplementation(async(type,eventId,userId,rule,channel)=>{if(channel==='email')m.send({user:{id:userId},kind:rule.id.replace('legacy_','join:').replace(/_2026.*/, '')});return {id:1};});
 m.db.mockImplementation(async sql=>sql.includes('GET_LOCK')?[[{acquired:1}]]:[[]]);m.send.mockResolvedValue({ok:true});
});
describe('supervision multiple reminder delivery',()=>{
 it('still reminds an upcoming session after a participant closed its schedule window',async()=>{
  session.status='COMPLETED_PENDING_FINALIZE';
  await runJoinReminderTick({now:new Date('2026-10-05T17:55:00Z')});
  expect(m.send.mock.calls.map(([p])=>p.user.id)).toEqual([7,8]);
  const [sql]=m.execute.mock.calls.find(([sql])=>sql.includes('FROM supervision_sessions ss'));
  expect(sql).toContain("ss.status IN ('SCHEDULED','IN_PROGRESS','COMPLETED_PENDING_FINALIZE')");
  expect(sql).toContain('ss.live_ended_at IS NULL');expect(sql).toContain('ss.finalized_at IS NULL');
 });
 it('sends separate tier schedules, includes cohosts, and respects optional opt-out',async()=>{
  session.session_type='group';session.co_facilitator_user_id=9;
  session.meeting_settings_json=JSON.stringify({reminders:[5],attendanceReminders:{mandatory:[60],optional:[30]}});
  attendees=[{user_id:8,is_required:1,status:'INVITED'},{user_id:10,is_required:0,status:'SIGNED_UP'},{user_id:11,is_required:0,status:'DECLINED'}];
  await runJoinReminderTick({now:new Date('2026-10-05T17:00:00Z')});
  expect(m.send.mock.calls.map(([p])=>p.user.id).sort()).toEqual([7,8,9]);
  expect(m.send.mock.calls.every(([p])=>p.kind==='join:60')).toBe(true);
  m.send.mockClear();await runJoinReminderTick({now:new Date('2026-10-05T17:30:00Z')});
  expect(m.send.mock.calls.map(([p])=>p.user.id)).toEqual([10]);
  m.send.mockClear();session.meeting_settings_json=JSON.stringify({attendanceReminders:{mandatory:[],optional:[]}});
  await runJoinReminderTick({now:new Date('2026-10-05T17:55:00Z')});expect(m.send).not.toHaveBeenCalled();
 });
 it('delivers each chosen offset once to each participant, including after repeat scheduler ticks',async()=>{
  for(const time of ['2026-10-04T18:00:00Z','2026-10-05T17:30:00Z','2026-10-05T17:55:00Z']){
   await runJoinReminderTick({now:new Date(time)});await runJoinReminderTick({now:new Date(time)});
  }
  expect(m.send).toHaveBeenCalledTimes(6);expect(sent.size).toBe(6);
  expect([...new Set(m.send.mock.calls.map(([p])=>p.kind))]).toEqual(['join:1440','join:30','join:5']);
 });
 it('sends nothing outside the due window, when disabled, or with no selected reminders',async()=>{
  await runJoinReminderTick({now:new Date('2026-10-05T17:00:00Z')});
  session.notify_participants=0;await runJoinReminderTick({now:new Date('2026-10-05T17:55:00Z')});
  session.notify_participants=1;session.meeting_settings_json='{"reminders":[]}';await runJoinReminderTick({now:new Date('2026-10-05T17:55:00Z')});
  expect(m.send).not.toHaveBeenCalled();
 });
});
it('sends unanswered optional group invitations one week and three days before, with no day-of prompt',async()=>{
 session.session_type='group';session.supervisee_user_id=null;session.meeting_settings_json=JSON.stringify({attendanceReminders:{mandatory:[],optional:[1440,5]}});
 attendees=[{user_id:10,is_required:0,status:'INVITED'}];
 for(const time of ['2026-09-28T18:00:00Z','2026-10-02T18:00:00Z'])await runJoinReminderTick({now:new Date(time)});
 expect(m.send.mock.calls.map(([p])=>[p.user.id,p.kind])).toEqual([[10,'join:10080'],[10,'join:4320']]);
 m.send.mockClear();for(const time of ['2026-10-04T18:00:00Z','2026-10-05T17:55:00Z'])await runJoinReminderTick({now:new Date(time)});expect(m.send).not.toHaveBeenCalled();
});

it('delegates email and SMS delivery to the consent-checked durable dispatcher',async()=>{
 m.gate.mockResolvedValue({email:true,sms:true});session.title='Private discussion title';
 await runJoinReminderTick({now:new Date('2026-10-05T17:55:00Z')});
 expect(m.attempt).toHaveBeenCalledTimes(4);
 for(const uid of [7,8])for(const channel of ['email','sms'])expect(m.attempt).toHaveBeenCalledWith('supervision',10,uid,expect.objectContaining({id:expect.stringMatching(/^legacy_5_/),askConfirmation:true,message:''}),channel);
});

it('delegates group channel eligibility to the live consent-checked dispatcher',async()=>{
 session.session_type='group';m.gate.mockResolvedValue({email:true,sms:true});
 attendees=[{user_id:8,is_required:1,status:'SIGNED_UP'},{user_id:9,is_required:0,status:'INVITED'}];
 await runJoinReminderTick({now:new Date('2026-10-05T17:55:00Z')});
 expect(m.attempt).toHaveBeenCalledWith('supervision',10,7,expect.anything(),'sms');expect(m.sms).not.toHaveBeenCalled();
});

it('delegates each individual reminder offset once per enabled channel',async()=>{
 m.gate.mockResolvedValue({email:true,sms:true});
 await runJoinReminderTick({now:new Date('2026-10-04T18:00:00Z')});
 expect(m.send).toHaveBeenCalledTimes(2);expect(m.sms).not.toHaveBeenCalled();
 await runJoinReminderTick({now:new Date('2026-10-05T17:30:00Z')});
 expect(m.send).toHaveBeenCalledTimes(4);expect(m.sms).not.toHaveBeenCalled();
 await runJoinReminderTick({now:new Date('2026-10-05T17:55:00Z')});
 expect(m.send).toHaveBeenCalledTimes(6);expect(m.attempt).toHaveBeenCalledTimes(12);expect(m.sms).not.toHaveBeenCalled();
});
