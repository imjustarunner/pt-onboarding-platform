import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  execute: vi.fn(),
  envelope: vi.fn(),
  approval: vi.fn(),
  deliver: vi.fn(),
  log: vi.fn(),
  sent: vi.fn(),
  gmail: vi.fn()
}));

vi.mock('../../config/database.js', () => ({ default: { execute: m.execute }, onTableWrite: vi.fn() }));
vi.mock('../guardianSmsFailureTracking.service.js', () => ({ assertGuardianFailureEmailEnvelope: m.envelope }));
vi.mock('../unifiedEmail/gmailClient.js', () => ({ getGmailClient: m.gmail, getImpersonatedUser: () => 'automation@example.test' }));
vi.mock('../unifiedEmail/verifiedSender.js', () => ({ assertVerifiedGmailSender: async () => {} }));
vi.mock('../workspaceMimeDelivery.js', () => ({ deliverWorkspaceMime: m.deliver }));
vi.mock('../emailSettings.service.js', () => ({
  getEmailSendingMode: async () => 'all',
  isEmailNotificationsEnabled: async () => true,
  emailRequiresAdminApproval: m.approval
}));
vi.mock('../managedWorkspaceGroupAccess.service.js', () => ({ managedGroupEnvelope: async x => x }));
vi.mock('../priorityEventEmail.service.js', () => ({
  priorityEventEmailRecipient: async x => x,
  savePriorityEventInboxCopy: vi.fn(),
  PRIORITY_EVENT_EMAILS: new Set()
}));
vi.mock('../automationEmailOpsNotify.service.js', () => ({ notifyTestingInboxOfHeldEmail: async () => {} }));
vi.mock('../../models/EmailSenderIdentity.model.js', () => ({
  default: { findById: async () => ({ id: 7, agency_id: 2, identity_key: 'support', from_email: 'support@itsco.health', display_name: 'ITSCO' }) }
}));
vi.mock('../../models/UserCommunication.model.js', () => ({ default: { generateTrackingToken: () => null, setTrackingToken: vi.fn() } }));
vi.mock('../communicationLogging.service.js', () => ({ default: { logGeneratedCommunication: m.log, markAsSent: m.sent } }));
vi.mock('../routineParentEmailPause.service.js', () => ({ routineParentEmailGate: async () => ({ allowed: true }) }));
vi.mock('../emailComplianceFooter.service.js', () => ({
  assertRecipientAllowsEmail: async () => ({ allowed: true }),
  appendComplianceFooter: async x => x
}));
vi.mock('../schoolCommunicationContext.service.js', () => ({ isSchoolCommunication: async () => false }));
vi.mock('../misdirectedEmailReport.service.js', () => ({ createMisdirectedEmailReportLink: async () => null }));
vi.mock('../activityProtection.service.js', () => ({ protectOutboundEmail: async () => {} }));
vi.mock('../contactCommsLogging.service.js', () => ({ logContactCommunicationIfApplicable: async () => {} }));
vi.mock('../ssoEmailCopy.service.js', () => ({ withSsoSenderCopy: async () => null }));
vi.mock('../outboundEmailQuality.service.js', () => ({ validateOutboundEmailQuality: () => ({ ok: true }), formatQualityFlags: () => '' }));
vi.mock('../../utils/hogwartsTestEmail.js', () => ({
  buildTestInboxRedirectMetadata: () => ({}),
  extractEmailAddresses: () => [],
  rewriteHogwartsOutboundRecipient: async x => ({ ...x, redirected: false })
}));

import { sendEmailFromIdentity } from '../unifiedEmail/unifiedEmailSender.service.js';

const input = {
  senderIdentityId: 7,
  to: 'guardian@example.test',
  userId: 12,
  clientId: 44,
  templateType: 'guardian_sms_failure_notice',
  guardianSmsFailureNoticeId: 19,
  subject: 'SMS notifications require your action',
  text: 'Reply START to resume SMS reminders.',
  html: '<div data-portal-email="v2">Reply START to resume SMS reminders.</div>',
  source: 'auto'
};

beforeEach(() => {
  vi.clearAllMocks();
  m.envelope.mockResolvedValue(undefined);
  m.approval.mockResolvedValue(true);
  m.log.mockResolvedValue({ id: 88 });
  m.deliver.mockResolvedValue({ data: { id: 'synthetic-accepted', relay: { messageId: '<synthetic@example.test>' } } });
  m.sent.mockResolvedValue({});
  m.gmail.mockResolvedValue({});
  m.execute.mockImplementation(async sql => (sql.trim().startsWith('SELECT') ? [[]] : [{ affectedRows: 1 }]));
});

it('marks guardian SMS failure email held for approval as skipped with single [comm.id] param and does not deliver', async () => {
  expect(await sendEmailFromIdentity(input)).toMatchObject({ skipped: true, reason: 'requires_approval', communicationId: 88 });
  expect(m.envelope).toHaveBeenCalledWith({
    noticeId: 19,
    agencyId: 2,
    clientId: 44,
    userId: 12,
    to: 'guardian@example.test',
    cc: null,
    bcc: null
  });
  expect(m.deliver).not.toHaveBeenCalled();
  expect(m.execute).toHaveBeenCalledWith(
    "UPDATE user_communications SET delivery_status='skipped',error_message='SMS failure notice held: approval required' WHERE id=? AND sent_at IS NULL",
    [88]
  );
});
