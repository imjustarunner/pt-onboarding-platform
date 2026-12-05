import { nluTutoringVideoChoice } from '../services/nluTutoringVideoChoice.service.js';
import { appointmentHasStarted } from '../utils/appointmentVideoPolicy.js';
import { bookingNoticePreferenceFacts, recurringBookingNoticeFacts } from '../utils/recurringBookingNotice.js';
import { confirmSameDayServiceWarnings } from '../services/sameDayServiceWarning.service.js';
import { reviewBookingConflicts } from '../services/bookingConflictReview.service.js';
import { reviewGroupSupervisionOverlap } from '../services/appointmentConflict.service.js';
import { randomUUID } from 'node:crypto';
import { tutoringSessionPriceBilling, canSetTutoringSessionPrice } from '../services/tutoringSessionPrice.service.js';
import pool from '../config/database.js';
import { appointmentCalendarCopyId } from '../services/appointmentCalendarRecovery.service.js';
import GoogleCalendarService from '../services/googleCalendar.service.js';
import { expandAppointmentRecurrence } from '../utils/appointmentRecurrence.js';
import BookingPackage from '../models/BookingPackage.model.js';
import { ensureAppointmentClinicalLink } from '../services/appointmentClinicalLink.service.js';
import { dateToMysqlUtcDateTime } from '../utils/zonedWallTime.util.js';
import { hasSchedulingBillingAccess, schedulingResponseForUser } from '../services/schedulingBillingAccess.service.js';
import Appointment from '../models/Appointment.model.js';
import ProviderScheduleEvent from '../models/ProviderScheduleEvent.model.js';
import User from '../models/User.model.js';
import {
  createAppointment,
  updateAppointment,
  cancelAppointment,
  getAppointmentBundle,
  linkProviderScheduleEvent,
  settleAppointment
} from '../services/appointment.service.js';

async function assertAgencyAccess(req, agencyId) {
  const aid = Number(agencyId || 0);
  if (!aid) return false;
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'super_admin' || role === 'superadmin') return true;
  try {
    const agencies = await User.getAgencies(req.user.id);
    return (agencies || []).some((a) => Number(a.id) === aid);
  } catch {
    return false;
  }
}

async function assertBillingMutationAccess(req, agencyId) {
  if ((req.body?.billing || req.body?.waive || req.body?.force || req.body?.cancellationFeeCents != null)
      && !(await hasSchedulingBillingAccess(req.user, agencyId))) {
    throw Object.assign(new Error('Billing access required to change charges or override settlement'), { status: 403 });
  }
  const mutation=req.body?.billing||req.body?.waive||req.body?.force||req.body?.cancellationFeeCents!=null;
  if(mutation){
    const existing=req.params?.id?await Appointment.findById(Number(req.params.id)):null;
    const service=!existing&&req.body?.tenantServiceId?await (await import('../models/TenantService.model.js')).default.findById(Number(req.body.tenantServiceId),agencyId):null;
    if((existing?.businessType==='tutoring'||service?.businessType==='tutoring')&&!await canSetTutoringSessionPrice(req.user,agencyId,existing?.providerUserId||req.body?.providerUserId))throw Object.assign(new Error('Only authorized booking staff can change tutoring prices or discounts.'),{status:403});
  }
  if(req.body?.cancellationPolicyId!=null&&!await canSetTutoringSessionPrice(req.user,agencyId,req.body?.providerUserId))throw Object.assign(new Error('Only authorized booking staff can select individual price or fee policy overrides.'),{status:403});
  if(req.params?.id&&req.body?.tutoringSessionPrice!=null)throw Object.assign(new Error('Set a custom price with a reason when booking. Use the billing adjustment workflow for an existing visit.'),{status:409});
}

function toMysqlDateTimeWall(value) {
  if (value instanceof Date) return dateToMysqlUtcDateTime(value);
  const raw = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(raw) ? raw.slice(0, 19) : dateToMysqlUtcDateTime(new Date(raw));
}

