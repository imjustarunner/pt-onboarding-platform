import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../officeScheduleMaterializer.service.js', () => ({ default: {} }));
import { createAppointmentMoveRoomReader } from '../appointmentMoveRooms.service.js';

const appointment = { id: 18, agencyId: 2, providerUserId: 72, sourceTimezone: 'America/Denver', officeLocationId: 99 };
const destination = { startAt: '2026-12-22 00:15:00', endAt: '2026-12-22 01:15:00' };
const office = { id: 8, name: 'Example office', timezone: 'America/Denver' };
const slot = (id, room, startHour, endHour, fields = {}) => ({
  id, room_id: room, room_number: room, start_at: `2026-12-22 0${startHour}:00:00`, end_at: `2026-12-22 0${endHour}:00:00`,
  status: 'RELEASED', slot_state: 'ASSIGNED_AVAILABLE', assigned_provider_id: 72, ...fields
});

function setup(rows) {
  const database = { execute: vi.fn().mockResolvedValue([rows]) };
  const officeLocations = { findByAgencyMembership: vi.fn().mockResolvedValue([office, { ...office, id: 99, physical_office_location_id: 8 }]) };
  const materializer = { startOfWeekMonday: vi.fn(() => '2026-12-21'), materializeWeek: vi.fn() };
  const canExtend = vi.fn().mockResolvedValue(true);
  return { read: createAppointmentMoveRoomReader({ database, officeLocations, materializer, canExtend }), database, officeLocations, materializer, canExtend };
}

describe('assigned rooms for an appointment move', () => {
  it('provides only rooms assigned to the provider for the exact session window, without a building selection', async () => {
    const { read, database, officeLocations, materializer } = setup([
      slot(1, 10, 0, 1), slot(2, 10, 1, 2),
      slot(3, 11, 0, 1),
      slot(4, 12, 0, 2, { booked_provider_id: 14 }),
      slot(5, 13, 0, 2, { competing_appointment: 1 }),
      slot(6, 14, 0, 2, { session_context_json: { agencyId: 7 } }),
      slot(7, 15, 0, 2, { office_gap_blocked: 1 }),
      slot(8, 16, 0, 2, { slot_state: 'COMPANY_HOLD' }),
      slot(9, 17, 0, 2, { session_context_json: { roomOccupancy: 'vacant' } }),
      slot(10, 18, 0, 2, { status: 'BOOKED', booked_provider_id: 72, assigned_provider_id: null, session_context_json: { roomOccupancy: 'occupied' } }),
      slot(11, 19, 0, 2, { session_context_json: { roomOccupancy: 'staff' } }),
      slot(12, 20, 0, 2, { session_context_json: { roomOccupancy: 'borrowed' } })
    ]);
    const result = await read(appointment, { ...destination, actorUserId: 22 });
    expect(officeLocations.findByAgencyMembership).toHaveBeenCalledWith(2, { db: database });
    expect(materializer.materializeWeek).toHaveBeenCalledExactlyOnceWith({
      officeLocationId: 8, weekStartRaw: '2026-12-21', createdByUserId: 22, useExactWeekStart: true
    });
    expect(result.map(room => room.id)).toEqual([10, 15, 18]);
    expect(result[0]).toMatchObject({ buildingId: 8, roomWindow: {
      startAt: '2026-12-22T00:15:00.000Z', endAt: '2026-12-22T01:15:00.000Z'
    } });
    expect(database.execute.mock.calls[0][1]).toEqual([18, 18, destination.endAt, destination.startAt, 8, '2026-12-22 02:00:00', '2026-12-22 00:00:00']);
  });

  it('starts in the provider’s 5 PM assignment and offers just the open 6 PM hour', async () => {
    const { read, canExtend, database } = setup([slot(1, 10, 0, 1)]);
    const result = await read(appointment, { ...destination, allowExtension: true });
    expect(result).toEqual([expect.objectContaining({
      id: 10,
      extensionWindow: { startAt: '2026-12-22T01:00:00.000Z', endAt: '2026-12-22T02:00:00.000Z' },
      roomWindow: { startAt: '2026-12-22T00:15:00.000Z', endAt: '2026-12-22T02:00:00.000Z' }
    })]);
    expect(canExtend).toHaveBeenCalledWith(database, {
      officeId: 8, roomId: 10, providerId: 72, appointmentId: 18, timeZone: 'America/Denver',
      extension: { startAt: '2026-12-22 01:00:00', endAt: '2026-12-22 02:00:00' }
    });
    canExtend.mockResolvedValue(false);
    expect(await read(appointment, { ...destination, allowExtension: true })).toEqual([]);
  });

  it.each([
    [[], destination],
    [[slot(1, 10, 1, 2)], destination],
    [[slot(1, 10, 0, 1), slot(2, 10, 1, 2, { assigned_provider_id: 99 })], destination],
    [[slot(1, 10, 0, 1)], { ...destination, endAt: '2026-12-22 02:15:00' }]
  ])('cannot add unanchored, occupied, or multiple hours', async (rows, window) => {
    const { read, canExtend } = setup(rows);
    expect(await read(appointment, { ...window, allowExtension: true })).toEqual([]);
    expect(canExtend).not.toHaveBeenCalled();
  });

  it('keeps the linked appointment’s room and its adjoining buffer without treating another appointment as its own', async () => {
    const { read } = setup([
      slot(18, 10, 0, 1, { status: 'BOOKED', client_id: 31 }),
      slot(2, 10, 1, 2, { office_gap_blocked: 1, session_context_json: { officeSessionLeadEventId: 18 } }),
      slot(3, 11, 0, 2, { status: 'BOOKED', client_id: 31, has_appointment: 1 })
    ]);
    expect((await read(appointment, { ...destination, officeId: 8, sourceEventId: 18 })).map(room => room.id)).toEqual([10]);
    expect(await read(appointment, { ...destination, officeId: 8 })).toEqual([]);
  });
});
