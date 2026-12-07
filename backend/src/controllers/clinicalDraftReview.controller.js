import {reviewClinicalDraft} from '../services/clinicalDraftReview.service.js';
import {logNoteAidChartEvent} from '../services/noteAidChartAudit.service.js';
export async function getClinicalDraftReview(req,res,next) {
  try {
    const draft=await reviewClinicalDraft({draftId:Number(req.params.draftId),user:req.user});
    await logNoteAidChartEvent(req,{agencyId:draft.agencyId,clientId:draft.clientId,action:'clinical_draft_reviewed',metadata:{draftId:draft.id,authorUserId:draft.authorUserId,readOnly:true}});
    res.set('Cache-Control','no-store').json({draft});
  } catch(error) {next(error);}
}
