import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
import { useSessionLockStore } from '../../../store/sessionLock';
vi.mock('../../../store/sessionLock', () => ({ useSessionLockStore: vi.fn() }));
import Hub from '../MessagesHubShell.vue';
import api from '../../../services/api';
import { openEmailComposer } from '../../../utils/emailComposerWindow';
vi.mock('../../../utils/emailComposerWindow',()=>({openEmailComposer:vi.fn()}));
vi.mock('../../../services/api', () => ({ default: { post: vi.fn(), get: vi.fn(), patch: vi.fn() } }));
const workspaceFixture = vi.hoisted(() => ({ ids: [2], role: 'provider' }));
vi.mock('../../../store/agency', () => ({
  useAgencyStore: () => ({ currentAgency: { id: 2 }, userAgencies: workspaceFixture.ids.map(id => ({ id, organization_type: 'agency' })) })
}));
vi.mock('../../../store/auth', () => ({
  useAuthStore: () => ({ user: { id: 5, role: workspaceFixture.role, authProvider: 'google' } })
}));
const routing = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/messages', params: {}, query: {} }), useRouter: () => routing }));
const globalCounts = vi.hoisted(() => ({ value: null }));
vi.mock('../../../store/communicationsCounts', () => ({ useCommunicationsCountsStore: () => globalCounts.value }));
function setGlobalUnread(count, status = 'complete') {
  Object.assign(globalCounts.value, { unreadMessagesCount: count, unreadCountStatus: status,
    unreadBadge: { text: status === 'complete' ? String(count || '') : '?', title: `${count} unread conversations across your authorized organizations.` } });
}
const person = { personKey: 'email:alice@example.org@2', email: 'alice@example.org', displayName: 'Alice', agencyId: 2, kinds: ['external'], methods: [{ id: 'email', available: true }], preferredMethod: 'email' };
const msg = (cid, subject = 'Same subject') => ({ id: `email-msg-${cid}`, bodyPreview: 'Hello', channel: 'email', direction: 'inbound', from: { email: 'alice@example.org' }, createdAt: '2026-09-01', meta: { conversationId: cid, messageId: cid, subject, inboxEmail: 'messages@itsco.health' } });
let wrapper;
let state;
let lock;
beforeEach(async () => {
  workspaceFixture.ids = [2];
  workspaceFixture.role = 'provider';
  localStorage.removeItem('messaging-view:5:2');
  vi.clearAllMocks();
  globalCounts.value = reactive({ unreadMessagesCount: 0, unreadCountStatus: 'complete', unreadBadge: { text: '', title: '' }, fetchUnread: vi.fn() });
  lock = reactive({isLocked:false,warningActive:false});
  useSessionLockStore.mockReturnValue(lock);
  routing.push.mockResolvedValue(undefined);
  api.get.mockImplementation(async url => ({data: url === '/communications/attention-summary' ? {summary:{unread:0}} : {}}));
  api.patch.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { threadRef: { conversationId: 20 } } });
  wrapper = shallowMount(Hub, { global: { stubs: { RouterLink: true, Teleport: false } } });
  state = wrapper.vm.$.setupState;
  await flushPromises();
  state.selected = person;
  state.sendMethod = 'email';
  state.timeline = [msg(10), msg(20)];
  await nextTick();
});
afterEach(() => {
  wrapper?.unmount();
  vi.useRealTimers();
});
describe('scoped message workspace', () => {
  it('shows ordinary school group email with its group icon, even without a ticket', async () => {
    state.selected = null;
    state.inboxChannel = 'group';
    state.navId = 'inbox';
    state.conversations = [{ id: 5, channel: 'email', subject: 'School schedule', is_group_email: true, group_name: 'Sample School' }];
    await nextTick();
    expect(wrapper.get('.email-list-row').text()).toContain('School schedule');
    expect(wrapper.findComponent({ name: 'GroupEmailBadge' }).exists()).toBe(true);
  });
  it('shows Sent under SMS and loads only that channel', async () => {
    state.selectInboxChannel('sms');
    expect(state.inboxNavItems.map(item => item.id)).toContain('sent');
    state.selectNav('inbox', 'sent');
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/communications/conversations', expect.objectContaining({
      params: expect.objectContaining({ filter: 'sent', channel: 'sms' })
    }));
  });
  it('labels a guardian SMS with the guardian and organization line and sends only an eligible reply', async () => {
    state.selected = null;
    state.inboxChannel = 'sms';
    const sms = { recipientName: 'Morgan Guardian', relationship: 'Guardian', clientName: 'Casey Child',
      fromNumber: '+13035550123', organizationName: 'Sample Agency', recipientEnding: '3210' };
    const row = { id: 19, channel: 'sms', subject: 'SMS', primary_participant_name: 'Casey Child', sms };
    state.conversations = [row];
    state.selectedConversation = row;
    api.get.mockImplementation(async url => ({ data: url.endsWith('/sms-reply-eligibility') ? { eligible: true, numberId: 42 } : {} }));
    state.conversationPreview = { conversation: row, messages: [] };
    await flushPromises();
    expect(wrapper.get('.sms-list-row').text()).toContain('Morgan Guardian');
    expect(wrapper.get('.sms-list-row').text()).toContain('Guardian for Casey Child');
    expect(wrapper.get('.msg-hub-sms-route').text()).toContain('Sample Agency · +13035550123');
    expect(wrapper.get('.msg-hub-sms-route').text()).toContain('Morgan Guardian');
    state.readerSmsText = 'Hello';
    await state.replyReaderSms();
    expect(api.post).toHaveBeenCalledWith('/communications/conversations/19/reply',
      { conversaIntentId: expect.stringMatching(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i), text: 'Hello', mode: 'reply', numberId: 42 }, expect.anything());
  });
  it('shows only review folders for provider assignments and enrollment notices', async () => {
    state.selected = null;
    state.inboxChannel = 'group';
    for (const category of ['provider_assignments', 'enrollment_packets']) {
      state.selectReviewCategory(category);
      await flushPromises();
      expect(state.inboxNavItems.map(item => item.label)).toEqual(['To review', 'All notices']);
      expect(state.navId).toBe('unread');
      expect(wrapper.findAll('.msg-hub-rail-item').some(item => /Unknown Senders|Queued|Snoozed/.test(item.text()))).toBe(false);
    }
  });
  it('collapses group filters on scroll and keeps a manually reopened panel open', async () => {
    state.selected = null;
    state.inboxChannel = 'group';
    state.navId = 'unread';
    state.selectedReviewCategory = 'provider_assignments';
    state.conversations = [{ id: 20, channel: 'email', message_category: 'provider_assignments', is_review_notice: true, is_unread: true }];
    await nextTick();
    const toggle = wrapper.get('.msg-hub-group-toolbar button');
    const list = wrapper.get('.msg-hub-list');
    const scroll = async top => {
      list.element.scrollTop = top;
      await list.trigger('scroll');
    };
    expect(toggle.attributes('aria-expanded')).toBe('true');
    const reads = api.get.mock.calls.length;
    await scroll(64);
    expect(toggle.attributes('aria-expanded')).toBe('false');
    expect(wrapper.get('.msg-hub-group-toolbar').text()).toContain('Provider Assignments');
    await toggle.trigger('click');
    await scroll(80);
    expect(toggle.attributes('aria-expanded')).toBe('true');
    await scroll(0);
    await scroll(64);
    expect(toggle.attributes('aria-expanded')).toBe('false');
    expect(state.selectedReviewCategory).toBe('provider_assignments');
    expect(api.get.mock.calls).toHaveLength(reads);
  });
  it('hides empty chats while retaining read conversations with messages', async () => {
    state.inboxChannel = 'group';
    state.internalGroups = [{ groupId: 1, displayName: 'Empty example group' }, { groupId: 2, displayName: 'Example office', hasMessages: true, unreadCount: 0 }];
    await nextTick();
    expect(wrapper.get('[aria-label="Your groups"]').text()).not.toContain('Empty example group');
    expect(wrapper.get('[aria-label="Your groups"]').text()).toContain('Example office · Chat');
  });
  it('hides empty department mailboxes while retaining departments with read mail', () => {
    state.departmentInboxes = [{ id: 7, group_key: 'payroll', has_communications: false }, { id: 8, group_key: 'billing', has_communications: true }];
    expect(state.visibleDepartmentInboxes.map(box => box.group_key)).toEqual(['billing']);
  });
  it('opens the list in full screen without requiring a selected message', async () => {
    state.selected = null; state.selectedConversation = null; state.conversationPreview = null;
    state.navId = 'unknown';
    await nextTick();
    const fullScreen = wrapper.findAll('button').find(button => button.text() === 'Full screen');
    expect(fullScreen.element.disabled).toBe(false);
    await fullScreen.trigger('click');
    expect(document.querySelector('.list-fullscreen')).not.toBeNull();
    state.exitReaderFullscreen();
  });
  it('batches Payroll mailbox scopes and keeps the selected ownership filter', async () => {
    state.selected = null; state.inboxChannel = 'group'; state.navId = 'unknown'; state.claimState = 'claimed';
    state.departmentInboxes = [2, 3].map(aid => ({ id: aid + 10, agency_id: aid, group_key: 'payroll', is_ticketed_group: true, display_name: 'Payroll' }));
    state.selectedGroupInboxId = 'payroll';
    api.get.mockImplementation(async (url, config) => ({
      data: url === '/communications/conversations' ? {
        conversations: JSON.parse(config.params.agencyScopes).map(scope => ({
          id: scope.agencyId + 20, agency_id: scope.agencyId, inbox_id: scope.groupInboxId, channel: 'email', is_ticketed_group: true
        }))
      } : {}
    }));
    await state.loadConversations();
    expect(state.groupedDepartmentInboxes).toHaveLength(1);
    expect(state.filteredConversations).toHaveLength(2);
    const requests = api.get.mock.calls.filter(([url]) => url === '/communications/conversations');
    expect(requests).toHaveLength(1);
    const { params } = requests[0][1];
    expect(params.claimState).toBe('claimed');
    expect(JSON.parse(params.agencyScopes)).toEqual([
      { agencyId: 2, groupInboxId: 12, offset: 0 }, { agencyId: 3, groupInboxId: 13, offset: 0 }
    ]);
  });
  it('loads more than forty department scopes in one conversation request', async () => {
    state.inboxChannel = 'group'; state.navId = 'unknown'; state.selectedGroupInboxId = 'payroll';
    state.departmentInboxes = Array.from({ length: 45 }, (_, idx) => ({
      id: idx + 20, agency_id: idx + 2, group_key: 'payroll', is_ticketed_group: true
    }));
    await state.loadConversations();
    const requests = api.get.mock.calls.filter(([url]) => url === '/communications/conversations');
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0][1].params.agencyScopes)).toHaveLength(45);
  });
  it('coalesces repeated background refresh notifications while keeping explicit refresh immediate', async () => {
    state.navId = 'unknown';
    for (let event = 0; event < 12; event++) {
      state.refreshMailInBackground();
      await flushPromises();
    }
    const reads = () => api.get.mock.calls.filter(([url]) => url === '/communications/conversations');
    expect(reads()).toHaveLength(1);
    await state.refreshMail();
    expect(reads()).toHaveLength(2);
  });
  it('shows the Unknown Senders count for the selected Payroll mailboxes', () => {
    state.inboxChannel = 'group'; state.selectedGroupInboxId = 'payroll';
    state.departmentInboxes = [{ id: 7, agency_id: 2, group_key: 'payroll' }];
    state.inboxCounts = { unknown: 29, unknownByInbox: { 7: 0 }, unknownByChannel: { group: 15, email: 14 } };
    expect(state.inboxBadgeCount('unknown')).toBe(0);
    state.inboxChannel = 'all';
    expect(state.inboxBadgeCount('unknown')).toBe(29);
  });
  it('counts email notices separately from unread group correspondence', async () => {
    state.inboxCounts = { unreadByChannel: { group: 422 }, reviewByCategory: { provider_assignments: 37, enrollment_packets: 66 } };
    await nextTick();
    expect(wrapper.get('[data-channel="group"]').text()).toContain('422');
    expect(wrapper.get('[data-channel="group"]').text()).not.toContain('103 notices');
    state.inboxChannel = 'group';
    await nextTick();
    expect(wrapper.get('[aria-label="Your groups"]').text()).toContain('66 to review');
  });
  it('selects multiple messages without opening them and marks them read', async () => {
    state.selected = null; state.navId = 'unknown';
    state.conversations = [10, 20].map(id => ({ id, channel: 'email', subject: `Mail ${id}`, is_unread: true }));
    await nextTick();
    await wrapper.findAll('.msg-hub-select-message')[0].setValue(true);
    expect(state.selectedConversation).toBeNull();
    state.selectAllVisible(true);
    await state.bulkUpdateMessages('read');
    expect(api.patch.mock.calls.filter(([, body]) => body.markRead).map(([url]) => url)).toEqual(['/communications/conversations/10', '/communications/conversations/20']);
  });
  it('archives selected ordinary email and blocks archive for tickets', async () => {
    state.selected = null; state.navId = 'unknown';
    state.conversations = [{ id: 10, channel: 'email' }]; state.selectAllVisible(true);
    await state.bulkUpdateMessages('archive');
    expect(api.patch).toHaveBeenCalledWith('/communications/conversations/10', { archive: true }, expect.anything());
    api.patch.mockClear();
    state.conversations = [{ id: 20, channel: 'email', support_ticket_id: 12 }]; state.selectAllVisible(true);
    await state.bulkUpdateMessages('archive');
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('bulk reads tickets without claiming or closing them', async () => {
    state.selected = null; state.navId = 'tickets';
    state.conversations = [10, 20].map(id => ({ id: `ticket-${id}`, hubKind: 'ticket', channel: 'email', support_ticket_id: id, is_unread: true }));
    state.selectAllVisible(true);
    await state.bulkUpdateMessages('read');
    expect(api.post.mock.calls.map(([url]) => url)).toEqual(['/support-tickets/10/read', '/support-tickets/20/read']);
  });
  it('loads My tickets Inbox across read states and statuses and opens tickets here', async () => {
    state.selected = null; state.navId = 'my_tickets';
    state.departmentInboxes = [{ id: 7, agency_id: 2, is_ticketed_group: true }];
    api.get.mockResolvedValue({ data: [{ id: 101, agency_id: 2, is_unread: 1, claimed_by_user_id: 5 }] });
    await state.loadConversations();
    expect(api.get).toHaveBeenCalledWith('/support-tickets', expect.objectContaining({ params: expect.objectContaining({ agencyId: 2, mine: '1', unread: undefined, status: undefined }) }));
    await state.pickConversation(state.conversations[0]);
    expect(state.activeTicketId).toBe(101);
    expect(routing.push).not.toHaveBeenCalled();
  });

  it('offers only ticket folders and retains an opened ticket in Inbox', async () => {
    state.selected = null; state.navId = 'my_tickets';
    state.conversations = [{id:'ticket-101',support_ticket_id:101,hubKind:'ticket',channel:'email',is_unread:true}];
    await nextTick();
    // The supplied privacy-transformed snapshot substitutes two English labels.
    // Exercise stable folder identities without rewriting product copy.
    expect(state.inboxNavItems.map(item=>item.id)).toEqual(['inbox','unread','open','closed']);
    expect(wrapper.get('.msg-hub-rail').text()).not.toMatch(/People|Team texts|Voicemail|Shared Files|Team chat|Assistant|Settings/);
    await state.pickConversation(state.conversations[0]);
    api.post.mockResolvedValue({data:{readAcknowledged:true}});
    await state.onTicketLoaded({ticketId:101,readBefore:'2026-12-05T17:00:00Z',lastReadMessageId:1001,observedReadEpoch:'4'});
    expect(state.conversations).toHaveLength(1);
    expect(state.conversations[0].is_unread).toBe(false);
  });
  it.each([
    ['inbox',undefined,undefined,undefined],
    ['unread','1',undefined,undefined],
    ['open',undefined,undefined,'1'],
    ['closed',undefined,'closed',undefined]
  ])('applies the %s ticket folder without changing the assignment scope', async (folder,unread,status,excludeClosed) => {
    state.selected=null;state.navId='my_tickets';state.ticketFolder=folder;
    state.departmentInboxes=[{id:7,agency_id:2,is_ticketed_group:true}];
    api.get.mockResolvedValue({data:[]});
    await state.loadConversations();
    expect(api.get).toHaveBeenCalledWith('/support-tickets',expect.objectContaining({params:expect.objectContaining({mine:'1',unread,status,excludeClosed})}));
  });
  it('loads additional ticket pages without losing previously shown assignments', async () => {
    state.selected=null;state.navId='my_tickets';
    state.departmentInboxes=[{id:7,agency_id:2,is_ticketed_group:true}];
    api.get.mockResolvedValueOnce({data:{pages:[{agencyId:2,tickets:[{id:101,agency_id:2}],nextCursor:'200'}]}});
    await state.loadConversations();
    expect(state.hasMoreConversations).toBe(true);
    api.get.mockResolvedValueOnce({data:{pages:[{agencyId:2,tickets:[{id:102,agency_id:2}],nextCursor:null}]}});
    await state.loadConversations({append:true});
    const last=api.get.mock.calls.at(-1)[1].params;
    expect(JSON.parse(last.agencyScopes)).toEqual([{agencyId:2,cursor:'200'}]);
    expect(state.conversations.map(row=>row.support_ticket_id)).toEqual([101,102]);
    expect(state.hasMoreConversations).toBe(false);
  });
  it.each([
    ['email',['settings']],
    ['sms',['calls','settings']],
    ['secure',['settings']],
    ['internal',['shared_files','mentions_chat','team_chat','settings']]
  ])('scopes tools to the %s message area', async (channel,ids) => {
    state.selectInboxChannel(channel);await flushPromises();
    expect(state.toolsNavItems.map(item=>item.id)).toEqual(ids);
  });

  it('selects ticket folders through the sidebar and restores Inbox on reentry', async () => {
    state.selectTicketQueue('my_tickets');await flushPromises();
    const rail=wrapper.get('.msg-hub-rail');
    const closedLabel=state.inboxNavItems.find(item=>item.id==='closed').label;
    await rail.findAll('button').find(button=>button.text()===closedLabel).trigger('click');await flushPromises();
    expect(state.ticketFolder).toBe('closed');
    expect(state.navId).toBe('my_tickets');
    expect(rail.findAll('.active').map(button=>button.text())).toEqual([closedLabel]);
    state.selectInboxChannel('email');await flushPromises();
    state.selectTicketQueue('my_tickets');await flushPromises();
    expect(state.ticketFolder).toBe('inbox');
  });
  it('limits secure messaging people to clients, guardians, and recent recipients', async () => {
    state.selectInboxChannel('secure');await flushPromises();
    expect(state.peopleNavItems.map(item=>item.id)).toEqual(['caseload','guardians','recent']);
  });
  it('switches from My tickets to Groups and opens notice filters from their matching list', async () => {
    state.selected = null;
    state.departmentInboxes = [{ id: 7, agency_id: 2, is_ticketed_group: true }];
    api.get.mockImplementation(async (url, config) => ({ data: config?.params?.countOnly
      ? { total: 8, mine: 2 } : {} }));
    await flushPromises();
    expect(wrapper.get('[data-ticket-queue="mine"]').text()).toContain('2');
    await wrapper.get('[data-ticket-queue="mine"]').trigger('click');
    await wrapper.get('[data-channel="group"]').trigger('click');
    await flushPromises();
    expect(state.navId).toBe('inbox');
    expect(wrapper.get('[data-channel="group"]').attributes('aria-pressed')).toBe('true');
    expect(api.get).toHaveBeenCalledWith('/messages/hub/inbox', expect.objectContaining({
      params: expect.objectContaining({ channel: 'group' })
    }));
    state.selectReviewCategory('enrollment_packets');
    await flushPromises();
    expect(state.navId).toBe('unread');
    expect(state.selectedReviewCategory).toBe('enrollment_packets');
    state.selectGroupInbox(null);
    await flushPromises();
    expect(state.navId).toBe('inbox');
    expect(state.selectedReviewCategory).toBeNull();
  });
  it('marks only the open SMS thread through the last inbound message it displayed', async () => {
    state.sendMethod = 'sms';
    api.patch.mockResolvedValue({data:{readAcknowledged:true}});
    vi.spyOn(document,'hasFocus').mockReturnValue(true);
    vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
    state.timeline = [
      { id: 'sms-10', channel: 'sms', direction: 'inbound', meta: { smsThreadKey: 'a', conversationId: 4, messageLogId: 10, observedReadEpoch: '4' } },
      { id: 'sms-11', channel: 'sms', direction: 'inbound', meta: { smsThreadKey: 'a', conversationId: 4, messageLogId: 11, observedReadEpoch: '4' } },
      { id: 'sms-12', channel: 'sms', direction: 'inbound', meta: { smsThreadKey: 'b', conversationId: 5, messageLogId: 12, observedReadEpoch: '4' } }
    ];
    state.selectedSmsThreadKey = 'a';
    await flushPromises();
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/communications/conversations/4',
      { markRead: true, smsMessageLogId: 11, observedReadEpoch: '4' }, expect.anything());
    expect(wrapper.emitted('personal-read-change')).toHaveLength(1);
  });
  it('skips read tickets when Next moves through either ticket queue', async () => {
    state.selected = null; state.navId = 'my_tickets';
    api.post.mockResolvedValue({ data: { readAcknowledged: true, applied: true } });
    state.conversations = [10, 20, 30].map(id => ({ id: `ticket-${id}`, hubKind: 'ticket', channel: 'email', support_ticket_id: id, is_unread: id !== 20 }));
    await state.pickConversation(state.conversations[0]);
    await state.onTicketLoaded({ ticketId: 10, readBefore: '2026-11-18T17:00:00Z', lastReadMessageId: 110, observedReadEpoch: '4' });
    await state.navigateReader(1);
    expect(state.activeTicketId).toBe(30);
    expect(api.post).toHaveBeenCalledWith('/support-tickets/10/read',
      { readBefore: '2026-11-18T17:00:00Z', lastReadMessageId: 110, observedReadEpoch: '4' }, expect.anything());
  });
  it('scopes Queued to email when Email is selected', async () => {
    state.inboxChannel = 'email';
    api.get.mockResolvedValue({ data: { items: [{ id: 'email-1', channel: 'email' }, { id: 'hubq-2', channel: 'secure' }] } });
    await state.loadQueued();
    expect(state.queuedItems.map(item => item.id)).toEqual(['email-1']);
    expect(state.inboxBadgeCount('queued')).toBe(1);
  });
});
describe('Messages hub thread interactions', () => {
  it('offers the subject list when a delayed secure send has not selected a conversation', async () => {
    state.sendMethod='secure';state.activeEmailThreadKey=null;state.mobileShowThread=true;
    state.timeline=[{id:'chat-239',channel:'secure',bodyPreview:'Existing QA message',createdAt:'2026-11-15',meta:{messageId:239,legacyRootMessageId:239,threadId:379,subject:'Existing QA subject'}}];
    await nextTick();state.activeEmailThreadKey=null;await nextTick();
    expect(wrapper.text()).toContain('Choose a subject to read its secure messages');
    expect(wrapper.text()).not.toContain('No messages yet. Write below and send.');
    const button=wrapper.findAll('button').find(button=>button.text()==='View secure conversations');
    await button.trigger('click');expect(state.mobileShowThread).toBe(false);
  });
  it('selects a newly sent legacy secure subject instead of showing an empty reader', async () => {
    state.selected={personKey:'user:1790@2',userId:1790,agencyId:2,displayName:'QA guardian',kinds:['guardian'],methods:[{id:'secure',available:true}]};
    state.sendMethod='secure';state.emailComposeMode='new';state.timeline=[];
    await nextTick();state.composeSubject='New QA subject';state.composeBody='Synthetic test content';
    await flushPromises();state.newSecureReviewed=true;
    state.secureFamilyAudience={canSend:true,prepareSend:vi.fn(async()=>true),payload:()=>({})};
    api.post.mockResolvedValue({data:{ok:true,threadRef:{threadId:379},chat:{id:239,created_at:'2026-11-15T06:00:00Z'}}});
    api.get.mockImplementation(async path=>({data:path.endsWith('/timeline')?{items:[{id:'chat-239',channel:'secure',bodyPreview:'Synthetic test content',createdAt:'2026-11-15T06:00:00Z',meta:{messageId:239,threadId:379,legacyRootMessageId:239,subject:'New QA subject'}}]}:{}}));
    await state.send();await flushPromises();
    expect(state.sendError).toBe('');
    expect(state.activeEmailThreadKey).toBe('legacy:379:239');
    expect(state.visibleTimeline.map(message=>message.meta.messageId)).toContain(239);
    expect(api.post.mock.calls.filter(([path])=>path==='/messages/hub/send')).toHaveLength(1);
  });
  it('lets the ticket dialog own keyboard events while the email reader is full screen', () => {
    state.readerFullscreen = true; state.activeTicketId = 4;
    for (const key of ['Tab', 'Escape']) {
      const event = new KeyboardEvent('keydown', { key, cancelable: true });
      state.onReaderEscape(event);
      expect(event.defaultPrevented).toBe(false);
      expect(state.readerFullscreen).toBe(true);
    }
  });
  it('updates a claim immediately even while a background refresh is active', async () => {
    state.selected = null;
    const conversation = { id: 20, agency_id: 2, channel: 'email', is_ticketed_group: true, support_ticket_id: 4, can_claim_ticket: true, is_unread: true };
    state.conversationPreview = { conversation, messages: [] }; state.conversations = [conversation]; state.refreshing = true;
    api.post.mockResolvedValueOnce({ data: { claimedByUserId: 5 } });
    api.get.mockResolvedValue({ data: { items: [] } });
    await state.claimPreviewTicket();
    expect(state.conversationPreview.conversation).toMatchObject({ ticket_claimed_by_user_id: 5, can_claim_ticket: false, is_unread: true });
    expect(state.conversations).toHaveLength(0);
  });
  it('places Groups next to Email and includes departmental mail with internal group conversations', async () => {
    state.selected = null;
    state.inboxChannel = 'group';
    state.departmentInboxes = [{ id: 7, kind: 'shared', group_key: 'payroll', is_ticketed_group: true, display_name: 'Payroll' }];
    state.internalGroups = [{ groupId: 33, displayName: 'Office team', hasMessages: true }];
    state.conversations = [
      { id: 20, inbox_id: 7, channel: 'email', is_ticketed_group: true, group_key: 'payroll', support_ticket_id: 4 },
      { id: 'chat-33', channel: 'group', hubKind: 'group', threadId: 33 },
      { id: 21, channel: 'email', kind: 'personal' },
      { id: 22, channel: 'internal' }
    ];
    await nextTick();
    const channels = wrapper.findAll('[data-channel]').map(button => button.attributes('data-channel'));
    expect(channels.indexOf('group')).toBe(channels.indexOf('email') + 1);
    expect(wrapper.get('[data-channel="internal"]').text()).toContain('Direct message');
    expect(state.filteredConversations.map(row => row.id)).toEqual([20, 'chat-33']);
    expect(wrapper.get('[aria-label="Your groups"]').text()).toContain('Office team');
    state.selectedGroupInboxId = 7;
    expect(state.filteredConversations.map(row => row.id)).toEqual([20]);
    state.inboxChannel = 'email';
    expect(state.filteredConversations.map(row => row.id)).toEqual([21]);
  });
  it('keeps a ticketed message read only and opens its ticket in a modal without navigating', async () => {
    state.selected = null;
    const conversation = { id: 20, agency_id: 2, channel: 'email', support_ticket_id: 4, is_ticketed_group: true, group_key: 'payroll', can_claim_ticket: true };
    state.selectedConversation = conversation;
    state.conversationPreview = { conversation, messages: [{ id: 200, body_text: 'Question' }] };
    await nextTick();
    expect(wrapper.findComponent({ name: 'EmailThreadReader' }).props('readOnly')).toBe(true);
    expect(wrapper.find('.msg-hub-mark-unread').exists()).toBe(false);
    await wrapper.findAll('button').find(button => button.text() === 'Reply to email').trigger('click');
    expect(wrapper.findComponent({ name: 'TicketDetailModal' }).props()).toMatchObject({ ticketId: 4, agencyId: 2 });
    expect(routing.push).not.toHaveBeenCalled();
    expect(api.post.mock.calls.some(([url]) => url.endsWith('/reply') || url.endsWith('/messages'))).toBe(false);
  });
  it('allows native email replies when detail identifies a historical related ticket', async () => {
    state.selected = null;
    // The raw list row still has the historical ID. Resolved detail is the
    // authority for the workflow and must not fall back to that stale row.
    state.selectedConversation = { id: 20, agency_id: 2, channel: 'email', support_ticket_id: 793 };
    const conversation = { ...state.selectedConversation, ticket_relationship: 'related_followup', is_ticketed_group: true, can_claim_ticket: true };
    state.conversationPreview = { conversation, messages: [] };
    await nextTick();
    expect(state.ticketedEmailPreview).toBe(false);
    expect(wrapper.findComponent({ name: 'EmailThreadReader' }).props('readOnly')).toBe(false);
    expect(wrapper.find('.msg-hub-ticket-panel').exists()).toBe(false);
    expect(state.canArchivePreviewTicket).toBe(false);
    state.composeEmail('reply');
    expect(openEmailComposer).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ mode: 'reply', conversationId: 20, agencyId: 2 }));
    expect(state.activeTicketId).toBeNull();
    await state.claimPreviewTicket();
    await state.closePreviewTicketWithoutReply();
    state.openPreviewTicket();
    expect(state.activeTicketId).toBeNull();
    expect(api.post.mock.calls.some(([url]) => /\/claim$|\/close$|close-and-archive/.test(url))).toBe(false);
    expect(state.conversationPreview.conversation.support_ticket_id).toBe(793);
  });
  it('retains canonical email ticket workflow controls after classification', async () => {
    state.selected = null;
    const conversation = { id: 20, agency_id: 2, channel: 'email', support_ticket_id: 793, ticket_relationship: 'email_workflow', ticket_status: 'open' };
    state.selectedConversation = conversation;
    state.conversationPreview = { conversation, messages: [] };
    await nextTick();
    expect(state.ticketedEmailPreview).toBe(true);
    expect(state.canArchivePreviewTicket).toBe(true);
    state.composeEmail('reply');
    expect(state.activeTicketId).toBe(793);
    expect(openEmailComposer).not.toHaveBeenCalled();
  });
  it('keeps ticket shortcuts permission gated at the top and out of every channel rail', async () => {
    state.selected = null;
    for (const channel of ['all', 'email', 'group', 'internal', 'secure', 'sms']) {
      state.inboxChannel = channel;
      await nextTick();
      expect(wrapper.findAll('.msg-hub-rail-item').some(button => button.text().trim() === 'Tickets')).toBe(false);
      expect(wrapper.find('[data-ticket-queue]').exists()).toBe(false);
    }
    state.authStore.user.role = 'support';
    state.departmentInboxes = [{ id: 7, agency_id: 2, is_ticketed_group: true }];
    await nextTick();
    expect(wrapper.findAll('[data-ticket-queue]')).toHaveLength(2);
    expect(wrapper.findAll('.msg-hub-rail-item').some(button => button.text().trim() === 'Tickets')).toBe(false);
    await wrapper.get('[data-ticket-queue="mine"]').trigger('click');
    expect(state.navId).toBe('my_tickets');
    expect(state.isTicketQueue).toBe(true);
  });
  it('preserves an explicit new-text selection when the existing phone thread refreshes', async () => {
    state.selected = { ...person, methods: [{ id: 'sms', available: true }], preferredMethod: 'sms' };
    state.sendMethod = 'sms';
    await nextTick();
    state.selectedSmsThreadKey = null;
    state.smsConversationChoiceExplicit = true;
    api.get.mockResolvedValue({ data: { items: [{ id: 'sms-1', channel: 'sms', createdAt: '2026-10-22', meta: { smsThreadKey: 'existing-phone-pair' } }] } });
    await state.loadTimeline(person.personKey, { quiet: true });
    expect(state.selectedSmsThreadKey).toBeNull();
    state.smsConversationChoiceExplicit = false;
    await state.loadTimeline(person.personKey, { quiet: true });
    expect(state.selectedSmsThreadKey).toBe('existing-phone-pair');
  });
  it('labels outgoing email with the recipient in the list and reading pane', async () => {
    state.selected = null;
    const conversation = { id: 55, channel: 'email', latestMessageDirection: 'outbound',
      latestSenderName: 'Michael Mendez', primary_participant_name: 'Haley',
      primary_participant_email: 'haley@example.org', subject: 'Test' };
    state.conversations = [conversation];
    state.selectedConversation = conversation;
    state.conversationPreview = { conversation, messages: [] };
    await nextTick();
    expect(state.conversationThreadTitle(conversation)).toBe('Haley');
    expect(state.conversationThreadTitle({ ...conversation, primary_participant_name: null })).toBe('haley@example.org');
    expect(state.conversationThreadTitle({ ...conversation, latestMessageDirection: null, last_message_direction: 'outbound' })).toBe('Haley');
    expect(state.conversationThreadTitle({ ...conversation, latestMessageDirection: 'inbound' })).toBe('Michael Mendez');
    expect(wrapper.find('.msg-hub-row-top strong').text()).toBe('Haley');
    expect(wrapper.find('.msg-hub-thread-head-main h3').text()).toBe('Haley');
  });
  it('shows the actual messages From and personal work Reply-To without changing mailbox selection', async () => {
    state.emailAliases = [{ id: 7, email: 'thughes@itsco.health', fromEmail: 'messages@itsco.health', replyTo: 'thughes@itsco.health', kind: 'personal' }];
    state.emailComposeMode = 'new';
    state.composeFromAliasId = 7;
    await nextTick();
    expect(state.composeSenderAlias).toMatchObject({ fromEmail: 'messages@itsco.health', replyTo: 'thughes@itsco.health' });
    state.timeline = [{ ...msg(10), meta: { ...msg(10).meta, inboxEmail: 'thughes@itsco.health' } }];
    state.activeEmailThreadKey = 'email:10';
    state.emailComposeMode = 'reply';
    await nextTick();
    expect(state.replyMailboxEmail).toBe('thughes@itsco.health');
    expect(state.composeSenderAlias.fromEmail).toBe('messages@itsco.health');
  });
  it('opens the recipient list first, then a new draft without reusing the open thread', async () => {
    state.selectedConversation = { id:10 }; state.activeEmailThreadKey='email:10';
    state.startNewSubjectCompose();
    expect(state.showNew).toBe(true);
    expect(state.newConversationChannel).toBe('email');
    expect(openEmailComposer).not.toHaveBeenCalled();
    await state.startConversationWithPerson(person);
    expect(openEmailComposer).toHaveBeenCalledWith(expect.anything(), {mode:'new', agencyId:2, to:person.email});
    expect(api.post).not.toHaveBeenCalledWith('/messages/hub/send',expect.anything(),expect.anything());
  });
  it.each([['all','New conversation'],['email','New email'],['internal','New direct message'],['secure','New secure message'],['sms','New SMS'],['calls','Calls / Voicemails'],['group','New group']])('matches the primary action to %s', async (channel, label) => {
    state.inboxChannel = channel;
    await nextTick();
    const button = wrapper.find('.msg-hub-head-actions .btn-primary');
    expect(button.text()).toContain(label);
    expect(button.element.disabled).toBe(channel === 'calls');
    if (channel === 'sms') {
      await button.trigger('click');
      expect(wrapper.findComponent({ name: 'HubSmsComposer' }).exists()).toBe(true);
    } else if (channel !== 'calls') {
      await button.trigger('click');
      expect(state.newConversationChannel).toBe(channel);
      expect(state.showNew).toBe(true);
    }
  });
  it('opens the exact clicked email directly without resolving an unrelated person', async () => {
    api.get.mockResolvedValue({data:{conversation:{id:20,channel:'email',subject:'Twenty'},messages:[{id:200,body_text:'Readable'}]}});
    await state.openEmailSubjectThread(state.emailSubjectThreads.find(t=>t.conversationId===20));
    expect(state.conversationPreview.conversation.id).toBe(20);
    expect(state.selected).toBeNull();
    expect(api.get.mock.calls.some(([url])=>url==='/communications/conversations/20')).toBe(true);
    expect(api.get.mock.calls.some(([url])=>url==='/messages/hub/people')).toBe(false);
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('opens Reply all with the selected conversation and keeps the reading pane free of a draft', async () => {
    state.selected=null;state.selectedConversation={id:20,channel:'email'};
    state.conversationPreview={conversation:{id:20,subject:'Twenty'},messages:[{id:200,body_text:'Readable'}]};
    await nextTick(); state.composeEmail('reply_all');
    expect(openEmailComposer).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({mode:'reply_all',conversationId:20}));
    expect(wrapper.find('.msg-hub-composer').exists()).toBe(false);
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('ignores a timeline response belonging to the previously selected person', async () => {
    const pending = new Map();
    api.get.mockImplementation((url) => new Promise((resolve) => pending.set(url, resolve)));
    const first = state.loadTimeline(person.personKey);
    const other = { ...person, personKey: 'email:bob@example.org@2', displayName: 'Bob' };
    state.selected = other;
    const second = state.loadTimeline(other.personKey);
    pending.get(`/messages/hub/people/${encodeURIComponent(other.personKey)}/timeline`)({ data: { person: other, items: [msg(30)] } });
    await second;
    pending.get(`/messages/hub/people/${encodeURIComponent(person.personKey)}/timeline`)({ data: { person, items: [msg(10)] } });
    await first;
    expect(state.selected.displayName).toBe('Bob');
    expect(state.timeline[0].meta.conversationId).toBe(30);
  });
});

it('loads only the current user’s explicit drafts', async () => {
  state.navId='drafts';
  api.get.mockResolvedValue({data:{drafts:[{id:'one',subject:'My draft',preview:'My words',recipient:'alice@example.org'}]}});
  await state.loadConversations();
  expect(api.get).toHaveBeenCalledWith('/communications/drafts',expect.objectContaining({params:{agencyId:2}}));
  expect(state.conversations[0]).toMatchObject({draftId:'one',last_message_preview:'My words'});
});

const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };
it('bounds slow inbox, ticket and queued HTTP reads for a six-agency SSO session', async () => {
  wrapper.unmount();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  workspaceFixture.ids = [2, 450, 442, 6, 1, 377];
  workspaceFixture.role = 'super_admin';
  const queued = deferred();
  const inbox = deferred();
  const tickets = deferred();
  api.get.mockClear();
  api.get.mockImplementation((url, config) => {
    if (url === '/messages/hub/inbox') return inbox.promise;
    if (url === '/messages/hub/queued') return queued.promise;
    if (url === '/support-tickets') return tickets.promise;
    if (url === '/communications/attention-summary') {
      const scopes = JSON.parse(config.params.agencyScopes);
      return Promise.resolve({ data: { pages: scopes.map(scope => ({ agencyId: scope.agencyId, summary: {} })) } });
    }
    return Promise.resolve({ data: {} });
  });
  wrapper = shallowMount(Hub, { global: { stubs: { RouterLink: true, Teleport: false } } });
  state = wrapper.vm.$.setupState;
  await flushPromises();
  const hotPaths = ['/messages/hub/inbox', '/messages/hub/queued', '/support-tickets', '/communications/attention-summary'];
  const calls = path => api.get.mock.calls.filter(([url]) => url === path);
  for (const path of hotPaths) {
    expect(calls(path)).toHaveLength(1);
    expect(JSON.parse(calls(path)[0][1].params.agencyScopes).map(scope => scope.agencyId)).toEqual(workspaceFixture.ids);
  }
  for (let attempt = 0; attempt < 24; attempt++) {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(2500);
  }
  for (const path of hotPaths) expect(calls(path)).toHaveLength(1);
  inbox.resolve({ data: { pages: workspaceFixture.ids.map(agencyId => ({ agencyId, items: [] })) } });
  queued.resolve({ data: { pages: workspaceFixture.ids.map(agencyId => ({ agencyId, items: [] })) } });
  tickets.resolve({ data: { mine: 1, total: 2 } });
  await flushPromises();
  expect(state.loadingList).toBe(false);
  expect(state.ticketUnreadCounts).toMatchObject({ mine: 1, total: 2 });
});

