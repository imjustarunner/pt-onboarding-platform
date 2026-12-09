import pool from '../config/database.js';
import { taskPhase } from './hireJourney.service.js';
import { reviewedOnboardingTraining } from './onboardingTrainingReview.service.js';

const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };

export async function changeHireTraining({ userId, agencyId, actorId, moduleId, taskId, reason }, database = pool) {
  if (![userId, agencyId, actorId, moduleId || taskId].every(id => Number.isSafeInteger(id) && id > 0) ||
      (!!moduleId === !!taskId)) fail('Choose one course or assigned step.', 400);
  const note = String(reason || '').trim();
  if (taskId && (note.length < 3 || note.length > 1000)) fail('Give a reason for removing the assignment.', 400);
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    const [[user]] = await db.execute(`SELECT u.status FROM users u JOIN user_agencies a ON a.user_id=u.id AND a.agency_id=?
      WHERE u.id=? AND COALESCE(a.is_active,1)=1 AND u.is_active=1 FOR UPDATE`, [agencyId, userId]);
    const [[journey]] = await db.execute('SELECT agency_id,onboarding_completed_at FROM hire_journeys WHERE user_id=? FOR UPDATE',[userId]);
    if (user?.status !== 'ONBOARDING' || Number(journey?.agency_id) !== agencyId || journey.onboarding_completed_at) {
      fail('Open this person’s active onboarding checklist before changing training.');
    }
    let id = taskId, action, metadata;
    if (moduleId) {
      const [[course]] = await db.execute(`SELECT title, description FROM modules WHERE id=? AND (agency_id IS NULL OR agency_id=?)
        AND is_active=1 AND COALESCE(is_archived,0)=0 AND publish_status='published' FOR UPDATE`,[moduleId,agencyId]);
      if (!course) fail('Choose a published course available to this organization.',404);
      const [matches] = await db.execute(`SELECT id,title,task_type,metadata,status FROM tasks WHERE assigned_to_user_id=? AND assigned_to_agency_id=?
        AND task_type='training' AND reference_id=? AND status NOT IN ('archived','deleted','overridden') FOR UPDATE`, [userId,agencyId,moduleId]);
      const existing = matches.find(row=>taskPhase(row,user.status)==='onboarding');
      if (existing) { await db.commit(); return { taskId:existing.id, changed:false }; }
      await reviewedOnboardingTraining({agencyId,training:{moduleIds:[moduleId]}},db);
      const [result] = await db.execute(`INSERT INTO tasks (task_type,title,description,assigned_to_user_id,assigned_to_agency_id,assigned_by_user_id,
        reference_id,metadata,status,is_required) VALUES ('training',?,?,?,?,?, ?,?,'pending',1)`,
        [course.title,course.description || '',userId,agencyId,actorId,moduleId,JSON.stringify({portalPhase:'onboarding',individualHireAssignment:true})]);
      id=result.insertId; action='assigned'; metadata={source:'hire_checklist',moduleId};
    } else {
      const [[task]] = await db.execute(`SELECT id,title,reference_id,task_type,metadata,status,completed_at FROM tasks WHERE id=? AND assigned_to_user_id=?
        AND assigned_to_agency_id=? AND task_type='training' FOR UPDATE`,[taskId,userId,agencyId]);
      if (!task || taskPhase(task,user.status)!=='onboarding') fail('Training assignment not found.',404);
      if (task.status==='overridden') { await db.commit(); return {taskId,changed:false}; }
      if (!['pending','in_progress','waiting','completed'].includes(task.status)) fail('This training is no longer assigned.');
      metadata={source:'hire_training_removed',moduleId:task.reference_id,priorStatus:task.status,completedAt:task.completed_at,reason:note};
      await db.execute("UPDATE tasks SET status='overridden', metadata=JSON_SET(COALESCE(metadata,JSON_OBJECT()),'$.removedFromHire',TRUE) WHERE id=?", [taskId]);
      action='overridden';
    }
    await db.execute('INSERT INTO task_audit_log (task_id,action_type,actor_user_id,target_user_id,metadata) VALUES (?,?,?,?,?)',
      [id,action,actorId,userId,JSON.stringify(metadata)]);
    await db.commit(); return { taskId:id,changed:true };
  } catch (error) { await db.rollback(); throw error; } finally { db.release(); }
}
