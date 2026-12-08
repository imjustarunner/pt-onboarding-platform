import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';

const f = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), auth: null, agency: null, lock: null, route: null }));
vi.mock('../../../services/api', () => ({ default: { get: f.get, post: f.post, patch: f.patch } }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => f.auth }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => f.agency }));
vi.mock('../../../store/sessionLock', () => ({ useSessionLockStore: () => f.lock }));
vi.mock('../../../store/communicationsCounts', () => ({ useCommunicationsCountsStore: () => ({ unreadMessagesCount: 0 }) }));
vi.mock('vue-router', () => ({ useRoute: () => f.route, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
import Hub from '../MessagesHubShell.vue';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const person = (id, method = 'internal') => ({ personKey: `user:${id}@10`, userId: id, agencyId: 10, displayName: `Fictional employee ${id}`, kinds: ['staff'], methods: [{ id: method, available: true }], preferredMethod: method });
const message = (id, channel = 'internal') => ({ id: `chat-${id}`, channel, bodyPreview: `Fictional message ${id}`, createdAt: `2026-12-06T12:00:${String(id % 60).padStart(2, '0')}Z`, direction: 'inbound', meta: { threadId: 11, messageId: id } });
let wrapper, state;
beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  f.auth = reactive({ user: { id: 1, role: 'provider' } });
  f.agency = reactive({ currentAgency: { id: 10 }, userAgencies: [{ id: 10, organization_type: 'agency' }] });
  f.lock = reactive({ isLocked: false, warningActive: false });
  f.route = reactive({ path: '/synthetic/messages', params: { organizationSlug: 'synthetic' }, query: {} });
  f.get.mockResolvedValue({ data: {} }); f.post.mockResolvedValue({ data: { readAcknowledged: true, applied: true } });
  f.patch.mockResolvedValue({ data: { readAcknowledged: true } });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  wrapper = shallowMount(Hub, { global: { stubs: { RouterLink: true, Teleport: false } } });
  state = wrapper.vm.$.setupState;
  await flushPromises();
  f.get.mockClear(); f.post.mockClear(); f.patch.mockClear();
});
afterEach(() => { wrapper?.unmount(); vi.restoreAllMocks(); });

describe('Hub authorized reader lifecycle', () => {
  it('opens internal content without requesting email sender setup or collapsed details', async () => {
    const body = deferred();
    f.get.mockImplementation(url => url.endsWith('/timeline') ? body.promise : Promise.resolve({ data: {} }));
    const open = state.pickPerson(person(2));
    await flushPromises();
    expect(f.get.mock.calls.some(([url]) => url.endsWith('/timeline'))).toBe(true);
    expect(f.get.mock.calls.some(([url]) => /send-agencies|\/aliases|signature-preview|\/files|\/activity/.test(url))).toBe(false);
    body.resolve({ data: { readEpoch: '4', items: [message(10)] } });
    await open;
    expect(state.timeline.map(m => m.id)).toEqual(['chat-10']);
    expect(state.composeAgencyId).toBe(10);
    expect(state.loadingTimeline).toBe(false);
  });

  it('keeps the effective tenant stable when the authorized response enriches an inbox person', async () => {
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline')
      ? { readEpoch: '4', person: person(2), items: [message(10)] } : {} }));
    await state.pickPerson({ personKey: 'user:2@10', preferredMethod: 'internal' });
    expect(state.timeline.map(m => m.id)).toEqual(['chat-10']);
    expect(state.selected.agencyId).toBe(10);
    expect(f.post).toHaveBeenCalledWith('/chat/threads/11/read', { lastReadMessageId: 10, observedReadEpoch: '4' }, expect.any(Object));
  });

  it('finishes displaying the authorized body without waiting for its read acknowledgment', async () => {
    const receipt = deferred();
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items: [message(10)] } : {} }));
    f.post.mockImplementation(url => url.endsWith('/read') ? receipt.promise : Promise.resolve({ data: {} }));
    await state.pickPerson(person(2));
    expect(state.loadingTimeline).toBe(false);
    expect(state.visibleTimeline.map(m => m.id)).toEqual(['chat-10']);
    expect(f.post).toHaveBeenCalledWith('/chat/threads/11/read', { lastReadMessageId: 10, observedReadEpoch: '4' }, expect.any(Object));
    await flushPromises();
    f.get.mockClear();
    receipt.resolve({ data: { readAcknowledged: true, applied: true } });
    await flushPromises();
    expect(f.get.mock.calls.some(([url]) => url === '/communications/attention-summary')).toBe(true);
  });

  it('discards a previous person’s late body and read acknowledgment after rapid selection', async () => {
    const first = deferred(), second = deferred();
    f.get.mockImplementation(url => url.endsWith('/timeline')
      ? (url.includes('user%3A2') ? first.promise : second.promise)
      : Promise.resolve({ data: {} }));
    const openA = state.pickPerson(person(2));
    const openB = state.pickPerson(person(3));
    second.resolve({ data: { readEpoch: '4', person: person(3), items: [{ ...message(20), meta: { threadId: 22, messageId: 20 } }] } });
    await openB;
    first.resolve({ data: { readEpoch: '4', person: person(2), items: [message(10)] } });
    await openA;
    expect(state.selected.personKey).toBe('user:3@10');
    expect(state.timeline.map(m => m.id)).toEqual(['chat-20']);
    expect(f.post.mock.calls.filter(([url]) => url.endsWith('/read')).map(([url]) => url)).toEqual(['/chat/threads/22/read']);
    expect(state.loadingTimeline).toBe(false);
  });

  it('keeps an unread row when a newer Mark unread rejects the delayed read receipt', async () => {
    state.navId = 'unread';
    state.conversations = [{ id: 'chat-thread-11', threadId: 11, personKey: 'user:2@10', channel: 'internal', is_unread: true }];
    const receipt = deferred();
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline')
      ? { readEpoch: '4', items: [message(10)] } : {} }));
    f.post.mockReturnValue(receipt.promise);
    await state.pickPerson(person(2));
    expect(state.conversations.map(row => row.id)).toEqual(['chat-thread-11']);
    receipt.resolve({ data: { readAcknowledged: false, applied: false, stale: true, readEpoch: '5' } });
    await flushPromises();
    expect(state.conversations[0].is_unread).toBe(true);
    expect(wrapper.emitted('personal-read-change')).toBeUndefined();
    expect(f.post).toHaveBeenCalledTimes(1);
  });

  it('reads only the selected secure subject and leaves an unopened subject unread', async () => {
    const secure = (id, topicId) => ({ ...message(id, 'secure'), meta: { threadId: 11, messageId: id, topicId, subject: `Subject ${topicId}` } });
    state.navId = 'unread';
    state.conversations = [{ id: 'secure-thread-11', threadId: 11, personKey: 'user:2@10', channel: 'secure', is_unread: true }];
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline')
      ? { readEpoch: '4', items: [secure(10, 901), secure(12, 902)] } : {} }));
    await state.pickPerson(person(2, 'secure'));
    expect(f.post.mock.calls.some(([url]) => /\/read(?:-messages)?$/.test(url))).toBe(false);
    expect(state.conversations[0].is_unread).toBe(true);
    expect(state.secureSubjectThreads).toHaveLength(2);
    await state.openPersonSubjectThread(state.secureSubjectThreads.find(topic => topic.messages.some(item => item.meta.messageId === 10)));
    await flushPromises();
    expect(f.post).toHaveBeenCalledWith('/chat/threads/11/read-messages',
      { messageIds: [10], observedReadEpoch: '4' }, expect.any(Object));
    expect(f.post.mock.calls.some(([url]) => url === '/chat/threads/11/read')).toBe(false);
    expect(state.conversations[0].is_unread).toBe(true);
  });

  it('displays a body without an epoch but does not invent a successful read', async () => {
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { items: [message(10)] } : {} }));
    await state.pickPerson(person(2));
    expect(state.visibleTimeline.map(item => item.id)).toEqual(['chat-10']);
    expect(f.post).not.toHaveBeenCalled();
    expect(wrapper.emitted('personal-read-change')).toBeUndefined();
  });

  it('renders email before its bounded receipt and never relies on body GET to mark it read', async () => {
    const receipt = deferred();
    f.get.mockResolvedValue({ data: { conversation: { id: 70, channel: 'email' },
      messages: [{ id: 702, direction: 'inbound', body_text: 'Visible email' }], readEpoch: '4', readAcknowledged: false } });
    f.patch.mockImplementation(() => {
      expect(state.loadingEmail).toBe(false);
      expect(state.conversationPreview.messages[0].body_text).toBe('Visible email');
      return receipt.promise;
    });
    await state.pickConversation({ id: 70, channel: 'email', is_unread: true });
    expect(f.get).toHaveBeenCalledWith('/communications/conversations/70', expect.objectContaining({ params: expect.objectContaining({ markRead: '0' }) }));
    expect(f.patch).toHaveBeenCalledExactlyOnceWith('/communications/conversations/70',
      { markRead: true, observedReadEpoch: '4', messageId: 702, ticketMessageId: 0 }, expect.objectContaining({ skipGlobalLoading: true }));
    expect(wrapper.emitted('personal-read-change')).toBeUndefined();
    receipt.resolve({ data: { readAcknowledged: true } }); await flushPromises();
    expect(wrapper.emitted('personal-read-change')).toHaveLength(1);
  });

  it('discards a late email body without acknowledging it after another conversation is opened', async () => {
    const first = deferred();
    f.get.mockImplementation(url => url === '/communications/conversations/70' ? first.promise
      : Promise.resolve({ data: url === '/communications/conversations/80'
        ? { conversation: { id: 80, channel: 'email' }, messages: [{ id: 802 }], readEpoch: '4' } : {} }));
    const openA = state.pickConversation({ id: 70, channel: 'email' });
    await state.pickConversation({ id: 80, channel: 'email' });
    first.resolve({ data: { conversation: { id: 70, channel: 'email' }, messages: [{ id: 702 }], readEpoch: '4' } });
    await openA; await flushPromises();
    expect(state.conversationPreview.conversation.id).toBe(80);
    expect(f.patch.mock.calls.map(([url]) => url)).toEqual(['/communications/conversations/80']);
  });

  it('keeps email unread when its returned-body epoch is stale or the reader has lost focus', async () => {
    const row = { id: 70, conversationId: 70, channel: 'email', is_unread: true };
    state.navId = 'unread'; state.conversations = [row];
    f.get.mockResolvedValue({ data: { conversation: { id: 70, channel: 'email' }, messages: [{ id: 702 }], readEpoch: '4' } });
    f.patch.mockResolvedValue({ data: { readAcknowledged: false, stale: true, readEpoch: '5' } });
    await state.pickConversation(row); await flushPromises();
    expect(state.conversations[0].is_unread).toBe(true);
    expect(wrapper.emitted('personal-read-change')).toBeUndefined();
    f.patch.mockClear(); vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    await state.pickConversation(row);
    expect(f.patch).not.toHaveBeenCalled();
  });

  it('shows authorized email history while sender setup is still pending and keeps send disabled', async () => {
    const setup = deferred();
    f.get.mockImplementation(url => url === '/messages/hub/send-agencies' ? setup.promise
      : Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items: [message(20, 'email')] } : {} }));
    await state.pickPerson(person(2, 'email'));
    expect(state.timeline.map(m => m.id)).toEqual(['chat-20']);
    expect(state.loadingTimeline).toBe(false);
    expect(state.preparingEmailComposer).toBe(true);
    state.composeBody = 'Preserve this draft';
    expect(state.canSendCompose).toBe(false);
    setup.resolve({ data: { agencies: [{ id: 10 }] } });
    await flushPromises();
    expect(state.preparingEmailComposer).toBe(false);
    expect(state.composeBody).toBe('Preserve this draft');
  });

  it('refreshes an open internal timeline automatically without reading unseen new content or replacing the draft', async () => {
    let items = [message(10)];
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items } : {} }));
    await state.pickPerson(person(2));
    state.composeBody = 'Unsent draft';
    f.post.mockClear(); f.get.mockClear();
    items = [message(10), message(11)];
    await state.refreshMail({ quiet: true });
    expect(f.get.mock.calls.some(([url]) => url.endsWith('/timeline'))).toBe(true);
    expect(state.timeline.map(m => m.id)).toEqual(['chat-10', 'chat-11']);
    expect(state.composeBody).toBe('Unsent draft');
    expect(f.post.mock.calls.some(([url]) => url.endsWith('/read'))).toBe(false);
  });

  it('refreshes the selected secure topic while unrelated list reads are pending without changing the audience or draft', async () => {
    const secureMessage = id => ({ ...message(id, 'secure'), meta: { threadId: 11, messageId: id, topicId: 901, subject: 'Fictional secure topic' } });
    let items = [secureMessage(10)];
    const recipient = { ...person(2, 'secure'), clientId: 81, clientMessaging: { clientId: 81, talkingToUserId: 2, guardians: [{ userId: 2 }] } };
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items } : {} }));
    await state.pickPerson(recipient, { keepClientContext: true });
    await state.openPersonSubjectThread(state.secureSubjectThreads[0]);
    state.composeBody = 'Unsent secure reply';
    const activeTopic = state.activeEmailThreadKey;
    const lists = deferred();
    items = [secureMessage(10), secureMessage(11)];
    const defaultPerson = { ...person(2, 'secure'), clientId: 82, clientMessaging: { clientId: 82, talkingToUserId: 2 } };
    f.get.mockImplementation(url => url.endsWith('/timeline') ? Promise.resolve({ data: { readEpoch: '4', person: defaultPerson, items } }) : lists.promise);
    f.post.mockClear();
    const refresh = state.refreshMail({ quiet: true });
    await flushPromises();
    expect(state.visibleTimeline.map(m => m.id)).toEqual(['chat-10', 'chat-11']);
    expect(state.activeEmailThreadKey).toBe(activeTopic);
    expect(state.selected.clientId).toBe(81);
    expect(state.selected.clientMessaging.clientId).toBe(81);
    expect(state.selected.clientMessaging.talkingToUserId).toBe(2);
    expect(state.composeBody).toBe('Unsent secure reply');
    expect(f.post.mock.calls.some(([url]) => url.endsWith('/read'))).toBe(false);
    lists.resolve({ data: {} });
    await refresh;
  });

  it('retains authorized visible content and reports an unavailable passive refresh', async () => {
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items: [message(10)] } : {} }));
    await state.pickPerson(person(2));
    f.get.mockImplementation(url => url.endsWith('/timeline') ? Promise.reject(new Error('Network unavailable')) : Promise.resolve({ data: {} }));
    const success = await state.refreshMail({ quiet: true });
    expect(success).toBe(false);
    expect(state.timeline.map(m => m.id)).toEqual(['chat-10']);
    expect(state.timelineError).toBe('Could not load timeline');
  });

  it('removes prior content when the active reader is no longer authorized', async () => {
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items: [message(10)] } : {} }));
    await state.pickPerson(person(2));
    f.get.mockImplementation(url => url.endsWith('/timeline')
      ? Promise.reject({ response: { status: 403, data: { error: { message: 'Conversation access changed' } } } })
      : Promise.resolve({ data: {} }));
    expect(await state.refreshMail({ quiet: true })).toBe(false);
    expect(state.timeline).toEqual([]);
    expect(state.timelineError).toBe('Conversation access changed');
  });

  it('drops a late timeline after session lock and sends no read receipt', async () => {
    const body = deferred();
    f.get.mockImplementation(url => url.endsWith('/timeline') ? body.promise : Promise.resolve({ data: {} }));
    const open = state.pickPerson(person(2));
    f.lock.isLocked = true;
    await flushPromises();
    body.resolve({ data: { readEpoch: '4', items: [message(10)] } });
    await open;
    expect(state.timeline).toEqual([]);
    expect(f.post.mock.calls.some(([url]) => url.endsWith('/read'))).toBe(false);
  });

  it('loads optional details only when opened and discards their old person response', async () => {
    const files = deferred();
    f.get.mockImplementation(url => url.endsWith('/files') ? files.promise
      : Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items: [] } : {} }));
    await state.pickPerson(person(2));
    expect(f.get.mock.calls.some(([url]) => url.endsWith('/files'))).toBe(false);
    state.detailsCollapsed = false;
    await flushPromises();
    expect(f.get.mock.calls.some(([url]) => url.endsWith('/files'))).toBe(true);
    state.closePerson();
    files.resolve({ data: { files: [{ id: 501, filename: 'fictional-private-file.txt' }] } });
    await flushPromises();
    expect(state.recentFiles).toEqual([]);
    expect(state.loadingContext).toBe(false);
  });

  it('does not overwrite the selected email sender with another person’s late setup result', async () => {
    const oldSetup = deferred();
    let requests = 0;
    f.get.mockImplementation(url => url === '/messages/hub/send-agencies'
      ? (++requests === 1 ? oldSetup.promise : Promise.resolve({ data: { agencies: [{ id: 10 }] } }))
      : Promise.resolve({ data: url.endsWith('/timeline') ? { readEpoch: '4', items: [] }
        : url === '/messages/hub/aliases' ? { aliases: [{ id: 15, email: 'current@example.com', kind: 'personal' }] } : {} }));
    await state.pickPerson(person(2, 'email'));
    await state.pickPerson(person(3, 'email'));
    await flushPromises();
    oldSetup.resolve({ data: { agencies: [{ id: 99 }] } });
    await flushPromises();
    expect(state.selected.personKey).toBe('user:3@10');
    expect(state.composeAgencyId).toBe(10);
    expect(state.composeFromAliasId).toBe(15);
    expect(state.sendAgencies.map(a => a.id)).toEqual([10]);
  });
});

