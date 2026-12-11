import ProviderScheduleEvent from '../../models/ProviderScheduleEvent.model.js';
/** Opt-in tests for a disposable localhost MySQL container; never uses backend/.env. */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import mysql from 'mysql2/promise';
import { randomBytes } from 'node:crypto';
import { appointmentCalendarFallbacks } from '../appointmentCalendarFallback.service.js';
import { readProviderCalendarBusy } from '../providerCalendarBusy.service.js';
vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64', randomBytes(32).toString('base64'));
vi.stubEnv('CLINICAL_NOTE_ENCRYPTION', 'true');
import { readFile } from 'node:fs/promises';
import { splitSqlStatements, stripSqlLineComments } from '../../../../database/migrationSqlUtils.js';
vi.mock('../../config/database.js', async () => ({ onTableWrite: () => {}, default: (await import('mysql2/promise')).default.createPool({
  host: '127.0.0.1', port: Number(process.env.SCHEDULING_TEST_MYSQL_PORT || 1), user: 'root', password: '',
  database: 'codex_scheduling_validation_main', timezone: '+00:00', connectionLimit: 12
}) }));
vi.mock('../../config/clinicalDatabase.js', async () => ({ default: (await import('mysql2/promise')).default.createPool({
  host: '127.0.0.1', port: Number(process.env.SCHEDULING_TEST_MYSQL_PORT || 1), user: 'root', password: '',
  database: 'codex_scheduling_validation_clinical', timezone: '+00:00', connectionLimit: 2
}) }));
vi.mock('../schedulingBillingAccess.service.js', () => ({ hasSchedulingBillingAccess: async (user, agencyId) => user?.billingAgencies?.includes(Number(agencyId)) || false }));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js', () => ({ sendNotificationEmail: vi.fn() }));
import { withAppointmentWindow } from '../appointmentConflict.service.js';
import { resolveSelfPayQuote, getAgencySelfPayOnly } from '../selfPayRates.service.js';
import pool from '../../config/database.js';
import clinicalPool from '../../config/clinicalDatabase.js';
import BookingPackage from '../../models/BookingPackage.model.js';
import Appointment from '../../models/Appointment.model.js';
import ClinicalClaim from '../../models/clinical/ClinicalClaim.model.js';
import { applyMissedSessionPolicy } from '../practitionerPackage.service.js';
import { queueAppointmentWaiver, decideAppointmentWaiver, listAppointmentWaivers } from '../appointmentWaiver.service.js';
import { blockAppointmentChangeClaims, attachAppointmentChangeNotes } from '../appointmentChangeNote.service.js';
import { moveOfficeSessionOccurrence, moveOfficeSessionSeries } from '../officeSessionMove.service.js';

import Client from '../../models/Client.model.js';
import OfficeEvent from '../../models/OfficeEvent.model.js';
import { processClientScheduleTermination } from '../clientScheduleTermination.service.js';
import { cancelMeetingOccurrences, withRecurringScheduleEdit } from '../recurringScheduleCancellation.service.js';
import { assertAppointmentWindowAvailable } from '../appointmentConflict.service.js';

