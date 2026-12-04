// Real room locks/SQL against a disposable localhost schema, never .env/proxy.
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
const m = vi.hoisted(() => ({ db: null, execute: vi.fn(), getConnection: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: m, onTableWrite: vi.fn() }));
vi.mock('../officeScheduleMaterializer.service.js', () => ({ default: { materializeWeek: vi.fn(), invalidateOffice: vi.fn() } }));
vi.mock('../clientSchedulingGuard.service.js', () => ({ withClientSchedulingLock: (_, work) => work() }));
vi.mock('../appointmentConflict.service.js', () => ({ assertAppointmentWindowAvailable: vi.fn() }));
vi.mock('../providerAssignmentGoogleSync.service.js', () => ({ queueOfficeEventGoogleSync: vi.fn(async () => {}) }));
vi.mock('../appointmentScheduleNotice.service.js', () => ({ appointmentScheduleNotices: { queue: vi.fn() } }));
vi.mock('../../models/Appointment.model.js', () => ({ default: { findByOfficeEventId: async id => (await m.execute('SELECT * FROM appointments WHERE office_event_id=?', [id]))[0][0] } }));
vi.mock('../appointmentContext.service.js', () => ({ ensureAppointmentContext: async ({ officeEventId }) => {
  const [[event]] = await m.execute('SELECT * FROM office_events WHERE id=?', [officeEventId]);
  const ctx = typeof event.session_context_json === 'string' ? JSON.parse(event.session_context_json) : event.session_context_json;
  await m.execute(`INSERT INTO appointments (office_event_id,provider_user_id,room_id,start_at,end_at,status)
    VALUES (?,?,?,?,?,'scheduled') ON DUPLICATE KEY UPDATE id=id`, [event.id,event.booked_provider_id,event.room_id,ctx.sessionStartAt,ctx.sessionEndAt]);
} }));
import { createAutomaticOfficeReservations } from '../automaticOfficeReservation.service.js';
import { settleOfficeSessionContinuation } from '../officeReservationSegments.service.js';
import { officeSessionGapSql } from '../../utils/officeSessionGap.js';
import { approvePreciseOfficeSessions } from '../preciseOfficeSession.service.js';
let admin, db;
const schema = `codex_session_office_${process.pid}_${Date.now()}`;
const input = () => ({ request: { id: 8, requested_provider_id: 8001, client_id: 9001, service_location_id: 22,
  start_at: '2026-12-02 16:00:00', end_at: '2026-12-02 18:00:00', booked_occurrence_count: 1 },
  office: { id: 1, timezone: 'America/Denver' }, room: { id: 7 }, context: { agencyId: 2, sessionOffsets: [0, 88] },
  selection: { appointmentTypeCode: 'SESSION', serviceCode: '90834', modality: 'IN_PERSON', addonServiceCodes: ['99051'] },
  recurrence: 'ONCE', actorUserId: null, sendNotices: false });
