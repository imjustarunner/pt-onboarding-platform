import OfficeScheduleMaterializer from './officeScheduleMaterializer.service.js';
import { releaseOfficeReservation } from './officeReservationRelease.service.js';
import { cancellationNoticePreview } from './cancellationNoticePreview.service.js';
import { randomUUID, createHash } from 'node:crypto';
import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import Availability from './providerAvailability.service.js';
import { previewAppointmentChange, completeAppointmentChange } from './appointmentChange.service.js';
import { editAvailabilityPublication } from './availabilityPublicationEdit.service.js';
import { cancelMeetingOccurrences } from './recurringScheduleCancellation.service.js';
import { sendMeetingScheduleChange } from './meetingInvitations.service.js';
import { availabilityOccursOn } from '../utils/availabilityRecurrence.js';
import { addDaysYmd } from '../utils/scheduleRecurrence.js';
import { wallMysqlToUtcMysql } from '../utils/zonedWallTime.util.js';
import { invalidateAvailabilityReminders } from '../utils/invalidateAvailabilityReminders.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { cancellationRecipients, reviewedMessage } from './cancellationRecipients.service.js';
import { cancellationSchoolNotices } from './cancellationSchoolNotice.service.js';
import { cancellationSchoolRoster } from './cancellationSchoolRoster.service.js';
import { validateCancellationChoices } from './cancellationFollowUp.service.js';
import { dayAbsenceMessage } from './dayAbsencePolicy.service.js';
import { createAbsenceLetterComposer } from './dayCancellationRewrite.service.js';
import { plannedOutParticipation } from './plannedOutParticipation.service.js';

import { ensureDayCancellationTask, completeDayCancellationTask } from './dayCancellationFollowupTask.service.js';
import { dayCancellationContactFollowup,missingDayCancellationContacts } from './dayCancellationContactFollowup.service.js';

export const DAY_CANCELLATION_CATEGORIES = Object.freeze({ provider_unavailable: 'Unexpected provider absence', illness: 'Health-related absence', weather: 'Weather conditions', emergency: 'Emergency', facility: 'Facility closure', holiday: 'Scheduled holiday', planned_out: 'Planned absence' });

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const parse = value => typeof value === 'string' ? JSON.parse(value) : value;
const utc = value => value instanceof Date ? value : new Date(/[zZ]|[+-]\d\d:\d\d$/.test(String(value)) ? value : String(value).replace(' ', 'T') + 'Z');
const stamp = value => value ? utc(value).toISOString() : null;
const ymd = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
const tables = { weekly: 'provider_virtual_working_hours', virtual: 'provider_virtual_slot_availability', inPerson: 'provider_in_person_slot_availability' };
const cancellable = new Set(['draft', 'scheduled', 'confirmed', 'client_confirmed', 'reschedule_requested', 'cancellation_requested']);
const isCanceled = status => /^(canceled|cancelled|late_canceled|void)/.test(String(status).toLowerCase());
const fingerprint = items => createHash('sha256').update(JSON.stringify(items.map(({ key, startAt, endAt, source }) => ({ key, startAt, endAt, source })))).digest('hex');
const confirmedUnsentFamily = (item,result) => {
  const delivery=result?.notificationDelivery;
  return !result?.followUpHandled && item.kind==='school_roster' && result?.status==='completed' && Number(delivery?.skipped)>0
    && !Number(delivery?.sent || 0) && !Number(delivery?.held || 0) && !Number(delivery?.failed || 0)
    && (!delivery?.deliveries?.length || delivery.deliveries.every(row=>row.status==='skipped' && !row.external_message_id));
};

