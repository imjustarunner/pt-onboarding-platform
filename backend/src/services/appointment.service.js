import {readClientInsurance} from './clientInsurance.service.js';
import {hasMedicaidCoverage} from '../utils/insurancePaymentPolicy.js';
import {clientSelfPayFunding} from './clientSelfPayFunding.service.js';
import {effectiveClientRates} from './familyLedger/serviceRates.js';
import {getAppointmentRecurrence} from './appointmentRecurrence.service.js';
import { bookingNoticePreferenceFacts } from '../utils/recurringBookingNotice.js';
import {resolveTutoringBookingContext} from './tutoringBookingContext.service.js';
import {validateExternalMeeting} from './appointmentExternalMeeting.service.js';
import { readClientServiceContext, filterBookingServicesForClient, assertAppointmentServiceContext } from './clientServiceContext.service.js';
import {requireTestingEligibility} from './testingEligibility.service.js';
import { normalizeCustomSessionReminders, readAppointmentNotificationRules, saveAppointmentNotificationRules, validateCustomReminderChannels } from './appointmentNotificationCustomization.service.js';
import { recordQaAttendanceTerms, syncQaAppointmentBalance, requireQaOutcomeElapsed } from './qaAppointmentBilling.service.js';
import { requireClientSessionBooking } from './clientSessionBookingRollout.service.js';
import {assertTutoringStudentWindow} from './tutoringStudentConflict.service.js';
import { withClientSchedulingLock } from './clientSchedulingGuard.service.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';
import { assertAppointmentWindowAvailable, withAppointmentWindow } from './appointmentConflict.service.js';
import { requireStaffCareEligibility } from './staffCareEligibility.service.js';
import {assertPackageProviderBinding,assertPackageExpiration} from './bookingPackagePricing.js';
import { getAgencySelfPayOnly, resolveSelfPayQuote } from './selfPayRates.service.js';
import {isProBonoFunding,isProBonoServiceCode,proBonoClientBilling} from '../utils/clinicalFundingPolicy.js';
import {reconcileClinicalAfterHours,savedOfficeBookingTimezone} from './clinicalAfterHours.service.js';
import pool from '../config/database.js';
import { appointmentHasStarted, appointmentVideoRoomMode, assertNluVideoSelection } from '../utils/appointmentVideoPolicy.js';
import { nluTutoringVideoChoice } from './nluTutoringVideoChoice.service.js';
import { clientScheduleInstantToUtcMysql } from '../utils/zonedWallTime.util.js';
import AgencyServiceLocation from '../models/AgencyServiceLocation.model.js';
import { ensureAppointmentClinicalLink, assertAppointmentClients } from './appointmentClinicalLink.service.js';
import { assertClientServiceSchedulingActive } from './clientServiceSchedulingGuard.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import User from '../models/User.model.js';
import { validateSchedulingSelection } from './schedulingTaxonomy.service.js';
import Appointment from '../models/Appointment.model.js';
import TenantService from '../models/TenantService.model.js';
import StaffServiceAssignment from '../models/StaffServiceAssignment.model.js';
import AgencyBusinessType from '../models/AgencyBusinessType.model.js';
import BookingPackage from '../models/BookingPackage.model.js';
import {
  resolvePolicyForAppointmentContext,
  evaluateCancel
} from './bookingCancellationPolicy.service.js';
import BookingCancellationPolicy from '../models/BookingCancellationPolicy.model.js';
import {
  cancelPendingReminders,
  listReminders,
  listCommunications
} from './appointmentReminder.service.js';
import { scheduleSessionNotifications } from './sessionNotification.service.js';
import { settleAppointmentOutcome } from './appointmentSettlement.service.js';
import { DEFAULT_SCHEDULE_TZ } from '../utils/zonedWallTime.util.js';

/** Store appointment instants as UTC MySQL DATETIME. */
function toMysqlDateTime(v, timeZone = DEFAULT_SCHEDULE_TZ) {
  return clientScheduleInstantToUtcMysql(v, timeZone);
}

function participantModeFromList(participants = []) {
  const clients = (participants || []).filter((p) => {
    const role = String(p.role || 'client').toLowerCase();
    return role === 'client' || role === 'student';
  });
  return clients.length > 1 ? 'multi' : 'individual';
}

const isTutoringCatalogService = service => ['tutoring', 'learning'].includes(service?.businessType);

async function providerOffersTutoringForBooking(agencyId, providerId, service) {
  if (!isTutoringCatalogService(service) || !service.isStaffBookable) return false;
  const [{ resolveEffectivePracticeCategories }, { assignmentServicesForProviders }] = await Promise.all([
    import('./practiceCategories.service.js'), import('./providerServiceOfferings.service.js')
  ]);
  const [practice, offerings] = await Promise.all([
    resolveEffectivePracticeCategories(agencyId, providerId), assignmentServicesForProviders(agencyId, [providerId])
  ]);
  return practice.categories.includes('tutoring') && offerings.get(Number(providerId))?.includes('tutoring') === true;
}

export async function resolveBookingOptions({
  agencyId,
  serviceId = null,
  providerId = null,
  clientId = null,
  sessionOnly = false
} = {}) {
  const aid = Number(agencyId || 0);
  if (!aid) throw Object.assign(new Error('agencyId is required'), { status: 400 });

  const businessTypes = await AgencyBusinessType.listForAgency(aid);
  const enabledTypes = new Set(
    businessTypes.filter((t) => t.isEnabled).map((t) => t.businessType)
  );
  let services = await TenantService.listForAgency(aid, { includeInactive: false });
  const staffBookable = services.filter((s) => s.isStaffBookable);
  services = staffBookable.filter((s) => !enabledTypes.size || enabledTypes.has(s.businessType));
  // Soft fallback: if business-type filter wipes the catalog, still offer staff-bookable services.
  if (!services.length && staffBookable.length) services = staffBookable;

  if (providerId) {
    const allowed = new Set(await StaffServiceAssignment.listServiceIdsForUser(aid, providerId));
    // If staff has no assignments yet, keep all staff-bookable services (soft onboarding).
    if (allowed.size) services = services.filter(s => allowed.has(s.id) || (sessionOnly && isTutoringCatalogService(s)));
  }
  if (serviceId) {
    services = services.filter((s) => Number(s.id) === Number(serviceId));
  }

  const sessionCategory = { mental_health: 'mental_health', healthcare: 'mental_health', tutoring: 'tutoring',
    learning: 'tutoring', coaching: 'coaching', consulting: 'consulting' };
  let clientSessionCategories = null;
  let clientBookingIssue = null;
  if (sessionOnly) {
    services = services.filter(service => sessionCategory[service.businessType] && !isStaffTimeCode(service.serviceCode));
    if (providerId) {
      const [{ resolveEffectivePracticeCategories }, { assignmentServicesForProviders }] = await Promise.all([
        import('./practiceCategories.service.js'), import('./providerServiceOfferings.service.js')
      ]);
      const [practice, offerings] = await Promise.all([
        resolveEffectivePracticeCategories(aid, providerId), assignmentServicesForProviders(aid, [providerId])
      ]);
      const enabled = offerings.get(Number(providerId)) || [];
      services = services.filter(service => {
        const category = sessionCategory[service.businessType];
        return practice.categories.includes(category) && (category !== 'tutoring' || enabled.includes('tutoring'))
          && (category !== 'mental_health' || enabled.includes('counseling'));
      });
    }
    if (clientId) {
      const context = await readClientServiceContext({ agencyId: aid, clientId, providerId });
      const categories = { counseling: 'mental_health', tutoring: 'tutoring', coaching: 'coaching', consultation: 'consulting' };
      clientSessionCategories = context.serviceKinds.map(kind => categories[kind]).filter(Boolean);
      if (!clientSessionCategories.length) {
        const agencyContext = providerId && context.explicit
          ? await readClientServiceContext({ agencyId: aid, clientId }) : context;
        clientBookingIssue = agencyContext.serviceKinds.length
          ? 'The client has an active service with a different provider. Review the assigned provider under Client Assignments.'
          : 'The client has no active bookable service in this agency. Review Client Assignments.';
      }
    }
  }
  services = await filterBookingServicesForClient(services, { agencyId: aid, clientId, providerId });

  let providers = [];
  if (serviceId) {
    providers = await StaffServiceAssignment.listForService(aid, serviceId);
  }

  let packagePreview = null;
  const cid = clientId ? Number(clientId) : null;
  if (cid) {
    try {
      let entitlements = await BookingPackage.listEntitlementsForClient(aid, cid, { status: 'ACTIVE' });
      if (serviceId) {
        const svc = services.find((s) => Number(s.id) === Number(serviceId))
          || await TenantService.findById(serviceId, aid);
        entitlements = entitlements.filter((e) => {
          if (e.learningProgramClassId || (svc?.businessType && e.businessType !== svc.businessType)) return false;
          const allowed = e.allowedTenantServiceIds;
          if (Array.isArray(allowed) && allowed.length) {
            return allowed.map(Number).includes(Number(serviceId));
          }
          return true;
        });
      }
      packagePreview = {
        entitlements: entitlements.map((e) => ({
          id: e.id,
          packageId: e.packageId,
          packageName: e.packageName,
          businessType: e.businessType,
          sessionsRemaining: e.sessionsRemaining,
          sessionsReserved: e.sessionsReserved,
          consumeOn: e.consumeOn
        }))
      };
    } catch {
      packagePreview = { entitlements: [] };
    }
  }

  return {
    agencyId: aid,
    businessTypes: businessTypes.filter((t) => t.isEnabled),
    services,
    providers,
    clientId: cid,
    packagePreview,
    ...(sessionOnly ? { sessionOnly: true, clientSessionCategories, clientBookingIssue } : {})
  };
}

