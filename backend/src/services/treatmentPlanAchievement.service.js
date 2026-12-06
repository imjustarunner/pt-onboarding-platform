import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import Task from '../models/Task.model.js';
import { objectiveTargetReached } from '../../../frontend/src/utils/treatmentGoalAchievement.js';
import { treatmentGoalIdentity } from '../../../frontend/src/utils/treatmentGoalIdentity.js';
export { objectiveTargetReached };
export async function ensureTreatmentPlanAchievementTask({ agencyId, clientId, planId, providerUserId, goalId, objectiveId = null, sourceNoteId = null }, { database = pool, taskModel = Task } = {}) {
  const sourceRefId = `${agencyId}:${clientId}:${planId}:${objectiveId ? `o${objectiveId}` : `g${goalId}`}`;
  const find = async () => (await database.execute("SELECT id,status FROM tasks WHERE source_ref_type='treatment_plan_achievement' AND source_ref_id=? LIMIT 1", [sourceRefId]))[0]?.[0] || null;
  const existing = await find();
  if (existing) return { taskId: existing.id, deduped: true };
  try {
    const task = await taskModel.create({ taskType: 'custom', title: 'Update treatment plan after goal achievement',
      description: 'A treatment objective or goal was achieved. Review the last three to five sessions, update the plan as appropriate, and obtain provider and supervisor review before sharing the new version.',
      assignedToUserId: providerUserId, assignedToAgencyId: agencyId, assignedByUserId: null,
      sourceRefType: 'treatment_plan_achievement', sourceRefId, categories: ['client'], isRequired: true,
      metadata: { managedCompletion:true, source: 'narriva_goal_achievement', agencyId, clientId, treatmentPlanId: planId, goalId, objectiveId, sourceNoteId, action: 'update_treatment_plan' } });
    return { taskId: task.id || task.insertId, deduped: false };
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    const concurrent = await find();
    if (!concurrent) throw error;
    return { taskId: concurrent.id, deduped: true };
  }
}
export async function queueSignedObjectiveAchievements(note, { database = clinicalPool, ensureTask = ensureTreatmentPlanAchievementTask } = {}) {
  if (!note.provider_signed_at) return [];
  const [ratings] = await database.execute(`SELECT r.*,o.scale_direction,o.scale_start,o.scale_target AS current_target,g.treatment_plan_id AS plan_id
    FROM clinical_treatment_objective_ratings r
    JOIN clinical_treatment_plan_objectives o ON o.id=r.objective_id
    JOIN clinical_treatment_plan_goals g ON g.id=o.goal_id
    WHERE r.agency_id=? AND r.client_id=? AND r.clinical_note_id=?
      AND COALESCE(r.rater_kind,'clinician')='clinician'
      AND NOT EXISTS (SELECT 1 FROM clinical_treatment_objective_ratings newer WHERE newer.clinical_note_id=r.clinical_note_id
        AND newer.objective_id=r.objective_id AND COALESCE(newer.rater_kind,'clinician')='clinician' AND newer.id>r.id)`, [note.agency_id, note.client_id, note.id]);
  const tasks = [];
  for (const rating of ratings) if ((!rating.disposition || rating.disposition === 'rated') && objectiveTargetReached({ value: rating.scale_value, target: rating.scale_target_at_rating ?? rating.current_target, direction: rating.scale_direction, baseline: rating.scale_start })) {
    // Provider-signed evidence marks progress; family observations never do this.
    await database.execute(`UPDATE clinical_treatment_plan_objectives SET status='achieved'
      WHERE id=? AND goal_id=? AND superseded_at IS NULL`,[rating.objective_id,rating.goal_id]);
    await database.execute(`UPDATE clinical_treatment_plan_goals g SET status='achieved'
      WHERE g.id=? AND g.treatment_plan_id=? AND g.superseded_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM clinical_treatment_plan_objectives o WHERE o.goal_id=g.id AND o.superseded_at IS NULL AND o.status NOT IN ('achieved','superseded'))`,[rating.goal_id,rating.plan_id]);
    tasks.push(await ensureTask({ agencyId: note.agency_id, clientId: note.client_id, planId: rating.plan_id, providerUserId: note.created_by_user_id, goalId: rating.goal_id, objectiveId: rating.objective_id, sourceNoteId: note.id }));
  }
  return tasks;
}