it('retains healthy agency rows through a partial failure, then clears the notice on recovery', async () => {
  wrapper.unmount();
  workspaceFixture.ids = [2, 6];
  workspaceFixture.role = 'super_admin';
  let agencyFailure;
  api.get.mockImplementation(async (url, config) => {
    const ids = config?.params?.agencyScopes ? JSON.parse(config.params.agencyScopes).map(scope => scope.agencyId) : [];
    if (url === '/messages/hub/inbox') return { data: { pages: ids.map(agencyId => agencyFailure && agencyId === 6
      ? { agencyId, [agencyFailure]: true }
      : { agencyId, items: [{ id: agencyId, channel: 'email', displayName: `Agency ${agencyId} message` }] }) } };
    if (url === '/communications/attention-summary') return { data: { pages: ids.map(agencyId => ({ agencyId, summary: {} })) } };
    if (url === '/messages/hub/queued') return { data: { pages: ids.map(agencyId => ({ agencyId, items: [] })) } };
    return { data: {} };
  });
  wrapper = shallowMount(Hub, { global: { stubs: { RouterLink: true, Teleport: false } } });
  state = wrapper.vm.$.setupState;
  await flushPromises();
  expect(state.conversations.map(row => row.id)).toEqual([2, 6]);
  agencyFailure = 'unavailable';
  await state.refreshMail({ quiet: true });
  expect(state.conversations.map(row => row.id)).toEqual([6, 2]);
  expect(wrapper.text()).toContain('Some organizations could not refresh.');
  expect(wrapper.text()).not.toContain('Messages could not be loaded');
  agencyFailure = undefined;
  await state.refreshMail({ quiet: true });
  expect(wrapper.text()).not.toContain('Some organizations could not refresh.');
  expect(state.conversations.map(row => row.id)).toEqual([2, 6]);
  agencyFailure = 'inaccessible';
  await state.refreshMail({ quiet: true });
  expect(state.conversations.map(row => row.id)).toEqual([2]);
});

