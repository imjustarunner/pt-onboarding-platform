import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  conversation: null, ticket: null, blocked: false,
  execute: vi.fn(), nativeSend: vi.fn(), ticketSend: vi.fn(), mailbox: vi.fn(),
  sync: vi.fn(), markTicketRead: vi.fn(), markNativeRead: vi.fn(), work: vi.fn(), readEpoch: vi.fn(),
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
vi.mock('../supportTicketRead.service.js', () => ({ markSupportTicketRead: h.markTicketRead, markSupportTicketReadOrdered: h.markTicketRead }));
vi.mock('../conversaReadEpoch.service.js', () => ({ captureReadEpoch: h.readEpoch }));
vi.mock('../emailWork.service.js', () => ({ changeEmailWork: h.work }));
vi.mock('../conversaReadState.service.js', async importOriginal => ({ ...await importOriginal(), markCommunicationReadThrough: h.markNativeRead }));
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
  h.readEpoch.mockResolvedValue('7');
  h.model.markRead.mockResolvedValue({applied:true,readEpoch:'7'});
  h.markTicketRead.mockResolvedValue({applied:true,readEpoch:'7'});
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

it('links a guarded native reply before transport while retaining the completion race predicate', async () => {
  const intentContext={actorId:8,agencyId:2,linkReference:vi.fn().mockResolvedValue(undefined)};
  const result=await replyToConversation(11,{text:'Guarded reply',skipUndo:true,setStatus:'resolved'},{userId:8,intentContext});
  expect(result.sent).toBe(true);
  expect(intentContext.linkReference).toHaveBeenCalledWith({conversationId:11,messageId:41});
  expect(intentContext.linkReference.mock.invocationCallOrder[0]).toBeLessThan(h.nativeSend.mock.invocationCallOrder[0]);
  expect(h.execute.mock.calls.some(([sql,params])=>sql.includes('AND NOT EXISTS (SELECT 1 FROM communication_messages newer')
    && params[0]==='resolved' && params.at(-1)==='70')).toBe(true);
});

it('an intent-link failure prevents native transport and a changed tenant never reserves a message', async () => {
  const intentContext={actorId:8,agencyId:2,linkReference:vi.fn().mockRejectedValue(new Error('Intent link unavailable'))};
  await expect(replyToConversation(11,{text:'Guarded reply',skipUndo:true},{userId:8,intentContext})).rejects.toThrow('Intent link unavailable');
  expect(h.nativeSend).not.toHaveBeenCalled();
  h.model.addMessage.mockClear();
  await expect(replyToConversation(11,{text:'Guarded reply',skipUndo:true},{userId:8,intentContext:{...intentContext,agencyId:3}}))
    .rejects.toMatchObject({code:'CONVERSA_INTENT_CONFLICT'});
  expect(h.model.addMessage).not.toHaveBeenCalled();expect(h.nativeSend).not.toHaveBeenCalled();
});

it('links a guarded scheduled reply before making it available to the queue', async () => {
  const intentContext={actorId:8,agencyId:2,linkReference:vi.fn().mockResolvedValue(undefined)};
  const result=await replyToConversation(11,{text:'Scheduled reply',undoDelayMs:10000},{userId:8,intentContext});
  expect(result).toMatchObject({scheduled:true,sent:false,messageId:41});
  expect(intentContext.linkReference).toHaveBeenCalledWith({conversationId:11,messageId:41});
  const scheduled=h.model.updateMessage.mock.calls.findIndex(([,fields])=>fields.sendStatus==='scheduled');
  expect(scheduled).toBeGreaterThanOrEqual(0);
  expect(intentContext.linkReference.mock.invocationCallOrder[0]).toBeLessThan(h.model.updateMessage.mock.invocationCallOrder[scheduled]);
  expect(h.nativeSend).not.toHaveBeenCalled();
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
  expect(h.model.markRead).toHaveBeenCalledWith(11,8,{messageId:40,observedReadEpoch:'7'});
  expect(result).toMatchObject({readEpoch:'7',readAcknowledged:true});
  expect(result.emailWorkActivityId).toBe('40');
});

it('retains authoritative ticket revision and read tracking', async () => {
  h.ticket.source_channel = 'email';
  h.model.listMessages.mockResolvedValueOnce([{ id: 40, support_ticket_message_id: 68, direction: 'inbound', channel: 'email', body_text: 'Rendered reply' }]);
  const result = await getConversationDetail(11, { userId: 8 });
  expect(result.ticketThreadRevision).toBe(70);
  expect(h.sync).toHaveBeenCalledWith({ agencyId: 2, ticketId: 20, limit: 1 });
  expect(h.markTicketRead).toHaveBeenCalledWith({ ticketId: 20, userId: 8, messageId: 68, observedReadEpoch:'7' });
  expect(result.emailWorkActivityId).toBe('68');
  expect(h.model.markRead).not.toHaveBeenCalled();
});

it('routes native email status through the versioned work contract without mutating a related app ticket', async () => {
  await updateConversation(11, { status: 'resolved', expectedRevision: 'a'.repeat(64), expectedActivityId: '40' }, { userId: 8, user: { id:8,role:'support' } });
  expect(h.work).toHaveBeenCalledWith(expect.objectContaining({conversationId:11,action:'status',status:'resolved',expectedRevision:'a'.repeat(64),expectedActivityId:'40'}));
  expect(h.model.update).not.toHaveBeenCalled();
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

it('keeps a nonemail source receipt separate from its related ticket', async () => {
  h.conversation.channel = 'call';
  await getConversationDetail(11, { userId: 8 });
  expect(h.markTicketRead).not.toHaveBeenCalled();
  expect(h.model.markRead).toHaveBeenCalledWith(11,8,{messageId:40,observedReadEpoch:'7'});
  h.markTicketRead.mockClear();
  await updateConversation(11, { markUnread: true }, { userId: 8 });
  expect(h.markTicketRead).not.toHaveBeenCalled();
  expect(h.model.markUnread).toHaveBeenCalledWith(11,8);
});

it('returns a stale body read acknowledgment honestly without discarding the authorized body', async () => {
  h.model.markRead.mockResolvedValueOnce({applied:false,readEpoch:'8',stale:true});
  const detail=await getConversationDetail(11,{userId:8});
  expect(detail.readAcknowledged).toBe(false);expect(detail.readEpoch).toBe('7');
  expect(detail.emailWorkActivityId).toBe('40');expect(detail.messages[0].body_text).toBe('Original email');
});

it('does not combine shared work completion with a personal read mutation', async () => {
  await expect(updateConversation(11, { status:'resolved',markRead:true }, {userId:8})).rejects.toMatchObject({code:'EMAIL_WORK_INVALID'});
  expect(h.work).not.toHaveBeenCalled(); expect(h.markTicketRead).not.toHaveBeenCalled();
});
