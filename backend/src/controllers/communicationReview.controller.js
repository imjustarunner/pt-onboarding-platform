import { resolveCommunicationReviewer } from '../services/communicationReviewerAccess.service.js';
import { runWithAgencyAccess } from '../utils/agencyAccessContext.js';
import { listCommunicationReview, reviewCommunication } from '../services/communicationReview.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';

export const requireCommunicationReviewer = async (req,res,next) => {
  try {
    const agencyId=Number(req.params.agencyId);
    if (!Number.isSafeInteger(agencyId) || agencyId < 1) return res.status(400).json({error:{message:'Invalid agency'}});
    const {principal,access}=await resolveCommunicationReviewer(req.user,agencyId);
    req.user=principal;
    return runWithAgencyAccess(agencyId,next,{userId:principal.id,access,enforceRole:true});
  } catch(e) {
    if ([401,403,404].includes(Number(e.status))) return res.status(403).json({error:{message:'Communication review requires support access in this agency.'}});
    next(e);
  }
};
export const listReview = async (req,res,next) => {
  try {
    const status=req.query.status || 'review';
    if (!['review','spam','resolved'].includes(status)) return res.status(400).json({error:{message:'Invalid review status'}});
    const beforeId=Number(req.query.beforeId) || null;
    const items=await listCommunicationReview(Number(req.params.agencyId),{status,beforeId});
    await logAuditEvent(req,{actionType:'communication_review_viewed',agencyId:Number(req.params.agencyId),metadata:{status,count:items.length}});
    res.json({items,nextBeforeId:items.length===100 ? items.at(-1).id : null});
  } catch(e) { next(e); }
};
export const updateReview = async (req,res,next) => {
  try {
    const action=req.body?.action;
    if (!['block','restore','resolve'].includes(action)) return res.status(400).json({error:{message:'Invalid review action'}});
    const result=await reviewCommunication({agencyId:Number(req.params.agencyId),id:Number(req.params.id),action,userId:req.user.id});
    await logAuditEvent(req,{actionType:'communication_review_updated',agencyId:Number(req.params.agencyId),metadata:{id:result.id,action}});
    res.json(result);
  } catch(e) { next(e); }
};
