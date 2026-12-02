import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ default: { execute: (...args) => state.db.execute(...args), getConnection: (...args) => state.db.getConnection(...args) }, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({default: {execute: (...args) => state.db.execute(...args)}}));
vi.mock('../clientEnrollmentStatus.service.js', () => ({reconcileAppointmentEnrollmentStatuses: vi.fn()}));
import Appointment from '../../models/Appointment.model.js';
import Client from '../../models/Client.model.js';
import AgencyServiceLocation from '../../models/AgencyServiceLocation.model.js';
import { agendaOfficeReservation } from '../auricwellAgendaOffice.service.js';
import { createAuricwellAgendaImporter } from '../auricwellAgendaImport.service.js';

const suite = process.env.AURICWELL_AGENDA_MYSQL_TEST === '1' ? describe : describe.skip;
suite('agenda fingerprints and import locks against disposable MySQL', () => {
  const schema = `auricwell_agenda_qa_${process.pid}`, actor = { id: 7, role: 'admin' };
  let admin, service, book, deps;
  const input = { agencyId: 2, providerId: 19, weekStart: '2026-11-16', timeZone: 'America/Denver', text: 'Monday | 09:00 | 09:50 | DEMO QA Avery', defaults: { tenantServiceId: 3, serviceLocationId: 5, modality: 'IN_PERSON', recurrence: 'ONCE' } };
  beforeAll(async () => {
    // This opt-in fixture can only address the task-owned local MySQL instance.
    const port = Number(process.env.AURICWELL_AGENDA_TEST_MYSQL_PORT || 33319);
    if (!Number.isInteger(port) || port <= 0 || [3306,3307].includes(port)) throw new Error('Use a dedicated disposable MySQL port.');
    const connection = { host: '127.0.0.1', port, user: 'root', password: '', timezone: '+00:00' };
    admin = await mysql.createConnection(connection);
    await admin.query(`CREATE DATABASE \`${schema}\``);
    state.db = mysql.createPool({ ...connection, database: schema, connectionLimit: 6 });
    for (const sql of [
      'CREATE TABLE clients (id INT PRIMARY KEY,full_name VARCHAR(100)) ENGINE=InnoDB',
      `CREATE TABLE appointments (id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,provider_user_id INT,start_at DATETIME,end_at DATETIME,
        clinical_session_id INT NULL, service_code VARCHAR(32), status VARCHAR(32) DEFAULT 'scheduled',tenant_service_id INT,service_location_id INT,modality VARCHAR(32),source VARCHAR(64),provider_schedule_event_id INT NULL,office_event_id INT NULL,room_id INT NULL,
        KEY provider_window(provider_user_id,start_at),KEY agency_source(agency_id,source)) ENGINE=InnoDB`,
      `CREATE TABLE appointment_participants (id INT AUTO_INCREMENT PRIMARY KEY,appointment_id INT,client_id INT,role VARCHAR(32),sort_order INT DEFAULT 0,
        FOREIGN KEY(appointment_id) REFERENCES appointments(id),FOREIGN KEY(client_id) REFERENCES clients(id)) ENGINE=InnoDB`,
      `CREATE TABLE provider_schedule_events (id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,provider_id INT,client_id INT,start_at DATETIME,end_at DATETIME,
        status VARCHAR(32),kind VARCHAR(32),reason_code VARCHAR(64)) ENGINE=InnoDB`,
      `CREATE TABLE clinical_sessions (id INT AUTO_INCREMENT PRIMARY KEY, agency_id INT, client_id INT, appointment_id INT, office_event_id INT NULL,
        provider_user_id INT, rendering_provider_user_id INT, source_timezone VARCHAR(80), scheduled_start_at DATETIME,
        scheduled_end_at DATETIME, service_code VARCHAR(32), duration_minutes INT, is_telehealth BOOLEAN, metadata_json JSON,
        created_by_user_id INT, service_location_id INT, billing_office_location_id INT, place_of_service VARCHAR(8),
        claim_blocked_reason TEXT, UNIQUE KEY encounter(appointment_id,client_id))`,
      'CREATE TABLE office_locations (id INT PRIMARY KEY,agency_id INT,timezone VARCHAR(80),is_active BOOLEAN)',
      'CREATE TABLE office_location_agencies (office_location_id INT,agency_id INT)',
      'CREATE TABLE office_rooms (id INT PRIMARY KEY,location_id INT,name VARCHAR(50),label VARCHAR(50),sort_order INT,is_active BOOLEAN)',
      `CREATE TABLE office_events (id INT PRIMARY KEY,office_location_id INT,room_id INT,assigned_provider_id INT,booked_provider_id INT,
        start_at DATETIME,end_at DATETIME,status VARCHAR(20),slot_state VARCHAR(24),client_id INT,clinical_session_id INT,
        note_context_id INT,billing_context_id INT,booking_plan_id INT NULL,session_context_json JSON)`,
      "INSERT INTO clients VALUES (41,'DEMO QA Avery')"
    ]) await state.db.query(sql);
  }, 20000);
  beforeEach(async () => {
    await state.db.execute('DELETE FROM appointment_participants');
    await state.db.execute('DELETE FROM appointments');
    book = vi.fn(async ({ row }) => {
      const connection = await state.db.getConnection();
      try {
        await connection.beginTransaction();
        const [saved] = await connection.execute(`INSERT INTO appointments(agency_id,provider_user_id,start_at,end_at,tenant_service_id,service_location_id,modality,source)
          VALUES (?,?,?,?,?,?,?,?)`, [row.agencyId, row.providerId, row.startAt, row.endAt, row.tenantServiceId, row.serviceLocationId, row.modality, row.source]);
        await connection.execute("INSERT INTO appointment_participants(appointment_id,client_id,role) VALUES (?,?,'client')", [saved.insertId, row.clientId]);
        await new Promise(resolve => setTimeout(resolve, 20));
        await connection.commit();
        return { id: Number(saved.insertId), source: row.source };
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    });
    deps = {
      loadContext: async () => ({ agencyId: 2, providerId: 19, timeZone: 'America/Denver', provider: { id: 19, status: 'active' }, clients: [{ id: 41, full_name: 'DEMO QA Avery', client_type:'clinical', status: 'active' }], services: [{ id: 3, name: 'Therapy', serviceCode: '90834', modality: 'EITHER' }], locations: [{ id: 5, name: 'DEMO office', place_of_service: '11' }] }),
      checkConflict: async () => {}, sameDay: async () => [], clientLock: async (_, work) => work(), book,
      now: () => Date.parse('2026-11-10T12:00:00Z')
    };
    service = createAuricwellAgendaImporter({ ...deps, completeFacets: async ({appointment}) => appointment });
  });
  afterAll(async () => {
    if (state.db) { await state.db.end(); state.db = null; }
    if (admin) { await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``); await admin.end(); }
  });

  it('links each pasted clinical visit to its own encounter and reuses the encounter on retry', async () => {
    vi.spyOn(Client, 'findById').mockResolvedValue({id:41, agency_id:2, client_type:'clinical', provider_id:19});
    vi.spyOn(AgencyServiceLocation, 'findById').mockResolvedValue({id:5, agency_id:2, place_of_service:'11'});
    vi.spyOn(Appointment, 'getBilling').mockResolvedValue(null);
    vi.spyOn(Appointment, 'update').mockImplementation((id, patch) =>
      state.db.execute('UPDATE appointments SET clinical_session_id=? WHERE id=?', [patch.clinicalSessionId, id]));
    const importer = createAuricwellAgendaImporter({ ...deps, book: async args => {
      const appointment = await book(args);
      const eventId = appointment.id + 100;
      await state.db.execute("UPDATE appointments SET service_code='90834',provider_schedule_event_id=? WHERE id=?", [eventId, appointment.id]);
      return {...appointment,providerScheduleEventId:eventId};
    }});
    const pasted = {...input, text: input.text + '\nTuesday | 11:00 | 11:50 | DEMO QA Avery'};
    const commit = async () => {
      const preview = await importer.preview({actor,input:pasted});
      return importer.commit({actor,input:{...pasted,rows:preview.rows,confirm:true,previewToken:preview.previewToken}});
    };
    const saved = await commit();
    expect(saved, saved.error).toMatchObject({complete:true,createdCount:2});
    const retry = await commit();
    expect(retry, retry.error).toMatchObject({complete:true,existingCount:2});
    expect(retry.appointments.map(row=>row.clinicalSessionId)).toEqual(saved.appointments.map(row=>row.clinicalSessionId));
    const [rows] = await state.db.execute(`SELECT c.id, c.client_id, c.agency_id, c.duration_minutes, c.service_code, c.place_of_service
      FROM appointments a JOIN clinical_sessions c ON a.clinical_session_id=c.id AND a.id=c.appointment_id ORDER BY a.id`);
    expect(rows).toHaveLength(2);
    expect(rows[0].id).not.toBe(rows[1].id);
    for (const row of rows) expect(row).toMatchObject({client_id:41,agency_id:2,duration_minutes:50,service_code:'90834',place_of_service:'11'});
  });
  it('serializes concurrent retries and reuses the persisted appointment and participants', async () => {
    const preview = await service.preview({ actor, input });
    const commit = { ...input, rows: preview.rows, confirm: true, previewToken: preview.previewToken };
    const results = await Promise.all([service.commit({ actor, input: commit }), service.commit({ actor, input: commit })]);
    expect(results.every(result => result.complete)).toBe(true);
    expect(results.reduce((sum, result) => sum + result.createdCount, 0)).toBe(1);
    expect(book).toHaveBeenCalledTimes(1);
    const [[counts]] = await state.db.execute('SELECT COUNT(*) appointments,(SELECT COUNT(*) FROM appointment_participants) participants FROM appointments');
    expect(Number(counts.appointments)).toBe(1); expect(Number(counts.participants)).toBe(1);
    const again = await service.preview({ actor, input });
    expect(again.summary).toMatchObject({ existingAppointments: 1, newAppointments: 0 });
  });

  it('reuses a canonical appointment and replaces a canceled entry while preserving its history', async () => {
    let preview = await service.preview({ actor, input });
    const commit = { ...input, rows: preview.rows, confirm: true, previewToken: preview.previewToken };
    const created = await service.commit({ actor, input: commit });
    await state.db.execute("UPDATE appointments SET source='staff_grid' WHERE id=?", [created.appointments[0].id]);
    preview = await service.preview({ actor, input });
    expect(preview.summary.existingAppointments).toBe(1);
    expect((await service.commit({ actor, input: { ...input, rows: preview.rows, confirm: true, previewToken: preview.previewToken } })).existingCount).toBe(1);
    expect(book).toHaveBeenCalledTimes(1);
    const source = book.mock.calls[0][0].row.source;
    await state.db.execute("UPDATE appointments SET source=?,status='canceled_by_provider'", [source]);
    preview = await service.preview({ actor, input });
    expect(preview.summary).toMatchObject({ blockedRows: 0, existingAppointments: 0, newAppointments: 1 });
    const replacement = await service.commit({ actor, input: { ...input, rows: preview.rows, confirm: true, previewToken: preview.previewToken } });
    expect(replacement.createdCount).toBe(1);
    expect(replacement.appointments[0].id).not.toBe(created.appointments[0].id);
    const [[original]] = await state.db.execute('SELECT status FROM appointments WHERE id=?', [created.appointments[0].id]);
    expect(original.status).toBe('canceled_by_provider');
    const [[counts]] = await state.db.execute('SELECT COUNT(*) count FROM appointments');
    expect(Number(counts.count)).toBe(2);
  });
  it('uses only an available room assigned to this provider at the selected office', async () => {
    await state.db.execute("INSERT INTO office_locations VALUES (90,2,'America/Denver',1),(99,3,'America/Denver',1)");
    await state.db.execute("INSERT INTO office_rooms VALUES (91,90,'Preferred','Room A',0,1),(92,90,'Second','Room B',1,1),(93,90,'Other','Room C',2,1)");
    await state.db.execute(`INSERT INTO office_events
      (id,office_location_id,room_id,assigned_provider_id,start_at,end_at,status,slot_state,session_context_json)
      VALUES (900,90,91,19,'2026-11-16 16:00:00','2026-11-16 17:00:00','RELEASED','ASSIGNED_AVAILABLE',JSON_OBJECT('agencyId',3)),
             (901,90,92,19,'2026-11-16 16:00:00','2026-11-16 17:00:00','RELEASED','ASSIGNED_AVAILABLE',JSON_OBJECT('agencyId',2)),
             (902,90,93,20,'2026-11-16 16:00:00','2026-11-16 17:00:00','BOOKED','ASSIGNED_BOOKED',NULL)`);
    const row = { agencyId: 2, providerId: 19, officeLocationId: 90, startAt: '2026-11-16 16:10:00', endAt: '2026-11-16 16:55:00' };
    await expect(agendaOfficeReservation({ actor, row })).resolves.toMatchObject({ eventId: 901, roomId: 92, label: 'Room B' });
    await state.db.execute("INSERT INTO appointments (agency_id,provider_user_id,room_id,start_at,end_at) VALUES (2,21,92,'2026-11-16 16:15:00','2026-11-16 16:30:00')");
    await expect(agendaOfficeReservation({ actor, row })).resolves.toBeNull();
    await expect(agendaOfficeReservation({ actor, row: { ...row, officeLocationId: 99 } })).rejects.toMatchObject({ status: 400 });
  });

});
