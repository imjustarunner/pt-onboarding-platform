import { parseObject } from './supervisedBillingPolicy.service.js';

export function isUnsentClaimForBatch(claim) {
  return ['draft', 'ready'].includes(claim.claim_lifecycle)
    && ['', 'PENDING', 'DRAFT', 'READY'].includes(String(claim.claim_status || '').toUpperCase())
    && !claim.claimmd_submitted_at && !claim.claimmd_claim_id && !claim.claimmd_connection_id
    && !(claim.hiddenFromQueue || parseObject(claim.metadata_json).hiddenFromQueue === true);
}

export function isInitialClaimForBatch(claim) {
  return isUnsentClaimForBatch(claim)
    && !claim.resubmission && !parseObject(claim.metadata_json).resubmission
    && !['resubmit','original_retry','replacement','corrected','void'].includes(claim.resubmission_type)
    && ![7, 8].includes(Number(claim.claim_frequency_code || 0));
}

export function selectedClaimIds(input) {
  if (!Array.isArray(input) || !input.length || input.length > 25
      || input.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(input).size !== input.length) {
    throw Object.assign(new Error('Select 1–25 distinct claims for each request.'), { status: 400 });
  }
  return input;
}
