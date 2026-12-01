vi.mock('../../models/Agency.model.js',()=>({default:{findById:vi.fn(async id=>({id,slug:Number(id)===6?'nlu':'itsco'}))}}));
vi.mock('../clientSessionBookingRollout.service.js', () => ({ requireClientSessionBooking: vi.fn().mockResolvedValue({ enabled: true }) }));
import { requireClientSessionBooking } from '../clientSessionBookingRollout.service.js';
vi.mock('../appointmentScheduleNotice.service.js', () => ({ appointmentScheduleNotices: { queue: vi.fn() } }));
vi.mock('../clientSchedulingGuard.service.js', () => ({ withClientSchedulingLock: async (ids, work) => work() }));
vi.mock('../staffCareEligibility.service.js', () => ({ requireStaffCareEligibility: vi.fn().mockResolvedValue({ canProvideCare: true }) }));
import { requireStaffCareEligibility } from '../staffCareEligibility.service.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn().mockResolvedValue([[]]) } }));
vi.mock('../../models/AgencyServiceLocation.model.js', () => ({ default: {findById:vi.fn(async()=>({agency_id:1}))} }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: vi.fn().mockResolvedValue([{ id: 1 }]), findById: vi.fn().mockResolvedValue({ role: 'provider' }) } }));
vi.mock('../../models/Appointment.model.js', () => ({ default: { create: vi.fn(), update:vi.fn(), findById: vi.fn(), getBilling: vi.fn(), listParticipants: vi.fn(), replaceParticipants: vi.fn(), setServiceCodes: vi.fn(), upsertBilling: vi.fn() } }));
vi.mock('../../models/TenantService.model.js', () => ({ default: { findById: vi.fn(), listForAgency: vi.fn() } }));
vi.mock('../../models/StaffServiceAssignment.model.js', () => ({ default: { listServiceIdsForUser: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../models/AgencyBusinessType.model.js', () => ({ default: {} }));
vi.mock('../../models/BookingPackage.model.js', () => ({ default: { findEntitlementById: vi.fn(), applyAppointmentUsage: vi.fn() } }));
vi.mock('../../models/BookingCancellationPolicy.model.js', () => ({ default: {} }));
vi.mock('../appointmentClinicalLink.service.js', () => ({ ensureAppointmentClinicalLink: vi.fn(), assertAppointmentClients: vi.fn().mockResolvedValue([{ client_type: 'clinical' }]) }));
vi.mock('../schedulingTaxonomy.service.js', () => ({ validateSchedulingSelection: vi.fn() }));
vi.mock('../bookingCancellationPolicy.service.js', () => ({ resolvePolicyForAppointmentContext: vi.fn().mockResolvedValue({}), evaluateCancel: vi.fn() }));
vi.mock('../appointmentReminder.service.js', () => ({ cancelPendingReminders: vi.fn(), listReminders: vi.fn().mockResolvedValue([]), listCommunications: vi.fn().mockResolvedValue([]) }));
vi.mock('../sessionNotification.service.js', () => ({ scheduleSessionNotifications: vi.fn() }));
vi.mock('../appointmentSettlement.service.js', () => ({ settleAppointmentOutcome: vi.fn() }));
vi.mock('../selfPayRates.service.js', () => ({ getAgencySelfPayOnly: vi.fn(), resolveSelfPayQuote: vi.fn() }));
import Appointment from '../../models/Appointment.model.js';
import TenantService from '../../models/TenantService.model.js';
import BookingPackage from '../../models/BookingPackage.model.js';
import { getAgencySelfPayOnly, resolveSelfPayQuote } from '../selfPayRates.service.js';
import { validateSchedulingSelection } from '../schedulingTaxonomy.service.js';
import { ensureAppointmentClinicalLink } from '../appointmentClinicalLink.service.js';
import { createAppointment,updateAppointment } from '../appointment.service.js';
import * as afterHours from '../clinicalAfterHours.service.js';
import { scheduleSessionNotifications } from '../sessionNotification.service.js';
import { appointmentScheduleNotices } from '../appointmentScheduleNotice.service.js';

vi.mock('../appointmentScheduleSync.service.js',()=>({assertAppointmentCanMove:vi.fn()}));
vi.mock('../appointmentServiceSetting.service.js',()=>({resolveAppointmentServiceSetting:vi.fn(async()=> 'school')}));
import {assertAppointmentCanMove} from '../appointmentScheduleSync.service.js';
import StaffAssignments from '../../models/StaffServiceAssignment.model.js';
let current;
beforeEach(()=>{
 vi.clearAllMocks();
 current={id:20,agencyId:1,providerUserId:9,tenantServiceId:10,clinicalSessionId:159,status:'scheduled',serviceCode:'PRO_BONO_SERVICE',serviceLocationId:12,modality:'IN_PERSON',startAt:'2026-10-12 15:00:00',endAt:'2026-10-12 16:00:00',businessType:'mental_health'};
 Appointment.findById.mockImplementation(async()=>({...current}));Appointment.getBilling.mockResolvedValue({settlementMode:'self_pay_only'});Appointment.listParticipants.mockResolvedValue([{role:'client',clientId:8}]);
 Appointment.update.mockImplementation(async(id,patch)=>{Object.assign(current,patch);return {...current};});Appointment.setServiceCodes.mockImplementation(async(id,patch)=>{Object.assign(current,patch);});
 TenantService.findById.mockResolvedValue({id:11,isActive:true,businessType:'mental_health'});StaffAssignments.listServiceIdsForUser.mockResolvedValue([10,11]);assertAppointmentCanMove.mockResolvedValue();
});
it('persists an explicit service change and refreshes its existing clinical encounter without moving its time',async()=>{
 const noticeOptions={facts:{separateMoveNotice:true,notificationMode:'none'},channels:['email'],sendImmediately:false};
 const result=await updateAppointment(20,{serviceCode:'90791',tenantServiceId:11,serviceLocationId:13},{actorUserId:9,noticeOptions});
 expect(appointmentScheduleNotices.queue).toHaveBeenCalledWith(20,expect.objectContaining({eventType:'updated',actorUserId:9,...noticeOptions}));
 expect(scheduleSessionNotifications).not.toHaveBeenCalled();
 expect(result).toMatchObject({serviceCode:'90791',tenantServiceId:11,clinicalSessionId:159});
 expect(assertAppointmentCanMove).toHaveBeenCalledWith(expect.objectContaining({id:20,clinicalSessionId:159}));
 expect(ensureAppointmentClinicalLink).toHaveBeenCalledWith(20,9);
 expect(current.startAt).toBe('2026-10-12 15:00:00');expect(Appointment.upsertBilling).not.toHaveBeenCalled();
});
it('rejects clinical service changes before any mutation when the appointment has a signed note',async()=>{
 assertAppointmentCanMove.mockRejectedValue(Object.assign(new Error('This appointment has a signed note.'),{status:409}));
 await expect(updateAppointment(20,{serviceCode:'90791'},{actorUserId:9})).rejects.toMatchObject({status:409});
 expect(Appointment.update).not.toHaveBeenCalled();expect(Appointment.setServiceCodes).not.toHaveBeenCalled();expect(ensureAppointmentClinicalLink).not.toHaveBeenCalled();
});
it('does not refresh or mutate clinical encounter metadata on an idempotent service save',async()=>{
 await updateAppointment(20,{serviceCode:'PRO_BONO_SERVICE',tenantServiceId:10},{actorUserId:9});
 expect(assertAppointmentCanMove).not.toHaveBeenCalled();expect(ensureAppointmentClinicalLink).not.toHaveBeenCalled();
});
it('rejects unassigned tenant services and service IDs outside the booking agency',async()=>{
 StaffAssignments.listServiceIdsForUser.mockResolvedValue([10]);
 await expect(updateAppointment(20,{tenantServiceId:11},{actorUserId:9})).rejects.toThrow('not assigned');expect(Appointment.update).not.toHaveBeenCalled();
 TenantService.findById.mockResolvedValue(null);
 await expect(updateAppointment(20,{tenantServiceId:15},{actorUserId:9})).rejects.toThrow('not found');expect(TenantService.findById).toHaveBeenLastCalledWith(15,1);
});
it('reconciles add-ons after a schedule change and persists additions without changing the primary service',async()=>{
 current.serviceCode='90837';current.sourceTimezone='America/Denver';current.addonServiceCodes=['90785'];
 const reconcile=vi.spyOn(afterHours,'reconcileClinicalAfterHours').mockResolvedValueOnce({addonServiceCodes:['90785','99051']});
 try{
  await updateAppointment(20,{startAt:'2026-11-10T00:00:00Z',endAt:'2026-11-10T01:00:00Z'},{actorUserId:9});
  expect(reconcile).toHaveBeenCalledWith(expect.objectContaining({startAt:'2026-11-10 00:00:00',timeZone:'America/Denver',primaryCode:'90837',addonServiceCodes:['90785']}));
  expect(Appointment.setServiceCodes).toHaveBeenCalledWith(20,expect.objectContaining({serviceCode:'90837',addonServiceCodes:['90785','99051']}));expect(assertAppointmentCanMove).toHaveBeenCalled();
 }finally{reconcile.mockRestore();}
});
it('does not rewrite an already settled financial record when pro bono is selected',async()=>{
 Appointment.getBilling.mockResolvedValue({settlementMode:'self_pay',paymentStatus:'paid',amountCents:10000});
 await expect(updateAppointment(20,{serviceCode:'PRO-BONO SERVICE'},{actorUserId:9})).rejects.toMatchObject({status:409});expect(Appointment.upsertBilling).not.toHaveBeenCalled();expect(Appointment.update).not.toHaveBeenCalled();
});
it('does not add a new fee during an idempotent linkage refresh of a completed evening appointment',async()=>{
 current.serviceCode='90837';current.status='completed';current.sourceTimezone='America/Denver';current.startAt='2026-11-10 00:00:00';current.endAt='2026-11-10 01:00:00';current.addonServiceCodes=[];
 const reconcile=vi.spyOn(afterHours,'reconcileClinicalAfterHours');
 try{await updateAppointment(20,{startAt:'2026-11-10T00:00:00Z',endAt:'2026-11-10T01:00:00Z',serviceCode:'90837'},{actorUserId:9});expect(reconcile).not.toHaveBeenCalled();expect(assertAppointmentCanMove).not.toHaveBeenCalled();expect(Appointment.setServiceCodes).toHaveBeenCalledWith(20,{serviceCode:'90837',addonServiceCodes:[]});}finally{reconcile.mockRestore();}
});
it.each([undefined,'America/New_York'])('does not turn a display-only timezone fallback into a saved after-hours source (%s)',async timeZone=>{
 current.serviceCode='90837';current.sourceTimezone='America/Denver';current.persistedSourceTimezone=null;current.startAt='2026-11-10 00:00:00';current.endAt='2026-11-10 01:00:00';current.addonServiceCodes=['99051','90785'];
 await updateAppointment(20,{serviceCode:'90791',...(timeZone?{timeZone}:{})},{actorUserId:9});
 expect(Appointment.setServiceCodes).toHaveBeenCalledWith(20,{serviceCode:'90791',addonServiceCodes:['90785']});expect(current.addonServiceCodes).not.toContain('99051');
});

it('preserves clinical linkage while allowing an explicitly silent administrative office attachment',async()=>{
 await updateAppointment(20,{roomId:10,officeLocationId:1},{actorUserId:9,deferScheduleNotice:true});
 expect(current.roomId).toBe(10);expect(current.clinicalSessionId).toBe(159);expect(ensureAppointmentClinicalLink).toHaveBeenCalledWith(20,9);expect(appointmentScheduleNotices.queue).not.toHaveBeenCalled();
});

it('changes only the NLU tutoring meeting transport and queues one updated appointment notice',async()=>{
 Object.assign(current,{agencyId:6,businessType:'tutoring',serviceCode:'TUTORING',videoRoomMode:'unique_session',modality:'TELEHEALTH'});
 const before={...current};
 await updateAppointment(20,{videoRoomMode:'google_meet'},{actorUserId:9});
 expect(current.videoRoomMode).toBe('google_meet');expect(current.tenantServiceId).toBe(before.tenantServiceId);expect(current.serviceCode).toBe('TUTORING');
 expect(appointmentScheduleNotices.queue).toHaveBeenCalledTimes(1);expect(appointmentScheduleNotices.queue).toHaveBeenCalledWith(20,expect.objectContaining({eventType:'updated',actorUserId:9}));
 appointmentScheduleNotices.queue.mockClear();
 await updateAppointment(20,{videoRoomMode:'google_meet'},{actorUserId:9});
 expect(appointmentScheduleNotices.queue).not.toHaveBeenCalled();
});
it('preserves another agency’s existing tutoring transport policy',async()=>{
 Object.assign(current,{agencyId:1,businessType:'tutoring',serviceCode:'TUTORING',videoRoomMode:'unique_session',modality:'TELEHEALTH'});
 await updateAppointment(20,{videoRoomMode:'google_meet'},{actorUserId:9});
 expect(current.videoRoomMode).toBe('unique_session');expect(appointmentScheduleNotices.queue).not.toHaveBeenCalled();
});

it('keeps recorded NLU attendance and its meeting transport intact',async()=>{
 Object.assign(current,{agencyId:6,businessType:'tutoring',videoRoomMode:'unique_session'});
 assertAppointmentCanMove.mockRejectedValue(Object.assign(Error('This session has recorded attendance'),{status:409}));
 await expect(updateAppointment(20,{videoRoomMode:'google_meet'},{actorUserId:9})).rejects.toHaveProperty('status',409);
 expect(Appointment.update).not.toHaveBeenCalled();expect(appointmentScheduleNotices.queue).not.toHaveBeenCalled();
});

it('corrects a past unsigned clinical session’s actual start, end and code and refreshes its clinical link',async()=>{
 current.serviceCode='90837';
 await updateAppointment(20,{startAt:'2026-10-12T15:05:00Z',endAt:'2026-10-12T15:50:00Z',serviceCode:'90834'},{actorUserId:9});
 expect(current.startAt).toBe('2026-10-12 15:05:00');expect(current.endAt).toBe('2026-10-12 15:50:00');expect(current.serviceCode).toBe('90834');
 expect(ensureAppointmentClinicalLink).toHaveBeenCalledWith(20,9);expect(assertAppointmentCanMove).toHaveBeenCalled();
});
it('does not permit changing a past clinical session to confirmed instead of recording attendance',async()=>{
 await expect(updateAppointment(20,{status:'confirmed',billing:{settlementMode:'self_pay_only'},participants:[{role:'client',clientId:8}]},{actorUserId:9})).rejects.toMatchObject({status:409,code:'PAST_APPOINTMENT_CONFIRMATION'});
 expect(Appointment.update).not.toHaveBeenCalled();expect(Appointment.replaceParticipants).not.toHaveBeenCalled();expect(Appointment.upsertBilling).not.toHaveBeenCalled();
});
