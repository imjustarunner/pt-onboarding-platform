import { officeReservationUnusedTime } from '../utils/officeReservationRemainder.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

/**
 * Keep the same event ID for the session and leave the unused room time with
 * its original assignee. The caller holds the room writer lock and transaction.
 */
export async function keepUnusedReservationSegments(db, event, startAt, endAt, actorUserId, roomBlock = null) {
  const start = +parseUtcDate(startAt), end = +parseUtcDate(endAt);
  const fromAt = event.start_at, toAt = event.end_at;
  const originalStart = +parseUtcDate(fromAt), originalEnd = +parseUtcDate(toAt);
  if (!(end > start && start >= originalStart && end <= originalEnd)) return false;
  if (start === originalStart && end === originalEnd) return true;

  await db.execute(`UPDATE office_events SET start_at=?,end_at=?,
    google_sync_status='PENDING',updated_at=CURRENT_TIMESTAMP,
    session_context_json=JSON_SET(COALESCE(session_context_json,JSON_OBJECT()),'$.reservationSegment',TRUE)
    WHERE id=?`, [startAt, endAt, event.id]);
  const before = roomBlock?.startAt || startAt, after = roomBlock?.endAt || endAt;
  for (const [from, to, buffer] of [[fromAt, before, false], [before, startAt, true],
    [endAt, after, true], [after, toAt, false]]) {
    await insertOwnedOfficeRemainder(db, event, from, to, actorUserId, buffer ? roomBlock?.leadEventId || event.id : null);
  }
  return true;
}

export async function insertOwnedOfficeRemainder(db, event, from, to, actorUserId, leadEventId = null) {
  if (!(+parseUtcDate(from) < +parseUtcDate(to))) return;
  const owner = event.booked_provider_id || event.assigned_provider_id;
  const previous = typeof event.session_context_json === 'string' ? JSON.parse(event.session_context_json) : event.session_context_json;
  const context = { reservationSegment: true, ...(previous?.agencyId && { agencyId: previous.agencyId }),
    ...(leadEventId && { officeSessionBufferEventId: Number(leadEventId) }),
    ...(previous?.roomOccupancy === 'occupied' && { roomOccupancy: 'occupied',
      roomOccupancyChangedBy: previous.roomOccupancyChangedBy, roomOccupancyChangedAt: previous.roomOccupancyChangedAt }) };
  // A one-time reservation has no standing assignment to protect it from use
  // by others. Keep that time booked for the same provider.
  const booked = !event.standing_assignment_id;
  await db.execute(`INSERT INTO office_events
    (office_location_id,room_id,start_at,end_at,status,slot_state,standing_assignment_id,booking_plan_id,
     assigned_provider_id,source,created_by_user_id,google_sync_status,session_context_json${booked ? ',booked_provider_id' : ''})
    VALUES (?,?,?,?,'${booked ? 'BOOKED' : 'RELEASED'}','${booked ? 'ASSIGNED_BOOKED' : 'ASSIGNED_AVAILABLE'}',?,?,?,?,?, 'PENDING',?${booked ? ',?' : ''})`,
  [event.office_location_id, event.room_id, from, to, event.standing_assignment_id || null,
    event.booking_plan_id || null, owner, event.source || null, actorUserId, JSON.stringify(context), ...(booked ? [owner] : [])]);
}

export async function materializeOfficeRemainder(db, remainder, actorUserId) {
  const { row, startAt, endAt } = remainder;
  if (!await keepUnusedReservationSegments(db, row, startAt, endAt, actorUserId, {
    startAt: row.start_at, endAt: row.end_at
  })) throw Object.assign(new Error('The room reservation changed. Check the available room time again.'), { status: 409 });
}

// Some older moves saved only one rounded room row. Keep the visit row and
// leave its unused edges as independent reservations before moving or releasing it.
export async function isolateOfficeVisit(db, event, visit, actorUserId) {
  const parts = officeReservationUnusedTime(event, visit);
  if (!parts) return event;
  if (parts.before || parts.after) {
    await materializeOfficeRemainder(db, { row: event, startAt: parts.occupiedStart, endAt: parts.occupiedEnd }, actorUserId);
  }
  return { ...event, start_at: parts.occupiedStart, end_at: parts.occupiedEnd };
}

export async function settleOfficeSessionContinuation(db, event, choice, visit = null, actorUserId = null) {
  const context = typeof event.session_context_json === 'string' ? JSON.parse(event.session_context_json) : event.session_context_json;
  if (!context?.officeBlockStartAt || !context?.officeBlockEndAt) return;
  const where = `room_id=? AND start_at>=? AND start_at<? AND status='BOOKED'
    AND JSON_EXTRACT(session_context_json, '$.officeSessionLeadEventId')=?`;
  const params = [event.room_id, context.officeBlockStartAt, context.officeBlockEndAt, Number(event.id)];
  const clearLink = "JSON_REMOVE(session_context_json, '$.officeSessionLeadEventId')";
  if (choice === 'release' && visit) {
    const [rows] = await db.execute(`SELECT * FROM office_events WHERE ${where} FOR UPDATE`, params);
    for (const row of rows) {
      const parts = officeReservationUnusedTime(row, visit);
      if (!parts) {
        await db.execute(`UPDATE office_events SET session_context_json=${clearLink} WHERE id=?`, [row.id]);
      } else if (parts.before || parts.after) {
        await materializeOfficeRemainder(db, { row, startAt: parts.occupiedStart, endAt: parts.occupiedEnd }, actorUserId);
      }
    }
  }
  const change = choice === 'keep'
    ? `session_context_json=${clearLink}`
    : `status=IF(standing_assignment_id IS NULL,'CANCELLED','RELEASED'),
      slot_state=IF(standing_assignment_id IS NULL,NULL,'ASSIGNED_AVAILABLE'),
      booked_provider_id=NULL, booking_plan_id=NULL, google_sync_status='PENDING',
      session_context_json=JSON_SET(${clearLink},'$.officeCancellationDisposition','release')`;
  await db.execute(`UPDATE office_events SET ${change}, updated_at=CURRENT_TIMESTAMP WHERE ${where}`, params);
}
