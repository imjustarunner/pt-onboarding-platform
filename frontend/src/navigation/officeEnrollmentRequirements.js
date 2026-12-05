export const OFFICE_CARE_REASON_FIELDS = new Set(['main_reason_for_therapy', 'main_reason_and_concerns']);

export function missingOfficeCareReason(responses = {}, { dependent = false, clientCount = 1 } = {}) {
  const hasReason = (answers = {}) => [...OFFICE_CARE_REASON_FIELDS].some(key =>
    typeof answers?.[key] === 'string' && answers[key].trim().length > 0);
  if (!dependent) return hasReason(responses.submission) ? -1 : 0;
  for (let index = 0; index < clientCount; index++) {
    if (!hasReason(responses.clients?.[index])) return index;
  }
  return -1;
}