it('keeps a closed drawer idle until it opens and cancels polling again on close', async () => {
  wrapper.unmount();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  api.get.mockClear();
  wrapper = shallowMount(Hub, { props: { layout: 'drawer', active: false }, global: { stubs: { RouterLink: true } } });
  await flushPromises();
  await vi.advanceTimersByTimeAsync(60000);
  expect(api.get).not.toHaveBeenCalled();
  await wrapper.setProps({ active: true });
  await flushPromises();
  expect(api.get.mock.calls.filter(([url]) => url === '/messages/hub/inbox')).toHaveLength(1);
  await wrapper.setProps({ active: false });
  api.get.mockClear();
  window.dispatchEvent(new Event('focus'));
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(api.get).not.toHaveBeenCalled();
});

it('clears a failed first load on the next successful background refresh', async () => {
  state.selected = null;
  state.navId = 'inbox';
  api.get.mockRejectedValueOnce({ response: { status: 503 } });
  await state.loadConversations();
  expect(wrapper.text()).toContain('Could not load conversations.');
  api.get.mockImplementation(async url => ({ data: url === '/messages/hub/inbox'
    ? { items: [{ id: 21, channel: 'email', displayName: 'Recovered conversation' }] } : {} }));
  await state.refreshMail({ quiet: true });
  expect(wrapper.text()).toContain('Recovered conversation');
  expect(wrapper.text()).not.toContain('Could not load conversations.');
});

