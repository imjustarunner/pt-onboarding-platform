import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), event: vi.fn(), member: vi.fn(), attendance: vi.fn(), summary: vi.fn(), save: vi.fn(), claim: vi.fn(), participants: vi.fn(), sync:vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute }, onTableWrite: vi.fn() }));
vi.mock('../../models/ProviderScheduleEvent.model.js', () => ({ default: { findById: m.event } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: async () => [{ id: 2 }] } }));
vi.mock('../../models/PayrollTimeClaim.model.js', () => ({ default: { findById: m.claim } }));
vi.mock('../../services/meetingJoinPolicy.service.js', () => ({ hasActiveMeetingMembership: m.member, canJoinTeamMeeting: vi.fn(), roomUnavailable: vi.fn() }));
vi.mock('../../services/meetingAttendanceSegments.service.js', () => ({ isAttendanceTrackingEnabledForEvent: () => true, rebuildAttendanceRollupsFromSegments: vi.fn(), listAttendanceSummary: m.attendance }));
vi.mock('../../services/meetingClaimRate.service.js', () => ({ canManageMeetingCompensation: user => ['admin', 'super_admin', 'superadmin'].includes(user?.role), meetingClaimCompensation: m.summary, saveMeetingClaimRate: m.save, meetingClaimHourlyRate: vi.fn(), getMeetingClaimRateOverride: async () => null, MEETING_RATE_TYPES: {} }));
vi.mock('../interviewHub.controller.js', () => ({ buildInterviewEndedGuestPayload: vi.fn() }));
vi.mock('../../services/meetingParticipants.service.js', () => ({ meetingParticipantRows: m.participants }));
vi.mock('../../services/meetingCompensationClaims.service.js',async original=>({...await original(),syncCompensationClaimsForEvent:m.sync}));
import { putMeetingParticipantPreferences, getTeamMeetingTimeClaims, patchTeamMeetingClaimRate, getMeetingParticipantPreferences } from '../teamMeetings.controller.js';
import { getTimeClaimMeetingAttendance } from '../payroll.controller.js';
const event = { id: 339, agency_id: 2, provider_id: 501, kind: 'TEAM_MEETING', meeting_subtype: 'admin' };
const claim = { id: 611, agency_id: 2, user_id: 465, status: 'submitted', claim_type: 'meeting_training', payload: { source: 'meeting_compensation_auto', scheduleEventId: 339, totalMinutes: 30, serviceCode: 'MEETING' } };
const req = role => ({ params: { eventId: '339', claimId: '611', id: '611' }, user: { id: role === 'provider' ? 465 : 501, role }, body: { rateType: 'admin_time', reason: 'Agreed administrative duties' } });
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });
beforeEach(() => {
  vi.clearAllMocks(); m.event.mockResolvedValue(event); m.member.mockResolvedValue(true); m.claim.mockResolvedValue(claim);
  m.attendance.mockResolvedValue({ participants: [{ userId: 465, name: 'Sample Attendee', role: 'provider', totalMinutes: 30 }, { userId: 501, name: 'Sample Host', isHost: true, totalMinutes: 30 }] });
  m.summary.mockResolvedValue({ hourlyRate: 25, estimatedAmount: 12.5 });
  m.execute.mockImplementation(async sql => sql.includes('FROM payroll_time_claims') ? [[{ ...claim, payload_json: claim.payload }]] : sql.includes('provider_schedule_event_attendees') || sql.includes('SELECT 1 FROM user_agencies') ? [[{ allowed: 1 }]] : sql.includes('SELECT id, organization_type') ? [[{ id: 2, organization_type: 'agency' }]] : sql.includes('FROM agency_meeting_attendance_rollups') ? [[{ user_id: 465, first_name: 'Sample', last_name: 'Attendee', provider_id: 501, event_timezone: 'America/Denver' }, { user_id: 501, first_name: 'Sample', last_name: 'Host', provider_id: 501 }]] : [[]]);
});
it.each(['admin', 'super_admin', 'superadmin'])('shows compensation to authorized %s', async role => {
  const res = response(), next = vi.fn(); await getTeamMeetingTimeClaims(req(role), res, next);
  expect(next).not.toHaveBeenCalled(); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ canManageCompensation: true, rows: expect.arrayContaining([expect.objectContaining({ compensation: { hourlyRate: 25, estimatedAmount: 12.5 } })]) }));
});
it('returns only the employee’s own time claim and no compensation amounts for regular attendees', async () => {
  const res = response(), next = vi.fn(); await getTeamMeetingTimeClaims(req('provider'), res, next);
  expect(next).not.toHaveBeenCalled(); const result = res.json.mock.calls[0][0];
  expect(result.canManageCompensation).toBe(false); expect(result.rows).toHaveLength(1);
  expect(result.rows[0]).not.toHaveProperty('compensation'); expect(result.rows[0]).not.toHaveProperty('appliedAmount'); expect(m.summary).not.toHaveBeenCalled();
});
it('blocks a cross-agency admin from reading or writing compensation', async () => {
  m.member.mockResolvedValue(false);
  for (const handler of [getTeamMeetingTimeClaims, patchTeamMeetingClaimRate]) { const res = response(); await handler(req('admin'), res, vi.fn()); expect(res.status).toHaveBeenCalledWith(403); }
  expect(m.save).not.toHaveBeenCalled(); expect(m.summary).not.toHaveBeenCalled();
});
it('does not allow non-admin payroll staff to change compensation', async () => {
  const res = response(); await patchTeamMeetingClaimRate(req('staff'), res, vi.fn()); expect(res.status).toHaveBeenCalledWith(403); expect(m.save).not.toHaveBeenCalled();
});
it('passes an authorized administrator’s change to the protected rate service', async () => {
  const res = response(), next = vi.fn(); await patchTeamMeetingClaimRate(req('admin'), res, next);
  expect(next).not.toHaveBeenCalled(); expect(m.save).toHaveBeenCalledWith(expect.objectContaining({ actor: { id: 501, role: 'admin' }, event, claimId: 611, rateType: 'admin_time' }));
});
it('lets the claim owner see who attended without exposing emails or transcripts', async () => {
  const res = response(), next = vi.fn(); await getTimeClaimMeetingAttendance(req('provider'), res, next);
  expect(next).not.toHaveBeenCalled(); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ attendees: [{ userId: 465, name: 'Sample Attendee', isHost: false, attendanceRecorded:true, totalMinutes:0 }, { userId: 501, name: 'Sample Host', isHost: true, attendanceRecorded:true, totalMinutes:0 }] }));
});
it('blocks another employee from opening the claim attendance', async () => {
  const request = req('provider'); request.user.id = 999;
  const res = response(), next = vi.fn(); await getTimeClaimMeetingAttendance(request, res, next);
  expect(next).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(403);
  expect(m.execute.mock.calls.some(([sql]) => sql.includes('FROM agency_meeting_attendance_rollups'))).toBe(false);
});
it('returns supervision participants and recorded minutes, without clinical content',async()=>{
 m.claim.mockResolvedValue({...claim,payload:{source:'supervision_session_finalize',supervisionSessionId:66}});
 const fallback=m.execute.getMockImplementation();
 m.execute.mockImplementation(async(sql,args)=>sql.includes('FROM supervision_sessions')?[[{id:66,supervisor_user_id:501,supervisee_user_id:465,co_facilitator_user_id:null,session_type:'individual',modality:'virtual'}]]:sql.includes('FROM users u LEFT JOIN supervision_session_attendance_rollups')?[[{user_id:501,first_name:'Test',last_name:'Supervisor',total_seconds:3000},{user_id:465,first_name:'Test',last_name:'Clinician',total_seconds:2700}]]:fallback(sql,args));
 const res=response(),next=vi.fn();await getTimeClaimMeetingAttendance(req('provider'),res,next);
 expect(next).not.toHaveBeenCalled();expect(res.json).toHaveBeenCalledWith(expect.objectContaining({supervisorName:'Test Supervisor',attendees:expect.arrayContaining([expect.objectContaining({userId:465,totalMinutes:45,attendanceRecorded:true})])}));
 expect(m.execute.mock.calls.find(([sql])=>sql.includes('FROM supervision_sessions'))[1]).toEqual([66,2]);
});
it('does not reveal another supervision session through a forged claim reference',async()=>{
 m.claim.mockResolvedValue({...claim,payload:{supervisionSessionId:99}});
 const fallback=m.execute.getMockImplementation();m.execute.mockImplementation(async(sql,args)=>sql.includes('FROM supervision_sessions')?[[{id:99,supervisor_user_id:100,supervisee_user_id:101,co_facilitator_user_id:null}]]:fallback(sql,args));
 const res=response(),next=vi.fn();await getTimeClaimMeetingAttendance(req('provider'),res,next);expect(res.status).toHaveBeenCalledWith(403);expect(m.execute.mock.calls.some(([sql])=>sql.includes('FROM users u LEFT JOIN supervision_session_attendance_rollups'))).toBe(false);
});

