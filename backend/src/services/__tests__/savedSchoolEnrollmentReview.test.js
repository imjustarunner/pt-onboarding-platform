import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), agencies: vi.fn(), submission: vi.fn(), link: vi.fn(), master: vi.fn(), documents: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: m.agencies } }));
vi.mock('../../models/IntakeSubmission.model.js', () => ({ default: { findById: m.submission } }));
vi.mock('../../models/IntakeLink.model.js', () => ({ default: { findById: m.link } }));
vi.mock('../../models/IntakeSubmissionDocument.model.js', () => ({ default: { listBySubmissionId: m.documents } }));
vi.mock('../../models/AgencySchoolIntakeMaster.model.js', () => ({ default: { findByAgencyLanguage: m.master }, sanitizeSchoolMasterStepsAsync: async steps => steps, resolveMasterDocumentIds: async () => [] }));
vi.mock('../unfinishedDigitalForms.service.js', () => ({ agencyMatchSql: () => 'resolved_agency_id = ?' }));
import { authorizeEnrollmentReview, positiveId, savedEnrollmentPayload, savedEnrollmentProblems, savedEnrollmentRevision, loadSavedSchoolEnrollmentReview } from '../savedSchoolEnrollmentReview.service.js';
import { staffEnrollmentAcceptance, withStaffEnrollmentAcceptance, staffAcceptanceMetadata, preserveStaffAcceptance } from '../staffEnrollmentAcceptanceContext.js';
const signed = () => ({ acknowledged: true, signatureData: 'SAVED-FAMILY-SIGNATURE', signerEmail: 'parent@example.test', contentHash: 'edition-1' });
const link = () => ({ id: 4, organization_id: 36, scope_type: 'school', form_type: 'intake', is_active: 1, create_client: 1, create_guardian: 1, intake_steps: [
  { type: 'packet_informed_group_consent', label: 'Informed consent' }, { type: 'insurance_info' }
] });
function submission() {
  return { id: 42, status: 'consented', intake_link_id: 4, intake_data_hash: 'hash-original', school_organization_id: 36,
    signer_email: 'parent@example.test', consent_given_at: '2026-12-01T16:00:00Z', session_token: 'PRIVATE-FAMILY-SESSION', draft_expires_at: '2099-01-01',
    intake_data: { clients: [{ firstName: 'Synthetic', lastName: 'Child', dateOfBirth: '2015-01-01' }], guardian: { firstName: 'Synthetic', lastName: 'Parent', email: 'parent@example.test' },
      responses: { submission: { insuranceInfo: { primary: { insurerName: 'Carrier', memberId: 'QA-MEMBER' }, clientCoverages: [{ clientIndex: 0, confirmed: true }], authorizationSignature: 'Synthetic Parent' } }, clients: [{}] },
      progressSnapshot: { currentFlowStepId: 'school_enrollment_review', sessionToken: 'PRIVATE-FAMILY-SESSION', savedAt: '2026-12-01T17:00:00Z', embeddedPacketSections: { informed_group_consent: signed() } } } };
}
beforeEach(() => {
  vi.clearAllMocks();
  m.execute.mockResolvedValue([[{ id: 42, intake_link_id: 4 }]]); m.agencies.mockResolvedValue([{ id: 2, is_active: 1 }]);
  m.submission.mockResolvedValue(submission()); m.link.mockResolvedValue(link()); m.master.mockResolvedValue({ id: 1, version: 3, intake_steps: link().intake_steps }); m.documents.mockResolvedValue([]);
});
describe('saved enrollment evidence', () => {
  it('restores exact saved agreements and names without using the family credential', () => {
    const original = submission(); const payload = savedEnrollmentPayload(original);
    expect(payload.clients[0].fullName).toBe('Synthetic Child');
    expect(payload.intakeData.packetSections.informed_group_consent.signatureData).toBe('SAVED-FAMILY-SIGNATURE');
    expect(JSON.stringify(payload)).not.toContain('PRIVATE-FAMILY-SESSION');
    expect(original.intake_data.progressSnapshot.sessionToken).toBe('PRIVATE-FAMILY-SESSION');
    expect(savedEnrollmentProblems(original, link(), payload)).toEqual([]);
  });
  it.each([
    ['missing consent', sub => { sub.consent_given_at = null; }, /electronic-signature consent/],
    ['expired access', sub => { sub.draft_expires_at = '2020-01-01'; }, /expired/],
    ['ended session', sub => { sub.session_token = null; }, /ended this session/],
    ['changed recipient', sub => { sub.intake_data.guardian.email = 'other@example.test'; }, /parent email differs/],
    ['missing signature', sub => { sub.intake_data.progressSnapshot.embeddedPacketSections = {}; }, /review and sign/],
    ['bound portal', sub => { sub.intake_data.portalEnrollment = { userId: 4 }; }, /original family workflow/],
    ['partial existing client', sub => { sub.client_id = 22; }, /original family workflow/],
    ['incomplete child', sub => { sub.intake_data.clients[0].dateOfBirth = ''; }, /Every child/],
    ['invalid calendar date', sub => { sub.intake_data.clients[0].dateOfBirth = '2015-02-31'; }, /Every child/],
    ['already submitted', sub => { sub.status = 'submitted'; }, /already submitted/]
  ])('holds %s without fabricating answers', (_, change, pattern) => {
    const sub = submission(); change(sub);
    expect(savedEnrollmentProblems(sub, link(), savedEnrollmentPayload(sub)).join(' ')).toMatch(pattern);
  });
  it('checks each sibling rather than treating the first child as the whole enrollment', () => {
    const sub = submission(); sub.intake_data.clients.push({ firstName: 'Sibling', lastName: 'Child', dateOfBirth: '2017-01-01' });
    sub.intake_data.progressSnapshot.multiClientPlan = { consentAccepted: true, consentAcceptedAt: '2026-12-01T17:00:00Z' };
    expect(savedEnrollmentProblems(sub, link(), savedEnrollmentPayload(sub))).toEqual([]);
    sub.intake_data.progressSnapshot.multiClientPlan.consentAccepted = false;
    expect(savedEnrollmentProblems(sub, link(), savedEnrollmentPayload(sub)).join(' ')).toMatch(/every child/);
  });
  it('holds missing required child responses but accepts a false answer to a text/select question', () => {
    const sub = submission(), form = link();
    form.intake_steps.push({ type: 'questions', audience: 'client', fields: [{ key: 'ready', label: 'Child response', required: true, type: 'select', scope: 'client' }] });
    expect(savedEnrollmentProblems(sub, form, savedEnrollmentPayload(sub)).join(' ')).toContain('Child 1: Child response');
    sub.intake_data.responses.clients[0].ready = false;
    expect(savedEnrollmentProblems(sub, form, savedEnrollmentPayload(sub))).toEqual([]);
  });
  it('shows insurance follow-up without holding an otherwise complete enrollment', async () => {
    const sub = submission();
    delete sub.intake_data.responses.submission.insuranceInfo;
    m.submission.mockResolvedValue(sub);
    const validate = vi.fn().mockResolvedValue({ insuranceDeferred: true, communicationsDeferred: true });
    const { review } = await loadSavedSchoolEnrollmentReview({ agencyId: 2, submissionId: sub.id, validate });
    expect(review).toMatchObject({ ready: true, insuranceFollowUp: true, communicationsFollowUp: true });
  });
  it('recognizes a school enrollment with a legacy create_guardian flag', () => {
    const sub = submission();
    expect(savedEnrollmentProblems(sub, { ...link(), create_guardian: 0 }, savedEnrollmentPayload(sub))).toEqual([]);
  });
  it('binds review revisions to recipient and answers even if an old row hash was not updated', () => {
    const sub = submission(), revision = savedEnrollmentRevision(sub);
    sub.intake_data.guardian.email = 'changed@example.test'; expect(savedEnrollmentRevision(sub)).not.toBe(revision);
  });
});
describe('agency access and read-only readiness', () => {
  it.each(['client_guardian', 'school_staff', 'provider', 'staff', 'provider_plus'])('rejects %s before loading memberships', async role => {
    await expect(authorizeEnrollmentReview({ id: 7, role }, 2)).rejects.toMatchObject({ status: 403 }); expect(m.agencies).not.toHaveBeenCalled();
  });
  it('requires membership even when admin middleware permits the role', async () => {
    m.agencies.mockResolvedValue([{ id: 3, is_active: 1 }]);
    await expect(authorizeEnrollmentReview({ id: 7, role: 'admin', agencyId: 2 }, 2)).rejects.toMatchObject({ status: 403 });
  });
  it.each(['2x', '-2', '0', '1.5', '9007199254740993'])('rejects malformed ID %s', value => expect(positiveId(value)).toBeNull());
  it('proves scope before decrypting any saved family answers', async () => {
    m.execute.mockResolvedValue([[]]);
    await expect(loadSavedSchoolEnrollmentReview({ agencyId: 2, submissionId: 99, validate: vi.fn() })).rejects.toMatchObject({ status: 404 });
    expect(m.submission).not.toHaveBeenCalled();
  });
  it('runs native validation and returns only a safe staff projection', async () => {
    const validate = vi.fn(); const { review } = await loadSavedSchoolEnrollmentReview({ agencyId: 2, submissionId: 42, validate });
    expect(validate).toHaveBeenCalledOnce(); expect(review).toMatchObject({ ready: true, childNames: ['Synthetic Child'] });
    expect(JSON.stringify(review)).not.toMatch(/PRIVATE-FAMILY-SESSION|SAVED-FAMILY-SIGNATURE|QA-MEMBER/);
  });
  it('holds a changed edition and never creates a master or signs again', async () => {
    const validate = vi.fn().mockRejectedValue(Object.assign(new Error('The agreement has changed.'), { status: 409 }));
    const { review } = await loadSavedSchoolEnrollmentReview({ agencyId: 2, submissionId: 42, validate });
    expect(review).toMatchObject({ ready: false, problems: ['The agreement has changed.'] });
  });
  it('reports infrastructure failures as errors instead of family mistakes', async () => {
    await expect(loadSavedSchoolEnrollmentReview({ agencyId: 2, submissionId: 42, validate: async () => { throw new Error('database unavailable'); } })).rejects.toThrow('database unavailable');
  });
});
it('cannot establish staff acceptance from a public body/header and binds the trusted context to staff, link and submission', async () => {
  const req = { user: { id: 7 }, body: { staffAcceptance: true }, headers: { 'x-staff-acceptance': '1' } };
  expect(staffEnrollmentAcceptance(req, 42, 4)).toBeNull();
  await withStaffEnrollmentAcceptance(req, { staffUserId: 7, submissionId: 42, linkId: 4 }, async () => {
    expect(staffEnrollmentAcceptance(req, 42, 4)).toBeTruthy(); expect(staffEnrollmentAcceptance(req, 43, 4)).toBeNull();
    req.user = { id: 8 }; expect(staffEnrollmentAcceptance(req, 42, 4)).toBeNull();
  });
  req.user = { id: 7 }; expect(staffEnrollmentAcceptance(req, 42, 4)).toBeNull();
});

