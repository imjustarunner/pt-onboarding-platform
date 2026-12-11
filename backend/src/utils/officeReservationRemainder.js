import { toMysqlUtcDateTime } from './officeEventDateTime.util.js';

const time = toMysqlUtcDateTime;
export const activeOfficeAppointmentStatuses = "('scheduled','confirmed','client_confirmed','reschedule_requested','cancellation_requested','checked_in','in_progress','completed')";
const contextOf = row => typeof row.session_context_json === 'string'
  ? JSON.parse(row.session_context_json || '{}') : row.session_context_json || {};

// Resolve a rounded room record to its authoritative visit (including older
// continuation records). An ambiguous link is treated as a full obstruction.
export const officeReservationVisitSql = `(SELECT CASE WHEN COUNT(*)=1 THEN JSON_OBJECT(
    'startAt',DATE_FORMAT(MIN(a.start_at),'%Y-%m-%d %H:%i:%s'),
    'endAt',DATE_FORMAT(MAX(a.end_at),'%Y-%m-%d %H:%i:%s'))
    END FROM appointments a
  WHERE a.office_event_id=COALESCE(
    NULLIF(CAST(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.officeSessionLeadEventId')) AS UNSIGNED),0),e.id)
    AND a.room_id=e.room_id AND (a.office_location_id IS NULL OR a.office_location_id=e.office_location_id)
    AND a.provider_user_id=COALESCE(e.booked_provider_id,e.assigned_provider_id)
    AND a.status IN ${activeOfficeAppointmentStatuses}
  ) AS reservation_visit`;

export function officeReservationUnusedTime(row, visit) {
  const from = time(row.start_at), to = time(row.end_at);
  const startAt = time(visit?.startAt), endAt = time(visit?.endAt);
  if (!from || !to || !startAt || !endAt || startAt >= endAt || startAt >= to || endAt <= from) return null;
  const occupiedStart = startAt < from ? from : startAt;
  const occupiedEnd = endAt > to ? to : endAt;
  const before = from < occupiedStart ? { startAt: from, endAt: occupiedStart } : null;
  const after = occupiedEnd < to ? { startAt: occupiedEnd, endAt: to } : null;
  return { occupiedStart, occupiedEnd, before, after };
}

// A projected remainder is usable only after it is materialized under the room
// lock. Leave the original visit and its links intact. Real occupancy and dates
// that overlap the visit keep their existing conflict behavior.
export function projectOwnedOfficeRemainder(row, providerId, { startAt, endAt }) {
  if (Number(row.booked_provider_id || row.assigned_provider_id) !== Number(providerId)
    || row.status !== 'BOOKED' || ['COMPANY_HOLD', 'FORFEITED'].includes(row.slot_state) || row.status_outcome) return row;
  const context = contextOf(row);
  if (context.officeCancellationDisposition === 'release' || ['staff','borrowed','vacant'].includes(context.roomOccupancy)) return row;
  const visit = typeof row.reservation_visit === 'string' ? JSON.parse(row.reservation_visit) : row.reservation_visit;
  const unused = officeReservationUnusedTime(row, visit);
  if (!unused) return row;
  const remainder = time(endAt) <= unused.occupiedStart ? unused.before
    : time(startAt) >= unused.occupiedEnd ? unused.after : null;
  if (!remainder) return row;
  return { ...row, start_at: remainder.startAt, end_at: remainder.endAt, client_id: null, clinical_session_id: null,
    billing_context_id: null, note_context_id: null, has_appointment: 0, office_gap_blocked: 0,
    session_context_json: { reservationSegment: true, agencyId: context.agencyId,
      officeSessionBufferEventId: Number(context.officeSessionLeadEventId || row.id) },
    reservationRemainder: { row, startAt: unused.occupiedStart, endAt: unused.occupiedEnd } };
}
