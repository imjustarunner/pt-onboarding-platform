import {clientSelfPayFunding} from './clientSelfPayFunding.service.js';
import { qaAttendancePolicy } from './qaAppointmentBilling.service.js';
import {isProBonoFunding,proBonoClientBilling} from '../utils/clinicalFundingPolicy.js';
import { resolvePolicyForAppointmentContext } from './bookingCancellationPolicy.service.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';
/**
 * Phase 5 settlement: package autodeduct / no-show forfeit / invoice-pending fee.
 * Separate from clinical Documentation Hub / medical claims — reuses booking + practitioner package ledgers.
 */
import Appointment from '../models/Appointment.model.js';
import BookingPackage from '../models/BookingPackage.model.js';
import {
  debitSessionOnComplete,
  applyMissedSessionPolicy
} from './practitionerPackage.service.js';

function safeInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function resolveBillingClientId(appointmentId, appointment) {
  const participants = await Appointment.listParticipants(appointmentId);
  const fromBilling = participants.find((p) => p.isBillingResponsible)?.clientId
    || participants.find((p) => p.clientId)?.clientId
    || null;
  if (fromBilling) return safeInt(fromBilling);
  const billing = await Appointment.getBilling(appointmentId);
  return safeInt(billing?.responsibleClientId) || safeInt(appointment?.clientId) || null;
}

/**
 * Consume a reserved booking package unit as a no-show / late forfeit (no release).
 */
async function forfeitBookingPackage({ entitlementId, agencyId, appointmentId, actorUserId }) {
  return BookingPackage.applyAppointmentUsage({
    entitlementId,
    agencyId,
    appointmentId,
    mode: 'forfeit',
    actorUserId
  });
}

/**
 * Settle package / fee outcomes when an appointment becomes completed or no_show.
 * Idempotent best-effort — ledger rows / payment_status guard repeats.
 */
