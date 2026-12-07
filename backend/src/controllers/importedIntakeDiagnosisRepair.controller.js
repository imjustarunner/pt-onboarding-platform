import {isReviewedIntake,reviewedIntakeRequest} from '../services/reviewedIntakeScope.service.js';
import { isDeepStrictEqual } from 'node:util';
import { requireNarrivaClient } from '../services/narrivaAccess.service.js';
import { clientAccess } from '../services/safetyPlans/access.js';
import { readIntakeAmendments } from '../services/intakeSectionAmendment.service.js';
import { intakeDraftDatabase, withIntakeDraftMutationLock } from '../services/intakeDraftMutationLock.service.js';
import { intakeDraftChartSummary, intakeDraftContext, isImportedIntake } from '../services/intakeDraftReview.service.js';
import { clientPrimaryCoverage } from '../services/clientPrimaryCoverage.service.js';
import { proposeImportedIntakeRepair } from '../services/importedIntakeDiagnosisRepair.service.js';
import { maybeEncryptNotePayload } from '../services/clinicalNoteCrypto.service.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';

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
    const result=await withIntakeDraftMutationLock(draftId,async () => {
      const db=intakeDraftDatabase();
      await db.beginTransaction();
      try {
        const [[row]]=await db.execute('SELECT * FROM client_intake_note_drafts WHERE id=? AND client_id=? AND agency_id=? FOR UPDATE',[draftId,clientId,agencyId]);
        if (!row) throw error(404,'Intake not found in this chart.');
        const context=intakeDraftContext(row);
        const imported=isImportedIntake(context) && !context.removedImport;
        const date=intakeDraftChartSummary(row).date_of_service;
        const program=date && imported ? (await clientPrimaryCoverage({clientId,agencyId,dateOfService:date})).program : null;
        let plan=proposeImportedIntakeRepair({row,source,date,program,imported});
        if (plan.disposition === 'signed_amendment_required') {
          const ledger=await readIntakeAmendments({agencyId,clientId,intakeDraftId:draftId,source:row});
          if (ledger.amendments.some(a=>!a.approved_at || a.changes?.some(c=>c.key==='__diagnoses'))) {
            plan={disposition:'review',reason:'existing_diagnosis_or_pending_amendment'};
          } else plan.amendmentSourceHash=ledger.sourceHash;
        }
        if (!apply) {
          const {replacement,...preview}=plan;
          await db.commit();
          return preview;
        }
        if (plan.disposition !== 'draft_correction' || plan.sourceHash !== req.body.sourceHash) throw error(409,'The reviewed draft or its supporting evidence changed. Refresh the preview.');
        const reason='Administrative payer or intake service information was imported as a diagnosis. The first surviving documented diagnosis is primary.';
        const after=JSON.stringify(plan.replacement);
        const [audit]=await db.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata)
          VALUES ('imported_diagnosis_repair',?,?,?)`,[req.user.id,agencyId,JSON.stringify({clientId,draftId,reason,ownerRequest:reviewedIntakeRequest,sourceHash:plan.sourceHash,
            beforeAfterEncrypted:maybeEncryptNotePayload(JSON.stringify({before:row.confirmed_dx_json,after,priorAction:row.diagnosis_action}))})]);
        await db.execute(`INSERT INTO client_diagnosis_confirmations (agency_id,client_id,draft_id,action,suggested_dx_json,confirmed_dx_json,comment,actor_user_id)
          VALUES (?,?,?,'updated',?,?,?,?)`,[agencyId,clientId,draftId,row.suggested_dx_json || '{}',after,reason,req.user.id]);
        const [changed]=await db.execute(`UPDATE client_intake_note_drafts SET confirmed_dx_json=?,diagnosis_action='updated'
          WHERE id=? AND client_id=? AND agency_id=? AND status=?`,[after,draftId,clientId,agencyId,row.status]);
        if (changed.affectedRows !== 1) throw error(409,'The imported draft changed during correction.');
        const [[saved]]=await db.execute('SELECT confirmed_dx_json FROM client_intake_note_drafts WHERE id=? AND agency_id=? AND client_id=?',[draftId,agencyId,clientId]);
        if (!saved) throw error(409,'The saved diagnosis list could not be read back.');
        // MySQL JSON columns can reorder object keys. Compare parsed values, including array order.
        if (!isDeepStrictEqual(typeof saved.confirmed_dx_json === 'string' ? JSON.parse(saved.confirmed_dx_json) : saved.confirmed_dx_json,plan.replacement)) throw error(409,'The saved diagnosis list differed from the reviewed correction.');
        await db.commit();
        return {disposition:'draft_corrected',auditId:audit.insertId,sourceHash:plan.sourceHash};
      } catch (failure) { await db.rollback(); throw failure; }
    });
    if (!apply) await logNoteAidChartEvent(req,{clientId,agencyId,action:'imported_diagnosis_repair_preview',metadata:{draftId,source,disposition:result.disposition}});
    res.set('Cache-Control','no-store').json(result);
  } catch (failure) { next(failure); }
}
