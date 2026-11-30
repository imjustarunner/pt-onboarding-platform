import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';

const state = vi.hoisted(() => ({ connection: null }));
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: {} }));
vi.mock('../../models/clinical/ClinicalTreatmentPlan.model.js', () => ({ default: {
  findById: async id => {
    const [[row]] = await state.connection.execute('SELECT * FROM clinical_treatment_plans WHERE id=?', [id]);
    return row ? { ...row, goals: [] } : null;
  }
} }));
import ClinicalTreatmentPlan from '../../models/clinical/ClinicalTreatmentPlan.model.js';
import { completeTreatmentPlanSupervisorApproval, treatmentPlanContentHash } from '../treatmentPlanApproval.service.js';

describe.skipIf(process.env.NIGHT_RELEASE_MYSQL_TEST !== '1')('treatment-plan approval on disposable MySQL 8', () => {
  let plan, hash, approved, failActivation;
  beforeAll(async () => {
    expect(process.env.DB_HOST).toBe('127.0.0.1');
    expect(process.env.DB_PORT).toBe('33316');
    expect(process.env.DB_NAME).toBe('family_billing_test');
    expect(process.env.DB_USER).toBe('family_billing_test');
    state.connection = await mysql.createConnection({ host: '127.0.0.1', port: 33316,
      database: 'family_billing_test', user: 'family_billing_test', password: process.env.DB_PASSWORD, timezone: 'Z' });
    const ddl = await readFile(new URL('../../../../database/clinical_migrations/002_medical_billing_foundations.sql', import.meta.url), 'utf8');
    await state.connection.query(ddl.match(/CREATE TABLE IF NOT EXISTS clinical_treatment_plans\b[\s\S]*?;/)[0]
      .replace('CREATE TABLE IF NOT EXISTS', 'CREATE TEMPORARY TABLE'));
    // Relevant additive columns from clinical migrations 007 and 011.
    await state.connection.query('ALTER TABLE clinical_treatment_plans ADD effective_date DATE NULL, ADD client_ack_status VARCHAR(32) NULL');
  });
  afterAll(async () => { await state.connection?.end(); state.connection = null; });
  beforeEach(async () => {
    await state.connection.execute('DELETE FROM clinical_treatment_plans');
    await state.connection.query(`INSERT INTO clinical_treatment_plans
      (id,agency_id,client_id,created_by_user_id,title,status,effective_date,created_at) VALUES
      (10,450,2297,7,'Older active plan','active','2026-01-01','2026-01-01'),
      (11,450,2297,7,'Older final plan','final','2026-02-01','2026-02-01'),
      (12,450,2297,7,'Older finalized plan','finalized',NULL,'2026-03-01'),
      (13,450,2297,7,'Unapproved draft','draft','2026-04-01','2026-04-01'),
      (14,450,2297,8,'Other author','active','2026-01-01','2026-01-01'),
      (15,451,2297,7,'Other practice','active','2026-01-01','2026-01-01'),
      (16,450,2298,7,'Other chart','active','2026-01-01','2026-01-01'),
      (17,450,2297,7,'Later effective plan','active','2027-01-01','2026-01-01'),
      (20,450,2297,7,'New approved plan','draft','2026-11-29','2026-11-29')`);
    plan = await ClinicalTreatmentPlan.findById(20);
    hash = await treatmentPlanContentHash(plan);
    approved = true;
    failActivation = false;
  });
  const dependencies = () => ({
    clinicalDatabase: { getConnection: async () => ({
      beginTransaction: () => state.connection.beginTransaction(),
      commit: () => state.connection.commit(),
      rollback: () => state.connection.rollback(),
      release: () => {},
      execute: (sql, params) => {
        if (failActivation && sql.includes("SET status='active'")) throw new Error('Synthetic activation failure');
        return state.connection.execute(sql, params);
      }
    }) },
    database: { execute: async sql => sql.includes('clinical_treatment_plan_provider_signoffs')
      ? [approved ? [{ provider_user_id: 7, content_hash: hash, signed_at: '2026-11-29' }] : []]
      : [[{ provider_user_id: 7, supervisor_user_id: 9, outcome: 'approved', content_hash: hash, created_at: '2026-11-29' }]] },
    supervisorModel: { findBySuperviseeAndType: async () => ({ supervisor_id: 9 }) }
  });
  const statuses = async () => {
    const [rows] = await state.connection.execute('SELECT id,status FROM clinical_treatment_plans ORDER BY id');
    return Object.fromEntries(rows.map(row => [row.id, row.status]));
  };
  it('activates the approved draft and supersedes other approved plans in its client/practice scope across authors and effective dates', async () => {
    const result = await completeTreatmentPlanSupervisorApproval(plan, dependencies());
    expect(result).toMatchObject({ id: 20, status: 'active', client_ack_status: 'awaiting_portal' });
    expect(await statuses()).toEqual({ 10: 'superseded', 11: 'superseded', 12: 'superseded',
      13: 'draft', 14: 'superseded', 15: 'active', 16: 'active', 17: 'superseded', 20: 'active' });
    const [[historical]] = await state.connection.execute('SELECT title,effective_date FROM clinical_treatment_plans WHERE id=10');
    expect(historical.title).toBe('Older active plan');
    expect(historical.effective_date.toISOString().slice(0, 10)).toBe('2026-01-01');
  });
  it('keeps existing plans active when current content has not received both required approvals', async () => {
    approved = false;
    const before = await statuses();
    await expect(completeTreatmentPlanSupervisorApproval(plan, dependencies())).rejects.toMatchObject({ status: 409 });
    expect(await statuses()).toEqual(before);
  });
  it('rolls back already executed supersession if activating the new plan fails', async () => {
    failActivation = true;
    const before = await statuses();
    await expect(completeTreatmentPlanSupervisorApproval(plan, dependencies())).rejects.toThrow('Synthetic activation failure');
    expect(await statuses()).toEqual(before);
  });
  it('rejects a changed plan without superseding historical plans or replacing its pending draft', async () => {
    await state.connection.execute('UPDATE clinical_treatment_plans SET title=? WHERE id=20', ['Changed after review']);
    const before = await statuses();
    await expect(completeTreatmentPlanSupervisorApproval(plan, dependencies())).rejects.toMatchObject({ status: 409 });
    expect(await statuses()).toEqual(before);
  });
});
