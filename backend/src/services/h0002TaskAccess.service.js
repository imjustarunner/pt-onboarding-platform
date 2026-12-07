import pool from '../config/database.js';
import ClinicalEligibilityService from './clinicalEligibility.service.js';
import TaskAuditLog from '../models/TaskAuditLog.model.js';
import { clientPrimaryCoverage } from './clientPrimaryCoverage.service.js';
import { prepareH0002ScreeningTask, screeningDate, screeningReviewContext, loadScreeningSource } from './h0002ScreeningWorkflow.service.js';
import { closeUnperformedScreening } from './h0002ScreeningDisposition.service.js';

const json=value=>typeof value==='string'?JSON.parse(value || '{}'):value || {};
const fail=(status,message)=>Object.assign(new Error(message),{status});
const preparationMessages={workflow_disabled:'H0002 screening preparation is not enabled for this agency. Ask the workspace administrator to enable its screening workflow.',provider_not_configured:'This task is assigned to a provider who is not configured as the agency’s H0002 reviewer. Ask the workspace administrator to correct the reviewer assignment.',coverage_not_medicaid:'This H0002 workflow is Medicaid only. Confirm Medicaid coverage in Insurance, or close this task without screening.',outside_cutoff_or_completed:'This task is closed or its submission falls outside the configured screening start date.',roi_only:'This submission is a Release of Information. Close the intake review task without screening.'};

