import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import crypto from 'node:crypto';
const state = vi.hoisted(() => ({ pool: null }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => state.pool.execute(...args),
  getConnection: (...args) => state.pool.getConnection(...args)
} }));
import Plan from '../StudentLearningPlan.model.js';
const socket = process.env.PROVIDER_REFERRAL_TEST_SOCKET || process.env.EVIDENCE_TEST_SOCKET;
describe.skipIf(!socket)('learning plan persistence in disposable MySQL', () => {
  let admin;
  const database = `learning_plan_test_${crypto.randomBytes(5).toString('hex')}`;
  beforeAll(async () => {
    expect(socket).toBe(process.env.PROVIDER_REFERRAL_TEST_SOCKET ? '/tmp/coordinated-release-mysql.sock' : '/private/tmp/pt-pm-plans-mysql-db-20261129/mysql.sock');
    admin = await mysql.createConnection({ socketPath: socket, user: 'root' });
    await admin.query(`CREATE DATABASE ${database}`);
    state.pool = mysql.createPool({ socketPath: socket, user: 'root', database });
    const ddl = await readFile(new URL('../../../../database/migrations/1315_tutoring_learning_os_foundation.sql', import.meta.url), 'utf8');
    // Use production table definitions; omit only references to unrelated fixtures.
    for (const table of ['student_subjects','student_learning_plans','student_learning_plan_goals','student_learning_plan_objectives']) {
      const sql = ddl.match(new RegExp(`CREATE TABLE ${table}\\b[\\s\\S]*?;`))[0]
        .replace(/,\s*CONSTRAINT[\s\S]*?(?=\n\) ENGINE)/, '');
      await state.pool.query(sql);
    }
    await state.pool.query("INSERT INTO student_subjects (id,agency_id,client_id,subject_key,subject_label) VALUES (1,2,5,'reading','Reading'),(2,2,5,'math','Mathematics')");
  });
  afterAll(async () => {
    await state.pool?.end();
    if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${database}`); await admin.end(); }
  });
  it('round trips an editable family summary, goals, and objectives in the learning record', async () => {
    const plan = await Plan.create({agencyId:2,clientId:5,studentSubjectId:1,title:'Reading plan',parentSummary:'Family summary'},9);
    const db = await state.pool.getConnection();
    try {
      await db.beginTransaction();
      await Plan.update(plan.id,{parentSummary:'Updated family summary'},9,db);
      const goal = await Plan.addGoal({learningPlanId:plan.id,studentSubjectId:1,title:'Read fluently',baselineText:'20 words/minute',successCriteria:'40 words/minute'},db);
      const objective = await Plan.addObjective({learningPlanId:plan.id,planGoalId:goal.id,title:'Practice reading',description:'Read together daily'},db);
      await Plan.updateObjective(objective.id,{title:'Read daily',description:'Practice 10 minutes'},db);
      await db.commit();
    } finally { db.release(); }
    const bundle = await Plan.getPlanBundle(plan.id);
    expect(bundle.plan.parent_summary).toBe('Updated family summary');
    expect(bundle.goals[0]).toMatchObject({title:'Read fluently',baseline_text:'20 words/minute'});
    expect(bundle.objectives[0]).toMatchObject({title:'Read daily',description:'Practice 10 minutes'});
    const [tables] = await state.pool.query('SHOW TABLES');
    expect(tables.flatMap(row=>Object.values(row))).not.toContain('clinical_treatment_plans');
  });
  it('keeps one active learning plan per subject during concurrent approvals and retains other subjects', async () => {
    const a=await Plan.create({agencyId:2,clientId:5,studentSubjectId:1,title:'Revision A'},9);
    const b=await Plan.create({agencyId:2,clientId:5,studentSubjectId:1,title:'Revision B'},10);
    const other=await Plan.create({agencyId:2,clientId:5,studentSubjectId:2,title:'Math plan'},9);
    await Plan.approve(other.id,9);
    await Promise.all([Plan.approve(a.id,9),Plan.approve(b.id,10)]);
    const [[count]]=await state.pool.execute("SELECT COUNT(*) n FROM student_learning_plans WHERE student_subject_id=1 AND status='active'");
    expect(count.n).toBe(1);
    expect((await Plan.findById(other.id)).status).toBe('active');
  });
  it('rolls back an incomplete plan edit without exposing partially saved family content', async () => {
    const plan=await Plan.create({agencyId:2,clientId:5,studentSubjectId:1,title:'Original',parentSummary:'Original summary'},9);
    const db=await state.pool.getConnection();
    try {
      await db.beginTransaction();
      await Plan.update(plan.id,{title:'Uncommitted',parentSummary:'Incomplete summary'},9,db);
      await expect(Plan.addGoal({learningPlanId:plan.id,studentSubjectId:1,title:null},db)).rejects.toBeDefined();
      await db.rollback();
    } finally {db.release();}
    expect(await Plan.findById(plan.id)).toMatchObject({title:'Original',parent_summary:'Original summary'});
  });
  it('deduplicates historical clinical plans per author without changing another author, drafts, other charts, or plan content', async () => {
    await state.pool.query('CREATE TABLE clinical_treatment_plans (id INT PRIMARY KEY,agency_id INT,client_id INT,status VARCHAR(32),created_at DATETIME,updated_at DATETIME,title VARCHAR(255),created_by_user_id INT)');
    await state.pool.query("INSERT INTO clinical_treatment_plans VALUES(1,2,5,'active','2026-01-01',NULL,'Prior plan',7),(2,2,5,'final','2026-02-01',NULL,'Newest approved',7),(3,2,5,'draft','2026-03-01',NULL,'Unsigned',7),(4,3,5,'active','2026-01-01',NULL,'Other agency',7),(5,2,6,'active','2026-01-01',NULL,'Other client',7),(6,2,5,'active','2026-01-01',NULL,'Other author',8)");
    const migration=await readFile(new URL('../../../../database/clinical_migrations/040_single_active_treatment_plan.sql',import.meta.url),'utf8');
    await state.pool.query(migration);
    await state.pool.query(migration);
    await state.pool.query(await readFile(new URL('../../../../database/clinical_migrations/041_treatment_plan_template_selection.sql',import.meta.url),'utf8'));
    await state.pool.execute('UPDATE clinical_treatment_plans SET plan_aid_id=? WHERE id=?',['h0004_plan',2]);
    const [[selected]]=await state.pool.query('SELECT plan_aid_id FROM clinical_treatment_plans WHERE id=2');
    expect(selected.plan_aid_id).toBe('h0004_plan');
    const [rows]=await state.pool.query('SELECT id,status,title FROM clinical_treatment_plans ORDER BY id');
    expect(rows.map(r=>r.status)).toEqual(['superseded','final','draft','active','active','active']);
    expect(rows[0].title).toBe('Prior plan');
  });
});
