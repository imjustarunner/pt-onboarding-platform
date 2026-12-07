import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import express from 'express';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { splitSqlStatements, stripSqlLineComments } from '../../utils/migrationSql.js';

const testDb = vi.hoisted(() => ({ pool: null }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: {
  execute: (...args) => testDb.pool.execute(...args),
  getConnection: () => testDb.pool.getConnection()
} }));
// The protected identity and payer/plan results are fixtures. Clinical rows,
// version storage, locks, signatures, and audit triggers use the real database.
vi.mock('../../config/database.js', () => ({ default: { execute: async () => [[]] }, onTableWrite: vi.fn() }));
vi.mock('../../services/clinicalEligibility.service.js', () => ({ default: { ensureAgencyAccess: vi.fn() } }));
vi.mock('../../services/clientRecordAccess.service.js', () => ({ resolveClientRecordAccess: async () => ({ ok: true }) }));
vi.mock('../../utils/noteAidClientAgency.js', () => ({ listClientAgencyMembershipIds: async () => [2] }));
vi.mock('../../services/clientPayerServiceEligibility.service.js', () => ({ clientPayerServiceEligibility: async () => ({ serviceCodes: ['90834'] }) }));
vi.mock('../../services/treatmentPlanEncounterEligibility.service.js', () => ({ assertEncounterTreatmentPlanEligibility: async () => ({ eligible: true, planId: 91 }) }));
vi.mock('../../services/clinicalDiagnosisPolicy.service.js', async original => ({ ...await original(), assertClientDiagnosisPolicy: vi.fn() }));
vi.mock('../../services/supervisedBillingPolicy.service.js', async original => ({ ...await original(), resolveNoteDocumentationPolicy: async () => ({ supervisorUserId: null, noteTypes: [] }) }));
vi.mock('../../services/assistantClinicalSourceChange.service.js', () => ({ queueCommittedClinicalSourceChange: vi.fn() }));
// Stop the optional downstream claim-drafting handoff before it can write a claim.
vi.mock('../../services/testingEligibility.service.js', async original => ({
  ...await original(), requireTestingEligibility: async () => { throw new Error('Claim preparation is outside this signing fixture'); }
}));
vi.mock('../../services/sessionClaimWindow.service.js', () => ({ attachSignedSessionToClaim: vi.fn() }));
vi.mock('../../services/familyLedger/copayAttendance.js', () => ({ onSignedNoteCopay: vi.fn() }));
vi.mock('../../services/narrivaSubmissionReview.service.js', () => ({ reviewNarrivaSubmission: vi.fn() }));
vi.mock('../../services/treatmentPlanAchievement.service.js', async original => ({ ...await original(), queueSignedObjectiveAchievements: async () => [] }));
vi.mock('../../services/sessionDocumentationTask.service.js', () => ({ completeSessionNoteTasksForSession: vi.fn() }));
vi.mock('../../services/clientEnrollmentStatus.service.js', () => ({ reconcileClientEnrollmentStatus: vi.fn() }));

import { signClinicalNote } from '../medicalBilling.controller.js';
import { getClientServiceCodeEligibility } from '../clientServiceCodeEligibility.controller.js';
import { withClinicalSigningToken } from '../../services/clinicalNoteSigningToken.service.js';
import { listClientDiagnosisAlerts } from '../../services/clinicalDiagnosisPolicy.service.js';
import { listAppointmentStaffAlerts } from '../appointmentStaffTools.controller.js';
import staffTools, { createAppointmentStaffTools } from '../../services/appointmentStaffTools.service.js';
import { getEffectiveNote } from '../../services/clinicalNoteVersion.service.js';