function isStaffTimeCode(value) {
  return /^(ADMIN(?:ISTRATIVE)?(?: TIME)?|INDIRECT (TIME|HOURS)|.*MEETING)$/.test(String(value || '').trim().toUpperCase().replace(/[-_]+/g, ' '));
}

function assertAudioOnlySetting(modality, placeOfService) {
  if (!['TELEHEALTH', 'VIRTUAL'].includes(String(modality).toUpperCase()) || !['02', '10'].includes(String(placeOfService).padStart(2, '0'))) {
    throw Object.assign(new Error('Choose whether the client will be at home or away from home for the phone session.'), { status: 400 });
  }
}

export async function getAppointmentBundle(appointmentId, { includeTimeline = true } = {}) {
  const appt = await Appointment.findById(appointmentId);
  if (!appt) return null;
  const [participants, billing] = await Promise.all([
    Appointment.listParticipants(appt.id),
    Appointment.getBilling(appt.id)
  ]);
  let reminders = [];
  let communications = [];
  if (includeTimeline) {
    try {
      [reminders, communications] = await Promise.all([
        listReminders(appt.id),
        listCommunications(appt.id)
      ]);
    } catch {
      reminders = [];
      communications = [];
    }
  }
  const noShowReview=appt.status==='no_show_pending'?await (await import('./appointmentNoShowReview.service.js')).getAppointmentNoShowReview(appt.id):null;
  const { resolveAppointmentPresentation } = await import('./appointmentPresentation.service.js');
  const outcome = await resolveAppointmentPresentation(appt);
  return { ...appt, ...outcome, ...await getAppointmentRecurrence(appt), makeupLinks:await (await import('./tutoringMakeup.service.js')).tutoringMakeupDetails(appt), noShowReview, customReminders: appt.notificationMode === 'customizable' ? await readAppointmentNotificationRules(appt.id, appt.agencyId) : [], serviceSetting: await resolveAppointmentServiceSetting(appt), participants, billing, reminders, communications };
}

