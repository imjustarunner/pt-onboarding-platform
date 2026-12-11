import { mysqlDateTimeForDateHour, parseUtcDate, utcToZonedMysqlWall } from '../utils/officeEventDateTime.util.js';
import { reservationWindowsCover } from '../utils/officeMoveReservation.js';
import { withinOfficeRecordWindow } from '../utils/officeRecordWindow.js';
import { activeOfficeAppointmentStatuses } from '../utils/officeReservationRemainder.js';
import { validateOfficeSlotSeries } from './officeSlotSeries.service.js';
import { hasPendingSoftHoldAt } from './officeRequestSoftHold.service.js';

export async function canReserveExtension(executor, { officeId, roomId, providerId, appointmentId = null, timeZone, extension }) {
  const wall = utcToZonedMysqlWall(extension.startAt, timeZone);
  const date = wall.slice(0, 10);
  const hour = Number(wall.slice(11, 13));
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (!withinOfficeRecordWindow(date, timeZone)) return false;
  const [[visit]] = await executor.execute(`SELECT id FROM appointments WHERE room_id=? AND (? IS NULL OR id<>?)
    AND start_at<? AND end_at>? AND status IN ${activeOfficeAppointmentStatuses} LIMIT 1`,
  [roomId, appointmentId, appointmentId, extension.endAt, extension.startAt]);
  if (visit) return false;
  // A row may not have been generated yet for a standing assignment. Check
  // legacy and standing assignments and pending requests before taking the hour.
  const slot = await validateOfficeSlotSeries({
    pool: executor, roomId, providerId, officeLocationId: officeId, startDate: date, weekday,
    startHour: hour, endHour: hour + 1, recurrence: 'ONCE', officeTimeZone: timeZone, sessionBooking: true
  });
  return slot.ok && !await hasPendingSoftHoldAt({
    officeLocationId: officeId, roomId, date, weekdayIndex: weekday,
    startHour: hour, endHour: hour + 1, timeZone, executor
  });
}

export function adjacentOfficeHour(group, overlapping, block, startAt, endAt, timeZone) {
  const wall = utcToZonedMysqlWall(block.startAt, timeZone);
  const localEnd = utcToZonedMysqlWall(block.endAt, timeZone);
  const finalHour = wall.slice(0, 10) === localEnd.slice(0, 10) ? Number(localEnd.slice(11, 13)) - 1 : 23;
  const start = mysqlDateTimeForDateHour(wall.slice(0, 10), finalHour, timeZone);
  if (!start || start <= startAt || start >= endAt || start <= block.startAt) return null;
  if (group.some(row => +parseUtcDate(row.end_at) > +parseUtcDate(start))
      || !reservationWindowsCover(overlapping, startAt, start)) return null;
  return { startAt: start, endAt: block.endAt };
}
