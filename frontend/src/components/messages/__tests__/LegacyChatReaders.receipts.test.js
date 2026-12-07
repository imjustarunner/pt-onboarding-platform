import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { reactive } from 'vue';
const f = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() }, auth: null }));
vi.mock('../../../services/api', () => ({ default: f.api }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => f.auth }));
import Thread from '../MessageThread.vue';
import SchoolMessages from '../../school/redesign/SchoolPortalMessagesPanel.vue';

let wrapper;
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const body = (id = 10, epoch = '4', channel = 'internal') => ({ data: [{ id, sender_user_id: 2, body: `Visible ${id}`, message_channel: channel }], headers: { 'x-conversa-read-epoch': epoch } });
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear();
  f.auth = reactive({ user: { id: 1, role: 'school_staff' } });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  f.api.get.mockResolvedValue(body());
  f.api.post.mockResolvedValue({ data: { readAcknowledged: true } });
});
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; vi.restoreAllMocks(); vi.useRealTimers(); });

describe('embedded and school chat receipt compatibility', () => {
  it('uses the returned epoch after the embedded event body renders', async () => {
    wrapper = shallowMount(Thread, { attachTo: document.body, props: { threadId: 11, meId: 1 } });
    await flushPromises();
    expect(wrapper.vm.$.setupState.loading).toBe(false);
    expect(f.api.post).toHaveBeenCalledExactlyOnceWith('/chat/threads/11/read', { lastReadMessageId: 10, observedReadEpoch: '4' });
  });

  it('ignores an old embedded body after its thread changes', async () => {
    const old = deferred();
    f.api.get.mockImplementation(url => url.includes('/11/') ? old.promise : Promise.resolve(body(20)));
    wrapper = shallowMount(Thread, { attachTo: document.body, props: { threadId: 11, meId: 1 } });
    await wrapper.setProps({ threadId: 22 }); await flushPromises();
    old.resolve(body(10)); await flushPromises();
    expect(wrapper.vm.$.setupState.messages.map(message => message.id)).toEqual([20]);
    expect(f.api.post.mock.calls.map(([url]) => url)).toEqual(['/chat/threads/22/read']);
  });

  it('preserves unread when an embedded event section is collapsed or its epoch is missing', async () => {
    const host = document.createElement('div'); host.style.display = 'none'; document.body.appendChild(host);
    wrapper = shallowMount(Thread, { attachTo: host, props: { threadId: 11, meId: 1 } }); await flushPromises();
    expect(f.api.post).not.toHaveBeenCalled();
    host.style.display = ''; f.api.get.mockResolvedValue(body(11, null));
    await wrapper.vm.refresh(); await flushPromises();
    expect(f.api.post).not.toHaveBeenCalled();
  });

  it('does not turn event polling or sending into a new personal read', async () => {
    vi.useFakeTimers();
    wrapper = shallowMount(Thread, { attachTo: document.body, props: { threadId: 11, meId: 1 } }); await flushPromises();
    f.api.post.mockClear(); f.api.get.mockResolvedValue(body(12, '5'));
    await vi.advanceTimersByTimeAsync(12000); await flushPromises();
    expect(wrapper.vm.$.setupState.messages[0].id).toBe(12); expect(f.api.post).not.toHaveBeenCalled();
    const state = wrapper.vm.$.setupState;
    state.sharedAudience = { prepareSend: vi.fn(async () => true) }; state.composerText = 'A reply';
    f.api.post.mockResolvedValue({ data: { id: 13, body: 'A reply', sender_user_id: 1 } });
    await state.send(); await flushPromises();
    expect(f.api.post.mock.calls.map(([url]) => url)).toEqual(['/chat/threads/11/messages']);
  });

  it('uses exact secure IDs if an authorized embedded thread is secure', async () => {
    f.api.get.mockResolvedValue(body(10, '4', 'secure'));
    wrapper = shallowMount(Thread, { attachTo: document.body, props: { threadId: 11, meId: 1 } }); await flushPromises();
    expect(f.api.post).toHaveBeenCalledExactlyOnceWith('/chat/threads/11/read-messages', { messageIds: [10], observedReadEpoch: '4' });
  });

  const school = async () => {
    const thread = { thread_id: 11, agency_id: 451, other_participant: { first_name: 'Colleague' }, unread_count: 1 };
    f.api.get.mockImplementation(async url => url === '/chat/threads' ? { data: [thread] }
      : url.endsWith('/messages') ? body() : { data: [] });
    wrapper = shallowMount(SchoolMessages, { attachTo: document.body, props: { schoolOrganizationId: 451 } }); await flushPromises();
    return wrapper.vm.$.setupState;
  };
  it('acknowledges the rendered school conversation with its epoch and refreshes counts only after success', async () => {
    const state = await school();
    f.api.post.mockResolvedValue({ data: { readAcknowledged: false, readEpoch: '5', stale: true } });
    const listReads = () => f.api.get.mock.calls.filter(([url]) => url === '/chat/threads').length;
    const before = listReads(); await state.selectItem(state.allItems[0]); await flushPromises();
    expect(state.messagesLoading).toBe(false);
    expect(f.api.post).toHaveBeenCalledExactlyOnceWith('/chat/threads/11/read',
      { lastReadMessageId: 10, observedReadEpoch: '4' }, { skipGlobalLoading: true });
    expect(listReads()).toBe(before);
  });

  it('does not acknowledge a school conversation after switching to its email tab', async () => {
    const state = await school(), pending = deferred();
    f.api.get.mockImplementation(url => url.endsWith('/11/messages') ? pending.promise : Promise.resolve({ data: [] }));
    const open = state.selectItem(state.allItems[0]); state.activeChannel = 'email';
    pending.resolve(body()); await open; await flushPromises();
    expect(f.api.post).not.toHaveBeenCalled();
  });
});
