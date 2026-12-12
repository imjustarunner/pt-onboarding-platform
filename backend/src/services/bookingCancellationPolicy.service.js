import {clientSelfPayFunding} from './clientSelfPayFunding.service.js';
import { qaAttendancePolicy } from './qaAppointmentBilling.service.js';
import {attendanceFeeRuleMatches,attendanceFeeSpecificity,providerAttendanceFeeContext,attendanceFundingType} from './attendanceFeeRuleContext.service.js';
/**
 * Resolve and evaluate cancellation policies.
 * Hierarchy (most specific wins):
 * appointment override → package → service → business_type → tenant → affiliation (parent)
 */

import BookingCancellationPolicy from '../models/BookingCancellationPolicy.model.js';
import Appointment from '../models/Appointment.model.js';
import TenantService from '../models/TenantService.model.js';
import BookingPackage from '../models/BookingPackage.model.js';
import Agency from '../models/Agency.model.js';
import {isProBonoFunding} from '../utils/clinicalFundingPolicy.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';

const SCOPE_RANK = {
  appointment: 100,
  rate_category:70,
  payer:50,
  package: 80,
  service: 60,
  business_type: 40,
  tenant: 20,
  affiliation: 10,
  platform:0
};

function parseStartAt(startAt) {
  if (!startAt) return null;
  if (startAt instanceof Date) return startAt;
  const s = String(startAt).trim();
  const d = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d;
}

function deadlineFromStart(startAt, noticeHours) {
  const start = parseStartAt(startAt);
  if (!start) return null;
  const ms = Math.max(0, Number(noticeHours) || 0) * 60 * 60 * 1000;
  return new Date(start.getTime() - ms);
}

export async function listCandidatePolicies(agencyId, {
  parentAgencyId = null,
  businessType = null,
  tenantServiceId = null,
  bookingPackageId = null,
  appointmentPolicyId = null,
  serviceCode=null,payerType=null,providerUserId=null,modality=null,startAt=null,timeZone='America/Denver',clientId=null,policyAsOf=null
} = {}) {
  const aid = Number(agencyId || 0);
  if (!aid) return [];
  const agencyPolicies = await BookingCancellationPolicy.listForAgency(aid, { includeInactive: false, includePlatform:true });
  let affiliationPolicies = [];
  const parentId = Number(parentAgencyId || 0);
  if (parentId && parentId !== aid) {
    affiliationPolicies = (await BookingCancellationPolicy.listForAgency(parentId, { includeInactive: false }))
      .filter((p) => p.scopeLevel === 'affiliation' || p.scopeLevel === 'tenant')
      .map((p) => ({ ...p, scopeLevel: 'affiliation' }));
  }

  const all = [...agencyPolicies, ...affiliationPolicies];
  if(appointmentPolicyId&&!all.some(policy=>Number(policy.id)===Number(appointmentPolicyId))){
    const retained=await BookingCancellationPolicy.findById(appointmentPolicyId);
    if(retained&&(retained.agencyId==null||Number(retained.agencyId)===aid||(Number(retained.agencyId)===parentId&&['tenant','affiliation'].includes(retained.scopeLevel))))all.push(retained);
  }
  const placement=providerUserId&&all.some(rule=>rule.providerCategory||rule.providerLevel||rule.customerTierId)
    ?await providerAttendanceFeeContext({agencyId:aid,providerUserId,startAt,timeZone}):{};
  const funding=all.some(rule=>rule.payerType)?await attendanceFundingType({payerType,clientId,businessType}):payerType;
  const feeContext={...placement,businessType,serviceCode,payerType:funding,modality:modality==='VIRTUAL'?'TELEHEALTH':modality};
  return all.filter((p) => {
    if (appointmentPolicyId && Number(p.id) === Number(appointmentPolicyId)) return true;
    // Newly configured rules do not attach new penalties to older bookings
    // that had no policy snapshot. Explicit historical policy IDs stay valid.
    if(policyAsOf&&p.createdAt&&+parseStartAt(p.createdAt)>+parseStartAt(policyAsOf))return false;
    if(!attendanceFeeRuleMatches(p,feeContext))return false;
    if(['platform','payer','rate_category'].includes(p.scopeLevel))return true;
    if (p.scopeLevel === 'appointment') {
      return appointmentPolicyId && Number(p.id) === Number(appointmentPolicyId);
    }
    if (p.scopeLevel === 'package') {
      return bookingPackageId && Number(p.bookingPackageId) === Number(bookingPackageId);
    }
    if (p.scopeLevel === 'service') {
      return tenantServiceId && Number(p.tenantServiceId) === Number(tenantServiceId);
    }
    if (p.scopeLevel === 'business_type') {
      return businessType && String(p.businessType) === String(businessType);
    }
    if (p.scopeLevel === 'tenant' || p.scopeLevel === 'affiliation') return true;
    return false;
  });
}

