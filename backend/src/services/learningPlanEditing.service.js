import pool from '../config/database.js';
import StudentLearningPlan from '../models/StudentLearningPlan.model.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const owns = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

// Validate the entire edit before the first write. The title/baseline/measurement
// bounds match the existing schema; no goal or objective records are replaced.
export function validateLearningPlanEdit(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw fail('A learning plan edit is required.');
  const text = (value, key, limit, required = false) => {
    if (!owns(value, key)) {
      if (required) throw fail('A goal title is required.');
      return;
    }
    if (value[key] == null && !required) return;
    if (typeof value[key] !== 'string' || value[key].length > limit || (required && !value[key].trim())) {
      throw fail(`${key} must be ${required ? 'non-empty text' : 'text'} within ${limit.toLocaleString('en-US')} characters.`);
    }
  };
  if (owns(payload, 'title')) text(payload, 'title', 255, true);
  text(payload, 'parentSummary', 16000);
  if (owns(payload, 'goals') && (!Array.isArray(payload.goals) || payload.goals.length > 100)) {
    throw fail('Provide an array of up to 100 goals.');
  }
  const seen = new Set();
  const objectiveIds = new Set();
  for (const goal of payload.goals || []) {
    if (!goal || typeof goal !== 'object' || Array.isArray(goal)) throw fail('Each goal must be an object.');
    if (goal.id != null) {
      const id = Number(goal.id);
      if (!Number.isSafeInteger(id) || id < 1 || seen.has(id)) throw fail('Each existing goal must have a unique valid ID.');
      seen.add(id);
    }
    text(goal, 'title', 255, goal.id == null || owns(goal, 'title'));
    text(goal, 'baselineText', 512);
    text(goal, 'successCriteria', 16000);
    text(goal, 'description', 16000);
    text(goal, 'measurementMethod', 128);
    text(goal, 'skillKey', 128);
    text(goal, 'skillLabel', 255);
    if (owns(goal, 'sortOrder') && (!Number.isSafeInteger(goal.sortOrder) || goal.sortOrder < 0 || goal.sortOrder > 10000)) {
      throw fail('Goal order must be a whole number from 0 to 10,000.');
    }
    if (owns(goal, 'objectives') && (!Array.isArray(goal.objectives) || goal.objectives.length > 100)) {
      throw fail('Learning objectives must be a list of up to 100 items.');
    }
    for (const objective of goal.objectives || []) {
      if (!objective || typeof objective !== 'object' || Array.isArray(objective)) throw fail('Each objective must be an object.');
      text(objective, 'title', 255, true);
      text(objective, 'description', 16000);
      if (objective.id != null) {
        const id = Number(objective.id);
        if (!Number.isSafeInteger(id) || id < 1 || objectiveIds.has(id)) throw fail('Each existing objective must have a unique valid ID.');
        objectiveIds.add(id);
      }
    }
  }
  return payload;
}

/**
 * Called only after the controller's staff and subject-access checks. Scope is
 * checked again under a plan row lock. All writes and the returned bundle use
 * one connection; family sharing happens in the controller after commit.
 */
