import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/Appointment.model.js', () => ({ default: { findById: vi.fn(), listParticipants: vi.fn(), upsertBilling: vi.fn(), getBilling: vi.fn() } }));
vi.mock('../../models/BookingPackage.model.js', () => ({ default: { applyAppointmentUsage: vi.fn() } }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../../models/ClientMedicaidAttendanceStrike.model.js', () => ({ default: {} }));
vi.mock('../appointment.service.js', () => ({ getAppointmentBundle: vi.fn(), updateAppointment: vi.fn() }));
vi.mock('../appointmentChangeWorkflow.service.js', () => ({ runSignedAppointmentChange: vi.fn(),getAppointmentChangeWorkflow:vi.fn(async()=>({result:{sessionNotes:[]}})) }));
vi.mock('../appointmentNoShowReview.service.js',()=>({declareAppointmentNoShow:vi.fn(async appointment=>({id:1,appointmentId:appointment.id,state:'pending',undoUntil:new Date(+new Date(appointment.endAt.includes('T')?appointment.endAt:appointment.endAt.replace(' ','T')+'Z')+600000).toISOString()}))}));
vi.mock('../familyLedger/copayAttendance.js',()=>({suppressAppointmentAttendanceCopays:vi.fn(),completeAppointmentAttendanceDocumentation:vi.fn()}));
vi.mock('../appointmentChangeNote.service.js',()=>({blockAppointmentChangeClaims:vi.fn()}));
vi.mock('../appointmentWaiver.service.js',()=>({queueAppointmentWaiver:vi.fn()}));
vi.mock('../appointmentCancellationNotification.service.js',async original=>({...await original(),notifyAppointmentCancellation:vi.fn(async()=>({sent:0,pending:1}))}));
vi.mock('../appointmentOfficeDisposition.service.js',()=>({appointmentOfficeDisposition:{check:vi.fn(async()=>null)}}));
vi.mock('../appointmentCalendarMaintenance.service.js', () => ({ releaseAppointmentCalendar: vi.fn() }));
vi.mock('../appointmentReminder.service.js', () => ({ cancelPendingReminders: vi.fn() }));
vi.mock('../schoolSessionAttendance.service.js', () => ({ recordSchoolSessionAttendance: vi.fn() }));
vi.mock('../bookingCancellationPolicy.service.js', () => ({ evaluateCancel: vi.fn() }));
vi.mock('../practitionerPackage.service.js', () => ({ applyMissedSessionPolicy: vi.fn() }));
vi.mock('../clientInsurance.service.js',()=>({readClientInsurance:vi.fn()}));
import {recordSchoolSessionAttendance} from '../schoolSessionAttendance.service.js';
import {readClientInsurance} from '../clientInsurance.service.js';
import pool from '../../config/database.js';
import User from '../../models/User.model.js';
import Appointment from '../../models/Appointment.model.js';
import BookingPackage from '../../models/BookingPackage.model.js';
import { getAppointmentBundle, updateAppointment } from '../appointment.service.js';
import { runSignedAppointmentChange } from '../appointmentChangeWorkflow.service.js';
import { appointmentOfficeDisposition } from '../appointmentOfficeDisposition.service.js';
import { releaseAppointmentCalendar } from '../appointmentCalendarMaintenance.service.js';
import { evaluateCancel } from '../bookingCancellationPolicy.service.js';
import { applyMissedSessionPolicy } from '../practitionerPackage.service.js';
import { previewAppointmentChange, completeAppointmentChange,finalizeAppointmentNoShow } from '../appointmentChange.service.js';
const actor = { actorUserId: 9, actorRole: 'provider' };
const canceled = { eventType: 'canceled', clientId: 3, initiator: 'client', reasons: ['illness'], clientFacingReason: 'Requested cancellation due to illness.', signatureConfirmed: true };
let appointment, packageRow;
beforeEach(() => {
  vi.clearAllMocks();readClientInsurance.mockResolvedValue(null);
  appointment = { id: 1, agencyId: 2, providerUserId: 9, providerScheduleEventId: 10, startAt: '2026-01-01 17:00:00', endAt: '2026-01-01 18:00:00', status: 'confirmed', clinicalSessionId: 4 };
  packageRow = null;
  getAppointmentBundle.mockImplementation(async () => appointment); Appointment.findById.mockImplementation(async () => appointment);
  Appointment.listParticipants.mockResolvedValue([{ clientId: 3, isBillingResponsible: true }]);
  updateAppointment.mockImplementation(async (id, patch) => ({ ...appointment, ...patch }));
  evaluateCancel.mockResolvedValue({ allowed: true, isLate: true, withinNotice: false, recommendedFeeCents: 2500, recommendedPackageAction: 'forfeit', policy: { noticeHours: 24 } });
  pool.execute.mockImplementation(async (sql) => {
    if (sql.includes('FROM clients')) return [[{ insurance_type: 'Commercial' }]];
    if (sql.includes('booking_package_ledger')) return [[]];
    if (sql.includes('FROM agencies')) return [[{ medicaid_strike_policy_enabled: 0 }]];
    if (sql.includes('package_entitlements')) return [[packageRow].filter(Boolean)];
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  runSignedAppointmentChange.mockImplementation(async (id, facts, who, { previewChange, applyChange }) => applyChange(id, facts, who, await previewChange(id, facts, who)));
});
describe('appointment change consequences and completion', () => {
  it('attributes a delegated void to the actual staff signer without making it provider cancellation', async () => {
    User.findById.mockImplementation(async id => ({first_name: id === 9 ? 'Scheduled' : 'Recording',last_name: id === 9 ? 'Provider' : 'Administrator'}));
    const facts = { eventType: 'void', reasonOther: 'Duplicate appointment', initiator: 'provider', notificationMode: 'none', followUpAction: 'none', signatureConfirmed: true,
      actorTitle: 'The provider', recordedBy: {userId:9,actorTitle:'The provider'} };
    const who = { actorUserId: 12, actorRole: 'admin' };
    const preview = await previewAppointmentChange(1, facts, who);
    expect(preview.recordedBy).toEqual({userId:12,actorTitle:'Recording Administrator, acting on behalf of Scheduled Provider,'});
    expect(preview.classification).toBe('void');
    expect(preview.narrative).toContain('Recording Administrator, acting on behalf of Scheduled Provider, indicated that this appointment was voided');
    const result = await completeAppointmentChange(1, facts, who);
    expect(result.narrative).toContain('Recording Administrator, acting on behalf of Scheduled Provider,');
    expect(result.narrative).toContain('This note is nonbillable');
    expect(result.preview.classification).toBe('void');
  });
  it('continues to identify the scheduled provider when they record their own change', async () => {
    const preview = await previewAppointmentChange(1,{eventType:'void',notificationMode:'none',followUpAction:'none'},actor);
    expect(preview.recordedBy).toEqual({userId:9,actorTitle:'The provider'});
    expect(preview.narrative).toContain('The provider indicated');
  });
  it('never attributes an automated void to a human provider', async () => {
    const preview = await previewAppointmentChange(1,{eventType:'void',notificationMode:'none',followUpAction:'none'},{actorRole:'system'});
    expect(preview.narrative).toContain('The automated appointment workflow indicated');
  });
  it('keeps the reviewed no-show reason in the signed note and the optional message in the notice', async () => {
    const facts = {
      eventType: 'no_show', initiator: 'client', reasonKnown: true, reasons: ['transportation'],
      outreach: ['left_voicemail'], additionalComments: 'Private chart detail',
      clientFacingReason: 'Please contact the office.', signatureConfirmed: true, expiredNoShowConfirmed: true
    };
    const preview = await previewAppointmentChange(1, facts, actor);
    expect(preview.noShowReviewNarrative).toContain('Reason documented: a transportation issue.');
    expect(preview.noShowReviewNarrative).toContain('left a voicemail');
    expect(preview.clientNotice.body).toContain(facts.clientFacingReason);
    expect(preview.clientNotice.body).not.toContain(facts.additionalComments);
    await completeAppointmentChange(1, facts, actor);
    expect(runSignedAppointmentChange).toHaveBeenCalledWith(1, expect.objectContaining({
      clientFacingReason: facts.clientFacingReason
    }), actor, expect.anything());
  });
  it.each(['canceled','no_show'])('does not assess a new automatic client fee for a pro bono %s',async eventType=>{
    appointment.serviceCode='PRO-BONO SERVICE';
    evaluateCancel.mockResolvedValue({allowed:true,isLate:true,withinNotice:false,recommendedFeeCents:0,fundingDisposition:'pro_bono',recommendedPackageAction:'release',policy:{noticeHours:24,lateFeeCents:8000,noShowFeeCents:10000}});
    const result=await previewAppointmentChange(1,{...canceled,eventType},actor);
    expect(result.consequence).toMatchObject({model:'none',feeCents:0});expect(result.waiverOptions.showFeeActions).toBe(false);expect(result.insuranceClaim.willCreatePrimarySessionClaim).toBe(false);
    expect(Appointment.upsertBilling).not.toHaveBeenCalled();expect(BookingPackage.applyAppointmentUsage).not.toHaveBeenCalled();
  });
  it('prevents missed-appointment fees when Medicaid is secondary',async()=>{
    readClientInsurance.mockResolvedValue({primary:{insurerName:'Commercial'},secondary:{insurerName:'Health First Colorado',isMedicaid:true}});
    const result=await previewAppointmentChange(1,{...canceled,eventType:'no_show'},actor);
    expect(result.consequence).toMatchObject({model:'none',feeCents:0});
    expect(result.waiverOptions.showFeeActions).toBe(false);
  });
  it('holds a clinical missed fee when encrypted coverage cannot be read',async()=>{
    readClientInsurance.mockRejectedValue(new Error('Encryption unavailable'));
    const result=await previewAppointmentChange(1,{...canceled,eventType:'no_show'},actor);
    expect(result.consequence).toMatchObject({model:'none',feeCents:0});
  });
  it.each([['canceled',8000,'client'],['no_show',10000,'client'],['no_show',10000,'provider'],['no_show',10000,'agency']])('uses the retained policy fee for an explicitly self-pay %s, without creating a claim', async(eventType, feeCents, initiator)=>{
    const old=pool.execute.getMockImplementation();
    pool.execute.mockImplementation((sql,args)=>sql.includes('FROM clients')?Promise.resolve([[{insurance_type:'Self-Pay'}]]):old(sql,args));
    evaluateCancel.mockResolvedValue({allowed:true,isLate:true,withinNotice:false,recommendedFeeCents:8000,
      recommendedPackageAction:'release',policySource:'booking_snapshot',policy:{id:3,name:'Retained attendance policy',noticeHours:24,lateFeeCents:8000,noShowFeeCents:10000}});
    const result=await previewAppointmentChange(1,{...canceled,eventType,initiator},actor);
    expect(result.payer).toMatchObject({billingMode:'self_pay',coverageUnknown:false,isMedicaid:false});
    expect(result.consequence).toMatchObject({model:'fee',feeCents});
    expect(result.evaluation).toMatchObject({policyId:3,policySource:'booking_snapshot',lateFeeCents:8000,noShowFeeCents:10000,agreementStatus:'not_verified'});
    expect(result.insuranceClaim.willAutoSubmit).toBe(false);
    expect(result.insuranceClaim.willCreatePrimarySessionClaim).toBe(false);
  });
  it('does not infer a self-pay agreement from a clinical appointment price or a fee policy', async()=>{
    const old=pool.execute.getMockImplementation();
    pool.execute.mockImplementation((sql,args)=>sql.includes('FROM clients')?Promise.resolve([[{insurance_type:null,primary_insurer_name:null}]]):old(sql,args));
    evaluateCancel.mockResolvedValue({allowed:true,isLate:true,withinNotice:false,recommendedFeeCents:8000,policy:{id:3,lateFeeCents:8000,noShowFeeCents:10000}});
    const result=await previewAppointmentChange(1,{...canceled,eventType:'no_show'},actor);
    expect(result.consequence).toMatchObject({model:'none',feeCents:0,reasonCode:'payer_unverified'});
    expect(result.consequence.summary).toContain('not explicitly recorded as self-pay');
  });
  it('never offers a secondary claim and keeps amounts out of provider narratives', async () => {
    const preview = await previewAppointmentChange(1, canceled, actor);
    expect(preview.insuranceClaim).toMatchObject({ willCreatePrimarySessionClaim: false, willCreateSecondaryClaim: false });
    expect(preview.narrative).not.toContain('$'); expect(preview.consequence.summary).not.toContain('$');
  });
  it('rejects a client who is not attached to the appointment', async () => {
    await expect(previewAppointmentChange(1, { ...canceled, clientId: 88 }, actor)).rejects.toThrow('attached');
  });
  it('requires an explicit valid replacement instead of silently linking the next session', async () => {
    await expect(completeAppointmentChange(1, { ...canceled, eventType: 'rescheduled' }, actor)).rejects.toThrow('replacement');
    Appointment.findById.mockResolvedValue({ id: 99, agencyId: 77 });
    await expect(previewAppointmentChange(1, { ...canceled, replacementAppointmentId: 99 }, actor)).rejects.toThrow('another active appointment');
    Appointment.findById.mockResolvedValue({ id: 99, agencyId: 2, status: 'draft' });
    await expect(previewAppointmentChange(1, { ...canceled, replacementAppointmentId: 99, followUpAction: 'replacement_booked' }, actor)).rejects.toThrow('another active appointment');
  });
  it('releases a provider-canceled package reservation with no client fee', async () => {
    appointment.packageEntitlementId = 7; appointment.clinicalSessionId = null;
    packageRow = { id: 7, sessions_remaining: 5 };
    const result = await completeAppointmentChange(1, { ...canceled, initiator: 'provider' }, actor);
    expect(BookingPackage.applyAppointmentUsage).toHaveBeenCalledWith(expect.objectContaining({ mode: 'release', entitlementId: 7 }));
    expect(result.appointment.cancellationFeeCents).toBe(0); expect(releaseAppointmentCalendar).toHaveBeenCalledOnce();
    expect(result.appointment.cancellationReason).toBe(canceled.clientFacingReason);
    expect(result.preview).toMatchObject({ providerCaused: true, isMissed: false });
  });
  it('does not impose a late fee or strike for a provider-caused reschedule', async () => {
    Appointment.findById.mockImplementation(async id => id === 2 ? { ...appointment, id: 2 } : appointment);
    const result = await previewAppointmentChange(1, { ...canceled, eventType: 'rescheduled', initiator: 'provider', replacementAppointmentId: 2 }, actor);
    expect(result).toMatchObject({ providerCaused: true, isLate: false, isMissed: false, consequence: { feeCents: 0 } });
  });
  it('requires a reviewed public cancellation reason before signing a future cancellation', async () => {
    appointment.startAt = '2099-01-01 17:00:00';
    await expect(completeAppointmentChange(1, { ...canceled, clientFacingReason: '', reasonOther: 'Private medical details' }, actor)).rejects.toThrow('share with the client');
    expect(runSignedAppointmentChange).not.toHaveBeenCalled();
  });
  it('defers a selected package until finalization, then forfeits it once through the existing settlement path', async () => {
    appointment.packageEntitlementId = 7; appointment.clinicalSessionId = null; packageRow = { id: 7, sessions_remaining: 5 };
    const facts={ ...canceled, eventType: 'no_show', reasonKnown: false, outreach: ['called'], expiredNoShowConfirmed:true };
    const preview=await previewAppointmentChange(1,facts,actor);
    const declaration=await completeAppointmentChange(1,facts,actor);
    expect(declaration.noShowReview.state).toBe('pending');expect(BookingPackage.applyAppointmentUsage).not.toHaveBeenCalled();expect(updateAppointment).not.toHaveBeenCalled();
    await finalizeAppointmentNoShow({...appointment,status:'no_show_pending'},{facts,preview},{declared_by_user_id:9});
    expect(BookingPackage.applyAppointmentUsage).toHaveBeenCalledOnce();
    expect(BookingPackage.applyAppointmentUsage).toHaveBeenCalledWith(expect.objectContaining({ mode: 'forfeit' }));
    expect(updateAppointment).toHaveBeenCalledWith(1, expect.anything(), { actorUserId: null, settleOutcome: false,allowPendingNoShow:true });
    expect(applyMissedSessionPolicy).not.toHaveBeenCalled();
  });
  it('applies the existing practitioner free-miss policy to the same entitlement', async () => {
    appointment.clinicalSessionId = null;
    packageRow = { id: 8, sessions_remaining: 6, free_rebooks_remaining: 1, missed_session_policy_json: { type: 'free_rebook' } };
    const preview = await previewAppointmentChange(1, canceled, actor);
    expect(preview.consequence).toMatchObject({ packageAction: 'free_miss', after: { sessionsRemaining: 6, freeMissesRemaining: 0 } });
    await completeAppointmentChange(1, canceled, actor);
    expect(applyMissedSessionPolicy).toHaveBeenCalledWith(expect.objectContaining({ entitlementId: 8, providerScheduleEventId: 10 }));
  });
  it('previews an administrator waiver without showing a credit deduction', async () => {
    appointment.packageEntitlementId = 7; appointment.clinicalSessionId = null;
    packageRow = { id: 7, sessions_remaining: 5, free_rebooks_remaining: 1 };
    const preview = await previewAppointmentChange(1, { ...canceled, waiver: { action: 'waive', reason: 'illness' } }, { actorUserId: 9, actorRole: 'admin' });
    expect(preview.consequence).toMatchObject({ packageAction: 'waived', before: { sessionsRemaining: 5 }, after: { sessionsRemaining: 5 } });
    expect(preview.narrative).not.toContain('free miss was applied');
  });
  it('rejects provider approval of a financial waiver', async () => {
    await expect(completeAppointmentChange(1, { ...canceled, waiver: { action: 'waive', reason: 'illness' } }, actor)).rejects.toThrow('Administrator');
  });
  it('does not report success if calendar cleanup fails', async () => {
    releaseAppointmentCalendar.mockRejectedValueOnce(new Error('calendar unavailable'));
    await expect(completeAppointmentChange(1, canceled, actor)).rejects.toThrow('calendar unavailable');
  });
});


it('retains notifications for a new signed ended no-show but keeps past cancellation corrections record-only', async () => {
  const facts = { ...canceled, eventType: 'no_show', reasonKnown: false, outreach: ['called'], expiredNoShowConfirmed:true };
  await completeAppointmentChange(1, facts, actor);
  expect(runSignedAppointmentChange.mock.calls[0][1]).toMatchObject({ reviewedAttendanceOutcome: true, followUpAction: 'none' });
  expect(runSignedAppointmentChange.mock.calls[0][1].notificationMode).not.toBe('none');
  await completeAppointmentChange(1, canceled, actor);
  expect(runSignedAppointmentChange.mock.calls[1][1]).toMatchObject({ notificationMode: 'none', suppressionReason: 'Retrospective record correction.' });
});
it('records a started appointment as pending before its scheduled end without applying a fee', async () => {
  appointment.endAt = new Date(Date.now() + 60000).toISOString();
  const result=await completeAppointmentChange(1, { ...canceled, eventType: 'no_show', reasonKnown: false, outreach: ['called'] }, actor);
  expect(result.noShowReview.state).toBe('pending');expect(Appointment.upsertBilling).not.toHaveBeenCalled();expect(updateAppointment).not.toHaveBeenCalled();
});

it('requires explicit confirmation when a new no-show takes effect immediately', async()=>{
  await expect(completeAppointmentChange(1,{...canceled,eventType:'no_show',reasonKnown:false,outreach:['called']},actor)).rejects.toMatchObject({code:'EXPIRED_NO_SHOW_CONFIRMATION_REQUIRED'});
  expect(updateAppointment).not.toHaveBeenCalled();
  expect(Appointment.upsertBilling).not.toHaveBeenCalled();
});

it('voids only the selected occurrence and keeps its office reservation for reuse',async()=>{
 const before={...appointment};
 const result=await completeAppointmentChange(1,{eventType:'void',clientId:3,reasonOther:'Duplicate booking.',signatureConfirmed:true},actor);
 expect(updateAppointment).toHaveBeenCalledExactlyOnceWith(1,expect.objectContaining({status:'voided'}),expect.anything());
 expect(releaseAppointmentCalendar).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({id:1}),actor.actorUserId,{officeDisposition:'keep'});
 expect(appointment).toEqual(before);
});

it('keeps the appointment unchanged when the retained office reservation fails its preflight',async()=>{
 appointmentOfficeDisposition.check.mockRejectedValueOnce(Object.assign(new Error('Shared office needs review'),{status:409}));
 await expect(completeAppointmentChange(1,{eventType:'void',clientId:3,reasonOther:'Duplicate booking.',signatureConfirmed:true},actor)).rejects.toMatchObject({status:409});
 expect(updateAppointment).not.toHaveBeenCalled();expect(releaseAppointmentCalendar).not.toHaveBeenCalled();expect(appointment.status).toBe('confirmed');
});

it('signs a future no-email/text cancellation without demanding a client message or exposing internal reasons in the portal',async()=>{
 appointment.startAt='2030-12-05 23:00:00';appointment.endAt='2030-12-06 00:00:00';
 const facts={eventType:'canceled',initiator:'agency',reasons:['scheduling_error'],reasonOther:'Private detail',additionalComments:'Internal chart note',notificationMode:'none',clientFacingReason:'',followUpAction:'none',signatureConfirmed:true};
 const result=await completeAppointmentChange(1,facts,actor);
 expect(result.ok).toBe(true);expect(updateAppointment).toHaveBeenCalledWith(1,expect.objectContaining({cancellationReason:null,status:'canceled_by_organization'}),expect.anything());
 await expect(completeAppointmentChange(1,{...facts,notificationMode:'send'},actor)).rejects.toThrow('share with the client');
 await expect(completeAppointmentChange(1,{...facts,initiator:'',reasons:[]},actor)).rejects.toThrow('Initiator and cancellation reason');
});

function schoolPolicy(isLate = true) {
  evaluateCancel.mockResolvedValue({ allowed: true, isLate, withinNotice: !isLate,
    recommendedFeeCents: 0, recommendedPackageAction: 'release', policySource: 'school_attendance',
    policy: { noticeHours: 24, noShowFeeCents: 0, noShowPackageAction: 'release' } });
}
it.each(['Commercial', 'Medicaid', null])('uses school-year attendance without fees or package forfeiture for %s coverage', async insuranceType => {
  const previous = pool.execute.getMockImplementation();
  pool.execute.mockImplementation((sql,args) => sql.includes('FROM clients') ? Promise.resolve([[{insurance_type:insuranceType}]])
    : sql.includes('FROM agencies') ? Promise.resolve([[{medicaid_strike_policy_enabled:1}]]) : previous(sql,args));
  appointment.packageEntitlementId = 7; packageRow = {id:7,sessions_remaining:5};
  schoolPolicy();
  const facts = {...canceled,eventType:'no_show',reasonKnown:false,outreach:['called'],expiredNoShowConfirmed:true};
  const preview = await previewAppointmentChange(1,facts,actor);
  expect(preview.consequence).toMatchObject({model:'none',feeCents:0,packageAction:'release',reasonCode:'school_attendance'});
  expect(preview.strike).toBeNull();
  expect(preview.narrative).toContain('counted by school year');
  await completeAppointmentChange(1,facts,actor);
  expect(recordSchoolSessionAttendance).not.toHaveBeenCalled();
  await finalizeAppointmentNoShow({...appointment,status:'no_show_pending'},{facts,preview},{declared_by_user_id:9});
  expect(recordSchoolSessionAttendance).toHaveBeenCalledOnce();
  expect(recordSchoolSessionAttendance).toHaveBeenCalledWith(expect.objectContaining({clientId:3,eventKind:'no_show'}));
  expect(BookingPackage.applyAppointmentUsage).toHaveBeenCalledWith(expect.objectContaining({mode:'release'}));
  expect(Appointment.upsertBilling).not.toHaveBeenCalled();
});
it('uses the school 24-hour window rather than Medicaid business days', async () => {
  const previous = pool.execute.getMockImplementation();
  pool.execute.mockImplementation((sql,args) => sql.includes('FROM clients') ? Promise.resolve([[{insurance_type:'Medicaid'}]]) : previous(sql,args));
  schoolPolicy(false);
  const preview = await previewAppointmentChange(1,canceled,{...actor,cancellationAt:'2025-12-31T16:00:00Z'});
  expect(preview.classification).toBe('advance_cancel');
  expect(preview.evaluation.decisionAt).toBe('2025-12-31T16:00:00.000Z');
  expect(preview.isMissed).toBe(false);
});
it('records a staff-entered client school late cancellation only after applying it', async () => {
  schoolPolicy();
  await completeAppointmentChange(1,canceled,actor);
  expect(updateAppointment).toHaveBeenCalled();
  expect(recordSchoolSessionAttendance).toHaveBeenCalledWith(expect.objectContaining({clientId:3,eventKind:'late_cancel'}));
});
it('does not count a provider-caused school cancellation', async () => {
  schoolPolicy();
  await completeAppointmentChange(1,{...canceled,initiator:'provider'},actor);
  expect(recordSchoolSessionAttendance).not.toHaveBeenCalled();
});
