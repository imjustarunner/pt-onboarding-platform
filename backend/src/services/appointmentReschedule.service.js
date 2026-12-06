import { roomBlockForSession } from '../utils/officeSessionWindow.js';
import { shiftedAppointmentWindow } from '../utils/appointmentSeriesMove.js';
import Appointment from '../models/Appointment.model.js';
import pool from '../config/database.js';
import { assertAppointmentWindowAvailable } from './appointmentConflict.service.js';
import ProviderScheduleEvent from '../models/ProviderScheduleEvent.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import ProviderAvailabilityService from './providerAvailability.service.js';
import { assertAppointmentCanMove } from './appointmentScheduleSync.service.js';
import { coveringReplacementRooms } from './cancellationFollowUp.service.js';
import { oneTimeReplacementRoomOptions } from './replacementOfficeRequest.service.js';
import { clientScheduleInstantToUtcMysql, utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';

const fail = message => Object.assign(new Error(message), { status: 409 });

// Rescheduling is independent of cancellation offers: an undocumented past
// occurrence may have its time corrected without creating a second appointment.
export function createAppointmentRescheduleService({ appointments = Appointment, events = ProviderScheduleEvent,
  offices = OfficeEvent, availability = ProviderAvailabilityService, assertMovable = assertAppointmentCanMove,
  roomOptions = oneTimeReplacementRoomOptions,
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
      || setting?.placeOfService === '11' && Number(setting.physicalOfficeLocationId)
    );
    const officeContext = typeof office?.session_context_json === 'string' ? JSON.parse(office.session_context_json) : office?.session_context_json;
    const ownedSeries = !officeContext?.appointmentMoveDetached && officeContext?.reservedSessionBookingFrequency !== 'ONCE'
      && /^reserved_office_session:[a-f0-9]{32}$/.test(appointment.source || '');
    const officeSeries = !!(office?.booking_plan_id || (!office?.standing_assignment_id && office?.recurrence_group_id) || ownedSeries);
    const calendarSeries = !!event?.recurrence_series_id;
    return { appointmentId: appointment.id, timeZone: appointment.sourceTimezone || 'America/Denver',
      startAt: parseUtcDate(appointment.startAt).toISOString(), endAt: parseUtcDate(appointment.endAt).toISOString(),
      inPerson, requiresOfficeRoom,
      hasSeries: calendarSeries || requiresOfficeRoom && officeSeries,
      canMoveSeries: requiresOfficeRoom ? !!office && (calendarSeries || officeSeries) : calendarSeries };
  }

  async function options(appointment, input) {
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
    const week = await availability.computeWeekAvailability({ agencyId: appointment.agencyId, providerId: appointment.providerUserId,
      weekStartYmd: utcDateToZonedYmd(start, timeZone), intakeOnly: false, includePrivateCalendar: true,
      includePrivateOffers: true, materializeOfficeEvents: true });
    // The linked office occurrence is occupied by this appointment, not a competing
    // booking. Keep its existing room eligible; roomAvailable and the locked move
    // writer still reject other occupants, assignments, and signed documentation.
    const reservations = (week.officeReservations || []).map(row =>
      Number(row.id) === Number(appointment.officeEventId) && Number(row.roomId) === Number(appointment.roomId)
        ? { ...row, hasAppointment: false } : row);
    const block = roomBlockForSession(startAt, endAt, timeZone);
    const owned = coveringReplacementRooms(reservations, parseUtcDate(block.startAt), parseUtcDate(block.endAt)).map(r => ({
      id: r.roomId, buildingId: r.buildingId, needsRequest: false,
      label: `${r.buildingName || 'Office'} · ${r.roomLabel || r.roomId}` }));
    const available = appointment.officeEventId ? await roomOptions(appointment, start, end) : [];
    const rooms = [...owned, ...available.filter(r => !owned.some(o => o.id === r.id))]
      .filter(r => !appointment.officeLocationId || Number(r.buildingId) === Number(appointment.officeLocationId));
    rooms.sort((a, b) => Number(a.needsRequest) - Number(b.needsRequest)
      || Number(b.id === appointment.roomId) - Number(a.id === appointment.roomId));
    return { ...reviewed, startAt, endAt, roomWindow: { startAt: parseUtcDate(block.startAt).toISOString(), endAt: parseUtcDate(block.endAt).toISOString() }, rooms, selectedRoomId: rooms[0]?.id || null, requiresReservedRoom: !appointment.officeEventId };
  }
  return { context, options };
}

export const appointmentReschedule = createAppointmentRescheduleService();
