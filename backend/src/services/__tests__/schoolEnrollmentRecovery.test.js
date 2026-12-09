import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ findSubmission: vi.fn(), findLink: vi.fn(), execute: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: mocks.execute }, onTableWrite: vi.fn() }));
vi.mock('../../models/IntakeSubmission.model.js', () => ({ default: { findById: mocks.findSubmission } }));
vi.mock('../../models/IntakeLink.model.js', () => ({ default: { findById: mocks.findLink } }));
vi.mock('../enrollmentPortalEmail.service.js', () => ({ sendEnrollmentPortalEmail: vi.fn() }));
import { createSchoolEnrollmentRecovery, recoverySessionHash, SCHOOL_RECOVERY_EMAIL } from '../schoolEnrollmentRecovery.service.js';
import { enrollmentReminderDeliveryGate } from '../enrollmentReminderDelivery.service.js';
import { describeSavedEnrollmentProgress } from '../unfinishedDigitalForms.service.js';
const input = { agencyId: 2, submissionId: 42, actor: { id: 9 }, action: 'email_resume', reason: 'system_interruption', recipient: 'parent@example.test' };
const link = { id: 8, organization_id: 6, scope_type: 'school', public_key: 'example-school-form', is_active: 1 };
const row = () => ({ id: 42, status: 'consented', intake_link_id: 8, school_organization_id: 6, signer_email: 'parent@example.test',
  session_token: 'synthetic-private-session', draft_expires_at: new Date(Date.now() + 3600000), intake_data_hash: 'saved',
  intake_data: { guardian: { email: 'parent@example.test' }, progressSnapshot: { currentFlowStepId: 'insurance_info' } } });
