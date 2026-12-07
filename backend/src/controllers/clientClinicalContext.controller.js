import {loadCurrentClinicalDiagnoses} from '../services/currentClinicalDiagnoses.service.js';
import { requireNarrivaClient } from '../services/narrivaAccess.service.js';
import { readClientClinicalContext, saveClientClinicalContext } from '../services/clientClinicalContext.service.js';
import { requireStaffCareEligibility } from '../services/staffCareEligibility.service.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';

export async function clientClinicalContext(req,res,next) {
  try {
    const agencyId = Number(req.query.agencyId || req.body.agencyId), clientId = Number(req.params.clientId);
    await requireNarrivaClient(req.user,agencyId,clientId);
    if (req.method === 'GET') {const context=await readClientClinicalContext({agencyId,clientId});const current=await loadCurrentClinicalDiagnoses({agencyId,clientId},{chartDiagnoses:context.diagnoses,chartContext:context});return res.set('Cache-Control','no-store').json({...context,diagnoses:current.diagnoses,diagnosisSource:current.source,diagnosisImportWarnings:current.excluded});}
    await requireStaffCareEligibility(req.user.id,agencyId);
    const result = await saveClientClinicalContext({agencyId,clientId,actorUserId:req.user.id,input:req.body});
    await logNoteAidChartEvent(req,{agencyId,clientId,action:'clinical_context_updated',metadata:{revision:result.revision,changedFields:['presentingProblem','diagnoses','medications'].filter(key=>Object.hasOwn(req.body,key))}});
    return res.set('Cache-Control','no-store').json(result);
  } catch (error) { next(error); }
}