export const getAppointmentContext = async (req, res, next) => {
  try {
    const appointment = await Appointment.findById(Number(req.params.id));
    if (!appointment) return res.status(404).json({ error: { message: 'Appointment not found' } });
    if (!(await assertAgencyAccess(req, appointment.agencyId))) return res.status(403).json({ error: { message: 'Access denied' } });
    const sessions = await ensureAppointmentClinicalLink(appointment.id, req.user.id);
    const bundle = await getAppointmentBundle(appointment.id);
    return res.json(await schedulingResponseForUser(req.user, appointment.agencyId, { ok: true, appointment: bundle,
      sessions: sessions.map((session) => ({ id: session.id, clientId: session.client_id, serviceCode: session.service_code })) }));
  } catch (error) { next(error); }
};

export const listAppointments = async (req, res, next) => {
  try {
    const agencyId = Number(req.query.agencyId || 0);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const windowStart = String(req.query.windowStart || req.query.weekStart || '').slice(0, 10);
    const windowEnd = String(req.query.windowEnd || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(windowStart)) {
      return res.status(400).json({ error: { message: 'windowStart / weekStart must be YYYY-MM-DD' } });
    }
    const end = /^\d{4}-\d{2}-\d{2}$/.test(windowEnd)
      ? `${windowEnd} 00:00:00`
      : (() => {
          const d = new Date(`${windowStart}T00:00:00`);
          d.setDate(d.getDate() + 7);
          return d.toISOString().slice(0, 10) + ' 00:00:00';
        })();
    const rows = await Appointment.listForAgencyInWindow({
      agencyId,
      windowStart: `${windowStart} 00:00:00`,
      windowEnd: end,
      providerUserId: req.query.providerId ? Number(req.query.providerId) : null,
      clientId: req.query.clientId ? Number(req.query.clientId) : null,
      order: req.query.order === 'upcoming' ? 'upcoming' : 'history'
    });
    res.json(await schedulingResponseForUser(req.user, agencyId, { ok: true, appointments: rows }));
  } catch (e) {
    next(e);
  }
};

