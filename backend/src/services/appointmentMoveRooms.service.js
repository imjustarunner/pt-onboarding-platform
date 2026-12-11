import pool from '../config/database.js';
import OfficeLocation from '../models/OfficeLocation.model.js';
import OfficeScheduleMaterializer from './officeScheduleMaterializer.service.js';
import { mysqlDateTimeForDateHour, parseUtcDate, utcToZonedMysqlWall } from '../utils/officeEventDateTime.util.js';
import { roomBlockForSession } from '../utils/officeSessionWindow.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { officeSessionGapSql } from '../utils/officeSessionGap.js';
import { isOwnEmptyReservation, reservationWindowsCover } from '../utils/officeMoveReservation.js';
import { parseMeetingSettings } from './meetingSettingsPolicy.js';
import { validateOfficeSlotSeries } from './officeSlotSeries.service.js';
import { hasPendingSoftHoldAt } from './officeRequestSoftHold.service.js';
import { withinOfficeRecordWindow } from '../utils/officeRecordWindow.js';
import { activeOfficeAppointmentStatuses, officeReservationVisitSql, projectOwnedOfficeRemainder } from '../utils/officeReservationRemainder.js';

const ownerId = row => Number(row.booked_provider_id || row.assigned_provider_id);

export function isAssignedMoveReservation(row, providerId, agencyId, sourceEventId = null) {
  const context = parseMeetingSettings(row.session_context_json);
  if (ownerId(row) !== Number(providerId) || (context.agencyId && Number(context.agencyId) !== Number(agencyId))) return false;
  if (!['BOOKED', 'RELEASED'].includes(row.status) || ['COMPANY_HOLD', 'FORFEITED'].includes(row.slot_state)
      || context.officeCancellationDisposition === 'release' || context.roomOccupancy === 'vacant') return false;
  if (sourceEventId && Number(row.id) === Number(sourceEventId)) return true;
  if (sourceEventId && (Number(context.officeSessionLeadEventId) === Number(sourceEventId)
      || Number(context.officeSessionBufferEventId) === Number(sourceEventId))) return !Number(row.has_appointment);
  return isOwnEmptyReservation(row, providerId, { forClientAppointment: true });
}

