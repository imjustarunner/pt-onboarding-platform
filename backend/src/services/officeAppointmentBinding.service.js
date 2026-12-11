import { isAvailableOfficeRelease } from '../utils/officeClientCancellation.js';
import { withClientSchedulingLock, assertClientNotTerminated } from './clientSchedulingGuard.service.js';
import Client from '../models/Client.model.js';
import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import Appointment from '../models/Appointment.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import OfficeScheduleMaterializer from './officeScheduleMaterializer.service.js';
import { roomBlockForSession } from '../utils/officeSessionWindow.js';
import { utcMysqlToIso } from '../utils/zonedWallTime.util.js';
import { toMysqlUtcDateTime } from '../utils/officeEventDateTime.util.js';

const instant = (value) => value instanceof Date ? value.getTime() : Date.parse(String(value).replace(' ', 'T').replace(/Z?$/, 'Z'));
const fail = (message) => Object.assign(new Error(message), { status: 409 });

// An owned-room booking starts in its lead segment and can use one or more
// adjoining rows. Only a canonical appointment already bound to the lead can
// use those segments as proof of coverage.
async function matchesSegmentedSession(db, event, appointment, start, end) {
  const context = typeof event.session_context_json === 'string'
    ? JSON.parse(event.session_context_json) : event.session_context_json;
  const leadEnd = instant(event.end_at);
  if (context?.reservationSegment !== true || Number(appointment.officeEventId) !== Number(event.id)
    || Number(appointment.roomId) !== Number(event.room_id)
    || Number(appointment.officeLocationId) !== Number(event.office_location_id)
    || start !== instant(event.start_at) || start !== instant(context.sessionStartAt) || end !== instant(context.sessionEndAt)
    || !(start < leadEnd && leadEnd < end)) return false;
  const [rows] = await db.execute(`SELECT e.start_at,e.end_at FROM office_events e
    WHERE e.room_id=? AND e.office_location_id=? AND e.booked_provider_id=? AND e.status='BOOKED'
      AND e.slot_state='ASSIGNED_BOOKED' AND e.client_id IS NULL AND e.clinical_session_id IS NULL
      AND e.billing_context_id IS NULL AND e.note_context_id IS NULL AND e.status_outcome IS NULL
      AND CAST(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.officeSessionLeadEventId')) AS UNSIGNED)=?
      AND e.start_at<? AND e.end_at>?
      AND NOT EXISTS(SELECT 1 FROM appointments a WHERE a.office_event_id=e.id)
    ORDER BY e.start_at,e.id`,
  [event.room_id, event.office_location_id, appointment.providerUserId, event.id,
    toMysqlUtcDateTime(appointment.endAt), toMysqlUtcDateTime(event.end_at)]);
  let coveredThrough = leadEnd;
  for (const row of rows) {
    const segmentStart = instant(row.start_at);
    const segmentEnd = instant(row.end_at);
    if (segmentStart !== coveredThrough || !(segmentEnd > segmentStart && segmentEnd <= end)) return false;
    coveredThrough = segmentEnd;
  }
  return coveredThrough === end;
}

