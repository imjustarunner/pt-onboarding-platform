import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({
  default: { execute: (...args) => state.db.execute(...args) }, onTableWrite: () => () => {}
}));
vi.mock('../schedulingBillingAccess.service.js', () => ({ hasSchedulingBillingAccess: async () => false }));
vi.mock('../../utils/supervisorSchoolAccess.js', () => ({ getSupervisorSuperviseeIds: async () => [] }));
import { ensureMedicalRecordAccess } from '../billingReportAccess.service.js';

// Execute the controller's exact SQL so a nonexistent service-location column
// cannot be hidden by a permissive database mock or a second copy of the query.
const controller = readFileSync(new URL('../../controllers/appointment.controller.js', import.meta.url), 'utf8');
const buildingSql = controller.match(/pool\.execute\(`(SELECT location\.id FROM agency_service_locations location[\s\S]*?)`,/)[1];

describe.skipIf(!recoveryMysqlEnabled)('AM release building and clinical-supervisor boundaries on isolated MySQL 8', () => {
  let fixture;
  beforeAll(async () => {
    fixture = await isolatedWorkflowMysql('am_release');
    state.db = fixture.db;
    for (const sql of [
      'CREATE TABLE agency_service_locations (id INT PRIMARY KEY, agency_id INT NOT NULL, billing_office_location_id INT, place_of_service VARCHAR(2))',
      'CREATE TABLE office_locations (id INT PRIMARY KEY, physical_office_location_id INT, agency_id INT, is_active BOOLEAN NOT NULL)',
      'CREATE TABLE office_location_agencies (office_location_id INT, agency_id INT)',
      'CREATE TABLE supervisor_assignments (supervisor_id INT, supervisee_id INT, agency_id INT, supervisor_type VARCHAR(32))',
      'CREATE TABLE clients (id INT PRIMARY KEY, agency_id INT NOT NULL, provider_id INT)',
      'CREATE TABLE client_provider_assignments (client_id INT, provider_user_id INT, is_active BOOLEAN)',
      'CREATE TABLE user_agencies (user_id INT, agency_id INT, is_active BOOLEAN DEFAULT 1)',
      'CREATE TABLE client_service_enrollments (client_id INT, provider_user_id INT, agency_id INT, is_active BOOLEAN, service_status VARCHAR(30), service_kind VARCHAR(30))',
      'CREATE TABLE client_agency_assignments (client_id INT, agency_id INT, is_active BOOLEAN)'
    ]) await state.db.query(sql);
  });
  afterAll(async () => { if (fixture) await fixture.close(); });
  beforeEach(async () => {
    for (const table of ['agency_service_locations', 'office_locations', 'office_location_agencies',
      'supervisor_assignments', 'clients', 'client_provider_assignments', 'user_agencies',
      'client_service_enrollments', 'client_agency_assignments']) {
      await state.db.query(`TRUNCATE TABLE ${table}`);
    }
    await state.db.query('INSERT INTO office_locations VALUES (5,NULL,2,1),(10,5,2,1)');
    await state.db.query("INSERT INTO agency_service_locations VALUES (12,2,10,'11')");
    await state.db.query('INSERT INTO clients VALUES (17,2,7),(18,3,7),(19,2,6)');
    await state.db.query("INSERT INTO supervisor_assignments VALUES (8,7,2,'clinical')");
    await state.db.query('INSERT INTO user_agencies(user_id,agency_id) VALUES (8,2),(9,2)');
  });
  async function buildings({ serviceLocationId = 12, agencyId = 2, officeId = 5 } = {}) {
    const [rows] = await state.db.execute(buildingSql, [serviceLocationId, agencyId, officeId, agencyId, agencyId]);
    return rows.map(row => row.id);
  }
  async function chart({ userId = 8, agencyId = 2, clientId = 17 } = {}) {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const allowed = await ensureMedicalRecordAccess({ user: { id: userId, role: 'provider' } }, res, { agencyId, clientId });
    if (!allowed) expect(res.status).toHaveBeenCalledWith(403);
    return allowed;
  }

  it('resolves a building through its billing office using the real MySQL columns', async () => {
    expect(await buildings()).toEqual([12]);
  });
  it('accepts a billing office that is itself the physical office', async () => {
    await state.db.query('UPDATE agency_service_locations SET billing_office_location_id=5');
    expect(await buildings()).toEqual([12]);
  });
  it('accepts an active physical building explicitly affiliated with the selected agency', async () => {
    await state.db.query('UPDATE office_locations SET agency_id=3 WHERE id=5');
    await state.db.query('INSERT INTO office_location_agencies VALUES (5,2)');
    expect(await buildings()).toEqual([12]);
  });
  it('rejects a different requested building', async () => {
    expect(await buildings({ officeId: 10 })).toEqual([]);
  });
  it('rejects a service location from a different agency', async () => {
    await state.db.query('UPDATE agency_service_locations SET agency_id=3');
    expect(await buildings()).toEqual([]);
  });
  it('rejects an inactive physical building', async () => {
    await state.db.query('UPDATE office_locations SET is_active=0 WHERE id=5');
    expect(await buildings()).toEqual([]);
  });
  it('rejects a service location whose place of service is not office', async () => {
    await state.db.query("UPDATE agency_service_locations SET place_of_service='10'");
    expect(await buildings()).toEqual([]);
  });
  it('rejects a foreign physical building without the agency affiliation', async () => {
    await state.db.query('UPDATE office_locations SET agency_id=3 WHERE id=5');
    expect(await buildings()).toEqual([]);
  });
  it('allows the exact clinical supervisor of the primary provider without creating an assignment', async () => {
    expect(await chart()).toBe(true);
    const [[counts]] = await state.db.query('SELECT COUNT(*) AS count FROM client_provider_assignments');
    expect(Number(counts.count)).toBe(0);
  });
  it('allows the exact clinical supervisor through an active service-level provider assignment', async () => {
    await state.db.query('INSERT INTO client_provider_assignments VALUES (19,7,1)');
    expect(await chart({ clientId: 19 })).toBe(true);
  });
  it('denies an inactive service-level assignment', async () => {
    await state.db.query('INSERT INTO client_provider_assignments VALUES (19,7,0)');
    expect(await chart({ clientId: 19 })).toBe(false);
  });
  it('denies a different provider in the same agency', async () => {
    expect(await chart({ userId: 9 })).toBe(false);
  });
  it('does not turn an administrative supervisory assignment into clinical chart access', async () => {
    await state.db.query("UPDATE supervisor_assignments SET supervisor_type='administrative'");
    expect(await chart()).toBe(false);
  });
  it('denies a client or supervisory relationship belonging to another agency', async () => {
    expect(await chart({ clientId: 18 })).toBe(false);
    await state.db.query('UPDATE supervisor_assignments SET agency_id=3');
    await state.db.query('INSERT INTO user_agencies(user_id,agency_id) VALUES (8,3)');
    expect(await chart({ agencyId: 3, clientId: 17 })).toBe(false);
  });
  it('requires agency membership even with the exact clinical assignment', async () => {
    await state.db.query('DELETE FROM user_agencies WHERE user_id=8');
    expect(await chart()).toBe(false);
  });
});
