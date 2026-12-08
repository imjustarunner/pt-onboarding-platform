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
  const owner = event.booked_provider_id || event.assigned_provider_id;
  // Reserved time outside the rounded window remains independently available to the owner.
  const before = roomBlock?.startAt || startAt, after = roomBlock?.endAt || endAt;
  for (const [from, to, buffer] of [[fromAt, before, false], [before, startAt, true],
    [endAt, after, true], [after, toAt, false]]) {
    if (!(+parseUtcDate(from) < +parseUtcDate(to))) continue;
    const context = { reservationSegment: true, ...(buffer ? { officeSessionBufferEventId: Number(roomBlock?.leadEventId || event.id) } : {}) };
    await db.execute(`INSERT INTO office_events
      (office_location_id,room_id,start_at,end_at,status,slot_state,standing_assignment_id,booking_plan_id,
       assigned_provider_id,source,created_by_user_id,google_sync_status,session_context_json)
      VALUES (?,?,?,?,'RELEASED','ASSIGNED_AVAILABLE',?,?,?,?,?, 'PENDING',?)`,
    [event.office_location_id, event.room_id, from, to, event.standing_assignment_id || null,
      event.booking_plan_id || null, owner, event.source || null, actorUserId, JSON.stringify(context)]);
  }
  return true;
}

export async function settleOfficeSessionContinuation(db, event, choice) {
  const context = typeof event.session_context_json === 'string' ? JSON.parse(event.session_context_json) : event.session_context_json;
  if (!context?.officeBlockStartAt || !context?.officeBlockEndAt) return;
  const where = `room_id=? AND start_at>=? AND start_at<? AND status='BOOKED'
    AND JSON_EXTRACT(session_context_json, '$.officeSessionLeadEventId')=?`;
  const params = [event.room_id, context.officeBlockStartAt, context.officeBlockEndAt, Number(event.id)];
  const clearLink = "JSON_REMOVE(session_context_json, '$.officeSessionLeadEventId')";
  const change = choice === 'keep'
    ? `session_context_json=${clearLink}`
    : `status=IF(standing_assignment_id IS NULL,'CANCELLED','RELEASED'),
      slot_state=IF(standing_assignment_id IS NULL,NULL,'ASSIGNED_AVAILABLE'),
      booked_provider_id=NULL, booking_plan_id=NULL, google_sync_status='PENDING',
      session_context_json=JSON_SET(${clearLink},'$.officeCancellationDisposition','release')`;
  await db.execute(`UPDATE office_events SET ${change}, updated_at=CURRENT_TIMESTAMP WHERE ${where}`, params);
}
