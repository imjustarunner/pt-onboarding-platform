import { roomBlockForSession } from '../utils/officeSessionWindow.js';
import { shiftedAppointmentWindow } from '../utils/appointmentSeriesMove.js';
import Appointment from '../models/Appointment.model.js';
import pool from '../config/database.js';
import { assertAppointmentWindowAvailable } from './appointmentConflict.service.js';
import ProviderScheduleEvent from '../models/ProviderScheduleEvent.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import { assertAppointmentCanMove } from './appointmentScheduleSync.service.js';
import { readAppointmentMoveRooms } from './appointmentMoveRooms.service.js';
import { clientScheduleInstantToUtcMysql, utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';

const fail = message => Object.assign(new Error(message), { status: 409 });

// Rescheduling is independent of cancellation offers: an undocumented past
// occurrence may have its time corrected without creating a second appointment.
export function createAppointmentRescheduleService({ appointments = Appointment, events = ProviderScheduleEvent,
  offices = OfficeEvent, assertMovable = assertAppointmentCanMove,
  roomOptions = readAppointmentMoveRooms,
  seriesAppointments = async appointment => {
    const event = appointment.providerScheduleEventId ? await events.findById(appointment.providerScheduleEventId) : null;
    if (event?.recurrence_series_id) {
      const occurrences = await events.listActiveSeriesFromPoint({recurrenceSeriesId:event.recurrence_series_id,providerId:appointment.providerUserId,fromStartAt:appointment.startAt,appointmentSeries:true});
      return (await Promise.all(occurrences.map(row=>appointments.findByProviderScheduleEventId(row.id)))).filter(Boolean);
    }
    if (appointment.officeEventId) {
      const {officeSeriesFromAppointment} = await import('./officeSessionMove.service.js');
      const {events:occurrences}=await officeSeriesFromAppointment(appointment.officeEventId);
      return (await Promise.all(occurrences.map(row=>appointments.findByOfficeEventId(row.id)))).filter(Boolean);
    }
    return [appointment];
  },
  serviceSetting = resolveAppointmentServiceSetting,
  assertAvailable = (appointment, window) => assertAppointmentWindowAvailable(pool, { ...appointment, ...window }, appointment.id),
  now = () => new Date() } = {}) {
  async function context(appointment) {
    await assertMovable(appointment);
    const event = appointment.providerScheduleEventId ? await events.findById(appointment.providerScheduleEventId) : null;
    const office = appointment.officeEventId ? await offices.findById(appointment.officeEventId) : null;
    const inPerson = String(appointment.modality).toUpperCase() === 'IN_PERSON';
    const setting = inPerson ? await serviceSetting(appointment) : null;
    // A school's billing office is not the physical venue for its appointments.
    const requiresOfficeRoom = inPerson && !setting?.isSchool && !!(
      Number(appointment.officeEventId) || Number(appointment.roomId)
      || setting?.placeOfService === '11' || Number(setting?.physicalOfficeLocationId)
    );
    const officeContext = typeof office?.session_context_json === 'string' ? JSON.parse(office.session_context_json) : office?.session_context_json;
    const ownedSeries = !officeContext?.appointmentMoveDetached && officeContext?.reservedSessionBookingFrequency !== 'ONCE'
      && /^reserved_office_session:[a-f0-9]{32}$/.test(appointment.source || '');
    const officeSeries = !!(office?.booking_plan_id || (!office?.standing_assignment_id && office?.recurrence_group_id) || ownedSeries);
    const calendarSeries = !!event?.recurrence_series_id;
    return { appointmentId: appointment.id, timeZone: appointment.sourceTimezone || 'America/Denver',
      startAt: parseUtcDate(appointment.startAt).toISOString(), endAt: parseUtcDate(appointment.endAt).toISOString(),
      inPerson, requiresOfficeRoom, officeId: Number(office?.office_location_id) || null,
      hasSeries: calendarSeries || requiresOfficeRoom && officeSeries,
      canMoveSeries: requiresOfficeRoom ? !!office && (calendarSeries || officeSeries) : calendarSeries };
  }

  async function options(appointment, input, actorUserId = null) {
    const info = await context(appointment);
    const localStart = String(input.startAt || '');
    const localEnd = String(input.endAt || '');
    const timeZone = info.timeZone;
    const startAt = clientScheduleInstantToUtcMysql(localStart, timeZone);
    const endAt = clientScheduleInstantToUtcMysql(localEnd, timeZone);
    const start = parseUtcDate(startAt), end = parseUtcDate(endAt);
    if (!start || !end || !Number.isFinite(+start) || !Number.isFinite(+end) || !(end > start)) {
      throw fail('Choose a valid start and an end after the start.');
    }
    const conflicts = [];
    const candidates = input.scope === 'future' && info.canMoveSeries ? await seriesAppointments(appointment) : [appointment];
    for (const candidate of candidates) {
      await assertMovable(candidate);
      const window = candidate.id === appointment.id ? {startAt,endAt} : shiftedAppointmentWindow(candidate.startAt,{originalStartAt:appointment.startAt,startAt,endAt,timeZone});
      await assertAvailable(candidate, { ...window, collectTimeConflict: conflict => conflicts.push({...conflict,date:utcDateToZonedYmd(parseUtcDate(window.startAt),timeZone)}) });
    }
    const isPast = +end <= +now();
    const requiresOfficeRoom = info.requiresOfficeRoom && !isPast;
    const reviewed = { ...info, requiresOfficeRoom, isPast, conflicts };
    if (!requiresOfficeRoom) return { ...reviewed, startAt, endAt, rooms: [], selectedRoomId: null, requiresReservedRoom: false };
    // A linked occurrence can move within its actual building. Unlinked visits
    // match the provider's assignments without using a billing-office ID.
    const rooms = appointment.officeEventId && !info.officeId ? [] : await roomOptions(appointment, {
      startAt, endAt, officeId: info.officeId, sourceEventId: appointment.officeEventId || null, actorUserId,
      allowExtension: input.scope !== 'future'
    });
    rooms.sort((a, b) => Number(!!a.extensionWindow) - Number(!!b.extensionWindow) || Number(b.id === Number(appointment.roomId)) - Number(a.id === Number(appointment.roomId)));
    let roomWindow = rooms[0]?.roomWindow;
    if (!roomWindow) {
      const block = roomBlockForSession(startAt, endAt, timeZone);
      roomWindow = { startAt: parseUtcDate(block.startAt).toISOString(), endAt: parseUtcDate(block.endAt).toISOString() };
    }
    return { ...reviewed, startAt, endAt, roomWindow, rooms, selectedRoomId: rooms[0]?.id || null, requiresReservedRoom: true };
  }
  return { context, options };
}

export const appointmentReschedule = createAppointmentRescheduleService();