const metadataOf = task => { try { return typeof task.metadata === 'string' ? JSON.parse(task.metadata) : task.metadata || {}; } catch { return {}; } };
const objectiveFingerprint = row => JSON.stringify([treatmentGoalIdentity(row.goal_text),treatmentGoalIdentity(row.objective_text),
  ...[row.scale_start,row.scale_target,row.scale_direction,row.measurement_method].map(value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase())]);

export async function syncTreatmentPlanAchievementTasks(userId, {database=pool, clinical=clinicalPool}={}) {
  const [tasks] = await database.execute("SELECT id,status,metadata FROM tasks WHERE assigned_to_user_id=? AND source_ref_type='treatment_plan_achievement'", [userId]);
  for (const task of tasks) {
    const meta = metadataOf(task);
    if (!meta.treatmentPlanId || !meta.clientId || !meta.agencyId) continue;
    const [original] = await clinical.execute(`SELECT o.*,g.goal_text,p.created_by_user_id
      FROM clinical_treatment_plan_objectives o JOIN clinical_treatment_plan_goals g ON g.id=o.goal_id
      JOIN clinical_treatment_plans p ON p.id=g.treatment_plan_id
      WHERE p.id=? AND p.agency_id=? AND p.client_id=? AND (? IS NULL OR o.id=?) AND (? IS NOT NULL OR g.id=?)`,
      [meta.treatmentPlanId,meta.agencyId,meta.clientId,meta.objectiveId || null,meta.objectiveId || null,meta.objectiveId || null,meta.goalId]);
    if (!original.length) continue;
    const [replacement] = await clinical.execute(`SELECT o.*,g.goal_text FROM clinical_treatment_plans p
      JOIN clinical_treatment_plan_goals g ON g.treatment_plan_id=p.id
      JOIN clinical_treatment_plan_objectives o ON o.goal_id=g.id
      WHERE p.agency_id=? AND p.client_id=? AND p.created_by_user_id=? AND p.id>?
        AND p.status IN ('active','final','finalized') AND o.superseded_at IS NULL
        AND p.id=(SELECT MAX(reviewed.id) FROM clinical_treatment_plans reviewed WHERE reviewed.agency_id=p.agency_id
          AND reviewed.client_id=p.client_id AND reviewed.created_by_user_id=p.created_by_user_id AND reviewed.status IN ('active','final','finalized'))`,
      [meta.agencyId,meta.clientId,original[0].created_by_user_id,meta.treatmentPlanId]);
    // An unrelated edit retains the same achieved objective and its follow-up.
    const changed = replacement.length && original.some(row => !replacement.some(next => objectiveFingerprint(row) === objectiveFingerprint(next)));
    const status = changed ? 'completed' : 'pending';
    if (task.status === status) continue;
    await database.execute(`UPDATE tasks SET status=?,completed_at=CASE WHEN ?='completed' THEN COALESCE(completed_at,CURRENT_TIMESTAMP) ELSE NULL END WHERE id=?`, [status,status,task.id]);
  }
}

export async function assertAchievementTaskStatus(taskId, status, database=pool) {
  const [[task]] = await database.execute("SELECT assigned_to_user_id,status FROM tasks WHERE id=? AND source_ref_type='treatment_plan_achievement'", [taskId]);
  if (!task) return;
  await syncTreatmentPlanAchievementTasks(task.assigned_to_user_id, {database});
  const [[current]] = await database.execute('SELECT status FROM tasks WHERE id=?', [taskId]);
  if (status === 'completed' && current.status === 'completed') return;
  throw Object.assign(new Error('Update the achieved goal or objective in a reviewed treatment-plan version. This task closes when that update is approved.'), {status:409});
}
