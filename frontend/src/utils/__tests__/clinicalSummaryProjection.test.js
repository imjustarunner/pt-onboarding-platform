import { describe, expect, it } from 'vitest';
import { clinicalSummaryKeyInformation, hasRecordedClinicalValue, recordedClinicalCounts } from '../clinicalSummaryProjection.js';

describe('clinical summary evidence', () => {
  it('does not count unanswered template fields as responses or goals', () => {
    expect(recordedClinicalCounts([
      { title: 'Clinical Questions', fields: [{ value: '' }, { value: null }, { value: '—' }] },
      { title: 'Counseling Goals', fields: [{ value: '' }, { value: ' ' }] },
      { title: 'Additional Notes & Medical', fields: [{ value: undefined }] }
    ])).toEqual({ responses: 0, populatedSections: 0, goals: 0 });
  });
  it('counts explicit zero and false responses, but not whitespace/placeholders', () => {
    expect(recordedClinicalCounts([{ title: 'Counseling Goals', fields: [{ value: 'Describe a coping skill' }] },
      { title: 'Assessment', fields: [{ value: 0 }, { value: false }, { value: '—' }] }]))
      .toEqual({ responses: 3, populatedSections: 2, goals: 1 });
    expect(hasRecordedClinicalValue([])).toBe(false);
  });
  it('shows the saved chart medication while keeping enrollment statements attributed', () => {
    const enrollment = [{ label: 'Current medications', value: 'Earlier reported medicine' }];
    const result = clinicalSummaryKeyInformation(enrollment, { items: [{ name: 'SYNTH-MED-A', dose: 'test dose', frequency: 'test frequency' }] });
    expect(result[0]).toEqual({ label: 'Medications in chart', value: 'SYNTH-MED-A · test dose · test frequency' });
    expect(result[1]).toEqual({ label: 'Medications reported at enrollment', value: 'Earlier reported medicine' });
    expect(enrollment[0].label).toBe('Current medications');
  });
  it('distinguishes an explicitly empty chart list from unavailable chart data', () => {
    expect(clinicalSummaryKeyInformation([], null)).toEqual([]);
    expect(clinicalSummaryKeyInformation([], { items: [] })).toEqual([
      { label: 'Medications in chart', value: 'No medication entries recorded.' }
    ]);
  });
  it('presents rich medication comments as readable, inert text', () => {
    const result = clinicalSummaryKeyInformation([], { items: [], commentsHtml: '<p>Reported &amp; reviewed</p><p>Follow-up documented</p><script>untrusted()</script>' });
    expect(result[1]).toEqual({ label: 'Medication comments in chart', value: 'Reported & reviewed\nFollow-up documented' });
  });
});