it('holds missing waiver signatures and preserves an explicit emergency-contact decline', () => {
  const sub = submission(), form = link(); form.intake_steps.push({ type: 'guardian_waiver', sectionKeys: ['emergency_contacts'] });
  expect(savedEnrollmentProblems(sub, form, savedEnrollmentPayload(sub)).join(' ')).toMatch(/emergency contacts waiver/);
  sub.intake_data.responses.submission.guardianWaiverIntake = { clients: [{ sections: { emergency_contacts: { payload: { declineEmergencyContacts: true } } } }] };
  expect(savedEnrollmentProblems(sub, form, savedEnrollmentPayload(sub))).toEqual([]);
});
it('does not treat a signed optional waiver as permission to invent a missing pickup phone', () => {
  const sub = submission(), form = link(); form.intake_steps.push({ type: 'guardian_waiver', sectionKeys: ['pickup_authorization'] });
  sub.intake_data.responses.submission.guardianWaiverIntake = { clients: [{ sections: { pickup_authorization: {
    signatureData: 'SAVED-FAMILY-SIGNATURE', consentAcknowledged: true, intentToSign: true, payload: { authorizedPickups: [{ name: 'Contact', phone: '123' }] }
  } } }] };
  expect(savedEnrollmentProblems(sub, form, savedEnrollmentPayload(sub)).join(' ')).toMatch(/pickup authorization waiver/);
});
it('holds a specialized or new form step instead of guessing that it was completed', () => {
  const sub = submission(), form = link(); form.intake_steps.push({ type: 'registration' });
  expect(savedEnrollmentProblems(sub, form, savedEnrollmentPayload(sub)).join(' ')).toMatch(/original family completion workflow/);
});

