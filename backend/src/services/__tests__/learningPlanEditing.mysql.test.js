import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { splitSqlStatements, stripSqlLineComments } from '../../../../database/migrationSqlUtils.js';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';

const runtime = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({
  default: {
    execute: (...args) => runtime.db.execute(...args),
    getConnection: () => runtime.db.getConnection()
  }
}));

import StudentLearningPlan from '../../models/StudentLearningPlan.model.js';
import { saveLearningPlanEdit } from '../learningPlanEditing.service.js';

describe.skipIf(!recoveryMysqlEnabled)('Pass 4 learning plan edits in MySQL', () => {
  const subject = { id: 7, agency_id: 2, client_id: 5, subject_label: 'Mathematics' };
  const tutorId = 4;
  const activity = { day: '2026-12-02', mode: 'collaborate', toolId: 'math.fractions.tiles' };
  let fixture, plan, goal, objective;

  beforeAll(async () => {
    fixture = await isolatedWorkflowMysql('pass_four_learning_plan');
    runtime.db = fixture.db;
    for (const table of ['agencies', 'clients', 'users']) {
      await fixture.db.query(`CREATE TABLE ${table} (id INT PRIMARY KEY)`);
    }
    await fixture.db.query('INSERT INTO agencies VALUES (2)');
    await fixture.db.query('INSERT INTO clients VALUES (5)');
    await fixture.db.query('INSERT INTO users VALUES (4)');
    const source = await readFile(new URL('../../../../database/migrations/1315_tutoring_learning_os_foundation.sql', import.meta.url), 'utf8');
    const tables = splitSqlStatements(stripSqlLineComments(source)).filter(sql => /^CREATE TABLE/i.test(sql.trim()));
    for (const statement of tables) await fixture.db.query(statement);
    await fixture.db.execute(
      'INSERT INTO student_subjects (id, agency_id, client_id, subject_key, subject_label) VALUES (7, 2, 5, ?, ?)',
      ['mathematics', 'Mathematics']
    );
    // Force a second SQL write to fail after earlier writes succeed inside the transaction.
    await fixture.db.query("ALTER TABLE student_learning_plan_goals ADD CHECK (title <> 'Synthetic database failure')");
  }, 30000);

  afterAll(async () => {
    await fixture?.close();
  });

  beforeEach(async () => {
    plan = await StudentLearningPlan.create({
      agencyId: 2, clientId: 5, studentSubjectId: 7, title: 'Example plan',
      metadata: { source: 'example baseline' }
    }, tutorId);
    await fixture.db.execute(
      "UPDATE student_learning_plans SET status = 'active', approved_at = '2026-11-25 17:00:00', approved_by_user_id = ? WHERE id = ?",
      [tutorId, plan.id]
    );
    plan = await StudentLearningPlan.findById(plan.id);
    goal = await StudentLearningPlan.addGoal({
      learningPlanId: plan.id, studentSubjectId: 7, title: 'Compare fractions',
      status: 'developing', metadata: { teachingActivities: [activity], teachingRevision: 2 }
    });
    objective = await StudentLearningPlan.addObjective({
      planGoalId: goal.id, learningPlanId: plan.id, title: 'Compare using equal wholes'
    });
  });

  it('commits a plan and two goal writes while retaining approval, activity revisions and objectives', async () => {
    const edited = await saveLearningPlanEdit({
      id: plan.id, studentSubjectId: 7, title: 'Example revised plan',
      goals: [{ id: goal.id, successCriteria: 'Explain four comparisons independently.' }, { title: 'Explain decimal place value', sortOrder: 1 }]
    }, tutorId, subject);
    expect(edited.plan).toMatchObject({
      id: plan.id, title: 'Example revised plan', approved_at: plan.approved_at,
      approved_by_user_id: tutorId, metadata_json: { source: 'example baseline' }
    });
    expect(edited.goals).toHaveLength(2);
    expect(edited.goals[0]).toMatchObject({
      id: goal.id, status: 'developing', success_criteria: 'Explain four comparisons independently.',
      metadata_json: { teachingActivities: [activity], teachingRevision: 2 }
    });
    expect(edited.goals[1].id).not.toBe(goal.id);
    expect(edited.objectives).toEqual([expect.objectContaining({ id: objective.id, plan_goal_id: goal.id })]);
    const saved = await StudentLearningPlan.getPlanBundle(plan.id);
    expect(saved.plan.title).toBe(edited.plan.title);
    expect(saved.goals.map(row => row.id)).toEqual(edited.goals.map(row => row.id));
  });

  it('rolls back a plan update and earlier goal update when a later goal fails in MySQL', async () => {
    await expect(saveLearningPlanEdit({
      id: plan.id, studentSubjectId: 7, title: 'Should roll back',
      goals: [{ id: goal.id, title: 'Should roll back too' }, { title: 'Synthetic database failure' }]
    }, tutorId, subject)).rejects.toHaveProperty('code', 'ER_CHECK_CONSTRAINT_VIOLATED');
    const saved = await StudentLearningPlan.getPlanBundle(plan.id);
    expect(saved.plan.title).toBe(plan.title);
    expect(saved.goals).toEqual([expect.objectContaining({ id: goal.id, title: goal.title })]);
    expect(saved.objectives).toEqual([expect.objectContaining({ id: objective.id })]);
  });
  it('retains objective identity and rejects moving a foreign objective without partial writes', async () => {
    await saveLearningPlanEdit({ id: plan.id, goals: [{ id: goal.id, objectives: [{ id: objective.id, title: 'Explain equal wholes', description: 'Use a model' }] }] }, tutorId, subject);
    let saved = await StudentLearningPlan.getPlanBundle(plan.id);
    expect(saved.objectives).toEqual([expect.objectContaining({ id: objective.id, plan_goal_id: goal.id, title: 'Explain equal wholes' })]);
    const foreignGoal = await StudentLearningPlan.addGoal({ learningPlanId: plan.id, studentSubjectId: 7, title: 'Other goal' });
    await expect(saveLearningPlanEdit({ id: plan.id, title: 'Must not save', goals: [{ id: foreignGoal.id, objectives: [{ id: objective.id, title: 'Must not move' }] }] }, tutorId, subject)).rejects.toMatchObject({ status: 404 });
    saved = await StudentLearningPlan.getPlanBundle(plan.id);
    expect(saved.plan.title).toBe(plan.title);
    expect(saved.objectives[0]).toMatchObject({ id: objective.id, plan_goal_id: goal.id, title: 'Explain equal wholes' });
  });

  it('does not reactivate a superseded plan through edit and retains its approval history', async () => {
    await fixture.db.execute("UPDATE student_learning_plans SET status='superseded' WHERE id=?", [plan.id]);
    const saved = await saveLearningPlanEdit({ id: plan.id, status: 'active', title: 'Edited prior version' }, tutorId, subject);
    expect(saved.plan).toMatchObject({ status: 'superseded', approved_at: plan.approved_at, approved_by_user_id: tutorId });
  });
});
