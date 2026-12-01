import { loadHiringSetupLibrary, loadHiringSetupCollection } from '../services/hiringSetupLibrary.service.js';
const input=req=>({actorUserId:req.user.id,agencyId:Number(req.query.agencyId),companyId:req.plotlineCompanyId||req.plotlineHiringAgencyId||null,packageId:Number(req.params.packageId)});
export async function hiringSetupLibrary(req,res,next){
  try{res.set('Cache-Control','no-store').json(await loadHiringSetupLibrary(input(req)));}catch(error){next(error);}
}
export async function hiringSetupCollection(req,res,next){
  try{res.set('Cache-Control','no-store').json(await loadHiringSetupCollection(input(req)));}catch(error){next(error);}
}
