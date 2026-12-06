import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';

const bridge = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => bridge.db.execute(...args),
  getConnection: () => bridge.db.getConnection()
}, onTableWrite: vi.fn() }));
vi.mock('../scheduleCalendarPolicy.service.js', () => ({
  googleScheduleAllowedForEmail: vi.fn(async () => true), GOOGLE_SCHEDULE_DISABLED: { skipped: true }
}));
vi.mock('../googleMeetTranscript.service.js', () => ({ ensureMeetAutoTranscriptionEnabled: vi.fn() }));
import GoogleCalendarService from '../googleCalendar.service.js';
import { recoverAppointmentCalendarCopy } from '../appointmentCalendarRecovery.service.js';
import { getAppointmentRecurrence, recordAppointmentCadence } from '../appointmentRecurrence.service.js';

describe.skipIf(!recoveryMysqlEnabled)('appointment recovery against disposable MySQL 8 with synthetic Google transport', () => {
  let fixture, db;
  const insert = vi.fn();
  const patch = vi.fn();
  const htmlLink = 'https://calendar.google.com/calendar/event?eid=synthetic';
  beforeAll(async () => {
    fixture = await isolatedWorkflowMysql('session_recovery');
    db = bridge.db = fixture.db;
    for (const ddl of [
      'CREATE TABLE users(id INT PRIMARY KEY,email VARCHAR(100),first_name VARCHAR(50),last_name VARCHAR(50))',
      'CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(100))',
      'CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,provider_schedule_event_id INT,office_event_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(40))',
      'CREATE TABLE appointment_participants(appointment_id INT,client_id INT)',
      'CREATE TABLE provider_schedule_events(id INT PRIMARY KEY,agency_id INT,provider_id INT,client_id INT,start_at DATETIME,end_at DATETIME,status VARCHAR(40),recurrence_series_id VARCHAR(100),recurrence_frequency VARCHAR(30),google_event_id VARCHAR(100),google_html_link VARCHAR(255),event_timezone VARCHAR(80),updated_by_user_id INT)',
      'CREATE TABLE office_booking_requests(id INT PRIMARY KEY,requested_provider_id INT,client_id INT,recurrence VARCHAR(32))',
      'CREATE TABLE office_booking_plans(id INT PRIMARY KEY,standing_assignment_id INT,booked_frequency VARCHAR(30),session_context_json JSON)',
      'CREATE TABLE office_locations(id INT PRIMARY KEY,name VARCHAR(100),timezone VARCHAR(80))',
      'CREATE TABLE office_rooms(id INT PRIMARY KEY,name VARCHAR(80),room_number VARCHAR(20),label VARCHAR(80),google_resource_email VARCHAR(100))',
      'CREATE TABLE office_events(id INT PRIMARY KEY,office_location_id INT,room_id INT,assigned_provider_id INT,booked_provider_id INT,client_id INT,booking_plan_id INT,standing_assignment_id INT,session_context_json JSON,start_at DATETIME,end_at DATETIME,status VARCHAR(40),slot_state VARCHAR(40),google_provider_event_id VARCHAR(100),google_provider_calendar_id VARCHAR(100),google_room_resource_email VARCHAR(100),google_sync_status VARCHAR(40),google_sync_error TEXT,google_synced_at DATETIME)',
      'CREATE TABLE user_activity_log(id INT AUTO_INCREMENT PRIMARY KEY,action_type VARCHAR(100),user_id INT,agency_id INT,metadata JSON)'
    ]) await db.query(ddl);
  });
  afterAll(async () => { vi.restoreAllMocks(); if (fixture) await fixture.close(); });
  beforeEach(async () => {
    vi.restoreAllMocks();
    insert.mockReset().mockImplementation(async args => ({ data: { id: args.requestBody.id, htmlLink } }));
    patch.mockReset();
    vi.spyOn(GoogleCalendarService, 'isConfigured').mockReturnValue(true);
    vi.spyOn(GoogleCalendarService, 'buildCalendarClientForSubject').mockReturnValue({ events: { insert, patch } });
    for (const table of ['user_activity_log', 'appointment_participants', 'appointments', 'provider_schedule_events', 'office_events', 'office_booking_plans', 'office_locations', 'office_rooms', 'users', 'agencies']) await db.execute('DELETE FROM ' + table);
    await db.query("INSERT INTO users VALUES(8,'provider@example.test','Synthetic','Provider'),(9,'other@example.test','Other','Provider')");
    await db.query("INSERT INTO agencies VALUES(3,'Synthetic practice'),(4,'Other practice')");
    await db.query(`INSERT INTO provider_schedule_events(id,agency_id,provider_id,client_id,start_at,end_at,status,recurrence_series_id,recurrence_frequency,google_event_id,event_timezone) VALUES
      (64,3,8,17,'2099-01-01 16:00','2099-01-01 17:00','ACTIVE','series',NULL,'old-copy','America/Denver'),
      (65,3,8,17,'2099-01-08 16:00','2099-01-08 17:00','ACTIVE','series','WEEKLY',NULL,'America/Denver'),
      (66,3,8,17,'2099-01-15 16:00','2099-01-15 17:00','ACTIVE','series',NULL,NULL,'America/Denver'),
      (67,4,8,17,'2099-01-01 16:00','2099-01-01 17:00','ACTIVE','series','BIWEEKLY',NULL,'America/Denver'),
      (68,3,8,18,'2099-01-01 16:00','2099-01-01 17:00','ACTIVE','series','MONTHLY',NULL,'America/Denver'),
      (69,3,9,17,'2099-01-01 16:00','2099-01-01 17:00','ACTIVE','series','DAILY',NULL,'America/Denver')`);
    await db.query(`INSERT INTO appointments VALUES
      (12,3,8,64,NULL,'2099-01-01 16:00','2099-01-01 17:00','client_confirmed'),
      (13,3,8,65,NULL,'2099-01-08 16:00','2099-01-08 17:00','scheduled'),
      (14,3,8,66,NULL,'2099-01-15 16:00','2099-01-15 17:00','scheduled'),
      (15,4,8,67,NULL,'2099-01-01 16:00','2099-01-01 17:00','scheduled'),
      (16,3,8,68,NULL,'2099-01-01 16:00','2099-01-01 17:00','scheduled'),
      (17,3,9,69,NULL,'2099-01-01 16:00','2099-01-01 17:00','scheduled'),
      (18,3,8,NULL,45,'2099-01-01 16:00','2099-01-01 17:00','scheduled'),
      (19,3,8,NULL,46,'2099-01-01 16:00','2099-01-01 17:00','scheduled'),
      (20,4,8,NULL,47,'2099-01-01 16:00','2099-01-01 17:00','scheduled')`);
    await db.query('INSERT INTO appointment_participants VALUES(12,17),(13,17),(14,17),(15,17),(16,18),(17,17),(18,17),(19,18),(20,17)');
    await db.query(`INSERT INTO office_booking_plans VALUES(10,500,'BIWEEKLY','{"clientId":17,"agencyId":3}')`);
    await db.query("INSERT INTO office_locations VALUES(1,'Synthetic office','America/Denver')");
    await db.query("INSERT INTO office_rooms VALUES(2,'Synthetic room','2','Room 2','room@example.test')");
    await db.query(`INSERT INTO office_events(id,office_location_id,room_id,assigned_provider_id,booked_provider_id,client_id,booking_plan_id,standing_assignment_id,session_context_json,start_at,end_at,status,slot_state) VALUES
      (45,1,2,9,8,17,10,500,'{"agencyId":3}','2099-01-01 16:00','2099-01-01 17:00','BOOKED','ASSIGNED_AVAILABLE'),
      (46,1,2,9,8,18,10,500,'{"agencyId":3}','2099-01-01 16:00','2099-01-01 17:00','BOOKED','ASSIGNED_AVAILABLE'),
      (47,1,2,9,8,17,10,500,'{"agencyId":4}','2099-01-01 16:00','2099-01-01 17:00','BOOKED','ASSIGNED_AVAILABLE')`);
  });
  async function appointment(id) {
    const [[row]] = await db.execute('SELECT * FROM appointments WHERE id=?', [id]);
    return { id: row.id, agencyId: row.agency_id, providerUserId: row.provider_user_id,
      providerScheduleEventId: row.provider_schedule_event_id, officeEventId: row.office_event_id,
      startAt: row.start_at, endAt: row.end_at, status: row.status, sourceTimezone: 'America/Denver' };
  }
  const appointmentSnapshot = async () => JSON.stringify((await db.execute('SELECT * FROM appointments ORDER BY id'))[0]);
  it('recovers only a consistent same-provider/client/practice series frequency', async () => {
    expect(await getAppointmentRecurrence(await appointment(12))).toEqual({ recurrenceSeriesId: 'series', recurrenceFrequency: 'WEEKLY' });
    await db.execute("UPDATE provider_schedule_events SET recurrence_frequency='MONTHLY' WHERE id=66");
    expect(await getAppointmentRecurrence(await appointment(12))).toEqual({ recurrenceSeriesId: 'series', recurrenceFrequency: null });
  });
  it('uses only a matching client/practice office plan and preserves a detached occurrence', async () => {
    expect(await getAppointmentRecurrence(await appointment(18))).toEqual({ recurrenceSeriesId: 'office-plan:10', recurrenceFrequency: 'BIWEEKLY' });
    for (const id of [19, 20]) expect(await getAppointmentRecurrence(await appointment(id))).toEqual({ recurrenceSeriesId: null, recurrenceFrequency: 'ONCE' });
    await db.execute('UPDATE office_events SET session_context_json=? WHERE id=45', [JSON.stringify({ appointmentMoveDetached: true, reservedSessionBookingFrequency: 'WEEKLY' })]);
    expect(await getAppointmentRecurrence(await appointment(18))).toEqual({ recurrenceSeriesId: null, recurrenceFrequency: 'ONCE' });
  });
  it('records only missing cadence, retains other scopes, creates no appointments and audits the actual synthetic actor', async () => {
    const before = await appointmentSnapshot();
    await expect(recordAppointmentCadence(await appointment(12), 'WEEKLY', 77, db)).resolves.toEqual({ recurrenceSeriesId: 'series', recurrenceFrequency: 'WEEKLY' });
    expect(await appointmentSnapshot()).toBe(before);
    const [rows] = await db.execute('SELECT id,recurrence_frequency,updated_by_user_id FROM provider_schedule_events ORDER BY id');
    expect(rows).toEqual([
      { id: 64, recurrence_frequency: 'WEEKLY', updated_by_user_id: 77 },
      { id: 65, recurrence_frequency: 'WEEKLY', updated_by_user_id: null },
      { id: 66, recurrence_frequency: 'WEEKLY', updated_by_user_id: 77 },
      { id: 67, recurrence_frequency: 'BIWEEKLY', updated_by_user_id: null },
      { id: 68, recurrence_frequency: 'MONTHLY', updated_by_user_id: null },
      { id: 69, recurrence_frequency: 'DAILY', updated_by_user_id: null }
    ]);
    const [[audit]] = await db.execute('SELECT action_type,user_id,agency_id,metadata FROM user_activity_log');
    expect(audit).toMatchObject({ action_type: 'appointment_series_cadence_recorded', user_id: 77, agency_id: 3,
      metadata: { appointmentId: 12, frequency: 'WEEKLY', occurrences: 2 } });
  });
  it('rolls back a conflicting saved cadence without writes or new appointments', async () => {
    await db.execute("UPDATE provider_schedule_events SET recurrence_frequency='BIWEEKLY' WHERE id=66");
    const before = JSON.stringify((await db.execute('SELECT * FROM provider_schedule_events ORDER BY id'))[0]);
    await expect(recordAppointmentCadence(await appointment(12), 'WEEKLY', 77, db)).rejects.toMatchObject({ status: 409 });
    expect(JSON.stringify((await db.execute('SELECT * FROM provider_schedule_events ORDER BY id'))[0])).toBe(before);
    expect((await db.execute('SELECT * FROM user_activity_log'))[0]).toEqual([]);
  });
  it('recovers the exact provider copy with a silent stable Google request and guarded SQL link update', async () => {
    const before = await appointmentSnapshot();
    const google = { upsertProviderPrimaryCalendarEvent: vi.fn().mockResolvedValue({ ok: true, googleEventId: 'recovered-copy', htmlLink }) };
    await expect(recoverAppointmentCalendarCopy(await appointment(12), 77, { db, google })).resolves.toEqual({ existing: false, url: htmlLink });
    expect(google.upsertProviderPrimaryCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({
      subjectEmail: 'provider@example.test', stableInsertId: 'client40', privateClientEvent: true, sendUpdates: 'none', recoverMissing: true
    }));
    const [[row]] = await db.execute('SELECT google_event_id,updated_by_user_id FROM provider_schedule_events WHERE id=64');
    expect(row).toEqual({ google_event_id: 'recovered-copy', updated_by_user_id: 77 });
    google.upsertProviderPrimaryCalendarEvent.mockResolvedValue({ ok: true, existing: true, googleEventId: 'recovered-copy', htmlLink });
    await expect(recoverAppointmentCalendarCopy(await appointment(12), 77, { db, google })).resolves.toEqual({ existing: true, url: htmlLink });
    expect((await db.execute('SELECT * FROM user_activity_log'))[0]).toHaveLength(1);
    expect(await appointmentSnapshot()).toBe(before);
  });
  it('refuses canceled appointments and stale provider windows before a Google write', async () => {
    const google = { upsertProviderPrimaryCalendarEvent: vi.fn() };
    await db.execute("UPDATE appointments SET status='canceled' WHERE id=12");
    await expect(recoverAppointmentCalendarCopy(await appointment(12), 77, { db, google })).rejects.toMatchObject({ status: 409 });
    await db.execute("UPDATE appointments SET status='scheduled' WHERE id=12");
    await db.execute("UPDATE provider_schedule_events SET start_at='2099-01-01 16:05' WHERE id=64");
    await expect(recoverAppointmentCalendarCopy(await appointment(12), 77, { db, google })).rejects.toMatchObject({ status: 409 });
    expect(google.upsertProviderPrimaryCalendarEvent).not.toHaveBeenCalled();
  });
  it('recovers a legacy booked office copy using the booked provider, exact window and no guest updates', async () => {
    const before = await appointmentSnapshot();
    await expect(recoverAppointmentCalendarCopy(await appointment(18), 77, { db, google: GoogleCalendarService })).resolves.toEqual({ existing: false, url: htmlLink });
    expect(insert).toHaveBeenCalledOnce();
    expect(insert.mock.calls[0][0]).toMatchObject({ sendUpdates: 'none', requestBody: { id: 'office2d' } });
    const [[row]] = await db.execute('SELECT google_provider_event_id,google_provider_calendar_id,google_sync_status,status FROM office_events WHERE id=45');
    expect(row).toEqual({ google_provider_event_id: 'office2d', google_provider_calendar_id: 'provider@example.test', google_sync_status: 'SYNCED', status: 'BOOKED' });
    expect(await appointmentSnapshot()).toBe(before);
  });
  it('refuses an office calendar identity mismatch without calling the Google transport', async () => {
    await db.execute('UPDATE office_events SET google_provider_calendar_id=? WHERE id=45', ['other@example.test']);
    await expect(recoverAppointmentCalendarCopy(await appointment(18), 77, { db, google: GoogleCalendarService })).rejects.toMatchObject({ status: 409 });
    expect(insert).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect((await db.execute('SELECT * FROM user_activity_log'))[0]).toEqual([]);
  });
});
