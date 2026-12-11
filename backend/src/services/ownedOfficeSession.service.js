import { bookingNoticePreferenceFacts, recurringBookingNoticeFacts } from '../utils/recurringBookingNotice.js';
import { queueOfficeEventGoogleSync } from './providerAssignmentGoogleSync.service.js';
import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import Appointment from '../models/Appointment.model.js';
import BookingPackage from '../models/BookingPackage.model.js';
import OfficeScheduleMaterializer from './officeScheduleMaterializer.service.js';
import { assertAppointmentClients, ensureAppointmentClinicalLink } from './appointmentClinicalLink.service.js';
import { withClientSchedulingLock } from './clientSchedulingGuard.service.js';
import { assertAppointmentWindowAvailable } from './appointmentConflict.service.js';
import { createAppointment, getAppointmentBundle } from './appointment.service.js';
import { scheduleSessionNotifications } from './sessionNotification.service.js';
import { appointmentScheduleNotices } from './appointmentScheduleNotice.service.js';
import { normalizeCustomSessionReminders, validateCustomReminderChannels } from './appointmentNotificationCustomization.service.js';
import { expandAppointmentRecurrence } from '../utils/appointmentRecurrence.js';
import { clientScheduleInstantToUtcMysql, utcMysqlToIso, utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { withinOfficeRecordWindow } from '../utils/officeRecordWindow.js';
import { insertOwnedOfficeRemainder, keepUnusedReservationSegments, materializeOfficeRemainder } from './officeReservationSegments.service.js';
import { canUseOfficeSessionEvent } from '../utils/officeSessionRoom.js';
import { officeSessionGapSql } from '../utils/officeSessionGap.js';
import { roomBlockForSession } from '../utils/officeSessionWindow.js';
import { adjacentOfficeHour, canReserveExtension } from './officeRoomExtension.service.js';
import { activeOfficeAppointmentStatuses, officeReservationVisitSql, projectOwnedOfficeRemainder } from '../utils/officeReservationRemainder.js';

const sqlTime = value => value instanceof Date ? value.toISOString().slice(0, 19).replace('T', ' ') : String(value || '').replace('T', ' ').replace(/Z$/, '').slice(0, 19);
const parse = value => typeof value === 'string' ? JSON.parse(value || '{}') : value || {};
const fail = (message, extra = {}) => Object.assign(new Error(message), { status: 409, code: 'RESERVED_OFFICE_SESSION_CONFLICT', ...extra });
const owned = (event, providerId) => event && Number(event.booked_provider_id || event.assigned_provider_id) === Number(providerId)
  && event.slot_state !== 'COMPANY_HOLD';

export function ownedOfficeSessionOccurrences({ startAt, endAt, timeZone, recurrence, occurrenceCount, occurrenceStarts }) {
  return expandAppointmentRecurrence({ startAt: utcMysqlToIso(startAt), endAt: utcMysqlToIso(endAt), timeZone,
    recurrence, occurrenceCount: occurrenceCount || 1 }).map(row => {
      const start = clientScheduleInstantToUtcMysql(row.startAt, timeZone);
      const end = clientScheduleInstantToUtcMysql(row.endAt, timeZone);
      return { date: utcDateToZonedYmd(utcMysqlToIso(start), timeZone), startAt: start, endAt: end };
    }).filter(row => !occurrenceStarts || occurrenceStarts.includes(row.startAt));
}
// Only use a continuous, unambiguous set of rows in this room. A session may
// straddle the remainder of one reservation and the next hourly assignment.
async function reservationFor(db, input, occurrence, { lock = false, allowExtension = input.allowRoomExtension } = {}) {
  const { startAt, endAt } = occurrence;
  const timeZone = input.office.timezone || 'America/Denver';
  const block = allowExtension ? roomBlockForSession(startAt, endAt, timeZone) : null;
  const [rows] = await db.execute(`SELECT e.*, ${officeSessionGapSql()} AS office_gap_blocked,
      EXISTS(SELECT 1 FROM appointments a WHERE a.office_event_id=e.id) AS has_appointment,
      ${officeReservationVisitSql}
    FROM office_events e WHERE office_location_id=? AND room_id=?
      AND end_at>? AND start_at<? AND COALESCE(UPPER(e.status),'') NOT IN ('CANCELLED','CANCELED')
    ORDER BY start_at,id ${lock ? 'FOR UPDATE' : ''}`,
    [input.office.id, input.roomId, startAt, block?.endAt || endAt]);
  const parts = rows.map(row => projectOwnedOfficeRemainder(row, input.providerId, occurrence))
    .filter(row => sqlTime(row.start_at) < endAt && sqlTime(row.end_at) > startAt)
    .sort((a, b) => sqlTime(a.start_at).localeCompare(sqlTime(b.start_at)));
  if (!parts.length || sqlTime(parts[0].start_at) > startAt) return null;
  for (let index = 1; index < parts.length; index++) {
    if (sqlTime(parts[index].start_at) !== sqlTime(parts[index - 1].end_at)) return null;
  }
  const event = { ...parts[0], parts };
  if (sqlTime(parts.at(-1).end_at) >= endAt) return event;
  if (!block || !usableReservation(event, input)) return null;
  const extension = adjacentOfficeHour(rows, parts, block, startAt, endAt, timeZone);
  if (!extension || !await canReserveExtension(db, {
    officeId: input.office.id, roomId: input.roomId, providerId: input.providerId, timeZone, extension
  })) return null;
  return { ...event, extension };
}

async function roomHasOtherVisit(db, roomId, { startAt, endAt }, appointmentId = null) {
  const [[visit]] = await db.execute(`SELECT id FROM appointments WHERE room_id=? AND start_at<? AND end_at>?
    AND status IN ${activeOfficeAppointmentStatuses} AND (? IS NULL OR id<>?) LIMIT 1`,
  [roomId, endAt, startAt, appointmentId, appointmentId]);
  return !!visit;
}

function usableReservation(event, input) {
  const key = ownedOfficeSessionBookingKey(input);
  return event?.parts.every(part => {
    const context = parse(part.session_context_json);
    if (!owned(part, input.providerId) || ['staff','borrowed','vacant'].includes(context.roomOccupancy)
      || (context.reservedSessionBookingKey && context.reservedSessionBookingKey !== key)) return false;
    // A buffer has no appointment of its own and remains reserved for its owner.
    return canUseOfficeSessionEvent({ ...part, office_gap_blocked: 0 }, input.providerId, input.recurrence);
  });
}

function continuationIsIntact(part, lead, input) {
  const context = parse(part.session_context_json);
  return owned(part, input.providerId) && Number(context.officeSessionLeadEventId) === Number(lead.id)
    && !part.client_id && !part.clinical_session_id && !part.billing_context_id && !part.note_context_id
    && !part.has_appointment && !part.status_outcome && part.status === 'BOOKED';
}

async function materializeReservationRemainders(db, event, occurrence, input) {
  for (const part of event.parts) {
    if (part.reservationRemainder) await materializeOfficeRemainder(db, part.reservationRemainder, input.actorUserId);
  }
  const actual = await reservationFor(db, input, occurrence, { lock: true, allowExtension: false });
  if (!usableReservation(actual, input) || actual.parts.some(part => part.reservationRemainder)) {
    throw fail('The room reservation changed while preparing its unused time.');
  }
  return actual;
}

async function prepareSegments(db, event, occurrence, input, context) {
  const block = roomBlockForSession(occurrence.startAt, occurrence.endAt, input.office.timezone || 'America/Denver');
  for (const part of event.parts) {
    const from = sqlTime(part.start_at);
    const to = sqlTime(part.end_at);
    const start = from > occurrence.startAt ? from : occurrence.startAt;
    const end = to < occurrence.endAt ? to : occurrence.endAt;
    const padding = { startAt: from > block.startAt ? from : block.startAt,
      endAt: to < block.endAt ? to : block.endAt, leadEventId: event.id };
    if (!await keepUnusedReservationSegments(db, part, start, end, input.actorUserId, padding)) {
      throw fail('The reservation changed while preparing the session.');
    }
    if (part.id !== event.id) {
      await db.execute(`UPDATE office_events SET status='BOOKED',slot_state='ASSIGNED_BOOKED',booked_provider_id=?,
        google_sync_status='PENDING',session_context_json=JSON_SET(COALESCE(session_context_json,JSON_OBJECT()),
          '$.reservationSegment',TRUE,'$.officeSessionLeadEventId',CAST(? AS UNSIGNED)) WHERE id=?`, [input.providerId, event.id, part.id]);
    }
  }
  await db.execute('UPDATE office_events SET session_context_json=? WHERE id=?',
    [JSON.stringify({ ...context, reservationSegment: true }), event.id]);
}

async function prepareRoomWindow(input, occurrence) {
  const found = await reservationFor(pool, input, occurrence, { allowExtension: false });
  if (found) return found;
  const timeZone = input.office.timezone || 'America/Denver';
  const block = roomBlockForSession(occurrence.startAt, occurrence.endAt, timeZone);
  const date = utcDateToZonedYmd(utcMysqlToIso(occurrence.startAt), timeZone);
  await OfficeScheduleMaterializer.materializeWeek({ officeLocationId: input.office.id,
    weekStartRaw: date, createdByUserId: input.actorUserId,
    reservationWindow: { date, startAt: block.startAt, endAt: block.endAt, roomId: input.roomId } });
  return reservationFor(pool, input, occurrence);
}

export async function reviewOwnedOfficeRoom(input, occurrence) {
  const event = await prepareRoomWindow(input, occurrence);
  const visit = await roomHasOtherVisit(pool, input.roomId, occurrence);
  if (!visit && usableReservation(event,input) && (event.reservationRemainder || !await Appointment.findByOfficeEventId(event.id))) return null;
  return { key: `room:${event?.id || 0}:${occurrence.startAt}`,
    reason: visit ? 'another appointment uses the room during this session'
      : 'the provider’s room reservation cannot cover this session with the available room time', allowOverlap: false };
}

export function ownedOfficeSessionBookingKey(input) {
  return createHash('sha256').update(JSON.stringify([input.agencyId, input.providerId, input.clientId, input.roomId,
    input.startAt, input.endAt, input.recurrence, input.occurrenceCount || 1])).digest('hex');
}

export async function findOwnedOfficeSessionReservation(input) {
  if (!input.roomId || !input.clientId || input.appointmentId || input.appointmentSeriesId) return null;
  const occurrences = ownedOfficeSessionOccurrences({ ...input, timeZone: input.office.timezone || 'America/Denver' });
  if (!occurrences.length) return null;
  const first = input.allowRoomExtension ? await prepareRoomWindow(input, occurrences[0])
    : await reservationFor(pool, input, occurrences[0]);
  // Immediate bookings have their own retry identity; do not reinterpret them as standing reservations.
  if (!owned(first, input.providerId)) return null;
  const context = parse(first.session_context_json);
  if (context.reservedSessionBookingKey === ownedOfficeSessionBookingKey(input)) return first;
  if (context.immediateBookingKey || context.officeSessionLeadEventId) return null;
  return first.parts.every(part=>owned(part,input.providerId)) ? first : null;
}

/** Scheduling a client uses the provider's room reservation; it does not request or reassign the room. */
export async function bookSessionInOwnedOffice(input) {
  if (!input.roomId || !input.clientId || input.appointmentId || input.appointmentSeriesId) return null;
  const occurrences = ownedOfficeSessionOccurrences({ ...input, timeZone: input.office.timezone || 'America/Denver' });
  if (!await findOwnedOfficeSessionReservation(input)) return null; // New/unassigned room requests keep their approval workflow.
  const progress = async (phase, completed = 0, appointments = undefined) => input.onProgress?.({ phase, completed, total: occurrences.length, appointments });
  return withClientSchedulingLock([input.clientId], async () => {
    const timeZone = input.office.timezone || 'America/Denver';
    if (occurrences.some(row => !withinOfficeRecordWindow(row.date, timeZone))) throw fail('Choose session dates within the next year.');
    // Generate only missing reservation weeks, before taking the room writer's lock.
    await progress('preparing');
    for (const [index, occurrence] of occurrences.entries()) {
      await prepareRoomWindow(input, occurrence);
      await progress('preparing', index + 1);
    }
    const db = await pool.getConnection();
    const lockName = OfficeEvent.lockNameForSlot({ roomId: input.roomId });
    let locked = false;
    const linked = [];
    const selected = [];
    let bookingSource;
    try {
      const [[lock]] = await db.execute('SELECT GET_LOCK(?,8) AS acquired', [lockName]);
      locked = Number(lock?.acquired) === 1;
      if (!locked) throw fail('This room is being updated. Retry this booking shortly.');
      const customReminders = normalizeCustomSessionReminders(input.customReminders || []);
      await validateCustomReminderChannels(input.agencyId, customReminders);
      await assertAppointmentClients(input.agencyId, [{ clientId: input.clientId }]);
      const key = ownedOfficeSessionBookingKey(input);
      bookingSource = `reserved_office_session:${key.slice(0, 32)}`;
      const [savedVisits] = await db.execute(`SELECT id,start_at,end_at FROM appointments
        WHERE agency_id=? AND provider_user_id=? AND source=?`, [input.agencyId, input.providerId, bookingSource]);
      const starts = new Map(occurrences.map(row => [row.startAt, row.endAt]));
      if (savedVisits.some(visit => starts.get(sqlTime(visit.start_at)) !== sqlTime(visit.end_at))) {
        throw fail('A saved session was moved or changed after this booking began. Review the existing visits before booking the remaining dates.');
      }
      const savedByStart = new Map(savedVisits.map(visit => [sqlTime(visit.start_at), Number(visit.id)]));
      await progress('checking');
      // Check every requested date before creating any appointment or modifying a reservation.
      for (const occurrence of occurrences) {
        const event = await reservationFor(db, input, occurrence);
        if (!owned(event, input.providerId)) throw fail(`Your room reservation does not cover ${occurrence.date}. Choose dates and times reserved to you.`, { blockedDate: occurrence.date });
        const context = parse(event.session_context_json);
        const appointment = event.reservationRemainder ? null : await Appointment.findByOfficeEventId(event.id);
        const savedId = savedByStart.get(occurrence.startAt);
        if (savedId && savedId !== Number(appointment?.id)) {
          throw fail('A saved session’s room or status changed. Review that session before retrying the series.', { blockedDate: occurrence.date });
        }
        const resume = context.reservedSessionBookingKey === key || appointment?.source === bookingSource;
        await input.checkReservation?.({ db, event, resume });
        if (!resume && (event.client_id || event.clinical_session_id || appointment)) {
          throw fail(`Your room already contains a client session on ${occurrence.date}. Open that appointment to edit it.`, { blockedDate: occurrence.date });
        }
        if (resume && (event.parts.slice(1).some(part => !continuationIsIntact(part, event, input))
            || (context.reservedSessionBookingKey && context.reservedSessionBookingKey !== key)
            || (event.client_id && Number(event.client_id) !== Number(input.clientId)))) {
          throw fail('A saved room segment changed. Open the appointment before retrying.', { blockedDate: occurrence.date });
        }
        if (!resume && !usableReservation(event,input)) throw fail(`Your room reservation is not available on ${occurrence.date}.`,{blockedDate:occurrence.date});
        if (await roomHasOtherVisit(db, input.roomId, occurrence, appointment?.id || null)) {
          throw fail(`Another appointment occupies this room at the requested time on ${occurrence.date}.`, { blockedDate: occurrence.date });
        }
        if (appointment && (Number(appointment.agencyId) !== Number(input.agencyId)
            || Number(appointment.providerUserId) !== Number(input.providerId)
            || !['scheduled', 'confirmed', 'client_confirmed'].includes(appointment.status))) throw fail('The existing session changed. Open it before retrying.');
        await assertAppointmentWindowAvailable(db, { agencyId: input.agencyId, providerUserId: input.providerId,
          startAt: occurrence.startAt, endAt: occurrence.endAt, officeEventId: event.id,
          acknowledgedGroupSupervision: input.acknowledgedGroupSupervision,
          acknowledgedTimeConflicts: input.acknowledgedTimeConflicts, status: 'scheduled', sourceTimezone: timeZone }, appointment?.id || null);
        selected.push({ occurrence, event, context, appointment });
        await progress('checking', selected.length);
      }
      if (input.packageEntitlementId) {
        const entitlement = await BookingPackage.findEntitlementById(input.packageEntitlementId, input.agencyId);
        const needed = selected.filter(row => !row.appointment).length;
        if (!entitlement || Number(entitlement.clientId) !== Number(input.clientId) || (needed && (entitlement.status !== 'ACTIVE' || Number(entitlement.sessionsRemaining) < needed))) {
          throw fail(`The selected package needs ${needed} available sessions for this booking.`);
        }
      }
      await progress('saving');
      for (const row of selected) {
        const { occurrence } = row;
        let event = row.event;
        if (row.appointment && row.context.reservedSessionBookingComplete) {
          linked.push(row.appointment);
          if (input.refreshCompletedCalendars) await queueOfficeEventGoogleSync(event.id);
          await progress('saving', linked.length, linked); continue;
        }
        const context = { ...row.context, agencyId: input.agencyId, clientId: input.clientId, bookingSource: 'reserved_office_session',
          schedulingConflictDecision:input.schedulingConflictDecision || null,
          reservedSessionBookingKey: key, reservedSessionBookingFrequency: input.recurrence || 'ONCE', schedulingNotes: input.notes || null, notificationMode: input.notificationMode || 'default', customReminders,
          tenantServiceId: input.tenantServiceId || null, packageEntitlementId: input.packageEntitlementId || null,
          ...(event.parts.length > 1 || event.extension ? {officeBlockStartAt:occurrence.startAt,officeBlockEndAt:occurrence.endAt} : {}),
          sessionStartAt: occurrence.startAt, sessionEndAt: occurrence.endAt, reservationSegment: true,
          othersPresentNames: input.othersPresentNames || null };
        let appointment = row.appointment;
        if (!appointment && !row.context.reservedSessionBookingKey) {
          await db.beginTransaction();
          try {
            const current = await reservationFor(db, input, occurrence, { lock: true });
            if (!usableReservation(current, input) || current.parts.length !== event.parts.length
                || current.parts.some((part, index) => part.id !== event.parts[index].id)) throw fail('This reservation changed before the session was saved. Refresh the schedule.');
            if (current.extension) {
              await insertOwnedOfficeRemainder(db, { office_location_id: input.office.id, room_id: input.roomId,
                booked_provider_id: input.providerId, source: 'PROVIDER_REQUEST', session_context_json: { agencyId: input.agencyId } },
              current.extension.startAt, current.extension.endAt, input.actorUserId);
            }
            if (current.extension || current.parts.some(part => part.reservationRemainder)) {
              event = await materializeReservationRemainders(db, current, occurrence, input);
              row.event = event;
            }
            await prepareSegments(db, event, occurrence, input, context);
            await db.commit();
          } catch (error) { await db.rollback(); throw error; }
        }
        if (!appointment) appointment = await createAppointment({ agencyId: input.agencyId, providerUserId: input.providerId,
          startAt: `${occurrence.startAt.replace(' ', 'T')}Z`, endAt: `${occurrence.endAt.replace(' ', 'T')}Z`, timeZone,
          officeEventId: event.id, officeLocationId: input.office.id, roomId: input.roomId,
          modality: input.modality, serviceCode: input.serviceCode, serviceLocationId: input.serviceLocationId,
          addonServiceCodes: input.addonServiceCodes || [], tenantServiceId: input.tenantServiceId, packageEntitlementId: input.packageEntitlementId,
          title: 'Client session', notes: input.notes, othersPresentNames: input.othersPresentNames, notificationMode: input.notificationMode || 'default', customReminders,
          source: bookingSource, createdByUserId: input.actorUserId, makeupForAppointmentId:input.makeupForAppointmentId ?? null, learningSubjectKey:input.learningSubjectKey ?? null, billing: input.billing || null,
          participants: [{ role: 'client', clientId: input.clientId, isBillingResponsible: true, receivesReminders: true }],
          ensureContext: false, deferScheduleNotice: true, acknowledgedGroupSupervision: input.acknowledgedGroupSupervision, acknowledgedTimeConflicts: input.acknowledgedTimeConflicts });
        linked.push(appointment);
        context.appointmentId = appointment.id;
        // Keep the standing owner, plan, room and time. Only the clinical occurrence gets its selected agency.
        await pool.execute(`UPDATE office_events SET client_id=?,booked_provider_id=?,status='BOOKED',slot_state='ASSIGNED_BOOKED',
          appointment_type_code='SESSION',service_code=?,modality=?,service_location_id=?,notes=?,session_context_json=?
          WHERE id=? AND (client_id IS NULL OR client_id=?)`,
        [input.clientId, input.providerId, input.serviceCode, input.modality, input.serviceLocationId || null, input.notes || null, JSON.stringify(context), event.id, input.clientId]);
        await progress('saving', linked.length, linked);
        await ensureAppointmentClinicalLink(appointment.id, input.actorUserId);
      }
      // An interrupted series is retryable; notices are released only after every session is linked.
      await progress('finishing');
      for (const [index, row] of selected.entries()) {
        if (row.context.reservedSessionBookingComplete) { await progress('finishing', index + 1); continue; }
        const appointment = linked.find(a => Number(a.officeEventId) === Number(row.event.id));
        await scheduleSessionNotifications(appointment.id, { replace: true });
        await appointmentScheduleNotices.queue(appointment.id, { eventType: 'created', facts: { ...recurringBookingNoticeFacts(key, linked), ...bookingNoticePreferenceFacts(input.sendBookingNotice), schedulingConflictDecision: input.schedulingConflictDecision || null }, actorUserId: input.actorUserId });
        await queueOfficeEventGoogleSync(row.event.id);
        await pool.execute("UPDATE office_events SET session_context_json=JSON_SET(session_context_json,'$.reservedSessionBookingComplete',TRUE) WHERE id=?", [row.event.id]);
        await progress('finishing', index + 1);
      }
      OfficeScheduleMaterializer.invalidateOffice(input.office.id);
      return { ok: true, kind: 'auto_booked', officeEventId: selected[0].event.id,
        event: await OfficeEvent.findById(selected[0].event.id), appointment: await getAppointmentBundle(linked[0].id), appointmentIds: linked.map(a => a.id), skippedDates: input.skippedDates || [] };
    } catch (error) {
      // A dependency can fail after the canonical appointment was inserted. Keep its retry identity.
      for (const row of selected) {
        try {
          const saved = await Appointment.findByOfficeEventId(row.event.id);
          if (saved?.source === bookingSource && !linked.some(a => a.id === saved.id)) linked.push(saved);
        } catch { /* Preserve the original failure; the next retry rechecks the saved appointment. */ }
      }
      if (linked.length) { error.code = 'BOOKING_INCOMPLETE'; error.createdAppointmentIds = linked.map(a => a.id);
        error.message = `Part of this session series saved. Retry the same booking to finish linking it. ${error.message}`; }
      throw error;
    } finally {
      try { if (locked) await db.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
      finally { db.release(); }
    }
  });
}
