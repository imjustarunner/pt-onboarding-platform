import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/Appointment.model.js', () => ({ default: {} }));
vi.mock('../../models/ProviderScheduleEvent.model.js', () => ({ default: {} }));
vi.mock('../../models/OfficeEvent.model.js', () => ({ default: {} }));
vi.mock('../cancellationFollowUp.service.js', async importOriginal => {
  // The real coverage algorithm is shared with cancellation offers.
  const actual = await importOriginal(); return { coveringReplacementRooms: actual.coveringReplacementRooms };
});
vi.mock('../providerAvailability.service.js', () => ({ default: {} }));
vi.mock('../appointmentScheduleSync.service.js', () => ({ assertAppointmentCanMove: vi.fn() }));
vi.mock('../replacementOfficeRequest.service.js', () => ({ oneTimeReplacementRoomOptions: vi.fn() }));
import { createAppointmentRescheduleService } from '../appointmentReschedule.service.js';
import { isOwnEmptyReservation, ownReservationsCover } from '../../utils/officeMoveReservation.js';
import { shiftedAppointmentWindow } from '../../utils/appointmentSeriesMove.js';

const appointment = { id: 18141, providerUserId: 501, agencyId: 2, status: 'scheduled', modality: 'IN_PERSON',
  sourceTimezone: 'America/Denver', startAt: '2026-11-18 00:00:00', endAt: '2026-11-18 01:00:00', roomId: 7, officeEventId: 18 };
const input = { startAt: '2026-11-19T17:00:00', endAt: '2026-11-19T18:00:00' };
const own = (roomId, overrides = {}) => ({ id: roomId + 100, roomId, buildingId: 3, roomAvailable: true, hasAppointment: false,
  buildingName: 'Main office', roomLabel: `Room ${roomId}`, startAt: '2026-11-20T00:00:00Z', endAt: '2026-11-20T01:00:00Z', ...overrides });
let h;
beforeEach(() => {
  h = { serviceSetting: vi.fn().mockResolvedValue({ isSchool: false, placeOfService: '11', physicalOfficeLocationId: 3 }), assertMovable: vi.fn(), assertAvailable: vi.fn(), events: { findById: vi.fn() }, offices: { findById: vi.fn().mockResolvedValue({ standing_assignment_id: 9, booking_plan_id: 8 }) },
    availability: { computeWeekAvailability: vi.fn().mockResolvedValue({ officeReservations: [] }) }, roomOptions: vi.fn().mockResolvedValue([]),
    now: () => new Date('2026-11-18T15:00:00Z') };
});