export async function saveLearningPlanEdit(payload, actorUserId, subject) {
  validateLearningPlanEdit(payload);
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    // Use the same subject-first lock order as approval so edits cannot race it.
    await db.execute('SELECT id FROM student_subjects WHERE id=? FOR UPDATE', [subject.id]);
    let plan;
    if (payload.id) {
      await db.execute('SELECT id FROM student_learning_plans WHERE id = ? FOR UPDATE', [payload.id]);
      const existing = await StudentLearningPlan.findById(payload.id, db);
      if (!existing || Number(existing.client_id) !== Number(subject.client_id)
        || Number(existing.agency_id) !== Number(subject.agency_id)
        || Number(existing.student_subject_id) !== Number(subject.id)) {
        throw fail('Plan not found for this subject.', 404);
      }
      for (const goal of payload.goals || []) {
        if (!goal.id) continue;
        const existingGoal = await StudentLearningPlan.findGoalById(goal.id, db);
        if (!existingGoal || Number(existingGoal.learning_plan_id) !== Number(existing.id)
          || Number(existingGoal.student_subject_id) !== Number(subject.id)) {
          throw fail('Goal not found in this plan.', 404);
        }
      }
      if ((payload.goals || []).some(goal => goal.objectives?.some(objective => objective.id != null))) {
        const existingObjectives = await StudentLearningPlan.listObjectives(existing.id, db);
        for (const goal of payload.goals || []) {
          for (const objective of goal.objectives || []) {
            if (objective.id != null && !existingObjectives.some(row => Number(row.id) === Number(objective.id) && Number(row.plan_goal_id) === Number(goal.id))) {
              throw fail('Objective not found in this learning goal.', 404);
            }
          }
        }
      }
      const planInput = { ...payload };
      // Plan metadata includes provenance. This editor does not replace it.
      delete planInput.metadata;
      // Ordinary edits retain approval state; only the approval workflow activates.
      if (owns(payload, 'status')) planInput.status = existing.status;
      plan = await StudentLearningPlan.update(existing.id, planInput, actorUserId, db);
    } else {
      if ((payload.goals || []).some(goal => goal.id)) throw fail('Existing goals require their original plan.', 404);
      if ((payload.goals || []).some(goal => goal.objectives?.some(objective => objective.id != null))) throw fail('Existing objectives require their original plan.', 404);
      plan = await StudentLearningPlan.create({
        agencyId: subject.agency_id, clientId: subject.client_id, studentSubjectId: subject.id,
        evaluationSummaryId: payload.evaluationSummaryId,
        title: payload.title || `${subject.subject_label} Learning Plan`,
        status: ['active', 'pending_review'].includes(payload.status) ? 'pending_review' : 'draft',
        strengths: payload.strengths, priorityNeeds: payload.priorityNeeds,
        instructionalStrategies: payload.instructionalStrategies,
        progressMonitoringPlan: payload.progressMonitoringPlan,
        standardsVersionKey: payload.standardsVersionKey, parentSummary: payload.parentSummary
      }, actorUserId, db);
    }
    for (const [index, goal] of (payload.goals || []).entries()) {
      let savedGoalId = goal.id;
      if (goal.id) {
        const goalInput = { ...goal };
        delete goalInput.metadata;
        if (goal.guardianRatingQuestion !== undefined) {
          const question = String(goal.guardianRatingQuestion || '').trim().slice(0, 500);
          goalInput.metadata = {
            guardianRatingQuestion: question,
            guardianRatingQuestionVerifiedAt: question && goal.guardianRatingQuestionVerified === true ? new Date().toISOString() : null,
            guardianRatingQuestionVerifiedBy: question && goal.guardianRatingQuestionVerified === true ? actorUserId : null
          };
        }
        await StudentLearningPlan.updateGoal(goal.id, goalInput, db);
      } else {
        const savedGoal = await StudentLearningPlan.addGoal({
          ...goal, learningPlanId: plan.id, studentSubjectId: subject.id,
          metadata: null, sortOrder: goal.sortOrder ?? index
        }, db);
        savedGoalId = savedGoal?.id;
      }
      for (const [objectiveIndex, objective] of (goal.objectives || []).entries()) {
        if (objective.id != null) {
          await StudentLearningPlan.updateObjective(objective.id, { title: objective.title, description: objective.description }, db);
        } else {
          await StudentLearningPlan.addObjective({ learningPlanId: plan.id, planGoalId: savedGoalId, title: objective.title, description: objective.description, sortOrder: objectiveIndex }, db);
        }
      }
    }
    const bundle = await StudentLearningPlan.getPlanBundle(plan.id, db);
    await db.commit();
    return bundle;
  } catch (error) {
    try { await db.rollback(); } catch { /* Preserve the original save error. */ }
    throw error;
  } finally {
    db.release();
  }
}
