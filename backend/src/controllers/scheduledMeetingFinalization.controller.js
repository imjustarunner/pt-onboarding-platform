import { listInPersonFinalizations, scheduledFinalizationContext, finalizeScheduledMeeting } from '../services/scheduledMeetingFinalization.service.js';
const handle=fn=>async(req,res,next)=>{
  try {
    res.set('Cache-Control','no-store');
    if(req.teamMeetingInvitationAccess || (req.actorUser?.id && Number(req.actorUser.id)!==Number(req.user.id))) return res.status(403).json({error:{message:'Sign in to your own account to confirm meeting attendance.'}});
    res.json(await fn(req));
  }catch(error){next(error);}
};
export const listPendingInPersonMeetings=handle(async req=>({meetings:await listInPersonFinalizations(Number(req.user.id))}));
export const getInPersonFinalization=handle(async req=>(await scheduledFinalizationContext(Number(req.params.eventId),Number(req.user.id))).public);
export const previewInPersonFinalization=handle(req=>finalizeScheduledMeeting(Number(req.params.eventId),Number(req.user.id),req.body,{preview:true}));
export const saveInPersonFinalization=handle(req=>finalizeScheduledMeeting(Number(req.params.eventId),Number(req.user.id),req.body));
