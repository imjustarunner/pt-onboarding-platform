import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execute: vi.fn(), agency: vi.fn(), identity: vi.fn(), send: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: mocks.execute } }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: mocks.agency } }));
vi.mock('../../models/EmailSenderIdentity.model.js', () => ({ default: { findByAgencyAndIdentityKey: mocks.identity } }));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js', () => ({ sendEmailFromIdentity: mocks.send }));
import { learningAssignmentEmail, processLearningAssignmentNotices } from '../learningAssignmentNotice.service.js';

const agency = { id: 2, name: 'ITSCO', slug: 'itsco', color_palette: { primary: '#135543' } };
const notice = {
  id: 7, agency_id: 2, user_id: 12, assigned_by_user_id: 4, title: 'Mandated Reporting', first_name: 'Learner',
  work_email: 'learner@example.test', email: 'personal@example.test', actor_first_name: 'Example',
  actor_last_name: 'Supervisor', profile_photo_path: 'profiles/example.jpg', is_supervisor: 1
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('PUBLIC_APP_URL', 'https://plottwisthq.com');
  vi.stubEnv('BACKEND_PUBLIC_URL', '');
  vi.stubEnv('BACKEND_URL', '');
});
afterEach(() => vi.unstubAllEnvs());

it('reuses the references layout, includes the supervisor photo and links to signed-in My Training', () => {
  const email = learningAssignmentEmail({
    agency, firstName: 'Learner', title: 'A & B', assignerName: 'Example <Supervisor>',
    isSupervisor: true, photoPath: notice.profile_photo_path
  });
  expect(email.html).toContain('plotline-primary-transparent.png');
  expect(email.html).toContain('Your supervisor');
  expect(email.html).toContain('Example &lt;Supervisor&gt;');
  expect(email.html).toContain('/uploads/profiles/example.jpg');
  expect(email.html).toContain('/my-learning?learning=assigned');
  expect(email.text).toContain('My Training on your dashboard');
});

it('sends the claimed assignment once using a sender from its company', async () => {
  mocks.execute.mockResolvedValueOnce([[notice]]).mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([{ affectedRows: 1 }]);
  mocks.agency.mockResolvedValue(agency);
  mocks.identity.mockResolvedValue({ id: 17, agency_id: 2, from_email: 'people@example.test' });
  mocks.send.mockResolvedValue({ id: 'test-message' });
  await processLearningAssignmentNotices();
  expect(mocks.send).toHaveBeenCalledOnce();
  expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
    senderIdentityId: 17, to: 'learner@example.test', generatedByUserId: 4, userId: 12, templateType: 'learning_assignment'
  }));
  expect(mocks.execute).toHaveBeenLastCalledWith(expect.stringContaining("assignment_email_status = 'sending'"), ['sent', 7]);
  mocks.execute.mockResolvedValueOnce([[notice]]).mockResolvedValueOnce([{ affectedRows: 0 }]);
  await processLearningAssignmentNotices();
  expect(mocks.send).toHaveBeenCalledOnce();
});


it.each([
  [{}, 'failed'],
  [null, 'failed'],
  [{ skipped: true, id: 'ignored' }, 'failed'],
  [{ blocked: true, id: 'ignored' }, 'failed'],
  [{ redirected: true, id: 'unverified-redirect' }, 'failed'],
  [{ queued: true, id: 'queue-is-not-delivery' }, 'pending'],
  [{ pendingApproval: true }, 'pending'],
  [{ id: 'provider-accepted' }, 'sent'],
  [{ messageId: 'alternate-provider-receipt' }, 'sent'],
  [{ id: '' }, 'failed']
])('requires an actual accepted transport receipt for %j', async (result, status) => {
  mocks.execute.mockResolvedValueOnce([[notice]]).mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([{ affectedRows: 1 }]);
  mocks.agency.mockResolvedValue(agency);
  mocks.identity.mockResolvedValue({ id: 17, agency_id: 2, from_email: 'people@example.test' });
  mocks.send.mockResolvedValue(result);
  await processLearningAssignmentNotices();
  expect(mocks.execute).toHaveBeenLastCalledWith(expect.stringContaining("assignment_email_status = 'sending'"), [status, 7]);
  expect(mocks.execute.mock.calls[0][0]).toContain('u.terminated_at IS NULL');
  expect(mocks.execute.mock.calls[0][0]).toContain('is_assistant_account');
});