export const getAppointment = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { default: appointmentStaffTools } = await import('../services/appointmentStaffTools.service.js');
    await appointmentStaffTools.authorize(req.user, id);
    const bundle = await getAppointmentBundle(id);
    if (!bundle) return res.status(404).json({ error: { message: 'Appointment not found' } });
    if (!(await assertAgencyAccess(req, bundle.agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const {appointmentGoogleConference}=await import('../services/appointmentJoinEmail.service.js');
    const conference=await appointmentGoogleConference(bundle);
    bundle.googleDialInStatus=conference.status;
    if (bundle.videoRoomMode === 'google_meet') {
      const { staffAppointmentMeetDetails } = await import('../services/staffAppointmentMeet.service.js');
      Object.assign(bundle, await staffAppointmentMeetDetails(bundle, req.user.id));
    }
    const {default:scheduleReferences}=await import('../services/scheduleRecordReference.service.js');
    const references=await scheduleReferences.ensure([{type:'appointment',id}]);
    bundle.scheduleReference=references.get(`appointment:${id}`)||null;
    if(bundle.businessType==='tutoring' && await (await import('../services/tutoringSessionPrice.service.js')).canSetTutoringSessionPrice(req.user,bundle.agencyId,bundle.providerUserId)){
      const billing=await Appointment.getBilling(bundle.id);
      bundle.customerQuote={total:billing?.amountCents??null,currency:'USD',packageCovered:!!bundle.packageEntitlementId,label:'Saved appointment price'};
    }
    res.json(await schedulingResponseForUser(req.user, bundle.agencyId, { ok: true, appointment: bundle }));
  } catch (e) {
    next(e);
  }
};

export const createAppointmentHandler = async (req, res, next) => {
  try {
    const agencyId = Number(req.body?.agencyId || 0);
    if (!(await assertAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    await assertBillingMutationAccess(req, agencyId);
    if(req.body?.backgroundBooking===true){
      const {appointmentBookingJobs}=await import('../services/appointmentBookingJobs.service.js');
      const prior=await appointmentBookingJobs.existing(req.user,req.body);
      if(prior)return res.status(202).json(prior);
    }
    const createPse = req.body?.createProviderScheduleEvent !== false;
    const providerUserId = Number(req.body?.providerUserId || req.user?.id || 0) || null;
    if (req.body?.buildingOnly === true) {
      const officeId = Number(req.body?.officeLocationId);
      const serviceLocationId = Number(req.body?.serviceLocationId);
      const [[site]] = await pool.execute(`SELECT location.id FROM agency_service_locations location
        JOIN office_locations billing_office ON billing_office.id=location.billing_office_location_id
        JOIN office_locations office ON office.id=COALESCE(billing_office.physical_office_location_id,billing_office.id) AND office.is_active=1
        WHERE location.id=? AND location.agency_id=? AND office.id=? AND location.place_of_service='11'
          AND (office.agency_id=? OR EXISTS (SELECT 1 FROM office_location_agencies affiliation
            WHERE affiliation.office_location_id=office.id AND affiliation.agency_id=?))`,
      [serviceLocationId || 0,agencyId,officeId || 0,agencyId,agencyId]);
      if (!site || req.body?.modality !== 'IN_PERSON' || req.body?.roomId || req.body?.officeEventId) {
        return res.status(400).json({ error: { message: 'Choose a service location tied to this building in the selected organization.' } });
      }
    }
    const individualPrice = await tutoringSessionPriceBilling({ actor: req.user, agencyId, providerId: providerUserId,
      tenantServiceId: req.body?.tenantServiceId, packageEntitlementId: req.body?.packageEntitlementId,
      price: req.body?.tutoringSessionPrice });
    if (individualPrice && req.body?.billing) return res.status(400).json({error:{message:'Choose one session pricing method.'}});
    let notes = req.body?.notes || null;
    const quickNote = String(req.body?.quickNote || req.body?.quick_note || '').trim();
    if (quickNote) {
      try {
        const { maybeEncryptNotePayload } = await import('../services/clinicalNoteCrypto.service.js');
        const enc = maybeEncryptNotePayload(quickNote);
        notes = [notes, `Quick note (encrypted):\n${enc}`].filter(Boolean).join('\n\n');
      } catch {
        notes = [notes, `Quick note:\n${quickNote}`].filter(Boolean).join('\n\n');
      }
    }
    const requestedOccurrences = expandAppointmentRecurrence({ ...req.body, timeZone: req.body?.timeZone || 'America/Denver' });
    let occurrences = requestedOccurrences;
    if (occurrences.length > 1 && (!createPse || req.body?.officeEventId || req.body?.officeBookingRequestId)) {
      return res.status(400).json({ error: { message: 'Use office booking plans for recurring room bookings; calendar session series require calendar events' } });
    }
    // Persist first: series validation and calendar work belong to the durable
    // worker. Any required choice pauses the job in the schedule progress panel.
    if(req.body?.backgroundBooking===true){
      // Runtime delegation of this authenticated request; no application login or
      // signature is fabricated for the worker. It rechecks access before saving.
      const {appointmentBookingJobs}=await import('../services/appointmentBookingJobs.service.js');
      return res.status(202).json(await appointmentBookingJobs.queue(req.user,req.body,occurrences.length));
    }
    const conflictReview = await reviewBookingConflicts(req, res, {
      agencyId, providerId: providerUserId, occurrences, timeZone: req.body?.timeZone || 'America/Denver',
      officeEventId: req.body?.officeEventId || null
    });
    if (!conflictReview) return;
    occurrences = conflictReview.occurrences;
    const packageId = Number(req.body?.packageEntitlementId || req.body?.package_entitlement_id || 0);
    if (packageId && occurrences.length > 1) {
      const entitlement = await BookingPackage.findEntitlementById(packageId, agencyId);
      if (!entitlement || entitlement.sessionsRemaining < occurrences.length) {
        return res.status(409).json({ error: { message: 'The package does not have enough sessions for this recurring booking' } });
      }
    }
    if (!await confirmSameDayServiceWarnings(req,res,{agencyId,tenantServiceId:req.body?.tenantServiceId||null,participants:req.body?.participants || [],occurrences,timeZone:req.body?.timeZone || 'America/Denver'})) return;
    const acknowledgedGroupSupervision = await reviewGroupSupervisionOverlap(req, res, {
      providerId: providerUserId, occurrences, timeZone: req.body?.timeZone || 'America/Denver'
    });
    if (acknowledgedGroupSupervision === null) return;


    const recurrenceSeriesId = req.appointmentCalendarSeries?.seriesId || (requestedOccurrences.length > 1 ? randomUUID() : null);
    const createdAppointments = [];
    const calendarWarnings = [];
    const provider = providerUserId ? await User.findById(providerUserId) : null;
    try {
      for (const occurrence of occurrences) {
        const recurrenceIndex = requestedOccurrences.indexOf(occurrence);
        const appointment = await createAppointment({
          deferScheduleNotice: true,
          acknowledgedGroupSupervision,
          acknowledgedTimeConflicts: conflictReview.acknowledgedTimeConflicts,
          sendBookingNotice: req.body?.sendBookingNotice !== false,
          agencyId,
          parentAgencyId: req.body?.parentAgencyId || null,
          learningSubjectKey:req.body?.learningSubjectKey ?? null,
          makeupForAppointmentId:req.body?.makeupForAppointmentId ?? null,
          tenantServiceId: req.body?.tenantServiceId || null,
          providerUserId,
          startAt: occurrence.startAt,
          endAt: occurrence.endAt,
          modality: req.body?.modality || null,
          audioOnly: req.body?.audioOnly ?? false,
          officeLocationId: req.body?.officeLocationId || null,
          roomId: req.body?.roomId || null,
          status: req.body?.status || 'scheduled',
          officeEventId: req.body?.officeEventId || null,
          officeBookingRequestId: req.body?.officeBookingRequestId || req.body?.office_booking_request_id || null,
          packageEntitlementId: req.body?.packageEntitlementId || req.body?.package_entitlement_id || null,
          source: req.body?.source || 'staff_grid',
          title: req.body?.title || null,
          notes,
          othersPresentNames: req.body?.othersPresentNames || req.body?.others_present_names || null,
          videoRoomMode: req.body?.videoRoomMode || req.body?.video_room_mode || 'unique_session',
          externalMeetingUrl:req.body?.externalMeetingUrl || null,
          includeGoogleDialIn:req.body?.includeGoogleDialIn ?? false,
          notificationMode: req.body?.notificationMode || req.body?.notification_mode || 'default',
          customReminders: req.body?.customReminders || [],
          serviceCode: req.body?.serviceCode || req.body?.service_code || null,
          timeZone: req.body?.timeZone,
          serviceLocationId: req.body?.serviceLocationId || null,
          addonServiceCodes: Array.isArray(req.body?.addonServiceCodes)
            ? req.body.addonServiceCodes
            : (Array.isArray(req.body?.addon_service_codes) ? req.body.addon_service_codes : []),
          createdByUserId: req.user?.id || null,
          participants: Array.isArray(req.body?.participants) ? req.body.participants : [],
          billing: individualPrice || req.body?.billing || null
        });

        // Session adapter: create a calendar facet (PSE) for non-office bookings.
        if (createPse && !appointment.officeEventId && providerUserId) {
          try {
            const startAt = toMysqlDateTimeWall(appointment.startAt);
            const endAt = toMysqlDateTimeWall(appointment.endAt);
            const saved = await ProviderScheduleEvent.create({
              agencyId,
              providerId: providerUserId,
              clientId: appointment.participants?.find((p) => p.role === 'client')?.clientId || null,
              eventTimezone: req.body?.timeZone || 'America/Denver',
              recurrenceSeriesId,
              recurrenceFrequency: recurrenceSeriesId ? (req.appointmentCalendarSeries?.frequency || req.body.recurrence) : null,
              recurrencePolicy: recurrenceSeriesId ? 'future_only' : null,
              recurrenceIndex: req.appointmentCalendarSeries?.index ?? recurrenceIndex,
              kind: 'PERSONAL_EVENT',
              // Trusted server callers can persist retry identity before the event is linked.
              // A similarly named field in req.body is never consulted.
              reasonCode: typeof req.appointmentCalendarIdentity === 'function' ? req.appointmentCalendarIdentity(appointment) : null,
              title: appointment.title || 'Session',
              description: appointment.notes || null,
              isPrivate: false,
              allDay: false,
              startAt,
              endAt,
              startDate: null,
              endDate: null,
              createdByUserId: req.user?.id || null
            });
            if (saved?.id) {
              await linkProviderScheduleEvent(appointment.id, saved.id);
              appointment.providerScheduleEventId = Number(saved.id);
              // Calendar mirroring is optional; the local appointment remains authoritative.
              if (!appointmentHasStarted(appointment.startAt)) {
                try {
                  const mirrored = await GoogleCalendarService.upsertProviderPrimaryCalendarEvent({
                    subjectEmail: provider?.email, summary: 'Client session', privateClientEvent: true,
                    stableInsertId: appointmentCalendarCopyId(saved.id),
                    startAt: appointment.startAt, endAt: appointment.endAt,
                    timeZone: req.body?.timeZone || 'America/Denver',
                    sendUpdates: 'none', disableReminders: appointment.notificationMode === 'off'
                  });
                  if (mirrored.ok && mirrored.googleEventId) {
                    await pool.execute('UPDATE provider_schedule_events SET google_event_id = ?, google_html_link = ? WHERE id = ?',
                      [mirrored.googleEventId, mirrored.htmlLink || null, saved.id]);
                  } else if (!mirrored.skipped) {
                    calendarWarnings.push(`Session ${appointment.id} saved locally; Google Calendar was not synchronized.`);
                  }
                } catch {
                  calendarWarnings.push(`Session ${appointment.id} saved locally; Google Calendar was not synchronized.`);
                }
              }
            }
          } catch (pseErr) {
            pseErr.appointmentId = appointment.id;
            throw pseErr;
          }
        }

        if (appointment.videoRoomMode === 'google_meet' && !appointmentHasStarted(appointment.endAt)) {
          try {
            const { prepareStaffAppointmentMeet } = await import('../services/staffAppointmentMeet.service.js');
            await prepareStaffAppointmentMeet(appointment);
          } catch {
            calendarWarnings.push(`Session ${appointment.id} was saved. Retry its Google Meet link from the appointment.`);
          }
        }
        const savedBundle=await getAppointmentBundle(appointment.id);
        createdAppointments.push(savedBundle);
        if(typeof req.onAppointmentBooked==='function')await req.onAppointmentBooked({...savedBundle,recurrenceSeriesId,recurrenceFrequency:recurrenceSeriesId?req.body.recurrence:'ONCE'});
      }
    } catch (error) {
      return res.status(error.status || 500).json({ error: { message: error.message,
        code: 'BOOKING_INCOMPLETE' }, createdAppointmentIds: [...new Set([...createdAppointments.map((a) => a.id), error.appointmentId].filter(Boolean))] });
    }
    if (typeof req.onAppointmentsCreated === 'function') {
      try { await req.onAppointmentsCreated({ appointments: createdAppointments, recurrenceSeriesId }); }
      catch (error) {
        return res.status(error.status || 500).json({ error: { message: error.message, code: 'BOOKING_LINK_INCOMPLETE' },
          createdAppointmentIds: createdAppointments.map(appointment => appointment.id) });
      }
    }
    if (createdAppointments.length) {
      const facts = {
        schedulingConflictDecision: conflictReview.decision || null,
        ...(recurrenceSeriesId ? recurringBookingNoticeFacts(recurrenceSeriesId, createdAppointments) : {}),
        ...bookingNoticePreferenceFacts(req.body?.sendBookingNotice)
      };
      const { appointmentScheduleNotices } = await import('../services/appointmentScheduleNotice.service.js');
      const { scheduleSessionNotifications } = await import('../services/sessionNotification.service.js');
      for (const appointment of createdAppointments) {
        try { await scheduleSessionNotifications(appointment.id, { replace: true }); } catch { /* Same best-effort reminder policy as single bookings. */ }
        await appointmentScheduleNotices.queue(appointment.id, { eventType: 'created', facts, actorUserId: req.user.id });
      }
    }
    res.status(201).json(await schedulingResponseForUser(req.user, agencyId, {
      skippedDates: conflictReview.skippedDates,
      ok: true, appointment: createdAppointments[0], appointments: createdAppointments, recurrenceSeriesId,
      googleCalendarWarning: calendarWarnings.join(' ')
    }));
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, code: e.code } });
    next(e);
  }
};

