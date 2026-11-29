import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: {} }));
import { loadStaffSessionSnapshot } from '../staffSessionSnapshot.service.js';
import { readMySessionSnapshot } from '../../controllers/staffSessionSnapshot.controller.js';

describe.runIf(process.env.MOBILE_MYSQL_TEST === '1')('weekly session snapshot on synthetic MySQL records', () => {
  const name = `staff_snapshot_${process.pid}`;
  const base = { userId: 7, agencyId: 21, now: new Date('2026-11-28T18:00:00Z'), timeZone: 'America/Denver' };
  let admin, db;
  beforeAll(async () => {
    const address = process.env.MOBILE_MYSQL_SOCKET
      ? { socketPath: process.env.MOBILE_MYSQL_SOCKET }
      : { host: '127.0.0.1', port: Number(process.env.MOBILE_MYSQL_PORT || 3408) };
    const options = { ...address, user: 'root', password: process.env.MOBILE_MYSQL_PASSWORD || '', multipleStatements: true, timezone: '+00:00', dateStrings: true };
    admin = await mysql.createConnection(options); await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    db = mysql.createPool({ ...options, database: name, connectionLimit: 6 });
    await db.query(`
      CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(64),timezone VARCHAR(64),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0);
      CREATE TABLE users(id INT PRIMARY KEY,is_demo BOOLEAN DEFAULT 0);
      CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN DEFAULT 1);
      CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,provider_id INT,termination_last_provider_id INT,termination_effective_date DATE,terminated_at DATETIME,compliance_archived_at DATETIME,status VARCHAR(32));
      CREATE TABLE client_provider_assignments(client_id INT,provider_user_id INT,is_active BOOLEAN);
      CREATE TABLE agency_service_locations(id INT PRIMARY KEY,agency_id INT,place_of_service VARCHAR(2));
      CREATE TABLE office_events(id INT PRIMARY KEY,service_location_id INT);
      CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,start_at DATETIME,end_at DATETIME,source_timezone VARCHAR(64),status VARCHAR(32),modality VARCHAR(32),business_type VARCHAR(32),clinical_session_id INT,office_event_id INT,provider_schedule_event_id INT,service_location_id INT,room_id INT,cancellation_recommendation_json JSON);
      CREATE TABLE appointment_participants(appointment_id INT,client_id INT,role VARCHAR(20));
      CREATE TABLE clinical_sessions(id INT PRIMARY KEY,agency_id INT,client_id INT,provider_user_id INT,appointment_id INT,office_event_id INT,billing_encounter_id INT,scheduled_start_at DATETIME,source_timezone VARCHAR(64),service_code VARCHAR(32),encounter_status VARCHAR(32));
      CREATE TABLE clinical_notes(id INT PRIMARY KEY,clinical_session_id INT,agency_id INT,client_id INT,provider_signed_by_user_id INT,provider_signed_at DATETIME,is_deleted BOOLEAN,note_type VARCHAR(40));
      CREATE TABLE billing_encounters(id INT,agency_id INT,client_id INT,provider_user_id INT,clinical_session_id INT,service_date DATE,service_code VARCHAR(32));
      CREATE TABLE clinical_work_archives(id INT PRIMARY KEY,archived_at DATETIME,restored_at DATETIME);
      CREATE TABLE clinical_work_archive_resources(archive_id INT,resource_type VARCHAR(40),resource_id INT);
    `);
    for (const file of ['1866_client_fiscal_session_history.sql','1873_client_session_count_evidence.sql']) await db.query(await readFile(new URL('../../../../database/migrations/' + file, import.meta.url), 'utf8'));
  });
  beforeEach(async () => {
    await db.query('CREATE TABLE IF NOT EXISTS agency_psychotherapy_report_rows(client_id INT,agency_id INT,provider_user_id INT,service_date DATE,service_code VARCHAR(32))');
    for (const table of ['client_session_count_evidence','client_session_count_imports','client_fiscal_session_history','clinical_work_archive_resources','clinical_work_archives','clinical_notes','clinical_sessions','appointment_participants','appointments','billing_encounters','client_provider_assignments','agency_psychotherapy_report_rows','clients','user_agencies','users','agency_service_locations','office_events','agencies']) await db.query(`DELETE FROM ${table}`);
    await db.query(`
      INSERT INTO agencies(id,name,timezone) VALUES(21,'Agency A','America/Denver'),(22,'Agency B','America/Denver');
      INSERT INTO users(id) VALUES(7),(9); INSERT INTO user_agencies VALUES(7,21,1);
      INSERT INTO clients VALUES(51,21,7,NULL,NULL,NULL,NULL,'ACTIVE'),(52,21,7,NULL,NULL,NULL,NULL,'ACTIVE'),(53,21,NULL,7,'2026-11-24','2026-11-24 18:00:00',NULL,'TERMINATED'),(54,22,7,NULL,NULL,NULL,NULL,'ACTIVE');
      INSERT INTO agency_service_locations VALUES(1,21,'11'),(2,22,'11');
      INSERT INTO appointments(id,agency_id,provider_user_id,start_at,end_at,source_timezone,status,modality,business_type,clinical_session_id,service_location_id,cancellation_recommendation_json) VALUES
       (100,21,7,'2026-11-26 18:00:00','2026-11-26 19:00:00','America/Denver','completed','IN_PERSON','clinical',1,1,JSON_OBJECT('staffConfirmationRecordedAt','2026-11-26')),
       (101,21,7,'2026-11-26 20:00:00','2026-11-26 21:00:00','America/Denver','canceled_by_guardian','IN_PERSON','clinical',NULL,1,NULL),
       (102,21,7,'2026-11-20 18:00:00','2026-11-20 19:00:00','America/Denver','completed','IN_PERSON','clinical',NULL,1,NULL),
       (103,21,7,'2026-11-26 22:00:00','2026-11-26 23:00:00','America/Denver','completed','IN_PERSON','clinical',3,1,NULL),
       (104,21,7,'2026-11-26 15:00:00','2026-11-26 16:00:00','America/Denver','completed','IN_PERSON','clinical',NULL,1,NULL),
       (105,22,7,'2026-11-26 18:00:00','2026-11-26 19:00:00','America/Denver','completed','IN_PERSON','clinical',NULL,2,NULL),
       (106,21,9,'2026-11-26 18:00:00','2026-11-26 19:00:00','America/Denver','completed','IN_PERSON','clinical',NULL,1,NULL),
       (107,21,7,'2026-11-29 18:00:00','2026-11-29 19:00:00','America/Denver','scheduled','IN_PERSON','clinical',NULL,1,NULL);
      INSERT INTO appointment_participants VALUES(100,51,'client'),(101,51,'client'),(102,53,'client'),(103,53,'client'),(104,51,'client'),(105,54,'client'),(106,51,'client'),(107,51,'client');
      INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,appointment_id,scheduled_start_at,service_code,encounter_status) VALUES
       (1,21,51,7,100,'2026-11-26 18:00:00','90837','completed'),(2,21,51,7,100,'2026-11-26 18:00:00','90837','completed');
      INSERT INTO clinical_notes VALUES(301,1,21,51,7,'2026-11-26 20:00:00',0,'PROGRESS'),(302,1,21,51,7,'2026-11-26 21:00:00',0,'PROGRESS'),(303,1,21,51,9,'2026-11-26 19:30:00',0,'PROGRESS'),(304,1,21,51,7,'2026-11-26 19:15:00',0,'TREATMENT_PLAN'),(305,1,21,51,7,'2026-11-26 19:10:00',1,'PROGRESS');
      INSERT INTO clinical_work_archives VALUES(1,'2026-11-26',NULL); INSERT INTO clinical_work_archive_resources VALUES(1,'appointment',104);
      INSERT INTO client_fiscal_session_history(agency_id,client_id,fiscal_start,through_date,session_count,reason,actor_user_id) VALUES(21,51,'2026-07-01','2026-11-28',24,'Synthetic verified history',7);
    `);
    for (let index = 0; index < 25; index++) await db.execute("INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,scheduled_start_at,service_code,encounter_status) VALUES(?,21,52,9,?,'90837','completed')", [1000 + index, `2026-10-${String(index + 1).padStart(2, '0')} 18:00:00`]);
  });
  afterAll(async () => { await db?.end(); if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); } });
  it('scopes weekly visits to the authenticated provider and excludes archived and other-agency records', async () => {
    const result = await loadStaffSessionSnapshot(base, db, db);
    expect(result.weekly).toMatchObject({ scheduled: 4, completed: 2, canceled: 1, clientCanceled: 1, waitingAttendance: 0 });
    expect(result.comparison.priorCompleted).toBe(1); expect(result.termination).toMatchObject({ clients: 1, averageSessions: 1 });
    expect(JSON.stringify(result)).not.toMatch(/client_id|appointment_id|provider_user_id/);
  });
  it('uses the earliest eligible provider signature and keeps unsigned encounters overdue', async () => {
    let result = await loadStaffSessionSnapshot(base, db, db);
    expect(result.weekly).toMatchObject({ signed: 1, averageSigningMinutes: 60, awaitingSignature: 2, overdue: 2, within24Rate: 100 });
    await db.query("INSERT INTO clinical_work_archives VALUES(2,'2026-11-26',NULL); INSERT INTO clinical_work_archive_resources VALUES(2,'note',301)");
    result = await loadStaffSessionSnapshot(base, db, db); expect(result.weekly.averageSigningMinutes).toBe(120);
  });
  it('keeps 24 distinct from more than 24 and counts other providers in the company’s client history', async () => {
    const result = await loadStaffSessionSnapshot(base, db, db);
    expect(result.utilization).toMatchObject({ clients: 2, threshold: 24, atThreshold: 1, overThreshold: 1, start: '2026-07-01', end: '2027-06-30' });
    expect(result.utilization.overThreshold).not.toBeNull();
    await db.query('DROP TABLE agency_psychotherapy_report_rows');
    const unavailable = await loadStaffSessionSnapshot(base, db, db); expect(unavailable.utilization.overThreshold).toBeNull();
  });
  it('combines only active memberships and calculates ratios from encounter totals', async () => {
    await db.query(`INSERT INTO user_agencies VALUES(7,22,1);
      UPDATE appointments SET clinical_session_id=4 WHERE id=105;
      INSERT INTO clinical_sessions(id,agency_id,client_id,provider_user_id,appointment_id,scheduled_start_at,service_code,encounter_status)
      VALUES (4,22,54,7,105,'2026-11-26 18:00:00','90837','completed');
      INSERT INTO clinical_notes VALUES (306,4,22,54,7,'2026-11-27 20:00:00',0,'PROGRESS');`);
    const load = args => loadStaffSessionSnapshot({ ...args, now: base.now }, db, db);
    const all = await readMySessionSnapshot(base, db, load);
    expect(all.selectedAgencyId).toBeNull();
    expect(all.agencies).toEqual([{ id: 21, name: 'Agency A' }, { id: 22, name: 'Agency B' }]);
    expect(all.weekly).toMatchObject({ scheduled: 5, completed: 3, completionRate: 60, signed: 2, within24Rate: 50, averageSigningMinutes: 780 });
    expect(all.utilization).toMatchObject({ clients: 3, overThreshold: 1, atThreshold: 1 });
    const one = await readMySessionSnapshot({ ...base, selectedAgencyId: 22 }, db, load);
    expect(one.weekly).toMatchObject({ scheduled: 1, completed: 1, completionRate: 100, within24Rate: 0, averageSigningMinutes: 1500 });
  });
  it('requires an active membership before loading any snapshot data', async () => {
    const load = vi.fn(); await expect(readMySessionSnapshot({ userId: 7, agencyId: 21, selectedAgencyId: 22 }, db, load)).rejects.toHaveProperty('status', 403); expect(load).not.toHaveBeenCalled();
    await db.query('UPDATE user_agencies SET is_active=0'); await expect(readMySessionSnapshot({ userId: 7, agencyId: 21 }, db, load)).rejects.toHaveProperty('status', 403);
  });
});