async function canReserveExtension(executor, { officeId, roomId, providerId, appointmentId, timeZone, extension }) {
  const wall = utcToZonedMysqlWall(extension.startAt, timeZone);
  const date = wall.slice(0, 10);
  const hour = Number(wall.slice(11, 13));
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (!withinOfficeRecordWindow(date, timeZone)) return false;
  const [[visit]] = await executor.execute(`SELECT id FROM appointments WHERE room_id=? AND id<>?
    AND start_at<? AND end_at>? AND status IN ${activeOfficeAppointmentStatuses} LIMIT 1`,
  [roomId, appointmentId, extension.endAt, extension.startAt]);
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

function adjacentOfficeHour(group, overlapping, block, startAt, endAt, timeZone) {
  const wall = utcToZonedMysqlWall(block.startAt, timeZone);
  const localEnd = utcToZonedMysqlWall(block.endAt, timeZone);
  const finalHour = wall.slice(0, 10) === localEnd.slice(0, 10) ? Number(localEnd.slice(11, 13)) - 1 : 23;
  const start = mysqlDateTimeForDateHour(wall.slice(0, 10), finalHour, timeZone);
  if (!start || start <= startAt || start >= endAt || start <= block.startAt) return null;
  if (group.some(row => +parseUtcDate(row.end_at) > +parseUtcDate(start))
      || !reservationWindowsCover(overlapping, startAt, start)) return null;
  return { startAt: start, endAt: block.endAt };
}

export function createAppointmentMoveRoomReader({
  database = pool, officeLocations = OfficeLocation, materializer = OfficeScheduleMaterializer, canExtend = canReserveExtension
} = {}) {
  return async function readAppointmentMoveRooms(appointment, {
    startAt, endAt, officeId = null, roomId = null, sourceEventId = null, actorUserId = null, allowExtension = false, includeRemainders = false, executor = database
  }) {
    const agencyId = Number(appointment.agencyId);
    const offices = (await officeLocations.findByAgencyMembership(agencyId, { db: executor }))
      .filter(office => officeId ? Number(office.id) === Number(officeId) : !office.physical_office_location_id);
    const eligible = [];
    for (const office of offices) {
      const timeZone = office.timezone || appointment.sourceTimezone || 'America/Denver';
      let block;
      try {
        block = roomBlockForSession(startAt, endAt, timeZone);
      } catch (error) {
        if (error.status !== 400) throw error;
        continue;
      }
      if (actorUserId) {
        const weeks = new Set([
          utcDateToZonedYmd(parseUtcDate(block.startAt), timeZone),
          utcDateToZonedYmd(new Date(+parseUtcDate(block.endAt) - 1), timeZone)
        ].map(day => materializer.startOfWeekMonday(day)));
        for (const week of weeks) {
          await materializer.materializeWeek({ officeLocationId: office.id, weekStartRaw: week,
            createdByUserId: Number(actorUserId), useExactWeekStart: true });
        }
      }
      const [rows] = await executor.execute(`SELECT e.id,e.start_at,e.end_at,e.room_id,e.status,e.slot_state,
        e.booked_provider_id,e.assigned_provider_id,e.client_id,e.clinical_session_id,e.note_context_id,
        e.billing_context_id,e.status_outcome,e.session_context_json,e.office_location_id,e.standing_assignment_id,e.booking_plan_id,e.source,
        ${officeReservationVisitSql},r.room_number,r.label AS room_label,r.name AS room_name,
        ${officeSessionGapSql()} AS office_gap_blocked,
        EXISTS(SELECT 1 FROM appointments a WHERE a.office_event_id=e.id AND a.id<>?) AS has_appointment,
        EXISTS(SELECT 1 FROM appointments a WHERE a.room_id=e.room_id AND a.id<>?
          AND a.start_at<? AND a.end_at>? AND a.status IN ${activeOfficeAppointmentStatuses}) AS competing_appointment
        FROM office_events e JOIN office_rooms r ON r.id=e.room_id AND r.location_id=e.office_location_id AND r.is_active=1
        WHERE e.office_location_id=? AND e.start_at<? AND e.end_at>?
          AND COALESCE(UPPER(e.status),'') NOT IN ('CANCELLED','CANCELED')
          ${roomId ? 'AND e.room_id=?' : ''}
        ORDER BY e.room_id,e.start_at,e.id`,
      [appointment.id, appointment.id, endAt, startAt, office.id, block.endAt, block.startAt, ...(roomId ? [roomId] : [])]);
      const grouped = new Map();
      for (const row of rows) {
        if (!grouped.has(row.room_id)) grouped.set(row.room_id, []);
        grouped.get(row.room_id).push(row);
      }
      for (const group of grouped.values()) {
        const overlapping = group.map(row => Number(row.id) === Number(sourceEventId) ? row
          : projectOwnedOfficeRemainder(row, appointment.providerUserId, { startAt, endAt }))
          .filter(row => +parseUtcDate(row.start_at) < +parseUtcDate(endAt) && +parseUtcDate(row.end_at) > +parseUtcDate(startAt));
        const [row] = overlapping;
        if (!row || !overlapping.every(event => !Number(event.competing_appointment)
            && isAssignedMoveReservation(event, appointment.providerUserId, agencyId, sourceEventId))) continue;
        let extension = null;
        if (!reservationWindowsCover(overlapping, startAt, endAt)) {
          extension = allowExtension ? adjacentOfficeHour(group, overlapping, block, startAt, endAt, timeZone) : null;
          if (!extension || !await canExtend(executor, {
            roomId: Number(row.room_id), officeId: Number(office.id), providerId: appointment.providerUserId,
            appointmentId: appointment.id, timeZone, extension
          })) continue;
        }
        const roomLabel = row.room_number ? `Room ${row.room_number}` : row.room_label || row.room_name || `Room ${row.room_id}`;
        eligible.push({
          id: Number(row.room_id), buildingId: Number(office.id), buildingName: office.name,
          label: `${office.name} · ${roomLabel}`, needsRequest: false,
          ...(extension && { extensionWindow: {
            startAt: parseUtcDate(extension.startAt).toISOString(), endAt: parseUtcDate(extension.endAt).toISOString()
          } }),
          roomWindow: {
            startAt: parseUtcDate(startAt).toISOString(), endAt: parseUtcDate(extension?.endAt || endAt).toISOString()
          },
          ...(includeRemainders && { remainders: overlapping.map(event => event.reservationRemainder).filter(Boolean) })
        });
      }
    }
    return eligible;
  };
}

export const readAppointmentMoveRooms = createAppointmentMoveRoomReader();