describe.skipIf(!process.env.SCHEDULING_TEST_MYSQL_PORT)('disposable MySQL scheduling integration', () => {
  let admin;
  let migratedMonthly;
  const created = [];
  beforeAll(async () => {
    admin = await mysql.createConnection({ host: '127.0.0.1', port: Number(process.env.SCHEDULING_TEST_MYSQL_PORT), user: 'root', password: '' });
    for (const name of ['codex_scheduling_validation_main', 'codex_scheduling_validation_clinical']) {
      // Deliberately no IF NOT EXISTS: do not take ownership of a pre-existing database.
      await admin.query(`CREATE DATABASE ${name}`);
      created.push(name);
    }
    const mainDdl = [
      `CREATE TABLE provider_schedule_event_attendees (event_id INT, user_id INT)`,
      `CREATE TABLE learning_program_classes (id INT PRIMARY KEY,organization_id INT)`,
      `CREATE TABLE learning_class_sessions (id INT PRIMARY KEY,learning_class_id INT,provider_user_id INT,status VARCHAR(32),actual_started_at DATETIME,actual_ended_at DATETIME)`,
      `CREATE TABLE tutoring_appointment_sessions (appointment_id INT PRIMARY KEY,session_id INT UNIQUE)`,

      `CREATE TABLE office_locations (id INT PRIMARY KEY,name VARCHAR(100),agency_id INT)`,
      `CREATE TABLE office_rooms (id INT PRIMARY KEY,location_id INT DEFAULT 2,room_number INT,label VARCHAR(100),name VARCHAR(100))`,
      `CREATE TABLE user_agencies (user_id INT,agency_id INT,is_active BOOLEAN)`,
      `CREATE TABLE office_location_agencies (office_location_id INT,agency_id INT)`,
      `CREATE TABLE office_request_email_queue (id INT AUTO_INCREMENT PRIMARY KEY,kind VARCHAR(30),agency_id INT,user_id INT,request_key VARCHAR(100),payload_json JSON,ready_at DATETIME)`,
      `CREATE TABLE office_assignment_checkin_usage (assignment_id INT PRIMARY KEY,monitoring_started_at DATETIME,unused_occurrences INT)`,
      `CREATE TABLE office_room_requests (id INT,location_id INT,room_id INT,status VARCHAR(30),start_at DATETIME,end_at DATETIME)`,
      `CREATE TABLE provider_office_availability_requests (id INT,provider_id INT,status VARCHAR(30),preferred_office_ids_json JSON,requested_start_date DATE,requested_frequency VARCHAR(30),requested_occurrence_count INT)`,
      `CREATE TABLE provider_office_availability_request_slots (request_id INT,weekday INT,start_hour INT,end_hour INT,room_id INT)`,
      `CREATE TABLE provider_virtual_slot_availability (id INT PRIMARY KEY, source_event_id INT, is_active BOOLEAN)`,
      `CREATE TABLE provider_in_person_slot_availability (id INT PRIMARY KEY, source_event_id INT, is_active BOOLEAN)`,
      `CREATE TABLE office_events (id INT AUTO_INCREMENT PRIMARY KEY, created_by_user_id INT, google_sync_status VARCHAR(30), office_location_id INT, room_id INT, start_at DATETIME, end_at DATETIME, status VARCHAR(30), status_outcome VARCHAR(30), standing_assignment_id INT, booking_plan_id INT, recurrence_group_id VARCHAR(64) NULL, assigned_provider_id INT, booked_provider_id INT, client_id INT, clinical_session_id INT, billing_context_id BIGINT NULL, updated_at DATETIME)`,
      `CREATE TABLE appointments (id INT PRIMARY KEY, agency_id INT, provider_user_id INT, office_event_id INT, provider_schedule_event_id INT, package_entitlement_id INT, room_id INT, start_at DATETIME, end_at DATETIME, title VARCHAR(200), cancellation_fee_cents INT, status VARCHAR(30), updated_by_user_id INT, updated_at DATETIME)`,
      `CREATE TABLE provider_schedule_events (id INT PRIMARY KEY, reason_code VARCHAR(64) NULL, all_day BOOLEAN DEFAULT FALSE, start_date DATE, end_date DATE, event_timezone VARCHAR(80), provider_id INT, start_at DATETIME, end_at DATETIME, status VARCHAR(30), updated_at DATETIME)`,
      `CREATE TABLE office_booking_plans (id INT PRIMARY KEY, standing_assignment_id INT, booking_start_date DATE, active_until_date DATE, skipped_dates_json JSON, is_active BOOLEAN DEFAULT TRUE)`,
      `CREATE TABLE office_booking_requests (id INT PRIMARY KEY,client_id INT,requested_provider_id INT,room_id INT,start_at DATETIME,end_at DATETIME,recurrence VARCHAR(30),booked_occurrence_count INT,office_location_id INT,status VARCHAR(30),request_type VARCHAR(30))`,
      `CREATE TABLE office_standing_assignments (id INT PRIMARY KEY, office_location_id INT DEFAULT 2, is_active BOOLEAN DEFAULT TRUE, availability_mode VARCHAR(32), room_id INT, weekday INT, hour INT, provider_id INT, available_since_date DATE, temporary_until_date DATE, last_two_week_confirmed_at DATETIME)`,
      `CREATE TABLE booking_packages (id INT PRIMARY KEY, name VARCHAR(100), consume_on VARCHAR(20), allowed_tenant_service_ids_json JSON, package_type VARCHAR(30), price_cents INT, domain_config_json JSON)`,
      `CREATE TABLE booking_package_entitlements (id INT PRIMARY KEY AUTO_INCREMENT, agency_id INT, package_id INT, client_id INT, business_type VARCHAR(64), learning_program_class_id INT, sessions_purchased INT, payment_status VARCHAR(30), practitioner_entitlement_id INT, purchaser_user_id INT, stripe_payment_intent_id VARCHAR(200), activated_at DATETIME, created_by_user_id INT, sessions_remaining INT, sessions_reserved INT, status VARCHAR(30))`,
      `CREATE TABLE booking_package_ledger (id INT PRIMARY KEY AUTO_INCREMENT, agency_id INT, entitlement_id INT, client_id INT, appointment_id INT, direction VARCHAR(20), quantity INT, reason_code VARCHAR(50), metadata_json JSON, created_by_user_id INT)`
    ];
    mainDdl.push(
      `CREATE TABLE users (id INT PRIMARY KEY, first_name VARCHAR(100), last_name VARCHAR(100), status VARCHAR(40) DEFAULT 'ACTIVE_EMPLOYEE', is_archived BOOLEAN DEFAULT 0, is_active BOOLEAN DEFAULT 1)`,
      `CREATE TABLE clients (id INT PRIMARY KEY, full_name VARCHAR(200), initials VARCHAR(20))`,
      `CREATE TABLE client_exchange_listings (id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,status VARCHAR(24))`,
      `CREATE TABLE appointment_billing (id INT AUTO_INCREMENT PRIMARY KEY, appointment_id INT UNIQUE, payment_status VARCHAR(30), amount_cents INT)`,
      `CREATE TABLE clinical_record_refs (agency_id INT, client_id INT, office_event_id INT, clinical_session_id INT, record_type VARCHAR(30), clinical_record_id INT, updated_at TIMESTAMP NULL, UNIQUE KEY ref_key (record_type, clinical_record_id))`,
      `CREATE TABLE practitioner_session_packages (id INT PRIMARY KEY, agency_id INT, name VARCHAR(100), missed_session_policy_json JSON)`,
      `CREATE TABLE practitioner_client_package_entitlements (id INT PRIMARY KEY, agency_id INT, client_id INT, package_id INT, packet_id INT, sessions_remaining INT, free_rebooks_remaining INT, status VARCHAR(30), updated_at DATETIME)`,
      `CREATE TABLE practitioner_session_credit_ledger (id INT AUTO_INCREMENT PRIMARY KEY, agency_id INT, client_id INT, package_id INT, packet_id INT, entitlement_id INT, provider_schedule_event_id INT, direction VARCHAR(20), quantity INT, reason_code VARCHAR(64), metadata_json JSON, created_by_user_id INT)`
    );
    for (const sql of mainDdl) await pool.query(sql);
    await clinicalPool.query(`CREATE TABLE clinical_sessions (id INT PRIMARY KEY, agency_id INT, client_id INT, office_event_id INT, scheduled_start_at DATETIME, scheduled_end_at DATETIME, encounter_status VARCHAR(32) DEFAULT 'scheduled', claim_blocked_reason VARCHAR(255), updated_at DATETIME)`);
    await clinicalPool.query('ALTER TABLE clinical_sessions ADD COLUMN billing_encounter_id INT NULL');
    const lifecycleDdl = [
      `CREATE TABLE supervision_session_attendees (session_id INT,user_id INT,is_required BOOLEAN,status VARCHAR(32))`,
      `ALTER TABLE clients ADD COLUMN client_status_id INT, ADD COLUMN agency_id INT, ADD COLUMN terminated_at DATETIME, ADD COLUMN updated_by_user_id INT, ADD COLUMN last_activity_at DATETIME, ADD COLUMN status VARCHAR(32) DEFAULT 'ACTIVE', ADD COLUMN provider_id INT, ADD COLUMN service_day VARCHAR(32), ADD COLUMN organization_id INT`,
      `CREATE TABLE client_provider_assignments (id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,organization_id INT,provider_user_id INT,service_day VARCHAR(32),is_active BOOLEAN,is_primary BOOLEAN,updated_by_user_id INT,updated_at DATETIME)`,
      `CREATE TABLE provider_school_assignments (id INT PRIMARY KEY,provider_user_id INT,school_organization_id INT,day_of_week VARCHAR(32),is_active BOOLEAN,slots_total INT,slots_available INT)`,
      `CREATE TABLE client_status_history (id INT AUTO_INCREMENT PRIMARY KEY,client_id INT,changed_by_user_id INT,field_changed VARCHAR(64),from_value TEXT,to_value TEXT,note TEXT)`,
      `CREATE TABLE client_statuses (id INT PRIMARY KEY,status_key VARCHAR(64),label VARCHAR(80))`,
      `INSERT INTO client_statuses VALUES (1,'current','Current'),(2,'terminated','Terminated'),(3,'inactive','Inactive')`,
      `ALTER TABLE office_standing_assignments ADD COLUMN assigned_frequency VARCHAR(32) DEFAULT 'WEEKLY'`,
      `ALTER TABLE office_booking_plans ADD COLUMN booked_frequency VARCHAR(32) DEFAULT 'WEEKLY'`,
      `ALTER TABLE office_events ADD COLUMN slot_state VARCHAR(32), ADD COLUMN google_provider_event_id VARCHAR(255), ADD COLUMN source ENUM('SUPPORT','PROVIDER_REQUEST','YELLOW_CLAIM','ADMIN_OVERRIDE')`,
      `ALTER TABLE office_events ADD COLUMN active_guard_room_id INT GENERATED ALWAYS AS (CASE WHEN status<>'CANCELLED' THEN room_id ELSE NULL END) VIRTUAL,
        ADD COLUMN active_guard_start_at DATETIME GENERATED ALWAYS AS (CASE WHEN status<>'CANCELLED' THEN start_at ELSE NULL END) VIRTUAL,
        ADD COLUMN active_guard_end_at DATETIME GENERATED ALWAYS AS (CASE WHEN status<>'CANCELLED' THEN end_at ELSE NULL END) VIRTUAL,
        ADD UNIQUE KEY uniq_office_events_active_room_slot (active_guard_room_id,active_guard_start_at,active_guard_end_at)`,
      `ALTER TABLE appointments ADD COLUMN clinical_session_id INT, ADD COLUMN cancellation_reason VARCHAR(500), ADD COLUMN canceled_at DATETIME, ADD COLUMN canceled_by_user_id INT`,
      `ALTER TABLE appointments ADD COLUMN audio_only BOOLEAN DEFAULT FALSE, ADD COLUMN video_room_mode VARCHAR(32), ADD COLUMN notes TEXT, ADD COLUMN source VARCHAR(64), ADD COLUMN modality VARCHAR(32), ADD COLUMN service_code VARCHAR(32), ADD COLUMN tenant_service_id INT, ADD COLUMN office_location_id INT, ADD COLUMN business_type VARCHAR(64)`,
      `ALTER TABLE appointment_billing ADD COLUMN responsible_client_id INT, ADD COLUMN package_entitlement_id INT, ADD COLUMN notes VARCHAR(500)`,
      `CREATE TABLE appointment_participants (id INT AUTO_INCREMENT PRIMARY KEY,appointment_id INT,client_id INT,role VARCHAR(32) DEFAULT 'client',is_billing_responsible BOOLEAN DEFAULT FALSE)`,
      `CREATE TABLE appointment_reminders (id INT AUTO_INCREMENT PRIMARY KEY,appointment_id INT,recipient_participant_id INT,status VARCHAR(32))`,
      `ALTER TABLE provider_schedule_events ADD COLUMN agency_id INT, ADD COLUMN client_id INT, ADD COLUMN kind VARCHAR(32), ADD COLUMN recurrence_series_id VARCHAR(64), ADD COLUMN recurrence_frequency VARCHAR(32), ADD COLUMN recurrence_policy VARCHAR(16), ADD COLUMN recurrence_index INT, ADD COLUMN updated_by_user_id INT, ADD COLUMN meeting_completed_at DATETIME`,
      `ALTER TABLE provider_schedule_events ADD COLUMN is_private BOOLEAN DEFAULT FALSE`,
      `CREATE TABLE supervision_sessions (id INT PRIMARY KEY,agency_id INT,supervisor_user_id INT,co_facilitator_user_id INT,supervisee_user_id INT,session_type VARCHAR(32) DEFAULT 'individual',start_at DATETIME,end_at DATETIME,status VARCHAR(32),cancel_reason VARCHAR(500),recurrence_series_id VARCHAR(64),finalized_at DATETIME,updated_at DATETIME)`
    ];
    for (const sql of lifecycleDdl) await pool.query(sql);
    await pool.query("CREATE TABLE user_communications (id INT AUTO_INCREMENT PRIMARY KEY, channel ENUM('email','sms') DEFAULT 'email')");
    await pool.query("CREATE TABLE public_appointment_requests (id INT PRIMARY KEY, status VARCHAR(24))");
    for (const file of ['1636_private_cancellation_offers.sql','1637_schedule_notice_buffer.sql','1690_reviewed_cancellation_outreach.sql']) {
      const sql = await readFile(new URL(`../../../../database/migrations/${file}`,import.meta.url),'utf8');
      for (const statement of splitSqlStatements(stripSqlLineComments(sql))) await pool.query(statement);
    }
    await pool.query('ALTER TABLE office_standing_assignments ADD UNIQUE KEY uniq_office_standing_assignment_slot (room_id,provider_id,weekday,hour,assigned_frequency)');
    await pool.query("INSERT INTO office_standing_assignments (id,room_id,provider_id,weekday,hour,assigned_frequency,is_active) VALUES (91,4,9,1,10,'MONTHLY',1),(92,4,9,1,10,'EVERY_4_WEEKS',0)");
    for (const file of ['1559_recurring_schedule_window.sql','1560_client_termination_scheduling.sql']) {
      const sql = await readFile(new URL(`../../../../database/migrations/${file}`,import.meta.url),'utf8');
      for (const statement of splitSqlStatements(stripSqlLineComments(sql))) await pool.query(statement);
    }
    const closureSql=await readFile(new URL('../../../../database/migrations/1879_client_inactive_review.sql',import.meta.url),'utf8');
    for(const statement of splitSqlStatements(stripSqlLineComments(closureSql)).filter(sql=>/^ALTER TABLE (clients|client_schedule_termination_jobs)\b/.test(sql.trim()))) await pool.query(statement);
    [migratedMonthly] = await pool.query('SELECT id,assigned_frequency,legacy_monthly_four_weeks FROM office_standing_assignments ORDER BY id');
    await clinicalPool.query(`CREATE TABLE clinical_notes (id BIGINT AUTO_INCREMENT PRIMARY KEY, clinical_session_id INT, agency_id INT, client_id INT, title VARCHAR(255), note_payload LONGTEXT, metadata_json JSON, created_by_user_id INT, note_type VARCHAR(80), content_hash VARCHAR(128), provider_signed_by_user_id INT, is_billable BOOLEAN DEFAULT FALSE, is_deleted BOOLEAN DEFAULT FALSE, provider_signed_at DATETIME)`);
    await clinicalPool.query('CREATE TABLE clinical_note_addenda (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, clinical_note_id BIGINT, agency_id INT)');
    const revisionSql = await readFile(new URL('../../../../database/clinical_migrations/027_immutable_note_revisions.sql',import.meta.url),'utf8');
    for (const statement of splitSqlStatements(stripSqlLineComments(revisionSql))) {
      if (/^CREATE TABLE IF NOT EXISTS clinical_note_revision/.test(statement.trim())) await clinicalPool.query(statement);
    }
    await clinicalPool.query(`CREATE TABLE clinical_claims (id INT AUTO_INCREMENT PRIMARY KEY, clinical_session_id INT, agency_id INT, client_id INT, claim_number VARCHAR(120), claim_status VARCHAR(60), amount_cents INT, currency_code VARCHAR(8), claim_payload LONGTEXT, metadata_json JSON, created_by_user_id INT)`);
    for (const [db, path] of [[pool, '../../../../database/migrations/1839_tutoring_booking_learning_context.sql'], [pool, '../../../../database/migrations/1429_self_pay_service_rates.sql'], [pool, '../../../../database/migrations/1424_appointment_change_workflows.sql'], [pool, '../../../../database/migrations/1425_appointment_waivers_and_package_credits.sql'], [pool, '../../../../database/migrations/1419_recurring_session_context.sql'], [clinicalPool, '../../../../database/clinical_migrations/015_appointment_clinical_sessions.sql']]) {
      const sql = await readFile(new URL(path, import.meta.url), 'utf8');
      for (const statement of splitSqlStatements(stripSqlLineComments(sql))) await db.query(statement);
    }
    const outcomesSql = await readFile(new URL('../../../../database/migrations/1666_supervision_schedule_actions.sql',import.meta.url),'utf8');
    for (const sql of splitSqlStatements(stripSqlLineComments(outcomesSql)).filter(sql=>/^ALTER TABLE supervision_sessions|^CREATE TABLE IF NOT EXISTS supervision_schedule_actions/.test(sql.trim()))) await pool.query(sql);
  }, 20000);
  beforeEach(async () => {
    for (const table of ['self_pay_service_rates', 'agency_self_pay_settings', 'appointment_change_waivers', 'appointment_billing', 'clinical_record_refs', 'clients', 'users', 'practitioner_session_credit_ledger', 'practitioner_client_package_entitlements', 'practitioner_session_packages', 'appointment_change_workflows', 'office_events', 'appointments', 'provider_schedule_events', 'office_booking_plans', 'office_standing_assignments', 'booking_packages', 'booking_package_entitlements', 'booking_package_ledger']) await pool.query(`DELETE FROM ${table}`);
    for (const table of ['provider_school_assignments','client_status_history','client_provider_assignments','supervision_schedule_actions','client_schedule_termination_items','client_schedule_termination_jobs','appointment_participants','appointment_reminders','supervision_session_attendees','supervision_sessions']) await pool.query(`DELETE FROM ${table}`);
    await pool.query(`INSERT INTO users (id,first_name,last_name) VALUES (9, 'Test', 'Provider')`);
    await pool.query('DELETE FROM office_rooms');
    await pool.query("INSERT INTO office_rooms (id,room_number,name) VALUES (4,4,'Office #4'),(5,5,'Office #5')");
    await pool.query("REPLACE INTO office_locations VALUES (2,'Test building',2)");
    await pool.query('DELETE FROM user_agencies'); await pool.query('INSERT INTO user_agencies VALUES (9,2,1)');
    await pool.query('DELETE FROM office_location_agencies'); await pool.query('INSERT INTO office_location_agencies VALUES (2,2)');
    await pool.query('DELETE FROM office_request_email_queue');
    await clinicalPool.query('DELETE FROM clinical_claims');
    await clinicalPool.query('DELETE FROM clinical_note_revision_heads');
    await clinicalPool.query('DELETE FROM clinical_note_revisions');
    await clinicalPool.query('DELETE FROM clinical_notes');
    await clinicalPool.query('DELETE FROM clinical_sessions');
    await pool.query(`INSERT INTO office_standing_assignments (id, room_id, weekday, hour, provider_id, available_since_date) VALUES (7, 4, 1, 10, 9, '2099-01-05')`);
    await pool.query(`INSERT INTO office_booking_plans (id, standing_assignment_id, booking_start_date, active_until_date, skipped_dates_json) VALUES (3, 7, '2099-01-05', '2099-01-19', '[]')`);
    await pool.query(`INSERT INTO office_events (id, office_location_id, room_id, start_at, end_at, status, standing_assignment_id, booking_plan_id, assigned_provider_id, booked_provider_id, client_id, clinical_session_id)
      VALUES (20, 2, 4, '2099-01-05 17:00:00', '2099-01-05 18:00:00', 'BOOKED', 7, 3, 9, 9, 8, 30)`);
    await pool.query(`INSERT INTO appointments (id, agency_id, provider_user_id, office_event_id, provider_schedule_event_id, room_id, start_at, end_at, status)
      VALUES (10, 1, 9, 20, 40, 4, '2099-01-05 17:00:00', '2099-01-05 18:00:00', 'scheduled')`);
    await pool.query(`INSERT INTO provider_schedule_events (id, provider_id, start_at, end_at, status, updated_at) VALUES (40, 9, '2099-01-05 17:00:00', '2099-01-05 18:00:00', 'ACTIVE', NULL)`);
    await clinicalPool.query(`INSERT INTO clinical_sessions (id, agency_id, client_id, office_event_id, appointment_id, scheduled_start_at, scheduled_end_at) VALUES (30, 1, 8, 20, 10, '2099-01-05 17:00:00', '2099-01-05 18:00:00')`);
    await pool.query("INSERT INTO clients (id,client_status_id,agency_id) VALUES (8,1,1),(11,1,1)");
    await pool.query("INSERT INTO appointment_participants (id,appointment_id,client_id,is_billing_responsible) VALUES (1,10,8,1)");
    await pool.query("INSERT INTO appointment_reminders (appointment_id,recipient_participant_id,status) VALUES (10,1,'pending')");
    await pool.query(`UPDATE office_booking_plans SET session_context_json='{"clientId":8,"agencyId":1}' WHERE id=3`);
    await pool.query(`INSERT INTO booking_packages (id, name, consume_on) VALUES (2, 'Test package', 'reserve')`);
    await pool.query(`INSERT INTO booking_package_entitlements (id, agency_id, package_id, client_id, sessions_remaining, sessions_reserved, status) VALUES (6, 1, 2, 8, 1, 0, 'ACTIVE')`);
  });
  afterAll(async () => {
    await Promise.all([pool.end(), clinicalPool.end()]);
    if (admin) {
      for (const name of created) await admin.query(`DROP DATABASE ${name}`);
      await admin.end();
    }
  });
  const move = () => moveOfficeSessionOccurrence({ eventId: 20, newRoomId: 5, startAt: '2099-01-06 17:00:00', endAt: '2099-01-06 18:00:00', timeZone: 'America/Denver', actorUserId: 9 });
  it('reads the canonical 5 PM appointment instead of a stale 10 AM calendar copy without modifying either row',async()=>{
    await pool.query("UPDATE appointments SET office_event_id=NULL,start_at='2026-12-04 00:00:00',end_at='2026-12-04 01:00:00',source_timezone='America/Denver' WHERE id=10");
    await pool.query("UPDATE provider_schedule_events SET start_at='2026-12-03 17:00:00',end_at='2026-12-03 18:00:00' WHERE id=40");
    const events=await appointmentCalendarFallbacks({providerId:9,agencyId:1,windowStart:'2026-11-30 07:00:00',windowEnd:'2026-12-07 07:00:00'},pool);
    expect(events).toMatchObject([{id:40,appointmentId:10,startAt:'2026-12-04T00:00:00.000Z',calendarStartAt:'2026-12-03T17:00:00.000Z',calendarTimingMismatch:true}]);
    const [[saved]]=await pool.query("SELECT DATE_FORMAT(start_at,'%Y-%m-%d %H:%i:%s') AS start_at FROM appointments WHERE id=10");
    const [[copy]]=await pool.query("SELECT DATE_FORMAT(start_at,'%Y-%m-%d %H:%i:%s') AS start_at FROM provider_schedule_events WHERE id=40");
    expect(saved.start_at).toBe('2026-12-04 00:00:00');expect(copy.start_at).toBe('2026-12-03 17:00:00');
    expect(await readProviderCalendarBusy(pool,{providerId:9,startAt:'2026-12-03T17:00:00Z',endAt:'2026-12-03T18:00:00Z'})).toEqual([]);
    const busy=await readProviderCalendarBusy(pool,{providerId:9,startAt:'2026-12-04T00:00:00Z',endAt:'2026-12-04T01:00:00Z'});
    expect(busy).toHaveLength(1);expect(busy[0].start.toISOString()).toBe('2026-12-04T00:00:00.000Z');
  });
  it('applies both migrations and enforces appointment/client clinical uniqueness', async () => {
    await expect(clinicalPool.query(`INSERT INTO clinical_sessions (id, agency_id, client_id, appointment_id) VALUES (31, 1, 8, 10)`)).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
  });
  it('round-trips the additive tutoring context without relabeling prior appointments or changing price', async () => {
    const context={version:1,subjectLabel:"Math's practice",serviceEnrollmentId:1038,studentSubjectId:71,generalSupport:false};
    const [[original]]=await pool.execute('SELECT * FROM appointments WHERE id=10');
    expect(Appointment.mapRow(original).learningContext).toBeNull();
    await pool.execute('UPDATE appointments SET learning_context_json=? WHERE id=10',[JSON.stringify(context)]);
    const [[stored]]=await pool.execute('SELECT * FROM appointments WHERE id=10');
    expect(Appointment.mapRow(stored).learningContext).toEqual(context);
    expect(stored.title).toBe(original.title);
    expect(stored.cancellation_fee_cents).toBe(original.cancellation_fee_cents);
    expect(stored.start_at).toEqual(original.start_at);
  });
  it('isolates provider rates by agency and restores inheritance when an override is cleared', async () => {
    await pool.execute(`INSERT INTO self_pay_service_rates (agency_id, tenant_service_id, provider_user_id, rate_cents, rate_unit, updated_by_user_id)
      VALUES (1, 10, 0, 12000, 'hour', 9), (1, 10, 9, 0, 'session', 9), (2, 10, 9, 90000, 'session', 9)`);
    const args = { agencyId: 1, providerId: 9, service: { id: 10, priceCents: 5000 }, durationMinutes: 50 };
    expect(await resolveSelfPayQuote(args)).toMatchObject({ amountCents: 0, source: 'provider' });
    await pool.execute('DELETE FROM self_pay_service_rates WHERE agency_id = 1 AND provider_user_id = 9');
    expect(await resolveSelfPayQuote(args)).toMatchObject({ amountCents: 10000, source: 'agency' });
    await pool.execute('DELETE FROM self_pay_service_rates WHERE agency_id = 1');
    expect(await resolveSelfPayQuote(args)).toMatchObject({ amountCents: 5000, source: 'catalog' });
    expect(await getAgencySelfPayOnly(1)).toBe(false);
    await pool.execute('INSERT INTO agency_self_pay_settings (agency_id, self_pay_only, updated_by_user_id) VALUES (1, 1, 9)');
    expect(await getAgencySelfPayOnly(1)).toBe(true);
  });
  it('blocks claim creation for a self-pay-only clinical session', async () => {
    await clinicalPool.execute("UPDATE clinical_sessions SET scheduled_start_at = '2020-01-01 17:00:00', claim_blocked_reason = 'SELF_PAY_ONLY: Insurance claims disabled' WHERE id = 30");
    await expect(ClinicalClaim.create({ clinicalSessionId: 30, agencyId: 1, clientId: 8, createdByUserId: 9 })).rejects.toMatchObject({ status: 409 });
    const [[row]] = await clinicalPool.query('SELECT COUNT(*) AS total FROM clinical_claims');
    expect(row.total).toBe(0);
  });
  it('persists a workflow draft without modifying appointment status', async () => {
    await pool.execute(`INSERT INTO appointment_change_workflows (appointment_id, agency_id, facts_json, updated_by_user_id) VALUES (?, ?, ?, ?)`,
      [10, 1, JSON.stringify({ eventType: 'canceled', reasons: ['illness'] }), 9]);
    const [[row]] = await pool.query('SELECT * FROM appointment_change_workflows WHERE appointment_id = 10');
    expect(row.status).toBe('draft'); expect(row.facts_json.reasons).toEqual(['illness']);
    const [[appointment]] = await pool.query('SELECT status FROM appointments WHERE id = 10');
    expect(appointment.status).toBe('scheduled');
  });
  it('attaches one signed nonbillable note on retry and blocks an explicit claim insert', async () => {
    const appointment = { id: 10, agencyId: 1, clinicalSessionId: 30, officeEventId: 20 };
    await blockAppointmentChangeClaims(appointment, 'no_show');
    const options = { appointment, eventType: 'no_show', narrative: 'Synthetic client did not attend.', actorUserId: 9, signedAt: '2026-09-12 16:00:00' };
    const first = await attachAppointmentChangeNotes(options);
    expect(await attachAppointmentChangeNotes(options)).toEqual(first);
    const [[note]] = await clinicalPool.query('SELECT * FROM clinical_notes WHERE id = ?', [first[0].id]);
    expect(note.is_billable).toBe(0); expect(note.provider_signed_by_user_id).toBe(9);
    expect(note.provider_signed_at.toISOString()).toBe('2026-09-12T16:00:00.000Z');
    expect(note.clinical_session_id).toBe(30); expect(note.note_type).toBe('APPOINTMENT_CHANGE');
    await clinicalPool.execute("UPDATE clinical_sessions SET scheduled_start_at = '2020-01-01 17:00:00' WHERE id = 30");
    await expect(ClinicalClaim.create({ clinicalSessionId: 30, agencyId: 1, clientId: 8, createdByUserId: 9 })).rejects.toThrow('blocked');
    const [[count]] = await clinicalPool.query('SELECT COUNT(*) AS n FROM clinical_claims'); expect(count.n).toBe(0);
  });
  it('rejects a claim for a future reservation without releasing the appointment or office', async () => {
    await expect(ClinicalClaim.create({clinicalSessionId:30,agencyId:1,clientId:8,createdByUserId:9})).rejects.toMatchObject({code:'FUTURE_SESSION_RESERVED'});
    const [[appointment]]=await pool.query('SELECT status FROM appointments WHERE id=10');
    const [[office]]=await pool.query('SELECT status FROM office_events WHERE id=20');
    expect(appointment.status).toBe('scheduled');expect(office.status).toBe('BOOKED');
    const [[count]]=await clinicalPool.query('SELECT COUNT(*) AS n FROM clinical_claims');expect(count.n).toBe(0);
  });
  it('uses a practitioner free miss once across concurrent retries', async () => {
    await pool.query(`INSERT INTO practitioner_session_packages VALUES (7, 1, 'Synthetic package', '{"type":"free_rebook"}')`);
    await pool.query(`INSERT INTO practitioner_client_package_entitlements VALUES (8, 1, 8, 7, 1, 6, 1, 'ACTIVE', NULL)`);
    const options = { agencyId: 1, clientId: 8, entitlementId: 8, providerScheduleEventId: 40, createdByUserId: 9 };
    const results = await Promise.all([applyMissedSessionPolicy(options), applyMissedSessionPolicy(options)]);
    expect(results.map((r) => r.action).sort()).toEqual(['ALREADY_APPLIED', 'FREE_REBOOK']);
    const [[entitlement]] = await pool.query('SELECT * FROM practitioner_client_package_entitlements WHERE id = 8');
    expect(entitlement.sessions_remaining).toBe(6); expect(entitlement.free_rebooks_remaining).toBe(0);
    const [[count]] = await pool.query('SELECT COUNT(*) AS n FROM practitioner_session_credit_ledger'); expect(count.n).toBe(1);
  });
  it('uses saved appointment dates to select the following members of a virtual series', async () => {
    await pool.query("UPDATE provider_schedule_events SET recurrence_series_id='weekly' WHERE id=40");
    await pool.query(`INSERT INTO provider_schedule_events (id, provider_id, recurrence_series_id, start_at, end_at, status)
      VALUES (41,9,'weekly','2099-01-11 17:00:00','2099-01-11 18:00:00','ACTIVE'),
             (42,9,'weekly','2099-01-19 17:00:00','2099-01-19 18:00:00','ACTIVE'),
             (43,9,NULL,'2099-01-26 17:00:00','2099-01-26 18:00:00','ACTIVE')`);
    await pool.query(`INSERT INTO appointments (id, agency_id, provider_user_id, provider_schedule_event_id, start_at, end_at, status, modality)
      VALUES (11,1,9,41,'2099-01-12 17:00:00','2099-01-12 18:00:00','scheduled','TELEHEALTH')`);
    const rows = await ProviderScheduleEvent.listActiveSeriesFromPoint({ recurrenceSeriesId: 'weekly',
      providerId: 9, fromStartAt: '2099-01-12 17:00:00', appointmentSeries: true });
    expect(rows.map(row => row.id)).toEqual([41, 42]);
  });
  it('moves the same session across all three records and records the original plan exception', async () => {
    await pool.query("UPDATE office_events SET recurrence_group_id='original-series' WHERE id=20");
    await pool.query("UPDATE provider_schedule_events SET recurrence_series_id='original-series',recurrence_frequency='WEEKLY',recurrence_policy='FINITE',recurrence_index=0 WHERE id=40");
    await move();
    const [[event]] = await pool.query('SELECT * FROM office_events WHERE id = 20');
    const [[appointment]] = await pool.query('SELECT * FROM appointments WHERE id = 10');
    const [[session]] = await clinicalPool.query('SELECT * FROM clinical_sessions WHERE id = 30');
    const [[plan]] = await pool.query('SELECT * FROM office_booking_plans WHERE id = 3');
    expect(event.room_id).toBe(5);
    expect(event.standing_assignment_id).toBeNull();
    expect(event.booking_plan_id).toBeNull();
    expect(event.recurrence_group_id).toBeNull();
    const [[calendar]] = await pool.query('SELECT recurrence_series_id,recurrence_frequency,recurrence_policy,recurrence_index FROM provider_schedule_events WHERE id=40');
    expect(Object.values(calendar)).toEqual([null,null,null,null]);
    expect(appointment.start_at.toISOString()).toBe('2099-01-06T17:00:00.000Z');
    expect(session.scheduled_start_at.toISOString()).toBe(appointment.start_at.toISOString());
    expect(plan.skipped_dates_json).toEqual(['2099-01-05']);
  });
  it('detaches week two and moves only the selected and following appointments of this client', async () => {
    await pool.query("UPDATE appointments SET modality='IN_PERSON' WHERE id=10");
    const weeks = ['12', '19', '26'];
    for (const [index, day] of weeks.entries()) {
      const start = `2099-01-${day} 17:00:00`;
      const end = `2099-01-${day} 18:00:00`;
      await pool.execute(`INSERT INTO office_events (id, office_location_id, room_id, start_at, end_at, status, standing_assignment_id, booking_plan_id, booked_provider_id, client_id)
        VALUES (?,2,4,?,?,'BOOKED',7,3,9,8)`, [21 + index, start, end]);
      await pool.execute(`INSERT INTO appointments (id, agency_id, provider_user_id, office_event_id, room_id, start_at, end_at, status, modality)
        VALUES (?,1,9,?,4,?,?,'scheduled','IN_PERSON')`, [11 + index, 21 + index, start, end]);
    }
    await pool.query(`INSERT INTO office_events (id, office_location_id, room_id, start_at, end_at, status, standing_assignment_id, booking_plan_id, booked_provider_id, client_id)
      VALUES (24,2,4,'2099-02-02 17:00:00','2099-02-02 18:00:00','BOOKED',7,3,9,8),
             (25,2,4,'2099-02-09 17:00:00','2099-02-09 18:00:00','BOOKED',7,3,9,11)`);
    await pool.query(`INSERT INTO appointments (id, agency_id, provider_user_id, office_event_id, room_id, start_at, end_at, status, modality)
      VALUES (14,1,9,24,4,'2099-02-02 17:00:00','2099-02-02 18:00:00','scheduled','IN_PERSON'),
             (15,1,9,25,4,'2099-02-09 17:00:00','2099-02-09 18:00:00','scheduled','IN_PERSON')`);
    const move = (eventId, day, futureAppointments = false) => moveOfficeSessionOccurrence({
      eventId, newRoomId: 5, startAt: `${day} 17:00:00`, endAt: `${day} 18:00:00`,
      timeZone: 'America/Denver', actorUserId: 9, futureAppointments
    });
    await move(21, '2099-01-28');
    expect(new Set(await move(22, '2099-01-20', true))).toEqual(new Set([22, 23, 24]));
    const [rows] = await pool.query('SELECT start_at FROM appointments ORDER BY id');
    expect(rows.map(row => row.start_at.toISOString())).toEqual([
      '2099-01-05T17:00:00.000Z', '2099-01-28T17:00:00.000Z', '2099-01-20T17:00:00.000Z',
      '2099-01-27T17:00:00.000Z', '2099-02-03T17:00:00.000Z', '2099-02-09T17:00:00.000Z'
    ]);
    const [moved] = await pool.query('SELECT recurrence_group_id FROM office_events WHERE id IN (22,23,24)');
    expect(moved[0].recurrence_group_id).toBeTruthy();
    expect(new Set(moved.map(row => row.recurrence_group_id)).size).toBe(1);
  });
  it('rolls back every main record when the target room is occupied', async () => {
    await pool.query(`INSERT INTO office_events (id, room_id, start_at, end_at, status, booked_provider_id) VALUES (21, 5, '2099-01-06 17:30:00', '2099-01-06 18:30:00', 'BOOKED', 11)`);
    await expect(move()).rejects.toThrow('occupied');
    const [[event]] = await pool.query('SELECT room_id FROM office_events WHERE id = 20');
    expect(event.room_id).toBe(4);
  });
  it('blocks moving a signed clinical session', async () => {
    await clinicalPool.query(`INSERT INTO clinical_notes (id, clinical_session_id, is_deleted, provider_signed_at) VALUES (1, 30, FALSE, '2099-01-05 18:10:00')`);
    await expect(move()).rejects.toThrow('signed note');
  });
  it('moves a standing series while preserving its final date and IDs', async () => {
    await moveOfficeSessionSeries({ assignment: { id: 7, office_location_id: 2, room_id: 4, weekday: 1, hour: 10, provider_id: 9 }, newRoomId: 5, newWeekday: 2, newHour: 11, timeZone: 'America/Denver', actorUserId: 9 });
    const [[plan]] = await pool.query('SELECT * FROM office_booking_plans WHERE id = 3');
    expect(plan.active_until_date.toISOString().slice(0, 10)).toBe('2099-01-20');
    const [[event]] = await pool.query('SELECT id, room_id FROM office_events WHERE id = 20');
    expect(event).toMatchObject({ id: 20, room_id: 5 });
  });
  it('serializes concurrent appointment saves across agencies and permits adjacent slots', async () => {
    const row = { providerUserId: 90, startAt: '2099-01-06 18:00:00', endAt: '2099-01-06 19:00:00', status: 'scheduled' };
    const save = id => withAppointmentWindow(pool, row, null, () => pool.execute("INSERT INTO appointments (id, agency_id, provider_user_id, start_at, end_at, status) VALUES (?, ?, ?, ?, ?, 'scheduled')", [id, id, 90, row.startAt, row.endAt]));
    const results = await Promise.allSettled([save(101), save(102)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected').reason.code).toBe('PROVIDER_TIME_CONFLICT');
    await expect(withAppointmentWindow(pool, { ...row, startAt: row.endAt, endAt: '2099-01-06 20:00:00' }, null, async () => 'adjacent')).resolves.toBe('adjacent');
  });
  it('blocks app-only calendar holds and allows the appointment’s own linked calendar event', async () => {
    const row = { providerUserId: 9, startAt: '2099-01-05 17:00:00', endAt: '2099-01-05 18:00:00' };
    await expect(withAppointmentWindow(pool, row, 10, async () => 'saved')).rejects.toMatchObject({ code: 'PROVIDER_TIME_CONFLICT' });
    await expect(withAppointmentWindow(pool, { ...row, providerScheduleEventId: 40, officeEventId:20 }, 10, async () => 'saved')).resolves.toBe('saved');
  });
  it('allows only one concurrent booking to reserve the last package session', async () => {
    const results = await Promise.allSettled([10, 11].map((appointmentId) => BookingPackage.applyAppointmentUsage({ entitlementId: 6, agencyId: 1, appointmentId, mode: 'reserve' })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const [[ent]] = await pool.query('SELECT * FROM booking_package_entitlements WHERE id = 6');
    expect(ent).toMatchObject({ sessions_remaining: 0, sessions_reserved: 1 });
  });
  it('keeps optional group supervision bookable and blocks a required attendee', async () => {
    await pool.query(`INSERT INTO supervision_sessions (id,agency_id,supervisor_user_id,session_type,start_at,end_at,status)
      VALUES (7,1,90,'group','2099-01-06 18:00:00','2099-01-06 19:00:00','SCHEDULED')`);
    await pool.query("INSERT INTO supervision_session_attendees VALUES (7,9,0,'INVITED')");
    const window = { providerUserId: 9, startAt: '2099-01-06 18:00:00', endAt: '2099-01-06 19:00:00' };
    await expect(withAppointmentWindow(pool, window, null, async () => 'available')).resolves.toBe('available');
    await pool.query('UPDATE supervision_session_attendees SET is_required=1 WHERE session_id=7');
    await expect(withAppointmentWindow(pool, window, null, async () => 'available')).rejects.toMatchObject({ code: 'PROVIDER_TIME_CONFLICT' });
  });
  it('consumes once under concurrent completion and does not refund a consumed session on cancellation', async () => {
    const input = { entitlementId: 6, agencyId: 1, appointmentId: 10 };
    await BookingPackage.applyAppointmentUsage({ ...input, mode: 'reserve' });
    await Promise.all([BookingPackage.applyAppointmentUsage({ ...input, mode: 'complete' }), BookingPackage.applyAppointmentUsage({ ...input, mode: 'complete' })]);
    await BookingPackage.applyAppointmentUsage({ ...input, mode: 'release' });
    const [[count]] = await pool.query("SELECT COUNT(*) n FROM booking_package_ledger WHERE direction = 'CONSUME'");
    expect(Number(count.n)).toBe(1);
    const [[ent]] = await pool.query('SELECT * FROM booking_package_entitlements WHERE id = 6');
    expect(ent).toMatchObject({ sessions_remaining: 0, sessions_reserved: 0, status: 'EXHAUSTED' });
  });
  const reviewer = { id: 9, role: 'provider', billingAgencies: [1] };
  async function waiverFixture({ bucket = 'paid', fee = false } = {}) {
    const preview = { appointment: { clientId: 8 }, consequence: { model: fee ? 'fee' : 'package', feeCents: fee ? 2500 : 0 } };
    const facts = { clientId: 8, eventType: 'no_show', waiver: { action: 'recommend', reason: 'family_emergency' } };
    await pool.query(`UPDATE clients SET full_name='Synthetic Client',initials='SC' WHERE id=8`);
    await pool.execute(`INSERT INTO appointment_change_workflows (appointment_id, agency_id, status, facts_json, preview_json, narrative, signed_by_user_id, updated_by_user_id)
      VALUES (10, 1, 'completed', ?, ?, 'Original signed cancellation note.', 9, 9)`, [JSON.stringify(facts), JSON.stringify(preview)]);
    await queueAppointmentWaiver({ appointmentId: 10, agencyId: 1, facts, actorUserId: 9 });
    if (fee) await pool.query(`INSERT INTO appointment_billing (appointment_id, payment_status, amount_cents) VALUES (10, 'fee_pending', 2500)`);
    else {
      // The original appointment model obtains its package link from this column.
      await pool.query('UPDATE appointments SET package_entitlement_id = 6 WHERE id = 10');
      if (bucket === 'free_miss') await pool.query('UPDATE booking_package_entitlements SET free_misses_remaining = 1 WHERE id = 6');
      if (bucket === 'bonus') await pool.query('UPDATE booking_package_entitlements SET bonus_sessions_remaining = 1 WHERE id = 6');
      await BookingPackage.applyAppointmentUsage({ entitlementId: 6, agencyId: 1, appointmentId: 10, mode: 'reserve' });
      await BookingPackage.applyAppointmentUsage({ entitlementId: 6, agencyId: 1, appointmentId: 10, mode: 'forfeit' });
    }
  }
  it.each(['free_miss', 'bonus', 'paid'])('waiver approval restores the original %s bucket once and preserves the signed note', async (bucket) => {
    await waiverFixture({ bucket });
    const options = { appointmentId: 10, user: reviewer, decision: 'approved', reason: 'Family emergency reviewed' };
    expect(await decideAppointmentWaiver(options)).toMatchObject({ status: 'approved', adjustment: { creditBucket: bucket } });
    expect(await decideAppointmentWaiver(options)).toMatchObject({ status: 'approved' });
    const [[ent]] = await pool.query('SELECT * FROM booking_package_entitlements WHERE id = 6');
    expect(ent.sessions_remaining).toBe(1); expect(ent.sessions_reserved).toBe(0);
    expect(ent.free_misses_remaining).toBe(bucket === 'free_miss' ? 1 : 0);
    expect(ent.bonus_sessions_remaining).toBe(bucket === 'bonus' ? 1 : 0);
    const [[original]] = await pool.query('SELECT narrative FROM appointment_change_workflows WHERE appointment_id = 10');
    expect(original.narrative).toBe('Original signed cancellation note.');
    const [[notes]] = await clinicalPool.query("SELECT COUNT(*) AS n, MAX(is_billable) AS billable FROM clinical_notes WHERE note_type = 'APPOINTMENT_WAIVER'");
    expect(notes.n).toBe(1); expect(notes.billable).toBe(0);
    const [[claims]] = await clinicalPool.query('SELECT COUNT(*) AS n FROM clinical_claims'); expect(claims.n).toBe(0);
  });
  it('denial preserves the fee, requires billing access, and cannot be reversed by a repeat request', async () => {
    await waiverFixture({ fee: true });
    const options = { appointmentId: 10, user: reviewer, decision: 'denied', reason: 'Policy applies' };
    await expect(decideAppointmentWaiver({ ...options, user: { id: 9, role: 'provider' } })).rejects.toMatchObject({ status: 403 });
    expect(await decideAppointmentWaiver(options)).toMatchObject({ status: 'denied' });
    const [[billing]] = await pool.query('SELECT * FROM appointment_billing WHERE appointment_id = 10'); expect(billing.amount_cents).toBe(2500);
    await expect(decideAppointmentWaiver({ ...options, decision: 'approved' })).rejects.toThrow('different decision');
  });
  it('waives an unpaid fee and excludes resolved requests from the queue', async () => {
    await waiverFixture({ fee: true });
    expect((await listAppointmentWaivers({ agencyId: 1, user: reviewer })).reviews).toEqual([expect.objectContaining({client_name:'Synthetic Client'})]);
    await decideAppointmentWaiver({ appointmentId: 10, user: reviewer, decision: 'approved', reason: 'Emergency verified' });
    const [[billing]] = await pool.query('SELECT * FROM appointment_billing WHERE appointment_id = 10');
    expect(billing).toMatchObject({ amount_cents: 0, payment_status: 'waived' });
    expect((await listAppointmentWaivers({ agencyId: 1, user: reviewer })).reviews).toHaveLength(0);
  });
  it('leaves paid fees and the pending review intact rather than losing payment history', async () => {
    await waiverFixture({ fee: true });
    await pool.query("UPDATE appointment_billing SET payment_status = 'paid' WHERE appointment_id = 10");
    await expect(decideAppointmentWaiver({ appointmentId: 10, user: reviewer, decision: 'approved', reason: 'Emergency' })).rejects.toThrow('refund or credit');
    const [[review]] = await pool.query('SELECT status FROM appointment_change_waivers WHERE appointment_id = 10'); expect(review.status).toBe('pending');
  });

  it('resumes a committed waiver after clinical storage fails without restoring the credit twice', async () => {
    await waiverFixture({ bucket: 'bonus' });
    const options = { appointmentId: 10, user: reviewer, decision: 'approved', reason: 'Emergency reviewed' };
    const original = clinicalPool.getConnection.bind(clinicalPool);
    const stub = vi.spyOn(clinicalPool, 'getConnection').mockRejectedValueOnce(new Error('clinical unavailable'));
    await expect(decideAppointmentWaiver(options)).rejects.toThrow('clinical unavailable');
    stub.mockImplementation(original);
    const [[review]] = await pool.query('SELECT status FROM appointment_change_waivers WHERE appointment_id = 10'); expect(review.status).toBe('documenting');
    expect(await decideAppointmentWaiver(options)).toMatchObject({ status: 'approved' });
    const [[ent]] = await pool.query('SELECT sessions_remaining, bonus_sessions_remaining FROM booking_package_entitlements WHERE id = 6');
    expect(ent).toEqual({ sessions_remaining: 1, bonus_sessions_remaining: 1 }); stub.mockRestore();
  });
  it('restores a practitioner free miss and keeps its session credit unchanged', async () => {
    await waiverFixture({ fee: true });
    await pool.query(`INSERT INTO practitioner_session_packages VALUES (7, 1, 'Synthetic package', '{"type":"free_rebook"}')`);
    await pool.query(`INSERT INTO practitioner_client_package_entitlements VALUES (8, 1, 8, 7, 1, 6, 1, 'ACTIVE', NULL)`);
    await applyMissedSessionPolicy({ agencyId: 1, clientId: 8, entitlementId: 8, providerScheduleEventId: 40, createdByUserId: 9 });
    await pool.execute('UPDATE appointment_change_workflows SET preview_json = ? WHERE appointment_id = 10', [JSON.stringify({ appointment: { clientId: 8 }, packageBalance: { source: 'practitioner_package', entitlementId: 8 }, consequence: { model: 'package' } })]);
    await decideAppointmentWaiver({ appointmentId: 10, user: reviewer, decision: 'approved', reason: 'Waiver approved' });
    const [[ent]] = await pool.query('SELECT sessions_remaining, free_rebooks_remaining FROM practitioner_client_package_entitlements WHERE id = 8');
    expect(ent).toEqual({ sessions_remaining: 6, free_rebooks_remaining: 1 });
  });

  it('grants new purchase allowances once and leaves existing entitlements untouched', async () => {
    const lookup = vi.spyOn(BookingPackage, 'findById').mockResolvedValue({ id: 2, agencyId: 1, businessType: 'tutoring', learningProgramClassId: null,
      isActive: true, sessionCount: 4, policies: { bonusSessions: 1, freeMisses: 2 } });
    const activated = await BookingPackage.activateEntitlement({ agencyId: 1, clientId: 8, packageId: 2, createdByUserId: 9 });
    expect(activated).toMatchObject({ sessionsPurchased: 4, sessionsRemaining: 5, freeMissesRemaining: 2, bonusSessionsRemaining: 1 });
    await BookingPackage.activateEntitlement({ agencyId: 1, clientId: 8, packageId: 2, entitlementId: activated.id, createdByUserId: 9 });
    const [[row]] = await pool.query('SELECT * FROM booking_package_entitlements WHERE id = ?', [activated.id]);
    expect(row.sessions_remaining).toBe(5); expect(row.free_misses_remaining).toBe(2);
    const [[old]] = await pool.query('SELECT * FROM booking_package_entitlements WHERE id = 6');
    expect(old.free_misses_remaining).toBe(0); expect(old.bonus_sessions_remaining).toBe(0); lookup.mockRestore();
  });

  it('inactivation closes the roster and future care with accurate cancellation attribution',async()=>{
    await Client.update(8,{client_status_id:3,terminated_at:new Date()},9,{hydrate:false});
    const [[client]]=await pool.query('SELECT status,client_status_id,provider_id FROM clients WHERE id=8');
    expect(client).toMatchObject({status:'ARCHIVED',client_status_id:3,provider_id:null});
    const [[appointment]]=await pool.query('SELECT status,cancellation_reason,canceled_by_user_id FROM appointments WHERE id=10');
    expect(appointment).toMatchObject({status:'canceled_by_organization',cancellation_reason:'Client made inactive',canceled_by_user_id:9});
    const [[job]]=await pool.query('SELECT * FROM client_schedule_termination_jobs');expect(job.completed_at).toBeTruthy();
  });

  it('termination cancels future sessions, releases the package and restores a distinct available room without deleting history', async () => {
    await BookingPackage.applyAppointmentUsage({entitlementId:6,agencyId:1,appointmentId:10,mode:'reserve',actorUserId:9});
    await pool.execute('UPDATE appointments SET package_entitlement_id=6 WHERE id=10');
    await Client.update(8,{client_status_id:2,terminated_at:new Date()},9,{hydrate:false});
    const [[roster]]=await pool.query('SELECT status,provider_id FROM clients WHERE id=8');
    expect(roster).toEqual({status:'ARCHIVED',provider_id:null});
    const [[history]]=await pool.query("SELECT COUNT(*) n FROM client_status_history WHERE client_id=8 AND field_changed='status'");expect(history.n).toBe(1);
    const [[appointment]]=await pool.query('SELECT * FROM appointments WHERE id=10');
    expect(appointment.status).toBe('canceled_by_organization'); expect(appointment.cancellation_fee_cents).toBe(0);
    const [events]=await pool.query('SELECT * FROM office_events ORDER BY id');
    expect(events).toHaveLength(2); expect(events[0]).toMatchObject({id:20,status:'CANCELLED',client_id:8,clinical_session_id:30});
    expect(events[1]).toMatchObject({slot_state:'ASSIGNED_AVAILABLE',assigned_provider_id:9,booked_provider_id:null,client_id:null,clinical_session_id:null});
    const [[plan]]=await pool.query('SELECT * FROM office_booking_plans WHERE id=3');expect(plan.is_active).toBe(0);
    const [[room]]=await pool.query('SELECT * FROM office_standing_assignments WHERE id=7');expect(room.is_active).toBe(1);expect(room.client_booking_released_at).toBeTruthy();
    const [[clinical]]=await clinicalPool.query('SELECT * FROM clinical_sessions WHERE id=30');expect(clinical.encounter_status).toBe('cancelled');
    const [[reminder]]=await pool.query('SELECT status FROM appointment_reminders');expect(reminder.status).toBe('canceled');
    const [[credit]]=await pool.query('SELECT sessions_reserved FROM booking_package_entitlements WHERE id=6');expect(credit.sessions_reserved).toBe(0);
    const [[job]]=await pool.query('SELECT * FROM client_schedule_termination_jobs');expect(job.completed_at).toBeTruthy();
    await processClientScheduleTermination(job.id);
    const [[count]]=await pool.query('SELECT COUNT(*) n FROM office_events');expect(count.n).toBe(2);
    await expect(OfficeEvent.upsertSlotState({officeLocationId:2,roomId:4,startAt:'2099-01-05 17:00:00',endAt:'2099-01-05 18:00:00',
      standingAssignmentId:7,bookingPlanId:3,assignedProviderId:9,bookedProviderId:9,slotState:'ASSIGNED_BOOKED',createdByUserId:9})).resolves.toBeNull();
    const [[available]]=await pool.query("SELECT COUNT(*) n FROM office_events WHERE slot_state='ASSIGNED_AVAILABLE'");expect(available.n).toBe(1);

  });
  it('terminates active roster assignments atomically, preserves their rows and reconciles available capacity once',async()=>{
    await pool.query("UPDATE clients SET provider_id=9,organization_id=2,service_day='Monday' WHERE id=8");
    await pool.query("INSERT INTO client_provider_assignments (client_id,organization_id,provider_user_id,service_day,is_active,is_primary) VALUES (8,2,9,'Monday',1,1)");
    await pool.query("INSERT INTO provider_school_assignments VALUES (3,9,2,'Monday',1,5,4)");
    await Client.update(8,{client_status_id:2,terminated_at:new Date()},9,{hydrate:false});
    const [[client]]=await pool.query('SELECT status,provider_id,service_day FROM clients WHERE id=8');
    expect(client).toEqual({status:'ARCHIVED',provider_id:null,service_day:null});
    const [[assignment]]=await pool.query('SELECT client_id,provider_user_id,is_active,is_primary FROM client_provider_assignments');
    expect(assignment).toEqual({client_id:8,provider_user_id:9,is_active:0,is_primary:0});
    const [[slots]]=await pool.query('SELECT slots_available FROM provider_school_assignments');expect(slots.slots_available).toBe(5);
    await Client.update(8,{client_status_id:2},9,{hydrate:false});
    const [[retried]]=await pool.query('SELECT slots_available FROM provider_school_assignments');expect(retried.slots_available).toBe(5);
    const [[history]]=await pool.query("SELECT COUNT(*) n FROM client_status_history WHERE client_id=8 AND field_changed='provider_assignment'");expect(history.n).toBe(1);
  });
  it('preserves a client and its appointments when an unresolved Exchange listing prevents archival',async()=>{
    await pool.query("INSERT INTO client_exchange_listings (id,client_id,status) VALUES (90,8,'requested')");
    try {
      await expect(Client.update(8,{status:'ARCHIVED'},9,{hydrate:false})).rejects.toMatchObject({status:409});
      const [[client]]=await pool.query('SELECT status FROM clients WHERE id=8');expect(client.status).toBe('ACTIVE');
      const [[appointment]]=await pool.query('SELECT status FROM appointments WHERE id=10');expect(appointment.status).toBe('scheduled');
    }finally{await pool.query('DELETE FROM client_exchange_listings WHERE id=90');}
  });
  it('rolls back the client status when required roster history cannot be recorded',async()=>{
    const conn=await pool.getConnection();
    const execute=conn.execute.bind(conn);
    const executeSpy=vi.spyOn(conn,'execute').mockImplementation((sql,...args)=>sql.includes('INSERT INTO client_status_history')?Promise.reject(new Error('test audit unavailable')):execute(sql,...args));
    const connectionSpy=vi.spyOn(pool,'getConnection').mockResolvedValueOnce(conn);
    try{
      await expect(Client.update(8,{client_status_id:2,terminated_at:new Date()},9,{hydrate:false})).rejects.toThrow('test audit unavailable');
    }finally{executeSpy.mockRestore();connectionSpy.mockRestore();}
    const [[client]]=await pool.query('SELECT status,client_status_id,terminated_at FROM clients WHERE id=8');
    expect(client).toEqual({status:'ACTIVE',client_status_id:1,terminated_at:null});
    const [[jobs]]=await pool.query('SELECT COUNT(*) n FROM client_schedule_termination_jobs');expect(jobs.n).toBe(0);
    const [[appointment]]=await pool.query('SELECT status FROM appointments WHERE id=10');expect(appointment.status).toBe('scheduled');
  });
  it.each([0,1])('client termination never reopens an archived provider room (assignment active=%i)', async active => {
    await pool.query("UPDATE users SET status='ARCHIVED',is_archived=1 WHERE id=9");
    await pool.execute('UPDATE office_standing_assignments SET is_active=? WHERE id=7',[active]);
    await Client.update(8,{client_status_id:2,terminated_at:new Date()},9,{hydrate:false});
    const [events]=await pool.query('SELECT id,status,slot_state FROM office_events');
    expect(events).toEqual([{id:20,status:'CANCELLED',slot_state:null}]);
    const [[job]]=await pool.query('SELECT id FROM client_schedule_termination_jobs');
    await processClientScheduleTermination(job.id);
    const [[count]]=await pool.query("SELECT COUNT(*) n FROM office_events WHERE status<>'CANCELLED'");
    expect(count.n).toBe(0);
  });

  it('retries clinical database failures without restoring the booking or losing the durable job', async () => {
    const execute = clinicalPool.execute.bind(clinicalPool);
    const spy=vi.spyOn(clinicalPool,'execute').mockImplementationOnce(async()=>{throw Object.assign(new Error('test outage'),{code:'TEST_OUTAGE'});}).mockImplementation(execute);
    await Client.update(8,{client_status_id:2},9,{hydrate:false});spy.mockRestore();
    const [[job]]=await pool.query('SELECT * FROM client_schedule_termination_jobs');expect(job.completed_at).toBeNull();expect(job.last_error_code).toBe('TEST_OUTAGE');
    await processClientScheduleTermination(job.id);
    const [[clinical]]=await clinicalPool.query('SELECT encounter_status FROM clinical_sessions WHERE id=30');expect(clinical.encounter_status).toBe('cancelled');
    const [[count]]=await pool.query("SELECT COUNT(*) n FROM office_events WHERE status<>'CANCELLED'");expect(count.n).toBe(1);
  });
  it('preserves other group clients and the room, and only cancels the terminated participant reminder', async () => {
    await pool.query('INSERT INTO appointment_participants (id,appointment_id,client_id) VALUES (2,10,11)');
    await pool.query("INSERT INTO appointment_reminders (appointment_id,recipient_participant_id,status) VALUES (10,2,'pending')");
    await pool.query("INSERT INTO appointment_billing (appointment_id,responsible_client_id) VALUES (10,8)");
    await Client.update(8,{client_status_id:2},9,{hydrate:false});
    const [[a]]=await pool.query('SELECT status FROM appointments WHERE id=10');expect(a.status).toBe('scheduled');
    const [people]=await pool.query('SELECT client_id FROM appointment_participants WHERE appointment_id=10');expect(people).toEqual([{client_id:11}]);
    const [[room]]=await pool.query('SELECT status FROM office_events WHERE id=20');expect(room.status).toBe('BOOKED');
    const [reminders]=await pool.query('SELECT status FROM appointment_reminders ORDER BY id');expect(reminders.map(r=>r.status)).toEqual(['canceled','pending']);
    const [[billing]]=await pool.query('SELECT payment_status,responsible_client_id FROM appointment_billing WHERE appointment_id=10');expect(billing).toMatchObject({payment_status:'review',responsible_client_id:null});
  });
  it('leaves historical and completed appointments unchanged', async () => {
    await pool.query("UPDATE appointments SET start_at='2020-01-01 00:00:00',status='completed' WHERE id=10");
    await pool.query("UPDATE office_events SET start_at='2020-01-01 00:00:00' WHERE id=20");
    await clinicalPool.query("UPDATE clinical_sessions SET scheduled_start_at='2020-01-01 00:00:00',encounter_status='completed' WHERE id=30");
    await Client.update(8,{client_status_id:2},9,{hydrate:false});
    const [[a]]=await pool.query('SELECT status FROM appointments WHERE id=10');expect(a.status).toBe('completed');
    const [[c]]=await clinicalPool.query('SELECT encounter_status FROM clinical_sessions WHERE id=30');expect(c.encounter_status).toBe('completed');
  });
  it('separates single supervision cancellation from ending its series, including a previously cancelled anchor', async () => {
    await pool.query(`INSERT INTO supervision_sessions (id,agency_id,supervisor_user_id,start_at,end_at,status,recurrence_series_id) VALUES
      (1,1,9,'2099-01-01 16:00:00','2099-01-01 17:00:00','SCHEDULED','s'),
      (2,1,9,'2099-01-08 16:00:00','2099-01-08 17:00:00','SCHEDULED','s'),
      (3,1,9,'2099-01-15 16:00:00','2099-01-15 17:00:00','CANCELLED','s')`);
    await pool.query('UPDATE supervision_sessions SET recurrence_horizon_held=1 WHERE id=3');
    expect((await cancelMeetingOccurrences({kind:'supervision',eventId:2,actorUserId:9,cancelReason:'Holiday break'})).cancelledCount).toBe(1);
    const [[cancelled]] = await pool.query('SELECT cancel_reason FROM supervision_sessions WHERE id=2');
    expect(cancelled.cancel_reason).toBe('Holiday break');
    let [rows]=await pool.query('SELECT status,recurrence_stopped FROM supervision_sessions ORDER BY id');
    expect(rows[0].status).toBe('SCHEDULED'); expect(rows[1].recurrence_stopped).toBe(0);
    expect((await cancelMeetingOccurrences({kind:'supervision',eventId:2,scope:'future',actorUserId:9})).cancelledCount).toBe(1);
    [rows]=await pool.query('SELECT status,recurrence_stopped,recurrence_horizon_held FROM supervision_sessions ORDER BY id');
    expect(rows.map(r=>r.status)).toEqual(['SCHEDULED','CANCELLED','CANCELLED']);expect(rows.every(r=>r.recurrence_stopped===1 && r.recurrence_horizon_held===0)).toBe(true);
  });
  it.each(['TEAM_MEETING','SCHEDULE_HOLD'])('serializes %s future cancellation with an in-flight silent extension', async kind => {
    await pool.query("UPDATE provider_schedule_events SET agency_id=NULL,kind=?,client_id=NULL,recurrence_series_id='m' WHERE id=40",[kind]);
    let signal,finish;
    const ready=new Promise(resolve=>signal=resolve), gate=new Promise(resolve=>finish=resolve);
    const renewing=withRecurringScheduleEdit(async db=>{
      signal();await gate;
      await db.query(`INSERT INTO provider_schedule_events (id,agency_id,provider_id,kind,status,recurrence_series_id,start_at,end_at)
        VALUES (41,NULL,9,?,'ACTIVE','m','2099-01-12 17:00:00','2099-01-12 18:00:00')`,[kind]);
    });
    await ready;
    const cancel=cancelMeetingOccurrences({kind:'meeting',eventId:40,scope:'future',actorUserId:9});
    finish();await renewing;await cancel;
    const [rows]=await pool.query('SELECT status,recurrence_stopped FROM provider_schedule_events ORDER BY id');
    expect(rows).toEqual([{status:'CANCELLED',recurrence_stopped:1},{status:'CANCELLED',recurrence_stopped:1}]);
  });

  it('does not overwrite another provider when a calendar-month occurrence lands on their room booking', async () => {
    await expect(OfficeEvent.upsertSlotState({officeLocationId:2,roomId:4,startAt:'2099-01-05 17:00:00',endAt:'2099-01-05 18:00:00',
      standingAssignmentId:8,assignedProviderId:12,bookedProviderId:12,slotState:'ASSIGNED_BOOKED',createdByUserId:12})).resolves.toBeNull();
    const [[room]]=await pool.query('SELECT booked_provider_id,client_id FROM office_events WHERE id=20');expect(room).toMatchObject({booked_provider_id:9,client_id:8});
  });

  it('cancels the shared appointment when both group clients terminate together', async () => {
    await pool.query('INSERT INTO appointment_participants (id,appointment_id,client_id) VALUES (2,10,11)');
    await Promise.all([8,11].map(id=>Client.update(id,{client_status_id:2},9,{hydrate:false})));
    const [[a]]=await pool.query('SELECT status FROM appointments WHERE id=10');expect(a.status).toBe('canceled_by_organization');
    const [[room]]=await pool.query('SELECT status FROM office_events WHERE id=20');expect(room.status).toBe('CANCELLED');
  });

  it('preserves existing Monthly dates without colliding with inactive four-week history',()=>{
    expect(migratedMonthly).toEqual([{id:91,assigned_frequency:'MONTHLY',legacy_monthly_four_weeks:1},{id:92,assigned_frequency:'EVERY_4_WEEKS',legacy_monthly_four_weeks:0}]);
  });

  it('does not stop a plan now used by another client because of an old client-linked room record', async () => {
    await pool.query(`UPDATE office_booking_plans SET session_context_json='{"clientId":11,"agencyId":1}' WHERE id=3`);
    await pool.query("UPDATE office_events SET start_at='2020-01-01 00:00:00',status='CANCELLED' WHERE id=20");
    await pool.query("UPDATE appointments SET start_at='2020-01-01 00:00:00',status='completed' WHERE id=10");
    await Client.update(8,{client_status_id:2},9,{hydrate:false});
    const [[plan]]=await pool.query('SELECT is_active FROM office_booking_plans WHERE id=3');expect(plan.is_active).toBe(1);
  });

});
