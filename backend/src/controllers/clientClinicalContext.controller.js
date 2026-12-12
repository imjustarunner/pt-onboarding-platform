import { loadClientDiagnosesWithReviews } from '../services/clinicalDiagnosisPolicy.service.js';
import {loadCurrentClinicalDiagnoses} from '../services/currentClinicalDiagnoses.service.js';
import { diagnosisHistoryAuthors } from '../services/diagnosisHistoryAuthors.service.js';
import { requireNarrivaClient } from '../services/narrivaAccess.service.js';
import { readClientClinicalContext, saveClientClinicalContext } from '../services/clientClinicalContext.service.js';
import { diagnosisFingerprint, diagnosisSetHistory } from "../services/clinicalDiagnosisSets.service.js";
import { readStaffCareEligibility, requireStaffCareEligibility } from '../services/staffCareEligibility.service.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';

export async function clientClinicalContext(req,res,next) {
  try {
    const agencyId = Number(req.query.agencyId || req.body.agencyId), clientId = Number(req.params.clientId);
    await requireNarrivaClient(req.user,agencyId,clientId);
    if (req.method === 'GET') {
      const scope = { agencyId, clientId };
      const context = await readClientClinicalContext(scope);
      const current = await loadCurrentClinicalDiagnoses(scope, {chartDiagnoses:context.diagnoses, chartContext:context});
      const baseFingerprint = diagnosisFingerprint(current.diagnoses);
      if (current.diagnoses.some(row=>/^F43\.2/.test(row.icd10_code))) {
        const withReviews = await loadClientDiagnosesWithReviews(scope,undefined,{current});
        current.diagnoses = current.diagnoses.map((row,i)=>({...row,stressorEventMonth:row.stressor_event_month || row.stressorEventMonth || withReviews[i].review?.stressor_event_month || null}));
      }
      const history = {};
      if (req.query.diagnosisHistory === '1') {
        history.diagnosisSets = await diagnosisSetHistory(scope);
        history.authors = await diagnosisHistoryAuthors(agencyId, [...history.diagnosisSets, current.source || {}]);
        history.canSetCurrent = (await readStaffCareEligibility(req.user.id, agencyId)).canProvideCare;
      }
      return res.set('Cache-Control','no-store').json({...context, diagnoses:current.diagnoses,
        baseFingerprint, diagnosisSource:current.source, diagnosisImportWarnings:current.excluded, ...history});
    }
    await requireStaffCareEligibility(req.user.id,agencyId);
    const result = await saveClientClinicalContext({agencyId,clientId,actorUserId:req.user.id,input:req.body});
    await logNoteAidChartEvent(req,{agencyId,clientId,action:'clinical_context_updated',metadata:{revision:result.revision,changedFields:['presentingProblem','diagnoses','medications','diagnosisSetKey'].filter(key=>Object.hasOwn(req.body,key))}});
    return res.set('Cache-Control','no-store').json(result);
  } catch (error) { next(error); }
}
