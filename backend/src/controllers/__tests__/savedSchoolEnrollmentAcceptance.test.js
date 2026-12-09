import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ authorize: vi.fn(), load: vi.fn(), finalize: vi.fn(), audit: vi.fn(), delivery: vi.fn(), clients: vi.fn() }));
vi.mock('../../services/savedSchoolEnrollmentReview.service.js', () => ({ authorizeEnrollmentReview: m.authorize,
  positiveId: value => /^\d+$/.test(String(value)) && Number(value) > 0 ? Number(value) : null, loadSavedSchoolEnrollmentReview: m.load }));
vi.mock('../publicIntake.controller.js', () => ({ validateSavedSchoolEnrollment: vi.fn(), finalizePublicIntake: m.finalize }));
vi.mock('../../services/unfinishedDigitalForms.service.js', () => ({ getUnfinishedDigitalFormsSnapshot: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/UserActivityLog.model.js', () => ({ default: { logActivity: m.audit } }));
vi.mock('../../models/IntakeSubmissionClient.model.js', () => ({ default: { listBySubmissionId: m.clients } }));
vi.mock('../../services/packetCompletionNotification.service.js', () => ({ readPacketCompletionDelivery: m.delivery }));
vi.mock('../../services/schoolEnrollmentRecovery.service.js', () => ({ recoverSchoolEnrollment: vi.fn(async args => ({ action: args.action, reason: args.reason, auditId: args.actor.id })) }));
import { acceptSavedEnrollment, getSubmissionReadiness, recoverSavedSchoolEnrollment } from '../unfinishedDigitalForms.controller.js';
import { staffEnrollmentAcceptance } from '../../services/staffEnrollmentAcceptanceContext.js';
let req, res, next, loaded;
beforeEach(() => {
  vi.clearAllMocks();
  req = { user: { id: 7, role: 'support' }, params: { submissionId: '42' }, query: {}, body: { agencyId: 2, revision: 'reviewed-revision', reviewed: true },
    ip: '192.0.2.1', get: () => 'Synthetic staff browser', headers: {} };
  res = { status: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis(), json: vi.fn() }; next = vi.fn();
  loaded = { submission: { id: 42, status: 'consented', session_token: 'FAMILY-SECRET' }, link: { id: 4, organization_id: 36, public_key: 'PUBLIC-LINK' },
    payload: { submissionId: 42, guardian: { email: 'parent@example.test' }, intakeData: { clients: [{ fullName: 'Synthetic Child', dateOfBirth: '2015-01-01' }] } },
    review: { submissionId: 42, ready: true, status: 'ready', revision: 'reviewed-revision', automaticEmailAllowed: true, problems: [] } };
  m.authorize.mockResolvedValue(); m.load.mockImplementation(async () => loaded); m.audit.mockResolvedValue({ id: 91 }); m.delivery.mockResolvedValue(null); m.clients.mockResolvedValue([]);
  m.finalize.mockImplementation(async (request, response) => {
    expect(staffEnrollmentAcceptance(request, 42, 4)).toMatchObject({ staffUserId: 7, agencyId: 2, revision: 'reviewed-revision' });
    expect(request.user).toBe(req.user); expect(request.body).toBe(loaded.payload); expect(request.body.sessionToken).toBeUndefined();
    loaded.submission.status = 'submitted'; loaded.review = { ...loaded.review, ready: false, status: 'submitted' };
    response.json({ success: true, submission: { session_token: 'FAMILY-SECRET' }, downloadUrl: 'SIGNED-PRIVATE-URL' });
  });
});
it('accepts using the real staff identity and returns a receipt without the native response credentials', async () => {
  await acceptSavedEnrollment(req, res, next);
  expect(next).not.toHaveBeenCalled(); expect(m.finalize).toHaveBeenCalledOnce();
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, agencyId: 2, metadata: expect.objectContaining({ phase: 'requested', submissionId: 42 }) }));
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ accepted: true, review: expect.objectContaining({ status: 'submitted', packetStatus: 'processing', confirmation: null }) }));
  expect(JSON.stringify(res.json.mock.calls)).not.toMatch(/FAMILY-SECRET|SIGNED-PRIVATE-URL|sessionToken/);
});
it('uses an already submitted retry as a status read without another finalization or email', async () => {
  loaded.submission.status = 'submitted'; loaded.review.status = 'submitted'; loaded.review.ready = false;
  m.delivery.mockResolvedValue({ status: 'queued', sent: false });
  await acceptSavedEnrollment(req, res, next);
  expect(m.finalize).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ alreadySubmitted: true, review: expect.objectContaining({ confirmation: { status: 'queued', sent: false } }) }));
});
it.each(['changed', undefined])('holds a stale/missing review revision %s', async revision => {
  req.body.revision = revision; await acceptSavedEnrollment(req, res, next);
  expect(res.status).toHaveBeenCalledWith(409); expect(m.finalize).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
});
it('holds incomplete forms even when the browser requests acceptance', async () => {
  loaded.review.ready = false; loaded.review.problems = ['Missing parent signature'];
  await acceptSavedEnrollment(req, res, next); expect(res.status).toHaveBeenCalledWith(409); expect(m.finalize).not.toHaveBeenCalled();
});
it('stops before answers or finalization when agency access is denied', async () => {
  m.authorize.mockRejectedValueOnce(Object.assign(new Error('Access denied'), { status: 403 }));
  await acceptSavedEnrollment(req, res, next); expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })); expect(m.load).not.toHaveBeenCalled(); expect(m.finalize).not.toHaveBeenCalled();
});
it('fails closed before submission when audit recording fails', async () => {
  m.audit.mockRejectedValueOnce(new Error('Audit storage unavailable'));
  await acceptSavedEnrollment(req, res, next); expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Audit storage unavailable' })); expect(m.finalize).not.toHaveBeenCalled();
});
it('returns a native validation error without claiming a successful enrollment', async () => {
  m.finalize.mockImplementationOnce(async (_, response) => response.status(409).json({ error: { message: 'Enrollment changed' } }));
  await acceptSavedEnrollment(req, res, next); expect(res.status).toHaveBeenCalledWith(409); expect(res.json).toHaveBeenCalledWith({ error: { message: 'Enrollment changed' } });
});
it('does not accept overridden parent answers from the staff body', async () => {
  req.body.guardian = { email: 'attacker@example.test' }; req.body.sessionToken = 'FORGED-TOKEN'; req.body.intakeData = { forged: true };
  await acceptSavedEnrollment(req, res, next); expect(m.finalize.mock.calls[0][0].body).toBe(loaded.payload);
});
it('limits read-only batch checks and does not partially return foreign tenant answers', async () => {
  req.body.submissionIds = Array.from({ length: 11 }, (_, index) => index + 1);
  await getSubmissionReadiness(req, res, next); expect(res.status).toHaveBeenCalledWith(400); expect(m.load).not.toHaveBeenCalled();
  req.body.submissionIds = [42, 99]; m.load.mockResolvedValueOnce(loaded).mockRejectedValueOnce(Object.assign(new Error('Not found in agency'), { status: 404 }));
  await getSubmissionReadiness(req, res, next); expect(res.json).toHaveBeenCalledTimes(1); // only the earlier validation error
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }));
});

it('uses the authorized staff identity to record a recovery action', async () => {
  req.body = { agencyId: 2, action: 'follow_up', reason: 'system_interruption', actorId: 999 };
  await recoverSavedSchoolEnrollment(req, res, next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith({ action: 'follow_up', reason: 'system_interruption', auditId: 7 });
});
