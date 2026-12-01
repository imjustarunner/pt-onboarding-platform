import {loadHiringWorkspace,loadHiringTimeline} from '../services/hiringWorkspace.service.js';
export async function hiringWorkspace(req,res,next){
  try {res.set('Cache-Control','private, no-store');res.json(await loadHiringWorkspace({userId:req.user.id,query:req.query,companyId:req.plotlineCompanyId}));}
  catch(error){next(error);}
}
export async function hiringTimeline(req,res,next){
  try {
    if(req.plotlineCompanyId&&Number(req.plotlineCompanyId)!==Number(req.query.agencyId))throw Object.assign(new Error('Choose the current company.'),{status:403});
    res.set('Cache-Control','private, no-store');res.json(await loadHiringTimeline({userId:req.user.id,candidateUserId:req.params.userId,agencyId:req.query.agencyId}));
  }catch(error){next(error);}
}
