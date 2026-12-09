import { isEmploymentContract } from '../utils/contractSignatureFields.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import { authorizeHireEvidence } from '../services/hireAgreementEvidence.service.js';
import { getHireInvitations } from '../services/hiringCandidateStage.service.js';
import { journeyTasks } from '../services/hireJourney.service.js';
import { loadPortalPrehireExtras } from '../services/hirePortalExtras.service.js';
import { buildPortalWorkflow } from '../services/hirePortalWorkflow.service.js';
import { hireAccountModeForUser } from '../utils/hireAccountMode.js';
import { findHirePortalAgency } from './prehirePortal.controller.js';

export async function previewIssuedChecklist(req, res, next) {
  try {
    const userId = Number(req.params.userId), agencyId = Number(req.query.agencyId);
    await authorizeHireEvidence({ userId, agencyId, actorUserId: req.user.id, companyId: req.plotlineCompanyId || req.plotlineHiringAgencyId });
    const agency = await findHirePortalAgency(userId);
    if (Number(agency?.id) !== agencyId) return res.sendStatus(404);
    const user = await User.findById(userId);
    if (!['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING'].includes(user?.status)) {
      return res.status(409).json({ error: { message: 'There is no active employee portal for this record.' } });
    }
    const [tasks, [profiles], [journeys], [background], [visits], invitations, [training]] = await Promise.all([
      journeyTasks(userId, user.status, pool, agencyId),
      pool.execute('SELECT job_description_id FROM hiring_profiles WHERE candidate_user_id=?', [userId]),
      pool.execute('SELECT prehire_completed_at AS prehireCompletedAt,onboarding_completed_at AS onboardingCompletedAt FROM hire_journeys WHERE user_id=? AND agency_id=?', [userId,agencyId]),
      pool.execute('SELECT signed_at FROM hiring_background_check_authorizations WHERE user_id=? AND agency_id=?', [userId,agencyId]),
      pool.execute("SELECT MIN(created_at) AS firstOpen, MAX(created_at) AS lastOpen FROM user_activity_log WHERE agency_id=? AND user_id=? AND action_type='page_view' AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.surface'))='hire_portal_interaction'", [agencyId,userId]),
      getHireInvitations(userId,agencyId),
      pool.execute(`SELECT l.id,l.started_at,l.completed_at,SUM(t.seconds) AS seconds
        FROM company_document_learning l LEFT JOIN company_document_learning_time t ON t.learning_id=l.id
        WHERE l.agency_id=? AND l.user_id=? AND l.purpose='onboarding' GROUP BY l.id,l.started_at,l.completed_at`, [agencyId,userId])
    ]);
    const extras = await loadPortalPrehireExtras({ userId, agencyId, hiringProfile: profiles[0], readOnly: true });
    const phase = user.status === 'ONBOARDING' ? 'onboarding' : 'pre_hire';
    const workflow = await buildPortalWorkflow({ user, agencyId, tasks: tasks.filter(t => t.phase === phase),
      prehireTasks: tasks.filter(t => t.phase === 'pre_hire'), extras, journey: journeys[0] || {},
      backgroundCheck: { signed: !!background[0]?.signed_at }, hireAccountMode: hireAccountModeForUser(agency,user), progressOnly: true, staffChecklist: true });
    const items = workflow.steps[phase].map(step => {
      const learning = step.learningId && training.find(row => row.id === step.learningId);
      return { key: step.key, title: step.title, required: step.required !== false,
        status: step.staffOverride ? 'Staff exception' : step.staffDecision?.action === 'override_waive' ? 'Staff waived' : step.staffDecision?.action === 'mark_complete' ? 'Staff completed' : step.complete ? 'Completed' : step.submissionComplete ? 'Awaiting review' : step.kind === 'unavailable' ? 'Blocked' : step.task?.status === 'in_progress' || learning ? 'In progress' : 'Outstanding',
        ...(step.task?.taskType === 'document' && isEmploymentContract(step.task.metadata) ? { agreementTaskId:step.task.id } : {}),
        ...(step.staffOverride?.evidence?.documentId ? { agreementEvidenceId:step.staffOverride.evidence.documentId } : {}),
        documentTaskId: step.task?.taskType === 'document' ? step.task.id : null,
        moduleId: step.task?.taskType === 'training' ? step.task.referenceId : null,
        instructions: step.instructions || '', completedAt: step.task?.completedAt || learning?.completed_at || step.staffOverride?.at || step.staffDecision?.at || null,
        activeSeconds: learning && learning.seconds != null ? Number(learning.seconds) : null };
    });
    res.set('Cache-Control','private, no-store').json({ phase, items, progress:workflow.progress[phase],
      name:[user.first_name,user.last_name].filter(Boolean).join(' '), organization:agency.name, visits:visits[0],
      invitation:phase==='onboarding'?invitations.onboarding:invitations.prehire, expiresAt:user.passwordless_token_expires_at || null });
  } catch (error) { next(error); }
}

// The employee UI sends this only after a visible, focused portal receives user input.
export async function recordPortalInteraction(req,res,next) {
  try {
    const agency = await findHirePortalAgency(req.portalUser.id,req.hireAgencyId);
    if (!agency) return res.sendStatus(404);
    await pool.execute("INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES ('page_view',?,?,?)",
      [req.portalUser.id,agency.id,JSON.stringify({surface:'hire_portal_interaction',stage:req.portalUser.status})]);
    res.sendStatus(204);
  } catch (error) { next(error); }
}

export async function updateAssignedTraining(req,res,next) {
  try {
    const userId=Number(req.params.userId), agencyId=Number(req.query.agencyId);
    await authorizeHireEvidence({userId,agencyId,actorUserId:req.user.id,companyId:req.plotlineCompanyId || req.plotlineHiringAgencyId});
    const { changeHireTraining } = await import('../services/hireTrainingAssignment.service.js');
    const remove = req.method === 'DELETE';
    const result = await changeHireTraining({userId,agencyId,actorId:req.user.id,
      ...(remove ? {taskId:Number(req.params.taskId),reason:req.body?.reason} : {moduleId:Number(req.body?.moduleId)})});
    res.json(result);
  } catch(error) { next(error); }
}
