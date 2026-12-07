import {reviewedIntakeRequest} from './reviewedIntakeScope.service.js';
import { randomUUID } from 'node:crypto';
import { appendSecurityEvidence } from './securityEvidence.service.js';
import { isDeepStrictEqual } from 'node:util';
import { readIntakeAmendments } from './intakeSectionAmendment.service.js';
import { intakeDraftDatabase, withIntakeDraftMutationLock } from './intakeDraftMutationLock.service.js';
import { intakeDraftChartSummary, intakeDraftContext, isImportedIntake } from './intakeDraftReview.service.js';
import { clientPrimaryCoverage } from './clientPrimaryCoverage.service.js';
import { proposeImportedIntakeRepair } from './importedIntakeDiagnosisRepair.service.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';

const error = (status,message) => Object.assign(new Error(message),{status});

// Imported timeline rows are nonbillable. Claims link to clinical sessions/notes,
// not intake draft IDs. Expose direct source-document references for review without
// making a claim association from a matching patient, date or procedure.
function sourceImpact(row) {
  return {
    intakeFinalized: row.status === 'final' || Boolean(row.finalized_at),
    hasTreatmentPlanReference: Boolean(row.treatment_plan_id),
    hasIntakeSubmissionReference: Boolean(row.intake_submission_id),
    submittedClaimAssociation: 'no_direct_intake_draft_link'
  };
}