it('does not let a background poll supersede a user’s folder request', async () => {
  const pending=deferred(); api.get.mockReturnValueOnce(pending.promise);
  state.navId='inbox'; const loading=state.loadConversations();
  const count=api.get.mock.calls.length; await state.refreshMail({quiet:true});
  expect(api.get.mock.calls.length).toBe(count);
  pending.resolve({data:{items:[{id:12,conversationId:12,channel:'email',preview:'New mail'}]}});
  await loading; expect(state.conversations[0].id).toBe(12); expect(state.loadingList).toBe(false);
});
it('aborts the previous conversation and ignores its late error', async () => {
  const old=deferred(); api.get.mockReturnValueOnce(old.promise);
  const first=state.pickConversation({id:10});
  const oldConfig=api.get.mock.calls.at(-1)[1];
  api.get.mockResolvedValue({data:{conversation:{id:20},messages:[]}});
  await state.pickConversation({id:20});
  expect(oldConfig.signal.aborted).toBe(true);
  old.reject(new Error('late failure')); await first;
  expect(state.conversationPreview.conversation.id).toBe(20); expect(state.error).toBe('');
});
it('recovers from a timed-out conversation without losing the selected email', async () => {
  api.get.mockRejectedValueOnce(Object.assign(new Error('timeout'),{code:'ECONNABORTED'}));
  await state.pickConversation({id:20});
  expect(state.loadingEmail).toBe(false); expect(wrapper.text()).toContain('Try again');
  expect(state.error).toContain('connection took too long');
  api.get.mockResolvedValue({data:{conversation:{id:20},messages:[]}});
  await state.pickConversation(state.selectedConversation);
  expect(state.conversationPreview.conversation.id).toBe(20); expect(state.error).toBe('');
});
it('keeps actionable errors through background polling and pauses polling while locked', async () => {
  state.error='Could not send your email'; await state.refreshMail({quiet:true});
  expect(state.error).toBe('Could not send your email');
  lock.isLocked=true; await nextTick(); api.get.mockClear();
  await state.refreshMail({quiet:true}); expect(api.get).not.toHaveBeenCalled();
  lock.isLocked=false; await nextTick(); await flushPromises(); expect(api.get).toHaveBeenCalled();
});
it('cancels folder loading when switching to a People view', async () => {
  const old=deferred(); api.get.mockReturnValueOnce(old.promise);
  state.navId='unknown'; const first=state.loadConversations();
  const config=api.get.mock.calls.at(-1)[1];
  state.selectNav('people','staff'); expect(config.signal.aborted).toBe(true);
  old.resolve({data:{conversations:[{id:999}]}}); await first;
  expect(state.conversations.some(c=>c.id===999)).toBe(false); expect(state.loadingList).toBe(false);
});

