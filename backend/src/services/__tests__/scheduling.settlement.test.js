vi.mock('../appointmentServiceSetting.service.js',()=>({resolveAppointmentServiceSetting:async()=>({isSchool:false})}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../../models/Appointment.model.js', () => ({ default: { findById: vi.fn(), getBilling: vi.fn(), listParticipants: vi.fn(), upsertBilling: vi.fn() } }));
vi.mock('../../models/BookingPackage.model.js', () => ({ default: { applyAppointmentUsage: vi.fn() } }));
vi.mock('../practitionerPackage.service.js', () => ({ debitSessionOnComplete: vi.fn(), applyMissedSessionPolicy: vi.fn() }));
import Appointment from '../../models/Appointment.model.js';
import BookingPackage from '../../models/BookingPackage.model.js';
import { debitSessionOnComplete, applyMissedSessionPolicy } from '../practitionerPackage.service.js';
vi.mock('../qaAppointmentBilling.service.js', () => ({ qaAttendancePolicy: vi.fn() }));
vi.mock('../bookingCancellationPolicy.service.js', () => ({ resolvePolicyForAppointmentContext: vi.fn() }));
import { qaAttendancePolicy } from '../qaAppointmentBilling.service.js';
import { settleAppointmentOutcome } from '../appointmentSettlement.service.js';
describe('session settlement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Appointment.findById.mockResolvedValue({ id: 1, agencyId: 1, packageEntitlementId: 7, providerScheduleEventId: 8 });
    Appointment.getBilling.mockResolvedValue({ paymentStatus: 'none' });
    Appointment.listParticipants.mockResolvedValue([{ clientId: 2 }]);
    BookingPackage.applyAppointmentUsage.mockResolvedValue({ sessionsRemaining: 1 });
  });
  it('debits only the selected package system', async () => {
    expect(await settleAppointmentOutcome(1, { outcome: 'completed' })).toMatchObject({ settled: true, paymentStatus: 'package_consumed' });
    expect(debitSessionOnComplete).not.toHaveBeenCalled();
    expect(BookingPackage.applyAppointmentUsage).toHaveBeenCalledOnce();
  });
  it('no-show cannot consume both package systems', async () => {
    await settleAppointmentOutcome(1, { outcome: 'no_show' });
    expect(applyMissedSessionPolicy).not.toHaveBeenCalled();
  });
  it('does not report success when package usage failed', async () => {
    BookingPackage.applyAppointmentUsage.mockRejectedValue(new Error('ledger unavailable'));
    await expect(settleAppointmentOutcome(1, { outcome: 'completed' })).rejects.toThrow('ledger unavailable');
    expect(Appointment.upsertBilling).not.toHaveBeenCalled();
  });
  it('self-pay-only clinical sessions use the booked charge without consuming tutoring packages', async () => {
    Appointment.findById.mockResolvedValue({ id: 1, agencyId: 1, clinicalSessionId: 4, providerScheduleEventId: 8 });
    Appointment.getBilling.mockResolvedValue({ paymentStatus: 'none', settlementMode: 'self_pay_only', amountCents: 12500 });
    expect(await settleAppointmentOutcome(1, { outcome: 'completed' })).toMatchObject({ paymentStatus: 'fee_pending', feeCents: 12500 });
    expect(debitSessionOnComplete).not.toHaveBeenCalled();
    expect(BookingPackage.applyAppointmentUsage).not.toHaveBeenCalled();
  });
  it('medical sessions cannot debit unrelated tutoring packages', async () => {
    Appointment.findById.mockResolvedValue({ id: 1, agencyId: 1, clinicalSessionId: 4, providerScheduleEventId: 8 });
    expect(await settleAppointmentOutcome(1, { outcome: 'completed' })).toMatchObject({ reason: 'CLINICAL_BILLING' });
    expect(debitSessionOnComplete).not.toHaveBeenCalled();
  });
  it.each(['completed','no_show'])('keeps a pro bono %s free and does not debit a package or prepare a fee',async outcome=>{
    Appointment.findById.mockResolvedValue({id:1,agencyId:1,clinicalSessionId:4,serviceCode:'PRO-BONO SERVICE',providerScheduleEventId:8});
    Appointment.getBilling.mockResolvedValue({paymentStatus:'none',settlementMode:'self_pay',amountCents:25000});
    expect(await settleAppointmentOutcome(1,{outcome})).toMatchObject({reason:'PRO_BONO_NO_CLIENT_CHARGE',paymentStatus:'waived',feeCents:0});expect(Appointment.upsertBilling).toHaveBeenCalledWith(1,expect.objectContaining({amountCents:0,settlementMode:'pro_bono'}));expect(debitSessionOnComplete).not.toHaveBeenCalled();expect(BookingPackage.applyAppointmentUsage).not.toHaveBeenCalled();expect(applyMissedSessionPolicy).not.toHaveBeenCalled();
  });
  it('holds a pro bono/package conflict for review and preserves a previously paid historical snapshot',async()=>{
    Appointment.findById.mockResolvedValue({id:1,agencyId:1,serviceCode:'PRO-BONO SERVICE',packageEntitlementId:7});
    expect(await settleAppointmentOutcome(1,{outcome:'completed'})).toMatchObject({settled:false,reason:'PRO_BONO_PACKAGE_REVIEW_REQUIRED'});expect(BookingPackage.applyAppointmentUsage).not.toHaveBeenCalled();expect(Appointment.upsertBilling).not.toHaveBeenCalled();
    Appointment.getBilling.mockResolvedValue({paymentStatus:'paid',amountCents:25000});expect(await settleAppointmentOutcome(1,{outcome:'completed',force:true})).toMatchObject({reason:'ALREADY_SETTLED',paymentStatus:'paid'});expect(Appointment.upsertBilling).not.toHaveBeenCalled();
  });
});

