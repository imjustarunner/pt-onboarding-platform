import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import {clientAccess} from '../services/safetyPlans/access.js';
import {listAssignedCareProviders,assignProviderTreatmentPlan} from '../services/providerTreatmentPlan.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import {logNoteAidChartEvent} from '../services/noteAidChartAudit.service.js';
async function scope(req){
 const agencyId=Number(req.query.agencyId||req.body?.agencyId),clientId=Number(req.params.clientId);
 await ClinicalEligibilityService.ensureAgencyAccess({reqUser:req.user,agencyId});
 const client=await clientAccess(req.user,clientId);
 if(Number(client.agency_id)!==agencyId)throw Object.assign(new Error('Client not available in this agency.'),{status:403});
 return {agencyId,clientId};
}
export async function providerPlanOptions(req,res,next){try{
 const context=await scope(req),providers=await listAssignedCareProviders(context);
 const [assignments]=await clinicalPool.execute('SELECT * FROM clinical_provider_treatment_plan_assignments WHERE agency_id=? AND client_id=? AND effective_to IS NULL ORDER BY id',[context.agencyId,context.clientId]);
 res.json({providers,assignments});
}catch(error){next(error);}}
export async function assignProviderPlan(req,res,next){try{
 const context=await scope(req),providerUserId=Number(req.body.providerUserId);
 if(!['admin','super_admin'].includes(req.user.role)&&providerUserId!==Number(req.user.id))throw Object.assign(new Error('Providers can select their own documentation plan. Agency clinical administrators can manage other assigned providers.'),{status:403});
 const result=await assignProviderTreatmentPlan({...context,providerUserId,planId:req.body.planId===null?null:Number(req.body.planId),actorUserId:req.user.id});
 await logNoteAidChartEvent(req,{...context,action:'treatment_plan_provider_assigned',metadata:{providerUserId,planId:result.planId}});
 res.json(result);
}catch(error){next(error);}}
