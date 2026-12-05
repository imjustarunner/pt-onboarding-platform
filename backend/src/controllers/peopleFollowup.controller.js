import { peopleFollowup } from '../services/peopleFollowup.service.js';
const service=peopleFollowup();
const handle=method=>async(req,res,next)=>{
  try {
    const input={...req.body,actorUserId:req.user.id,agencyId:Number(req.query.agencyId),userId:Number(req.params.userId),
      draftId:req.params.draftId,companyId:req.plotlineCompanyId || req.plotlineHiringAgencyId || null};
    res.set('Cache-Control','private, no-store').json(await service[method](input));
  } catch(error){next(error);}
};
export const getPeopleFollowup=handle('load');
export const generatePeopleFollowup=handle('generate');
export const revisePeopleFollowup=handle('revise');
export const confirmPeopleFollowup=handle('confirm');
export const logPeopleFollowupContact=handle('logContact');