it.each([{manual:71,seconds:3600,finalized:1,basis:'manual_attendance_correction',review:true},{manual:null,seconds:0,finalized:1,basis:'scheduled_duration_fallback',review:true},{manual:null,seconds:3600,finalized:1,basis:'attendance_rollup',review:false},{manual:null,seconds:3600,finalized:0,basis:'attendance_rollup',review:true}])('distinguishes supervision evidence: %j',async({manual,seconds,finalized,basis,review})=>{
 m.claim.mockResolvedValue({...claim,payload:{supervisionSessionId:66,totalMinutes:60}});
 const fallback=m.execute.getMockImplementation();
 m.execute.mockImplementation(async(sql,args)=>sql.includes('FROM supervision_sessions')?[[{id:66,supervisor_user_id:501,supervisee_user_id:465,session_type:'individual',modality:'virtual'}]]:sql.includes('FROM users u LEFT JOIN supervision_session_attendance_rollups')?[[{user_id:465,first_name:'Test',last_name:'Clinician',total_seconds:seconds,is_finalized:finalized,manual_correction_id:manual,joined_event_count:0,correction_requested_by:manual?'Test Clinician':null}]]:fallback(sql,args));
 const res=response(),next=vi.fn();await getTimeClaimMeetingAttendance(req('provider'),res,next);
 expect(next).not.toHaveBeenCalled();expect(res.json).toHaveBeenCalledWith(expect.objectContaining({evidence:expect.objectContaining({timeBasis:basis,requiresReview:review}),attendees:expect.arrayContaining([expect.objectContaining({joinedEventCount:0,manuallyCorrected:!!manual})])}));
});