it('does not reload the reading pane on every composer autosave', async () => {
  state.navId='inbox';api.get.mockClear();
  state.onComposerMessage({origin:window.location.origin,data:{type:'email-drafts-changed',change:'draft'}});
  await flushPromises();expect(api.get).not.toHaveBeenCalled();
  state.onComposerMessage({origin:window.location.origin,data:{type:'email-drafts-changed',change:'delivery'}});
  await flushPromises();expect(api.get).toHaveBeenCalled();
});

it('searches older email bodies on the server and retains matches absent from the preview',async()=>{
 state.inboxChannel='email';state.navId='inbox';state.listSearch='older sentence';
 api.get.mockResolvedValue({data:{conversations:[{id:30,channel:'email',subject:'A different title',last_message_preview:'Latest reply'}]}});
 await state.loadConversations();
 expect(api.get).toHaveBeenCalledWith('/communications/conversations',expect.objectContaining({params:expect.objectContaining({q:'older sentence',channel:'email',hubScope:1,filter:'all',limit:80,offset:0})}));
 expect(state.filteredConversations.map(c=>c.id)).toEqual([30]);
});
it('appends additional search results without duplicate threads',async()=>{
 state.inboxChannel='email';state.navId='inbox';state.listSearch='older sentence';state.conversations=[{id:30,channel:'email'}];
 api.get.mockResolvedValue({data:{conversations:[{id:30,channel:'email'},{id:31,channel:'email'}]}});
 await state.loadConversations({append:true});
 expect(state.conversations.map(c=>c.id)).toEqual([30,31]);
 expect(api.get).toHaveBeenCalledWith('/communications/conversations',expect.objectContaining({params:expect.objectContaining({offset:1})}));
});
it('lists failed sends separately, opens the actual conversation, and never exposes discard as a retry',async()=>{
 state.navId='needs_attention';api.get.mockResolvedValue({data:{items:[{messageId:40,conversationId:10,subject:'Failed email',deliveryLabel:'Send failed'}]}});
 await state.loadConversations();expect(state.conversations[0]).toMatchObject({id:'failed-40',conversationId:10,deliveryLabel:'Send failed'});
 expect(state.conversations[0].draftId).toBeUndefined();
});
it('remembers the selected folder and channel using an account-and-agency preference only',()=>{
 state.inboxChannel='email';state.selectNav('inbox','sent');
 expect(JSON.parse(localStorage.getItem('messaging-view:5:2'))).toEqual({folder:'sent',channel:'email'});
 state.restoreMailboxView();expect(state.navId).toBe('sent');expect(state.inboxChannel).toBe('email');
 localStorage.removeItem('messaging-view:5:2');
});
it('keeps Mentions search local instead of turning it into an unfiltered email search',()=>{
 state.navId='mentions';state.inboxChannel='email';expect(state.emailSearchEnabled).toBe(false);
});

