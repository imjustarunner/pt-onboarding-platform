import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import crypto from 'node:crypto';
import {disposableSigningConnection} from './helpers/aqc29Mysql.js';

const state = vi.hoisted(() => ({ connection: null }));
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: {} }));
vi.mock('../../models/clinical/ClinicalTreatmentPlan.model.js', () => ({ default: {
  findById: async id => {
    const [[row]] = await state.connection.execute('SELECT * FROM clinical_treatment_plans WHERE id=?', [id]);
    if (!row) return null;
    const [diagnoses] = await state.connection.execute('SELECT * FROM clinical_treatment_plan_diagnoses WHERE treatment_plan_id=? ORDER BY id', [id]);
    return { ...row, goals: [], planDiagnoses: diagnoses };
  }
} }));
vi.mock('../clinicalDiagnosisPolicy.service.js', () => ({ validateDiagnosisWrite: vi.fn(), saveDiagnosisReview: vi.fn() }));
import { mayPublishChartDiagnoses, upsertClinicalDiagnosis } from '../clinicalDiagnosisAttach.service.js';
import ClinicalTreatmentPlan from '../../models/clinical/ClinicalTreatmentPlan.model.js';
import { pendingTreatmentPlanReviews } from '../pendingTreatmentPlanReviews.service.js';
import { getTreatmentPlanApproval, enterPlanEventMonths, finalizeTreatmentPlanProviderSignature, supervisorReviewablePlans, completeTreatmentPlanSupervisorApproval, treatmentPlanContentHash } from '../treatmentPlanApproval.service.js';