export async function createAppointment(input) {
  const {assertNoShowUsesSignedWorkflow}=await import('../utils/appointmentOutcomeGuard.js');
  assertNoShowUsesSignedWorkflow(null,input.status);
  return withClientSchedulingLock((input.participants || []).map(p => p.clientId || p.client_id), () => createLockedAppointment(input));
}
async function createLockedAppointment({
  agencyId,
  parentAgencyId = null,
  tenantServiceId = null,
  providerUserId = null,
  startAt,
  endAt,
  modality = null,
  officeLocationId = null,
  roomId = null,
  status = 'scheduled',
  officeEventId = null,
  officeBookingRequestId = null,
  providerScheduleEventId = null,
  clinicalSessionId = null,
  packageEntitlementId = null,
  source = 'staff_grid',
  title = null,
  notes = null,
  othersPresentNames = null,
  audioOnly = false,
  videoRoomMode = 'unique_session',
  externalMeetingUrl = null,
  includeGoogleDialIn = false,
  notificationMode = 'default',
  customReminders = [],
  createdByUserId = null,
  participants = [],
  billing = null,
  learningSubjectKey = null,
  makeupForAppointmentId = null,
  serviceCode = null,
  addonServiceCodes = [],
  ensureContext = true,
  timeZone = DEFAULT_SCHEDULE_TZ,
  serviceLocationId = null,
  replacementOfferId = null,
  resumeReplacementAppointmentId = null,
  deferScheduleNotice = false,
  acknowledgedGroupSupervision = [],
  acknowledgedTimeConflicts = [],
  sendBookingNotice = true
} = {}) {
  const aid = Number(agencyId || 0);
  if (!aid) throw Object.assign(new Error('agencyId is required'), { status: 400 });
  if (officeEventId) timeZone = await savedOfficeBookingTimezone(officeEventId, aid);
  const start = toMysqlDateTime(startAt, timeZone);
  const end = toMysqlDateTime(endAt, timeZone);
  if (!start || !end) throw Object.assign(new Error('startAt and endAt are required'), { status: 400 });
  if (start >= end) throw Object.assign(new Error('endAt must be after startAt'), { status: 400 });

  if (typeof includeGoogleDialIn !== 'boolean') throw Object.assign(new Error('Choose whether Google Meet phone instructions should be included.'), { status: 400 });
  if (typeof audioOnly !== 'boolean') throw Object.assign(new Error('Choose a valid session type.'), { status: 400 });
  if (audioOnly) {
    videoRoomMode = 'none';
    externalMeetingUrl = null;
  }
  if (appointmentHasStarted(start)) notificationMode = 'off';
  if (appointmentHasStarted(end)) {
    videoRoomMode = 'none';
    externalMeetingUrl = null;
  }
  if (videoRoomMode === 'none') includeGoogleDialIn = false;
  customReminders = notificationMode === 'off' ? [] : normalizeCustomSessionReminders(customReminders);
  if (customReminders.length) notificationMode = 'customizable';
  await validateCustomReminderChannels(aid, customReminders);
  let resuming = null;
  if (resumeReplacementAppointmentId) {
    resuming = await Appointment.findById(resumeReplacementAppointmentId);
    if (!replacementOfferId || !deferScheduleNotice || source !== `replacement_offer:${replacementOfferId}`
      || !resuming || resuming.source !== source || resuming.status !== 'scheduled'
      || Number(resuming.agencyId) !== aid || Number(resuming.providerUserId) !== Number(providerUserId)
      || toMysqlDateTime(resuming.startAt,'UTC') !== start || toMysqlDateTime(resuming.endAt,'UTC') !== end
      || resuming.modality !== modality || Number(resuming.roomId || 0) !== Number(roomId || 0)
      || Number(resuming.packageEntitlementId || 0) !== Number(packageEntitlementId || 0)) {
      throw Object.assign(new Error('This replacement booking changed. Review the existing appointment before retrying.'), {status:409});
    }
  }

  const selfPayOnly = await getAgencySelfPayOnly(aid);
  let businessType = null;
  let service = null;
  if (!tenantServiceId && serviceCode) {
    const matching = (await TenantService.listForAgency(aid)).filter(s => s.serviceCode === serviceCode);
    if (matching.length === 1) tenantServiceId = matching[0].id;
  }
  if (resuming && Number(resuming.tenantServiceId || 0) !== Number(tenantServiceId || 0)) {
    throw Object.assign(new Error('This replacement service changed. Review the existing appointment before retrying.'),{status:409});
  }
  if (tenantServiceId) {
    service = await TenantService.findById(tenantServiceId, aid);
    if (!service || !service.isActive) {
      throw Object.assign(new Error('tenantServiceId not found'), { status: 400 });
    }
    businessType = service.businessType;
    if (providerUserId) {
      const allowed = await StaffServiceAssignment.listServiceIdsForUser(aid, providerUserId);
      if (allowed.length && !allowed.includes(Number(tenantServiceId))
          && !await providerOffersTutoringForBooking(aid, providerUserId, service)) {
        throw Object.assign(new Error('Provider is not assigned to this service'), { status: 400 });
      }
    }
  }

  const bookingClients = await assertAppointmentClients(aid, participants, { providerUserId, serviceLocationId });
  const clinicalVideoBooking = bookingClients.length > 0 && !audioOnly && !appointmentHasStarted(end)
    && (['mental_health', 'healthcare'].includes(businessType)
      || (!businessType && serviceCode !== 'TUTORING' && bookingClients.some(client => ['clinical', 'school', 'both'].includes(client.client_type))));
  const nluVideoChoice = await nluTutoringVideoChoice({agencyId:aid,businessType});
  assertNluVideoSelection({nluVideoChoice, modality:modality || service?.modality, videoRoomMode, audioOnly, endAt:end});
  videoRoomMode = appointmentVideoRoomMode({ modality: modality || service?.modality, businessType, videoRoomMode, clinicalBooking: clinicalVideoBooking, nluVideoChoice });
  if (videoRoomMode === 'google_meet') {
    includeGoogleDialIn = true;
    externalMeetingUrl = null;
  }
  externalMeetingUrl = await validateExternalMeeting({ agencyId, providerUserId, videoRoomMode, externalMeetingUrl, modality: modality || service?.modality });
  for (const client of bookingClients) await assertClientServiceSchedulingActive({ agencyId:aid, providerUserId,
    clientId:client.id, businessType:businessType || (['learning','tutoring'].includes(client.client_type)?'learning':null), source, providerScheduleEventId,officeEventId });
  if (!businessType || ['mental_health', 'healthcare'].includes(businessType)) {
    await requireClientSessionBooking(aid, providerUserId, undefined, { actorUserId: createdByUserId });
  }
  let actualPlaceOfService=null;
  if (serviceLocationId) {
    const location = await AgencyServiceLocation.findById(serviceLocationId);
    if (!location || Number(location.agency_id) !== aid) {
      throw Object.assign(new Error('Service location does not belong to this agency'), { status: 403 });
    }
    actualPlaceOfService=location.place_of_service||null;
  }
  if (audioOnly) assertAudioOnlySetting(modality, actualPlaceOfService);
  serviceCode = serviceCode || service?.serviceCode || null;
  if (bookingClients.length && isStaffTimeCode(serviceCode)) {
    throw Object.assign(new Error('Choose a client service. Staff time is scheduled separately.'), { status: 400 });
  }
  await assertAppointmentServiceContext({ agencyId: aid, providerId: providerUserId, clientIds: bookingClients.map(client => client.id),
    service, settlementMode:billing?.settlementMode, businessType: businessType || (serviceCode === 'TUTORING' ? 'tutoring' : 'mental_health'), serviceCode, addonServiceCodes });
  let learningContext=null;
  if(learningSubjectKey!=null){
    if(businessType!=='tutoring'||serviceCode!=='TUTORING'||bookingClients.length!==1)throw Object.assign(new Error('Select an individual tutoring service before choosing an academic subject.'),{status:400});
    learningContext=await resolveTutoringBookingContext({agencyId:aid,providerId:providerUserId,clientId:bookingClients[0].id,key:learningSubjectKey});
    title=`${learningContext.subjectLabel} tutoring`;
  }
  if (makeupForAppointmentId != null) {
    if (businessType!=='tutoring' || bookingClients.length!==1) throw Object.assign(new Error('Choose an individual tutoring service for a makeup.'),{status:400});
    learningContext=await (await import('./tutoringMakeup.service.js')).tutoringMakeupContext({makeupForAppointmentId,agencyId:aid,clientId:bookingClients[0].id,learningContext});
  }
  const clinicalBooking = !packageEntitlementId && (['mental_health', 'healthcare'].includes(businessType)
    || (!businessType && bookingClients.some((client) => ['clinical', 'school'].includes(client.client_type))));
  const clinicalClients = ['mental_health','healthcare'].includes(businessType) || clinicalBooking ? bookingClients.filter(c=>c.id) : [];
  const funding = await Promise.all(clinicalClients.map(c=>clientSelfPayFunding(aid,c.id,start)));
  const explicitProBono=isProBonoFunding({serviceCode,billing});
  if (!explicitProBono && funding.some(f=>f.proBono) && !funding.every(f=>f.proBono))
    throw Object.assign(new Error('These clients have different funding terms. Review their individual billing arrangements before booking together.'),{status:409});
  const proBono=explicitProBono || funding.some(f=>f.proBono);
  let clientSelfPay=false;
  if(clinicalClients.length===1){
    const [[profile]]=await pool.execute('SELECT coverage_mode FROM client_billing_readiness WHERE agency_id=? AND client_id=?',[aid,clinicalClients[0].id]);
    const chartSelfPay = Number(clinicalClients[0].agency_id) === aid && /^(?:self[ _-]?pay|cash|private[ _-]?pay)$/i.test(String(clinicalClients[0].primary_insurer_name || '').trim());
    clientSelfPay = profile?.coverage_mode === 'self_pay' || ((!profile?.coverage_mode || profile.coverage_mode === 'unknown') && chartSelfPay);
    if(clientSelfPay && !proBono){
      const insurance=await readClientInsurance(clinicalClients[0].id,aid);
      if(hasMedicaidCoverage(insurance)||insurance?.primary?.memberId||insurance?.secondary?.memberId)
        throw Object.assign(new Error('Recorded coverage conflicts with the self-pay setting. Review client billing before booking.'),{status:409});
    }
  }
  if (businessType === 'tutoring' && billing?.amountCents != null
      && (!Number.isSafeInteger(billing.amountCents) || billing.amountCents < 0 || billing.amountCents > 2147483647))
    throw Object.assign(new Error('The tutoring session price must be a nonnegative whole number of cents.'), {status:400});
  if (businessType === 'tutoring' && packageEntitlementId && billing?.amountCents != null)
    throw Object.assign(new Error('Choose either a package credit or a custom session price.'), {status:400});
  if(proBono&&packageEntitlementId)throw Object.assign(new Error('A pro bono service must not consume a client-paid package. Rebook it without the package.'),{status:409});
  if (clinicalBooking && !selfPayOnly && !serviceCode) throw Object.assign(new Error('A service code is required for a clinical session'), { status: 400 });
  if (providerUserId) {
    const memberships = await User.getAgencies(providerUserId);
    if (!memberships.some((a) => Number(a.id) === aid)) throw Object.assign(new Error('Provider is not assigned to this agency'), { status: 403 });
    if(['tutoring','learning'].includes(businessType))await requireStaffCareEligibility(providerUserId,aid,undefined,{serviceType:'tutoring'});
    else if (clinicalBooking || ['mental_health', 'healthcare'].includes(businessType)) await requireStaffCareEligibility(providerUserId, aid);
    if (clinicalBooking && !selfPayOnly&&!isProBonoServiceCode(serviceCode)) {
      const provider = await User.findById(providerUserId);
      await validateSchedulingSelection({ agencyId: aid, providerId: providerUserId, userRole: provider.role, providerCredentialText: provider.credential,
        actorUserId:createdByUserId,tenantServiceId,
        appointmentTypeCode: 'SESSION', serviceCode, modality, scheduledStartAt: start, scheduledEndAt: end });
    }
  }
  if(providerUserId)for(const client of bookingClients)await requireTestingEligibility({agencyId:aid,userId:providerUserId,serviceCodes:[serviceCode,...(addonServiceCodes||[])],clientId:client.id||client.client_id,serviceDate:start});
  if(clinicalBooking&&providerUserId){const resolved=await reconcileClinicalAfterHours({agencyId:aid,providerUserId,primaryCode:serviceCode,startAt:start,timeZone,modality:modality||service?.modality,placeOfService:actualPlaceOfService,addonServiceCodes,billing:proBono?proBonoClientBilling(billing):billing});addonServiceCodes=resolved.addonServiceCodes;}
  if (packageEntitlementId) {
    const entitlement = await BookingPackage.findEntitlementById(packageEntitlementId, aid);
    if (entitlement?.learningProgramClassId || (entitlement?.businessType && entitlement.businessType!==businessType)) {
      throw Object.assign(new Error('Choose a package for this appointment service. Class credits are applied in program registration.'), {status:409});
    }
    assertPackageProviderBinding(entitlement?.pricingSnapshot,{providerUserId,tenantServiceId,startAt:start,endAt:end,modality,participantMode:participantModeFromList(participants)});
    assertPackageExpiration(entitlement?.pricingSnapshot,entitlement?.activatedAt,start);
    const clientIds = participants.map((p) => Number(p.clientId || p.client_id));
    if (!entitlement || !clientIds.includes(Number(entitlement.clientId)) || entitlement.status !== 'ACTIVE') {
      throw Object.assign(new Error('Select an active package belonging to a participant in this agency'), { status: 400 });
    }
    if (!resuming && Number(entitlement.sessionsRemaining) < 1) throw Object.assign(new Error('No sessions remaining on package'), { status: 409 });
    if (service && (service.packageEligible === false || (entitlement.businessType && entitlement.businessType !== businessType)
      || (entitlement.allowedTenantServiceIds?.length && !entitlement.allowedTenantServiceIds.map(Number).includes(Number(tenantServiceId))))) {
      throw Object.assign(new Error('Package does not cover this service'), { status: 400 });
    }
  }
  const mode = participantModeFromList(participants);
  if (service && mode === 'multi' && !service.allowsGroup) {
    throw Object.assign(new Error('Selected service does not allow group/multi participants'), { status: 400 });
  }
  if (service && mode === 'individual' && !service.allowsIndividual) {
    throw Object.assign(new Error('Selected service does not allow individual sessions'), { status: 400 });
  }

  let cancellationPolicyId = service?.cancellationPolicyId || null;
  let bookedAttendancePolicy = null;
  let cancelDeadlineAt = null;
  try {
    const resolved = await resolvePolicyForAppointmentContext({
      agencyId: aid,
      parentAgencyId,
      businessType,
      tenantServiceId,
      packageEntitlementId,
      cancellationPolicyId,clientId:participants?.[0]?.clientId||null,serviceCode:serviceCode || service?.serviceCode,providerUserId,modality:modality||service?.modality,startAt:start,timeZone:timeZone||'America/Denver',payerType:selfPayOnly||businessType==='tutoring'||String(billing?.settlementMode||service?.billingMethod||'').startsWith('self_pay')?'self_pay':'insurance'
    });
    bookedAttendancePolicy = resolved.policy;
    if (resolved.policy?.id) cancellationPolicyId = resolved.policy.id;
    const noticeHours = Number(resolved.policy?.noticeHours ?? 24);
    const startDate = new Date(String(start).includes('T') ? start : String(start).replace(' ', 'T'));
    if (!Number.isNaN(startDate.getTime())) {
      cancelDeadlineAt = toMysqlDateTime(new Date(startDate.getTime() - noticeHours * 3600 * 1000));
    }
  } catch {
    /* defaults ok */
  }

  const settlementMode = proBono?'pro_bono':packageEntitlementId ? 'package' : (selfPayOnly || clientSelfPay) ? 'self_pay_only' : (billing?.settlementMode || service?.billingMethod || 'self_pay');
  let selfPayQuote = !packageEntitlementId && ['self_pay', 'self_pay_only'].includes(settlementMode)
    ? await resolveSelfPayQuote({ agencyId: aid, providerId: providerUserId, service,
      modality: modality || service?.modality, durationMinutes: (new Date(end.replace(' ', 'T') + 'Z') - new Date(start.replace(' ', 'T') + 'Z')) / 60000,
      learningFormat: businessType === 'tutoring' ? (['VIRTUAL','TELEHEALTH'].includes(String(modality||service?.modality).toUpperCase()) ? 'virtual' : 'in-person') : undefined }) : null;
  if (!proBono && !packageEntitlementId && clinicalClients.length===1 && ['self_pay','self_pay_only'].includes(settlementMode)) {
    const rates=await effectiveClientRates(aid,clinicalClients[0].id);
    const rate=rates.find(r=>r.serviceCode===serviceCode);
    const providerQuote = ['provider','legacy_provider','category','credential'].includes(selfPayQuote?.source) && (!service?.serviceCode || service.serviceCode === serviceCode);
    if (rate?.amountCents > 0 && (rate.rateSource !== 'Practice fee schedule' || !providerQuote)) {
      const minutes=(new Date(end.replace(' ','T')+'Z')-new Date(start.replace(' ','T')+'Z'))/60000;
      const amountCents=rate.priceBasis==='hour'?Math.round(rate.amountCents*minutes/60):
        rate.priceBasis==='visit'?rate.amountCents:null;
      selfPayQuote={amountCents,rateCents:rate.amountCents,rateUnit:rate.priceBasis,source:rate.rateSource};
    } else if (clientSelfPay && !(rate?.amountCents > 0) && !providerQuote) {
      selfPayQuote = {amountCents:null, source:'unset'};
    }
  }
  await assertTutoringStudentWindow(pool,{businessType,clientIds:bookingClients.map(c=>c.id),startAt:start,endAt:end,appointmentId:resuming?.id||null});
  const appt = resuming || await Appointment.create({
    replacementOfferId,
    acknowledgedGroupSupervision,
    acknowledgedTimeConflicts,
    agencyId: aid,
    parentAgencyId,
    businessType,
    tenantServiceId: tenantServiceId || null,
    providerUserId: providerUserId || null,
    startAt: start,
    endAt: end,
    modality: modality || service?.modality || null,
    officeLocationId,
    roomId,
    status,
    participantMode: mode,
    officeEventId,
    officeBookingRequestId: officeBookingRequestId || null,
    providerScheduleEventId,
    clinicalSessionId,
    packageEntitlementId,
    cancellationPolicyId,
    cancelDeadlineAt,
    source,
    learningContext,
    title: title || service?.name || null,
    notes,
    othersPresentNames,
    audioOnly,
    videoRoomMode,
    externalMeetingUrl,
    includeGoogleDialIn,
    notificationMode,
    createdByUserId,
    serviceCode: serviceCode || service?.serviceCode || null,
    addonServiceCodes
  });

  await pool.execute('UPDATE appointments SET service_location_id = ?, source_timezone = ? WHERE id = ?',
    [serviceLocationId || null, timeZone, appt.id]);
  if (participants?.length) {
    await Appointment.replaceParticipants(appt.id, participants);
  }
  // Persist primary + add-on codes when columns exist (migration 1398).
  try {
    await Appointment.setServiceCodes(appt.id, {
      serviceCode: serviceCode || service?.serviceCode || null,
      addonServiceCodes
    });
  } catch {
    /* columns may not exist yet */
  }
  if (proBono || billing || service || packageEntitlementId || selfPayOnly || clientSelfPay || selfPayQuote) {
    await Appointment.upsertBilling(appt.id, {
      ...(proBono?proBonoClientBilling(billing||{}):billing),
      settlementMode,
      amountCents: proBono?0:packageEntitlementId ? null : (clinicalClients.length && selfPayQuote ? selfPayQuote.amountCents : billing?.amountCents ?? selfPayQuote?.amountCents ?? service?.priceCents ?? null),
      ...(proBono?{paymentStatus:'waived'}:{}),
      notes: [billing?.notes, selfPayQuote ? `Self-pay rate at booking: ${JSON.stringify(selfPayQuote)}` : null].filter(Boolean).join('\n') || null,
      packageEntitlementId: packageEntitlementId || null,
      responsibleClientId: billing?.responsibleClientId || participants?.[0]?.clientId || participants?.[0]?.client_id || null,
      responsiblePartyType: billing?.responsiblePartyType || 'client'
    });
  }

  if (packageEntitlementId) {
    try {
      await BookingPackage.applyAppointmentUsage({
        entitlementId: packageEntitlementId,
        agencyId: aid,
        appointmentId: appt.id,
        mode: 'reserve',
        actorUserId: createdByUserId
      });
    } catch (e) {
      // A failed reservation must not leave a bookable appointment behind.
      if (!resuming) {
        await pool.execute('DELETE FROM appointment_billing WHERE appointment_id = ?', [appt.id]);
        await pool.execute('DELETE FROM appointment_participants WHERE appointment_id = ?', [appt.id]);
        await pool.execute('DELETE FROM appointments WHERE id = ?', [appt.id]);
      }
      throw e;
    }
  }

  if (customReminders.length) await saveAppointmentNotificationRules(appt.id, aid, customReminders, createdByUserId);
  await recordQaAttendanceTerms(appt, bookedAttendancePolicy, createdByUserId);

  if (!replacementOfferId && !appt.officeEventId && !appt.roomId && modality === 'IN_PERSON' && String(actualPlaceOfService) === '11') {
    try {
      const linked=await (await import('./automaticOfficeReservation.service.js')).automaticOfficeReservations.assign(appt.id,createdByUserId,{agencyId:aid,providerId:providerUserId});
      if(linked.linked){appt.roomId=linked.roomId;appt.officeLocationId=linked.officeLocationId;}
      else if (Number(new Date(String(start).replace(' ', 'T') + 'Z')) > Date.now() && ['no_covering_reservation','actor_required'].includes(linked.reason)) {
        const reserved = await (await import('./sessionOfficeBooking.service.js')).reserveRoomForSavedSession(appt.id, createdByUserId);
        if (reserved.linked && reserved.appointment) Object.assign(appt, reserved.appointment);
      } else if (['multiple_reserved_rooms','room_busy_retry','reservation_changed','appointment_changed'].includes(linked.reason)) {
        throw Object.assign(new Error('The session is saved. Open its office reservations and choose the existing room before booking again.'), { status: 409, code: 'BOOKING_INCOMPLETE' });
      }
    } catch(error) {error.appointmentId=appt.id;error.createdAppointmentIds=[appt.id];throw error;}
  }

  // Replacement approval links its calendar occurrence before finalizing any
  // outbound messages or reminders. An interrupted approval must stay quiet.
  if (!deferScheduleNotice) {
    try {
      await scheduleSessionNotifications(appt.id, { replace: true });
    } catch {
      /* session notifications are best-effort */
    }
  }

  if (ensureContext) {
    try { await ensureAppointmentClinicalLink(appt.id, createdByUserId); }
    catch (error) { error.appointmentId = appt.id; throw error; }
  }
  if (!deferScheduleNotice) await (await import('./appointmentScheduleNotice.service.js')).appointmentScheduleNotices.queue(appt.id, { eventType: 'created', actorUserId: createdByUserId,
    facts: bookingNoticePreferenceFacts(sendBookingNotice) });
  return getAppointmentBundle(appt.id);
}