it('uses the booked $100 demo no-show fee instead of the $120 session price', async () => {
  Appointment.findById.mockResolvedValue({id:72,agencyId:450,clinicalSessionId:120});
  Appointment.getBilling.mockResolvedValue({paymentStatus:'none',settlementMode:'self_pay_only',amountCents:12000});
  Appointment.listParticipants.mockResolvedValue([{clientId:2271}]);
  qaAttendancePolicy.mockResolvedValue({noShowFeeCents:10000});
  expect(await settleAppointmentOutcome(72,{outcome:'no_show'})).toMatchObject({feeCents:10000,paymentStatus:'fee_pending'});
  expect(Appointment.upsertBilling).toHaveBeenLastCalledWith(72,expect.objectContaining({amountCents:10000}));
});
it('keeps a zero-fee demo policy free instead of restoring the session price', async () => {
  Appointment.findById.mockResolvedValue({id:72,agencyId:450,clinicalSessionId:120});
  Appointment.getBilling.mockResolvedValue({paymentStatus:'none',settlementMode:'self_pay_only',amountCents:12000});
  qaAttendancePolicy.mockResolvedValue({noShowFeeCents:0});
  expect(await settleAppointmentOutcome(72,{outcome:'no_show'})).toMatchObject({feeCents:0,paymentStatus:'waived'});
  expect(Appointment.upsertBilling).toHaveBeenLastCalledWith(72,expect.objectContaining({amountCents:0}));
});

it('uses the booked no-show terms for ordinary self-pay counseling instead of the visit price',async()=>{
 Appointment.findById.mockResolvedValue({id:75,agencyId:27,businessType:'mental_health',serviceCode:'90832',clinicalSessionId:121,createdAt:'2026-10-01'});
 Appointment.getBilling.mockResolvedValue({paymentStatus:'none',settlementMode:'self_pay_only',amountCents:17500});
 Appointment.listParticipants.mockResolvedValue([{clientId:21}]);
 qaAttendancePolicy.mockResolvedValue(null);
 const {resolvePolicyForAppointmentContext}=await import('../bookingCancellationPolicy.service.js');
 resolvePolicyForAppointmentContext.mockResolvedValueOnce({policy:{noShowFeeCents:10000}});
 expect(await settleAppointmentOutcome(75,{outcome:'no_show'})).toMatchObject({feeCents:10000,paymentStatus:'fee_pending'});
 expect(resolvePolicyForAppointmentContext).toHaveBeenCalledWith(expect.objectContaining({agencyId:27,payerType:'self_pay',policyAsOf:'2026-10-01'}));
 expect(Appointment.upsertBilling).toHaveBeenCalledWith(75,expect.objectContaining({amountCents:10000}));
});