describe('canonical appointment moves', () => {
  it('allows yesterday’s undocumented occurrence to move to Thursday in its source timezone', async () => {
    h.availability.computeWeekAvailability.mockResolvedValue({ officeReservations: [own(10)] });
    const result = await createAppointmentRescheduleService(h).options(appointment, input);
    expect(h.assertMovable).toHaveBeenCalledWith(appointment);
    expect(result).toMatchObject({ startAt: '2026-11-20 00:00:00', endAt: '2026-11-20 01:00:00', selectedRoomId: 10, hasSeries: true });
    expect(result.rooms[0]).toMatchObject({ id: 10, needsRequest: false });
  });
  it('corrects a 5–7 room-backed appointment to 5:15–6:15 in its own reserved room', async () => {
    h.availability.computeWeekAvailability.mockResolvedValue({ officeReservations: [own(7, {
      id: 18, hasAppointment: true, startAt: '2026-11-20T00:00:00Z', endAt: '2026-11-20T02:00:00Z'
    })] });
    const result = await createAppointmentRescheduleService(h).options(appointment, {
      startAt: '2026-11-19T17:15:00', endAt: '2026-11-19T18:15:00'
    });
    expect(result).toMatchObject({ selectedRoomId: 7, startAt: '2026-11-20 00:15:00', endAt: '2026-11-20 01:15:00' });
    expect(result.rooms[0]).toMatchObject({ id: 7, needsRequest: false });
  });
  it('offers own reservations only when they cover the entire rounded room block', async () => {
    h.availability.computeWeekAvailability.mockResolvedValue({ officeReservations: [
      own(7, { startAt: '2026-11-20T00:15:00Z', endAt: '2026-11-20T01:15:00Z' }),
      own(10, { startAt: '2026-11-20T00:00:00Z', endAt: '2026-11-20T02:00:00Z' })
    ] });
    const result = await createAppointmentRescheduleService(h).options(appointment, {
      startAt: '2026-11-19T17:15:00', endAt: '2026-11-19T18:15:00'
    });
    expect(result.rooms.map(room => room.id)).toEqual([10]);
    expect(result.roomWindow).toEqual({ startAt: '2026-11-20T00:00:00.000Z', endAt: '2026-11-20T02:00:00.000Z' });
  });
  it.each([{id:99}, {roomId:10}, {roomAvailable:false}])('does not reuse another appointment or an unavailable room: %j', async blocked => {
    h.availability.computeWeekAvailability.mockResolvedValue({ officeReservations: [own(7, {id:18,hasAppointment:true,...blocked})] });
    expect((await createAppointmentRescheduleService(h).options(appointment, input)).rooms).toEqual([]);
  });
  it('prefers any owned destination reservation before requesting the original room', async () => {
    h.availability.computeWeekAvailability.mockResolvedValue({ officeReservations: [own(10)] });
    h.roomOptions.mockResolvedValue([{ id: 7, buildingId: 3, needsRequest: true }, { id: 11, buildingId: 3, needsRequest: true }]);
    const result = await createAppointmentRescheduleService(h).options(appointment, input);
    expect(result.rooms.map(r => r.id)).toEqual([10, 7, 11]);
    expect(result.selectedRoomId).toBe(10);
  });
  it('requests the same unassigned room first, with other available rooms as alternatives', async () => {
    h.roomOptions.mockResolvedValue([{ id: 11, buildingId: 3, needsRequest: true }, { id: 7, buildingId: 3, needsRequest: true }]);
    expect(await createAppointmentRescheduleService(h).options(appointment, input)).toMatchObject({ selectedRoomId: 7, rooms: [{ id: 7, needsRequest: true }, { id: 11 }] });
  });
  it('moves virtual sessions without checking or reserving offices', async () => {
    const result = await createAppointmentRescheduleService(h).options({ ...appointment, modality: 'TELEHEALTH', roomId: null, officeEventId: null }, input);
    expect(result.rooms).toEqual([]); expect(h.availability.computeWeekAvailability).not.toHaveBeenCalled(); expect(h.roomOptions).not.toHaveBeenCalled();
  });
  it('moves school sessions with Windchime billing details without requiring an office', async () => {
    h.serviceSetting.mockResolvedValue({ isSchool: true, placeOfService: '03', billingOfficeLocationId: 22, physicalOfficeLocationId: null });
    h.events.findById.mockResolvedValue({ recurrence_series_id: 4 });
    const result = await createAppointmentRescheduleService(h).options({ ...appointment, officeEventId: null, roomId: null, officeLocationId: 22, providerScheduleEventId: 44 }, input);
    expect(result).toMatchObject({ requiresOfficeRoom: false, rooms: [], requiresReservedRoom: false, hasSeries: true, canMoveSeries: true });
    expect(h.availability.computeWeekAvailability).not.toHaveBeenCalled();
    expect(h.roomOptions).not.toHaveBeenCalled();
  });
  it('requires a room for the physical office even before a reservation is linked', async () => {
    const result = await createAppointmentRescheduleService(h).context({ ...appointment, officeEventId: null, roomId: null });
    expect(result.requiresOfficeRoom).toBe(true);
  });
  it('does not treat an in-person home or community visit as an office visit', async () => {
    h.serviceSetting.mockResolvedValue({ isSchool: false, placeOfService: '12', physicalOfficeLocationId: null });
    const result = await createAppointmentRescheduleService(h).options({ ...appointment, officeEventId: null, roomId: null }, input);
    expect(result.requiresOfficeRoom).toBe(false);
    expect(h.availability.computeWeekAvailability).not.toHaveBeenCalled();
  });
  it('does not consume a destination room that already has another session', async () => {
    h.availability.computeWeekAvailability.mockResolvedValue({ officeReservations: [own(7, { hasAppointment: true })] });
    expect((await createAppointmentRescheduleService(h).options(appointment, input)).rooms).toEqual([]);
  });
  it('rejects signed records before looking for rooms', async () => {
    h.assertMovable.mockRejectedValue(new Error('A signed note is attached.'));
    await expect(createAppointmentRescheduleService(h).options(appointment, input)).rejects.toThrow('signed note');
    expect(h.availability.computeWeekAvailability).not.toHaveBeenCalled();
  });
  it.each([{ startAt: 'invalid', endAt: input.endAt }, { startAt: input.startAt, endAt: '2026-11-19T16:00:00' }])('rejects invalid destinations', async times => {
    await expect(createAppointmentRescheduleService(h).options(appointment, times)).rejects.toThrow('valid start');
  });
});