export async function updateAppointment(appointmentId, patch = {}, options = {}) {
  const participants = patch.participants || await Appointment.listParticipants(appointmentId);
  return withClientSchedulingLock(participants.map(p => p.clientId || p.client_id), async () => {
    return updateLockedAppointment(appointmentId, patch, options);
  });
}
async function updateLockedAppointment(appointmentId, patch = {}, { actorUserId = null, settleOutcome = true, guardianCancellationClientId = null, expectedScheduleFingerprint = null, expectedParticipantClientId = null, deferScheduleNotice = false, allowPendingNoShow = false, detachCalendarOccurrence = false, roomFreeMove = false, noticeOptions = {}, commitOfficeMove = null } = {}) {
  delete patch.releaseOfficeLink;
  if (patch.customReminders !== undefined) patch.customReminders = patch.notificationMode === 'off' ? [] : normalizeCustomSessionReminders(patch.customReminders);
  const existing = await Appointment.findById(appointmentId);
  if (existing && patch.customReminders !== undefined) {
    if (patch.customReminders.length && patch.notificationMode !== 'default') patch.notificationMode = 'customizable';
    await validateCustomReminderChannels(existing.agencyId, patch.customReminders);
  }
  if (!existing) return null;
  roomFreeMove = roomFreeMove || !!existing.officeEventId && patch.modality !== undefined && ['VIRTUAL','TELEHEALTH'].includes(String(patch.modality).toUpperCase());
  const nluVideoChoice = await nluTutoringVideoChoice(existing);
  if (nluVideoChoice && ['videoRoomMode','externalMeetingUrl'].some(key=>patch[key]!==undefined&&String(patch[key]??'')!==String(existing[key]??''))) {
    const { assertAppointmentCanMove } = await import('./appointmentScheduleSync.service.js');
    await assertAppointmentCanMove(existing);
  }
  if (patch.audioOnly !== undefined && typeof patch.audioOnly !== 'boolean') {
    throw Object.assign(new Error('Choose a valid session type.'), { status: 400 });
  }
  if (patch.modality && patch.modality === 'IN_PERSON' && existing.audioOnly && patch.audioOnly === undefined) patch.audioOnly = false;
  if ((patch.audioOnly ?? existing.audioOnly) && ['audioOnly', 'videoRoomMode', 'modality', 'serviceLocationId', 'includeGoogleDialIn'].some(key => patch[key] !== undefined)) {
    const locationId = patch.serviceLocationId === undefined ? existing.serviceLocationId : patch.serviceLocationId;
    const location = locationId ? await AgencyServiceLocation.findById(locationId) : null;
    assertAudioOnlySetting(patch.modality || existing.modality, location?.place_of_service);
    patch.videoRoomMode = 'none';
    patch.externalMeetingUrl = null;
    patch.includeGoogleDialIn = false;
  }
  const wasAudioOnly = existing.audioOnly && patch.audioOnly === false;
  const addsClinicalVideo = ['mental_health', 'healthcare'].includes(existing.businessType)
    && patch.modality !== undefined && existing.modality === 'IN_PERSON';
  if ((wasAudioOnly || addsClinicalVideo) && !appointmentHasStarted(patch.endAt || existing.endAt)) {
    const nextVideoMode = appointmentVideoRoomMode({ modality: patch.modality || existing.modality, videoRoomMode:patch.videoRoomMode??existing.videoRoomMode, clinicalBooking: true, nluVideoChoice });
    if (nextVideoMode === 'google_meet') {
      patch.videoRoomMode = nextVideoMode;
      patch.externalMeetingUrl = null;
      patch.includeGoogleDialIn = true;
    }
  }
  if (['modality','audioOnly','videoRoomMode'].some(key => patch[key] !== undefined && patch[key] !== existing[key])) {
    assertNluVideoSelection({ ...existing, ...patch, nluVideoChoice });
  }
  if(patch.includeGoogleDialIn!==undefined&&typeof patch.includeGoogleDialIn!=='boolean')throw Object.assign(new Error('Choose whether Google Meet phone instructions should be included.'),{status:400});
  if (patch.videoRoomMode !== undefined || patch.externalMeetingUrl !== undefined || (existing.videoRoomMode === 'external' && (patch.modality !== undefined || patch.providerUserId !== undefined))) {
    const externalMeetingUrl = patch.videoRoomMode !== undefined && patch.videoRoomMode !== 'external' && patch.externalMeetingUrl === undefined
      ? null : patch.externalMeetingUrl === undefined ? existing.externalMeetingUrl : patch.externalMeetingUrl;
    patch.externalMeetingUrl = await validateExternalMeeting({ ...existing, ...patch, externalMeetingUrl });
  }
  if(existing.status==='no_show_pending'&&!allowPendingNoShow)throw Object.assign(new Error('Undo the pending no-show before editing this appointment.'),{status:409});
  const persistedSourceTimezone=Object.hasOwn(existing,'persistedSourceTimezone')?existing.persistedSourceTimezone:existing.sourceTimezone||null;
  const sourceZoneForEdit=existing.officeEventId&&['serviceCode','addonServiceCodes','providerUserId','startAt','endAt','timeZone','modality','serviceLocationId'].some(key=>patch[key]!==undefined)
    ?await savedOfficeBookingTimezone(existing.officeEventId,existing.agencyId):patch.timeZone||persistedSourceTimezone;
  const policySourceTimezone=existing.officeEventId?sourceZoneForEdit:persistedSourceTimezone;
  if (expectedScheduleFingerprint) {
    const { readAppointmentRecord } = await import('./appointmentRecord.service.js');
    const reviewed = await readAppointmentRecord(existing.agencyId, appointmentId, pool);
    if (reviewed.fingerprint !== expectedScheduleFingerprint) {
      throw Object.assign(new Error('The appointment changed. Refresh the schedule before saving.'), { status: 409 });
    }
  }

  const {assertAppointmentOutcomePreserved,assertNoShowUsesSignedWorkflow}=await import('../utils/appointmentOutcomeGuard.js');
  assertNoShowUsesSignedWorkflow(existing,patch.status,{trustedFinalization:allowPendingNoShow});
  assertAppointmentOutcomePreserved(existing,patch);
  if(patch.status!=null&&patch.status!==existing.status&&patch.status!=='completed'){
    const {resolveAppointmentPresentation}=await import('./appointmentPresentation.service.js');
    const {attendanceStatus}=await resolveAppointmentPresentation(existing);
    if(['ended','completed'].includes(attendanceStatus)){
      throw Object.assign(new Error('This tutoring session has ended. Its attendance result is read-only.'),{status:409});
    }
  }
  if (patch.providerUserId != null && Number(patch.providerUserId) !== Number(existing.providerUserId)) {
    await requireClientSessionBooking(existing.agencyId, patch.providerUserId, undefined, { actorUserId });
  }
  if (existing.productOrigin === 'auricwell_ehr') throw Object.assign(new Error('Use the practice EHR workflow for this appointment while shared clinical and billing orchestration is being connected.'), { status: 409 });
  if ((patch.status && patch.status !== existing.status) || patch.startAt != null || patch.endAt != null) {
    const { requireAppointmentRequestProvider, requireGuardianCancellation } = await import('./guardianAppointments.service.js');
    if (guardianCancellationClientId && ['canceled_by_client','canceled_by_guardian','late_canceled'].includes(patch.status) && patch.startAt == null && patch.endAt == null) {
      await requireGuardianCancellation({ userId: actorUserId, clientId: guardianCancellationClientId, appointment: existing });
    } else await requireAppointmentRequestProvider(appointmentId, actorUserId, { onlyPending: true });
  }
  if (patch.startAt || patch.endAt || patch.participants || patch.providerUserId != null || patch.serviceLocationId != null || patch.modality != null || ['scheduled','confirmed'].includes(patch.status)) {
    const clients=await assertAppointmentClients(existing.agencyId, patch.participants || await Appointment.listParticipants(appointmentId), {
      providerUserId: patch.providerUserId ?? existing.providerUserId,
      serviceLocationId: patch.serviceLocationId === undefined ? existing.serviceLocationId : patch.serviceLocationId
    });
    for(const client of clients||[])await assertClientServiceSchedulingActive({agencyId:existing.agencyId,providerUserId:patch.providerUserId||existing.providerUserId,
      clientId:client.id,businessType:patch.businessType||existing.businessType,source:existing.source,providerScheduleEventId:existing.providerScheduleEventId,officeEventId:existing.officeEventId});
  }
  if (patch.serviceLocationId != null) {
    const location = await AgencyServiceLocation.findById(patch.serviceLocationId);
    if (!location || Number(location.agency_id) !== Number(existing.agencyId)) {
      throw Object.assign(new Error('Service location does not belong to this agency'), { status: 403 });
    }
  }
  await requireQaOutcomeElapsed({ ...existing, endAt: patch.endAt || existing.endAt }, patch.status);
  let clinicalContextChanged=['serviceCode','tenantServiceId','serviceLocationId','modality','audioOnly','providerUserId','roomId'].some(key=>patch[key]!==undefined && String(patch[key]??'')!==String(existing[key]??''))
    || (patch.addonServiceCodes!==undefined && JSON.stringify(patch.addonServiceCodes)!==JSON.stringify(existing.addonServiceCodes||[]));
  if(clinicalContextChanged){
    const {assertAppointmentCanMove}=await import('./appointmentScheduleSync.service.js');
    await assertAppointmentCanMove(existing);
  }
  if(patch.tenantServiceId!==undefined && Number(patch.tenantServiceId)!==Number(existing.tenantServiceId)){
    const service=await TenantService.findById(patch.tenantServiceId,existing.agencyId);
    if(!service?.isActive)throw Object.assign(new Error('tenantServiceId not found'),{status:400});
    const allowed=await StaffServiceAssignment.listServiceIdsForUser(existing.agencyId,patch.providerUserId||existing.providerUserId);
    if (allowed.length && !allowed.includes(Number(patch.tenantServiceId))
        && !await providerOffersTutoringForBooking(existing.agencyId, patch.providerUserId || existing.providerUserId, service)) {
      throw Object.assign(new Error('Provider is not assigned to this service'), { status: 400 });
    }
    patch.businessType=service.businessType;
  }
  if (clinicalContextChanged || patch.participants || patch.billing?.settlementMode) {
    const service = (patch.tenantServiceId ?? existing.tenantServiceId) ? await TenantService.findById(patch.tenantServiceId ?? existing.tenantServiceId, existing.agencyId) : null;
    const clients = await assertAppointmentClients(existing.agencyId, patch.participants || await Appointment.listParticipants(appointmentId));
    await assertAppointmentServiceContext({ agencyId: existing.agencyId, providerId: patch.providerUserId || existing.providerUserId,
      clientIds: clients.map(client => client.id), service, settlementMode:patch.billing?.settlementMode ?? (await Appointment.getBilling(appointmentId))?.settlementMode, businessType: service?.businessType || existing.businessType,
      serviceCode: patch.serviceCode ?? existing.serviceCode, addonServiceCodes: patch.addonServiceCodes ?? existing.addonServiceCodes ?? [] });
  }
  let moved = false;

  if (patch.packageEntitlementId !== undefined && Number(patch.packageEntitlementId || 0) !== Number(existing.packageEntitlementId || 0)) {
    throw Object.assign(new Error('Cancel and rebook to change the package so the original reservation is released correctly'), { status: 409 });
  }
  if (patch.participants) {
    await assertAppointmentClients(existing.agencyId, patch.participants);
    if (existing.packageEntitlementId) {
      const entitlement = await BookingPackage.findEntitlementById(existing.packageEntitlementId, existing.agencyId);
      if (!patch.participants.some((p) => Number(p.clientId || p.client_id) === Number(entitlement?.clientId))) {
        throw Object.assign(new Error('The package owner must remain a participant'), { status: 409 });
      }
    }
  }
  if (patch.startAt != null || patch.endAt != null) {
    const { assertAppointmentCanMove } = await import('./appointmentScheduleSync.service.js');
    // Office adapter repeats existing times during linkage refresh; this is not a move.
    const start = patch.startAt != null ? toMysqlDateTime(patch.startAt, sourceZoneForEdit) : existing.startAt;
    const end = patch.endAt != null ? toMysqlDateTime(patch.endAt, sourceZoneForEdit) : existing.endAt;
    const sameInstant = (a, b) => new Date(a instanceof Date ? a : String(a).replace(' ', 'T').replace(/Z?$/, 'Z')).getTime()
      === new Date(b instanceof Date ? b : String(b).replace(' ', 'T').replace(/Z?$/, 'Z')).getTime();
    if (!start || !end || new Date(start).getTime() >= new Date(end).getTime()) throw Object.assign(new Error('endAt must be after startAt'), { status: 400 });
    moved = !sameInstant(start, existing.startAt) || !sameInstant(end, existing.endAt);
    if (moved) await assertAppointmentCanMove(existing);
  }
  const reconcileHours=(moved||clinicalContextChanged||(patch.timeZone!==undefined&&sourceZoneForEdit!==existing.sourceTimezone))&&(['mental_health','healthcare'].includes(existing.businessType)||existing.clinicalSessionId);
  const currentBilling = (reconcileHours || patch.billing || patch.serviceCode !== undefined || patch.addonServiceCodes !== undefined || patch.providerUserId !== undefined)
    ? await Appointment.getBilling(appointmentId) : null;
  const proBono=isProBonoFunding({serviceCode:patch.serviceCode??existing.serviceCode,billing:{...currentBilling,...patch.billing}});
  if(proBono&&existing.packageEntitlementId)throw Object.assign(new Error('A pro bono service must not consume a client-paid package. Cancel and rebook it without the package.'),{status:409});
  if(proBono&&(patch.billing||patch.serviceCode!==undefined)){
    if(['paid','invoiced','fee_pending','package_consumed','forfeited'].includes(String(currentBilling?.paymentStatus||'')))throw Object.assign(new Error('Existing financial records require billing review before changing the funding designation.'),{status:409});
    patch.billing=proBonoClientBilling({...currentBilling,...patch.billing});
  }
  if(reconcileHours){
    const locationId = patch.serviceLocationId === undefined ? existing.serviceLocationId : patch.serviceLocationId;
    const location = locationId ? await AgencyServiceLocation.findById(locationId) : null;
    const resolved=await reconcileClinicalAfterHours({agencyId:existing.agencyId,providerUserId:patch.providerUserId||existing.providerUserId,primaryCode:patch.serviceCode??existing.serviceCode,
      startAt:patch.startAt!=null?toMysqlDateTime(patch.startAt,sourceZoneForEdit):existing.startAt,timeZone:policySourceTimezone,
      modality:patch.modality||existing.modality,placeOfService:location?.place_of_service || (patch.roomId ? '11' : null),addonServiceCodes:patch.addonServiceCodes??existing.addonServiceCodes??[],billing:{...currentBilling,...patch.billing}});
    if(JSON.stringify(resolved.addonServiceCodes)!==JSON.stringify(patch.addonServiceCodes??existing.addonServiceCodes??[])){
      if(!clinicalContextChanged){const {assertAppointmentCanMove}=await import('./appointmentScheduleSync.service.js');await assertAppointmentCanMove(existing);}
      patch.addonServiceCodes=resolved.addonServiceCodes;clinicalContextChanged=true;
    }
  }
  const nextStartAt = patch.startAt != null ? toMysqlDateTime(patch.startAt, sourceZoneForEdit) : existing.startAt;
  const nextEndAt = patch.endAt != null ? toMysqlDateTime(patch.endAt, sourceZoneForEdit) : existing.endAt;
  if (patch.status != null && patch.status !== existing.status && ['confirmed','client_confirmed'].includes(String(patch.status).toLowerCase())
    && parseUtcDate(nextEndAt)?.getTime() <= Date.now()) {
    throw Object.assign(new Error('Record the attendance outcome for a past appointment. Confirmation is available when the appointment is moved to a future time.'),{status:409,code:'PAST_APPOINTMENT_CONFIRMATION'});
  }
  const durationChanged = moved && (+parseUtcDate(nextEndAt) - +parseUtcDate(nextStartAt)
    !== +parseUtcDate(existing.endAt) - +parseUtcDate(existing.startAt));
  if (currentBilling?.settlementMode !== 'self_pay_only' && (durationChanged || patch.serviceCode !== undefined || patch.addonServiceCodes !== undefined || patch.providerUserId !== undefined)) {
    const provider = await User.findById(patch.providerUserId || existing.providerUserId);
    const primary = patch.serviceCode ?? existing.serviceCode;
    const codes = [primary, ...(patch.addonServiceCodes ?? existing.addonServiceCodes ?? [])].filter(value=>value&&value!=='99051'&&!isProBonoServiceCode(value));
    for (const code of codes) await validateSchedulingSelection({ agencyId: existing.agencyId, providerId: provider.id, userRole: provider.role,
      providerCredentialText: provider.credential, appointmentTypeCode: 'SESSION', serviceCode: code,
      modality: patch.modality || existing.modality,
      ...(code === primary && (durationChanged || patch.serviceCode !== undefined) ? { scheduledStartAt: nextStartAt, scheduledEndAt: nextEndAt } : {}) });
  }
  if(clinicalContextChanged || moved) {
    const participants=patch.participants||await Appointment.listParticipants(appointmentId);
    for(const participant of participants)if(participant.clientId||participant.client_id)await requireTestingEligibility({agencyId:existing.agencyId,userId:patch.providerUserId||existing.providerUserId,serviceCodes:[patch.serviceCode??existing.serviceCode,...(patch.addonServiceCodes??existing.addonServiceCodes??[])],clientId:participant.clientId||participant.client_id,serviceDate:patch.startAt||existing.startAt});
  }
  if (moved || (patch.providerUserId !== undefined && Number(patch.providerUserId) !== Number(existing.providerUserId))) {
    await assertAppointmentWindowAvailable(pool, { ...existing, ...patch,
      startAt: patch.startAt != null ? toMysqlDateTime(patch.startAt, sourceZoneForEdit) : existing.startAt,
      endAt: patch.endAt != null ? toMysqlDateTime(patch.endAt, sourceZoneForEdit) : existing.endAt
    }, existing.id);
  }
  if(moved||patch.participants)await assertTutoringStudentWindow(pool,{businessType:existing.businessType,clientIds:(patch.participants||await Appointment.listParticipants(appointmentId)).map(p=>p.clientId||p.client_id),startAt:nextStartAt,endAt:nextEndAt,appointmentId});
  if (moved && existing.officeEventId && !roomFreeMove) {
    const { moveAppointmentOffice } = await import('./appointmentCalendarMaintenance.service.js');
    await moveAppointmentOffice(existing,
      patch.startAt != null ? toMysqlDateTime(patch.startAt, sourceZoneForEdit) : existing.startAt,
      patch.endAt != null ? toMysqlDateTime(patch.endAt, sourceZoneForEdit) : existing.endAt, actorUserId);
  }
  if (patch.participants) {
    const mode = participantModeFromList(patch.participants);
    patch.participantMode = mode;
    await Appointment.replaceParticipants(appointmentId, patch.participants);
  }
  if (patch.billing) {
    if (currentBilling?.settlementMode === 'self_pay_only' && patch.billing.settlementMode && !['self_pay_only','pro_bono'].includes(patch.billing.settlementMode)) {
      throw Object.assign(new Error('Cancel and rebook to change a self-pay-only appointment to insurance billing'), { status: 409 });
    }
    await Appointment.upsertBilling(appointmentId, { ...currentBilling, ...patch.billing });
  }

  const startAt = nextStartAt;
  const endAt = nextEndAt;
  const prevStatus = String(existing.status || '').toLowerCase();
  const updatePatch = {
    ...patch,
    ...(roomFreeMove ? { officeEventId: null, roomId: null, releaseOfficeLink: true } : {}),
    videoRoomMode: appointmentVideoRoomMode({ modality: patch.modality || existing.modality, businessType: existing.businessType, videoRoomMode: patch.videoRoomMode ?? existing.videoRoomMode, nluVideoChoice }),
    startAt,
    endAt,
    updatedByUserId: actorUserId
  };
  if (patch.status != null) {
    updatePatch.status = Appointment.normalizeStatus(patch.status, existing.status);
  } else {
    delete updatePatch.status;
  }
  if (!startAt || !endAt || new Date(startAt).getTime() >= new Date(endAt).getTime()) {
    throw Object.assign(new Error('endAt must be after startAt'), { status: 400 });
  }
  if(existing.packageEntitlementId){
    const ent=await BookingPackage.findEntitlementById(existing.packageEntitlementId,existing.agencyId);
    assertPackageProviderBinding(ent?.pricingSnapshot,{...existing,...updatePatch});
    // Expiration prevents using/moving a booking, not releasing an existing
    // reservation. Cancellation policy still decides any fee/package charge.
    const cancellationOnly = ['canceled_by_client','canceled_by_guardian','canceled_by_provider','canceled_by_agency','late_canceled'].includes(updatePatch.status)
      && !moved && patch.providerUserId === undefined && patch.tenantServiceId === undefined && patch.participants === undefined;
    if (!cancellationOnly) assertPackageExpiration(ent?.pricingSnapshot,ent?.activatedAt,updatePatch.startAt||existing.startAt);
  }
  if(roomFreeMove && existing.officeEventId)await ensureAppointmentClinicalLink(appointmentId,actorUserId);
  if (commitOfficeMove && expectedScheduleFingerprint) {
    // Keep the canonical provider lock and compare-and-save check while the
    // extra room reservation and appointment row commit in one transaction.
    await withAppointmentWindow(pool, { ...existing, ...updatePatch }, appointmentId,
      () => commitOfficeMove(executor => Appointment.update(appointmentId, updatePatch, {
        executor, agencyId: existing.agencyId, expectedSchedule: { ...existing, expectedParticipantClientId }
      })));
  } else if (expectedScheduleFingerprint) {
    await Appointment.update(appointmentId, updatePatch, { expectedSchedule: { ...existing, expectedParticipantClientId } });
  } else {
    await Appointment.update(appointmentId, updatePatch);
  }
  if (patch.customReminders !== undefined || ['default', 'off'].includes(patch.notificationMode)) {
    await saveAppointmentNotificationRules(appointmentId, existing.agencyId, ['default', 'off'].includes(patch.notificationMode) ? [] : patch.customReminders, actorUserId);
  }
  if (existing.officeEventId && (patch.customReminders !== undefined || patch.notificationMode !== undefined)) await pool.execute("UPDATE office_events SET session_context_json=JSON_SET(COALESCE(session_context_json,JSON_OBJECT()),'$.notificationMode',?,'$.customReminders',CAST(? AS JSON)) WHERE id=? AND client_id IN (SELECT client_id FROM appointment_participants WHERE appointment_id=?)", [patch.notificationMode || existing.notificationMode, JSON.stringify(['default', 'off'].includes(patch.notificationMode) ? [] : patch.customReminders || await readAppointmentNotificationRules(appointmentId, existing.agencyId)), existing.officeEventId, appointmentId]);
  if(reconcileHours&&policySourceTimezone&&policySourceTimezone!==persistedSourceTimezone)await pool.execute('UPDATE appointments SET source_timezone=? WHERE id=? AND agency_id=?',[policySourceTimezone,appointmentId,existing.agencyId]);

  if (patch.serviceCode !== undefined || patch.addonServiceCodes !== undefined) {
    await Appointment.setServiceCodes(appointmentId, {
      serviceCode: patch.serviceCode ?? existing.serviceCode,
      addonServiceCodes: patch.addonServiceCodes ?? existing.addonServiceCodes
    });
  }

  if(clinicalContextChanged && existing.officeEventId){
    const fields=[],values=[];
    for(const [key,column] of [['serviceCode','service_code'],['serviceLocationId','service_location_id'],['modality','modality']])if(patch[key]!==undefined){fields.push(`${column} = ?`);values.push(patch[key]);}
    if(patch.tenantServiceId!==undefined){fields.push("session_context_json = JSON_SET(COALESCE(session_context_json, JSON_OBJECT()), '$.tenantServiceId', ?)");values.push(patch.tenantServiceId);}
    if(fields.length)await pool.execute(`UPDATE office_events SET ${fields.join(', ')} WHERE id = ? AND EXISTS (SELECT 1 FROM appointments ap WHERE ap.id = ? AND ap.agency_id = ? AND ap.office_event_id = office_events.id)`,[...values,existing.officeEventId,appointmentId,existing.agencyId]);
  }
  if(clinicalContextChanged && !moved && !detachCalendarOccurrence)await ensureAppointmentClinicalLink(appointmentId,actorUserId);

  let settlement = null;
  const nextStatus = updatePatch.status != null
    ? String(updatePatch.status).toLowerCase()
    : prevStatus;
  if (settleOutcome && (nextStatus === 'completed' || nextStatus === 'no_show')) {
      settlement = await settleAppointmentOutcome(appointmentId, {
        outcome: nextStatus,
        actorUserId
      });
  }

  await syncQaAppointmentBalance(await Appointment.findById(appointmentId), actorUserId);

  if (moved || detachCalendarOccurrence) {
    const { refreshAppointmentCalendar } = await import('./appointmentCalendarMaintenance.service.js');
    await refreshAppointmentCalendar(await Appointment.findById(appointmentId), actorUserId, { detachFromSeries: detachCalendarOccurrence });
  }

  if (!deferScheduleNotice && (moved || (updatePatch.videoRoomMode === 'google_meet' && (patch.participants || existing.audioOnly !== (patch.audioOnly ?? existing.audioOnly))) || ['modality','roomId','serviceLocationId','providerUserId',...(nluVideoChoice?['videoRoomMode','externalMeetingUrl']:[])].some(k => patch[k] !== undefined && String(patch[k]) !== String(existing[k])))) {
    await (await import('./appointmentScheduleNotice.service.js')).appointmentScheduleNotices.queue(appointmentId, { eventType: moved ? 'moved' : 'updated', before: existing, actorUserId, ...noticeOptions });
  }
  if (!moved && (patch.customReminders !== undefined || patch.notificationMode !== undefined)) await scheduleSessionNotifications(appointmentId, { replace: true });
  if (!existing.officeEventId && (moved || patch.serviceLocationId !== undefined || patch.modality !== undefined)) {
    await (await import('./automaticOfficeReservation.service.js')).automaticOfficeReservations.assign(appointmentId,actorUserId,{agencyId:existing.agencyId,providerId:patch.providerUserId||existing.providerUserId});
  }
  const bundle = await getAppointmentBundle(appointmentId);
  return settlement ? { ...bundle, settlement } : bundle;
}

