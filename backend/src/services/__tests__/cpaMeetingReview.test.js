import {beforeEach,expect,it,vi} from 'vitest';

const fake=vi.hoisted(()=>({query:vi.fn(),create:vi.fn(),resubmit:vi.fn(),salary:vi.fn(),rate:vi.fn(),window:vi.fn(),agreement:vi.fn(),rollups:vi.fn(),lock:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:fake.query,getConnection:async()=>({execute:fake.lock,release:()=>{}})}}));
vi.mock('../employmentAgreementPolicy.service.js',()=>({effectiveCompensationAgreement:fake.agreement}));
vi.mock('../meetingClaimRate.service.js',()=>({meetingClaimHourlyRate:fake.rate}));
vi.mock('../../utils/payrollSubmissionWindow.js',()=>({computeSubmissionWindow:fake.window}));
vi.mock('../../models/PayrollSalaryPosition.model.js',()=>({default:{findActiveForUser:fake.salary}}));
vi.mock('../../models/PayrollTimeClaim.model.js',()=>({default:{create:fake.create,resubmit:fake.resubmit,findById:async id=>({id,status:'submitted',payload:{}})}}));
vi.mock('../../models/AgencyMeetingAttendanceRollup.model.js',()=>({default:{listForEvent:fake.rollups}}));
vi.mock('../../models/ProviderScheduleEventAttendee.model.js',()=>({default:{listUserIdsByEventId:async()=>[22]}}));
import {previewCpaCompensation,syncCompensationClaimsForEvent} from '../meetingCompensationClaims.service.js';
import {isUnpaidInternActivity} from '../internMeetingPolicy.service.js';

const event={id:71,agency_id:3,provider_id:11,kind:'HUDDLE',meeting_subtype:'cpa',status:'ACTIVE',start_at:'2026-10-08 19:00:00',end_at:'2026-10-08 20:00:00',meeting_completed_at:'2026-10-08 20:45:00',event_timezone:'America/Denver'};
let segments,claims,period;
const find=rows=>rows.results.find(p=>p.userId===22);
const preview=()=>previewCpaCompensation(event.id,3);
const sync=()=>syncCompensationClaimsForEvent({event});
beforeEach(()=>{
 vi.resetAllMocks();segments=[];claims=[];period={status:'draft'};
 fake.rollups.mockResolvedValue([{user_id:11,total_seconds:3600},{user_id:22,total_seconds:3516}]);
 fake.agreement.mockImplementation(async({userId})=>({effectiveOn:'2026-09-01',data:{employee:{userId,credential:'LPCC',title:'Clinician',employmentType:'part_time'}}}));
 fake.salary.mockResolvedValue(null);fake.window.mockResolvedValue({ok:true});fake.rate.mockResolvedValue(30);
 fake.lock.mockResolvedValue([[{acquired:1}]]);
 fake.create.mockImplementation(async({userId})=>{const row={id:100+userId,userId,eventId:71,status:'submitted',source:'meeting_compensation_auto'};claims.push(row);return row;});
 fake.query.mockImplementation(async(sql,args)=>{
  if(sql.includes('pse.*'))return [[event]];
  if(sql.includes('SELECT role'))return [[{role:'provider',credential:'LPCC',title:'Former student intern'}]];
  if(sql.includes('SELECT s.*'))return [segments];
  if(sql.includes('FROM payroll_periods'))return [[period]];
  if(sql.includes('FROM payroll_time_claims'))return [claims.filter(c=>c.userId===args[1] && (!sql.includes('SELECT *') || c.source==='meeting_compensation_auto'))];
  return [[]];
 });
});
it('uses the October 8 employment snapshot and rate for 58.6 minutes, preserves the host code and reuses claims',async()=>{
 const rows=await preview(); expect(find(rows)).toMatchObject({minutes:58.6,classification:'LPCC',effectiveOn:'2026-09-01',hourlyRate:30,serviceCode:'MEETING'});
 expect(rows.results[0].serviceCode).toBe('Admin Time');
 expect(fake.query.mock.calls.every(([sql])=>sql.trimStart().startsWith('SELECT'))).toBe(true);
 expect(fake.create).not.toHaveBeenCalled();expect(fake.lock).not.toHaveBeenCalled();
 expect(await isUnpaidInternActivity({agency_id:3,user_id:22,claim_date:'2026-10-08',payload:{source:'meeting_compensation_auto',meetingType:'CPA Meeting'}})).toBe(false);
 await sync();await sync();expect(fake.create).toHaveBeenCalledTimes(2);
 expect(fake.create).toHaveBeenCalledWith(expect.objectContaining({userId:22,payload:expect.objectContaining({totalMinutes:58.6,serviceCode:'MEETING'})}));
 expect(fake.window).toHaveBeenCalledWith(expect.objectContaining({hardStopPolicy:'60_days',effectiveDateYmd:'2026-10-08'}));
});
it('counts overlapping devices once and accepts verified extra time after a late correction',async()=>{
 segments=[{user_id:22,started_at:event.start_at,ended_at:event.end_at},{user_id:22,started_at:'2026-10-08 19:14:42',ended_at:event.end_at}];
 expect(find(await preview()).minutes).toBe(60);
 await sync();segments[1].ended_at='2026-10-08 20:12:00';await sync();
 expect(fake.resubmit).toHaveBeenCalledWith(expect.objectContaining({id:122,payload:expect.objectContaining({totalMinutes:72})}));
});
it('holds an excessive unverified rollup, an invitation alone and an unresolved rate',async()=>{
 fake.rollups.mockResolvedValue([{user_id:22,total_seconds:6318}]);
 expect(find(await preview()).error).toBe('attendance_review');
 fake.rollups.mockResolvedValue([]);expect(find(await preview()).error).toBe('no_minutes');
 fake.rollups.mockResolvedValue([{user_id:22,total_seconds:3516}]);fake.rate.mockResolvedValue(null);
 expect(find(await sync()).error).toBe('no_usable_rate');expect(fake.create).not.toHaveBeenCalled();
});
it('routes true student interns, closed periods and out-of-window cases to review',async()=>{
 fake.agreement.mockResolvedValue({effectiveOn:'2026-09-01',data:{employee:{userId:22,title:'Student intern',employmentType:'intern'}}});
 expect(find(await preview()).error).toBe('intern_unpaid_indirect');
 fake.agreement.mockResolvedValue({effectiveOn:'2026-09-01',data:{employee:{userId:22,credential:'LPCC',title:'Clinician'}}});
 period={status:'posted'};expect(find(await preview()).error).toBe('closed_period');
 period={status:'draft'};fake.window.mockResolvedValue({ok:false,meta:{reason:'hard_stop'},errorMessage:'Payroll review required.'});
 expect(find(await preview()).error).toBe('hard_stop');
});
it('preserves manual and paid claims, and flags an unlinked entry without updating it',async()=>{
 for(const [status,source,eventId,reason] of [['submitted','manual',71,'existing_submitted_claim'],['paid','meeting_compensation_auto',71,'existing_paid_claim'],['approved','manual',null,'possible_manual_claim']]){
  claims=[{id:304,userId:22,eventId,status,source}];
  const response=await syncCompensationClaimsForEvent({event,onlyTrainingUserId:22});
  expect(find(response).error).toBe(reason);expect(response.results).toHaveLength(1);
 }
 expect(fake.create).not.toHaveBeenCalled();expect(fake.resubmit).not.toHaveBeenCalled();
});
