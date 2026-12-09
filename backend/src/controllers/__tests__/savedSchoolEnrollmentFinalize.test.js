import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { savedEnrollmentPayload, savedEnrollmentProblems, savedEnrollmentRevision, deferSavedEnrollmentAnswers } from '../../services/savedSchoolEnrollmentReview.service.js';
import { staffEnrollmentAcceptance, staffAcceptanceMetadata, withStaffEnrollmentAcceptance } from '../../services/staffEnrollmentAcceptanceContext.js';
import { insuranceForIntakeClient } from '../../services/clientInsurance.service.js';
import { hasMedicaidCoverage } from '../../utils/insurancePaymentPolicy.js';
import { validateIntakeBilling } from '../../services/intakeBillingValidation.service.js';
import { validateRequiredSharedSignatures, validateMultiChildSigning, validateSharedSigningCaptures, intakeChildRoster } from '../../utils/multiChildIntake.js';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
const source = readFileSync(new URL('../publicIntake.controller.js', import.meta.url), 'utf8');
const start = source.indexOf('export const finalizePublicIntake = '), end = source.indexOf('export const submitPublicIntake = ', start);
const followUpSource = source.slice(source.indexOf('async function savedSchoolEnrollmentFollowUp('), source.indexOf('export async function validateSavedSchoolEnrollment('));
const followUp = new Function('validateIntakeBilling', 'intakeChildRoster', 'insuranceForIntakeClient', 'validateAndStampIntakeCommunications', 'hasMedicaidCoverage',
  `${followUpSource} return savedSchoolEnrollmentFollowUp;`)(validateIntakeBilling, intakeChildRoster, insuranceForIntakeClient, async () => {}, hasMedicaidCoverage);