let submission, connection, db, send, activities, communications, recover;
beforeEach(() => {
  vi.resetAllMocks(); submission = row();
  connection = { execute: vi.fn(async sql => sql.includes('GET_LOCK') ? [[{ acquired: 1 }]]
    : sql.startsWith('UPDATE') ? [{ affectedRows: 1 }] : [[]]), release: vi.fn() };
  db = { execute: vi.fn(async () => [[{ intake_link_id: 8 }]]), getConnection: vi.fn(async () => connection) };
  send = vi.fn(async () => ({ sent: true, id: 'synthetic-receipt' }));
  activities = { logActivity: vi.fn(async () => ({ id: 20 })) };
  communications = { create: vi.fn(async () => ({ id: 73 })), updateDeliveryStatus: vi.fn() };
  mocks.findSubmission.mockImplementation(async () => submission); mocks.findLink.mockResolvedValue(link);
  recover = createSchoolEnrollmentRecovery({ db, activities, communications, send, agencies: { findById: async () => ({ id: 2, slug: 'itsco' }) } });
});
it('emails the exact saved recipient and identifies the interruption without returning the private link', async () => {
  const result = await recover(input);
  expect(result).toMatchObject({ deliveryStatus: 'sent', communicationId: 73, auditId: 20 });
  expect(JSON.stringify(result)).not.toContain(submission.session_token);
  expect(send.mock.calls[0][0]).toMatchObject({ to: input.recipient, generatedByUserId: 9, templateType: SCHOOL_RECOVERY_EMAIL });
  expect(send.mock.calls[0][0].text).toContain('a technical issue may have interrupted');
  expect(new URL(send.mock.calls[0][0].linkUrl).searchParams.get('session')).toBe(submission.session_token);
  expect(communications.create.mock.calls[0][0].body).not.toContain(submission.session_token);
});
it('reopens expired access to the same saved record without changing answers, consent or recipient', async () => {
  submission.draft_expires_at = new Date(Date.now() - 1);
  const result = await recover(input);
  const [sql, values] = connection.execute.mock.calls.find(([query]) => query.includes('UPDATE intake_submissions'));
  expect(sql).toContain('SET s.draft_expires_at=?');
  expect(sql).toContain('s.intake_data_hash <=> ?');
  expect(sql).toContain('s.reminder_opt_out_at <=> ?');
  expect(values.slice(1, 7)).toEqual([42, 8, 2, submission.session_token, 'saved', submission.draft_expires_at]);
  expect(Date.parse(result.expiresAt)).toBeGreaterThan(Date.now() + 71 * 3600000);
});
it('honors the sender hold and reuses an existing pending receipt before touching access', async () => {
  connection.execute.mockResolvedValueOnce([[{ acquired: 1 }]]).mockResolvedValueOnce([[{ id: 81, delivery_status: 'pending' }]]);
  expect(await recover(input)).toMatchObject({ communicationId: 81, deliveryStatus: 'pending', alreadyRequested: true });
  expect(send).not.toHaveBeenCalled(); expect(activities.logActivity).not.toHaveBeenCalled();
});
it.each([
  { status: 'submitted' }, { session_token: null }, { signer_email: 'changed@example.test' }, { reminder_opt_out_at: new Date() },
  { intake_data: { responses: { submission: { communicationPreferences: { noAutomaticEmail: true } } } } }
])('protects saved recipient and session checks %j', async change => {
  Object.assign(submission, change);
  await expect(recover(input)).rejects.toMatchObject({ status: 409 });
  expect(send).not.toHaveBeenCalled();
});
it('records a reason and the actor for staff follow-up even without a saved family email', async () => {
  submission.signer_email = null;
  expect(await recover({ ...input, action: 'follow_up' })).toMatchObject({ action: 'follow_up', reason: 'system_interruption', auditId: 20 });
  expect(activities.logActivity).toHaveBeenCalledWith(expect.objectContaining({ userId: 9, agencyId: 2, metadata: expect.objectContaining({ submissionId: 42 }) }));
  expect(send).not.toHaveBeenCalled(); expect(communications.create).not.toHaveBeenCalled();
});
it('rejects cross-agency access before reading private data', async () => {
  db.execute.mockResolvedValue([[]]);
  await expect(recover(input)).rejects.toMatchObject({ status: 404 });
  expect(mocks.findSubmission).not.toHaveBeenCalled();
});
it('checks an approved queued email against its original recipient and the live session', async () => {
  const recipient_address = input.recipient;
  const metadata = { auditId: 20, intakeSubmissionId: 42, intakeLinkId: 8, recoveryReason: input.reason, recoverySessionHash: recoverySessionHash(submission.session_token) };
  mocks.execute.mockImplementation(async sql => sql.includes('user_communications') ? [[{ recipient_address, metadata }]] : [[{ intake_link_id: 8 }]]);
  const request = { agencyId: 2, existingCommunicationId: 73, templateType: SCHOOL_RECOVERY_EMAIL, to: recipient_address };
  expect(await enrollmentReminderDeliveryGate(request)).toEqual({ allowed: true });
  expect((await enrollmentReminderDeliveryGate({ ...request, to: 'wrong@example.test' })).allowed).toBe(false);
  submission.session_token = 'different-synthetic-session';
  expect((await enrollmentReminderDeliveryGate(request)).allowed).toBe(false);
  submission.session_token = 'synthetic-private-session'; submission.status = 'submitted';
  expect((await enrollmentReminderDeliveryGate(request)).allowed).toBe(false);
});
it('uses the saved step and child number without exposing answers or session data', () => {
  const data = { progressSnapshot: { currentFlowStepId: 'child_questions__c1', currentFlowIndex: 3,
    step: 2, flowProgress: { page: 4, total: 11 }, sessionToken: 'private fixture' } };
  expect(describeSavedEnrollmentProgress(data, [{ id: 'child_questions', label: 'Questions' }]))
    .toEqual({ status: 'in_progress', pageName: 'Questions (child 2)', pageNumber: 4, pageTotal: 11 });
  delete data.progressSnapshot.flowProgress;
  expect(describeSavedEnrollmentProgress(data)).toMatchObject({ pageNumber: 4, pageTotal: null });
  expect(describeSavedEnrollmentProgress({}).status).toBe('started');
  expect(describeSavedEnrollmentProgress({ progressStep: 2, currentFlowIndex: 4,
    responses: { submission: { completedSchoolChildSteps: ['questions__c0', 'details__c1', 'questions__c0'] } } }))
    .toMatchObject({ status: 'in_progress', pageNumber: 5, pageTotal: null, childPageCounts: { 0: 1, 1: 1 } });
  expect(describeSavedEnrollmentProgress({ progressSnapshot: { step: 1, currentFlowStepId: 'questions' } }))
    .toMatchObject({ status: 'in_progress', pageName: 'Parent details and consent', pageNumber: null });
});
