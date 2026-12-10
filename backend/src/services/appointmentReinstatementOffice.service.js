import OfficeEvent from '../models/OfficeEvent.model.js';
import { parseUtcDate, utcToZonedMysqlWall } from '../utils/officeEventDateTime.util.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { pendingOfficeWindows, overlappingRequest } from './officeRoomAllocation.service.js';

const fail = message => Object.assign(new Error(message), { status: 409 });
const unavailable = message => Object.assign(fail(message), { code: 'REINSTATEMENT_ROOM_UNAVAILABLE' });
const json = value => (typeof value === 'string' ? JSON.parse(value) : value) || {};
const contains = (row, start, end) => +parseUtcDate(row.start_at) <= +parseUtcDate(start)
  && +parseUtcDate(row.end_at) >= +parseUtcDate(end);
const owner = row => Number(row.booked_provider_id || row.assigned_provider_id);

export async function reviewReinstatementOffice(db, appointment, workflow, startAt, endAt) {
  if (!appointment.roomId) {
    if (appointment.officeEventId) throw fail('The original office room link needs review.');
    return null;
  }
  const [[room]] = await db.execute(
    `SELECT r.id,r.name,loc.timezone FROM office_rooms r JOIN office_locations loc ON loc.id=r.location_id
     WHERE r.id=? AND r.location_id=? AND r.is_active=1 AND loc.is_active=1`, [appointment.roomId, appointment.officeLocationId]);
  if (!room) throw unavailable('The original room is no longer available. Choose another room when booking a replacement.');
  const disposition = workflow?.result?.officeReservation;
  const originalId = Number(appointment.officeEventId || disposition?.originalOfficeEventId || 0);
  const detachedId = Number(disposition?.officeEventId || 0);
  if (!originalId) throw fail('The retained office reservation could not be verified. Review the room before restoring this visit.');
  const original = await OfficeEvent.findById(originalId, db);
  if (!original || Number(original.room_id) !== Number(room.id) || owner(original) !== Number(appointment.providerUserId)
      || !contains(original, startAt, endAt)) throw fail('The original office reservation does not cover this time.');
  const linkedOffice = Number(appointment.officeEventId) === originalId;
  if (!linkedOffice && (String(original.status).toUpperCase() !== 'BOOKED' || disposition?.choice !== 'keep')) {
    throw unavailable('The independently reserved office time was released. Choose a room for a replacement.');
  }
  if (linkedOffice && String(original.status).toUpperCase() !== 'CANCELLED') {
    throw fail('The office session has changed since it was canceled.');
  }
  const detached = detachedId && detachedId !== originalId ? await OfficeEvent.findById(detachedId, db) : null;
  if (detached && (Number(detached.room_id) !== Number(room.id) || owner(detached) !== Number(appointment.providerUserId)
      || Number(json(detached.session_context_json).detachedAppointmentId) !== appointment.id
      || +parseUtcDate(detached.start_at) !== +parseUtcDate(original.start_at)
      || +parseUtcDate(detached.end_at) !== +parseUtcDate(original.end_at)
      || !['BOOKED','RELEASED','CANCELLED'].includes(detached.status) || detached.slot_state === 'COMPANY_HOLD'
      || detached.client_id || detached.clinical_session_id || detached.note_context_id || detached.billing_context_id)) {
    throw unavailable('The retained office time has been reused. Choose another room or time.');
  }
  if (original.standing_assignment_id) {
    const date = utcDateToZonedYmd(parseUtcDate(original.start_at), room.timezone || appointment.sourceTimezone);
    const [[assignment]] = await db.execute(
      `SELECT id FROM office_standing_assignments WHERE id=? AND provider_id=? AND room_id=? AND is_active=1
       AND (availability_mode<>'TEMPORARY' OR temporary_until_date>=?)`,
      [original.standing_assignment_id, appointment.providerUserId, room.id, date]);
    if (!assignment) throw unavailable('The standing office assignment no longer covers this visit.');
  }
  // Check the whole original reservation and every canonical room-linked visit,
  // including other uses of the detached reservation.
  const window = linkedOffice ? original : { start_at: startAt, end_at: endAt };
  const [[conflict]] = await db.execute(
    `SELECT id FROM office_events WHERE room_id=? AND start_at<? AND end_at>? AND id NOT IN (?,?)
     AND (status IS NULL OR status NOT IN ('CANCELLED','RELEASED') OR slot_state='COMPANY_HOLD') LIMIT 1`,
    [room.id,window.end_at,window.start_at,original.id,detachedId || original.id]);
  if (conflict) {
    throw unavailable('The office room has already been reserved. Choose another room or time.');
  }
  if (disposition?.choice === 'release' || !detached) {
    const zone = room.timezone || appointment.sourceTimezone;
    const from = utcToZonedMysqlWall(window.start_at,zone);
    const to = utcToZonedMysqlWall(window.end_at,zone);
    const hour = value => Number(value.slice(11,13)) + Number(value.slice(14,16))/60;
    const requested = { startDate:from.slice(0,10),startHour:hour(from),endHour:to.slice(0,10)>from.slice(0,10)?24:hour(to),recurrence:'ONCE' };
    const holds = await pendingOfficeWindows(db,{ officeId:appointment.officeLocationId,timeZone:zone });
    if (holds.some(row => Number(row.roomId) === Number(room.id) && overlappingRequest(requested,row))) {
      throw unavailable('A pending office request now holds this time. Choose another room or time.');
    }
  }
  const [[other]] = await db.execute(
    `SELECT id FROM appointments WHERE room_id=? AND id<>? AND start_at<? AND end_at>?
     AND status NOT IN ('draft','canceled_by_provider','canceled_by_client','canceled_by_guardian','canceled_by_organization','late_canceled','rescheduled','voided') LIMIT 1`,
    [room.id, appointment.id, window.end_at, window.start_at]);
  if (other) throw unavailable('Another appointment is using the original office time.');
  return { id: Number(original.id), roomId: Number(room.id), roomName: room.name,
    startAt: original.start_at, endAt: original.end_at, detachedId: detached?.id || null,
    status: original.status, updatedAt: original.updated_at, detachedUpdatedAt: detached?.updated_at || null,
    hasGoogleCopy: linkedOffice && Boolean(original.google_provider_event_id || original.google_provider_calendar_id),
    linkedOffice, zone: room.timezone || appointment.sourceTimezone, planId: original.booking_plan_id || null,
    released: disposition?.choice === 'release' };
}

