import { withStaffEnrollmentAcceptance } from '../../services/staffEnrollmentAcceptanceContext.js';
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), mark: vi.fn(), reactivate: vi.fn(), encrypt: vi.fn(() => ({ ciphertext: 'encrypted-test', ivB64: 'test-iv', authTagB64: 'test-tag', keyId: 'test-key' })) }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../../services/intakeResponsesEncryption.service.js', () => ({ getIntakeResponsesSensitiveKeys: () => ['intake_data'],
  decryptIntakeSubmissionRow: row => row, decryptIntakeSubmissionRows: rows => rows, buildIntakePayloadEnvelope: row => row, encryptIntakePayload: m.encrypt }));
vi.mock('../../services/clientTotalsHygiene.service.js', () => ({ markIntakeRegistrationDemos: m.mark }));
vi.mock('../../services/clientReactivation.service.js', () => ({ reactivateSubmittedIntakeClients: m.reactivate }));
import IntakeSubmission from '../IntakeSubmission.model.js';
beforeEach(() => { vi.clearAllMocks(); m.execute.mockImplementation(async sql => sql.startsWith('UPDATE') ? [{ affectedRows: 1 }] : [[{ id: 42 }]]); });
it('claims finalization atomically against the reviewed hash and unfinished state without a family token', async () => {
  await IntakeSubmission.updateById(42, { status: 'submitted', intake_data_hash: 'after' }, { claimFinalization: true, expectedIntakeDataHash: 'reviewed' });
  const [sql, values] = m.execute.mock.calls[0];
  expect(sql).toContain('submitted_at IS NULL'); expect(sql).toContain("status <> 'submitted'"); expect(sql).toContain('intake_data_hash <=> ?'); expect(sql).toContain('draft_expires_at > NOW()');
  expect(sql).not.toContain('BINARY session_token'); expect(values).toEqual(['submitted', 'after', 42, 'reviewed']);
});
it('does no downstream work when another submission/save already won the claim', async () => {
  m.execute.mockResolvedValueOnce([{ affectedRows: 0 }]);
  expect(await IntakeSubmission.updateById(42, { status: 'submitted' }, { claimFinalization: true, expectedIntakeDataHash: 'stale' })).toBeNull();
  expect(m.mark).not.toHaveBeenCalled(); expect(m.reactivate).not.toHaveBeenCalled(); expect(m.execute).toHaveBeenCalledTimes(1);
});
it('retains the native guardian session guard on normal progress saves', async () => {
  await IntakeSubmission.updateById(42, { intake_data_hash: 'new' }, { draftSessionToken: 'NATIVE-SESSION', expectedIntakeDataHash: 'old' });
  expect(m.execute.mock.calls[0][0]).toContain('BINARY session_token = ?'); expect(m.execute.mock.calls[0][1]).toEqual(['new', 42, 'NATIVE-SESSION', 'old']);
});
it('leaves ordinary non-finalization updates unchanged', async () => {
  await IntakeSubmission.updateById(42, { combined_pdf_path: 'existing/path.pdf' });
  expect(m.execute.mock.calls[0][0]).not.toContain('intake_data_hash <=>');
});

it('strips a forged staff annotation from the encrypted public envelope', async () => {
  await IntakeSubmission.updateById(42, { intake_data: JSON.stringify({ responses: { saved: true }, staffAcceptance: { staffUserId: 7 } }) });
  expect(m.encrypt.mock.calls[0][0].intake_data).toEqual({ responses: { saved: true } });
});
it('stores only the authenticated context annotation when staff finalization encrypts the envelope', async () => {
  const req = { user: { id: 7 } }, context = { staffUserId: 7, submissionId: 42, linkId: 4, acceptedAt: '2026-12-09T17:00:00Z', revision: 'actual-review' };
  await withStaffEnrollmentAcceptance(req, context, () => IntakeSubmission.updateById(42, {
    intake_data: JSON.stringify({ responses: { saved: true }, staffAcceptance: { staffUserId: 999 } }), status: 'submitted'
  }, { staffAcceptanceContext: context, claimFinalization: true, expectedIntakeDataHash: 'reviewed' }));
  expect(m.encrypt.mock.calls[0][0].intake_data.staffAcceptance).toMatchObject({ staffUserId: 7, reviewedRevision: 'actual-review', source: 'saved_family_draft' });
});