export async function settleAppointmentOutcome(appointmentId, {
  outcome,
  actorUserId = null,
  force = false
} = {}) {
  const id = safeInt(appointmentId);
  const status = String(outcome || '').toLowerCase();
  if (!id || !['completed', 'no_show'].includes(status)) {
    return { settled: false, reason: 'UNSUPPORTED_OUTCOME' };
  }

  const appointment = await Appointment.findById(id);
  if (!appointment) return { settled: false, reason: 'NOT_FOUND' };
  if (appointment.productOrigin === 'auricwell_ehr') return { settled: false, reason: 'PRODUCT_BILLING_REVIEW_REQUIRED' };

  const billing = await Appointment.getBilling(id);
  if(status==='no_show' && (await resolveAppointmentServiceSetting(appointment)).isSchool) {
    const {recordSchoolSessionAttendance}=await import('./schoolSessionAttendance.service.js');
    for(const participant of await Appointment.listParticipants(id))await recordSchoolSessionAttendance({appointment,clientId:participant.clientId,eventKind:'no_show'});
    if(['paid','invoiced','fee_pending','forfeited','package_consumed'].includes(billing?.paymentStatus))
      return {settled:false,reason:'HISTORICAL_SCHOOL_FEE_REVIEW_REQUIRED',paymentStatus:'review'};
    await Appointment.upsertBilling(id,{...billing,amountCents:0,paymentStatus:'waived'});
    return {settled:true,outcome:status,reason:'SCHOOL_NO_MISSED_SESSION_FEE',paymentStatus:'waived',feeCents:0};
  }
  if (billing?.paymentStatus === 'review') return { settled: false, reason: 'BILLING_REVIEW_REQUIRED', paymentStatus: 'review' };
  if (!force && billing?.paymentStatus && ['package_consumed', 'forfeited', 'fee_pending', 'paid', 'invoiced', 'free_rebook', 'waived'].includes(
    String(billing.paymentStatus)
  )) {
    return {
      settled: false,
      reason: 'ALREADY_SETTLED',
      paymentStatus: billing.paymentStatus
    };
  }

  const agencyId = safeInt(appointment.agencyId);
  const clientId = await resolveBillingClientId(id, appointment);
  const packageEntitlementId = safeInt(
    appointment.packageEntitlementId || billing?.packageEntitlementId
  );
  if(isProBonoFunding({serviceCode:appointment.serviceCode,billing}) ||
      ((appointment.clinicalSessionId || ['mental_health','healthcare'].includes(appointment.businessType)) && appointment.startAt &&
        (await clientSelfPayFunding(agencyId,clientId,appointment.startAt)).proBono)){
    if(['paid','invoiced','fee_pending','package_consumed','forfeited'].includes(String(billing?.paymentStatus||'')))return {settled:false,reason:'ALREADY_SETTLED',paymentStatus:billing.paymentStatus};
    if(packageEntitlementId)return {settled:false,reason:'PRO_BONO_PACKAGE_REVIEW_REQUIRED',paymentStatus:'review'};
    await Appointment.upsertBilling(id,proBonoClientBilling(billing||{}));
    return {settled:true,outcome:status,reason:'PRO_BONO_NO_CLIENT_CHARGE',paymentStatus:'waived',feeCents:0};
  }
  if (appointment.clinicalSessionId && !packageEntitlementId && billing?.settlementMode !== 'self_pay_only') {
    return { settled: true, outcome: status, reason: 'CLINICAL_BILLING', paymentStatus: billing?.paymentStatus || 'none' };
  }
  const providerScheduleEventId = safeInt(appointment.providerScheduleEventId);
  const results = {
    settled: true,
    outcome: status,
    bookingPackage: null,
    practitionerPackage: null,
    paymentStatus: billing?.paymentStatus || 'none',
    feeCents: 0
  };

  if (status === 'completed') {
    if (packageEntitlementId) {
      try {
        results.bookingPackage = await BookingPackage.applyAppointmentUsage({
          entitlementId: packageEntitlementId,
          agencyId,
          appointmentId: id,
          mode: 'complete',
          actorUserId
        });
        results.paymentStatus = 'package_consumed';
      } catch (e) {
        throw e;
      }
    }

    if (!packageEntitlementId && !appointment.clinicalSessionId && clientId && agencyId && providerScheduleEventId) {
      try {
        results.practitionerPackage = await debitSessionOnComplete({
          agencyId,
          clientId,
          providerScheduleEventId,
          createdByUserId: actorUserId
        });
        if (results.practitionerPackage?.debited) {
          results.paymentStatus = 'package_consumed';
        }
      } catch (e) {
        throw e;
      }
    }

    // Self-pay / hourly without package: mark invoice pending for staff follow-up.
    if (!packageEntitlementId && (!results.practitionerPackage?.debited)) {
      const amountCents = billing?.amountCents != null ? Number(billing.amountCents) : null;
      results.paymentStatus = amountCents > 0 ? 'fee_pending' : 'self_pay_open';
      results.feeCents = amountCents || 0;
    }
  }

  const counselingSelfPay = ['self_pay','self_pay_only'].includes(billing?.settlementMode)
    && (appointment.businessType === 'mental_health' || ['90832','90834','90837'].includes(appointment.serviceCode));
  const useAttendanceFee = counselingSelfPay || (Number(agencyId) === 450 && billing?.settlementMode === 'self_pay_only');
  if (status === 'no_show') {
    if (packageEntitlementId) {
      try {
        results.bookingPackage = await forfeitBookingPackage({
          entitlementId: packageEntitlementId,
          agencyId,
          appointmentId: id,
          actorUserId
        });
        results.paymentStatus = results.bookingPackage?.appliedUsage?.creditBucket === 'free_miss' ? 'free_rebook' : 'forfeited';
      } catch (e) {
        throw e;
      }
    }

    if (!packageEntitlementId && !appointment.clinicalSessionId && clientId && agencyId && providerScheduleEventId) {
      try {
        results.practitionerPackage = await applyMissedSessionPolicy({
          agencyId,
          clientId,
          createdByUserId: actorUserId,
          providerScheduleEventId
        });
        if (results.practitionerPackage?.action === 'FREE_REBOOK') {
          results.paymentStatus = 'free_rebook';
        } else if (results.practitionerPackage?.action === 'FORFEIT') {
          results.paymentStatus = 'forfeited';
        } else if (results.practitionerPackage?.action === 'FEE') {
          results.paymentStatus = 'fee_pending';
          results.feeCents = Number(results.practitionerPackage.feeCents || 0);
        }
      } catch (e) {
        throw e;
      }
    }

    if (!packageEntitlementId && !results.practitionerPackage?.applied) {
      let amountCents = billing?.amountCents != null ? Number(billing.amountCents) : null;
      // Use the attendance terms in effect at booking for a missed counseling service.
      if (useAttendanceFee) {
        const policy = await qaAttendancePolicy(appointment)
          || (await resolvePolicyForAppointmentContext({...appointment,clientId,policyAsOf:appointment.createdAt,payerType:'self_pay'})).policy;
        amountCents = Number(policy?.noShowFeeCents ?? policy?.lateFeeCents ?? 0);
      }
      if (amountCents > 0) {
        results.paymentStatus = 'fee_pending';
        results.feeCents = amountCents;
      } else if (useAttendanceFee) {
        results.paymentStatus = 'waived';
        results.feeCents = 0;
      }
    }
  }

  try {
    await Appointment.upsertBilling(id, {
      settlementMode: packageEntitlementId
        ? 'package'
        : (billing?.settlementMode || 'self_pay'),
      responsiblePartyType: billing?.responsiblePartyType || 'client',
      responsibleClientId: clientId || billing?.responsibleClientId || null,
      amountCents: (status === 'no_show' && useAttendanceFee && !packageEntitlementId && !results.practitionerPackage?.applied) || results.feeCents > 0
        ? results.feeCents
        : (billing?.amountCents ?? null),
      packageEntitlementId: packageEntitlementId || billing?.packageEntitlementId || null,
      paymentStatus: results.paymentStatus,
      notes: [
        billing?.notes || '',
        `settled:${status}@${new Date().toISOString()}`
      ].filter(Boolean).join(' | ').slice(0, 500)
    });
  } catch (e) {
    throw e;
  }

  return results;
}

export default { settleAppointmentOutcome };