describe('open reader recovery', () => {
  it('clears the timeline alert on recovery while preserving an unrelated action error', async () => {
    f.get.mockImplementation(url => url.endsWith('/timeline') ? Promise.reject(new Error('offline')) : Promise.resolve({ data: {} }));
    await state.pickPerson(person(2));
    expect(state.timelineError).toBeTruthy();
    state.error = 'Synthetic action error';
    f.get.mockResolvedValue({ data: { items: [message(12)] } });
    await state.loadTimeline(person(2).personKey, { quiet: true, markRead: false });
    expect(state.timelineError).toBe('');
    expect(state.error).toBe('Synthetic action error');
    expect(state.timeline.map(row => row.id)).toEqual(['chat-12']);
  });
  it('replaces a due queue receipt after the worker publishes the native message without another send or read receipt', async () => {
    vi.useFakeTimers();
    try {
      const queued = { ...message(12), id: 'hubq-12', createdAt: new Date().toISOString(), direction: 'outbound', meta: { queueId: 12, sendStatus: 'scheduled' } };
      let items = [queued];
      f.get.mockImplementation(async url => ({ data: url.endsWith('/timeline') ? { items } : {} }));
      await state.pickPerson(person(2));
      expect(state.timeline[0].id).toBe('hubq-12');
      items = [{ ...message(58), direction: 'outbound' }];
      const writes = f.post.mock.calls.length;
      await vi.advanceTimersByTimeAsync(5100);
      expect(state.timeline.map(row => row.id)).toEqual(['chat-58']);
      expect(f.post.mock.calls.length).toBe(writes);
    } finally { vi.useRealTimers(); }
  });
});
