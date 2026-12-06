import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),member:vi.fn(),sync:vi.fn(),artifact:vi.fn(),write:vi.fn(),notice:vi.fn(),begin:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:async()=>({execute:m.execute,beginTransaction:m.begin,commit:m.commit,rollback:m.rollback,release:m.release})}}));
vi.mock('../meetingJoinPolicy.service.js',()=>({hasActiveMeetingMembership:m.member}));
vi.mock('../meetingCompensationClaims.service.js',()=>({isCompensationClaimMeeting:()=>true,syncCompensationClaimsForEvent:m.sync}));
vi.mock('../../models/ProviderScheduleEventArtifact.model.js',()=>({default:{findByEventId:m.artifact,upsertByEventId:m.write}}));
vi.mock('../meetingRecordNotifications.service.js',()=>({queueMeetingRecordNotice:m.notice}));
vi.mock('../../utils/payrollSubmissionWindow.js',()=>({computeSubmissionWindow:async()=>({ok:true})}));
import {listInPersonFinalizations,scheduledFinalizationContext,finalizeScheduledMeeting} from '../scheduledMeetingFinalization.service.js';
let event,logged,people;
const body=()=>({requestId:'test-automation-confirmation-00001',start:'2026-12-05T10:15',end:'2026-12-05T11:15',notes:'',attested:true,people:[{userId:101,minutes:60},{userId:102,minutes:45}]});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-06T18:00:00Z'));vi.clearAllMocks();logged=false;
 event={id:7,agency_id:2,provider_id:101,title:'CPA onboarding',kind:'HUDDLE',meeting_subtype:'cpa',status:'ACTIVE',start_at:'2026-12-05 17:00:00',end_at:'2026-12-05 18:00:00',event_timezone:'America/Denver',platform_video_link:0,meeting_settings_json:{modality:'IN_PERSON',locationText:'South building reception'},host_role:'clinical_practice_assistant'};
 people=[{id:101,name:'Test CPA',role:'clinical_practice_assistant'},{id:102,name:'Test Provider',role:'provider'},{id:103,name:'Test Intern',role:'intern'},{id:104,name:'Test Operator',role:'super_admin'}];
 m.member.mockResolvedValue(true);m.sync.mockResolvedValue({ok:true,created:2,results:[]});m.artifact.mockResolvedValue(null);
 m.execute.mockImplementation(async(sql,args)=>{
  if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
  if(sql.includes('SELECT e.*,COALESCE'))return [[event]];
  if(sql.includes('SELECT e.* FROM provider_schedule_events'))return [[event]];
  if(sql.includes('SELECT e.id,e.title'))return [[event]];
  if(sql.includes('FROM users u LEFT JOIN user_agencies'))return [people];
  if(sql.startsWith('SELECT user_id FROM provider_schedule_event_attendees'))return [people.filter(p=>p.id!==101).map(p=>({user_id:p.id}))];
  if(sql.startsWith('SELECT id FROM manual_meeting_logs'))return [logged?[{id:50}]:[]];
  if(sql.startsWith('SELECT event_id,agency_id FROM manual_meeting_logs'))return [logged?[{event_id:7,agency_id:2}]:[]];
  if(sql.includes('INSERT INTO manual_meeting_logs'))return [{insertId:50}];
  if(sql.includes('FROM manual_meeting_log_attendees a'))return [[{userId:101,name:'Test CPA',policy:'submit'}]];
  return [[]];
 });
});
afterEach(()=>vi.useRealTimers());
describe('host-confirmed scheduled in-person attendance',()=>{
 it('shows pending work with meeting point and local times; room and transcription are unnecessary',async()=>{
  expect(await listInPersonFinalizations(101)).toEqual([expect.objectContaining({id:7,location:'South building reception'})]);
  const context=await scheduledFinalizationContext(7,101);expect(context.public).toMatchObject({start:'2026-12-05T10:00',end:'2026-12-05T11:00',people:expect.arrayContaining([expect.objectContaining({userId:104})])});
 });
 it('denies another attendee or administrator, a revoked membership, and completed meetings',async()=>{
  await expect(scheduledFinalizationContext(7,104)).rejects.toMatchObject({status:403});
  m.member.mockResolvedValue(false);await expect(scheduledFinalizationContext(7,101)).rejects.toMatchObject({status:403});
  m.member.mockResolvedValue(true);event.meeting_completed_at=event.end_at;await expect(scheduledFinalizationContext(7,101)).rejects.toMatchObject({status:409});
 });
 it('never uses client-supplied actor, agency, type, title, or transcript when finalizing',async()=>{
  await finalizeScheduledMeeting(7,101,{...body(),actorId:104,agencyId:999,type:'interview',title:'tampered',transcript:'not requested'});
  const log=m.execute.mock.calls.find(([sql])=>sql.includes('INSERT INTO manual_meeting_logs'));expect(log[1].slice(0,3)).toEqual([2,7,101]);
  expect(m.write).toHaveBeenCalledWith(expect.objectContaining({updatedByUserId:101,summaryText:expect.stringContaining('confirmed the actual')}),expect.anything());expect(m.write.mock.calls[0][0].transcriptText).toBeUndefined();
 });
 it('allows actual-time corrections, preserves the original schedule, and submits existing-rate claims once',async()=>{
  const result=await finalizeScheduledMeeting(7,101,body());expect(result).toMatchObject({eventId:7,logId:50,created:2});
  expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO scheduled_meeting_finalizations'),[7,50,101,'2026-12-05 17:00:00','2026-12-05 18:00:00','2026-12-05 17:15:00','2026-12-05 18:15:00']);
  expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE provider_schedule_events SET start_at='),['2026-12-05 17:15:00','2026-12-05 18:15:00','2026-12-05 18:15:00',101,101,7]);
  expect(m.commit).toHaveBeenCalled();expect(m.sync).toHaveBeenCalledWith({eventId:7,actorUserId:101});
  logged=true;expect(await finalizeScheduledMeeting(7,101,body())).toMatchObject({alreadySaved:true});expect(m.sync).toHaveBeenCalledTimes(1);
 });
 it('allows the mentor to attest to invited staff and intern attendance without changing intern pay rules',async()=>{
  event.host_role='provider_plus';event.meeting_subtype='mentorship';people[0].role='provider_plus';
  const review=await finalizeScheduledMeeting(7,101,{...body(),people:[...body().people,{userId:103,minutes:60}]},{preview:true});
  expect(review.attendees).toHaveLength(3);expect(m.sync).not.toHaveBeenCalled();
 });
 it.each([{attested:false},{people:[{userId:101,minutes:60},{userId:999,minutes:60}]},{people:[{userId:101,minutes:60},{userId:102,minutes:80}]},{end:'2026-12-07T12:00'},{start:'2026-12-04T10:00',end:'2026-12-04T11:00'}])('rejects missing attestation, uninvited people, invalid duration, and another service date (%j)',async patch=>{
  await expect(finalizeScheduledMeeting(7,101,{...body(),...patch})).rejects.toBeInstanceOf(Error);expect(m.commit).not.toHaveBeenCalled();expect(m.sync).not.toHaveBeenCalled();
 });
 it('keeps a possible overlapping claim in payroll review rather than approving or duplicating time',async()=>{
  const base=m.execute.getMockImplementation();m.execute.mockImplementation((sql,args)=>sql.includes('FROM payroll_time_claims')?[[{id:9,claim_date:'2026-12-05',payload_json:{}}]]:base(sql,args));
  const result=await finalizeScheduledMeeting(7,101,body(),{preview:true});expect(result.attendees.every(person=>person.policy==='review')).toBe(true);expect(m.commit).not.toHaveBeenCalled();
 });
 it('keeps saved attendance when payroll synchronization needs retry',async()=>{
  m.sync.mockResolvedValue({ok:false,error:'sync_in_progress'});expect(await finalizeScheduledMeeting(7,101,body())).toMatchObject({syncPending:true});expect(m.commit).toHaveBeenCalled();
 });
});