export const updateAppointmentHandler = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await Appointment.findById(id);
    if (!existing) return res.status(404).json({ error: { message: 'Appointment not found' } });
    if (!(await assertAgencyAccess(req, existing.agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    await assertAppointmentChangeAccess(req, existing);
    await assertBillingMutationAccess(req, existing.agencyId);
    if (req.body?.startAt || req.body?.participants) {
      const participants = req.body.participants || await Appointment.listParticipants(id);
      if (!await confirmSameDayServiceWarnings(req,res,{agencyId:existing.agencyId,tenantServiceId:req.body?.tenantServiceId||existing.tenantServiceId,participants,occurrences:[{startAt:req.body.startAt || existing.startAt}],timeZone:req.body.timeZone || existing.sourceTimezone,excludeAppointmentId:id})) return;
    }
    const bundle = await updateAppointment(id, req.body || {}, { actorUserId: req.user?.id || null, noticeOptions: req.appointmentMoveNoticeOptions, roomFreeMove: req.appointmentRoomFreeMove === true, detachCalendarOccurrence: req.appointmentDetachOccurrence === true });
    if (bundle.videoRoomMode === 'google_meet' && existing.videoRoomMode !== 'google_meet' && !appointmentHasStarted(bundle.endAt) && await nluTutoringVideoChoice(bundle)) {
      try {
        const { prepareStaffAppointmentMeet } = await import('../services/staffAppointmentMeet.service.js');
        await prepareStaffAppointmentMeet(bundle);
      } catch {
        bundle.calendarWarnings = [...(bundle.calendarWarnings || []), 'The appointment is saved. Its Google Meet link needs preparation; retry the link from this appointment.'];
      }
    }
    res.json(await schedulingResponseForUser(req.user, bundle.agencyId, { ok: true, appointment: bundle }));
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const cancelAppointmentHandler = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await Appointment.findById(id);
    if (!existing) return res.status(404).json({ error: { message: 'Appointment not found' } });
    if (!(await assertAgencyAccess(req, existing.agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    await assertBillingMutationAccess(req, existing.agencyId);
    const bundle = await cancelAppointment(id, {
      status: req.body?.status || null,
      actorUserId: req.user?.id || null,
      actorRole: req.user?.role || 'staff',
      notes: req.body?.notes ?? null,
      reason: req.body?.reason || req.body?.cancellationReason || null,
      clientFacingReason: req.body?.clientFacingReason || null,
      followUpAction: req.body?.followUpAction || 'keep_next',
      followUpMessage: req.body?.followUpMessage || null,
      clientId: req.body?.clientId || null,
      waive: req.body?.waive === true,
      waiverReason: req.body?.waiverReason || null
    });
    res.json(await schedulingResponseForUser(req.user, bundle.agencyId, { ok: true, appointment: bundle }));
  } catch (e) {
    if (e?.status) {
      return res.status(e.status).json({
        error: { message: e.message, code: e.code },
        evaluation: e.evaluation || null
      });
    }
    next(e);
  }
};

export const settleAppointmentHandler = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await Appointment.findById(id);
    if (!existing) return res.status(404).json({ error: { message: 'Appointment not found' } });
    if (!(await assertAgencyAccess(req, existing.agencyId))) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    await assertBillingMutationAccess(req, existing.agencyId);
    const outcome = String(req.body?.outcome || existing.status || '').toLowerCase();
    if (!['completed', 'no_show'].includes(outcome)) {
      return res.status(400).json({
        error: { message: 'outcome must be completed or no_show' }
      });
    }
    const bundle = await settleAppointment(id, {
      outcome,
      actorUserId: req.user?.id || null,
      force: req.body?.force === true
    });
    res.json(await schedulingResponseForUser(req.user, bundle.agencyId, { ok: true, appointment: bundle }));
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export async function assertAppointmentChangeAccess(req, appointment) {
  if (!(await assertAgencyAccess(req, appointment.agencyId))) {
    throw Object.assign(new Error('Access denied'), { status: 403 });
  }
  const role = String(req.user?.role || '').toLowerCase();
  if (!['admin', 'super_admin', 'superadmin', 'agency_admin', 'backoffice_admin', 'staff', 'support', 'scheduler', 'front_desk'].includes(role)
      && Number(appointment.providerUserId) !== Number(req.user?.id)
      && !(await User.supervisorHasAccess(req.user.id, appointment.providerUserId, appointment.agencyId))
      && !(await hasSchedulingBillingAccess(req.user, appointment.agencyId))) {
    throw Object.assign(new Error('Only the assigned provider or scheduling staff may change this appointment'), { status: 403 });
  }
}

export const getAppointmentChangeHandler = async (req, res, next) => {
  try {
    const appointment = await Appointment.findById(Number(req.params.id));
    if (!appointment) return res.status(404).json({ error: { message: 'Appointment not found' } });
    await assertAppointmentChangeAccess(req, appointment);
    const { getAppointmentChangeWorkflow } = await import('../services/appointmentChangeWorkflow.service.js');
    const { getAppointmentWaiver } = await import('../services/appointmentWaiver.service.js');
    const workflow = await getAppointmentChangeWorkflow(appointment.id);
    res.json(await schedulingResponseForUser(req.user, appointment.agencyId,
      { ok: true, workflow: workflow ? { ...workflow, waiver: await getAppointmentWaiver(appointment.id) } : null }));
  } catch (error) { next(error); }
};

export const saveAppointmentChangeDraftHandler = async (req, res, next) => {
  try {
    const appointment = await Appointment.findById(Number(req.params.id));
    if (!appointment) return res.status(404).json({ error: { message: 'Appointment not found' } });
    await assertAppointmentChangeAccess(req, appointment);
    const { saveAppointmentChangeDraft } = await import('../services/appointmentChangeWorkflow.service.js');
    // Only workflow facts are stored; discard client-supplied results, amounts and signatures.
    const keys = ['eventType', 'initiator', 'reasons', 'reasonOther', 'outreach', 'reasonKnown', 'clientId',
      'replacementAppointmentId', 'waiver', 'additionalComments', 'clientFacingReason', 'followUpAction', 'followUpMessage',
      'notificationMode', 'suppressionReason', 'offeredSlots', 'offerDays', 'pendingOfficeRequests', 'useSchoolSupportHour', 'cancellationScope', 'officeReservationDisposition', 'cancellationRequestId'];
    const facts = Object.fromEntries(keys.filter((k) => req.body?.[k] !== undefined).map((k) => [k, req.body[k]]));
    res.json(await schedulingResponseForUser(req.user, appointment.agencyId,
      { ok: true, workflow: await saveAppointmentChangeDraft(appointment.id, facts, req.user.id) }));
  } catch (error) { next(error); }
};

export const previewAppointmentChangeHandler = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await Appointment.findById(id);
    if (!existing) return res.status(404).json({ error: { message: 'Appointment not found' } });
    await assertAppointmentChangeAccess(req, existing);
    const {
      previewAppointmentChange
    } = await import('../services/appointmentChange.service.js');
    const preview = req.body?.cancellationScope==='future'
      ? await(await import('../services/appointmentSeriesCancellation.service.js')).appointmentSeriesCancellations.preview(req.user,id,req.body)
      : await previewAppointmentChange(id, req.body || {}, {
      actorUserId: req.user?.id || null,
      actorRole: req.user?.role || 'staff'
    });
    res.json(await schedulingResponseForUser(req.user, existing.agencyId, { ok: true, preview }));
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const completeAppointmentChangeHandler = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = await Appointment.findById(id);
    if (!existing) return res.status(404).json({ error: { message: 'Appointment not found' } });
    await assertAppointmentChangeAccess(req, existing);
    const {
      completeAppointmentChange
    } = await import('../services/appointmentChange.service.js');
    if(req.body?.cancellationScope==='future') {
      const operation=await(await import('../services/appointmentSeriesCancellation.service.js')).appointmentSeriesCancellations.submit(req.user,id,req.body);
      return res.json({queued:true,seriesOperation:operation});
    }
    const facts={...req.body};delete facts.staffSeriesOperationId;delete facts.followUpExcludedAppointmentIds;
    const result = await completeAppointmentChange(id, facts, {
      actorUserId: req.user?.id || null,
      actorRole: req.user?.role || 'staff'
    });
    res.json(await schedulingResponseForUser(req.user, existing.agencyId, result));
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, code: e.code } });
    next(e);
  }
};

