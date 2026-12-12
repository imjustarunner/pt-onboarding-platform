import mysql from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { removeCancelledAppointmentOfficeCopies } from '../appointmentGoogleCancellation.service.js';
import { markOfficeCopyForRemoval } from '../../utils/officeGoogleCancellation.js';
import { bookSessionInOwnedOffice, reviewOwnedOfficeRoom } from '../ownedOfficeSession.service.js';
import { existingOwnedOfficeSessionJob, processOwnedOfficeSessionJobs, queueOwnedOfficeSession } from '../ownedOfficeSessionJobs.service.js';
import { bindOfficeEventToAppointment } from '../officeAppointmentBinding.service.js';
import { ensureAppointmentClinicalLink } from '../appointmentClinicalLink.service.js';
import { scheduleSessionNotifications } from '../sessionNotification.service.js';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => state.db.execute(...args), getConnection: () => state.db.getConnection()
}, onTableWrite: vi.fn() }));
vi.mock('../officeScheduleMaterializer.service.js', () => ({ default: { invalidateOffice: vi.fn(), materializeWeek: vi.fn() } }));
vi.mock('../clientSchedulingGuard.service.js', () => ({ withClientSchedulingLock: (_, work) => work(), assertClientNotTerminated: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: vi.fn(async () => [[]]) } }));
vi.mock('../appointmentConflict.service.js', () => ({ assertAppointmentWindowAvailable: vi.fn() }));
vi.mock('../appointmentClinicalLink.service.js', () => ({ ensureAppointmentClinicalLink: vi.fn(), assertAppointmentClients: vi.fn() }));
vi.mock('../sessionNotification.service.js', () => ({ scheduleSessionNotifications: vi.fn() }));
vi.mock('../appointmentScheduleNotice.service.js', () => ({ appointmentScheduleNotices: { queue: vi.fn() } }));
vi.mock('../providerAssignmentGoogleSync.service.js', () => ({ queueOfficeEventGoogleSync: vi.fn() }));
vi.mock('../appointmentNotificationCustomization.service.js', () => ({ normalizeCustomSessionReminders: () => [], validateCustomReminderChannels: vi.fn() }));
vi.mock('../schedulingWorkerGate.js', () => ({ canRunSchedulingMaintenance: async () => false }));
vi.mock('../../models/User.model.js', () => ({ default: {
  findById: async id => ({ id, role: 'provider' }),
  getAgencies: async () => [{ id: 2 }]
} }));
vi.mock('../../models/OfficeLocation.model.js', () => ({ default: { findById: async id => ({ id, timezone: 'UTC' }) } }));
vi.mock('../../models/OfficeEvent.model.js', () => ({ default: { lockNameForSlot: () => 'fixture-owned-room', findById: async id => ({ id }) } }));
vi.mock('../../models/Appointment.model.js', () => ({
  default: {
    findByOfficeEventId: async id => (await state.db.execute(
      'SELECT id,office_event_id AS officeEventId,agency_id AS agencyId,provider_user_id AS providerUserId,source,status FROM appointments WHERE office_event_id=?', [id]))[0][0],
    findById: async id => (await state.db.execute(`SELECT id,office_event_id AS officeEventId,agency_id AS agencyId,room_id AS roomId,
      office_location_id AS officeLocationId,provider_user_id AS providerUserId,start_at AS startAt,end_at AS endAt,status FROM appointments WHERE id=?`, [id]))[0][0],
    listParticipants: async id => (await state.db.execute('SELECT client_id AS clientId FROM appointment_participants WHERE appointment_id=?', [id]))[0],
    update: (id, update) => state.db.execute('UPDATE appointments SET office_event_id=?,office_location_id=?,room_id=? WHERE id=?',
      [update.officeEventId, update.officeLocationId, update.roomId, id])
  }
}));
vi.mock('../appointment.service.js', () => ({
  createAppointment: async input => {
    const time = value => value.replace('T', ' ').slice(0,19);
    const [row] = await state.db.execute('INSERT INTO appointments (office_event_id,agency_id,provider_user_id,office_location_id,room_id,start_at,end_at,status,source,service_code) VALUES (?,?,?,?,?,?,?,"scheduled",?,?)',
      [input.officeEventId,input.agencyId,input.providerUserId,input.officeLocationId,input.roomId,time(input.startAt),time(input.endAt),input.source,input.serviceCode]);
    await state.db.execute('INSERT INTO appointment_participants VALUES (?,?)', [row.insertId, input.participants[0].clientId]);
    return { id: row.insertId, officeEventId: input.officeEventId };
  },
  getAppointmentBundle: async id => ({ id })
}));