it('makes staff acceptance a server-owned envelope field and preserves a completed historical annotation', async () => {
  const forged = { staffUserId: 7, acceptedAt: 'forged' };
  expect(staffAcceptanceMetadata(forged)).toBeNull();
  expect(preserveStaffAcceptance(null, { answers: 'saved', staffAcceptance: forged }, forged)).toEqual({ answers: 'saved' });
  const req = { user: { id: 7 } }, context = { staffUserId: 7, submissionId: 42, linkId: 4, acceptedAt: '2026-12-09T17:00:00Z', revision: 'real-review' };
  let stored;
  await withStaffEnrollmentAcceptance(req, context, async () => {
    stored = preserveStaffAcceptance(null, { staffAcceptance: forged }, context);
    expect(stored.staffAcceptance).toMatchObject({ acceptedAt: '2026-12-09T17:00:00Z', reviewedRevision: 'real-review' });
  });
  expect(preserveStaffAcceptance(stored, { staffAcceptance: forged }).staffAcceptance).toEqual(stored.staffAcceptance);
  expect(staffAcceptanceMetadata(context)).toBeNull();
});

it.each([{ child_dob: '2017-02-03' }, { client_first: 'Different' }])('holds inconsistent saved child identity %j', answer => {
  const sub = submission(); sub.intake_data.responses.clients = [answer];
  expect(savedEnrollmentProblems(sub, link(), savedEnrollmentPayload(sub)).join(' ')).toMatch(/identity and questionnaire details conflict/);
});