/** A room request decorates the existing appointment; it must not create a second session/debit. */
export async function bindOfficeEventToAppointment({ event, context, agencyId, clientId }) {
  if (!context.appointmentId && !context.appointmentSeriesId) return null;
  let id = Number(context.appointmentId || 0);
  if (context.appointmentSeriesId) {
    const [matches] = await pool.execute(`SELECT a.id FROM appointments a JOIN provider_schedule_events p ON p.id = a.provider_schedule_event_id
      WHERE p.recurrence_series_id = ? AND a.agency_id = ? AND a.provider_user_id = ? AND a.start_at = ? AND a.end_at = ?`,
      [context.appointmentSeriesId, agencyId, event.booked_provider_id || event.assigned_provider_id, event.start_at, event.end_at]);
    if (matches.length !== 1) throw fail('The room occurrence does not match exactly one session in the requested series');
    id = Number(matches[0].id);
  }
  const lockConnection = await pool.getConnection();
  const lockName = `appointment_office_binding:${id}`;
  let locked = false;
  try {
    const [[lock]] = await lockConnection.execute('SELECT GET_LOCK(?, 8) AS acquired', [lockName]);
    locked = Number(lock?.acquired) === 1;
    if (!locked) throw fail('This appointment is being assigned an office; retry the same request');
    const appointment = await Appointment.findById(id);
    const participants = appointment ? await Appointment.listParticipants(id) : [];
    if (!appointment || Number(appointment.agencyId) !== Number(agencyId)
        || Number(appointment.providerUserId) !== Number(event.booked_provider_id || event.assigned_provider_id)
        || !participants.some((p) => Number(p.clientId) === Number(clientId))
        || Number(appointment.packageEntitlementId || 0) !== Number(context.packageEntitlementId || 0)) throw fail('The office request does not match this appointment, provider, client, or package');
    const start = instant(appointment.startAt), end = instant(appointment.endAt);
    const matchesRoom = start === instant(event.start_at) && end === instant(event.end_at);
    const matchesRequestedSession = start === instant(context.sessionStartAt) && end === instant(context.sessionEndAt)
      && start >= instant(event.start_at) && end <= instant(event.end_at);
    if (!matchesRoom && !matchesRequestedSession && !await matchesSegmentedSession(lockConnection, event, appointment, start, end)) {
      throw fail('The room reservation must cover the saved session time');
    }
    if (appointment.officeEventId && Number(appointment.officeEventId) !== Number(event.id)) throw fail('This session already has an office reservation');
    if (!appointment.officeEventId) {
      if (!['scheduled', 'confirmed'].includes(appointment.status)) throw fail('Only upcoming appointments can acquire an office reservation');
      const [signed] = await clinicalPool.execute(`SELECT n.id FROM clinical_notes n JOIN clinical_sessions s ON s.id = n.clinical_session_id
        WHERE s.appointment_id = ? AND n.is_deleted = 0 AND n.provider_signed_at IS NOT NULL LIMIT 1`, [id]);
      if (signed.length) throw fail('This session already has a signed note; its office context cannot change');
    }
    // Attach all group members' existing encounters without replacing their notes or IDs.
    await clinicalPool.execute('UPDATE clinical_sessions SET office_event_id = ? WHERE appointment_id = ? AND agency_id = ?', [event.id, id, agencyId]);
    await Appointment.update(id, { officeEventId: event.id, officeLocationId: event.office_location_id, roomId: event.room_id });
    return { ...appointment, officeEventId: event.id };
  } finally {
    try { if (locked) await lockConnection.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
    finally { lockConnection.release(); }
  }
}

export async function bookOfficeForAppointmentRequest(input) {
  return withClientSchedulingLock([input.request.client_id], async () => {
    assertClientNotTerminated(await Client.findById(input.request.client_id),{allowInactive:true});
    return bookLockedOfficeRequest(input);
  });
}
async function bookLockedOfficeRequest({ request, context, rooms, office, selection, actorUserId }) {
  let appointments;
  if (context.appointmentSeriesId) {
    const [rows] = await pool.execute(`SELECT a.id FROM appointments a JOIN provider_schedule_events p ON p.id = a.provider_schedule_event_id
      WHERE p.recurrence_series_id = ? AND a.agency_id = ? AND a.provider_user_id = ? ORDER BY a.start_at`,
      [context.appointmentSeriesId, context.agencyId, request.requested_provider_id]);
    appointments = await Promise.all(rows.map((a) => Appointment.findById(a.id)));
  } else appointments = [await Appointment.findById(context.appointmentId)].filter(Boolean);
  if (!appointments.length) throw fail('No appointments match this office request');
  for (const a of appointments) {
    const participants = await Appointment.listParticipants(a.id);
    if (Number(a.agencyId) !== Number(context.agencyId) || Number(a.providerUserId) !== Number(request.requested_provider_id)
        || !participants.some((p) => Number(p.clientId) === Number(request.client_id)) || !['scheduled', 'confirmed'].includes(a.status)) throw fail('The requested sessions must belong to this provider, client, and agency');
    await OfficeScheduleMaterializer.materializeWeek({ officeLocationId: office.id, weekStartRaw: a.startAt instanceof Date ? a.startAt.toISOString().slice(0, 10) : String(a.startAt).slice(0, 10), createdByUserId: actorUserId, force: true });
  }
  const roomBlocks = new Map(appointments.map(a => {
    const startAt = utcMysqlToIso(a.startAt).slice(0, 19).replace('T', ' ');
    const endAt = utcMysqlToIso(a.endAt).slice(0, 19).replace('T', ' ');
    return [a.id, { ...roomBlockForSession(startAt, endAt, office.timezone || 'America/Denver'), sessionStartAt: startAt, sessionEndAt: endAt }];
  }));
  let chosen;
  let recoverable = new Map();
  for (const room of rooms) {
    let available = true;
    const roomRecoverable = new Map();
    for (const a of appointments) {
      const block = roomBlocks.get(a.id);
      const conflicts = await OfficeEvent.findActiveRoomConflicts({ roomId: room.id, startAt: block.startAt, endAt: block.endAt, excludeEventId: a.officeEventId });
      if (a.officeEventId) {
        const old = await OfficeEvent.findById(a.officeEventId);
        if (Number(old?.room_id) !== Number(room.id)) { available = false; break; }
      }
      const unrelated = conflicts.filter((e) => {
        let saved = e.session_context_json || {};
        if (typeof saved === 'string') { try { saved = JSON.parse(saved); } catch { saved = {}; } }
        if (Number(saved.appointmentId) === Number(a.id) && Number(saved.officeRequestId) === Number(request.id)
            && Number(e.client_id) === Number(request.client_id) && Number(e.booked_provider_id) === Number(request.requested_provider_id)) {
          roomRecoverable.set(a.id, e.id);
          return false;
        }
        return true;
      });
      if (unrelated.some((e) => e.status === 'BOOKED' || (Number(e.assigned_provider_id) !== Number(request.requested_provider_id) && !(appointments.length === 1 && isAvailableOfficeRelease(e))))) { available = false; break; }
    }
    if (available) { chosen = room; recoverable = roomRecoverable; break; }
  }
  if (!chosen) throw fail('No selected room is available for every session in this series');
  const linkedEventIds = [];
  try {
    for (const a of appointments) {
      const linkedId = a.officeEventId || recoverable.get(a.id);
      const block = roomBlocks.get(a.id);
      const bookingContext = { ...context, appointmentId: a.id, appointmentSeriesId: null, officeRequestId: request.id,
        sessionStartAt: block.sessionStartAt, sessionEndAt: block.sessionEndAt };
      const event = linkedId ? await OfficeEvent.findById(linkedId) : await OfficeEvent.createIfRoomOpen({
        officeLocationId: office.id, roomId: chosen.id, startAt: block.startAt, endAt: block.endAt,
        status: 'BOOKED', slotState: 'ASSIGNED_BOOKED', assignedProviderId: a.providerUserId, bookedProviderId: a.providerUserId,
        clientId: request.client_id, source: 'PROVIDER_REQUEST', notes: request.requester_notes,
        ...selection, sessionContext: bookingContext, allowReleasedOffice: appointments.length === 1,
        createdByUserId: actorUserId, approvedByUserId: actorUserId });
      const { ensureAppointmentContext } = await import('./appointmentContext.service.js');
      await ensureAppointmentContext({ officeEventId: event.id, agencyId: context.agencyId, clientId: request.client_id,
        sessionContext: bookingContext, actorUserId });
      await Appointment.update(a.id, { officeBookingRequestId: request.id });
      linkedEventIds.push(Number(event.id));
    }
  } catch (error) {
    error.linkedEventIds = linkedEventIds;
    error.message = `Office request ${request.id} needs completion; retry this request instead of creating another. ${error.message}`;
    throw error;
  }
  OfficeScheduleMaterializer.invalidateOffice(office.id);
  return linkedEventIds;
}