it.each(['admin','super_admin','superadmin','provider','supervisor','support','clinical_practice_assistant'])('limits participant pay data for %s at the API boundary', async role => {
  m.participants.mockImplementation(async (_event, options) => [{id:465,name:'Sample Attendee',rsvp:'accepted',...(options.includeCompensation ? {compensation:'Supervisor meeting · $32.50/hour'} : {})}]);
  const request = req(role); request.user.id = 501;
  const res=response(), next=vi.fn(); await getMeetingParticipantPreferences(request,res,next);
  expect(next).not.toHaveBeenCalled();
  const privileged=['admin','super_admin','superadmin'].includes(role);
  expect(m.participants).toHaveBeenCalledWith(event,{includeCompensation:privileged});
  expect(Object.hasOwn(res.json.mock.calls[0][0].participants[0],'compensation')).toBe(privileged);
});
it('uses the Supervisor meeting category before an attendance claim exists', async () => {
  m.event.mockResolvedValue({...event,meeting_subtype:'supervisors_meeting'});
  const execute=m.execute.getMockImplementation();
  m.execute.mockImplementation(async (sql,args)=>sql.includes('FROM payroll_time_claims')?[[]]:sql.includes('SELECT id,role,credential')?[[{id:465,role:'provider',has_supervisor_privileges:1}]]:execute(sql,args));
  const res=response(), next=vi.fn(); await getTeamMeetingTimeClaims(req('admin'),res,next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json.mock.calls[0][0].rows.find(row=>row.userId===465).serviceCode).toBe('Supervisor meeting');
});

it('submits recorded training pay for only the reclassified attendee, and retries without changing their roster',async()=>{
  m.event.mockResolvedValue({...event,meeting_subtype:'training',meeting_completed_at:'2026-09-01'});
  m.participants.mockResolvedValue([{id:465,trainingSeconds:1830,trainingWalkIn:true}]);
  m.sync.mockResolvedValue({results:[{userId:465,created:true}]});
  const input=req('admin');input.params.userId='465';input.body={isRequired:true,isCohost:false};
  const res=response();const next=vi.fn();
  await putMeetingParticipantPreferences(input,res,next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith({ok:true,trainingClaim:'submitted'});
  expect(m.execute.mock.calls.some(([sql])=>sql.includes('INSERT INTO meeting_participant_preferences'))).toBe(true);
  expect(m.sync).toHaveBeenCalledWith({eventId:339,actorUserId:501,onlyTrainingUserId:465,allowScheduledFallback:false});
  m.execute.mockClear();
  m.sync.mockResolvedValue({results:[{userId:465,skipped:true,error:'existing_approved_claim'}]});
  await putMeetingParticipantPreferences({...input,body:{recheckTrainingPay:true}},res,next);
  expect(m.execute.mock.calls.some(([sql])=>sql.includes('INSERT INTO meeting_participant_preferences'))).toBe(false);
  expect(res.json).toHaveBeenLastCalledWith({ok:true,trainingClaim:'existing_approved_claim'});
});
