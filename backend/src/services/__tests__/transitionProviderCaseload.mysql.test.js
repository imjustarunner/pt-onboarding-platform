import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ default: { execute: (...args) => state.db.execute(...args) }, onTableWrite: vi.fn() }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: async () => [{ id: 6, is_active: 1 }] } }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: async () => ({ timezone: 'America/Denver' }) } }));
vi.mock('../../models/AgencyServiceLocation.model.js', () => ({ default: { listByAgency: async () => [] } }));
vi.mock('../clientSessionBookingRollout.service.js', () => ({ requireClientSessionBooking: async () => {} }));
vi.mock('../appointment.service.js', () => ({ resolveBookingOptions: async () => ({ services: [] }) }));
import { transitionClients, assertTransitionClient } from '../transitionWorkspace.service.js';
import { createAuricwellAgendaImporter } from '../auricwellAgendaImport.service.js';

const port = Number(process.env.TRANSITION_WEEK_TEST_MYSQL_PORT);
describe.skipIf(!port)('provider assignment consistency against disposable MySQL', () => {
  let admin;
  const schema = `transition_provider_caseload_${process.pid}`;
  beforeAll(async () => {
    if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw Error('Use an explicit disposable loopback port.');
    const connection = { host: '127.0.0.1', port, user: 'root', timezone: '+00:00', multipleStatements: true };
    admin = await mysql.createConnection(connection);
    await admin.query(`CREATE DATABASE \`${schema}\``);
    state.db = mysql.createPool({ ...connection, database: schema });
    await state.db.query(`
      CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(80),last_name VARCHAR(80),preferred_name VARCHAR(80),role VARCHAR(32),status VARCHAR(30),is_active TINYINT,is_archived TINYINT,is_demo TINYINT,has_provider_access TINYINT);
      CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active TINYINT,agency_role VARCHAR(32));
      CREATE TABLE clients(id INT PRIMARY KEY,agency_id INT,provider_id INT,full_name VARCHAR(120),grade VARCHAR(32),initials VARCHAR(20),status VARCHAR(30),client_type VARCHAR(30),client_status_id INT,organization_id INT,updated_at DATETIME,compliance_archived_at DATETIME,service_day VARCHAR(10),default_service_location_id INT,default_office_location_id INT);
      CREATE TABLE client_provider_assignments(client_id INT,provider_user_id INT,is_active TINYINT);
      CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,provider_user_id INT,is_active TINYINT,service_status VARCHAR(30));
      CREATE TABLE client_agency_assignments(client_id INT,agency_id INT,is_active TINYINT,default_service_location_id INT,default_office_location_id INT);
      CREATE TABLE appointments(id INT PRIMARY KEY,agency_id INT,provider_user_id INT,start_at DATETIME,status VARCHAR(30));
      CREATE TABLE appointment_participants(appointment_id INT,client_id INT);
      INSERT INTO users VALUES(19,'Example','Provider',NULL,'provider','ACTIVE',1,0,0,1),(20,'Other','Provider',NULL,'provider','ACTIVE',1,0,0,1);
      INSERT INTO user_agencies VALUES(19,6,1,NULL),(19,2,1,NULL),(20,6,1,NULL);
      INSERT INTO clients(id,agency_id,provider_id,full_name,status) VALUES
        (41,6,20,'A service-only chart','ACTIVE'),(42,2,20,'B shared chart','DISCHARGED'),
        (43,2,19,'Foreign primary','ACTIVE'),(44,6,NULL,'Inactive service','ACTIVE'),
        (45,2,NULL,'Unshared service','ACTIVE'),(46,2,NULL,'Inactive sharing','ACTIVE'),
        (47,6,19,'C legacy primary','ACTIVE'),(48,6,20,'D legacy school','DISCHARGED'),
        (49,6,NULL,'Terminated service','ACTIVE'),(50,6,NULL,'Other provider','ACTIVE'),
        (51,6,NULL,'Other practice service','ACTIVE');
      INSERT INTO client_service_enrollments VALUES
        (1,41,6,19,1,'active'),(2,41,6,19,1,'active'),(3,42,6,19,1,'active'),
        (4,44,6,19,0,'active'),(5,45,6,19,1,'active'),(6,46,6,19,1,'active'),
        (7,49,6,19,1,'terminated'),(8,50,6,20,1,'active'),(9,51,2,19,1,'active');
      INSERT INTO client_agency_assignments(client_id,agency_id,is_active) VALUES(42,6,1),(43,6,1),(46,6,0),(51,2,1);
      INSERT INTO client_provider_assignments VALUES(48,19,1),(43,19,1),(50,19,0);
      INSERT INTO appointments VALUES(1,6,19,'2099-01-02 17:00:00','scheduled'),(2,2,19,'2099-01-01 17:00:00','scheduled'),(3,6,19,'2099-01-01 17:00:00','canceled_by_client');
      INSERT INTO appointment_participants VALUES(1,42),(2,42),(3,42);
    `);
  });
  afterAll(async () => {
    if (state.db) await state.db.end();
    if (admin) { await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``); await admin.end(); }
  });

  it('lists service-only, shared and legacy charts once and uses the selected practice for the next visit', async () => {
    const clients = await transitionClients(6,19);
    expect(clients.map(client => client.id)).toEqual([41,42,47,48]);
    expect(clients.find(client => client.id === 42)).toMatchObject({ status: 'DISCHARGED', nextAppointmentAt: new Date('2099-01-02T17:00:00Z') });
    for (const client of clients) await expect(assertTransitionClient(6,19,client.id)).resolves.toBeUndefined();
  });
  it('excludes foreign, inactive, unshared, terminated and unrelated assignments from reads and saves', async () => {
    for (const id of [43,44,45,46,49,50,51]) await expect(assertTransitionClient(6,19,id)).rejects.toMatchObject({ status:404 });
    await expect(transitionClients(6,99)).rejects.toMatchObject({ status:404 });
  });
  it('offers the same assigned charts for agenda import and day planning without borrowing a foreign legacy assignment', async () => {
    const importer = createAuricwellAgendaImporter();
    const input = { actor: { id:99,role:'admin' }, agencyId:6,providerId:19 };
    expect((await importer.options(input)).clients.map(client => client.id)).toEqual([41,42,47,48]);
    expect((await importer.options({ ...input, planner:true })).clients.map(client => client.id)).toEqual([41,42,47,48]);
  });
  it('revokes service-only access immediately when the provider membership is inactive', async () => {
    await state.db.execute('UPDATE user_agencies SET is_active=0 WHERE user_id=19 AND agency_id=6');
    try {
      for (const id of [41,42]) await expect(assertTransitionClient(6,19,id)).rejects.toMatchObject({ status:404 });
      await expect(transitionClients(6,19)).rejects.toMatchObject({ status:404 });
    } finally { await state.db.execute('UPDATE user_agencies SET is_active=1 WHERE user_id=19 AND agency_id=6'); }
  });
});
