import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  conversation: null, ticket: null, blocked: false,
  execute: vi.fn(), nativeSend: vi.fn(), ticketSend: vi.fn(), mailbox: vi.fn(),
  sync: vi.fn(), markTicketRead: vi.fn(),
  model: Object.fromEntries(['findById', 'listMessages', 'listParticipants', 'addMessage', 'update',
    'updateMessage', 'upsertParticipant', 'markRead', 'markUnread'].map(key => [key, vi.fn()]))
}));
vi.mock('../../config/database.js', () => ({ default: { execute: h.execute }, onTableWrite: vi.fn() }));
vi.mock('../../models/CommunicationConversation.model.js', () => ({ default: h.model }));
vi.mock('../../models/CommunicationInbox.model.js', () => ({ default: {
  findById: async () => ({ id: 4, agency_id: 2, sender_identity_id: 6, identity_key: 'personal_8', from_email: 'staff@example.test' })
} }));
vi.mock('../../models/UserCommunicationContact.model.js', () => ({ default: { isBlocked: async () => false } }));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js', () => ({ sendEmailFromIdentity: h.nativeSend }));
vi.mock('../supportTicketEmail.service.js', () => ({ sendSupportTicketEmailReply: h.ticketSend }));
vi.mock('../supportTicketRead.service.js', () => ({ markSupportTicketRead: h.markTicketRead }));
vi.mock('../emailSendMailbox.service.js', () => ({ resolveEmailSendMailbox: h.mailbox }));
vi.mock('../ticketEmailInboxAdapter.service.js', () => ({
  syncEmailTicketsToInbox: h.sync, buildConversationContext: async () => ({ linkedTo: {} })
}));
vi.mock('../channelInboxAdapter.service.js', () => ({ syncSmsAndCallsToInbox: vi.fn(), hydrateChannelMessages: async () => null }));
vi.mock('../unifiedInboxAi.service.js', () => ({ computeResponseTimeMetrics: vi.fn() }));
vi.mock('../communicationAttachments.service.js', () => ({ persistOutboundAttachments: vi.fn(), loadOutboundAttachments: async () => [] }));
vi.mock('../emailDeliveryChoice.service.js', () => ({ planEmailDelivery: vi.fn(), recordEmailDeliveryChoice: vi.fn() }));
vi.mock('../clinicalSmsSend.service.js', () => ({ sendClinicalSms: vi.fn(), parseSmsConversationTarget: vi.fn() }));
import { getConversationDetail, replyToConversation, updateConversation } from '../unifiedInbox.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  h.blocked = false;
  h.conversation = { id: 11, agency_id: 2, channel: 'email', support_ticket_id: 20,
    inbox_id: 4, inbox_identity_key: 'personal_8', inbox_kind: 'personal', inbox_owner_user_id: 8,
    owner_user_id: 8, subject: 'Synthetic thread', external_thread_id: 'thread-11', status: 'needs_reply' };
  h.ticket = { id: 20, agency_id: 2, source_channel: 'app' };
  h.execute.mockImplementation(async (sql, values) => {
    if (sql.includes('FROM support_tickets WHERE id=? AND agency_id <=> ?')) {
      return [h.ticket && values[0] === h.ticket.id && values[1] === h.ticket.agency_id ? [h.ticket] : []];
    }
    if (sql.includes('FROM communication_blocked_addresses')) return [h.blocked ? [{ id: 1 }] : []];
    if (sql.includes('SELECT MAX(id)')) return [[{ id: 70 }]];
    return [[]];
  });
  h.model.findById.mockImplementation(async () => ({ ...h.conversation }));
  h.model.listMessages.mockResolvedValue([{ id: 40, direction: 'inbound', channel: 'email',
    from: { email: 'family@example.test' }, internet_message_id: '<original@example.test>',
    body_text: 'Original email' }]);
  h.model.listParticipants.mockResolvedValue([{ email: 'family@example.test', is_primary: true }]);
  h.model.addMessage.mockResolvedValue(41);
  h.model.update.mockResolvedValue({});
  h.mailbox.mockResolvedValue({ identity: { id: 6 }, fromEmail: 'staff@example.test',
    displayName: 'Synthetic Staff', replyTo: 'staff@example.test' });
  h.nativeSend.mockResolvedValue({ sent: true, id: 'sent-41', threadId: 'thread-11' });
  h.ticketSend.mockResolvedValue({ sent: true, messageId: 71 });
});

it('sends a legacy app-linked email through the normal scoped mailbox and original thread', async () => {
  const result = await replyToConversation(11, { text: 'Synthetic reply', skipUndo: true }, { userId: 8 });
  expect(result).toMatchObject({ sent: true, messageId: 41 });
  expect(h.ticketSend).not.toHaveBeenCalled();
  expect(h.mailbox).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 2, userId: 8, inbox: expect.objectContaining({ id: 4 }) }));
  expect(h.nativeSend).toHaveBeenCalledWith(expect.objectContaining({ senderIdentityId: 6,
    generatedByUserId: 8, to: 'family@example.test', threadId: 'thread-11', inReplyTo: '<original@example.test>' }));
  expect(h.conversation.support_ticket_id).toBe(20);
  expect(h.model.update.mock.calls.some(([, patch]) => Object.hasOwn(patch, 'supportTicketId'))).toBe(false);
});

