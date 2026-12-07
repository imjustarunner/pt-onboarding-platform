import {isReviewedIntake} from '../services/reviewedIntakeScope.service.js';
import {requireNarrivaClient} from '../services/narrivaAccess.service.js';
import {clientAccess} from '../services/safetyPlans/access.js';
import {executeReviewedIntake} from '../services/reviewedIntakeRepairExecution.service.js';
import {logNoteAidChartEvent} from '../services/noteAidChartAudit.service.js';

const error = (status,message) => Object.assign(new Error(message),{status});
const id = value => Number.isSafeInteger(Number(value)) && Number(value)>0 ? Number(value) : null;

export async function importedIntakeDiagnosisRepair(req,res,next) {
  try {
    const agencyId=id(req.body?.agencyId), clientId=id(req.params.id), draftId=id(req.params.draftId);
    const source=req.body?.source, apply=req.body?.apply === true;
    if (!agencyId || !clientId || !draftId || !['suggested','confirmed'].includes(source)) throw error(400,'Choose a chart, imported intake and diagnosis list.');
    if (!isReviewedIntake({agencyId,clientId,draftId,source,proof:req.body?.reviewProof})) throw error(403,'This source list is outside the reviewed correction worklist.');
    await requireNarrivaClient(req.user,agencyId,clientId);
    const chart=await clientAccess(req.user,clientId,{write:apply});
    if (Number(chart.agency_id)!==agencyId) throw error(403,'This chart belongs to a different agency.');
    if (apply && (source !== 'confirmed' || !/^[a-f0-9]{64}$/.test(req.body.sourceHash || ''))) throw error(400,'Preview the confirmed diagnosis change before applying it.');
    const result=await executeReviewedIntake({agencyId,clientId,draftId,source,apply,sourceHash:req.body?.sourceHash,requestId:req.evidenceContext?.requestId,actor:{kind:'application_user',userId:req.user.id}});
    if (!apply) await logNoteAidChartEvent(req,{clientId,agencyId,action:'imported_diagnosis_repair_preview',metadata:{draftId,source,disposition:result.disposition}});
    res.set('Cache-Control','no-store').json(result);
  } catch (failure) { next(failure); }
}
