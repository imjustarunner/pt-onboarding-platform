import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';

const f = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), auth: null, agency: null, lock: null, route: null }));
vi.mock('../../../services/api', () => ({ default: { get: f.get, post: f.post, patch: vi.fn() } }));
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
  f.get.mockResolvedValue({ data: {} }); f.post.mockResolvedValue({ data: {} });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  wrapper = shallowMount(Hub, { global: { stubs: { RouterLink: true, Teleport: false } } });
  state = wrapper.vm.$.setupState;
  await flushPromises();
  f.get.mockClear(); f.post.mockClear();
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
    body.resolve({ data: { items: [message(10)] } });
    await open;
    expect(state.timeline.map(m => m.id)).toEqual(['chat-10']);
    expect(state.composeAgencyId).toBe(10);
    expect(state.loadingTimeline).toBe(false);
  });

  it('keeps the effective tenant stable when the authorized response enriches an inbox person', async () => {
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline')
      ? { person: person(2), items: [message(10)] } : {} }));
    await state.pickPerson({ personKey: 'user:2@10', preferredMethod: 'internal' });
    expect(state.timeline.map(m => m.id)).toEqual(['chat-10']);
    expect(state.selected.agencyId).toBe(10);
    expect(f.post).toHaveBeenCalledWith('/chat/threads/11/read', {}, expect.any(Object));
  });

  it('finishes displaying the authorized body without waiting for its read acknowledgment', async () => {
    const receipt = deferred();
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { items: [message(10)] } : {} }));
    f.post.mockImplementation(url => url.endsWith('/read') ? receipt.promise : Promise.resolve({ data: {} }));
    await state.pickPerson(person(2));
    expect(state.loadingTimeline).toBe(false);
    expect(state.visibleTimeline.map(m => m.id)).toEqual(['chat-10']);
    expect(f.post).toHaveBeenCalledWith('/chat/threads/11/read', {}, expect.any(Object));
    await flushPromises();
    f.get.mockClear();
    receipt.resolve({ data: {} });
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
    second.resolve({ data: { person: person(3), items: [{ ...message(20), meta: { threadId: 22, messageId: 20 } }] } });
    await openB;
    first.resolve({ data: { person: person(2), items: [message(10)] } });
    await openA;
    expect(state.selected.personKey).toBe('user:3@10');
    expect(state.timeline.map(m => m.id)).toEqual(['chat-20']);
    expect(f.post.mock.calls.filter(([url]) => url.endsWith('/read')).map(([url]) => url)).toEqual(['/chat/threads/22/read']);
    expect(state.loadingTimeline).toBe(false);
  });

  it('shows authorized email history while sender setup is still pending and keeps send disabled', async () => {
    const setup = deferred();
    f.get.mockImplementation(url => url === '/messages/hub/send-agencies' ? setup.promise
      : Promise.resolve({ data: url.endsWith('/timeline') ? { items: [message(20, 'email')] } : {} }));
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
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { items } : {} }));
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
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { items } : {} }));
    await state.pickPerson(recipient, { keepClientContext: true });
    state.openPersonSubjectThread(state.secureSubjectThreads[0]);
    state.composeBody = 'Unsent secure reply';
    const activeTopic = state.activeEmailThreadKey;
    const lists = deferred();
    items = [secureMessage(10), secureMessage(11)];
    const defaultPerson = { ...person(2, 'secure'), clientId: 82, clientMessaging: { clientId: 82, talkingToUserId: 2 } };
    f.get.mockImplementation(url => url.endsWith('/timeline') ? Promise.resolve({ data: { person: defaultPerson, items } }) : lists.promise);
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
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { items: [message(10)] } : {} }));
    await state.pickPerson(person(2));
    f.get.mockImplementation(url => url.endsWith('/timeline') ? Promise.reject(new Error('Network unavailable')) : Promise.resolve({ data: {} }));
    const success = await state.refreshMail({ quiet: true });
    expect(success).toBe(false);
    expect(state.timeline.map(m => m.id)).toEqual(['chat-10']);
    expect(state.error).toBe('Could not load timeline');
  });

  it('removes prior content when the active reader is no longer authorized', async () => {
    f.get.mockImplementation(url => Promise.resolve({ data: url.endsWith('/timeline') ? { items: [message(10)] } : {} }));
    await state.pickPerson(person(2));
    f.get.mockImplementation(url => url.endsWith('/timeline')
      ? Promise.reject({ response: { status: 403, data: { error: { message: 'Conversation access changed' } } } })
      : Promise.resolve({ data: {} }));
    expect(await state.refreshMail({ quiet: true })).toBe(false);
    expect(state.timeline).toEqual([]);
    expect(state.error).toBe('Conversation access changed');
  });

  it('drops a late timeline after session lock and sends no read receipt', async () => {
    const body = deferred();
    f.get.mockImplementation(url => url.endsWith('/timeline') ? body.promise : Promise.resolve({ data: {} }));
    const open = state.pickPerson(person(2));
    f.lock.isLocked = true;
    await flushPromises();
    body.resolve({ data: { items: [message(10)] } });
    await open;
    expect(state.timeline).toEqual([]);
    expect(f.post.mock.calls.some(([url]) => url.endsWith('/read'))).toBe(false);
  });

  it('loads optional details only when opened and discards their old person response', async () => {
    const files = deferred();
    f.get.mockImplementation(url => url.endsWith('/files') ? files.promise
      : Promise.resolve({ data: url.endsWith('/timeline') ? { items: [] } : {} }));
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
      : Promise.resolve({ data: url.endsWith('/timeline') ? { items: [] }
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