function setup({ defer = false } = {}) {
  const link = { id: 4, organization_id: 36, scope_type: 'school', form_type: 'intake', is_active: 1, create_client: 1, create_guardian: 1,
    intake_steps: [{ type: 'insurance_info' }] };
  const submission = { id: 42, intake_link_id: 4, status: 'consented', school_organization_id: 36,
    signer_email: 'parent@example.test', consent_given_at: '2026-12-01T16:00:00Z', session_token: 'NEVER-COPY-THIS', intake_data_hash: 'reviewed-hash',
    intake_data: { clients: [{ fullName: 'Synthetic Child', dateOfBirth: '2015-01-01' }], guardian: { firstName: 'Synthetic', lastName: 'Parent', email: 'parent@example.test' },
      responses: { submission: { insuranceInfo: { authorizationSignature: 'Synthetic Parent', authorizationSignedAt: '2026-12-01T17:00:00Z', authorizationSignedIp: '192.0.2.22', clientCoverages: [{ clientIndex: 0, confirmed: true }] } } } } };
  const req = { user: { id: 7, role: 'support' }, params: { publicKey: 'public-link', submissionId: '42' }, body: savedEnrollmentPayload(submission), headers: {}, get: () => 'Staff test browser' };
  const context = { insuranceDeferred: defer, communicationsDeferred: defer, submissionId: 42, linkId: 4, agencyId: 2, schoolOrganizationId: 36, staffUserId: 7, revision: savedEnrollmentRevision(submission), acceptedAt: '2026-12-09T17:00:00Z' };
  const update = vi.fn(async () => { throw new Error('STOP_AFTER_ATOMIC_CLAIM'); });
  const expired = vi.fn(() => false), deleteData = vi.fn(), signatureStamp = vi.fn();
  const preflight = vi.fn(followUp);
  if (!defer) submission.intake_data.responses.submission.insuranceInfo.clientCoverages[0].primary = { insurerName: 'Synthetic Health', memberId: 'QA-POLICY' };
  req.body = savedEnrollmentPayload(submission);
  context.revision = savedEnrollmentRevision(submission);
  const deps = {
    staffEnrollmentAcceptance, staffAcceptanceMetadata, savedEnrollmentProblems, savedEnrollmentRevision, deferSavedEnrollmentAnswers,
    validationResult: () => ({ isEmpty: () => true }), resolvePublicIntakeContext: async () => ({ link }),
    isClientUpdatePacket: () => false, assertClientUpdateSubmissionContext: async () => null,
    AgencySchoolIntakeMaster: { resolveParentAgencyIdForSchool: async () => null },
    applySmartRoiPayloadFallback: () => {}, IntakeSubmission: { findById: async () => submission, updateById: update },
    validateSavedSchoolEnrollment: preflight, IntakeSubmissionDocument: { listBySubmissionId: async () => [] },
    assertIssuedRoiSessionBinding: () => {}, assertPortalEnrollmentIdentity: () => {},
    CoGuardianInvite: { assertCoGuardianSubmissionBinding: () => {} }, matchesIntakeSession: (a, b) => a === b,
    validateIntakeBilling, resolveAgencyIdForLink: async () => 2, loadAllowedTemplates: async () => [],
    isDocumentFreeCoachingInquiry: () => false, hasProgrammedSchoolRoiStep: () => false, isSmartDisclosureForm: () => false,
    isSubmissionExpired: expired, deleteSubmissionData: deleteData, isSmartSchoolRoiForm: () => false,
    intakeChildRoster, validateRequiredSharedSignatures, validateMultiChildSigning, validateSharedSigningCaptures,
    assertCoachingIntakeResponses: () => {}, validateIntakeMatchingPreferences: () => {}, validateAndStampIntakeCommunications: async () => {},
    isIntakeStepVisibleForClientMatch: () => true, extractRegistrationClientMatchFromIntakeData: () => ({}), matchesShowIf: () => true, mergeShowIfValues: () => ({}),
    isBridgeIntake: () => false, validatePacketEditionsBeforeSubmission: async () => {}, validateQaIntakeGuardian: async () => {},
    stripIneligibleProviderPreference: () => {}, validateSubmittedProviderPreferences: async () => {}, validateTutoringIntakeSubmission: () => {}, validateOfficeCareReason: () => {},
    prepareLearningPacket: async () => {}, ensureLinkBoundCompanyEventSelection: () => {}, stampInsuranceAuthorizationSignatureMeta: signatureStamp,
    filterPacketDocumentTemplates: () => [], resolveRetentionPolicy: async () => null, buildRetentionExpiresAt: () => null,
    hashIntakeData: () => 'new-hash', enrollmentSignerIdentity: () => ({})
  };
  const handler = new Function(...Object.keys(deps), `${source.slice(start, end).replace('export const', 'const')} return finalizePublicIntake;`)(...Object.values(deps));
  const result = {}, res = { status(value) { result.code = value; return this; }, json(value) { result.body = value; return this; } };
  return { req, submission, context, link, update, preflight, expired, deleteData, signatureStamp, result,
    run: async (staff = true) => { const call = () => handler(req, res, error => { result.error = error; }); await (staff ? withStaffEnrollmentAcceptance(req, context, call) : call()); return result; } };
}
it('the actual finalizer accepts only the branded staff path and retains original family insurance evidence', async () => {
  const state = setup(), result = await state.run();
  expect(result.error?.message).toBe('STOP_AFTER_ATOMIC_CLAIM'); expect(state.preflight).toHaveBeenCalledOnce();
  const [id, updates, options] = state.update.mock.calls[0];
  expect(id).toBe(42); expect(options).toMatchObject({ claimFinalization: true, expectedIntakeDataHash: 'reviewed-hash' });
  expect(updates.session_token).toBeUndefined(); expect(state.req.body.sessionToken).toBeUndefined();
  const data = JSON.parse(updates.intake_data);
  expect(data.staffAcceptance).toMatchObject({ staffUserId: 7, source: 'saved_family_draft', reviewedRevision: state.context.revision });
  expect(data.responses.submission.insuranceInfo).toMatchObject({ authorizationSignedAt: '2026-12-01T17:00:00Z', authorizationSignedIp: '192.0.2.22' });
  expect(state.signatureStamp).not.toHaveBeenCalled();
});
it('a public JSON/header claiming staff privileges still requires the family session', async () => {
  const state = setup(); state.req.body.staffAcceptance = { staffUserId: 7 }; state.req.headers['x-staff-acceptance'] = 'true';
  const result = await state.run(false); expect(result.code).toBe(403); expect(state.update).not.toHaveBeenCalled(); expect(state.preflight).not.toHaveBeenCalled();
});
it('detects a draft change between staff review and native finalization before writing', async () => {
  const state = setup(); state.submission.intake_data.guardian.email = 'changed@example.test';
  expect((await state.run()).code).toBe(409); expect(state.update).not.toHaveBeenCalled();
});
it('finalizes an otherwise complete packet with unsigned insurance and preserves the draft without activating coverage', async () => {
  const state = setup({ defer: true });
  const answers = state.submission.intake_data.responses.submission;
  delete answers.insuranceInfo.authorizationSignature;
  answers.paymentInfo = { paymentChoice: 'add_card' };
  answers.communicationPreferences = { smsPreference: 'scheduling_only', signatureAccepted: false };
  state.req.body = savedEnrollmentPayload(state.submission);
  state.context.revision = savedEnrollmentRevision(state.submission);
  const result = await state.run();
  expect(result.error?.message).toBe('STOP_AFTER_ATOMIC_CLAIM');
  const data = JSON.parse(state.update.mock.calls[0][1].intake_data);
  expect(data.staffAcceptance).toMatchObject({ insuranceDeferred: true, communicationsDeferred: true });
  expect(data.responses.submission).toEqual({});
  expect(data.deferredEnrollmentAnswers.responses).toEqual(answers);
});
it('holds when insurance deferral differs from the staff review', async () => {
  const state = setup({ defer: true });
  state.context.insuranceDeferred = false;
  expect((await state.run()).code).toBe(409);
  expect(state.update).not.toHaveBeenCalled();
});
it('still requires the public insurance signature when a family submits directly', async () => {
  const state = setup({ defer: true });
  delete state.req.body.intakeData.responses.submission.insuranceInfo.authorizationSignature;
  state.req.body.sessionToken = state.submission.session_token;
  expect((await state.run(false)).error).toMatchObject({ status: 400 });
  expect(state.update).not.toHaveBeenCalled();
});
it('requires the original school release even when staff defers insurance', async () => {
  const state = setup({ defer: true });
  state.link.intake_steps.push({ type: 'school_roi', label: 'School release' });
  expect((await state.run()).code).toBe(409);
  expect(state.update).not.toHaveBeenCalled();
});
it('preserves expired evidence instead of invoking destructive public expiration cleanup', async () => {
  const state = setup(); state.expired.mockReturnValue(true);
  expect((await state.run()).code).toBe(410); expect(state.deleteData).not.toHaveBeenCalled(); expect(state.update).not.toHaveBeenCalled();
});
it('stops a competing finalization that fails the atomic claim', async () => {
  const state = setup(); state.update.mockResolvedValueOnce(null);
  const result = await state.run(); expect(result.code).toBe(409); expect(result.body.error.message).toContain('submitted elsewhere');
});
