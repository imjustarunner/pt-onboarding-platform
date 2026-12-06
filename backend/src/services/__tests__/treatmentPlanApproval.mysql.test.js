import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import crypto from 'node:crypto';

const state = vi.hoisted(() => ({ connection: null }));
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: {} }));
vi.mock('../../models/clinical/ClinicalTreatmentPlan.model.js', () => ({ default: {
  findById: async id => {
    const [[row]] = await state.connection.execute('SELECT * FROM clinical_treatment_plans WHERE id=?', [id]);
    return row ? { ...row, goals: [] } : null;
  }
} }));
vi.mock('../clinicalDiagnosisPolicy.service.js', () => ({ validateDiagnosisWrite: vi.fn(), saveDiagnosisReview: vi.fn() }));
import { mayPublishChartDiagnoses, upsertClinicalDiagnosis } from '../clinicalDiagnosisAttach.service.js';
import ClinicalTreatmentPlan from '../../models/clinical/ClinicalTreatmentPlan.model.js';
import { completeTreatmentPlanSupervisorApproval, treatmentPlanContentHash } from '../treatmentPlanApproval.service.js';

describe.skipIf(process.env.NIGHT_RELEASE_MYSQL_TEST !== '1'&&!process.env.PROVIDER_REFERRAL_TEST_SOCKET)('treatment-plan approval on disposable MySQL', () => {
  let plan, hash, approved, failActivation;
  const localDatabase=`provider_plans_${crypto.randomBytes(5).toString('hex')}`;
  beforeAll(async () => {
    if(process.env.PROVIDER_REFERRAL_TEST_SOCKET){
      state.connection=await mysql.createConnection({socketPath:process.env.PROVIDER_REFERRAL_TEST_SOCKET,user:'root',multipleStatements:true,timezone:'Z'});
      await state.connection.query(`CREATE DATABASE ${localDatabase}`);await state.connection.query(`USE ${localDatabase}`);
    }else{
    expect(process.env.DB_HOST).toBe('127.0.0.1');
    expect(process.env.DB_PORT).toBe('33316');
    expect(process.env.DB_NAME).toBe('family_billing_test');
    expect(process.env.DB_USER).toBe('family_billing_test');
    state.connection = await mysql.createConnection({ host: '127.0.0.1', port: 33316,
      database: 'family_billing_test', user: 'family_billing_test', password: process.env.DB_PASSWORD, timezone: 'Z' });
    }
    const ddl = await readFile(new URL('../../../../database/clinical_migrations/002_medical_billing_foundations.sql', import.meta.url), 'utf8');
    await state.connection.query(ddl.match(/CREATE TABLE IF NOT EXISTS clinical_treatment_plans\b[\s\S]*?;/)[0]
      .replace('CREATE TABLE IF NOT EXISTS',process.env.PROVIDER_REFERRAL_TEST_SOCKET?'CREATE TABLE':'CREATE TEMPORARY TABLE'));
    await state.connection.query(ddl.match(/CREATE TABLE IF NOT EXISTS clinical_diagnoses\b[\s\S]*?;/)[0]
      .replace('CREATE TABLE IF NOT EXISTS', process.env.PROVIDER_REFERRAL_TEST_SOCKET ? 'CREATE TABLE' : 'CREATE TEMPORARY TABLE'));
    await state.connection.query("ALTER TABLE clinical_diagnoses ADD concern_kind VARCHAR(32) NOT NULL DEFAULT 'clinical', ADD justification TEXT NULL");
    const diagnosisMigration = await readFile(new URL('../../../../database/clinical_migrations/044_diagnosis_documentation_date.sql', import.meta.url), 'utf8');
    await state.connection.query(diagnosisMigration);
    // Relevant additive columns from clinical migrations 007 and 011.
    await state.connection.query('ALTER TABLE clinical_treatment_plans ADD effective_date DATE NULL, ADD client_ack_status VARCHAR(32) NULL');
    await state.connection.query('ALTER TABLE clinical_treatment_plans ADD was_active BOOLEAN NOT NULL DEFAULT FALSE');
    let assignments=await readFile(new URL('../../../../database/clinical_migrations/043_provider_treatment_plan_assignments.sql',import.meta.url),'utf8');
    if(!process.env.PROVIDER_REFERRAL_TEST_SOCKET)assignments=assignments.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMPORARY TABLE').replace(/,\s*FOREIGN KEY[^;]+?(?=\n\))/,'');
    await state.connection.query(assignments);
  });
  afterAll(async () => {if(process.env.PROVIDER_REFERRAL_TEST_SOCKET&&state.connection)await state.connection.query(`DROP DATABASE ${localDatabase}`); await state.connection?.end(); state.connection = null; });
  beforeEach(async () => {
    await state.connection.execute('DELETE FROM clinical_diagnoses');
    await state.connection.execute('DELETE FROM clinical_provider_treatment_plan_assignments');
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
    actorUserId:9,
    today:async()=> '2026-12-02',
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
  it('retains each provider’s approved plan when the pending cleanup migration is first applied',async()=>{
    const sql=await readFile(new URL('../../../../database/clinical_migrations/040_single_active_treatment_plan.sql',import.meta.url),'utf8');
    // MySQL8 cannot reference one TEMPORARY table twice in an UPDATE/JOIN.
    // Clone only these synthetic rows to a uniquely owned physical fixture;
    // the production migration text is unchanged apart from its fixture name.
    const table='plan_cleanup_fixture_'+crypto.randomBytes(6).toString('hex');
    await state.connection.query(`CREATE TABLE ${table} LIKE clinical_treatment_plans`);
    try{
      await state.connection.query(`INSERT INTO ${table} SELECT * FROM clinical_treatment_plans`);
      await state.connection.query(sql.replace(/\bclinical_treatment_plans\b/g,table));
      const [rows]=await state.connection.query(`SELECT id,status FROM ${table}`),actual=Object.fromEntries(rows.map(row=>[row.id,row.status]));
      expect(actual[12]).toBe('finalized');expect(actual[14]).toBe('active');expect(actual[15]).toBe('active');expect(actual[16]).toBe('active');expect(actual[20]).toBe('draft');
    }finally{await state.connection.query(`DROP TABLE ${table}`);}
  });
  it('activates the approved draft and supersedes only the same provider’s prior plans, leaving the second provider active', async () => {
    const result = await completeTreatmentPlanSupervisorApproval(plan, dependencies());
    expect(result).toMatchObject({ id: 20, status: 'active', client_ack_status: 'awaiting_portal' });
    expect(await statuses()).toEqual({ 10: 'superseded', 11: 'superseded', 12: 'superseded',
      13: 'draft', 14: 'active', 15: 'active', 16: 'active', 17: 'superseded', 20: 'active' });
    const [[historical]] = await state.connection.execute('SELECT title,effective_date FROM clinical_treatment_plans WHERE id=10');
    expect(historical.title).toBe('Older active plan');
    expect(historical.effective_date.toISOString().slice(0, 10)).toBe('2026-01-01');
  });
  it('advances defaults referencing a revised plan while preserving earlier assignment periods and the other provider’s default',async()=>{
    await state.connection.query(`INSERT INTO clinical_provider_treatment_plan_assignments(agency_id,client_id,provider_user_id,treatment_plan_id,effective_from,assigned_by_user_id) VALUES(450,2297,7,10,'2026-11-01',7),(450,2297,8,14,'2026-11-01',8)`);
    await completeTreatmentPlanSupervisorApproval(plan,dependencies());
    const [rows]=await state.connection.query('SELECT provider_user_id,treatment_plan_id,effective_from,effective_to,assigned_by_user_id FROM clinical_provider_treatment_plan_assignments ORDER BY id');
    expect(rows.map(row=>({...row,effective_from:row.effective_from.toISOString().slice(0,10),effective_to:row.effective_to?.toISOString().slice(0,10)||null}))).toEqual([
      {provider_user_id:7,treatment_plan_id:10,effective_from:'2026-11-01',effective_to:'2026-12-02',assigned_by_user_id:7},
      {provider_user_id:8,treatment_plan_id:14,effective_from:'2026-11-01',effective_to:null,assigned_by_user_id:8},
      {provider_user_id:7,treatment_plan_id:20,effective_from:'2026-12-02',effective_to:null,assigned_by_user_id:9}]);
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
  it('preserves the plan diagnosis snapshot and lets a newer eligible assessment change the chart primary', async () => {
    const connection = state.connection;
    const scope = { agencyId: 450, clientId: 2297 };
    const original = { ...scope, createdByUserId: 7, icd10Code: 'F41.9', justification: 'Earlier plan rationale.' };
    await connection.beginTransaction();
    const snapshot = await upsertClinicalDiagnosis(original, { transaction: connection, snapshotOnly: true });
    expect(await mayPublishChartDiagnoses({ ...scope, documentationDate: '2026-11-29' }, connection)).toBe(true);
    await upsertClinicalDiagnosis({ ...original, setPrimary: true }, { transaction: connection, documentationDate: '2026-11-29' });
    expect(await mayPublishChartDiagnoses({ ...scope, documentationDate: '2026-11-28' }, connection)).toBe(false);
    expect(await mayPublishChartDiagnoses({ ...scope, documentationDate: '2026-12-03', psychosocial: true }, connection)).toBe(false);
    expect(await mayPublishChartDiagnoses({ ...scope, documentationDate: '2026-12-03' }, connection)).toBe(true);
    await upsertClinicalDiagnosis({ ...original, justification: 'New signed assessment rationale.', setPrimary: true },
      { transaction: connection, documentationDate: '2026-12-03' });
    await connection.commit();
    const [[previous]] = await connection.execute('SELECT justification, is_active FROM clinical_diagnoses WHERE id=?', [snapshot]);
    expect(previous).toEqual({ justification: 'Earlier plan rationale.', is_active: 0 });
    const [[current]] = await connection.execute('SELECT justification FROM clinical_diagnoses WHERE is_primary=1 AND is_active=1');
    expect(current.justification).toBe('New signed assessment rationale.');
  });

});
