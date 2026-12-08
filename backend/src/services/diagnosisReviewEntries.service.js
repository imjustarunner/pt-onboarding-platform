import { reviewError } from './diagnosisReviewCohort.service.js';

// Ordinals belong to a specific source revision. Approved intake amendments carry
// the original entry identity forward when the first or a duplicate code is removed.
export function reviewEntries(raw, kind) {
  const result = raw.map((row, i) => ({
    id: kind === 'chart_current' ? 'chart-' + row.id : row.reviewEntryId || 'entry-' + (i + 1),
    code: String(row.code || row.icd10Code || row.icd10_code || ''),
    description: row.description || '',
    justification: row.justification || '',
    copiedFrom: row.reviewCopiedFrom || null,
    confirmed: row.reviewCopyConfirmed === true,
  }));
  if (new Set(result.map((r) => r.id)).size !== result.length)
    throw reviewError(409, 'The source entry identities need clinical review.');
  return result;
}

export function reviewedEntries(input, before, sources, canConfirm) {
  if (!Array.isArray(input) || input.length > before.length)
    throw reviewError(400, 'Select entries from this list.');
  const sourceIds = new Set(sources.filter((row) => row.justification.trim()).map((row) => row.id));
  let index = -1;
  return input.map((edit) => {
    const at = before.findIndex((row) => row.id === edit?.id);
    if (at <= index || typeof edit.justification !== 'string' || edit.justification.length > 16000)
      throw reviewError(400, 'Review the entry order and wording.');
    index = at;
    const prior = before[at];
    const copiedFrom = edit.copiedFrom || null;
    if (copiedFrom && !sourceIds.has(copiedFrom))
      throw reviewError(400, 'The justification source must belong to this list.');
    if (prior.copiedFrom && !copiedFrom && edit.justification.trim())
      throw reviewError(400, 'Keep the origin of copied text.');
    const unchanged =
      prior.copiedFrom === copiedFrom && prior.justification === edit.justification && prior.confirmed;
    if (edit.confirmed && !unchanged && !canConfirm)
      throw reviewError(403, 'A clinician must confirm the copied wording.');
    return {
      ...prior,
      justification: edit.justification,
      copiedFrom,
      confirmed: Boolean(copiedFrom && edit.confirmed && (canConfirm || unchanged)),
    };
  });
}

export function amendedReviewDiagnoses(raw, entries, kind) {
  const indexed = new Map(reviewEntries(raw, kind).map((row, i) => [row.id, raw[i]]));
  return entries.map((row, i) => ({
    ...indexed.get(row.id),
    code: row.code,
    icd10Code: row.code,
    description: row.description,
    justification: row.justification,
    isPrimary: i === 0,
    is_primary: i === 0 ? 1 : 0,
    reviewEntryId: row.id,
    reviewCopiedFrom: row.copiedFrom,
    reviewCopyConfirmed: row.confirmed,
  }));
}