export function localCalendarDate(now, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const PLANNED_OUT_CANCEL_SCOPES = Object.freeze(['school', 'office', 'virtual', 'other']);

export function normalizeCancelScopes(value, { absenceSource, cancelScheduledItems = true } = {}) {
  if (absenceSource !== 'planned_out') return null;
  if (cancelScheduledItems === false) return [];
  if (!Array.isArray(value)) return [...PLANNED_OUT_CANCEL_SCOPES];
  return [...new Set(value.filter(scope => PLANNED_OUT_CANCEL_SCOPES.includes(scope)))];
}

function sessionScope(appointment, schoolName) {
  const modality = String(appointment?.modality || '').toUpperCase();
  if (['VIRTUAL', 'TELEHEALTH', 'VIDEO'].includes(modality)) return 'virtual';
  if (schoolName || appointment?.schoolOrganizationId) return 'school';
  return 'office';
}

export function dayBounds(date, timeZone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw fail('Choose a valid date.');
  const bounds = { start: wallMysqlToUtcMysql(`${date} 00:00:00`, timeZone), end: wallMysqlToUtcMysql(`${addDaysYmd(date, 1)} 00:00:00`, timeZone) };
  if (!bounds.start || !bounds.end) throw fail('Could not resolve this day’s timezone.');
  return bounds;
}

function assertDayCancellationWindow(plan, { date, timeZone }, now) {
  const dayAbsence = plan.scopeMode === 'days' && !plan.schoolId;
  if (!plan.notificationsOnly && plan.facts.absenceSource !== 'planned_out'
      && (dayAbsence || plan.facts.urgent !== false)
      && date > addDaysYmd(localCalendarDate(now, timeZone), 2)) {
    throw fail('Cancel Day covers today and the next two days. Use Planned Out for later dates.');
  }
}

export function dayCancellationFacts(input = {}) {
  const reasonCategory = input.reasonCategory || 'provider_unavailable';
  if (!Object.hasOwn(DAY_CANCELLATION_CATEGORIES, reasonCategory)) throw fail('Choose a cancellation category.');
  const clientFacingReason = DAY_CANCELLATION_CATEGORIES[reasonCategory];
  const urgent = input.urgent !== false;
  if (urgent && ['holiday', 'planned_out'].includes(reasonCategory)) throw fail('Use nonurgent cancellation or Planned Out for a scheduled absence.');
  if (input.absenceSource && !['cancel_day', 'planned_out'].includes(input.absenceSource)) throw fail('Choose a supported absence source.');
  const followUpAction = input.urgent === false ? 'none' : input.followUpAction || 'none';
  if (!['client_contact_support', 'none', 'keep_next_or_support', 'private_slots'].includes(followUpAction)) throw fail('Choose a supported follow-up option.');
  const notification = validateCancellationChoices({ ...input, followUpAction, eventType: 'canceled' });
  const facts = { eventType: 'canceled', initiator: 'provider', reasons: ['provider_unavailable'],
    reasonOther: '', reasonCategory, clientFacingReason, ...notification, urgent, emailOnly: true,
    absenceSource: input.absenceSource || 'cancel_day',
    offerDays: input.offerDays || 2, offeredSlots: input.offeredSlots || [], followUpAction, followUpMessage: String(input.followUpMessage || '').trim().slice(0, 1000), signatureConfirmed: true };
  if (facts.absenceSource === 'planned_out') facts.cancelScopes = normalizeCancelScopes(input.cancelScopes, { absenceSource: 'planned_out', cancelScheduledItems: input.cancelScheduledItems !== false });
  return facts;
}

// Dependencies are injectable so recovery and authorization can be exercised without sending notifications.
export function createDayCancellationService(overrides = {}) {
  const db = overrides.database || pool;
  const deps = {
    now: () => new Date(), timeZone: agencyId => Availability.resolveAgencyTimeZone({ agencyId }),
    participation: args => plannedOutParticipation.list(args), updateParticipation: plannedOutParticipation.apply,
    providerName: async id => { const u = await (await import('../models/User.model.js')).default.findById(id); return [u?.preferred_name || u?.first_name, u?.last_name].filter(Boolean).join(' ') || 'Your provider'; },
    schoolId: async a => {
      if (a.schoolOrganizationId) return Number(a.schoolOrganizationId);
      if (!a.serviceLocationId) return null;
      const [[row]] = await db.execute('SELECT school_organization_id FROM agency_service_locations WHERE id=? AND agency_id=?', [a.serviceLocationId,a.agencyId]);
      return Number(row?.school_organization_id) || null;
    },
    schoolName: async a => {
      if (!a.serviceLocationId) return a.schoolName || null;
      const [[row]] = await db.execute('SELECT school.name FROM agency_service_locations sl JOIN agencies school ON school.id=sl.school_organization_id WHERE sl.id=? AND sl.agency_id=?', [a.serviceLocationId,a.agencyId]);
      return row?.name || null;
    },
    encrypt: maybeEncryptNotePayload, decrypt: maybeDecryptNotePayload,
    listAppointments: args => Appointment.listForAgencyInWindow(args),
    getAppointment: id => Appointment.findById(id), participants: id => Appointment.listParticipants(id),
    previewAppointment: previewAppointmentChange, completeAppointment: completeAppointmentChange,
    editPublication: editAvailabilityPublication, cancelMeetings: cancelMeetingOccurrences,
    releaseRoom: async (item, {actorId, providerId, now}) => {
      const result = await releaseOfficeReservation({
        eventId: item.id, officeLocationId: item.source.officeLocationId, scope: 'occurrence',
        keepAssigned: !!item.source.standingAssignmentId, canManage: true, actorUserId: actorId,
        reviewedOccurrence: { providerId, standingAssignmentId: item.source.standingAssignmentId, startAt: item.startAt, endAt: item.endAt, now }
      });
      OfficeScheduleMaterializer.invalidateOffice(item.source.officeLocationId);
      void import('./googleCalendar.service.js')
        .then(({default: GoogleCalendar}) => GoogleCalendar.cancelBookedOfficeEvent({officeEventId: item.id, sendUpdates: 'none'}))
        .catch(() => {});
      return result;
    },
    contacts: (...args) => cancellationRecipients.review(...args),
    roster: args => cancellationSchoolRoster.list(args), rosterReview: cancellationSchoolRoster.review, notifyRoster: cancellationSchoolRoster.send,
    schools: args => cancellationSchoolNotices.list(args), schoolReview: cancellationSchoolNotices.review, notifySchool: cancellationSchoolNotices.send,
    validateOffer: async (...args) => (await import('./cancellationFollowUp.service.js')).cancellationFollowUp.validateOffer(...args),
    noticePreview: cancellationNoticePreview,
    contactFollowUp: dayCancellationContactFollowup,
    cancellationMessage: async (...args) => (await import('./appointmentCancellationNotification.service.js')).buildCancellationNotification(...args),
    ensureTask: ensureDayCancellationTask, completeTask: completeDayCancellationTask,
    plannedOutSaved: async token => { const [[row]]=await db.execute('SELECT id FROM planned_outs WHERE cancellation_review_token=? LIMIT 1',[token]);return !!row; },
    notifyAppointment: async (id, facts, actorUserId) => (await import('./appointmentScheduleNotice.service.js')).appointmentScheduleNotices.queue(id, { eventType: 'canceled', facts: { ...facts, reviewedDeferredCancellation: true }, actorUserId, sendImmediately: true }),
    notifyMeetings: sendMeetingScheduleChange, invalidate: invalidateAvailabilityReminders, ...overrides
  };

  async function forwardInventory(plan, actor, authorizeAppointment) {
    const items = [];
    const now = deps.now();
    for (const scope of plan.scopes) {
      const [rows] = await db.execute(`SELECT a.id, p.recurrence_series_id AS series_id, p.agency_id AS series_agency_id,
        o.booking_plan_id AS plan_id
        FROM appointments a
        LEFT JOIN provider_schedule_events p ON p.id=a.provider_schedule_event_id
          AND p.agency_id=a.agency_id AND p.provider_id=a.provider_user_id
        LEFT JOIN office_events o ON o.id=a.office_event_id
        WHERE a.agency_id=? AND a.provider_user_id=? AND a.start_at>=?
          AND a.start_at>? AND a.status IN ('scheduled','confirmed','client_confirmed','reschedule_requested','cancellation_requested')
          AND EXISTS (SELECT 1 FROM appointment_participants ap WHERE ap.appointment_id=a.id AND ap.client_id IS NOT NULL)
        ORDER BY a.start_at,a.id`, [scope.agencyId, plan.providerId, scope.start, now]);
      for (const row of rows) {
        const a = await deps.getAppointment(row.id);
        if (!a || Number(a.providerUserId) !== plan.providerId || Number(a.agencyId) !== scope.agencyId
          || !cancellable.has(a.status) || utc(a.startAt) <= now) continue;
        await authorizeAppointment(actor, a);
        const startAt = stamp(a.startAt);
        items.push({
          key: `appointment:${a.id}`, kind: 'appointment', id: a.id, agencyId: scope.agencyId,
          timeZone: scope.timeZone, date: localCalendarDate(utc(a.startAt), scope.timeZone),
          title: a.title || 'Client session', startAt, endAt: stamp(a.endAt),
          source: { updatedAt: stamp(a.updatedAt), participants: await deps.participants(a.id),
            seriesId: row.series_id, seriesAgencyId: row.series_agency_id, officePlanId: row.plan_id },
          facts: { ...plan.facts, ...(a.officeEventId ? { officeReservationDisposition: 'release' } : {}) }
        });
      }
    }
    return { items, unchanged: [], fingerprint: fingerprint(items) };
  }

  async function stopForwardRecurrence(conn, plan) {
    const series = new Map();
    const officePlans = new Map();
    for (const item of plan.items) {
      const { seriesId, seriesAgencyId } = item.source;
      if (seriesId && seriesAgencyId && Number(seriesAgencyId) !== Number(item.agencyId)) {
        throw fail('A recurring session links to a different agency. Review that session individually.', 409);
      }
      if (seriesId && seriesAgencyId) series.set(`${seriesAgencyId}:${seriesId}`, [seriesAgencyId, seriesId]);
      if (item.source.officePlanId && !officePlans.has(item.source.officePlanId)) officePlans.set(item.source.officePlanId, item);
    }
    for (const [agencyId, id] of series.values()) {
      await conn.execute('UPDATE provider_schedule_events SET recurrence_stopped=1 WHERE agency_id=? AND provider_id=? AND recurrence_series_id=?',
        [agencyId, plan.providerId, id]);
    }
    for (const [id, item] of officePlans) {
      await conn.execute(`UPDATE office_booking_plans SET session_context_json=JSON_SET(session_context_json,
        '$.clientUnscheduleFromDate',LEAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(session_context_json,'$.clientUnscheduleFromDate')),?),?),
        '$.officeReservationDisposition','release') WHERE id=?
        AND JSON_UNQUOTE(JSON_EXTRACT(session_context_json,'$.agencyId'))=?`,
      [item.date, item.date, id, String(item.agencyId)]);
    }
  }

  async function inventory(plan, actor, authorizeAppointment) {
    if (plan.scopeMode === 'forward') return forwardInventory(plan, actor, authorizeAppointment);
    const items = [], unchanged = [];
    const composeLetter = deps.composeLetter || createAbsenceLetterComposer();
    const now = deps.now();
    const windows = new Map();
    for (const scope of plan.scopes) {
      const rows = await deps.listAppointments({ agencyId: scope.agencyId, providerUserId: plan.providerId, windowStart: scope.start, windowEnd: scope.end });
      if (rows.length >= 500) throw fail('This day has too many appointments to review together. Use individual cancellation.', 409);
      const scoped = [];
      for (const row of rows) if (!plan.schoolId || await deps.schoolId(row) === plan.schoolId) scoped.push(row);
      windows.set(scope, scoped);
    }
    const excludedAppointments = [...new Set([...windows.values()].flat().filter(a => (!plan.appointmentIds || plan.appointmentIds.includes(Number(a.id)))
      && cancellable.has(String(a.status).toLowerCase()) && utc(a.startAt) > now).map(a => Number(a.id)))];
    for (const scope of plan.scopes) {
      const { agencyId, timeZone, start, end } = scope;
      const date = scope.date || plan.date;
      const appointments = windows.get(scope);
      for (const a of appointments) {
        if (isCanceled(a.status) || items.some(i => i.key === `appointment:${a.id}`)) continue;
        if (plan.appointmentIds && !plan.appointmentIds.includes(Number(a.id))) continue;
        await authorizeAppointment(actor, a);
        if (Array.isArray(plan.facts.cancelScopes) && !plan.facts.cancelScopes.includes(sessionScope(a, await deps.schoolName(a)))) continue;
        const item = { key: `appointment:${a.id}`, kind: 'appointment', id: a.id, agencyId, timeZone, date,
          title: a.title || 'Client appointment', startAt: stamp(a.startAt), endAt: stamp(a.endAt), source: { status: a.status, updatedAt: stamp(a.updatedAt), participants: await deps.participants(a.id) } };
        item.recipients = item.source.participants.filter(p => p.clientId).map(p => p.displayName || `Client record #${p.clientId}`);
        if (!cancellable.has(String(a.status).toLowerCase()) || utc(a.startAt) <= now) {
          unchanged.push({ ...item, detail: 'Started, completed, or otherwise locked; review individually.' }); continue;
        }
        item.clients = [];
        for (const clientId of [...new Set(item.source.participants.map(p => Number(p.clientId)).filter(Boolean))]) {
          item.clients.push(await deps.contacts(clientId, agencyId, plan.contactChoices?.[clientId], { required: plan.messagesReviewed && plan.facts.notificationMode !== 'none', allowMissingEmail: true }));
        }
        for (const client of item.clients) {
          if (client.channels.some(c => c !== 'email')) throw fail('Cancel day sends email only. Text messages are not enabled.');
          client.emailOnly = true;
        }
        item.facts = { ...plan.facts, followUpAfterAt: null, followUpExcludedAppointmentIds: excludedAppointments,
          notificationRecipients: item.clients.map(c => ({ clientId: c.clientId, mode: c.mode, channels: c.channels, recipients: c.recipients })),
          reviewedCancellation: true };
        if (plan.scopeMode === 'days' && !plan.schoolId && (!plan.facts.cancelScopes || plan.facts.cancelScopes.includes('office'))
          && (a.officeEventId || (a.roomId && a.officeLocationId))) item.facts.officeReservationDisposition = 'release';
        if (plan.facts.followUpAction === 'private_slots') {
          if (item.clients.length !== 1) throw fail('Offer replacement times to individual client sessions. Review group sessions separately.');
          if (item.clients[0].mode === 'none') throw fail('Choose a contact for every client receiving replacement times.');
          await deps.validateOffer(a, item.facts);
          for (const slot of plan.facts.offeredSlots) if (plan.scopeMode === 'days' && plan.scopes.some(s => utc(slot.startAt) < utc(s.end) && utc(slot.endAt) > utc(s.start))) throw fail('Replacement times must be outside the canceled days.');
        }
        const generated = await deps.cancellationMessage({ ...a, sourceTimezone: timeZone }, item.facts);
        const providerName = a.providerName || (await deps.providerName(plan.providerId));
        const letter = { urgent: plan.facts.urgent, providerName, providerAuthored: plan.facts.providerAuthored, clientName: item.clients.length === 1 ? item.clients[0].clientName : null, reasonCategory: plan.facts.reasonCategory, schoolName: await deps.schoolName(a), date, when: `${generated.when} (${timeZone})`, reason: plan.facts.clientFacingReason, note: plan.facts.followUpMessage };
        const makeLetter = plan.messages?.[item.key] || plan.facts.notificationMode === 'none' ? dayAbsenceMessage : composeLetter;
        const [guardian, clientLetter] = await Promise.all([makeLetter({ ...letter, audience: 'guardian' }), makeLetter({ ...letter, audience: 'client' })]);
        Object.assign(generated, guardian);
        item.message = reviewedMessage(plan.messages?.[item.key], { subject: generated.subject, text: generated.text, client: clientLetter, guardian });
        item.facts.reviewedMessage = item.message;
        item.source.contacts = item.clients.map(c => c.contacts);
        // Run the actual cancellation preview: missing client links/clinical constraints cannot be hidden by a bulk action.
        const preview = await deps.previewAppointment(a.id, item.facts, { actorUserId: actor.id, actorRole: actor.role });
        item.note = preview.narrative;
        const previewOffer = plan.facts.followUpAction === 'private_slots' ? { status: 'open', expires_at: new Date(Math.min(+now + plan.facts.offerDays * 86400000, Math.max(...plan.facts.offeredSlots.map(s => +utc(s.startAt))))).toISOString() } : null;
        const emailPreview = await deps.cancellationMessage({ ...a, sourceTimezone: timeZone }, item.facts, { nextAppointment: preview.nextAppointment, offer: previewOffer });
        item.followUpPreview = plan.facts.followUpAction && plan.facts.followUpAction !== 'none' ? emailPreview.followUpText : '';
        items.push(item);
      }
      const notifySchoolOffice = plan.facts.absenceSource === 'planned_out' ? plan.facts.cancelScopes?.includes('school') === true : plan.facts.urgent !== false;
      if (plan.scopeMode === 'days' && (!plan.facts.cancelScopes || plan.facts.cancelScopes.includes('school'))) {
        // A real appointment (including started/completed/canceled sessions) takes precedence over the soft roster.
        const scheduledClients = new Set();
        for (const appointment of appointments) for (const p of await deps.participants(appointment.id)) if (p.clientId) scheduledClients.add(Number(p.clientId));
        for (const row of await deps.roster({ agencyId, providerId: plan.providerId, date })) {
          if (plan.schoolId && Number(row.school_id) !== plan.schoolId) continue;
          if (plan.windowStart && row.slots?.length && !row.slots.some(s => !s.startTime || !s.endTime || (wallMysqlToUtcMysql(`${date} ${s.startTime}`, timeZone) < end && wallMysqlToUtcMysql(`${date} ${s.endTime}`, timeZone) > start))) continue;
          if (scheduledClients.has(Number(row.client_id))) continue;
          const key = `school_roster:${agencyId}:${plan.providerId}:${date}:${row.client_id}:${row.school_id}`;
          if (plan.windowStart && !row.slots?.some(s => s.startTime && s.endTime) && !plan.includeUntimedKeys?.includes(key)) {
            unchanged.push({key,kind:'school_roster',agencyId,date,title:`${row.client_name || row.client_initials || 'Client'} — ${row.school_name}`,needsTimeReview:true,
              detail:'No saved session time. Explicitly include this family after checking whether this absence affects them.'});
            continue;
          }
          const reviewed = await deps.rosterReview(row, { agencyId, providerId: plan.providerId, date, timeZone,
            windowStart: plan.windowStart ? start : null, windowEnd: plan.windowStart ? end : null,
            reason: plan.facts.clientFacingReason, choices: plan.contactChoices?.[row.client_id], message: plan.messages?.[key],
            required: plan.messagesReviewed && plan.facts.notificationMode !== 'none',
            urgent: plan.facts.urgent, providerAuthored: plan.facts.providerAuthored, reasonCategory: plan.facts.reasonCategory, absenceSource: plan.facts.absenceSource, composeLetter: plan.facts.notificationMode === 'none' ? dayAbsenceMessage : composeLetter,
            followUpAction: plan.facts.followUpAction, followUpMessage: plan.facts.followUpMessage });
          items.push({ ...reviewed, timeZone, startAt: stamp(start), endAt: stamp(end) });
        }
      }
      if (notifySchoolOffice && (plan.scopeMode === 'days' || items.some(i => i.kind === 'appointment' && i.date === date && i.agencyId === agencyId))) {
        for (const school of await deps.schools({ providerId: plan.providerId, agencyId, date, reason: plan.facts.clientFacingReason, reasonCategory: plan.facts.reasonCategory, providerAuthored: plan.facts.providerAuthored, wholeDay: plan.scopeMode === 'days', note: plan.facts.followUpMessage, composeLetter: plan.messagesReviewed || plan.facts.notificationMode === 'none' ? null : composeLetter })) {
          if (plan.schoolId && Number(school.id) !== plan.schoolId) continue;
          const reviewed = deps.schoolReview(school, plan.schoolChoices?.[school.key], false);
          items.push({ ...reviewed, providerId:plan.providerId,notificationScope:plan.scopeMode === 'sessions' ? `sessions:${plan.appointmentIds.join(',')}` : 'days', timeZone, source: { recipients: school.recipients }, startAt: stamp(start), endAt: stamp(end) });
        }
      }
      if (plan.scopeMode === 'sessions' || plan.schoolId) continue;
      if (!plan.facts.cancelScopes || plan.facts.cancelScopes.includes('office')) {
        const [reservations] = await db.execute(`SELECT e.id, e.office_location_id, e.standing_assignment_id, e.start_at, e.end_at,
            l.name AS office_name, r.name AS room_name
          FROM office_events e JOIN office_locations l ON l.id=e.office_location_id
          JOIN office_rooms r ON r.id=e.room_id
          LEFT JOIN office_standing_assignments sa ON sa.id=e.standing_assignment_id
          WHERE COALESCE(e.booked_provider_id,e.assigned_provider_id)=?
            AND (e.status='BOOKED' OR (e.status='RELEASED' AND e.slot_state='ASSIGNED_AVAILABLE'
              AND e.standing_assignment_id IS NOT NULL AND e.booked_provider_id IS NULL
              AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.roomOccupancy')),
                IF(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.officeCancellationDisposition'))='release','vacant',''))<>'vacant'))
            AND e.start_at>=? AND e.end_at<=? AND e.start_at>?
            AND COALESCE(NULLIF(CAST(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.agencyId')) AS UNSIGNED),0),sa.booking_agency_id,l.agency_id)=?
            AND e.client_id IS NULL AND e.clinical_session_id IS NULL AND e.billing_context_id IS NULL AND e.note_context_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.office_event_id=e.id
              OR (a.office_event_id IS NULL AND a.room_id=e.room_id AND a.start_at<e.end_at AND a.end_at>e.start_at
                 AND a.status IN ('draft','scheduled','confirmed','client_confirmed','checked_in','reschedule_requested','cancellation_requested')))
          ORDER BY e.id`, [plan.providerId, start, end, now, agencyId]);
        for (const room of reservations) {
          items.push({ key: 'office_reservation:' + room.id, kind: 'office_reservation', id: Number(room.id), agencyId, timeZone, date,
            title: [room.office_name, room.room_name].filter(Boolean).join(' · '), startAt: stamp(room.start_at), endAt: stamp(room.end_at),
            source: { officeLocationId: Number(room.office_location_id), standingAssignmentId: room.standing_assignment_id || null } });
        }
      }
      const otherEvents = !plan.facts.cancelScopes || plan.facts.cancelScopes.includes('other');
      if (!otherEvents && plan.facts.absenceSource === 'planned_out') continue;
      if (otherEvents) for (const kind of ['meeting', 'supervision']) {
        const table = kind === 'meeting' ? 'provider_schedule_events' : 'supervision_sessions';
        const host = kind === 'meeting' ? 'provider_id' : 'supervisor_user_id';
        const [rows] = await db.execute(`SELECT * FROM ${table} WHERE agency_id=? AND ${host}=? AND status<> 'CANCELLED'
          AND ${kind === 'meeting' ? "((start_at<? AND end_at>?) OR (all_day=1 AND start_date<=? AND end_date>?)) AND kind IN ('TEAM_MEETING','HUDDLE') AND client_id IS NULL" : 'start_at<? AND end_at>?'} ORDER BY id`, kind === 'meeting' ? [agencyId, plan.providerId, end, start, date, date] : [agencyId, plan.providerId, end, start]);
        for (const row of rows) {
          const [attendees] = await db.execute(kind === 'meeting'
            ? 'SELECT user_id FROM provider_schedule_event_attendees WHERE event_id=? ORDER BY user_id'
            : "SELECT user_id,status FROM supervision_session_attendees WHERE session_id=? AND status NOT IN ('REMOVED','WITHDRAWN','CANCELLED') ORDER BY user_id", [row.id]);
          const item = { key: `${kind}:${row.id}`, kind, id: Number(row.id), agencyId, timeZone, date,
            title: row.title || (kind === 'supervision' ? 'Supervision' : 'Meeting'), startAt: stamp(row.start_at || start), endAt: stamp(row.end_at || end),
            source: { status: row.status, updatedAt: stamp(row.updated_at), startAt: stamp(row.start_at), endAt: stamp(row.end_at), attendees }, meetingSnapshot: row };
          if (row.all_day && (ymd(row.start_date) < date || ymd(row.end_date) > addDaysYmd(date, 1))) unchanged.push({ ...item, detail: 'Spans multiple dates; review individually to preserve the other days.' });
          else if (utc(item.startAt) <= now || row.finalized_at || row.meeting_completed_at || row.live_started_at) unchanged.push({ ...item, detail: 'Already started or completed; review individually.' });
          else items.push(item);
        }
      }
      if (plan.facts.absenceSource === 'planned_out') {
        for (const item of await deps.participation({ agencyId,providerId:plan.providerId,start,end,date,timeZone })) if (!items.some(i => i.key === item.key)) items.push(item);
        continue;
      }
      for (const kind of Object.keys(tables)) {
        const [rows] = await db.execute(kind === 'weekly'
          ? `SELECT *, DATE_FORMAT(start_date,'%Y-%m-%d') start_date, DATE_FORMAT(end_date,'%Y-%m-%d') end_date FROM ${tables[kind]} WHERE agency_id=? AND provider_id=? ORDER BY id`
          : `SELECT * FROM ${tables[kind]} WHERE agency_id=? AND provider_id=? AND is_active=1 AND start_at<? AND end_at>? ORDER BY id`,
        kind === 'weekly' ? [agencyId, plan.providerId] : [agencyId, plan.providerId, end, start]);
        const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(date + 'T12:00:00Z').getUTCDay()];
        for (const row of rows) {
          if (kind === 'weekly' && (row.day_of_week !== weekday || !availabilityOccursOn(row, date))) continue;
          items.push({ key: `${kind}:${row.id}${plan.dates.length > 1 ? `:${date}` : ''}`, kind, id: Number(row.id), agencyId, timeZone, date,
            title: kind === 'inPerson' ? 'Published in-person opening' : 'Published virtual opening',
            startAt: stamp(kind === 'weekly' ? wallMysqlToUtcMysql(`${date} ${row.start_time}`, timeZone) : row.start_at),
            endAt: stamp(kind === 'weekly' ? wallMysqlToUtcMysql(`${date} ${row.end_time}`, timeZone) : row.end_at),
            source: kind === 'weekly' ? { start: row.start_time, end: row.end_time, frequency: row.frequency, excluded: row.excluded_dates_json } : { start: stamp(row.start_at), end: stamp(row.end_at) } });
        }
      }
    }
    items.sort((a, b) => Number(a.kind === 'school') - Number(b.kind === 'school') || a.key.localeCompare(b.key));
    return { items, unchanged, fingerprint: fingerprint(items) };
  }

  function response(row, plan, results) {
    // Never expose internal notes, full meeting records, or signed financial facts in this review endpoint.
    const display = ({ id, key, kind, title, agencyId, timeZone, date, startAt, endAt, note, detail, needsTimeReview, recipients, clients, message, followUpPreview, emailPreviews, sendNotice }) => ({ id, key, kind, title, agencyId, timeZone, date, startAt, endAt, note, detail, needsTimeReview, recipients: clients?.some(client => client.clientName) ? clients.map(client => client.clientName).filter(Boolean) : recipients, clients, message, followUpPreview, emailPreviews, sendNotice });
    const followUpPreview=row.status==='preview' && plan.facts.notificationMode!=='none'
      ? [...new Set(plan.scopes.map(scope=>Number(scope.agencyId)))].flatMap(agencyId=>missingDayCancellationContacts(plan,Object.fromEntries(plan.items.map(item=>[item.key,{status:'completed'}])),agencyId)).map(({initials,date,reason})=>({initials,date,reason})) : [];
    return { token: row.token, status: row.status, schoolId: plan.schoolId || null, date: plan.date, providerId: plan.providerId,contactFollowUpPreview:followUpPreview,
      notificationsOnly: !!plan.notificationsOnly, deferredToken: plan.deferredToken || null, notificationTaskId: results.notificationTaskId || null, reasonCategory: plan.facts.reasonCategory || 'provider_unavailable',
      urgent: plan.facts.urgent !== false, absenceSource: plan.facts.absenceSource || 'cancel_day', dates: plan.dates || [plan.date], scopeMode: plan.scopeMode || 'days', messagesReviewed: plan.messagesReviewed, offeredSlots: plan.facts.offeredSlots, offerDays: plan.facts.offerDays, scopes: plan.scopes, notificationMode: plan.facts.notificationMode || 'send', clientFacingReason: plan.facts.clientFacingReason, followUpAction: plan.facts.followUpAction, followUpMessage: plan.facts.followUpMessage, items: plan.items.map(display),
      unchanged: plan.unchanged.map(display), results,unsentFamilyNotices:plan.items.filter(item=>confirmedUnsentFamily(item,results[item.key])).length,
      contactFollowUps:Object.entries(results).filter(([key])=>key.startsWith('contact_followup:')).map(([,value])=>value), remaining: plan.items.filter(i => !results[i.key]).length };
  }

  async function preview(input, actor, authorize, authorizeAppointment) {
    if (input.deferredToken || input.unsentToken) return previewDeferred(input, actor, authorize, authorizeAppointment);
    const providerId = Number(input.providerId), agencyIds = [...new Set((input.agencyIds || []).map(Number))].sort((a, b) => a - b);
    if (!Number.isSafeInteger(providerId) || providerId < 1 || !agencyIds.length || agencyIds.length > 30 || agencyIds.some(id => !Number.isSafeInteger(id) || id < 1)) throw fail('Choose a provider and at least one agency.');
    await authorize(actor, providerId, agencyIds);
    const schoolId = input.schoolId == null ? null : Number(input.schoolId);
    if (schoolId !== null && (!Number.isSafeInteger(schoolId) || schoolId < 1 || agencyIds.length !== 1 || input.absenceSource === 'planned_out')) throw fail('Choose one school and its agency.');
    const dates = [...new Set(input.dates || [input.date])].sort();
    const dateLimit = input.absenceSource === 'planned_out' ? 90 : 14;
    if (!dates.length || dates.length > dateLimit) throw fail(`Choose between one and ${dateLimit} dates.`);
    if (input.windowStart && (input.absenceSource !== 'planned_out' || !Number.isFinite(+utc(input.windowStart)) || !Number.isFinite(+utc(input.windowEnd)) || utc(input.windowEnd) <= utc(input.windowStart))) throw fail('Choose a valid planned-out time window.');
    const scopeMode = input.scopeMode || 'days';
    if (scopeMode === 'forward' && (schoolId || dates.length !== 1 || input.absenceSource !== 'cancel_day')) throw fail('Choose one date on the provider calendar.');
    if (!['days', 'sessions', 'forward'].includes(scopeMode)) throw fail('Choose selected days or individual sessions.');
    const appointmentIds = scopeMode === 'sessions' ? [...new Set((input.appointmentIds || []).map(Number))] : null;
    if (appointmentIds && (!appointmentIds.length || appointmentIds.some(id => !Number.isSafeInteger(id) || id < 1))) throw fail('Select at least one session.');
    const plan = { providerId, agencyIds, schoolId, date: input.date || dates[0], dates, scopeMode, appointmentIds, windowStart: input.windowStart, windowEnd: input.windowEnd, includeUntimedKeys:input.includeUntimedKeys || [],
      contactFollowUpVersion:1, followupOwner: input.followupOwner === 'support' ? 'support' : 'provider', messagesReviewed: input.messagesReviewed === true, contactChoices: input.contactChoices || {}, schoolChoices: input.schoolChoices || {}, messages: input.messages || {}, facts: { ...dayCancellationFacts(input), providerAuthored: Number(actor.id) === providerId }, internalReason: String(input.internalReason || '').trim().slice(0, 2000), scopes: [] };
    if (scopeMode === 'forward') {
      plan.date = dates[0];
      plan.messagesReviewed = true;
      plan.facts = {
        ...dayCancellationFacts({ urgent: false, notificationMode: 'none', suppressionReason: 'Future schedule canceled without notification.' }),
        cancelForward: true
      };
    }
    for (const agencyId of agencyIds) for (const date of dates) {
      const timeZone = input.absenceSource === 'planned_out' && input.timeZone ? input.timeZone : await deps.timeZone(agencyId), bounds = dayBounds(date, timeZone);
      if (plan.windowStart) {
        bounds.start = bounds.start > input.windowStart ? bounds.start : input.windowStart;
        bounds.end = bounds.end < input.windowEnd ? bounds.end : input.windowEnd;
        if (bounds.start >= bounds.end) continue;
      }
      if (utc(bounds.end) <= deps.now()) { if (plan.facts.absenceSource === 'planned_out') continue; throw fail('Choose today or a future day.'); }
      assertDayCancellationWindow(plan, { date, timeZone }, deps.now());
      plan.scopes.push({ agencyId, timeZone, date, ...bounds });
    }
    Object.assign(plan, await inventory(plan, actor, authorizeAppointment));
    if (scopeMode === 'forward' && !plan.items.length) throw fail('There are no upcoming sessions from this date.');
    if (plan.facts.notificationMode !== 'none') for (const item of plan.items) item.emailPreviews = await deps.noticePreview(item);
    if (appointmentIds && appointmentIds.some(id => !plan.items.some(i => i.kind === 'appointment' && Number(i.id) === id))) throw fail('A selected session is outside these dates, inaccessible, or cannot be canceled.');
    const row = { token: randomUUID(), status: 'preview' };
    await db.execute(`INSERT INTO provider_day_cancellations (token,provider_id,actor_user_id,cancellation_date,plan_json,results_json,expires_at)
      VALUES (?,?,?,?,?,'{}',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 MINUTE))`, [row.token, providerId, actor.id, plan.date, deps.encrypt(JSON.stringify(plan))]);
    return response(row, plan, {});
  }

  async function apply(token, input, actor, authorize, authorizeAppointment) {
    if (input.signatureConfirmed !== true) throw fail('Review and sign the cancellation before continuing.');
    if (!/^[a-f0-9-]{36}$/.test(String(token))) throw fail('Invalid cancellation review.');
    const conn = await db.getConnection();
    const locks = [];
    try {
      async function lock(key) {
        const [[r]] = await conn.execute('SELECT GET_LOCK(?,5) AS acquired', [key]);
        if (Number(r?.acquired) !== 1) throw fail('This schedule is being updated. Please retry.', 409);
        locks.push(key);
      }
      await lock(`day-cancel:${token}`);
      const [[row]] = await conn.execute('SELECT * FROM provider_day_cancellations WHERE token=? AND actor_user_id=?', [token, actor.id]);
      if (!row) throw fail('Cancellation review not found.', 404);
      const plan = JSON.parse(deps.decrypt(typeof row.plan_json === 'string' ? row.plan_json : JSON.stringify(row.plan_json))), results = parse(row.results_json) || {};
      if (Number(input.providerId) !== plan.providerId) throw fail('Cancellation review not found.', 404);
      await authorize(actor, plan.providerId, plan.scopes.map(s => s.agencyId));
      if (row.status === 'preview') {
        if (plan.facts.absenceSource === 'planned_out' && !await deps.plannedOutSaved(token)) throw fail('Save the reviewed Planned Out before processing its cancellations.',409);
        if (!plan.messagesReviewed) throw fail('Review the recipients and editable emails before confirming.');
        if (utc(row.expires_at) <= deps.now()) throw fail('This review expired. Review the current schedule again.', 409);
        for (const scope of plan.scopes) assertDayCancellationWindow(plan, { ...scope, date: scope.date || plan.date }, deps.now());
        // The same provider lock is used by appointment booking. Install the day block before releasing it.
        if (plan.scopeMode === 'forward') await lock('recurring-schedule-year');
        await lock(`public-provider-selection:${plan.providerId}`);
        await lock(`supervision-time:${plan.providerId}`);
        const current = plan.notificationsOnly ? await deferredInventory(plan, actor, authorizeAppointment) : await inventory(plan, actor, authorizeAppointment);
        if (current.fingerprint !== plan.fingerprint) throw fail('The schedule changed. Review the day again before canceling.', 409);
        await conn.beginTransaction();
        try {
          if (plan.scopeMode === 'forward') await stopForwardRecurrence(conn, plan);
          for (const scope of plan.notificationsOnly || plan.schoolId || ['sessions', 'forward'].includes(plan.scopeMode) || plan.facts.absenceSource === 'planned_out' ? [] : plan.scopes) {
            await conn.execute(`INSERT INTO provider_schedule_events
              (agency_id,provider_id,kind,title,description,is_private,all_day,start_at,end_at,start_date,end_date,event_timezone,status,created_by_user_id,updated_by_user_id)
              VALUES (?,?,'SCHEDULE_HOLD','Unavailable',NULL,1,1,?,?,?,?,?,'ACTIVE',?,?)`,
            [scope.agencyId, plan.providerId, scope.start, scope.end, scope.date || plan.date, addDaysYmd(scope.date || plan.date, 1), scope.timeZone, actor.id, actor.id]);
          }
          await deps.invalidate(conn, plan.providerId);
          await conn.execute("UPDATE provider_day_cancellations SET status='processing',signed_at=UTC_TIMESTAMP() WHERE token=?", [token]);
          await conn.commit();
          row.status = 'processing';
        } catch (error) { await conn.rollback(); throw error; }
        // Do not retain provider booking locks while the signed appointment flow takes its own locks.
        for (const key of locks.splice(1).reverse()) await conn.execute('SELECT RELEASE_LOCK(?)', [key]);
      }
      if (plan.scopeMode !== 'forward' && plan.facts.notificationMode === 'none' && !results.notificationTaskId) {
        results.notificationTaskId = await deps.ensureTask(token, plan, actor);
        await conn.execute('UPDATE provider_day_cancellations SET results_json=?,status=? WHERE token=?', [JSON.stringify(results), row.status, token]);
      }
      if (input.retryFailed === true) {
        for (const [key, result] of Object.entries(results)) if (result.status === 'failed') delete results[key];
      }
      const pending = plan.items.filter(i => !results[i.key]);
      for (const item of pending.slice(0, plan.scopeMode === 'forward' ? 8 : 1)) {
        try {
          let delivery;
          const reviewedProof = {reviewedCancellationToken:token,reviewedCancellationItemKey:item.key,
            notificationOperationId:`day-cancellation:${createHash('sha256').update(token).digest('hex')}`};
          if (item.kind === 'appointment') {
            if (item.clients?.some(c => c.channels.some(channel => channel !== 'email'))) throw fail('Review this cancellation using email only before continuing.',409);
            const appointment = await deps.getAppointment(item.id);
            if (!appointment || appointment.agencyId !== item.agencyId || appointment.providerUserId !== plan.providerId || stamp(appointment.startAt) !== item.startAt || stamp(appointment.endAt) !== item.endAt) throw fail('This appointment changed. Review it individually.', 409);
            await authorizeAppointment(actor, appointment);
            if (plan.notificationsOnly && !isCanceled(appointment.status)) throw fail('This session is no longer canceled. Review it individually.', 409);
            if ((plan.notificationsOnly || !isCanceled(appointment.status)) && (stamp(appointment.updatedAt) !== item.source.updatedAt || JSON.stringify(await deps.participants(item.id)) !== JSON.stringify(item.source.participants))) throw fail('This appointment or its recipients changed. Review it individually.', 409);
            if (utc(appointment.startAt) <= deps.now() && !isCanceled(appointment.status)) throw fail('This appointment has started. Review it individually.', 409);
            for (const c of item.clients || []) {
              const fresh = await deps.contacts(c.clientId, item.agencyId, plan.contactChoices?.[c.clientId], { required: plan.facts.notificationMode !== 'none', allowMissingEmail: true });
              if (JSON.stringify(fresh.contacts) !== JSON.stringify(c.contacts)) throw fail('This client’s contacts changed. Review the session individually.', 409);
            }
            if (plan.scopeMode === 'forward' && isCanceled(appointment.status)) {
              const { getAppointmentChangeWorkflow } = await import('./appointmentChangeWorkflow.service.js');
              const workflow = await getAppointmentChangeWorkflow(item.id);
              if (workflow?.facts?.reviewedCancellationToken !== token) {
                results[item.key] = { status: 'skipped', message: 'Already canceled outside this review.' };
                continue;
              }
            }
            const facts = {...(item.facts || { ...plan.facts, followUpAfterAt: plan.scopes.find(s => s.agencyId === item.agencyId)?.end }),...reviewedProof};
            const completed = await (plan.notificationsOnly ? deps.notifyAppointment : deps.completeAppointment)(item.id, facts, plan.notificationsOnly ? actor.id : { actorUserId: actor.id, actorRole: actor.role });
            delivery = plan.notificationsOnly ? completed : completed.notificationDelivery || completed.result?.notificationDelivery;
          } else if (item.kind === 'office_reservation') {
            const released = await deps.releaseRoom(item, {actorId: actor.id, providerId: plan.providerId, now: deps.now()});
            results[item.key] = { status: 'completed', officeReservation: released };
          } else if (item.kind === 'participation') {
            delivery = await deps.updateParticipation(item, actor.id);
          } else if (item.kind === 'school_roster') {
            delivery = await deps.notifyRoster(plan.deferredToken || token, item, actor.id, { suppressed: plan.facts.notificationMode === 'none',...reviewedProof });
          } else if (item.kind === 'school') {
            if (plan.scopeMode === 'sessions' && plan.items.some(i => i.kind === 'appointment' && i.agencyId === item.agencyId && i.date === item.date && results[i.key]?.status !== 'completed')) throw fail('Finish the selected session cancellations before sending this school notice.', 409);
            delivery = plan.facts.notificationMode === 'none' ? { suppressed: 1, sent: 0 } : await deps.notifySchool(plan.deferredToken || token, {...item,...reviewedProof}, actor.id);
          } else if (['meeting', 'supervision'].includes(item.kind)) {
            const table = item.kind === 'meeting' ? 'provider_schedule_events' : 'supervision_sessions';
            const [[current]] = await conn.execute(`SELECT * FROM ${table} WHERE id=?`, [item.id]);
            const host = item.kind === 'meeting' ? 'provider_id' : 'supervisor_user_id';
            if (!current || Number(current[host]) !== plan.providerId || Number(current.agency_id) !== item.agencyId || stamp(current.start_at) !== item.source.startAt || stamp(current.end_at) !== item.source.endAt || current.finalized_at || current.meeting_completed_at || current.live_started_at) throw fail('This meeting changed. Review it individually.', 409);
            if (current.status !== 'CANCELLED' && stamp(current.updated_at) !== item.source.updatedAt) throw fail('This meeting changed. Review it individually.', 409);
            const [attendees] = await conn.execute(item.kind === 'meeting'
              ? 'SELECT user_id FROM provider_schedule_event_attendees WHERE event_id=? ORDER BY user_id'
              : "SELECT user_id,status FROM supervision_session_attendees WHERE session_id=? AND status NOT IN ('REMOVED','WITHDRAWN','CANCELLED') ORDER BY user_id", [item.id]);
            if (JSON.stringify(attendees) !== JSON.stringify(item.source.attendees)) throw fail('This meeting’s participants changed. Review it individually.', 409);
            if (current.status !== 'CANCELLED' && utc(item.startAt) <= deps.now()) throw fail('This meeting has started. Review it individually.', 409);
            const canceled = await deps.cancelMeetings({ kind: item.kind, eventId: item.id, scope: 'single', actorUserId: actor.id, cancelReason: plan.facts.clientFacingReason });
            // Snapshot fallback recovers delivery after cancellation succeeded but the response was interrupted.
            const rows = canceled.rows.length ? canceled.rows : [item.meetingSnapshot];
            delivery = plan.facts.notificationMode === 'none' ? { suppressed: 1, sent: 0 }
              : await deps.notifyMeetings(rows.map(r => ({ ...r, cancel_reason: plan.facts.clientFacingReason })), 'cancelled', { scope: 'single' });
          } else {
            const table = tables[item.kind];
            const [[current]] = await conn.execute(`SELECT * ${item.kind === 'weekly' ? ",DATE_FORMAT(start_date,'%Y-%m-%d') start_date,DATE_FORMAT(end_date,'%Y-%m-%d') end_date" : ''} FROM ${table} WHERE id=? AND agency_id=? AND provider_id=?`, [item.id, item.agencyId, plan.providerId]);
            // A removed occurrence is already complete. Never re-create or remove a sibling occurrence.
            const removed = !current || (item.kind === 'weekly' ? !availabilityOccursOn(current, item.date || plan.date) : !Number(current.is_active));
            if (!removed) {
              if (item.kind === 'weekly' && (current.start_time !== item.source.start || current.end_time !== item.source.end || current.frequency !== item.source.frequency)) throw fail('This recurring opening changed. Review it individually.', 409);
              if (item.kind !== 'weekly' && (stamp(current.start_at) !== item.startAt || stamp(current.end_at) !== item.endAt)) throw fail('This opening changed. Review it individually.', 409);
              await deps.editPublication({ agencyId: item.agencyId, providerId: plan.providerId, kind: item.kind, id: item.id, action: 'delete', scope: 'single', occurrenceDate: item.date || plan.date });
            }
          }
          results[item.key] ||= { status: 'completed', notificationDelivery: delivery || null };
        } catch (error) {
          results[item.key] = { status: 'failed', message: error.status ? error.message : 'Could not complete this item. Retry or open the event to review.' };
        }
      }
      row.status = plan.items.some(i => !results[i.key]) ? 'processing' : Object.values(results).some(r => r.status === 'failed') ? 'partial' : 'completed';
      await conn.execute('UPDATE provider_day_cancellations SET results_json=?,status=? WHERE token=?', [JSON.stringify(results), row.status, token]);
      // Versioned server plans prevent retroactive notices for cancellations already completed before this workflow existed.
      if (row.status !== 'processing' && plan.contactFollowUpVersion === 1 && plan.facts.notificationMode !== 'none') {
        for (const agencyId of [...new Set(plan.scopes.map(scope=>Number(scope.agencyId)))]) {
          const key = `contact_followup:${agencyId}`;
          if (results[key]?.status === 'sending') {
            results[key] = {status:'held',message:'Contact follow-up delivery was interrupted. Review Communications before sending again.'};
            await conn.execute('UPDATE provider_day_cancellations SET results_json=?,status=? WHERE token=?', [JSON.stringify(results),row.status,token]);
          }
          if (results[key]) continue;
          // Persist before transport so an interrupted request cannot send the summary twice.
          results[key] = {status:'sending'};
          await conn.execute('UPDATE provider_day_cancellations SET results_json=?,status=? WHERE token=?', [JSON.stringify(results),row.status,token]);
          try { results[key] = await deps.contactFollowUp({token,plan,results,agencyId,actorUserId:actor.id}); }
          catch (error) { results[key] = {status:'held',message:'The cancellation is recorded. Contact follow-up email needs review in Communications.'}; }
          await conn.execute('UPDATE provider_day_cancellations SET results_json=?,status=? WHERE token=?', [JSON.stringify(results),row.status,token]);
        }
      }
      if (plan.notificationsOnly && row.status === 'completed' && !Object.values(results).some(r => r?.notificationDelivery && (r.notificationDelivery.held || r.notificationDelivery.failed || r.notificationDelivery.skipped))) await deps.completeTask(plan.deferredToken);
      return response(row, plan, results);
    } finally {
      for (const key of locks.reverse()) await conn.execute('SELECT RELEASE_LOCK(?)', [key]).catch(() => {});
      conn.release();
    }
  }
  async function deferredInventory(plan, actor, authorizeAppointment) {
    const items = [];
    const composeLetter = deps.composeLetter || createAbsenceLetterComposer();
    for (const saved of plan.items.filter(i => i.kind === 'appointment')) {
      const a = await deps.getAppointment(saved.id);
      if (!a || !isCanceled(a.status) || Number(a.agencyId) !== Number(saved.agencyId) || Number(a.providerUserId) !== plan.providerId) throw fail('A canceled session changed. Review it individually.', 409);
      await authorizeAppointment(actor, a);
      const clients = [];
      for (const p of await deps.participants(a.id)) if (p.clientId && !clients.some(c => c.clientId === p.clientId)) clients.push(await deps.contacts(p.clientId, a.agencyId, plan.contactChoices?.[p.clientId], { required: plan.messagesReviewed }));
      let fallback = saved.message;
      if (saved.facts?.providerAuthored !== plan.facts.providerAuthored || (!plan.messages?.[saved.key] && plan.facts.followUpMessage)) {
        const generated = await deps.cancellationMessage({ ...a, sourceTimezone: saved.timeZone }, plan.facts);
        const letter = { urgent: plan.facts.urgent, providerAuthored: plan.facts.providerAuthored,
          providerName: a.providerName || await deps.providerName(plan.providerId), clientName: clients.length === 1 ? clients[0].clientName : null,
          schoolName: await deps.schoolName(a), date: saved.date, when: `${generated.when} (${saved.timeZone})`, reason: plan.facts.clientFacingReason, reasonCategory: plan.facts.reasonCategory, note: plan.facts.followUpMessage };
        const [guardian, client] = await Promise.all([composeLetter({ ...letter, audience: 'guardian' }), composeLetter({ ...letter, audience: 'client' })]);
        fallback = { ...guardian, guardian, client };
      }
      const message = reviewedMessage(plan.messages?.[saved.key], fallback);
      items.push({ ...saved, clients, message, source: { ...saved.source, updatedAt: stamp(a.updatedAt), participants: await deps.participants(a.id), contacts: clients.map(c => c.contacts) },
        facts: { ...saved.facts, ...plan.facts, notificationMode: 'send', reviewedCancellation: true, reviewedMessage: message,
          notificationRecipients: clients.map(c => ({ clientId: c.clientId, mode: c.mode, channels: c.channels, recipients: c.recipients })) } });
    }
    // Deferred outreach stays limited to the roster reviewed at cancellation, never newly assigned families.
    for (const saved of plan.items.filter(i => i.kind === 'school_roster')) {
      const rows = await deps.roster({ agencyId: saved.agencyId, providerId: plan.providerId, date: saved.date });
      const row = rows.find(r => Number(r.client_id) === saved.clientId && Number(r.school_id) === saved.schoolId);
      if (!row) throw fail('A school-day assignment changed. Review that family separately.', 409);
      items.push({ ...await deps.rosterReview(row, { agencyId: saved.agencyId, providerId: plan.providerId, date: saved.date, timeZone: saved.timeZone,
        windowStart: plan.windowStart ? saved.startAt : null, windowEnd: plan.windowStart ? saved.endAt : null,
        reason: plan.facts.clientFacingReason, choices: plan.contactChoices?.[saved.clientId], message: plan.messages?.[saved.key],
        required: plan.messagesReviewed, urgent: plan.facts.urgent, providerAuthored: plan.facts.providerAuthored, reasonCategory: plan.facts.reasonCategory, absenceSource: plan.facts.absenceSource, composeLetter, followUpAction: plan.facts.followUpAction, followUpMessage: plan.facts.followUpMessage }),
        timeZone: saved.timeZone, startAt: saved.startAt, endAt: saved.endAt });
    }
    const refreshSchoolNotices = !plan.unsentRecovery && (plan.facts.absenceSource === 'planned_out' ? plan.facts.cancelScopes?.includes('school') === true : plan.facts.urgent !== false);
    for (const scope of refreshSchoolNotices ? plan.scopes : []) for (const school of await deps.schools({ providerId: plan.providerId, agencyId: scope.agencyId, date: scope.date || plan.date, reason: plan.facts.clientFacingReason, reasonCategory: plan.facts.reasonCategory, providerAuthored: plan.facts.providerAuthored, wholeDay: plan.scopeMode === 'days', note: plan.facts.followUpMessage, composeLetter: plan.messagesReviewed || plan.facts.notificationMode === 'none' ? null : composeLetter })) {
      if (plan.schoolId && Number(school.id) !== plan.schoolId) continue;
      if (plan.scopeMode === 'sessions' && !items.some(i => i.agencyId === scope.agencyId && i.date === (scope.date || plan.date))) continue;
      items.push({ ...deps.schoolReview(school, plan.schoolChoices?.[school.key], false), source: { recipients: school.recipients }, timeZone: scope.timeZone });
    }
    return { items, unchanged: [], fingerprint: fingerprint(items) };
  }
  async function previewDeferred(input, actor, authorize, authorizeAppointment) {
    const sourceToken=input.unsentToken || input.deferredToken;
    const [[source]] = await db.execute('SELECT * FROM provider_day_cancellations WHERE token=?', [sourceToken]);
    if (!source) throw fail('Cancellation follow-up not found.', 404);
    const original = JSON.parse(deps.decrypt(typeof source.plan_json === 'string' ? source.plan_json : JSON.stringify(source.plan_json)));
    if (Number(input.providerId) !== original.providerId) throw fail('Cancellation follow-up not found.', 404);
    await authorize(actor, original.providerId, original.scopes.map(s => s.agencyId));
    if (original.scopeMode === 'forward') throw fail('Forward cancellations have no deferred notices.', 409);
    if (source.status !== 'completed' || (!input.unsentToken && original.facts.notificationMode !== 'none')) throw fail('Finish canceling these sessions before reviewing their emails.', 409);
    const results = parse(source.results_json) || {};
    const unsentItems=original.items.filter(item=>confirmedUnsentFamily(item,results[item.key]));
    if (input.unsentToken && !unsentItems.length) throw fail('No confirmed unsent family notices are available. Review Communications before retrying uncertain or previously sent messages.',409);
    const plan = { ...original, contactFollowUpVersion:1, notificationsOnly: true, unsentRecovery:!!input.unsentToken,deferredToken: sourceToken,
      items: input.unsentToken ? unsentItems : original.items.filter(i => i.kind !== 'appointment' || results[i.key]?.status === 'completed'),
      facts: { ...original.facts, providerAuthored: original.facts.providerAuthored === true && Number(actor.id) === original.providerId, notificationMode: 'send', suppressionReason: '' }, messagesReviewed: input.messagesReviewed === true,
      contactChoices: input.contactChoices || {}, schoolChoices: input.schoolChoices || {}, messages: input.messages || {} };
    Object.assign(plan, await deferredInventory(plan, actor, authorizeAppointment));
    for (const item of plan.items) item.emailPreviews = await deps.noticePreview(item);
    const row = { token: randomUUID(), status: 'preview' };
    await db.execute(`INSERT INTO provider_day_cancellations (token,provider_id,actor_user_id,cancellation_date,plan_json,results_json,expires_at)
      VALUES (?,?,?,?,?,'{}',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 MINUTE))`, [row.token, plan.providerId, actor.id, plan.date, deps.encrypt(JSON.stringify(plan))]);
    return response(row, plan, {});
  }
  async function completeFollowUp(token, { providerId, itemKey }, actor, authorize) {
    if (!/^[a-f0-9-]{36}$/.test(String(token)) || typeof itemKey !== 'string') throw fail('Invalid cancellation follow-up.');
    const connection = await db.getConnection();
    const lock = `day-cancel:${token}`;
    let acquired = false;
    try {
      const [[result]] = await connection.execute('SELECT GET_LOCK(?,5) AS acquired', [lock]);
      acquired = Number(result?.acquired) === 1;
      if (!acquired) throw fail('This cancellation is being updated. Try again.', 409);
      const [[row]] = await connection.execute('SELECT * FROM provider_day_cancellations WHERE token=? AND (actor_user_id=? OR provider_id=?)', [token, actor.id, actor.id]);
      if (!row || Number(row.provider_id) !== providerId) throw fail('Cancellation review not found.', 404);
      const plan = JSON.parse(deps.decrypt(typeof row.plan_json === 'string' ? row.plan_json : JSON.stringify(row.plan_json)));
      await authorize(actor, providerId, plan.scopes.map(scope => scope.agencyId));
      const results = parse(row.results_json) || {};
      const item = plan.items.find(item => item.key === itemKey);
      const saved = item && results[item.key];
      if (!['completed', 'partial'].includes(row.status) || saved?.status !== 'completed' ||
          !['failed','skipped','held'].some(key => Number(saved.notificationDelivery?.[key]) > 0)) throw fail('This item has no completed cancellation with a delivery issue to close.', 409);
      if (!saved.followUpHandled) {
        saved.followUpHandled = { actorUserId: actor.id, completedAt: deps.now().toISOString() };
        await connection.execute('UPDATE provider_day_cancellations SET results_json=?,status=? WHERE token=?', [JSON.stringify(results), row.status, token]);
      }
      return response(row, plan, results);
    } finally {
      try { if (acquired) await connection.execute('SELECT RELEASE_LOCK(?)', [lock]); }
      finally { connection.release(); }
    }
  }
  async function resume({ providerId, date, token }, actor, authorize) {
    dayBounds(date, 'UTC');
    const [rows] = await db.execute(`SELECT * FROM provider_day_cancellations WHERE provider_id=? AND (actor_user_id=?${token ? " OR (provider_id=? AND status IN ('partial','completed'))" : ''}) AND ${token ? "token=? AND status IN ('preview','processing','partial','completed')" : "status IN ('processing','partial','completed')"} ORDER BY id DESC LIMIT 100`, [providerId, actor.id, ...(token ? [actor.id, token] : [])]);
    // A multi-day absence must reopen from any reviewed date, including dates
    // before or after its original calendar anchor. Plans remain encrypted.
    for (const row of rows) {
      const plan=JSON.parse(deps.decrypt(typeof row.plan_json === 'string' ? row.plan_json : JSON.stringify(row.plan_json)));
      if ((!token && plan.scopeMode === 'forward') || !(plan.dates || [plan.date]).includes(date)) continue;
      await authorize(actor,plan.providerId,plan.scopes.map(s=>s.agencyId));
      return {review:response(row,plan,parse(row.results_json) || {})};
    }
    return { review:null };
  }
  async function plannedOutReview(input, token, actor, authorize) {
    if (!/^[a-f0-9-]{36}$/.test(String(token))) throw fail('Review the affected sessions and recipients before submitting Planned Out.',409);
    const [[row]] = await db.execute("SELECT * FROM provider_day_cancellations WHERE token=? AND actor_user_id=? AND status='preview'", [token,actor.id]);
    if (!row) throw fail('This Planned Out review is unavailable. Review it again.',409);
    const plan = JSON.parse(deps.decrypt(typeof row.plan_json === 'string' ? row.plan_json : JSON.stringify(row.plan_json)));
    await authorize(actor,plan.providerId,plan.scopes.map(s=>s.agencyId));
    const reviewedScopes = JSON.stringify(plan.facts.cancelScopes || null);
    const submittedScopes = JSON.stringify(normalizeCancelScopes(input.cancelScopes, { absenceSource: input.absenceSource || plan.facts.absenceSource, cancelScheduledItems: input.cancelScheduledItems !== false }));
    if (!plan.messagesReviewed || plan.facts.absenceSource !== 'planned_out' || utc(row.expires_at) <= deps.now()
      || plan.providerId !== Number(input.providerId) || JSON.stringify(plan.dates) !== JSON.stringify(input.dates)
      || reviewedScopes !== submittedScopes
      || (plan.agencyIds && JSON.stringify(plan.agencyIds) !== JSON.stringify([...new Set(input.agencyIds)].sort((a, b) => a - b)))
      || plan.scopes.some(s => !input.agencyIds.includes(s.agencyId) || s.timeZone !== input.timeZone)
      || (plan.windowStart || null) !== (input.windowStart || null) || (plan.windowEnd || null) !== (input.windowEnd || null)) throw fail('Planned Out changed or its review expired. Review the affected items again.',409);
    return response(row,plan,{});
  }
  return { preview, apply, resume, completeFollowUp, plannedOutReview };
}

export default createDayCancellationService();