// Both authenticated callers validate the immutable worklist proof and actor scope before entry.
export function executeReviewedIntake({agencyId,clientId,draftId,source,apply,sourceHash,actor,requestId}) {
  return withIntakeDraftMutationLock(draftId,async () => {
    const db=intakeDraftDatabase();
    await db.beginTransaction();
    try {
      const [[row]]=await db.execute('SELECT * FROM client_intake_note_drafts WHERE id=? AND client_id=? AND agency_id=? FOR UPDATE',[draftId,clientId,agencyId]);
      if (!row) throw error(404,'Intake not found in this chart.');
      const context=intakeDraftContext(row);
      const imported=isImportedIntake(context) && !context.removedImport;
      const date=intakeDraftChartSummary(row).date_of_service;
      const coverage=date && imported ? await clientPrimaryCoverage({clientId,agencyId,dateOfService:date,forImportCorrection:true}) : {};
      let plan=proposeImportedIntakeRepair({row,source,date,program:coverage.program,payerLabel:coverage.payerLabel,imported});
      if (plan.disposition === 'signed_amendment_required') {
        const ledger=await readIntakeAmendments({agencyId,clientId,intakeDraftId:draftId,source:row});
        if (ledger.amendments.some(a=>!a.approved_at || a.changes?.some(c=>c.key==='__diagnoses'))) {
          plan={disposition:'review',reason:'existing_diagnosis_or_pending_amendment'};
        } else plan.amendmentSourceHash=ledger.sourceHash;
      }
      if (!apply) {
        const {replacement,...preview}=plan;
        await db.commit();
        return {...preview, downstream:sourceImpact(row)};
      }
      if (plan.disposition !== 'draft_correction' || plan.sourceHash !== sourceHash) throw error(409,'The reviewed draft or its supporting evidence changed. Refresh the preview.');
      const reason = plan.requiresClinicalReview
        ? 'Removed demonstrated administrative import entries. No documented diagnosis remains. Clinical review is required.'
        : 'Removed administrative import entries and preserved the documented diagnoses in source order.';
      const nextStatus = plan.requiresClinicalReview ? 'diagnosis_pending' : row.status;
      // The workload removes import errors without attesting to the survivors.
      const nextAction = plan.requiresClinicalReview ? null : actor.kind === 'application_user' ? 'updated' : row.diagnosis_action;
      const after=JSON.stringify(plan.replacement);
      const receipt = {agencyId,clientId,draftId,actor,sourceHash,reason,ownerRequest:reviewedIntakeRequest,
        before:row.confirmed_dx_json,after,priorAction:row.diagnosis_action,priorStatus:row.status,resultStatus:nextStatus,resultAction:nextAction,
        requiresClinicalReview:plan.requiresClinicalReview};
      const beforeAfterEncrypted = maybeEncryptNotePayload(JSON.stringify(receipt));
      const [audit]=await db.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata)
        VALUES ('imported_diagnosis_repair',?,?,?)`,[actor.userId,agencyId,JSON.stringify({clientId,draftId,reason,actor,
          requiresClinicalReview:plan.requiresClinicalReview,ownerRequest:reviewedIntakeRequest,sourceHash,beforeAfterEncrypted})]);
      // The existing append-only evidence table retains the exact encrypted correction,
      // including truthful attribution, even if the activity-log projection changes.
      const evidenceId=await appendSecurityEvidence({requestId:requestId || randomUUID(),phase:'correction',
        userId:actor.userId,email:actor.email,role:actor.kind,method:'POST',route:'reviewed-intake-correction',
        clientIp:null,peerIp:null,ipSource:'application',action:'imported_diagnosis_repair',outcome:'corrected',
        details:{auditId:audit.insertId,sourceHash,beforeAfterEncrypted}},db,{mirror:false});
      // Clinical confirmations require an application user. The machine event above
      // records the verified workload principal and never claims a clinician confirmed a diagnosis.
      if (actor.kind === 'application_user') await db.execute(`INSERT INTO client_diagnosis_confirmations (agency_id,client_id,draft_id,action,suggested_dx_json,confirmed_dx_json,comment,actor_user_id)
        VALUES (?,?,?,'updated',?,?,?,?)`,[agencyId,clientId,draftId,row.suggested_dx_json || '{}',after,reason,actor.userId]);
      const [changed]=await db.execute(`UPDATE client_intake_note_drafts SET confirmed_dx_json=?,diagnosis_action=?,status=?
        WHERE id=? AND client_id=? AND agency_id=? AND status=?`,[after,nextAction,nextStatus,draftId,clientId,agencyId,row.status]);
      if (changed.affectedRows !== 1) throw error(409,'The imported draft changed during correction.');
      const [[saved]]=await db.execute('SELECT confirmed_dx_json FROM client_intake_note_drafts WHERE id=? AND agency_id=? AND client_id=?',[draftId,agencyId,clientId]);
      if (!saved) throw error(409,'The saved diagnosis list could not be read back.');
      // MySQL JSON columns can reorder object keys. Compare parsed values, including array order.
      if (!isDeepStrictEqual(typeof saved.confirmed_dx_json === 'string' ? JSON.parse(saved.confirmed_dx_json) : saved.confirmed_dx_json,plan.replacement)) throw error(409,'The saved diagnosis list differed from the reviewed correction.');
      await db.commit();
      return {disposition:'draft_corrected',auditId:audit.insertId,evidenceId,sourceHash:plan.sourceHash,requiresClinicalReview:plan.requiresClinicalReview};
    } catch (failure) { await db.rollback(); throw failure; }
  });
}

// Independent post-commit verification can also recover a receipt after a lost
// response. A changed record stays visible as a mismatch and is never replayed.
export async function verifyReviewedIntake({agencyId,clientId,draftId,sourceHash,actor}) {
  return withIntakeDraftMutationLock(draftId,async()=>{
    const db=intakeDraftDatabase();
    const [matches]=await db.execute(`SELECT e.event_id,e.details,d.confirmed_dx_json,d.status,d.diagnosis_action,
      d.treatment_plan_id,d.intake_submission_id,d.finalized_at
      FROM security_evidence e JOIN client_intake_note_drafts d ON d.agency_id=? AND d.client_id=? AND d.id=?
      WHERE e.action='imported_diagnosis_repair' AND e.user_id IS NULL AND e.actor_role='google_service_account'
       AND e.actor_email=? AND e.details->>'$.sourceHash'=? LIMIT 2`,[agencyId,clientId,draftId,actor.email,sourceHash]);
    if (matches.length !== 1) return {disposition:'unverified_receipt'};
    const row=matches[0];
    const details=typeof row.details==='string'?JSON.parse(row.details):row.details;
    const receipt=JSON.parse(maybeDecryptNotePayload(details.beforeAfterEncrypted));
    if(receipt.agencyId!==agencyId || receipt.clientId!==clientId || receipt.draftId!==draftId
      || receipt.sourceHash!==sourceHash || !isDeepStrictEqual(receipt.actor,actor)) return {disposition:'unverified_receipt'};
    const actual=typeof row.confirmed_dx_json==='string'?JSON.parse(row.confirmed_dx_json):row.confirmed_dx_json;
    if (row.status!==receipt.resultStatus || row.diagnosis_action!==receipt.resultAction || !isDeepStrictEqual(actual,JSON.parse(receipt.after))) {
      return {disposition:'record_changed_after_correction',auditId:details.auditId,evidenceId:row.event_id};
    }
    return {disposition:'persisted',auditId:details.auditId,evidenceId:row.event_id,sourceHash,requiresClinicalReview:receipt.requiresClinicalReview===true,downstream:sourceImpact(row)};
  });
}