describe.skipIf(!process.env.SCHEDULING_TEST_MYSQL_PORT || process.env.CI !== 'true')('automatic session rooms in disposable MySQL', () => {
  beforeAll(async () => {
    const port = Number(process.env.SCHEDULING_TEST_MYSQL_PORT);
    if (port === 3307) throw new Error('Never use the production proxy.');
    const config = { host: '127.0.0.1', port, user: 'root', password: '', dateStrings: true, timezone: '+00:00' };
    admin = await mysql.createConnection(config); await admin.query(`CREATE DATABASE ${schema}`);
    db = mysql.createPool({ ...config, database: schema, connectionLimit: 8 });
    m.execute.mockImplementation((...args) => db.execute(...args)); m.getConnection.mockImplementation(() => db.getConnection());
    await db.query(`CREATE TABLE office_events (id INT AUTO_INCREMENT PRIMARY KEY, office_location_id INT, room_id INT,
      start_at DATETIME,end_at DATETIME,status VARCHAR(30),slot_state VARCHAR(40),standing_assignment_id INT,booking_plan_id INT,
      assigned_provider_id INT,booked_provider_id INT,client_id INT,clinical_session_id INT,note_context_id INT,billing_context_id INT,
      source VARCHAR(40),recurrence_group_id VARCHAR(80),notes TEXT,appointment_type_code VARCHAR(40),appointment_subtype_code VARCHAR(40),
      service_code VARCHAR(30),modality VARCHAR(30),service_location_id INT,addon_service_codes_json JSON,session_context_json JSON,status_outcome VARCHAR(40),
      created_by_user_id INT NOT NULL,approved_by_user_id INT,updated_at DATETIME,google_sync_status VARCHAR(20),UNIQUE KEY slot(room_id,start_at,status))`);
    for (const table of ['office_standing_assignments','office_booking_plans']) await db.query(`CREATE TABLE ${table} (id INT PRIMARY KEY,created_by_user_id INT NOT NULL)`);
    await db.query('INSERT INTO office_standing_assignments VALUES (1,8001)');
    await db.query(`CREATE TABLE appointments (id INT AUTO_INCREMENT PRIMARY KEY,office_event_id INT UNIQUE,provider_user_id INT,room_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(30))`);
    await db.query("ALTER TABLE appointments ADD agency_id INT DEFAULT 2, ADD modality VARCHAR(30) DEFAULT 'IN_PERSON', ADD source VARCHAR(100), ADD office_location_id INT, ADD service_location_id INT");
    await db.query('CREATE TABLE office_locations (id INT PRIMARY KEY,name VARCHAR(100),physical_office_location_id INT,timezone VARCHAR(50),is_active BOOL)');
    await db.query('CREATE TABLE office_location_agencies (office_location_id INT,agency_id INT)');
    await db.query('CREATE TABLE office_rooms (id INT PRIMARY KEY,location_id INT,room_number INT,label VARCHAR(50),is_active BOOL)');
    await db.query('CREATE TABLE agency_service_locations (id INT PRIMARY KEY,agency_id INT,is_active BOOL,place_of_service VARCHAR(2),billing_office_location_id INT)');
    await db.query("INSERT INTO office_locations VALUES (1,'Windchime',NULL,'America/Denver',1),(16,'Windchime billing A',1,'America/Denver',1),(22,'Windchime billing B',1,'America/Denver',1)");
    await db.query('INSERT INTO office_location_agencies VALUES (1,2)');
    await db.query("INSERT INTO office_rooms VALUES (7,1,10,'Office 10',1)");
    await db.query("INSERT INTO agency_service_locations VALUES (42,2,1,'11',16),(43,2,1,'03',16)");
    const migration = await readFile(new URL('../../../../database/migrations/1904_office_automatic_approval_attribution.sql', import.meta.url), 'utf8');
    for (const statement of migration.replace(/^--.*$/gm, '').split(';').map(value => value.trim()).filter(Boolean)) await db.query(statement);
  });
  beforeEach(async () => { await db.query('DELETE FROM appointments'); await db.query('DELETE FROM office_events'); });
  afterAll(async () => { if (db) await db.end(); if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${schema}`); await admin.end(); } });
  it('keeps existing attribution and permits an explicit system creator', async () => {
    expect((await db.query('SELECT created_by_user_id FROM office_standing_assignments'))[0][0].created_by_user_id).toBe(8001);
    await db.query('INSERT INTO office_booking_plans VALUES (1,NULL)');
  });
  it('reserves an open room for an 88-minute session and keeps the actual venue and billing codes', async () => {
    const ids = await approvePreciseOfficeSessions(input());
    const [events] = await db.query('SELECT * FROM office_events ORDER BY start_at');
    expect(events).toHaveLength(2); expect(ids).toEqual([events[0].id]);
    expect(events[0]).toMatchObject({ service_location_id: 22, service_code: '90834', created_by_user_id: null, approved_by_user_id: null });
    expect(JSON.parse(JSON.stringify(events[0].addon_service_codes_json))).toEqual(['99051']);
    expect((await db.query('SELECT * FROM appointments'))[0]).toMatchObject([{ start_at: '2026-12-02 16:00:00', end_at: '2026-12-02 17:28:00' }]);
    await approvePreciseOfficeSessions(input());
    expect((await db.query('SELECT id FROM appointments'))[0]).toHaveLength(1);
  });
  it('books two own hourly reservations for a 5:15 to 6:15 session and releases its extra hour on cancellation', async () => {
    const booking = input();
    booking.request.start_at = '2026-12-10 00:00:00';
    booking.request.end_at = '2026-12-10 02:00:00';
    booking.context.sessionOffsets = [15, 75];
    await db.query(`INSERT INTO office_events (office_location_id,room_id,start_at,end_at,status,slot_state,standing_assignment_id,assigned_provider_id,booked_provider_id)
      VALUES (1,7,'2026-12-10 00:00:00','2026-12-10 01:00:00','BOOKED','ASSIGNED_BOOKED',1,8001,8001),
             (1,7,'2026-12-10 01:00:00','2026-12-10 02:00:00','RELEASED','ASSIGNED_AVAILABLE',1,8001,NULL)`);
    const [leadId] = await approvePreciseOfficeSessions(booking);
    const [events] = await db.query('SELECT * FROM office_events ORDER BY start_at');
    expect(events).toMatchObject([
      { id: leadId, status: 'BOOKED', booked_provider_id: 8001 },
      { status: 'BOOKED', booked_provider_id: 8001, client_id: null, session_context_json: { officeSessionLeadEventId: leadId } }
    ]);
    expect((await db.query('SELECT start_at,end_at FROM appointments'))[0]).toEqual([
      { start_at: '2026-12-10 00:15:00', end_at: '2026-12-10 01:15:00' }
    ]);
    await settleOfficeSessionContinuation(db, events[0], 'release');
    expect((await db.query('SELECT status,booked_provider_id FROM office_events WHERE id=?', [events[1].id]))[0])
      .toEqual([{ status: 'RELEASED', booked_provider_id: null }]);
  });

  it('projects the unused edges of an owned block as occupied while its session is active', async () => {
    const [office] = await db.query(`INSERT INTO office_events (office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id,client_id)
      VALUES (1,7,'2026-12-10 00:15:00','2026-12-10 01:15:00','BOOKED','ASSIGNED_BOOKED',8001,8001,9001)`);
    await db.query(`INSERT INTO appointments (office_event_id,provider_user_id,room_id,start_at,end_at,status)
      VALUES (?,8001,7,'2026-12-10 00:15:00','2026-12-10 01:15:00','scheduled')`, [office.insertId]);
    await db.query(`INSERT INTO office_events (office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,session_context_json)
      VALUES (1,7,'2026-12-10 00:00:00','2026-12-10 00:15:00','RELEASED','ASSIGNED_AVAILABLE',8001,JSON_OBJECT('officeSessionBufferEventId',?)),
             (1,7,'2026-12-10 01:15:00','2026-12-10 02:00:00','RELEASED','ASSIGNED_AVAILABLE',8001,JSON_OBJECT('officeSessionBufferEventId',?))`, [office.insertId, office.insertId]);
    const occupied = () => db.query(`SELECT ${officeSessionGapSql()} AS occupied FROM office_events e WHERE id<>? ORDER BY start_at`, [office.insertId]);
    expect((await occupied())[0]).toEqual([{ occupied: 1 }, { occupied: 1 }]);
    await db.query("UPDATE appointments SET status='cancelled' WHERE office_event_id=?", [office.insertId]);
    expect((await occupied())[0]).toEqual([{ occupied: 0 }, { occupied: 0 }]);
  });
  it('rechecks a room under the lock and does not overwrite another client', async () => {
    await approvePreciseOfficeSessions(input());
    const other = input(); other.request = { ...other.request, id: 9, client_id: 9002 };
    await expect(approvePreciseOfficeSessions(other)).rejects.toThrow('no longer available');
    expect((await db.query('SELECT id FROM appointments'))[0]).toHaveLength(1);
    expect((await db.query('SELECT DISTINCT client_id FROM office_events WHERE client_id IS NOT NULL'))[0]).toEqual([{ client_id: 9001 }]);
  });
  it('attaches an existing reservation through physical Windchime despite different billing IDs', async () => {
    await db.query("INSERT INTO office_events (office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id) VALUES (1,7,'2026-12-02 16:00:00','2026-12-02 18:00:00','BOOKED','ASSIGNED_BOOKED',8001,8001)");
    const [saved] = await db.query("INSERT INTO appointments (provider_user_id,start_at,end_at,status,office_location_id,service_location_id) VALUES (8001,'2026-12-02 16:00:00','2026-12-02 17:28:00','scheduled',22,42)");
    const available = await createAutomaticOfficeReservations({ db }).available(saved.insertId);
    expect(available).toMatchObject([{ officeLocationId: 1, roomId: 7 }]);
  });
  it('keeps a school at POS 03 out of the office linker despite a Windchime billing identity', async () => {
    const [saved] = await db.query("INSERT INTO appointments (provider_user_id,start_at,end_at,status,office_location_id,service_location_id) VALUES (8001,'2026-12-02 16:00:00','2026-12-02 17:28:00','scheduled',22,43)");
    expect(await createAutomaticOfficeReservations({ db }).available(saved.insertId)).toEqual([]);
  });
  it('allows only one of two simultaneous sessions to take a free room', async () => {
    const other = input(); other.request = { ...other.request, id: 10, client_id: 9003 };
    const results = await Promise.allSettled([approvePreciseOfficeSessions(input()), approvePreciseOfficeSessions(other)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect((await db.query('SELECT id FROM appointments'))[0]).toHaveLength(1);
  });
});