export const retryCancellationNotificationHandler = async (req, res, next) => {
  try {
    const appointment = await Appointment.findById(Number(req.params.id));
    if (!appointment) return res.status(404).json({ error: { message: 'Appointment not found' } });
    await assertAppointmentChangeAccess(req, appointment);
    const { retryCancellationNotification } = await import('../services/appointmentCancellationNotification.service.js');
    const notificationDelivery = await retryCancellationNotification(appointment.id, Number(req.params.deliveryId));
    res.json({ ok: true, notificationDelivery });
  } catch (error) { next(error); }
};

export const listAppointmentWaiversHandler = async (req, res, next) => {
  try {
    const { listAppointmentWaivers } = await import('../services/appointmentWaiver.service.js');
    res.json({ ok: true, ...await listAppointmentWaivers({ agencyId: Number(req.query.agencyId), user: req.user, offset: req.query.offset }) });
  } catch (error) { next(error); }
};
export const decideAppointmentWaiverHandler = async (req, res, next) => {
  try {
    if (req.body?.signatureConfirmed !== true) return res.status(400).json({ error: { message: 'Confirm your review signature' } });
    const { decideAppointmentWaiver } = await import('../services/appointmentWaiver.service.js');
    const waiver = await decideAppointmentWaiver({ appointmentId: Number(req.params.id), user: req.user,
      decision: req.body?.decision, reason: req.body?.reason });
    res.json({ ok: true, waiver });
  } catch (error) { next(error); }
};

export const getAppointmentSchoolSupportHandler = async (req,res,next) => {
  try {
    const appointment=await Appointment.findById(Number(req.params.id));
    if(!appointment)return res.status(404).json({error:{message:'Appointment not found'}});
    await assertAppointmentChangeAccess(req,appointment);
    const {appointmentSchoolSupportContext}=await import('../services/appointmentSchoolSupport.service.js');
    res.json(await appointmentSchoolSupportContext({appointmentId:appointment.id,actorUserId:req.user.id,
      eventType:String(req.query.eventType||''),initiator:String(req.query.initiator||''),clientId:Number(req.query.clientId)||null}));
  }catch(error){next(error);}
};
