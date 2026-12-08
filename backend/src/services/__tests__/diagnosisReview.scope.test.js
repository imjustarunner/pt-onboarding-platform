import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { confirmedReviewScope } from '../diagnosisReviewCohort.service.js';
import { reviewEntries, reviewedEntries } from '../diagnosisReviewEntries.service.js';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

it('retains every confirmed source list, including multiple records on one chart', () => {
  const confirmed = Array.from({ length: 71 }, (_, i) => `1:${1 + (i % 70)}:intake_confirmed:${i + 1}`);
  const suggestions = Array.from({ length: 561 }, (_, i) => `1:${1 + (i % 70)}:intake_suggested:${i + 1}`);
  const bytes = Buffer.from(JSON.stringify([...suggestions, ...confirmed]));
  const scope = confirmedReviewScope(bytes, sha(bytes));
  expect(scope.map((s) => s.key)).toEqual(confirmed);
  expect(new Set(scope.map((s) => s.clientId)).size).toBe(70);
  expect(() => confirmedReviewScope(Buffer.from(JSON.stringify(confirmed)), sha(bytes))).toThrow(
    /verification/,
  );
});

it.each([['1:9:intake_confirmed:1', '1:9:intake_confirmed:1'], ['1:9:chart_current:8'], ['1:9:unknown:1']])(
  'rejects malformed, mismatched or duplicate source keys',
  (...keys) => {
    const bytes = Buffer.from(JSON.stringify(keys));
    expect(() => confirmedReviewScope(bytes, sha(bytes))).toThrow();
  },
);

it('keeps a current chart separate from a historical intake for the same client', () => {
  const bytes = Buffer.from(JSON.stringify(['1:9:chart_current:9', '1:9:intake_confirmed:9']));
  expect(confirmedReviewScope(bytes, sha(bytes)).map((s) => s.kind)).toEqual([
    'chart_current',
    'intake_confirmed',
  ]);
});

it('rejects remote sources, invented entries, reordered IDs and unapproved confirmations', () => {
  const entries = reviewEntries(
    [
      { code: 'R69', justification: 'Original' },
      { code: 'R69', justification: '' },
    ],
    'intake_confirmed',
  );
  for (const bad of [
    [{ ...entries[1], copiedFrom: 'another-list', justification: 'Copied' }],
    [{ ...entries[1], id: 'invented' }],
    [entries[1], entries[0]],
    [{ ...entries[1], copiedFrom: entries[0].id, justification: 'Original', confirmed: true }],
  ])
    expect(() => reviewedEntries(bad, entries, entries, false)).toThrow();
  expect(reviewedEntries([], entries, entries, false)).toEqual([]);
});