export function createH0002TaskAccess({db=pool,agencyAccess=ClinicalEligibilityService.ensureAgencyAccess.bind(ClinicalEligibilityService),coverage=clientPrimaryCoverage,prepare=prepareH0002ScreeningTask,review=screeningReviewContext,source=loadScreeningSource,close=closeUnperformedScreening,audit=TaskAuditLog.logAction.bind(TaskAuditLog)}={}) {
  async function assignedTask(taskId,user) {
    const [[task]]=await db.execute('SELECT id,source_ref_type,assigned_to_user_id,assigned_to_agency_id,status,metadata FROM tasks WHERE id=?',[Number(taskId)]);
    if(!task || task.source_ref_type!=='school_intake_review') throw fail(404,'School intake review task not found.');
    if(Number(task.assigned_to_user_id)!==Number(user.id)) throw fail(403,'Only the assigned screening clinician can open or close this review.');
    await agencyAccess({reqUser:user,agencyId:Number(task.assigned_to_agency_id),requireClinicalService:true});
    return task;
  }
  async function open({taskId,user}) {
    const task=await assignedTask(taskId,user);
    if(!['pending','in_progress'].includes(task.status)) throw fail(409,'This task is already closed. Refresh My Work to see current items.');
    const result=await prepare(task.id,{actorUserId:Number(user.id)});
    if(!result.prepared) throw fail(409,preparationMessages[result.reason] || 'This task cannot be prepared for H0002 review. Review its source and workflow setup.');
    await review({sessionId:result.sessionId,user});
    await audit({taskId:task.id,actionType:'updated',actorUserId:Number(user.id),metadata:{action:'h0002_review_opened',clinicalSessionId:result.sessionId}});
    return {...result,agencyId:Number(task.assigned_to_agency_id)};
  }
  async function closeTask({taskId,user,reason}) {
    const connection=await db.getConnection();
    let acquired=false;
    try {
      const [[lock]]=await connection.execute('SELECT GET_LOCK(?,5) AS acquired',[`h0002:task:${Number(taskId)}`]);
      acquired=Number(lock.acquired)===1;
      if(!acquired) throw fail(409,'The task is being prepared or closed. Please retry.');
      const task=await assignedTask(taskId,user), meta=json(task.metadata);
      if(!['pending','in_progress'].includes(task.status)) throw fail(409,'This task is already closed.');
      const current=await source(task.id);
      if(meta.clinicalSessionId) return close({sessionId:Number(meta.clinicalSessionId),user,reason,sourceHash:current.sourceHash});
      const payer=await coverage({clientId:current.client.id,agencyId:Number(task.assigned_to_agency_id),dateOfService:screeningDate()});
      const allowed=reason==='medicaid_not_confirmed'? !payer.medicaid : reason==='roi_only'?current.roiOnly : reason==='incomplete_source'?current.psc?.complete===false:false;
      if(!allowed) throw fail(409,'This reason does not match the source. An eligible, complete Medicaid screening must be reviewed.');
      const disposition={reason,actorUserId:Number(user.id),at:new Date().toISOString(),sourceHash:current.sourceHash};
      try {
        await connection.beginTransaction();
        const [changed]=await connection.execute("UPDATE tasks SET status='completed',completed_at=COALESCE(completed_at,NOW()),metadata=JSON_SET(COALESCE(metadata,JSON_OBJECT()),'$.screeningDisposition',CAST(? AS JSON)) WHERE id=? AND assigned_to_user_id=? AND status IN ('pending','in_progress') AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.clinicalSessionId')),'') IN ('','null','0')",[JSON.stringify(disposition),task.id,user.id]);
        if(changed.affectedRows!==1) throw fail(409,'This task changed. Reopen it before closing.');
        await connection.execute("UPDATE note_aid_work_queue_items SET status='completed',completed_at=COALESCE(completed_at,NOW()) WHERE user_id=? AND client_key=?",[user.id,`h0002_task_${task.id}`]);
        await connection.commit();
      } catch(error) { await connection.rollback();throw error; }
      return {ok:true,disposition:reason};
    } finally {try{if(acquired)await connection.execute('SELECT RELEASE_LOCK(?)',[`h0002:task:${Number(taskId)}`]);}finally{connection.release();}}
  }
  async function pending(user,{agencyId=null}={}) {
    const [tasks]=await db.execute(`SELECT t.id,t.assigned_to_agency_id,t.metadata,a.feature_flags FROM tasks t JOIN agencies a ON a.id=t.assigned_to_agency_id
      LEFT JOIN note_aid_work_queue_items q ON q.user_id=t.assigned_to_user_id AND q.client_key=CONCAT('h0002_task_',t.id)
      WHERE t.assigned_to_user_id=? AND t.source_ref_type='school_intake_review' AND t.status IN ('pending','in_progress')
        AND JSON_UNQUOTE(JSON_EXTRACT(t.metadata,'$.insuranceCategory'))='medicaid' AND q.id IS NULL
        ${agencyId?'AND t.assigned_to_agency_id=?':''} ORDER BY t.id LIMIT 500`,agencyId?[user.id,agencyId]:[user.id]);
    const items=[], access=new Map(), payerCache=new Map();
    for(const task of tasks) {
      const agency=Number(task.assigned_to_agency_id), meta=json(task.metadata), config=json(task.feature_flags).h0002ScreeningWorkflow;
      if(meta.insuranceCategory!=='medicaid' || !meta.submittedAt || !Number.isFinite(Date.parse(meta.submittedAt)) || (config?.submittedFrom && screeningDate(new Date(meta.submittedAt))<config.submittedFrom)) continue;
      if(!access.has(agency)) {try{await agencyAccess({reqUser:user,agencyId:agency,requireClinicalService:true});access.set(agency,true);}catch(error){if(error.status!==403)throw error;access.set(agency,false);}}
      if(!access.get(agency) || !Number(meta.clientId)) continue;
      const key=`${agency}:${meta.clientId}`;
      if(!payerCache.has(key)) payerCache.set(key,await coverage({clientId:Number(meta.clientId),agencyId:agency,dateOfService:screeningDate()}));
      if(!payerCache.get(key).medicaid) continue;
      items.push({id:`h0002_task_${task.id}`,clientKey:`h0002_task_${task.id}`,taskId:Number(task.id),agencyId:agency,clientId:Number(meta.clientId),clientName:meta.h0002Code || 'Medicaid screening',serviceCode:'H0002',noteKind:'h0002_screening',status:'not_started',docStatus:'not_started',action:'Open the Medicaid screening review, confirm the source and determination, then sign and send for cosignature.'});
    }
    return items;
  }
  return {open,closeTask,pending};
}
export const h0002TaskAccess=createH0002TaskAccess();
