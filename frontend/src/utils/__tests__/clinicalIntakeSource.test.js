import { describe, expect, it } from 'vitest';
import {
  clinicalIntakeOnFile,
  clinicalIntakeRecordStatus,
  clinicalIntakeSummaryFromDraft,
  enrollmentSummaryFromCopyBlocks
} from '../clinicalIntakeSource.js';

const intake = (fields = {}) => ({
  id: 7, serviceCode: '90791', status: 'draft',
  sections: [{ label: 'Presenting concern', body: 'Synthetic clinical intake evidence.' }],
  ...fields
});

describe('enrollment and clinical intake source separation', () => {
  it('keeps enrollment answers and summaries attributed to enrollment, without demographics', () => {
    const summary = enrollmentSummaryFromCopyBlocks({
      demographics: 'Synthetic identifiable demographic block.',
      clinicalDeidentified: 'Guardian reported a synthetic enrollment concern.',
      intakeNarrative: 'Synthetic enrollment summary longer than forty characters.'
    });
    expect(summary).toBe('Enrollment responses (de-identified)\nGuardian reported a synthetic enrollment concern.\n\nEnrollment summary\nSynthetic enrollment summary longer than forty characters.');
    expect(summary).not.toContain('identifiable demographic');
    expect(clinicalIntakeOnFile({ enrollmentSummary: summary })).toBe(false);
    expect(clinicalIntakeRecordStatus({ enrollmentSummary: summary })).toBe('none');
  });

  it('does not guess the provenance of unknown copy-block payloads', () => {
    expect(enrollmentSummaryFromCopyBlocks({ demographics: 'Synthetic demographics' })).toBe('');
    expect(enrollmentSummaryFromCopyBlocks({ text: 'Unknown source', blocks: [{ title: 'Intake', text: 'Unknown source' }] })).toBe('');
    expect(enrollmentSummaryFromCopyBlocks(null)).toBe('');
  });

  it('keeps clinical intake sections separate when enrollment paperwork is also present', () => {
    const copyBlocks = { clinicalDeidentified: 'Synthetic enrollment answer.' };
    const draft = intake({ status: 'final' });
    expect(enrollmentSummaryFromCopyBlocks(copyBlocks)).toContain('Synthetic enrollment answer.');
    expect(clinicalIntakeSummaryFromDraft(draft)).toBe('Presenting concern\nSynthetic clinical intake evidence.');
    expect(clinicalIntakeSummaryFromDraft(draft)).not.toContain('enrollment');
    expect(clinicalIntakeSummaryFromDraft(copyBlocks)).toBe('');
  });

  it.each(['H0031', '90791'])('recognizes a finalized %s clinical intake without enrollment paperwork', serviceCode => {
    const draft = intake({ serviceCode, status: 'final' });
    expect(clinicalIntakeOnFile({ draft })).toBe(true);
    expect(clinicalIntakeRecordStatus({ draft })).toBe('signed');
    expect(clinicalIntakeSummaryFromDraft(draft)).toContain('Synthetic clinical intake evidence.');
  });

  it.each(['draft', 'ready', 'diagnosis_pending'])('distinguishes an unsigned %s clinical draft from an intake on file', status => {
    const draft = intake({ status });
    expect(clinicalIntakeSummaryFromDraft(draft)).toContain('Synthetic clinical intake evidence.');
    expect(clinicalIntakeRecordStatus({ draft })).toBe('draft');
    expect(clinicalIntakeOnFile({ draft })).toBe(false);
    expect(clinicalIntakeRecordStatus({ intakeNotes: [{ service_code: '90791', status, available_for_care: false }] })).toBe('draft');
  });

  it.each(['draft', 'ready', 'diagnosis_pending'])('preserves an imported %s clinical record without calling it signed', status => {
    const draft = intake({ status, recordsImport: true });
    expect(clinicalIntakeRecordStatus({ draft })).toBe('imported_available');
    expect(clinicalIntakeOnFile({ draft })).toBe(true);
    const intakeNotes = [{ service_code: 'H0031', status, records_import: true, available_for_care: true }];
    expect(clinicalIntakeRecordStatus({ intakeNotes })).toBe('imported_available');
  });

  it('accepts current authoritative chart status without inferring status from arbitrary chart-note titles', () => {
    expect(clinicalIntakeOnFile({ chartStatus: 'signed' })).toBe(true);
    expect(clinicalIntakeRecordStatus({ chartStatus: 'imported_available' })).toBe('imported_available');
    expect(clinicalIntakeOnFile({ chartStatus: 'draft' })).toBe(false);
    expect(clinicalIntakeOnFile({ chartStatus: 'complete' })).toBe(false);
    expect(clinicalIntakeOnFile({ intakeNotes: [{ title: '90791 Intake note', status: 'final' }] })).toBe(false);
  });

  it.each(['none', 'draft'])('preserves authoritative chart status %s when other rows appear finalized or imported', chartStatus => {
    for (const draft of [intake({ status: 'final' }), intake({ recordsImport: true })]) {
      const sources = {
        chartStatus, draft,
        intakeNotes: [{ service_code: 'H0031', status: 'final', available_for_care: true }]
      };
      expect(clinicalIntakeRecordStatus(sources)).toBe(chartStatus);
      expect(clinicalIntakeOnFile(sources)).toBe(false);
    }
  });

  it('requires explicit imported availability on summary rows instead of inferring it from their name', () => {
    const row = { service_code: 'H0031', status: 'draft', records_import: true };
    expect(clinicalIntakeRecordStatus({ intakeNotes: [row] })).toBe('draft');
    expect(clinicalIntakeOnFile({ intakeNotes: [row] })).toBe(false);
    expect(clinicalIntakeOnFile({ intakeNotes: [{ ...row, available_for_care: true }] })).toBe(true);
    expect(clinicalIntakeOnFile({ intakeNotes: [{ ...row, available_for_care: false }] })).toBe(false);
  });

  it('does not promote failed, explicitly unavailable, or non-intake records', () => {
    for (const draft of [
      intake({ status: 'failed', finalizedAt: '2026-01-01', recordsImport: true }),
      intake({ recordsImport: true, available_for_care: false }),
      intake({ serviceCode: 'H0002', status: 'final' }),
      intake({ serviceCode: '90834', status: 'final' }),
      intake({ serviceCode: '', status: 'final' })
    ]) expect(clinicalIntakeOnFile({ draft })).toBe(false);
    expect(clinicalIntakeSummaryFromDraft(intake({ status: 'failed' }))).toBe('');
    expect(clinicalIntakeSummaryFromDraft(intake({ serviceCode: 'H0002' }))).toBe('');
  });

  it('retains a known final clinical record when a newer draft is open', () => {
    expect(clinicalIntakeRecordStatus({
      draft: intake(),
      intakeNotes: [{ service_code: 'H0031', status: 'final', available_for_care: true }]
    })).toBe('signed');
    expect(clinicalIntakeRecordStatus({ draft: intake({ recordsImport: true }), chartStatus: 'signed' })).toBe('signed');
  });

  it('bounds previews and ignores malformed text fields without fabricating text', () => {
    expect(enrollmentSummaryFromCopyBlocks({ clinicalDeidentified: 'a'.repeat(7000) })).toHaveLength(6000);
    expect(clinicalIntakeSummaryFromDraft(intake({ sections: [{ body: 'b'.repeat(7000) }] }))).toHaveLength(6000);
    expect(clinicalIntakeSummaryFromDraft(intake({ sections: [null, { body: { fabricated: true } }] }))).toBe('');
    expect(enrollmentSummaryFromCopyBlocks({ clinicalDeidentified: { fabricated: true } })).toBe('');
  });
});