it('opens a new email immediately after choosing a person even when history is slow', async () => {
  api.get.mockImplementation(() => new Promise(() => {}));
  await state.startConversationWithPerson(person);
  expect(openEmailComposer).toHaveBeenCalledWith(expect.anything(), { mode:'new', agencyId:2, to:'alice@example.org' });
  expect(state.showNew).toBe(false);
});
it('places a new draft before existing subjects and removes it after sending', async () => {
  state.selected=person;
  state.onWorkspaceChanged({detail:{change:'draft',draft:{id:'new-1',agencyId:2,mode:'new',state:'editing',to:person.email,subject:'New topic'}}});
  await nextTick();
  expect(state.personNewDrafts[0].subject).toBe('New topic');
  expect(wrapper.text()).toContain('Draft · New topic');
  state.onWorkspaceChanged({detail:{change:'delivery',draft:{id:'new-1',agencyId:2,mode:'new',state:'sent'}}});
  expect(state.personNewDrafts).toHaveLength(0);
});
it('shows the school in the person profile and internal message author', async () => {
  state.selected={...person,kinds:['school_staff'],schoolNames:['Cheyenne El'],title:'School counselor'};
  state.sendMethod='internal';state.timeline=[{id:'chat-7',channel:'internal',direction:'inbound',bodyPreview:'Hello',createdAt:'2026-10-01',sender:{displayName:'Ava',schoolNames:['Cheyenne El'],title:'School counselor'},meta:{threadId:1}}];
  await nextTick();expect(wrapper.text()).toContain('Cheyenne El');
  expect(wrapper.find('.msg-hub-sender-school').text()).toBe('Cheyenne El · School counselor');
});

it('keeps the Email channel selected when choosing school staff who normally prefer internal chat', async () => {
  state.inboxChannel='email';
  await state.startConversationWithPerson({...person,kinds:['school_staff'],preferredMethod:'internal'});
  expect(state.sendMethod).toBe('email');
  expect(openEmailComposer).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({mode:'new',to:person.email}));
});

describe('channel and group entry points', () => {
  it('makes channel browsing available from the main Messages hub', async () => {
    await wrapper.findAll('button').find(b => b.text() === '# Channels').trigger('click');
    expect(routing.push).toHaveBeenCalledWith({ path: '/messages', query: { view: 'workspace', tab: 'channels' } });
  });
  it('opens the group picker directly', async () => {
    await wrapper.findAll('button').find(b => b.text() === 'Group chat').trigger('click');
    expect(wrapper.findComponent({ name: 'StartConversationModal' }).props('channel')).toBe('group');
  });
  it('keeps unread channel messages unread until the destination loads', async () => {
    const channel = { id: 'chat-42', hubKind: 'channel', threadId: 42, primary_participant_name: 'Denver', is_unread: true };
    await state.pickConversation(channel);
    expect(routing.push).toHaveBeenCalledWith({ path: '/messages', query: { view: 'workspace', tab: 'channels', threadId: '42', agencyId: '2' } });
    expect(api.post.mock.calls.some(([url]) => url === '/chat/threads/42/read')).toBe(false);
    expect(channel.is_unread).toBe(true);
  });
  it('reports a failed opening without clearing unread', async () => {
    routing.push.mockRejectedValueOnce(new Error('navigation failed'));
    const group = { id: 'chat-43', hubKind: 'group', threadId: 43, primary_participant_name: 'Team', is_unread: true };
    await state.pickConversation(group);
    expect(state.error).toContain('Could not open');
    expect(api.post.mock.calls.some(([url]) => url === '/chat/threads/43/read')).toBe(false);
    expect(group.is_unread).toBe(true);
  });
});

