import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import { isInitialClaimForBatch, selectedClaimIds } from '../services/claimBatchPolicy.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { submitClaimToClaimMd } from './medicalBilling.controller.js';
import { prepareClaimReview } from './claimMdWorkflow.controller.js';
import { claimMdConnectionMeta } from '../services/claimMdConnection.service.js';

function captureResponse() {
  const captured = { statusCode: 200, body: null };
  const res = {
    status(code) { captured.statusCode = code; return res; },
    json(body) { captured.body = body; return res; }
  };
  return { res, captured };
}

export async function submitReadyClaimSet(req, res, next) {
  try {
    const agencyId = Number(req.body?.agencyId || 0);
    if (!Number.isSafeInteger(agencyId) || agencyId < 1 || req.body?.approved !== true) {
      return res.status(400).json({ error: { message: 'Choose an agency and explicitly approve the selected initial submissions.' } });
    }
    const requested = selectedClaimIds(req.body.claimIds);
    await ClinicalEligibilityService.ensureAgencyAccess({reqUser:req.user,agencyId});
    const connection = await claimMdConnectionMeta(agencyId);
    if (!connection.practiceSubmission && !(connection.configured && ['test','live'].includes(connection.mode))) {
      return res.status(409).json({error:{message:'Claim.MD transmission is unavailable for this agency.'}});
    }
    if (connection.mode !== req.body.accountMode) {
      return res.status(409).json({error:{message:'The clearinghouse mode changed. Reload the billing workspace before submitting.'}});
    }
    const [claims] = await clinicalPool.execute(
      `SELECT c.* FROM clinical_claims c
       WHERE c.agency_id = ? AND c.is_deleted = 0 AND c.id IN (${requested.map(() => '?').join(',')})`,
      [agencyId,...requested]
    );
    const byId = new Map(claims.map(claim => [Number(claim.id),claim]));
    const submitted = [], held = [];
    for (const claimId of requested) {
      const claim = byId.get(claimId);
      if (!claim || !isInitialClaimForBatch(claim)) {
        held.push({ claimId, message: 'This claim is no longer available for initial submission.' });
        continue;
      }
      let prepared;
      try { prepared = await prepareClaimReview(agencyId, claim.id); }
      catch (error) {
        held.push({ claimId, message: [400,403,404,409,422].includes(error.status) ? error.message : 'Billing checks could not be verified for this claim.' });
        continue;
      }
      if (!isInitialClaimForBatch(prepared.claim)) {
        held.push({ claimId, message: 'This claim changed during review. Reload the current attempt.' });
        continue;
      }
      if (!prepared.readiness?.ready || !prepared.reviewHash) {
        held.push({ claimId: claim.id, message: prepared.readiness?.blockers?.[0] || 'The billing check held this claim' });
        continue;
      }
      const { res: sink, captured } = captureResponse();
      await submitClaimToClaimMd({
        user: req.user,
        body: { agencyId, approved: true, reviewHash: prepared.reviewHash, accountMode: connection.mode },
        params: { claimId: String(claim.id) }
      }, sink, error => { captured.statusCode = error.status || 500; captured.body = { error: { message: error.message } }; });
      if (captured.statusCode >= 400 || captured.body?.accepted !== true) {
        held.push({ claimId, message: captured.statusCode >= 500
          ? 'Delivery status needs review. Check claim history before attempting another submission.'
          : captured.body?.error?.message || captured.body?.message || 'Review the claim history before continuing.' });
      } else submitted.push({ claimId, practice: captured.body.practice === true, accepted: true });
    }
    return res.json({ submitted, held });
  } catch (error) {
    next(error);
  }
}
