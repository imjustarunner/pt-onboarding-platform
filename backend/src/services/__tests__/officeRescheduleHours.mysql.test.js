// Synthetic records in a disposable localhost database. Never loads application credentials.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
const m = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ default: {
  getConnection: () => m.db.getConnection(), execute: (...args) => m.db.execute(...args)
}, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: vi.fn(async () => [[]]) } }));
vi.mock('../officeRoomAllocation.service.js', () => ({ pendingOfficeWindows: async () => [], overlappingRequest: () => false }));
vi.mock('../officeMoveEmail.service.js', () => ({ queueOfficeMoveReceipt: vi.fn() }));
vi.mock('../appointmentConflict.service.js', () => ({ assertAppointmentWindowAvailable: vi.fn() }));
vi.mock('../../models/Appointment.model.js', () => ({ default: { findById: async id => {
  const [[a]] = await m.db.execute('SELECT * FROM appointments WHERE id=?', [id]);
  return { id: a.id, agencyId: 2, providerUserId: a.provider_user_id, startAt: a.start_at, endAt: a.end_at };
} } }));
import { keepUnusedReservationSegments } from '../officeReservationSegments.service.js';
import { moveOfficeSessionOccurrence } from '../officeSessionMove.service.js';
let admin, db;
const schema = 'codex_reschedule_' + process.pid;
const input = { eventId: 1, newRoomId: 6, startAt: '2026-12-08 00:15:00', endAt: '2026-12-08 01:15:00', timeZone: 'America/Denver', actorUserId: 7 };
const socketPath = process.env.OFFICE_RESCHEDULE_TEST_SOCKET;
describe.skipIf(!socketPath && (process.env.CI !== 'true' || !process.env.SCHEDULING_TEST_MYSQL_PORT))('office rescheduling under real SQL constraints', () => {
  beforeAll(async () => {
    const port = Number(process.env.SCHEDULING_TEST_MYSQL_PORT);
    if (socketPath && !/^\/private\/tmp\/pt-[a-z0-9-]+\/mysql\.sock$/.test(socketPath)) {
      throw new Error('Choose a disposable local MySQL socket.');
    }
    if (!socketPath && port === 3307) throw new Error('Production proxy is prohibited.');
    const address = socketPath ? { socketPath } : { host: '127.0.0.1', port };
    const config = { ...address, user: 'root', password: '', dateStrings: true, timezone: '+00:00' };
    admin = await mysql.createConnection(config);
    await admin.query('CREATE DATABASE ' + schema);
    db = mysql.createPool({ ...config, database: schema, connectionLimit: 6 }); m.db = db;
    await db.query(`CREATE TABLE office_events (id INT AUTO_INCREMENT PRIMARY KEY,office_location_id INT,room_id INT,
      start_at DATETIME,end_at DATETIME,status VARCHAR(20),slot_state VARCHAR(40),standing_assignment_id INT,booking_plan_id INT,
      assigned_provider_id INT,booked_provider_id INT,client_id INT,clinical_session_id INT,billing_context_id INT,note_context_id INT,
      status_outcome VARCHAR(40),source VARCHAR(40),recurrence_group_id VARCHAR(80),created_by_user_id INT,google_sync_status VARCHAR(20),
      session_context_json JSON,updated_at DATETIME,
      active_room INT GENERATED ALWAYS AS (IF(status<>'CANCELLED',room_id,NULL)) STORED,
      active_start DATETIME GENERATED ALWAYS AS (IF(status<>'CANCELLED',start_at,NULL)) STORED,
      active_end DATETIME GENERATED ALWAYS AS (IF(status<>'CANCELLED',end_at,NULL)) STORED,
      UNIQUE KEY active_slot(active_room,active_start,active_end))`);
    await db.query(`CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT DEFAULT 2,provider_user_id INT,room_id INT,office_event_id INT,
      start_at DATETIME,end_at DATETIME,status VARCHAR(30),business_type VARCHAR(30),updated_by_user_id INT,updated_at DATETIME)`);
    await db.query(`CREATE TABLE provider_schedule_events(id INT,provider_id INT,start_at DATETIME,end_at DATETIME,
      recurrence_series_id VARCHAR(80),recurrence_frequency VARCHAR(30),recurrence_policy JSON,recurrence_index INT,updated_at DATETIME)`);
    await db.query('CREATE TABLE office_locations(id INT PRIMARY KEY, name VARCHAR(80), timezone VARCHAR(40), is_active BOOLEAN, physical_office_location_id INT)');
    await db.query('CREATE TABLE office_rooms(id INT PRIMARY KEY, location_id INT, room_number VARCHAR(20), label VARCHAR(50), name VARCHAR(50), is_active BOOLEAN)');
    await db.query('CREATE TABLE office_location_agencies(office_location_id INT, agency_id INT)');
    await db.query("INSERT INTO office_locations VALUES (1,'Example office','America/Denver',1,NULL)");
    await db.query("INSERT INTO office_rooms VALUES (6,1,'6',NULL,NULL,1),(7,1,'7',NULL,NULL,1)");
    await db.query('INSERT INTO office_location_agencies VALUES (1,2)');
    await db.query('ALTER TABLE appointments ADD provider_schedule_event_id INT');
    await db.query('CREATE TABLE office_booking_plans(id INT PRIMARY KEY,skipped_dates_json JSON)');
    for (const table of ['provider_virtual_slot_availability','provider_in_person_slot_availability']) {
      await db.query('CREATE TABLE ' + table + '(source_event_id INT,is_active BOOL)');
    }
  });
  beforeEach(async () => {
    await db.query('DELETE FROM appointments'); await db.query('DELETE FROM office_events');
    await db.query(`INSERT INTO office_events(id,office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id,client_id,session_context_json)
      VALUES (1,1,7,'2026-12-10 00:00:00','2026-12-10 02:00:00','BOOKED','ASSIGNED_BOOKED',7,7,81,JSON_OBJECT('agencyId',2,'sessionStartAt','2026-12-10 00:15:00','sessionEndAt','2026-12-10 01:15:00')),
      (2,1,6,'2026-12-08 00:00:00','2026-12-08 01:00:00','BOOKED','ASSIGNED_BOOKED',7,7,NULL,NULL),
      (3,1,6,'2026-12-08 01:00:00','2026-12-08 02:00:00','RELEASED','ASSIGNED_AVAILABLE',7,NULL,NULL,NULL)`);
    await db.query("INSERT INTO appointments(id,provider_user_id,room_id,office_event_id,start_at,end_at,status,business_type) VALUES (2542,7,7,1,'2026-12-10 00:15:00','2026-12-10 01:15:00','scheduled','mental_health')");
  });
  afterAll(async () => { if (db) await db.end(); if (admin) { await admin.query('DROP DATABASE IF EXISTS ' + schema); await admin.end(); } });

  it('moves a 5:15 to 6:15 session into adjacent own room hours and retains one appointment', async () => {
    await expect(moveOfficeSessionOccurrence({ ...input, assignedRoomAgencyId: 2 })).resolves.toEqual([1]);
    const [appointments] = await db.query('SELECT id,room_id,start_at,end_at FROM appointments');
    expect(appointments).toEqual([{ id: 2542, room_id: 6, start_at: input.startAt, end_at: input.endAt }]);
    const [[event]] = await db.query('SELECT session_context_json FROM office_events WHERE id=1');
    expect(event.session_context_json).toMatchObject({ sessionStartAt: input.startAt, sessionEndAt: input.endAt });
    const [holds] = await db.query("SELECT start_at,end_at FROM office_events WHERE room_id=6 AND status<>'CANCELLED' ORDER BY start_at");
    expect(holds[0].start_at).toBe('2026-12-08 00:00:00');
    expect(holds.at(-1).end_at).toBe('2026-12-08 02:00:00');
  });

  it('keeps the original session when the provider loses a destination assignment before saving', async () => {
    await db.query('DELETE FROM office_events WHERE id=3');
    await expect(moveOfficeSessionOccurrence({ ...input, assignedRoomAgencyId: 2 }))
      .rejects.toThrow('Your destination reservation changed or is occupied.');
    const [[appointment]] = await db.query('SELECT room_id,start_at,end_at FROM appointments WHERE id=2542');
    expect(appointment).toEqual({ room_id: 7, start_at: '2026-12-10 00:15:00', end_at: '2026-12-10 01:15:00' });
  });

  it('splits a longer same-room reservation without a column/value SQL error', async () => {
    await db.query("UPDATE office_events SET end_at='2026-12-10 03:00:00' WHERE id=1");
    await expect(moveOfficeSessionOccurrence({
      ...input, newRoomId: 7, startAt: '2026-12-10 00:30:00', endAt: '2026-12-10 01:30:00'
    })).resolves.toEqual([1]);
    const [events] = await db.query("SELECT start_at,end_at,status,assigned_provider_id FROM office_events WHERE room_id=7 AND status<>'CANCELLED' ORDER BY start_at");
    expect(events).toEqual([
      { start_at: '2026-12-10 00:00:00', end_at: '2026-12-10 02:00:00', status: 'BOOKED', assigned_provider_id: 7 },
      { start_at: '2026-12-10 02:00:00', end_at: '2026-12-10 03:00:00', status: 'RELEASED', assigned_provider_id: 7 }
    ]);
  });

  it('keeps both precise-session buffers with valid SQL and their original owner', async () => {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[event]] = await conn.execute('SELECT * FROM office_events WHERE id=1 FOR UPDATE');
      await keepUnusedReservationSegments(conn, event, '2026-12-10 00:15:00', '2026-12-10 01:15:00', 7, {
        startAt: '2026-12-10 00:00:00', endAt: '2026-12-10 02:00:00'
      });
      await conn.commit();
    } catch (error) {
      await conn.rollback(); throw error;
    } finally { conn.release(); }
    const [buffers] = await db.query("SELECT start_at,end_at,assigned_provider_id,session_context_json FROM office_events WHERE room_id=7 AND id<>1 ORDER BY start_at");
    expect(buffers).toEqual([
      { start_at: '2026-12-10 00:00:00', end_at: '2026-12-10 00:15:00', assigned_provider_id: 7,
        session_context_json: { reservationSegment: true, officeSessionBufferEventId: 1 } },
      { start_at: '2026-12-10 01:15:00', end_at: '2026-12-10 02:00:00', assigned_provider_id: 7,
        session_context_json: { reservationSegment: true, officeSessionBufferEventId: 1 } }
    ]);
  });

  it('rejects an occupied buffer even when the actual session would fit', async () => {
    await db.query("UPDATE office_events SET start_at='2026-12-08 01:30:00',assigned_provider_id=9,booked_provider_id=9 WHERE id=3");
    await expect(moveOfficeSessionOccurrence(input)).rejects.toMatchObject({ status: 409 });
    const [[original]] = await db.query('SELECT room_id,start_at FROM office_events WHERE id=1');
    expect(original).toEqual({ room_id: 7, start_at: '2026-12-10 00:00:00' });
  });

  it('serializes concurrent moves into the same destination room', async () => {
    await db.query(`INSERT INTO office_events(id,office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id,client_id)
      VALUES (4,1,9,'2026-12-11 00:00:00','2026-12-11 02:00:00','BOOKED','ASSIGNED_BOOKED',8,8,82)`);
    await db.query("INSERT INTO appointments(id,provider_user_id,room_id,office_event_id,start_at,end_at,status,business_type) VALUES (2543,8,9,4,'2026-12-11 00:15:00','2026-12-11 01:15:00','scheduled','mental_health')");
    await db.query('DELETE FROM office_events WHERE id IN (2,3)');
    const outcomes = await Promise.allSettled([
      moveOfficeSessionOccurrence(input),
      moveOfficeSessionOccurrence({ ...input, eventId: 4 })
    ]);
    expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const [appointments] = await db.query('SELECT id FROM appointments WHERE room_id=6');
    expect(appointments).toHaveLength(1);
  });

  it('keeps every source record intact when the destination belongs to another provider', async () => {
    await db.query('UPDATE office_events SET assigned_provider_id=9,booked_provider_id=9 WHERE id=3');
    await expect(moveOfficeSessionOccurrence(input)).rejects.toMatchObject({ status: 409 });
    const [[original]] = await db.query('SELECT room_id,start_at FROM office_events WHERE id=1');
    expect(original).toEqual({ room_id: 7, start_at: '2026-12-10 00:00:00' });
  });
});