export async function cancelAppointment(appointmentId, {
  status = null,
  actorUserId = null,
  actorRole = 'staff',
  notes = null,
  reason = null,
  clientFacingReason = null,
  followUpAction = 'client_contact_support',
  followUpMessage = null,
  clientId = null,
  waive = false,
  waiverReason = null,
  expectedFeeCents = null,
  expectedPolicyId = undefined,
  expectedPackageAction = null,
  cancellationAt = null,
  deferNotification = false
} = {}) {
  const existing = await Appointment.findById(appointmentId);
  if (!existing) return null;
  if (existing.productOrigin === 'auricwell_ehr') throw Object.assign(new Error('Use the practice EHR cancellation workflow for this appointment.'), { status: 409 });

  const { requireAppointmentRequestProvider, recordGuardianAppointmentApproval } = await import('./guardianAppointments.service.js');
  const familyCancellationActor=['guardian','client_guardian','client'].includes(actorRole);
  if (familyCancellationActor) {
    const { requireGuardianCancellation } = await import('./guardianAppointments.service.js');
    await requireGuardianCancellation({ userId: actorUserId, clientId, appointment: existing });
  } else {
    await requireAppointmentRequestProvider(appointmentId, actorUserId, { onlyPending: true });
  }
  if (!String(reason || notes || '').trim()) throw Object.assign(new Error('Cancellation reason is required'), { status: 400 });
  const { cancellationClientDetails, notifyAppointmentCancellation, isCanceledAppointmentStatus } = await import('./appointmentCancellationNotification.service.js');
  const notificationFacts = { eventType: 'canceled', cancellationActorRole: actorRole, cancellationActorUserId: actorUserId, clientFacingReason: clientFacingReason || reason || notes,
    followUpAction, followUpMessage };
  cancellationClientDetails(notificationFacts);
  if (isCanceledAppointmentStatus(existing.status)) {
    const originalFacts = existing.cancellationRecommendationJson?.facts;
    if (familyCancellationActor && existing.canceledByUserId === actorUserId &&
        ['client', 'parent_guardian'].includes(originalFacts?.initiator) &&
        Number(originalFacts?.attendanceClientId) === Number(clientId)) {
      const { recordFamilyMedicaidLateCancel } = await import('./medicaidAttendance.service.js');
      await recordFamilyMedicaidLateCancel({
        appointment: existing, clientId, canceledAt: existing.canceledAt, actorUserId
      }).catch(error => console.error('[family cancellation] Attendance strike needs review', existing.id, error.code || 'record_failed'));
      const {recordSchoolSessionAttendance}=await import('./schoolSessionAttendance.service.js');
      await recordSchoolSessionAttendance({appointment:existing,clientId,canceledAt:existing.canceledAt,eventKind:'late_cancel'});
      const {schoolSessionProviderNotices}=await import('./schoolSessionProviderNotice.service.js');
      await schoolSessionProviderNotices.queue({appointment:existing,clientId,eventKey:'canceled',reason:reason||notes,actorUserId});
    }
    await syncQaAppointmentBalance(existing, actorUserId);
    if(existing.businessType==='tutoring'||await nluTutoringVideoChoice(existing)){const {closeChangedBookedTutoringRoom}=await import('./bookedTutoringRoom.service.js');await closeChangedBookedTutoringRoom(existing,actorUserId);}
  }
  if (isCanceledAppointmentStatus(existing.status)) return { ...(await getAppointmentBundle(appointmentId)), alreadyCanceled: true,
    notificationDelivery: null };
  if (status && !['canceled_by_provider', 'canceled_by_client', 'canceled_by_guardian', 'canceled_by_organization', 'late_canceled', 'rescheduled'].includes(status)) {
    throw Object.assign(new Error('Invalid cancellation status'), { status: 400 });
  }
  const participants = await Appointment.listParticipants(appointmentId);
  const billingClientId = clientId
    || participants.find((p) => p.isBillingResponsible)?.clientId
    || participants.find((p) => p.clientId)?.clientId
    || null;

  const evaluation = await evaluateCancel({
    appointment: existing,
    actorRole,
    clientId: billingClientId,
    waive: !!waive,
    ...(cancellationAt ? { now: parseUtcDate(cancellationAt) } : {})
  });
  const providerCaused = !['client', 'client_guardian', 'guardian'].includes(String(actorRole).toLowerCase())
    && (!status || ['canceled_by_provider', 'canceled_by_organization'].includes(status));
  if (providerCaused) {
    evaluation.recommendedFeeCents = 0;
    evaluation.recommendedPackageAction = 'release';
    evaluation.statusSuggestion = status || 'canceled_by_provider';
  }
  if (!evaluation.allowed) {
    throw Object.assign(new Error(evaluation.blockReason || 'Cancel not allowed'), {
      status: 403,
      code: 'CANCEL_NOT_ALLOWED',
      evaluation
    });
  }
  if (evaluation.requireReason && !String(reason || notes || '').trim() && !waive) {
    throw Object.assign(new Error('Cancellation reason is required by policy'), {
      status: 400,
      code: 'CANCEL_REASON_REQUIRED',
      evaluation
    });
  }

  if (expectedFeeCents !== null && Number(evaluation.recommendedFeeCents || 0) !== expectedFeeCents) {
    throw Object.assign(new Error('The cancellation fee changed. Review the current fee before confirming.'),
      { status: 409, code: 'CANCELLATION_FEE_CHANGED' });
  }
  if ((expectedPolicyId !== undefined && String(evaluation.policy?.id || '') !== String(expectedPolicyId || ''))
      || (expectedPackageAction !== null && evaluation.recommendedPackageAction !== expectedPackageAction)) {
    throw Object.assign(new Error('The cancellation policy changed. Review it again before confirming.'), {status:409,code:'CANCELLATION_POLICY_CHANGED'});
  }

  const nextStatus = Appointment.normalizeStatus(
    status || evaluation.statusSuggestion || 'canceled_by_provider',
    'canceled_by_provider'
  );

  if (waive) {
    if (!String(waiverReason || reason || '').trim()) {
      throw Object.assign(new Error('Waiver reason is required'), { status: 400 });
    }
    await BookingCancellationPolicy.recordWaiver({
      agencyId: existing.agencyId,
      appointmentId: existing.id,
      policyId: evaluation.policy?.id || null,
      waivedFeeCents: evaluation.recommendedFeeCents || 0,
      packageActionOverridden: 'release',
      reason: waiverReason || reason,
      waivedByUserId: actorUserId
    });
  }

  const canceledAt = cancellationAt ? parseUtcDate(cancellationAt) : new Date();
  const bundle = await updateAppointment(appointmentId, {
    status: nextStatus,
    notes: notes != null ? notes : undefined,
    cancellationPolicyId: evaluation.policy?.id || existing.cancellationPolicyId,
    cancelDeadlineAt: evaluation.cancelDeadlineAt
      ? toMysqlDateTime(evaluation.cancelDeadlineAt)
      : existing.cancelDeadlineAt,
    cancellationReason: notificationFacts.clientFacingReason,
    cancellationFeeCents: waive ? 0 : evaluation.recommendedFeeCents,
    cancellationRecommendationJson: familyCancellationActor ? { ...evaluation, facts: {
      initiator: actorRole === 'client' ? 'client' : 'parent_guardian', attendanceClientId: billingClientId
    } } : evaluation,
    canceledAt: toMysqlDateTime(canceledAt),
    canceledByUserId: actorUserId,
    updatedByUserId: actorUserId
  }, { actorUserId, guardianCancellationClientId: familyCancellationActor ? billingClientId : null });
  if(existing.businessType==='tutoring'||await nluTutoringVideoChoice(existing)){const {closeChangedBookedTutoringRoom}=await import('./bookedTutoringRoom.service.js');await closeChangedBookedTutoringRoom(existing,actorUserId);}

  try {
    await cancelPendingReminders(appointmentId);
  } catch { /* ignore */ }

  const packageAction = waive ? 'release' : evaluation.recommendedPackageAction;
  if (existing.packageEntitlementId && packageAction === 'release') {
    try {
      await BookingPackage.applyAppointmentUsage({
        entitlementId: existing.packageEntitlementId,
        agencyId: existing.agencyId,
        appointmentId: existing.id,
        mode: 'release',
        actorUserId
      });
    } catch (error) { throw error; }
  } else if (existing.packageEntitlementId && (packageAction === 'forfeit' || packageAction === 'late_forfeit')) {
    try {
      await BookingPackage.applyAppointmentUsage({
        entitlementId: existing.packageEntitlementId,
        agencyId: existing.agencyId,
        appointmentId: existing.id,
        mode: 'forfeit',
        actorUserId
      });
    } catch (error) { throw error; }
  }
  // review: leave reservation as-is for staff resolution
  const { releaseAppointmentCalendar } = await import('./appointmentCalendarMaintenance.service.js');
  if (familyCancellationActor) {
    await releaseAppointmentCalendar(existing, actorUserId, { officeDisposition: 'keep' }).catch(error => {
      console.warn('[family cancellation] Room disposition needs review', existing.id, error.code || error.status || 'unknown');
    });
    const { recordFamilyMedicaidLateCancel } = await import('./medicaidAttendance.service.js');
    await recordFamilyMedicaidLateCancel({ appointment: existing, clientId: billingClientId, canceledAt, actorUserId }).catch(error => {
      console.error('[family cancellation] Attendance strike needs review', existing.id, error.code || 'record_failed');
    });
    const {recordSchoolSessionAttendance}=await import('./schoolSessionAttendance.service.js');
    await recordSchoolSessionAttendance({appointment:existing,clientId:billingClientId,canceledAt,eventKind:'late_cancel'});
  } else {
    await releaseAppointmentCalendar(existing, actorUserId);
  }

  await recordGuardianAppointmentApproval(appointmentId, actorUserId);
  if(familyCancellationActor && evaluation.policySource==='school_attendance') {
    const {schoolSessionProviderNotices}=await import('./schoolSessionProviderNotice.service.js');
    await schoolSessionProviderNotices.queue({appointment:existing,clientId:billingClientId,eventKey:'canceled',reason:reason||notes,actorUserId});
  }
  const notificationDelivery = deferNotification ? null : await notifyAppointmentCancellation(appointmentId, notificationFacts, actorUserId);
  return { ...bundle, cancellationEvaluation: evaluation, notificationDelivery };
}