export async function restoreReinstatementOffice(db, office, appointment) {
  if (!office) return;
  if (!office.linkedOffice) {
    await db.execute(`UPDATE office_events SET session_context_json=JSON_REMOVE(session_context_json,'$.officeCancellationDisposition','$.detachedAppointmentId')
      WHERE id=? AND CAST(JSON_UNQUOTE(JSON_EXTRACT(session_context_json,'$.detachedAppointmentId')) AS DECIMAL(24,6))=?`, [office.id,appointment.id]);
    return;
  }
  if (office.detachedId) await db.execute(
    `UPDATE office_events SET status='CANCELLED',slot_state=NULL WHERE id=? AND
     CAST(JSON_UNQUOTE(JSON_EXTRACT(session_context_json,'$.detachedAppointmentId')) AS DECIMAL(24,6))=?`,
    [office.detachedId, appointment.id]);
  await db.execute(
    `UPDATE office_events SET status='BOOKED',slot_state='ASSIGNED_BOOKED',status_outcome=NULL,cancellation_reason=NULL,
     session_context_json=JSON_REMOVE(session_context_json,'$.cancelledAppointmentGoogleCopy','$.cancelledAppointmentGoogleRetryAfter')
     WHERE id=? AND status='CANCELLED'`, [office.id]);
  if (office.planId && office.released) {
    const [[plan]] = await db.execute('SELECT skipped_dates_json FROM office_booking_plans WHERE id=? FOR UPDATE', [office.planId]);
    const skipped = json(plan?.skipped_dates_json);
    if (Array.isArray(skipped)) {
      const date = utcDateToZonedYmd(parseUtcDate(office.startAt), office.zone);
      await db.execute('UPDATE office_booking_plans SET skipped_dates_json=? WHERE id=?',
        [JSON.stringify(skipped.filter(value => value !== date)), office.planId]);
    }
  }
}