export function pickWinningPolicy(candidates = [], { appointmentPolicyId = null } = {}) {
  if (appointmentPolicyId) {
    const override = candidates.find((p) => Number(p.id) === Number(appointmentPolicyId));
    if (override) return override;
  }
  let best = null;
  let bestRank = -1;
  for (const p of candidates) {
    const rank = (SCOPE_RANK[p.scopeLevel] ?? 0)+attendanceFeeSpecificity(p)/10;
    if (rank > bestRank) {
      best = p;
      bestRank = rank;
    }
  }
  return best;
}

export async function resolvePolicyForAppointmentContext({
  agencyId,
  parentAgencyId = null,
  businessType = null,
  tenantServiceId = null,
  packageEntitlementId = null,
  cancellationPolicyId = null,
  serviceCode=null,payerType=null,providerUserId=null,modality=null,startAt=null,timeZone='America/Denver',clientId=null,policyAsOf=null
} = {}) {
  let bookingPackageId = null;
  let catalogPackage = null;
  let purchasedTerms = null;
  if (packageEntitlementId) {
    try {
      const ent = await BookingPackage.findEntitlementById(packageEntitlementId, agencyId);
      bookingPackageId = ent?.packageId || null;
      purchasedTerms = ent?.pricingSnapshot?.policies || null;
      if (bookingPackageId) catalogPackage = await BookingPackage.findById(bookingPackageId, agencyId);
      if (!businessType && ent?.businessType) businessType = ent.businessType;
    } catch (error) { throw error; }
  }
  if (!businessType && tenantServiceId) {
    const svc = await TenantService.findById(tenantServiceId, agencyId);
    businessType = svc?.businessType || null;
    if (!cancellationPolicyId && svc?.cancellationPolicyId) {
      cancellationPolicyId = svc.cancellationPolicyId;
    }
  }

  const candidates = await listCandidatePolicies(agencyId, {
    parentAgencyId,
    businessType,
    tenantServiceId,
    bookingPackageId,
    appointmentPolicyId: cancellationPolicyId
    ,serviceCode,payerType,providerUserId,modality,startAt,timeZone,clientId,policyAsOf
  });
  let policy = pickWinningPolicy(candidates, { appointmentPolicyId: cancellationPolicyId });
  const terms = purchasedTerms || catalogPackage?.policies;
  if (terms && (!policy || (!cancellationPolicyId && (SCOPE_RANK[policy.scopeLevel] || 0) < SCOPE_RANK.package))) {
    const fee = Number(terms.missedFeeCents || 0);
    const action = (v) => ['release', 'free_rebook'].includes(v) ? 'release' : v === 'fee' ? (fee > 0 ? 'release' : 'review') : v === 'review' ? 'review' : 'forfeit';
    policy = { id: null, name: `${catalogPackage?.name||'Purchased'} package policy`, scopeLevel: 'package',
      noticeHours: Number(terms.cancellationNoticeHours ?? 24), lateFeeCents: terms.lateCancelPolicy === 'fee' ? fee : 0,
      noShowFeeCents: terms.noShowPolicy === 'fee' ? fee : 0,
      latePackageAction: action(terms.lateCancelPolicy), noShowPackageAction: action(terms.noShowPolicy),
      complimentaryCancelsPerPeriod: 0, periodDays: 90, allowClientCancel: true, requireReason: true };
  }
  return { policy, candidates, bookingPackageId, businessType };
}

