import { expect, it, vi } from 'vitest';
import { draftPlanDiagnosisJustification } from '../planDiagnosisJustification.service.js';
import { planIntakeStatus } from '../treatmentPlanIntakeStatus.service.js';

it('distinguishes an absent intake, an unfinished intake, an imported review, and a signed intake', () => {
  expect(planIntakeStatus()).toBe('none');
  expect(planIntakeStatus({ drafts: [{ status: 'draft' }] })).toBe('draft');
  expect(planIntakeStatus({ drafts: [{ status: 'draft', records_import: true, available_for_care: true }] })).toBe('imported_available');
  expect(planIntakeStatus({ drafts: [{ status: 'final' }] })).toBe('signed');
  expect(planIntakeStatus({ signed: true, drafts: [{ status: 'draft' }] })).toBe('signed');
});

it('drafts wording for the selected code with matching evidence and outstanding clinical questions', async () => {
  const input = { source: 'reviewed_screening', effectiveDate: '2026-12-03', icd10Code: 'F41.9',
    evidence: 'Sam Example reports worry on most school days.' };
  const redact = vi.fn(async () => 'Client reports worry on most school days.');
  const guidance = vi.fn(async ({ prompt }) => ({ prompt }));
  const generate = vi.fn(async () => ({ text: JSON.stringify({
    justification: 'The supplied screening documents worry. Review duration and impact to clarify the presentation.',
    evidence: ['worry on most school days'], gaps: ['Confirm duration and impact.']
  }) }));
  const args = { input, client: {}, user: {} };
  const dependencies = { redact, guidance, generate };
  const result = await draftPlanDiagnosisJustification(args, dependencies);
  expect(result).toMatchObject({ code: 'F41.9', evidence: ['worry on most school days'], gaps: ['Confirm duration and impact.'] });
  expect(result.justification).toContain('The supplied screening');
  expect(generate.mock.calls[0][0].prompt).not.toContain('Sam Example');
  generate.mockResolvedValue({ text: JSON.stringify({
    justification: 'Unverified.', evidence: ['worry on most school days', 'invented symptom']
  }) });
  expect(await draftPlanDiagnosisJustification(args, dependencies)).toMatchObject({ justification: '', evidence: ['worry on most school days'] });
  await expect(draftPlanDiagnosisJustification({ ...args, input: { ...input, icd10Code: 'R69' } }, dependencies)).rejects.toThrow(/valid diagnosis/);
});