describe('reading layout and unread navigation', () => {
  it('loads a selected mailbox before pagination and retains its id for the visible group filter', async () => {
    state.selected = null; state.inboxChannel = 'group'; state.selectedGroupInboxId = 7; state.navId = 'unread';
    api.get.mockImplementation(async url => ({ data: url === '/messages/hub/unread'
      ? { items: [{ id: 'email-20', kind: 'email', channel: 'email', conversationId: 20, inbox_id: 7, is_ticketed_group: true, is_unread: true }] }
      : { summary: { unread: 3, unreadByChannel: { group: 3 }, unreadByInbox: { 7: 3 } } } }));
    await state.loadConversations();
    expect(api.get).toHaveBeenCalledWith('/messages/hub/unread', expect.objectContaining({ params: expect.objectContaining({ channel: 'group', inboxId: 7 }) }));
    expect(state.filteredConversations).toHaveLength(1);
    expect(state.inboxBadgeCount('unread')).toBe(3);
  });
  it('keeps notices in separate green review categories and submits a scoped bulk review', async () => {
    state.selected = null; state.inboxChannel = 'group'; state.navId = 'unread';
    state.selectedReviewCategory = 'enrollment_packets';
    state.inboxCounts = { unread: 4, unreadByChannel: { email: 4 }, reviewByCategory: { enrollment_packets: 2 } };
    state.conversations = [{ id: 20, channel: 'email', message_category: 'enrollment_packets', is_review_notice: true, is_unread: true }];
    await nextTick();
    expect(state.filteredConversations).toHaveLength(1);
    expect(wrapper.text()).toContain('2 to review');
    expect(state.inboxBadgeCount('unread')).toBe(2);
    expect(wrapper.findAll('.msg-hub-review-count').some(item => item.text() === 'To review')).toBe(true);
    await state.reviewAllNotices();
    expect(api.post).toHaveBeenCalledWith('/communications/review-notices', { agencyId: 2, category: 'enrollment_packets' }, expect.objectContaining({ skipGlobalLoading: true }));
  });
  it('closes a linked ticket without replying and removes it from the reader', async () => {
    state.selected = null;
    state.conversationPreview = { conversation: { id: 20, agency_id: 2, channel: 'email', support_ticket_id: 793, ticket_status: 'open' }, messages: [] };
    await state.closePreviewTicketWithoutReply();
    expect(api.post).toHaveBeenCalledWith('/support-tickets/793/close', { reason: 'no_reply_needed' }, expect.objectContaining({ skipGlobalLoading: true }));
    expect(api.post.mock.calls.some(([url]) => /reply|send/.test(url))).toBe(false);
    expect(state.conversationPreview).toBeNull();
  });
  it('archives a closed group ticket for everyone and offers Undo from My messages', async () => {
    state.authStore.user.role = 'support';
    state.departmentInboxes = [{ id: 7, agency_id: 2, is_ticketed_group: true }];
    state.selected = null;
    state.conversationPreview = { conversation: {
      id: 20, agency_id: 2, channel: 'email', is_ticketed_group: true, support_ticket_id: 793, ticket_status: 'closed'
    }, messages: [], ticketThreadRevision: 12 };
    api.post.mockResolvedValueOnce({ data: { ticketId: 793, conversationId: 20, undoId: 'archive-793', undoSeconds: 20 } });
    await nextTick();
    const archive = wrapper.findAll('button').find(button => button.text() === 'Resolve & archive');
    await archive.trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/communications/conversations/20/close-and-archive',
      { expectedLastMessageId: 12 }, expect.anything());
    const undo = wrapper.findAll('button').find(button => button.text() === 'Undo');
    await undo.trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/communications/conversations/20/close-and-archive',
      { undoId: 'archive-793' }, expect.anything());
    expect(state.previewArchiveReceipt).toBeNull();
  });
  it.each([false, true])('keeps full-screen navigation history after updating read state (keep unread: %s)', async keepUnread => {
    state.selected = null; state.navId = 'unread'; state.inboxChannel = 'email';
    const rows = [10, 20].map(id => ({ id, channel: 'email', conversationId: id, is_unread: true }));
    state.conversations = rows;
    api.get.mockImplementation(async url => ({ data: url.startsWith('/communications/conversations/') ? { conversation: { id: Number(url.split('/').at(-1)), channel: 'email' }, messages: [] } : {} }));
    await state.pickConversation(rows[0]); state.readerFullscreen = true;
    await state.reviewAndNext(keepUnread);
    expect(api.patch).toHaveBeenCalledWith('/communications/conversations/10', keepUnread ? { markUnread: true } : { markRead: true }, expect.objectContaining({ skipGlobalLoading: true }));
    expect(state.selectedConversation.id).toBe(20); expect(state.readerFullscreen).toBe(true);
    await state.navigateReader(-1); expect(state.selectedConversation.id).toBe(10);
  });
  it('opens a compact full-screen inbox, sorts loaded rows and appends the next scoped page', async () => {
    state.selected = null;
    state.inboxChannel = 'all';
    state.navId = 'inbox';
    const item = (id, displayName, is_unread) => ({ id: 'email-'+id, conversationId: id, kind: 'email', channel: 'email', displayName, subject: 'Subject '+id, preview: 'Preview', is_unread, sortAt: '2026-11-19T12:00:00Z' });
    api.get.mockImplementation(async (url, config) => {
      if (url !== '/messages/hub/inbox') return { data: {} };
      if (config.params.cursor === 'next-page') return { data: { items: [item(5, 'Avery Example', false)] } };
      return { data: { items: [item(7, 'Zoe Example', false), item(6, 'Jordan Example', true)], nextCursor: 'next-page' } };
    });
    await state.loadConversations();
    await wrapper.findAll('button').find(button => button.text() === 'Full screen').trigger('click');
    const fullscreen = document.querySelector('.msg-hub.list-fullscreen');
    expect(fullscreen.querySelectorAll('.compact-inbox-row')).toHaveLength(2);
    const sort = fullscreen.querySelector('.msg-hub-sort select');
    sort.value = 'sender';
    sort.dispatchEvent(new Event('change'));
    await nextTick();
    expect(fullscreen.querySelector('.compact-inbox-row').textContent).toContain('Jordan Example');
    [...fullscreen.querySelectorAll('button')].find(button => button.textContent === 'Show more messages').click();
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/messages/hub/inbox', expect.objectContaining({ params: expect.objectContaining({ agencyId: 2, cursor: 'next-page' }) }));
    expect(fullscreen.querySelectorAll('.compact-inbox-row')).toHaveLength(3);
    expect(fullscreen.querySelector('.compact-inbox-row').textContent).toContain('Avery Example');
  });
  it('keeps claimed email review separate from personal unread and filters full-screen Inbox on the server', async () => {
    state.selected = null;
    state.inboxChannel = 'all';
    state.navId = 'inbox';
    const item = (id, subject, is_unread, claimant) => ({ id: 'email-'+id, conversationId:id, kind:'email', channel:'email',
      displayName:'Example sender', subject, is_unread, support_ticket_id:id, ticket_claimed_by_user_id:claimant });
    const claimed = item(1, 'Claimed and unread', true, 5);
    const unclaimed = item(2, 'Unclaimed and unread', true, null);
    const read = item(3, 'Claimed and read', false, 5);
    api.get.mockImplementation(async (url, config) => {
      if (url === '/messages/hub/inbox') return { data:{items:config.params.category === 'claimed_ticket_notices' ? [claimed, read] : [claimed, unclaimed, read]} };
      if (url === '/messages/hub/unread') return { data: {items:[claimed, unclaimed]} };
      return { data:{} };
    });
    await state.loadConversations();
    expect(wrapper.findAll('.msg-hub-row')).toHaveLength(3);
    expect(wrapper.findAll('.claimed-ticket-notice')).toHaveLength(1);
    expect(wrapper.get('.claimed-ticket-notice').text()).toContain('To review');
    await wrapper.findAll('button').find(button => button.text() === 'Full screen').trigger('click');
    const fullscreen = document.querySelector('.msg-hub.list-fullscreen');
    const filters = fullscreen.querySelector('[aria-label="Full-screen inbox filters"]');
    const select = async label => {
      [...filters.querySelectorAll('button')].find(button => button.textContent.trim() === label).click();
      await flushPromises();
    };
    expect(fullscreen.querySelectorAll('.compact-inbox-row')).toHaveLength(3);
    await select('Claimed ticket notices');
    expect(api.get).toHaveBeenCalledWith('/messages/hub/inbox', expect.objectContaining({ params: expect.objectContaining({ channel:'all', category:'claimed_ticket_notices' }) }));
    expect(fullscreen.querySelectorAll('.compact-inbox-row')).toHaveLength(2);
    expect(fullscreen.querySelector('.compact-inbox-row.claimed-ticket-notice')).not.toBeNull();
    await select('Unread');
    expect(fullscreen.querySelectorAll('.compact-inbox-row')).toHaveLength(2);
    await select('Inbox');
    expect(fullscreen.querySelectorAll('.compact-inbox-row')).toHaveLength(3);
  });
  it('collapses folders, list, and details independently', async () => {
    expect(state.detailsCollapsed).toBe(true);
    for (const label of ['Hide folders', 'Hide message list', 'Show details']) {
      await wrapper.findAll('button').find(button => button.text() === label).trigger('click');
    }
    expect(wrapper.find('.msg-hub').classes()).toContain('folders-collapsed');
    expect(wrapper.find('.msg-hub-grid').classes()).toContain('list-collapsed');
    expect(wrapper.find('.msg-hub-grid').classes()).not.toContain('context-collapsed');
    await state.backToList();
    expect(wrapper.find('.msg-hub-grid').classes()).not.toContain('list-collapsed');
  });
  it('opens full screen and returns to the same message and panel layout with Back or Escape', async () => {
    state.selected = null;
    state.selectedConversation = { id: 20, channel: 'email' };
    state.conversationPreview = { conversation: { id: 20 }, messages: [] };
    state.listColCollapsed = true;
    await nextTick();
    const previousOverflow = document.body.style.overflow;
    await wrapper.findAll('button').find(button => button.text() === 'Full screen').trigger('click');
    await nextTick();
    expect(document.querySelector('.reader-fullscreen')).not.toBeNull();
    expect(document.body.style.overflow).toBe('hidden');
    document.querySelector('.reader-fullscreen .msg-hub-reading-controls button').click();
    await nextTick();
    expect(state.readerFullscreen).toBe(false);
    expect(state.selectedConversation.id).toBe(20);
    expect(state.listColCollapsed).toBe(true);
    expect(document.body.style.overflow).toBe(previousOverflow);
    state.readerFullscreen = true;
    await nextTick();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(state.readerFullscreen).toBe(false);
  });
  it('keeps Previous and Next working when opened unread messages leave the list', async () => {
    state.selected = null;
    state.navId = 'unread';
    const rows = [10, 20, 30].map(id => ({ id, channel: 'email', conversationId: id, is_unread: true }));
    state.conversations = rows;
    api.get.mockImplementation(async url => ({ data: url.startsWith('/communications/conversations/')
      ? { conversation: { id: Number(url.split('/').at(-1)), channel: 'email' }, messages: [{ id: Number(url.split('/').at(-1)) * 10 }], readEpoch: '4', readAcknowledged: false } : {} }));
    api.patch.mockResolvedValue({ data: { readAcknowledged: true } });
    await state.pickConversation(rows[0]); await flushPromises();
    expect(state.conversations.map(row => row.id)).toEqual([20, 30]);
    expect(state.readingIndex).toBe(0);
    await state.navigateReader(1); await flushPromises();
    expect(state.selectedConversation.id).toBe(20);
    expect(state.conversations.map(row => row.id)).toEqual([30]);
    await state.navigateReader(-1);
    expect(state.selectedConversation.id).toBe(10);
    expect(state.readingSequence).toHaveLength(3);
  });
  it('shows unread counts for the selected channel and preserves the independent global dashboard total', async () => {
    setGlobalUnread(9);
    state.inboxChannel = 'email';
    api.get.mockResolvedValue({ data: { summary: { unread: 6, unreadByChannel: { email: 3, internal: 2, secure: 1 } } } });
    await state.loadInboxCounts();
    expect(state.inboxBadgeCount('unread')).toBe(3);
    expect(state.inboxCounts.unread).toBe(6);
    state.inboxChannel = 'secure';
    expect(state.inboxBadgeCount('unread')).toBe(1);
    state.inboxChannel = 'all';
    expect(state.inboxBadgeCount('unread')).toBe(9);
    expect(globalCounts.value.unreadMessagesCount).toBe(9);
  });
  it('labels an unavailable count and restores the badge on a successful refresh', async () => {
    setGlobalUnread(0, 'unavailable');
    state.inboxChannel = 'all';
    api.get.mockRejectedValue(new Error('Summary unavailable'));
    await state.loadInboxCounts({fresh:true});
    await nextTick();
    expect(wrapper.text()).toContain('Message counts are unavailable');
    expect(state.channelUnreadCount('all')).toBeNull();
    setGlobalUnread(7);
    api.get.mockResolvedValue({data:{summary:{unread:7, unreadByChannel:{internal:7}}}});
    await state.loadInboxCounts({fresh:true});
    await nextTick();
    expect(wrapper.text()).not.toContain('Message counts are unavailable');
    expect(state.channelUnreadCount('all')).toBe(7);
  });
  it('shows every channel’s unread badge independently of the open folder and loaded page', async () => {
    setGlobalUnread(14);
    state.inboxChannel = 'email';
    state.conversations = [];
    api.get.mockResolvedValue({ data: { summary: { unread: 14,
      unreadByChannel: { email: 3, internal: 2, secure: 1, sms: 2, channel: 1, group: 2, call: 1, voicemail: 2 }
    } } });
    await state.loadInboxCounts();
    await nextTick();
    for (const [channel, count] of Object.entries({ all: 14, email: 3, internal: 2, secure: 1, sms: 2, calls: 3, channel: 1, group: 3 })) {
      const badge = wrapper.find(`[data-channel="${channel}"] .msg-hub-channel-count`);
      expect(badge.text()).toBe(String(count));
      expect(badge.attributes('aria-label')).toBe(channel === 'all' ? `${count} unread conversations across your authorized organizations.` : `${count} unread conversations`);
    }
    state.inboxChannel = 'calls';
    expect(state.inboxBadgeCount('unread')).toBe(3);
    api.get.mockResolvedValue({ data: { summary: { unread: 11,
      unreadByChannel: { internal: 2, secure: 1, sms: 2, channel: 1, group: 2, call: 1, voicemail: 2 }
    } } });
    await state.loadInboxCounts();
    await nextTick();
    expect(wrapper.find('[data-channel="email"] .msg-hub-channel-count').exists()).toBe(false);
    expect(wrapper.find('[data-channel="all"] .msg-hub-channel-count').text()).toBe('14');
  });
  it.each(['sms', 'calls'])('loads stored %s conversations with the appropriate new-message action', async channel => {
    state.selected = null; state.inboxChannel = channel; state.navId = 'unread';
    const storedChannel = channel === 'calls' ? 'voicemail' : 'sms';
    api.get.mockImplementation(async url => ({ data: url === '/messages/hub/unread'
      ? { items: [{ id: 90, conversationId: 90, channel: storedChannel, displayName: 'Saved conversation', is_unread: true }] }
      : {} }));
    await state.loadConversations();
    await nextTick();
    expect(api.get).toHaveBeenCalledWith('/messages/hub/unread', expect.objectContaining({ params: expect.objectContaining({ channel }) }));
    expect(state.filteredConversations).toHaveLength(1);
    expect(wrapper.text()).toContain('Saved conversation');
    expect(wrapper.text()).not.toContain('Coming soon');
    expect(wrapper.find('.msg-hub-head-actions .btn-primary').element.disabled).toBe(channel === 'calls');
  });
  it('offers a route to unread messages in other channels instead of saying caught up', async () => {
    state.selected = null; state.navId = 'unread'; state.inboxChannel = 'email'; state.conversations = [];
    state.inboxCounts = { unread: 3, unreadByChannel: { internal: 3, email: 0 } };
    await nextTick();
    expect(wrapper.text()).toContain('No unread emails in this view.');
    expect(wrapper.text()).toContain('Show unread across all channels (3)');
  });
  it('shows the screenshot access banner only for a 403, then clears it after an authorized refresh', async () => {
    state.selected = null; state.navId = 'inbox'; state.inboxChannel = 'email'; state.conversations = [];
    api.get.mockRejectedValueOnce({ response: { status: 403, data: { error: { message: 'Access denied' } } } });
    await state.loadConversations();
    await nextTick();
    expect(wrapper.text()).toContain('Inbox views need Communications access.');
    expect(wrapper.text()).toContain('Messages could not be loaded. Please try Refresh.');
    api.get.mockResolvedValue({ data: { items: [{ id: 99, conversationId: 99, channel: 'email', displayName: 'Recovered mail' }] } });
    await state.loadConversations();
    await nextTick();
    expect(state.error).toBe('');
    expect(wrapper.text()).toContain('Recovered mail');
    expect(wrapper.text()).not.toContain('Inbox views need Communications access.');
  });
  it('shows a loading failure rather than an empty-inbox success message', async () => {
    state.selected = null; state.navId = 'unread'; state.conversations = [];
    api.get.mockRejectedValueOnce({ response: { status: 503, data: { error: { message: 'Could not load your email. Please try Refresh.' } } } });
    await state.loadConversations();
    await nextTick();
    expect(wrapper.text()).toContain('Messages could not be loaded. Please try Refresh.');
    expect(wrapper.text()).not.toContain('You’re caught up');
    expect(wrapper.text()).not.toContain('Inbox views need Communications access.');
  });
});
it('opens the provider composer with the explicitly chosen forwarding reply recipients',()=>{
 state.conversationPreview={conversation:{id:101,channel:'email'},messages:[]};
 state.composeEmail({mode:'reply',to:'visitor@example.org',cc:'sam@agency.test',forwardRecipient:true});
 expect(openEmailComposer).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({conversationId:101,to:'visitor@example.org',cc:'sam@agency.test',forwardRecipient:true}));
});


