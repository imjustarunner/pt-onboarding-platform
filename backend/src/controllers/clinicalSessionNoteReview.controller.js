import { reviewClinicalSessionNote } from '../services/clinicalSessionNoteReview.service.js';
import { logClientAccess } from '../services/clientAccessLog.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
export async function clinicalSessionNoteReview(req,res,next){
  try{
    const result=await reviewClinicalSessionNote({actor:req.user,sessionId:Number(req.params.sessionId),agencyId:Number(req.query.agencyId)});
    await logClientAccess(req,result.clientId,'clinical_session_note_reviewed');
    await logAuditEvent(req,{actionType:'clinical_session_note_reviewed',agencyId:result.agencyId,targetType:'clinical_session',targetId:result.sessionId,
      metadata:{assignedProviderUserId:result.providerUserId,relationship:result.relationship,readOnly:result.readOnly,noteId:result.note?.id || null,draftId:result.draft?.id || null}});
    res.set('Cache-Control','private, no-store').json(result);
  }catch(error){next(error);}
}