/**
 * Best-effort upsert when an office slot is booked. Never throws to callers —
 * office booking must succeed even if appointments table is missing/flag off.
 */
export async function upsertAppointmentForOfficeBook({
  agencyId,
  officeEventId,
  providerUserId,
  clientId = null,
  startAt,
  endAt,
  modality = null,
  officeLocationId = null,
  serviceLocationId = null,
  roomId = null,
  tenantServiceId = null,
  title = null,
  actorUserId = null,
  appointmentTypeCode = null,
  serviceCode = null,
  clinicalSessionId = null,
  packageEntitlementId = null,
  strict = false,
  preserveParticipants = false,
  notificationMode, customReminders, notes, billing = null, sendBookingNotice = true, othersPresentNames, deferScheduleNotice = false
} = {}) {
  let linkageLock;
  let linkageLockName;
  let linkageLocked = false;
  try {
    const aid = Number(agencyId || 0);
    const oid = Number(officeEventId || 0);
    if (!aid || !oid) return null;
    linkageLock = await pool.getConnection();
    linkageLockName = `office_appointment:${oid}`;
    const [[lock]] = await linkageLock.execute('SELECT GET_LOCK(?, 8) AS acquired', [linkageLockName]);
    linkageLocked = Number(lock?.acquired) === 1;
    if (!linkageLocked) throw Object.assign(new Error('This office session is being linked; retry the same booking'), { status: 409 });

    const asUtc = (value) => value instanceof Date ? value.toISOString()
      : value ? String(value).replace(' ', 'T').replace(/Z?$/, 'Z') : null;
    startAt = asUtc(startAt);
    endAt = asUtc(endAt);
    const existing = await Appointment.findByOfficeEventId(oid);
    const participants = clientId
      ? [{ role: 'client', clientId: Number(clientId), isBillingResponsible: true }]
      : [];

    if (existing) {
      return updateAppointment(existing.id, {
        providerUserId: providerUserId || existing.providerUserId,
        startAt: startAt || existing.startAt,
        endAt: endAt || existing.endAt,
        modality: modality || existing.modality,
        officeLocationId: officeLocationId || existing.officeLocationId,
        serviceLocationId: serviceLocationId || existing.serviceLocationId,
        roomId: roomId || existing.roomId,
        tenantServiceId: tenantServiceId || existing.tenantServiceId,
        title: title || existing.title,
        status: ['scheduled', 'confirmed'].includes(existing.status) ? 'confirmed' : existing.status,
        clinicalSessionId: clinicalSessionId || existing.clinicalSessionId,
        serviceCode: serviceCode || existing.serviceCode,
        participants: !preserveParticipants && participants.length ? participants : undefined,
        source: 'office_book',
        ...(notificationMode !== undefined ? { notificationMode } : {}),
        ...(customReminders !== undefined ? { customReminders } : {}),
        ...(notes !== undefined ? { notes } : {})
      }, { actorUserId, settleOutcome: false });
    }

    return createAppointment({
      agencyId: aid,
      tenantServiceId,
      providerUserId,
      startAt,
      endAt,
      modality,
      officeLocationId,
      serviceLocationId,
      roomId,
      officeEventId: oid,
      clinicalSessionId,
      serviceCode,
      packageEntitlementId,
      ensureContext: false,
      source: 'office_book',
      title: title || (appointmentTypeCode ? String(appointmentTypeCode) : 'Session'),
      notificationMode, customReminders, notes, billing, sendBookingNotice, othersPresentNames, deferScheduleNotice,
      createdByUserId: actorUserId,
      participants
    });
  } catch (e) {
    if (strict) throw e;
    console.warn('[upsertAppointmentForOfficeBook]', e?.message || e);
    return null;
  } finally {
    try { if (linkageLocked) await linkageLock.execute('SELECT RELEASE_LOCK(?)', [linkageLockName]); }
    finally { linkageLock?.release(); }
  }
}