export async function evaluateCancel({
  appointmentId = null,
  appointment = null,
  actorRole = 'staff',
  clientId = null,
  waive = false,
  now = new Date(),
  plannedComplimentaryCancels = 0
} = {}) {
  const appt = appointment || (appointmentId ? await Appointment.findById(appointmentId) : null);
  if (!appt) throw Object.assign(new Error('Appointment not found'), { status: 404 });
  if (!(now instanceof Date) || !Number.isFinite(+now)) throw Object.assign(new Error('A valid cancellation time is required.'),{status:400});

  // School care uses attendance review, regardless of payer or old fee snapshots.
  if ((await resolveAppointmentServiceSetting(appt)).isSchool) {
    const deadline=deadlineFromStart(appt.startAt,24),withinNotice=!deadline||now<=deadline;
    return {appointmentId:appt.id,policy:{id:null,name:'School session attendance',noticeHours:24,lateFeeCents:0,noShowFeeCents:0,noShowPackageAction:'release',allowClientCancel:true,requireReason:true},
      policySource:'school_attendance',cancelDeadlineAt:deadline?.toISOString()||null,withinNotice,isLate:!withinNotice,
      allowed:true,blockReason:null,recommendedFeeCents:0,recommendedPackageAction:'release',usedComplimentary:false,requireReason:true,
      statusSuggestion:'canceled_by_guardian'};
  }

  const { policy } = await resolvePolicyForAppointmentContext({
    agencyId: appt.agencyId,
    parentAgencyId: appt.parentAgencyId,
    businessType: appt.businessType,
    tenantServiceId: appt.tenantServiceId,
    packageEntitlementId: appt.packageEntitlementId,
    cancellationPolicyId: appt.cancellationPolicyId
    ,serviceCode:appt.serviceCode,providerUserId:appt.providerUserId,modality:appt.modality,startAt:appt.startAt,timeZone:appt.sourceTimezone||'America/Denver',clientId,policyAsOf:appt.createdAt||null,
    payerType:String(appt.billing?.settlementMode||appt.settlementMode||'').startsWith('self_pay')?'self_pay':appt.businessType==='tutoring'?'self_pay':null
  });

  const retained = await qaAttendancePolicy(appt);
  const effective = retained || policy || {
    id: null,
    name: 'Default (no policy configured)',
    noticeHours: 24,
    lateFeeCents: 0,
    latePackageAction: 'release',
    complimentaryCancelsPerPeriod: 0,
    periodDays: 90,
    allowClientCancel: true,
    requireReason: false,
    scopeLevel: 'tenant'
  };

  const start = parseStartAt(appt.startAt);
  const deadline = deadlineFromStart(appt.startAt, effective.noticeHours);
  if (!(now instanceof Date) || !Number.isFinite(+now)) throw Object.assign(new Error('A valid cancellation time is required.'), { status:400 });
  const withinNotice = !deadline || now.getTime() <= deadline.getTime();
  const isClient = String(actorRole || '').toLowerCase().includes('client')
    || String(actorRole || '').toLowerCase() === 'guardian';

  if (isClient && !effective.allowClientCancel) {
    return {
      appointmentId: appt.id,
      policy: effective,
    policySource: retained ? 'booking_snapshot' : policy ? 'configured_policy' : 'none',
      cancelDeadlineAt: deadline ? deadline.toISOString() : null,
      withinNotice,
      isLate: !withinNotice,
      allowed: false,
      blockReason: 'Client self-cancel is not allowed by policy.',
      recommendedFeeCents: 0,
      recommendedPackageAction: 'release',
      usedComplimentary: false,
      requireReason: !!effective.requireReason
    };
  }

  let recommendedFeeCents = withinNotice ? 0 : Number(effective.lateFeeCents || 0);
  let recommendedPackageAction = withinNotice
    ? 'release'
    : String(effective.latePackageAction || 'forfeit');
  let usedComplimentary = false;

  if (!withinNotice && effective.complimentaryCancelsPerPeriod > 0 && clientId) {
    const used = await BookingCancellationPolicy.countComplimentaryUsed({
      agencyId: appt.agencyId,
      clientId,
      periodDays: effective.periodDays
    });
    if (used + Math.max(0, Number(plannedComplimentaryCancels) || 0) < effective.complimentaryCancelsPerPeriod) {
      recommendedFeeCents = 0;
      recommendedPackageAction = 'release';
      usedComplimentary = true;
    }
  }

  if (waive) {
    recommendedFeeCents = 0;
    if (recommendedPackageAction === 'forfeit') recommendedPackageAction = 'release';
  }

  const proBono=isProBonoFunding({serviceCode:appt.serviceCode,billing:appt.billing})
    ||isProBonoFunding({serviceCode:appt.serviceCode,billing:await Appointment.getBilling(appt.id)})
    || ((appt.clinicalSessionId || ['mental_health','healthcare'].includes(appt.businessType)) && appt.startAt &&
      (await clientSelfPayFunding(appt.agencyId,clientId,appt.startAt)).proBono);
  if(proBono){recommendedFeeCents=0;recommendedPackageAction='release';}

  return {
    appointmentId: appt.id,
    policy: effective,
    policySource: retained ? 'booking_snapshot' : policy ? 'configured_policy' : 'none',
    cancelDeadlineAt: deadline ? deadline.toISOString() : null,
    startAt: start ? start.toISOString() : null,
    withinNotice,
    isLate: !withinNotice,
    allowed: true,
    blockReason: null,
    recommendedFeeCents,
    recommendedPackageAction,
    fundingDisposition:proBono?'pro_bono':null,
    usedComplimentary,
    requireReason: !!effective.requireReason,
    statusSuggestion: withinNotice
      ? (isClient ? 'canceled_by_client' : 'canceled_by_provider')
      : 'late_canceled'
  };
}

export async function ensureDefaultTenantPolicy(agencyId, createdByUserId = null) {
  const aid = Number(agencyId || 0);
  if (!aid) return null;
  const existing = await BookingCancellationPolicy.listForAgency(aid, { includeInactive: false });
  if (existing.some((p) => p.scopeLevel === 'tenant')) return existing.find((p) => p.scopeLevel === 'tenant');
  const platform=await BookingCancellationPolicy.listForAgency(null,{includeInactive:false});
  if(platform.length)return null;
  const agency = await Agency.findById(aid).catch(() => null);
  return BookingCancellationPolicy.create(aid, {
    name: `${agency?.name || 'Tenant'} default cancellation`,
    scopeLevel: 'tenant',
    noticeHours: 24,
    lateFeeCents: 0,
    latePackageAction: 'forfeit',
    complimentaryCancelsPerPeriod: 0,
    allowClientCancel: true,
    requireReason: true
  }, createdByUserId);
}