const disposable = disposableSigningConnection();
describe.skipIf(process.env.NIGHT_RELEASE_MYSQL_TEST !== '1'&&!disposable)('treatment-plan approval on disposable MySQL', () => {
  let plan, hash, approved, failActivation;
  const localDatabase=`provider_plans_${crypto.randomBytes(5).toString('hex')}`;
  beforeAll(async () => {
    if(disposable){
      state.connection=await mysql.createConnection({...disposable, multipleStatements:true});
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
      .replace('CREATE TABLE IF NOT EXISTS',disposable?'CREATE TABLE':'CREATE TEMPORARY TABLE'));
    await state.connection.query(ddl.match(/CREATE TABLE IF NOT EXISTS clinical_diagnoses\b[\s\S]*?;/)[0]
      .replace('CREATE TABLE IF NOT EXISTS', disposable ? 'CREATE TABLE' : 'CREATE TEMPORARY TABLE'));
    await state.connection.query("ALTER TABLE clinical_diagnoses ADD concern_kind VARCHAR(32) NOT NULL DEFAULT 'clinical', ADD justification TEXT NULL");
    const table = disposable ? 'TABLE' : 'TEMPORARY TABLE';
    await state.connection.query(`CREATE ${table} clinical_treatment_plan_diagnoses (id INT PRIMARY KEY, treatment_plan_id INT, icd10_code VARCHAR(10), description VARCHAR(128), stressor_event_month VARCHAR(7))`);
    const signoffs = await readFile(new URL('../../../../database/migrations/1846_narriva_plan_provider_signoffs.sql', import.meta.url), 'utf8');
    await state.connection.query(signoffs.replace('TABLE IF NOT EXISTS', table));
    await state.connection.query(`CREATE ${table} clinical_document_reviews (id INT PRIMARY KEY, agency_id INT, document_type VARCHAR(40), document_id INT, provider_user_id INT, supervisor_user_id INT, outcome VARCHAR(32), content_hash VARCHAR(64), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
    if (disposable) {
      vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',crypto.randomBytes(32).toString('base64'));
      for (const migration of ['045_current_clinical_context','050_clinical_diagnosis_sets']) {
        await state.connection.query(await readFile(new URL('../../../../database/clinical_migrations/'+migration+'.sql',import.meta.url),'utf8'));
      }
      await state.connection.query('CREATE TABLE clinical_diagnosis_reviews (id INT PRIMARY KEY)');
      await state.connection.query(await readFile(new URL('../../../../database/clinical_migrations/056_diagnosis_set_provenance.sql',import.meta.url),'utf8'));
      await state.connection.query(`CREATE TABLE users (id INT, first_name VARCHAR(40), last_name VARCHAR(40));
        CREATE TABLE clients (id INT, agency_id INT, initials VARCHAR(8));
        CREATE TABLE user_agencies (user_id INT, agency_id INT, is_active BOOLEAN);
        CREATE TABLE supervisor_assignments (supervisor_id INT, supervisee_id INT, agency_id INT, supervisor_type VARCHAR(32));
        INSERT INTO users VALUES (7,\'Test\',\'Provider\'); INSERT INTO clients VALUES (2297,450,\'QA\');
        INSERT INTO user_agencies VALUES (9,450,1),(7,450,1);
        INSERT INTO supervisor_assignments VALUES (9,7,450,\'clinical\')`);
    }
    const diagnosisMigration = await readFile(new URL('../../../../database/clinical_migrations/044_diagnosis_documentation_date.sql', import.meta.url), 'utf8');
    await state.connection.query(diagnosisMigration);
    // Relevant additive columns from clinical migrations 007 and 011.
    await state.connection.query('ALTER TABLE clinical_treatment_plans ADD effective_date DATE NULL, ADD client_ack_status VARCHAR(32) NULL');
    await state.connection.query('ALTER TABLE clinical_treatment_plans ADD was_active BOOLEAN NOT NULL DEFAULT FALSE');
    let assignments=await readFile(new URL('../../../../database/clinical_migrations/043_provider_treatment_plan_assignments.sql',import.meta.url),'utf8');
    if(!disposable)assignments=assignments.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMPORARY TABLE').replace(/,\s*FOREIGN KEY[^;]+?(?=\n\))/,'');
    await state.connection.query(assignments);
  });
  afterAll(async () => {if(disposable&&state.connection)await state.connection.query(`DROP DATABASE ${localDatabase}`); await state.connection?.end(); state.connection = null; vi.unstubAllEnvs(); });
  beforeEach(async () => {
    await state.connection.execute('DELETE FROM clinical_document_reviews');
    await state.connection.execute('DELETE FROM clinical_treatment_plan_diagnoses');
    await state.connection.execute('DELETE FROM clinical_treatment_plan_provider_signoffs');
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
  it.each(['enter', 'acknowledge', 'already recorded', 'cancel'])('verifies the signed revision and queue membership for %s', async path => {
    const db = state.connection;
    await db.execute('INSERT INTO clinical_treatment_plan_diagnoses VALUES (1,20,?,?,?)', ['F43.22','Synthetic adjustment diagnosis',path === 'already recorded' ? '2026-09' : null]);
    plan = await ClinicalTreatmentPlan.findById(20);
    const input = { user:{id:7,role:'provider'},plan,contentHash:await treatmentPlanContentHash(plan),reviewedAndAccurate:true };
    const deps = {...dependencies(), database:db, requireCare:async()=>{}};
    const scope = {agencyId:450,providerUserId:7};
    expect(await supervisorReviewablePlans([plan],scope,db)).toEqual([]);
    if (path === 'cancel') {
      await expect(finalizeTreatmentPlanProviderSignature({...input,reviewedAndAccurate:false},deps)).rejects.toThrow();
      expect(await supervisorReviewablePlans([plan],scope,db)).toEqual([]);
      return;
    }
    if (path === 'enter') {
      input.plan = await enterPlanEventMonths({...input,eventMonths:[{code:'F43.22',month:'2026-09'}]},deps);
      input.contentHash = await treatmentPlanContentHash(input.plan);
    }
    if (path === 'acknowledge') input.acknowledgedEventMonths=['F43.22'];
    const {approval}=await finalizeTreatmentPlanProviderSignature(input,deps);
    expect(approval).toMatchObject({providerApproved:true, supervisorApproved:false, supervisorRequired:true,supervisorUserId:9});
    const reopened=await ClinicalTreatmentPlan.findById(20);
    expect(reopened.planDiagnoses[0].stressor_event_month).toBe(path === 'acknowledge' ? null : '2026-09');
    const [[receipt]]=await db.query('SELECT * FROM clinical_treatment_plan_provider_signoffs');
    expect(receipt.provider_user_id).toBe(7);
    expect(receipt.signed_at).toBeTruthy();
    expect(receipt.content_hash).toBe(await treatmentPlanContentHash(reopened));
    expect(receipt.statement.includes('unknown for F43.22')).toBe(path === 'acknowledge');
    expect((await supervisorReviewablePlans([reopened],scope,db)).map(item=>item.id)).toEqual([20]);
    if (disposable) {
      const queue = (id, agencies) => pendingTreatmentPlanReviews(id, agencies, {
        database: db, clinical: db, model: ClinicalTreatmentPlan, approvalFor: row => getTreatmentPlanApproval(row, deps)
      });
      expect(await queue(9,[450])).toMatchObject([{treatmentPlanId:20, providerName:'Test Provider', quickSignEligible:false}]);
      expect(await queue(8,[450])).toEqual([]);
      expect(await queue(9,[451])).toEqual([]);
      await db.execute("INSERT INTO clinical_document_reviews (id, agency_id, document_type, document_id, provider_user_id, supervisor_user_id, outcome, content_hash) VALUES (1,450,'treatment_plan',20,7,9,'approved',?)", [receipt.content_hash]);
      expect((await completeTreatmentPlanSupervisorApproval(reopened, deps)).status).toBe('active');
      expect(await queue(9,[450])).toEqual([]);
    }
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