export async function linkProviderScheduleEvent(appointmentId, providerScheduleEventId) {
  if (!appointmentId || !providerScheduleEventId) return null;
  return Appointment.update(appointmentId, {
    providerScheduleEventId: Number(providerScheduleEventId)
  });
}

export async function settleAppointment(appointmentId, {
  outcome,
  actorUserId = null,
  force = false
} = {}) {
  const existing = await Appointment.findById(appointmentId);
  if (!existing) return null;
  if (existing.productOrigin === 'auricwell_ehr') throw Object.assign(new Error('Use the practice EHR billing workflow for this appointment.'), { status: 409 });
  const status = String(outcome || existing.status || '').toLowerCase();
  if(existing.status==='no_show_pending')throw Object.assign(new Error('Undo the pending no-show before recording an attended outcome. Missed-session settlement runs after its correction deadline.'),{status:409});
  const {assertNoShowUsesSignedWorkflow}=await import('../utils/appointmentOutcomeGuard.js');
  assertNoShowUsesSignedWorkflow(existing,status);
  await requireQaOutcomeElapsed(existing, status);
  if (status === 'completed' || status === 'no_show') {
    if (String(existing.status || '').toLowerCase() !== status) {
      await Appointment.update(appointmentId, {
        status: Appointment.normalizeStatus(status),
        updatedByUserId: actorUserId
      });
    }
  }
  const settlement = await settleAppointmentOutcome(appointmentId, {
    outcome: status,
    actorUserId,
    force
  });
  await syncQaAppointmentBalance(await Appointment.findById(appointmentId), actorUserId);
  const bundle = await getAppointmentBundle(appointmentId);
  return { ...bundle, settlement };
}

export default {
  resolveBookingOptions,
  getAppointmentBundle,
  createAppointment,
  updateAppointment,
  cancelAppointment,
  upsertAppointmentForOfficeBook,
  linkProviderScheduleEvent,
  settleAppointment
};