it('preserves blocked-recipient and mailbox authorization checks for a legacy app-linked email', async () => {
  h.blocked = true;
  await expect(replyToConversation(11, { text: 'Reply', skipUndo: true }, { userId: 8 })).rejects.toThrow('Blocked address');
  expect(h.nativeSend).not.toHaveBeenCalled();
  expect(h.model.addMessage).not.toHaveBeenCalled();
  h.blocked = false;
  h.mailbox.mockRejectedValueOnce(Object.assign(new Error('Sender permission denied'), { status: 403 }));
  await expect(replyToConversation(11, { text: 'Reply', skipUndo: true }, { userId: 8 })).rejects.toMatchObject({ status: 403 });
  expect(h.nativeSend).not.toHaveBeenCalled();
  expect(h.model.addMessage).not.toHaveBeenCalled();
});

it.each(['email', 'public_web'])('keeps the authoritative %s ticket sender and concurrency inputs', async source_channel => {
  h.ticket.source_channel = source_channel;
  const result = await replyToConversation(11, { text: 'Reply', clientRequestId: 'request-1', expectedLastMessageId: 70,
    senderIdentityId: 9, senderMode: 'staff', setStatus: 'resolved' }, { userId: 8 });
  expect(result).toMatchObject({ sent: true, ticketMessageId: 71 });
  expect(h.ticketSend).toHaveBeenCalledWith(expect.objectContaining({ ticketId: 20, actorUserId: 8,
    clientRequestId: 'request-1', expectedLastMessageId: 70, senderIdentityId: 9, desiredStatus: 'closed' }));
  expect(h.nativeSend).not.toHaveBeenCalled();
  expect(h.mailbox).not.toHaveBeenCalled();
});

it('keeps the existing department claim boundary for authoritative tickets', async () => {
  h.ticket.source_channel = 'email';
  Object.assign(h.conversation, { inbox_identity_key: 'billing', inbox_kind: 'shared', inbox_owner_user_id: null,
    inbox_from_email: 'billing@example.test' });
  await expect(replyToConversation(11, { text: 'Reply' }, { userId: 8 }))
    .rejects.toMatchObject({ status: 409, code: 'GROUP_EMAIL_READ_ONLY' });
  expect(h.ticketSend).not.toHaveBeenCalled();
  expect(h.nativeSend).not.toHaveBeenCalled();
});

it('does not fall back to native sending if an existing ticket belongs to another tenant or disappears', async () => {
  h.ticket.agency_id = 3;
  await expect(replyToConversation(11, { text: 'Reply' }, { userId: 8 })).rejects.toMatchObject({ status: 409 });
  h.ticket = null;
  await expect(replyToConversation(11, { text: 'Reply' }, { userId: 8 })).rejects.toMatchObject({ status: 409 });
  expect(h.nativeSend).not.toHaveBeenCalled();
  expect(h.ticketSend).not.toHaveBeenCalled();
});

it('opens and marks a legacy app-linked email itself read without syncing unrelated ticket history', async () => {
  const result = await getConversationDetail(11, { userId: 8 });
  expect(result.conversation).toMatchObject({ support_ticket_id: 20, ticket_relationship: 'related_followup', is_ticketed_group: false });
  expect(result.ticketThreadRevision).toBeNull();
  expect(h.sync).not.toHaveBeenCalled();
  expect(h.markTicketRead).not.toHaveBeenCalled();
  expect(h.model.markRead).toHaveBeenCalledWith(11, 8);
});

it('retains authoritative ticket revision and read tracking', async () => {
  h.ticket.source_channel = 'email';
  const result = await getConversationDetail(11, { userId: 8 });
  expect(result.ticketThreadRevision).toBe(70);
  expect(h.sync).toHaveBeenCalledWith({ agencyId: 2, ticketId: 20, limit: 1 });
  expect(h.markTicketRead).toHaveBeenCalledWith({ ticketId: 20, userId: 8 });
  expect(h.model.markRead).not.toHaveBeenCalled();
});

it('updates the legacy email status without mutating the related ticket', async () => {
  await updateConversation(11, { status: 'resolved', markRead: true }, { userId: 8 });
  expect(h.model.update).toHaveBeenCalledWith(11, { status: 'resolved' });
  expect(h.markTicketRead).not.toHaveBeenCalled();
  expect(h.execute.mock.calls.some(([sql]) => /UPDATE support_tickets/.test(sql))).toBe(false);
});

it('keeps internal notes on legacy app-linked email out of ticket transport', async () => {
  const result = await replyToConversation(11, { mode: 'internal', text: 'Private synthetic note' }, { userId: 8 });
  expect(result).toMatchObject({ sent: false, internal: true });
  expect(h.model.addMessage).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 11, direction: 'internal', isInternalNote: true }));
  expect(h.nativeSend).not.toHaveBeenCalled();
  expect(h.ticketSend).not.toHaveBeenCalled();
});

it('retains the prior nonemail linked-ticket read behavior', async () => {
  h.conversation.channel = 'call';
  await getConversationDetail(11, { userId: 8 });
  expect(h.markTicketRead).toHaveBeenCalledWith({ ticketId: 20, userId: 8 });
  expect(h.model.markRead).not.toHaveBeenCalled();
  h.markTicketRead.mockClear();
  await updateConversation(11, { markUnread: true }, { userId: 8 });
  expect(h.markTicketRead).toHaveBeenCalledWith({ ticketId: 20, userId: 8, unread: true });
});
