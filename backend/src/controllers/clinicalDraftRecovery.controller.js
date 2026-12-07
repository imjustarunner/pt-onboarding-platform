import {
  authorizeDraftRecovery, publicDraftRecoveryKey, unlockDraftRecovery
} from '../services/clinicalDraftRecovery.service.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';
import { recoveryError } from '../utils/clinicalDraftRecoveryContract.js';

function requestScope(req) {
  const scope = req.body?.scope;
  if (Number(req.body?.agencyId) !== Number(scope?.agencyId)) throw recoveryError('CLINICAL_RECOVERY_SCOPE_CHANGED', 'Choose one consistent workspace for recovery.');
  return scope;
}
export async function getClinicalDraftRecoveryKey(req, res, next) {
  try {
    res.set('Cache-Control', 'no-store');
    await authorizeDraftRecovery(req.user, requestScope(req));
    return res.json(publicDraftRecoveryKey());
  } catch (error) { next(error); }
}
export async function unlockClinicalDraftRecovery(req, res, next) {
  try {
    res.set('Cache-Control', 'no-store');
    const scope = requestScope(req);
    const recovered = await unlockDraftRecovery({ user: req.user, scope,
      captureScope: req.body?.captureScope, envelope: req.body?.envelope });
    // No clinical text, envelope, key, local timestamp, or recovery content hash
    // enters the audit feed. Recovery is a read, not a signed clinical revision.
    await logNoteAidChartEvent(req, { agencyId: scope.agencyId, clientId: scope.clientId,
      action: 'clinical_draft_device_recovery_viewed', metadata: { draftId: scope.draftId || null, readOnly: true } });
    return res.json(recovered);
  } catch (error) { next(error); }
}