const socketPath = process.env.OWNED_ROOM_TEST_SOCKET;
const ciPort = process.env.GITHUB_ACTIONS === 'true' && process.env.CI === 'true'
  ? Number(process.env.SCHEDULING_TEST_MYSQL_PORT) : 0;
describe.skipIf(!socketPath && !ciPort)('owned room buffers in disposable MySQL', () => {
  const schema = 'owned_room_' + randomUUID().replaceAll('-', '');
  let server;
  beforeAll(async () => {
    if (socketPath && !/^\/private\/tmp\/aw-schedule-test-db\.[\w-]+\/mysql\.sock$/.test(socketPath)) throw Error('Use a disposable scheduling fixture.');
    if (!socketPath && (!Number.isInteger(ciPort) || ciPort < 1 || ciPort > 65535 || ciPort === 3307)) throw Error('Invalid CI fixture port.');
    const connection = socketPath ? {socketPath} : {host:'127.0.0.1',port:ciPort};
    server = await mysql.createConnection({ user:'root', ...connection });
    await server.query('CREATE DATABASE ' + schema);
    state.db = mysql.createPool({ user:'root', ...connection, database:schema, dateStrings:true, timezone:'Z', multipleStatements:true });
    await state.db.query(`
      CREATE TABLE office_events (id INT AUTO_INCREMENT PRIMARY KEY, office_location_id INT,room_id INT,start_at DATETIME,end_at DATETIME,
        status VARCHAR(20),slot_state VARCHAR(30),assigned_provider_id INT,booked_provider_id INT,client_id INT,clinical_session_id INT,
        note_context_id INT,billing_context_id INT,status_outcome VARCHAR(30),standing_assignment_id INT,booking_plan_id INT,source VARCHAR(50),
        created_by_user_id INT,session_context_json JSON,google_sync_status VARCHAR(30),google_provider_event_id VARCHAR(80),google_provider_calendar_id VARCHAR(80),google_sync_error TEXT,google_synced_at DATETIME,updated_at DATETIME,appointment_type_code VARCHAR(20),
        service_code VARCHAR(20),modality VARCHAR(20),service_location_id INT,notes TEXT, UNIQUE KEY slot(room_id,start_at,status));
      CREATE TABLE appointments (id INT AUTO_INCREMENT PRIMARY KEY,office_event_id INT UNIQUE,agency_id INT,provider_user_id INT,office_location_id INT,
        room_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(30),source VARCHAR(100),service_code VARCHAR(20));
      CREATE TABLE appointment_participants (appointment_id INT, client_id INT);
    `);
    await state.db.query(await readFile(new URL('../../../../database/migrations/1817_owned_office_session_jobs.sql', import.meta.url), 'utf8'));
  });
  afterAll(async () => {
    if (state.db) await state.db.end();
    if (server) { await server.query('DROP DATABASE IF EXISTS ' + schema); await server.end(); }
  });
  it('uses only the empty tail of a previously booked precise session, preserving the prior visit and each plan', async () => {
    const date = new Date(Date.now() + 10 * 86400000).toISOString().slice(0,10);
    const at = time => date + ' ' + time + ':00';
    for (const [id, start, end, client, context] of [
      [101,'15:00','16:00',21,{preciseOfficeRequestId:5}], [102,'16:00','17:00',null,{officeSessionLeadEventId:101}], [103,'17:00','18:00',null,{}]
    ]) {
      await state.db.execute("INSERT INTO office_events (id,office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id,client_id,standing_assignment_id,booking_plan_id,session_context_json) VALUES (?,1,7,?,?,'BOOKED','ASSIGNED_BOOKED',9,9,?,?,?,?)",
        [id,at(start),at(end),client,id+100,id+200,JSON.stringify(context)]);
    }
    await state.db.execute("INSERT INTO appointments (office_event_id,agency_id,provider_user_id,office_location_id,room_id,start_at,end_at,status,source,service_code) VALUES (101,2,9,1,7,?,?,'scheduled','original','H0004')", [at('15:30'),at('16:30')]);
    const [before] = await state.db.query('SELECT * FROM appointments WHERE office_event_id=101');
    const input = { office:{id:1,timezone:'UTC'},roomId:7,providerId:9,actorUserId:9,clientId:22,agencyId:2,
      startAt:at('16:30'),endAt:at('17:30'),serviceCode:'H0004',recurrence:'ONCE',modality:'IN_PERSON' };
    expect(await reviewOwnedOfficeRoom(input,input)).toBeNull();
    expect((await state.db.query('SELECT id FROM office_events'))[0]).toHaveLength(3);
    const first = await bookSessionInOwnedOffice(input);
    expect((await bookSessionInOwnedOffice(input)).appointmentIds).toEqual(first.appointmentIds);
    expect((await state.db.query('SELECT * FROM appointments WHERE office_event_id=101'))[0]).toEqual(before);
    const [visits] = await state.db.query('SELECT * FROM appointments ORDER BY id');
    expect(visits).toHaveLength(2);
    expect(visits[1]).toMatchObject({ start_at:at('16:30'),end_at:at('17:30'),service_code:'H0004',provider_user_id:9,office_location_id:1,room_id:7 });
    const [parts] = await state.db.query('SELECT id,start_at,end_at,booking_plan_id,session_context_json FROM office_events ORDER BY start_at');
    expect(parts.map(p => [p.start_at,p.end_at,p.booking_plan_id])).toEqual([
      ['15:00','16:00',301],['16:00','16:30',302],['16:30','17:00',302],['17:00','17:30',303],['17:30','18:00',303]
    ].map(([from,to,plan]) => [at(from),at(to),plan]));
    expect(parts[1].session_context_json.officeSessionLeadEventId).toBe(101);
    expect(parts[3].session_context_json.officeSessionLeadEventId).toBe(visits[1].office_event_id);
    expect(parts[4].session_context_json.officeSessionBufferEventId).toBe(visits[1].office_event_id);
  });
  it.each([['ONCE', 1, 30], ['WEEKLY', 2, 31]])('runs duplicate %s requests as one job with only the intended visits', async (recurrence, occurrenceCount, roomId) => {
    const firstDay = Date.now() + 86400000;
    const days = Array.from({ length: occurrenceCount }, (_, index) =>
      new Date(firstDay + index * 7 * 86400000).toISOString().slice(0, 10));
    for (const day of days) {
      await state.db.execute(`INSERT INTO office_events (office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id)
        VALUES (1,?,?,?,'BOOKED','ASSIGNED_BOOKED',9,9),(1,?,?,?,'BOOKED','ASSIGNED_BOOKED',9,9)`,
      [roomId, day+' 16:00:00', day+' 17:00:00', roomId, day+' 17:00:00', day+' 18:00:00']);
    }
    const input = { office: { id: 1, timezone: 'UTC' }, roomId, providerId: 9, actorUserId: 9, clientId: 24,
      agencyId: 2, startAt: days[0]+' 16:30:00', endAt: days[0]+' 17:30:00', serviceCode: '90837',
      recurrence, occurrenceCount, modality: 'IN_PERSON' };
    scheduleSessionNotifications.mockClear();
    const [first, duplicate] = await Promise.all([queueOwnedOfficeSession(input), queueOwnedOfficeSession(input)]);
    expect(first.job).toMatchObject({ status: 'queued', total: occurrenceCount });
    expect(duplicate.job.id).toBe(first.job.id);
    expect((await state.db.query("SELECT id FROM owned_office_session_jobs WHERE status='queued'"))[0]).toEqual([{ id: first.job.id }]);
    expect((await state.db.execute('SELECT id FROM appointments WHERE room_id=?', [roomId]))[0]).toEqual([]);
    await processOwnedOfficeSessionJobs();
    const completed = await existingOwnedOfficeSessionJob(input);
    expect(completed.job).toMatchObject({ id: first.job.id, status: 'completed', completed: occurrenceCount });
    expect(completed.job.result.appointmentIds).toHaveLength(occurrenceCount);
    const [visits] = await state.db.execute('SELECT start_at,end_at FROM appointments WHERE room_id=? ORDER BY start_at', [roomId]);
    expect(visits).toEqual(days.map(day => ({ start_at: day+' 16:30:00', end_at: day+' 17:30:00' })));
    expect(scheduleSessionNotifications).toHaveBeenCalledTimes(occurrenceCount);
  });
  it('recovers the same partially saved clinical series using the exact room segments', async () => {
    const date = new Date(Date.now() + 24 * 86400000);
    const next = new Date(+date + 7 * 86400000);
    const days = [date, next].map(value => value.toISOString().slice(0, 10));
    for (const day of days) {
      await state.db.execute(`INSERT INTO office_events (office_location_id,room_id,start_at,end_at,status,slot_state,assigned_provider_id,booked_provider_id)
        VALUES (1,11,?,?,'BOOKED','ASSIGNED_BOOKED',9,9),(1,11,?,?,'BOOKED','ASSIGNED_BOOKED',9,9)`,
      [day+' 16:00:00', day+' 17:00:00', day+' 17:00:00', day+' 18:00:00']);
    }
    scheduleSessionNotifications.mockClear();
    const link = async appointmentId => {
      const [[event]] = await state.db.execute('SELECT e.* FROM office_events e JOIN appointments a ON a.office_event_id=e.id WHERE a.id=?', [appointmentId]);
      return bindOfficeEventToAppointment({ event, context: event.session_context_json, agencyId: 2, clientId: 22 });
    };
    ensureAppointmentClinicalLink.mockImplementationOnce(async id => {
      // Reproduce the old binder seeing the lead without the adjoining segment.
      const [[lead]] = await state.db.execute('SELECT office_event_id FROM appointments WHERE id=?', [id]);
      const [[part]] = await state.db.execute(`SELECT id FROM office_events
        WHERE CAST(JSON_UNQUOTE(JSON_EXTRACT(session_context_json,'$.officeSessionLeadEventId')) AS UNSIGNED)=?`, [lead.office_event_id]);
      await state.db.execute('UPDATE office_events SET booked_provider_id=99 WHERE id=?', [part.id]);
      try { return await link(id); }
      finally { await state.db.execute('UPDATE office_events SET booked_provider_id=9 WHERE id=?', [part.id]); }
    }).mockImplementation(link);

    const input = { office:{id:1,timezone:'UTC'},roomId:11,providerId:9,actorUserId:9,clientId:22,agencyId:2,
      startAt:days[0]+' 16:30:00',endAt:days[0]+' 17:30:00',serviceCode:'90837',recurrence:'WEEKLY',occurrenceCount:2,modality:'IN_PERSON' };
    await expect(bookSessionInOwnedOffice(input)).rejects.toThrow('The room reservation must cover the saved session time');
    const [[first]] = await state.db.query('SELECT id FROM appointments WHERE room_id=11');
    expect(first.id).toBeGreaterThan(0);
    expect(scheduleSessionNotifications).not.toHaveBeenCalled();
    const resumed = await bookSessionInOwnedOffice(input);
    expect(resumed.appointmentIds).toEqual([first.id, expect.any(Number)]);
    const [visits] = await state.db.query('SELECT start_at,end_at FROM appointments WHERE room_id=11 ORDER BY start_at');
    expect(visits).toEqual(days.map(day => ({start_at:day+' 16:30:00',end_at:day+' 17:30:00'})));
    expect(scheduleSessionNotifications).toHaveBeenCalledTimes(2);
  });
  it('quietly removes only explicitly canceled linked copies and preserves failed and active copies', async () => {
    await state.db.execute("INSERT INTO office_events (id,room_id,status,google_provider_event_id,google_provider_calendar_id) VALUES (501,20,'BOOKED','old','fixture@example.test'),(502,21,'BOOKED','retained','fixture@example.test'),(503,22,'CANCELLED','historical','fixture@example.test'),(504,23,'BOOKED','retained','fixture@example.test')");
    await state.db.execute(`UPDATE office_events SET status='CANCELLED',${markOfficeCopyForRemoval} WHERE id IN (501,502)`);
    const google = { deleteEvent:vi.fn().mockResolvedValueOnce({ok:false,skipped:true}).mockResolvedValueOnce({ok:true}) };
    const options = { db:state.db, google, lock:async (_, work) => {
      const conn=await state.db.getConnection();
      try { await conn.beginTransaction(); const result=await work(conn); await conn.commit(); return result; }
      catch(error){ await conn.rollback(); throw error; } finally { conn.release(); }
    }};
    expect(await removeCancelledAppointmentOfficeCopies(options)).toBe(0);
    expect(await removeCancelledAppointmentOfficeCopies(options)).toBe(0);
    expect(google.deleteEvent).toHaveBeenCalledTimes(1);
    await state.db.execute("UPDATE office_events SET session_context_json=JSON_SET(session_context_json,'$.cancelledAppointmentGoogleRetryAfter',0) WHERE id=501");
    expect(await removeCancelledAppointmentOfficeCopies(options)).toBe(1);
    expect(await removeCancelledAppointmentOfficeCopies(options)).toBe(0);
    expect(google.deleteEvent.mock.calls.map(([payload])=>payload)).toEqual(Array(2).fill({
      subjectEmail:'fixture@example.test',eventId:'old',sendUpdates:'none'
    }));
    const [rows]=await state.db.execute('SELECT google_provider_event_id FROM office_events WHERE id>=501 ORDER BY id');
    expect(rows.map(row=>row.google_provider_event_id)).toEqual([null,'retained','historical','retained']);
  });

});
