import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const originalScopeDigest = '812a36c4002aa091bb9825c67f212e479b82719b2f53ff8c09d6e2732a8fb1db';
export const fingerprint = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
export const reviewError = (status, message) => Object.assign(new Error(message), { status });

export function confirmedReviewScope(bytes, expectedDigest = originalScopeDigest) {
  if (createHash('sha256').update(bytes).digest('hex') !== expectedDigest)
    throw reviewError(503, 'The diagnosis reconciliation file failed verification.');
  const keys = JSON.parse(bytes);
  if (!Array.isArray(keys) || new Set(keys).size !== keys.length)
    throw reviewError(503, 'Invalid diagnosis reconciliation file.');
  return keys
    .map((key) => {
      const match = /^(\d+):(\d+):(intake_confirmed|intake_suggested|chart_current):(\d+)$/.exec(key);
      if (
        !match ||
        ![match[1], match[2], match[4]].every((id) => Number.isSafeInteger(Number(id)) && Number(id) > 0)
      )
        throw reviewError(503, 'Invalid diagnosis reconciliation source.');
      const [, agency, client, kind, source] = match;
      if (kind === 'chart_current' && source !== client) throw reviewError(503, 'Invalid chart source.');
      return { agencyId: Number(agency), clientId: Number(client), kind, sourceId: Number(source), key };
    })
    .filter((scope) => scope.kind !== 'intake_suggested');
}

export async function diagnosisReviewCohort(agencyId) {
  const path = process.env.AURICWELL_DIAGNOSIS_REVIEW_COHORT;
  if (!path) throw reviewError(503, 'Diagnosis Review requires the verified practice reconciliation file.');
  let bytes;
  try {
    bytes = await readFile(path);
  } catch {
    throw reviewError(503, 'The diagnosis reconciliation file is unavailable.');
  }
  return confirmedReviewScope(
    bytes,
    process.env.AURICWELL_DIAGNOSIS_REVIEW_COHORT_SHA256 || originalScopeDigest,
  ).filter((row) => row.agencyId === agencyId);
}