it('coalesces overlapping inbox counts, evicts completed reads and refreshes after a mutation',async()=>{
 api.get.mockClear();const first=deferred();
 api.get.mockImplementation(url=>url==='/communications/attention-summary'?first.promise:Promise.resolve({data:{}}));
 const a=state.loadInboxCounts(),b=state.loadInboxCounts();await flushPromises();
 expect(api.get.mock.calls.filter(([url])=>url==='/communications/attention-summary')).toHaveLength(1);
 const changed=state.loadInboxCounts({fresh:true});
 api.get.mockImplementation(async()=>({data:{summary:{unread:8}}}));
 first.resolve({data:{summary:{unread:9}}});await Promise.all([a,b,changed]);
 expect(api.get.mock.calls.filter(([url])=>url==='/communications/attention-summary')).toHaveLength(2);
 expect(state.inboxCounts.unread).toBe(8);
 await state.loadInboxCounts();expect(api.get.mock.calls.filter(([url])=>url==='/communications/attention-summary')).toHaveLength(3);
});
it('discards late counts after an actor change and retries a failed read',async()=>{
 const pending=deferred();api.get.mockReturnValueOnce(pending.promise);const previous=state.inboxCounts.unread;
 const first=state.loadInboxCounts();state.authStore.user.id=6;
 pending.resolve({data:{summary:{unread:999}}});await first;expect(state.inboxCounts.unread).toBe(previous);
 api.get.mockRejectedValueOnce(new Error('synthetic unavailable'));await state.loadInboxCounts();
 api.get.mockResolvedValue({data:{summary:{unread:7}}});await state.loadInboxCounts();expect(state.inboxCounts.unread).toBe(7);
});