const localUrl = process.env.AURICWELL_SIGNING_TEST_MYSQL_URL;
describe.skipIf(!localUrl)('progress note service date with MySQL storage and HTTP handlers', () => {
  let admin, schema, server, origin;
  beforeAll(async () => {
    const url = new URL(localUrl);
    if (url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1' || !url.port || (url.pathname && url.pathname !== '/')) {
      throw new Error('Use an explicit loopback port on a dedicated disposable MySQL server, without a database name.');
    }
    const options = { host: url.hostname, port: Number(url.port), user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password), timezone: '+00:00' };
    admin = await mysql.createConnection(options);
    const name = 'aw_sign_date_' + randomBytes(10).toString('hex');
    await admin.query('CREATE DATABASE ' + name);
    schema = name;
    testDb.pool = mysql.createPool({ ...options, database: schema, connectionLimit: 4 });
    const files = [
      '001_create_clinical_data_plane.sql', '002_medical_billing_foundations.sql',
      '003_session_service_code_location.sql', '004_billing_encounter_clinical_sessions.sql',
      '005_objective_ratings_and_lineage.sql', '006_diagnosis_justification_and_plan_note_links.sql', '007_treatment_plan_effective_date_direction_diagnoses.sql',
      '013_addenda_interventions_billing_audit.sql', '015_appointment_clinical_sessions.sql',
      '018_claimmd_workflow.sql', '021_typed_note_entries.sql', '027_immutable_note_revisions.sql',
      '028_diagnosis_review_controls.sql', '045_current_clinical_context.sql', '048_treatment_plan_publication_history.sql'
    ];
    for (const file of files) {
      const sql = await readFile(new URL('../../../../database/clinical_migrations/' + file, import.meta.url), 'utf8');
      for (const statement of splitSqlStatements(stripSqlLineComments(sql))) await testDb.pool.query(statement);
    }
    await testDb.pool.execute(`INSERT INTO clinical_sessions
      (id,agency_id,client_id,provider_user_id,appointment_id,service_code,source_timezone,scheduled_start_at)
      VALUES (20,2,3,7,80,'90834','America/Denver','2026-11-04 03:30:00')`);
    await testDb.pool.query('CREATE TABLE synthetic_draft (date_of_service DATE NOT NULL)');
    await testDb.pool.execute("INSERT INTO synthetic_draft VALUES ('2026-11-03')");

    const app = express();
    app.use(express.json(), (req, res, next) => { req.user = { id: 7, role: 'provider' }; next(); });
    app.get('/api/appointments/staff-alerts', listAppointmentStaffAlerts);
    app.get('/api/medical-billing/service-code-eligibility', getClientServiceCodeEligibility);
    app.post('/api/medical-billing/notes/:noteId/sign', signClinicalNote);
    app.use((error, req, res, next) => res.status(error.status || 500).json({ message: error.message }));
    await new Promise((resolve, reject) => { server = app.listen(0, '127.0.0.1', resolve).once('error', reject); });
    origin = 'http://127.0.0.1:' + server.address().port;
  }, 120000);
  afterAll(async () => {
    try {
      if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await testDb.pool?.end();
    } finally {
      try { if (schema) await admin.query('DROP DATABASE ' + schema); }
      finally { await admin?.end(); }
    }
  });

  const noteRow = async id => (await testDb.pool.execute('SELECT * FROM clinical_notes WHERE id=?', [id]))[0][0];
  async function makeNote(dateOfService) {
    const [result] = await testDb.pool.execute(`INSERT INTO clinical_notes
      (agency_id,client_id,clinical_session_id,title,note_payload,note_type,metadata_json,created_by_user_id)
      VALUES (2,3,20,'Synthetic progress note','Synthetic reviewed content','PROGRESS_NOTE',?,7)`,
    [JSON.stringify({ serviceCode: '90834', dateOfService })]);
    return withClinicalSigningToken(await noteRow(result.insertId), testDb.pool);
  }
  const sign = note => fetch(origin + '/api/medical-billing/notes/' + note.id + '/sign', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      agencyId: 2, accurateAndComplete: true, medicalNecessityAttested: true, signingToken: note.signingToken
    })
  });

  it('uses the saved DATE and source timezone when verifying an explicitly linked appointment over HTTP', async () => {
    const [[draft]] = await testDb.pool.execute('SELECT date_of_service FROM synthetic_draft');
    expect(draft.date_of_service).toBeInstanceOf(Date);
    const request = date => fetch(origin + '/api/medical-billing/service-code-eligibility?' +
      new URLSearchParams({ agencyId: 2, clientId: 3, clinicalSessionId: 20, dateOfService: date }));
    const valid = await request(draft.date_of_service.toISOString().slice(0, 10));
    expect(valid.status).toBe(200);
    expect(await valid.json()).toMatchObject({ agencyId: 2, serviceCodes: ['90834'] });
    expect((await request('2026-11-04')).status).toBe(409);
  });

  it('distinguishes missing encounter timing from an actual date mismatch', async () => {
    await testDb.pool.execute(`INSERT INTO clinical_sessions
      (id,agency_id,client_id,provider_user_id,appointment_id,service_code,metadata_json)
      VALUES (21,2,3,7,81,'90834',JSON_OBJECT('serviceDate','2026-11-03'))`);
    const url = new URL(origin + '/api/medical-billing/service-code-eligibility');
    url.search = new URLSearchParams({ agencyId: 2, clientId: 3, clinicalSessionId: 21, dateOfService: '2026-11-03' });
    const res = await fetch(url);
    expect(res.status).toBe(409);
    expect((await res.json()).message).toMatch(/no verifiable service date/);
  });

  it('retains the unsigned narrative and creates no revisions or signatures on disagreement', async () => {
    const note = await makeNote('2026-11-04');
    const res = await sign(note);
    expect(res.status).toBe(409);
    expect((await res.json()).message).toMatch(/date/);
    expect(await noteRow(note.id)).toMatchObject({ provider_signed_at: null, note_payload: note.note_payload });
    for (const table of ['clinical_note_revisions', 'clinical_note_revision_heads', 'clinical_note_revision_signatures', 'clinical_note_revision_audit']) {
      const [[row]] = await testDb.pool.execute('SELECT COUNT(*) AS total FROM ' + table + ' WHERE clinical_note_id=?', [note.id]);
      expect(row.total).toBe(0);
    }
  });

  it('signs, reloads and retries the same approved version across UTC midnight', async () => {
    const note = await makeNote('2026-11-03');
    const res = await sign(note);
    const receipt = await res.json();
    expect(res.status, JSON.stringify(receipt)).toBe(200);
    expect(receipt.revisionId).toBeGreaterThan(0);
    const signed = await noteRow(note.id);
    const effective = await getEffectiveNote({ note: signed }, testDb.pool);
    expect(effective.clinical_version_id).toBe(receipt.revisionId);
    expect(effective.clinical_version_content_hash).toBe(receipt.revisionContentHash);
    expect(effective.clinical_version_encounter_context.dateOfService).toBe('2026-11-03');
    expect(effective.clinical_version_signatures).toEqual([expect.objectContaining({ action: 'initial_author_sign', actorUserId: 7 })]);
    const retry = await sign(note);
    expect(retry.status).toBe(200);
    expect((await retry.json()).signedAt).toBe(signed.provider_signed_at.toISOString());
    const [[audit]] = await testDb.pool.execute('SELECT COUNT(*) AS n FROM clinical_note_revision_audit WHERE signature_id IS NOT NULL AND clinical_note_id=? AND content_hash=?', [note.id, receipt.revisionContentHash]);
    expect(audit.n).toBe(1);
    await expect(testDb.pool.execute("UPDATE clinical_notes SET note_payload='Changed' WHERE id=?", [note.id])).rejects.toThrow(/immutable/i);
  }, 90000);

  it('keeps signed history unavailable when a historical signature has no revision head', async () => {
    const note = await makeNote('2026-11-03');
    await testDb.pool.execute("UPDATE clinical_notes SET metadata_json=JSON_SET(metadata_json,'$.serviceCode','H0031'),provider_signed_at=UTC_TIMESTAMP(),provider_signed_by_user_id=7 WHERE id=?", [note.id]);
    await expect(getEffectiveNote({ note: await noteRow(note.id) }, testDb.pool)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/history is not initialized/) });
    const [[heads]] = await testDb.pool.execute('SELECT COUNT(*) AS n FROM clinical_note_revision_heads WHERE clinical_note_id=?', [note.id]);
    expect(heads.n).toBe(0);
    const stored = await noteRow(note.id);
    const accessible = Number(stored.client_id);
    const other = accessible + 1;
    const denied = accessible + 2;
    const actor = { id: 7, role: 'provider' };
    const agencyId = Number(stored.agency_id);
    const lookup = vi.fn(listClientDiagnosisAlerts);
    const rows = [accessible, other, denied].map((clientId, i) => ({
      client_id: clientId, appointment_id: i + 1, alert_text: ['Synthetic pin', 'Independent session reminder', null][i]
    }));
    const tools = createAppointmentStaffTools({
      db: { execute: async () => [rows] }, users: { getAgencies: async () => [{ id: agencyId }] },
      billingAccess: async () => false, clientAccess: async ({ clientId }) => ({ ok: clientId !== denied }),
      diagnosisAlerts: lookup, decrypt: text => text
    });
    // Schedule rows and access decisions are synthetic. Exercise the real HTTP handler,
    // diagnosis source selection and signed-intake revision-head query together.
    const schedule = vi.spyOn(staffTools, 'list').mockImplementation(tools.list);
    let alerts;
    try {
      const query = new URLSearchParams({ providerId: actor.id, agencyId,
        windowStart: '2026-07-01', windowEnd: '2026-07-08' });
      const response = await fetch(origin + '/api/appointments/staff-alerts?' + query);
      const body = await response.json();
      expect(response.status, body.message).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      alerts = body.alerts;
    } finally {
      schedule.mockRestore();
    }
    expect(alerts.map(alert => alert.appointmentId)).toEqual([1, 2]);
    expect(alerts[0]).toMatchObject({ clipText: 'Synthetic pin', diagnosisAlerts: [
      { code: 'diagnosis_alerts_unavailable', clientId: accessible, requiresReview: true }
    ] });
    expect(alerts[1].text).toBe('Independent session reminder');
    expect(lookup).not.toHaveBeenCalledWith({ agencyId, clientId: denied });
    expect((await testDb.pool.execute('SELECT COUNT(*) AS n FROM clinical_note_revision_heads WHERE clinical_note_id=?', [note.id]))[0][0].n).toBe(0);
  }, 90000);
});
