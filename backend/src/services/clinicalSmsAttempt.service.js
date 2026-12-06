/**
 * Clinical SMS dispatch outcome, distinct from final handset delivery.
 * The existing message_logs row is the durable attempt (written before network
 * I/O). This helper never retries the carrier, including after a DB failure.
 */
export function tagSmsSubmissionError(error, outcome, provider = null) {
  // Keep existing transport/policy codes and messages for legacy callers.
  const tagged = error instanceof Error && Object.isExtensible(error)
    ? error : Object.assign(new Error(String(error?.message || 'SMS submission failed')), {
      code: error?.code, status: error?.status
    });
  tagged.smsSubmissionOutcome = outcome;
  if (provider) tagged.smsSubmissionProvider = provider;
  return tagged;
}

export function classifyVonageSubmission(messages, reportedCount) {
  if (!Array.isArray(messages) || !messages.length ||
      (reportedCount != null && Number(reportedCount) !== messages.length)) return 'uncertain';
  // All segments must have an explicit provider result. Partial acceptance
  // is not a rejection and is unsafe to resend as a new complete text.
  const statuses = messages.map(m => String(m?.status ?? ''));
  if (statuses.every(s => s === '0')) return 'accepted';
  if (statuses.every(s => /^\d+$/.test(s) && Number(s) > 0)) return 'rejected';
  return 'uncertain';
}

const REVIEW_CODES = new Set(['SMS_DELIVERY_REVIEW_REQUIRED', 'SMS_ACCEPTANCE_RECORDING_PENDING']);
export const isClinicalSmsReviewError = error => REVIEW_CODES.has(error?.code);
export function clinicalSmsReviewError(logId, outcome) {
  const accepted = outcome === 'accepted';
  return Object.assign(new Error(accepted
    ? 'The carrier accepted this text, but its local record needs review. Do not resend. Check communication history or contact Support.'
    : 'Text delivery could not be confirmed. Do not resend until communication history or Support confirms what happened.'), {
    status: 409,
    code: accepted ? 'SMS_ACCEPTANCE_RECORDING_PENDING' : 'SMS_DELIVERY_REVIEW_REQUIRED',
    requiresDeliveryReview: true,
    quiet: true,
    details: { messageLogId: Number(logId), deliveryOutcome: accepted ? 'accepted' : 'uncertain' }
  });
}

function nonAcceptanceError(error, outcome, logId) {
  if (outcome === 'not_submitted' && Number(error?.status) >= 400 && Number(error?.status) < 500) return error;
  if (outcome === 'uncertain') return clinicalSmsReviewError(logId, outcome);
  return Object.assign(new Error(outcome === 'rejected'
    ? 'The carrier explicitly rejected this text. Check the sending line and recipient before sending again.'
    : 'The text was not submitted to the carrier. Review the communication settings before trying again.'), {
    status: 422, code: outcome === 'rejected' ? 'SMS_PROVIDER_REJECTED' : 'SMS_NOT_SUBMITTED', quiet: true
  });
}

/** Repeat only the idempotent local outcome write, never the transport call. */
async function persistWithOneLocalRetry(persist, outcome, attemptId) {
  const record = async () => {
    const row = await persist(outcome);
    if (Number(row?.id) !== Number(attemptId)) throw new Error('Attempt recording was not verified');
    return row;
  };
  try { return await record(); }
  catch { return record(); }
}

export async function dispatchClinicalSmsAttempt({ attemptId, send, persist }) {
  if (!Number.isSafeInteger(Number(attemptId)) || Number(attemptId) <= 0) throw new Error('A persisted SMS attempt is required');
  let receipt;
  try { receipt = await send(); }
  catch (error) {
    const outcome = ['not_submitted','rejected'].includes(error?.smsSubmissionOutcome)
      ? error.smsSubmissionOutcome : 'uncertain';
    try {
      await persistWithOneLocalRetry(persist, {
        outcome, provider: error?.smsSubmissionProvider || null,
        ...(outcome === 'uncertain' && error?.smsPartialReceiptId ? { sid: error.smsPartialReceiptId } : {}),
        reason: outcome === 'uncertain' ? 'provider_result_uncertain' : outcome
      }, attemptId);
    } catch { throw clinicalSmsReviewError(attemptId, 'uncertain'); }
    throw nonAcceptanceError(error, outcome, attemptId);
  }
  // A successful HTTP response or a partial/ambiguous multipart receipt alone
  // does not establish a usable accepted result. Preserve any known receipt.
  const sid = typeof receipt?.sid === 'string' && receipt.sid.trim() && receipt.sid.length <= 255 ? receipt.sid : null;
  const providerStatus = String(receipt?.status || '').toLowerCase();
  const provider = receipt?.provider === 'notifyre' || sid?.startsWith('notifyre:') ? 'notifyre' : 'vonage';
  // The current canonical message ID column is VARCHAR(64). Keep a longer
  // receipt only as review evidence; never truncate a provider identifier.
  const accepted = !!sid && sid.length <= 64 && ['sent','queued','submitted','accepted','delivered'].includes(providerStatus)
    && (!receipt.smsSubmissionOutcome || receipt.smsSubmissionOutcome === 'accepted');
  const outcome = accepted ? 'accepted' : 'uncertain';
  let messageLog;
  try {
    messageLog = await persistWithOneLocalRetry(persist, {
      outcome, provider, sid, providerStatus: ['sent','queued','submitted','accepted','delivered'].includes(providerStatus) ? providerStatus : null,
      reason: accepted ? null : 'provider_receipt_incomplete'
    }, attemptId);
  } catch { throw clinicalSmsReviewError(attemptId, outcome); }
  if (!accepted) throw clinicalSmsReviewError(attemptId, 'uncertain');
  return { messageLog, receipt };
}
