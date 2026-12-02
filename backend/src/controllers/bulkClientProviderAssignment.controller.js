import {previewBulkClientProviderAssignment,applyBulkClientProviderAssignment} from '../services/bulkClientProviderAssignment.service.js';
import {logAuditEvent} from '../services/auditEvent.service.js';
export const previewBulkProviders=async(req,res,next)=>{try{res.set('Cache-Control','no-store').json(await previewBulkClientProviderAssignment(req.user,req.body));}catch(error){next(error);}};
export const applyBulkProviders=async(req,res,next)=>{try{
  const result=await applyBulkClientProviderAssignment(req.user,req.body);
  await logAuditEvent(req,{actionType:'bulk_client_provider_assignment',agencyId:Number(req.body.agencyId),metadata:{providerId:Number(req.body.providerId),updated:result.updated,unchanged:result.unchanged,failed:result.failed}});
  res.set('Cache-Control','no-store').json(result);
}catch(error){next(error);}};
