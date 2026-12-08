import { getIntakeSectionAmendments,signIntakeSectionAmendment,approveIntakeSectionAmendment } from '../services/intakeSectionAmendment.service.js';
import Client from '../models/Client.model.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';
import Task from '../models/Task.model.js';
import clinicalPool from '../config/clinicalDatabase.js';
import pool from '../config/database.js';

export async function intakeSectionAmendments(req,res,next) {
 try{
  const clientId=Number(req.params.id),intakeDraftId=Number(req.params.draftId);
  const client=await Client.findById(clientId);
  const scope={clientId,intakeDraftId,agencyId:Number(client?.agency_id)};
  if(req.method==='GET')return res.set('Cache-Control','no-store').json(await getIntakeSectionAmendments(req.user,scope));
  const result=req.params.amendmentId
   ? await approveIntakeSectionAmendment(req.user,scope,{...req.body,amendmentId:Number(req.params.amendmentId)})
   : await signIntakeSectionAmendment(req.user,scope,req.body);
  await recordIntakeAmendmentOutcome(req,scope,result);
  return res.set('Cache-Control','no-store').json(result);
 }catch(error){next(error);}
}

export async function recordIntakeAmendmentOutcome(req,scope,result) {
 const {intakeDraftId}=scope;
  await logNoteAidChartEvent(req,{...scope,action:result.approved?'intake_section_amendment_approved':'intake_section_amendment_signed',metadata:{intakeDraftId,amendmentId:result.amendmentId,contentHash:result.contentHash || req.body?.contentHash}});
  if(result.awaitingSupervisor){
   const [[amendment]]=await clinicalPool.execute('SELECT supervisor_user_id FROM clinical_intake_amendments WHERE id=?',[result.amendmentId]);
   try{await Task.create({taskType:'custom',title:'Review intake section amendment',description:'Review the changed intake sections and sign the amendment in the client record.',
    assignedToUserId:amendment.supervisor_user_id,assignedToAgencyId:scope.agencyId,assignedByUserId:null,
    sourceRefType:'intake_section_amendment',sourceRefId:String(result.amendmentId),isRequired:true,
    metadata:{...scope,amendmentId:result.amendmentId}});}catch(error){if(error.code!=='ER_DUP_ENTRY')result.reviewTaskPending=true;}
  }
  if(result.approved){
   try{await pool.execute("UPDATE tasks SET status='completed',completed_at=COALESCE(completed_at,CURRENT_TIMESTAMP) WHERE source_ref_type='intake_section_amendment' AND source_ref_id=? AND assigned_to_agency_id=?",[String(result.amendmentId),scope.agencyId]);}
   catch{result.reviewTaskPending=true;}
  }
}