describe('using the destination office reservation', () => {
  const booked = { id: 19, status: 'BOOKED', assigned_provider_id: 501, booked_provider_id: 501,
    start_at: '2026-11-20 00:00:00', end_at: '2026-11-20 01:00:00' };
  it('accepts an empty booked reservation belonging to the provider', () => {
    expect(ownReservationsCover([booked], 501, booked.start_at, booked.end_at)).toBe(true);
  });
  it.each([{ client_id: 8 }, { clinical_session_id: 4 }, { has_appointment: 1 }, { billing_context_id: 3 }, { booked_provider_id: 99 }, { status: 'CANCELLED' }])('rejects occupied or unrelated reservations', overrides => {
    expect(isOwnEmptyReservation({ ...booked, ...overrides }, 501)).toBe(false);
  });
  it('requires coverage of the entire session, with no gaps', () => {
    expect(ownReservationsCover([{ ...booked, end_at: '2026-11-20 00:30:00' }], 501, booked.start_at, booked.end_at)).toBe(false);
  });
});

it('moves recurring Tuesdays to Thursdays across DST while retaining the local 5 PM start', () => {
  expect(shiftedAppointmentWindow('2026-11-04 00:00:00', { originalStartAt: '2026-10-28 23:00:00', startAt: '2026-10-30 23:00:00', endAt: '2026-10-31 00:00:00', timeZone: 'America/Denver' }))
    .toEqual({ startAt: '2026-11-06 00:00:00', endAt: '2026-11-06 01:00:00' });
});
it('corrects a past office visit without materializing or reserving any rooms',async()=>{
 const result=await createAppointmentRescheduleService(h).options(appointment,{startAt:'2026-11-17T17:00:00',endAt:'2026-11-17T18:00:00'});
 expect(result).toMatchObject({isPast:true,requiresOfficeRoom:false,rooms:[],selectedRoomId:null,conflicts:[]});expect(h.roomOptions).not.toHaveBeenCalled();expect(h.availability.computeWeekAvailability).not.toHaveBeenCalled();
});
it('returns a reviewable overlap without losing future-room choices',async()=>{
 h.assertAvailable.mockImplementation(async(_a,window)=>window.collectTimeConflict({key:'current',reason:'a client appointment',allowOverlap:true}));
 h.roomOptions.mockResolvedValue([{id:7,buildingId:3,needsRequest:true}]);
 expect(await createAppointmentRescheduleService(h).options(appointment,input)).toMatchObject({isPast:false,requiresOfficeRoom:true,conflicts:[{key:'current'}],rooms:[{id:7}]});
});
it('ignores a stale physical room reference for a virtual visit',async()=>{
 expect(await createAppointmentRescheduleService(h).options({...appointment,modality:'TELEHEALTH'},input)).toMatchObject({requiresOfficeRoom:false,rooms:[]});expect(h.roomOptions).not.toHaveBeenCalled();
});
