import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';

const fixture = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), auth: null, agency: null }));
vi.mock('../../../services/api', () => ({ default: { get: fixture.get, post: fixture.post } }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => fixture.auth }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => fixture.agency }));
vi.mock('../../../store/presenceSession', () => ({ usePresenceSessionStore: () => ({}) }));
vi.mock('../../../store/branding', () => ({ useBrandingStore: () => ({ getOrganizationChromeIconUrl: () => null }) }));
vi.mock('../../../composables/useMessageViews', () => ({ useMessageViews: () => {} }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/synthetic/messages', params: { organizationSlug: 'synthetic' }, query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}));
import Workspace from '../MessagesWorkspace.vue';

let wrapper, state;
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const message = id => ({ id, body: `Fictional message ${id}`, sender_user_id: 2, message_channel: 'internal' });
beforeEach(async () => {
  vi.clearAllMocks();
  fixture.auth = reactive({ user: { id: 1, role: 'provider' }, isAuthenticated: true });
  fixture.agency = reactive({ currentAgency: { id: 10 }, userAgencies: [{ id: 10, organization_type: 'agency' }] });
  fixture.get.mockResolvedValue({ data: [] });
  fixture.post.mockResolvedValue({ data: {} });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  wrapper = shallowMount(Workspace, { props: { layout: 'page' }, global: { stubs: { RouterLink: true } } });
  await flushPromises();
  state = wrapper.vm.$.setupState;
  fixture.get.mockClear(); fixture.post.mockClear();
});
afterEach(() => { wrapper?.unmount(); vi.restoreAllMocks(); });

describe('Team chat reader request scope', () => {
  it('keeps B content and sends no wrong-thread read when A resolves last', async () => {
    const a = deferred(), b = deferred();
    fixture.get.mockImplementation(url => url === '/chat/threads/11/messages' ? a.promise : url === '/chat/threads/22/messages' ? b.promise : Promise.resolve({ data: [] }));
    state.activeThreadAgencyId = 10;
    state.activeThreadId = 11;
    const first = state.loadMessages({ markRead: true });
    state.activeThreadId = 22;
    const second = state.loadMessages({ markRead: true });
    b.resolve({ data: [message(220)] }); await second;
    a.resolve({ data: [message(110)] }); await first;
    expect(state.chatMessages.map(m => m.id)).toEqual([220]);
    expect(fixture.post.mock.calls.filter(([url]) => url.endsWith('/read'))).toEqual([
      ['/chat/threads/22/read', { lastReadMessageId: 220 }, { skipGlobalLoading: true }]
    ]);
    expect(state.chatLoading).toBe(false);
  });

  it('does not let an earlier A response replace a newer A after an A/B/A sequence', async () => {
    const oldA = deferred(), freshA = deferred();
    let calls = 0;
    fixture.get.mockImplementation(url => url.endsWith('/11/messages') ? (++calls === 1 ? oldA.promise : freshA.promise) : Promise.resolve({ data: [] }));
    state.activeThreadId = 11;
    const first = state.loadMessages({ markRead: false });
    state.activeThreadId = 22;
    state.activeThreadId = 11;
    const second = state.loadMessages({ markRead: false });
    freshA.resolve({ data: [message(112)] }); await second;
    oldA.resolve({ data: [message(110)] }); await first;
    expect(state.chatMessages.map(m => m.id)).toEqual([112]);
  });

  it('discards a late failure and leaves the selected reader usable', async () => {
    const old = deferred();
    fixture.get.mockImplementation(url => url.endsWith('/11/messages') ? old.promise : Promise.resolve({ data: [message(220)] }));
    state.activeThreadId = 11;
    const first = state.loadMessages({ markRead: false });
    state.activeThreadId = 22;
    await state.loadMessages({ markRead: false });
    old.reject({ response: { status: 403, data: { error: { message: 'Old scope denied' } } } });
    await first;
    expect(state.chatMessages.map(m => m.id)).toEqual([220]);
    expect(state.chatError).toBe('');
  });

  it('does not publish or mark read after the actor changes', async () => {
    const pending = deferred();
    fixture.get.mockReturnValue(pending.promise);
    state.activeThreadId = 11;
    const read = state.loadMessages({ markRead: true });
    fixture.auth.user = { id: 3, role: 'provider' };
    pending.resolve({ data: [message(110)] }); await read;
    expect(state.chatMessages).toEqual([]);
    expect(fixture.post.mock.calls.some(([url]) => url.endsWith('/read'))).toBe(false);
  });

  it('updates passive content without marking an unfocused tab read', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    fixture.get.mockResolvedValue({ data: [message(110)] });
    state.activeThreadId = 11;
    await state.loadMessages({ markRead: true });
    expect(state.chatMessages.map(m => m.id)).toEqual([110]);
    expect(fixture.post.mock.calls.some(([url]) => url.endsWith('/read'))).toBe(false);
  });
});
