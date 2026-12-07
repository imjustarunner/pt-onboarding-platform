import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
const state = vi.hoisted(() => ({ user: { id: 1, role: 'provider' }, currentAgency: { id: 2 } }));
vi.mock('../auth', () => ({ useAuthStore: () => ({ user: state.user }) }));
vi.mock('../agency', () => ({ useAgencyStore: () => state }));
vi.mock('../../composables/useSessionPolling', () => ({ canPollWorkspace: () => true }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('../../services/startupRequests', () => ({
  startupRequestScope: () => JSON.stringify(['session', 'token', state.user.id, state.user.role, state.currentAgency?.id, null, null]),
  getStartupData: (url, options) => api.get(url, options)
}));
import api from '../../services/api';
import { useCommunicationsCountsStore } from '../communicationsCounts';
import { CONVERSA_READ_STATE_EVENT } from '../../utils/conversaUnreadEvents.js';
const snapshot = (unread, extra = {}) => ({ version: 1, scope: 'all_authorized_organizations',
  unit: 'unread_conversations', status: 'complete', unread, unreadByChannel: { email: unread }, ...extra });
beforeEach(() => {
  setActivePinia(createPinia()); vi.resetAllMocks(); localStorage.clear(); sessionStorage.clear();
  state.currentAgency = { id: 2 }; state.user = reactive({ id: 1, role: 'provider' });
});
afterEach(() => { useCommunicationsCountsStore().$dispose(); vi.useRealTimers(); });
describe('global personal unread authority', () => {
  it.each(['client_guardian', 'client'])('does not request staff communications for %s', async role => {
    state.user.role = role; const store = useCommunicationsCountsStore();
    await store.fetchCounts(); expect(api.get).not.toHaveBeenCalled();
    expect(store.unreadCountKnown).toBe(false);
  });
  it('requests one server-derived all-authorized-organizations snapshot without client-selected scopes', async () => {
    api.get.mockResolvedValue({ data: snapshot(45) });
    const store = useCommunicationsCountsStore(); await store.fetchCounts();
    expect(store.unreadMessagesCount).toBe(45);
    expect(api.get).toHaveBeenCalledWith('/communications/unread-summary', expect.not.objectContaining({ params: expect.anything() }));
    expect(api.get).toHaveBeenCalledTimes(1);
  });
  it('does not produce 2 → 5 → 2 as the selected agency and Hub refresh change', async () => {
    api.get.mockResolvedValue({ data: snapshot(5) });
    const store = useCommunicationsCountsStore(); await store.fetchCounts();
    state.currentAgency = { id: 7 }; const pending = store.fetchCounts();
    expect(store.unreadMessagesCount).toBe(5); await pending;
    await store.fetchUnread({ fresh: true }); state.currentAgency = { id: 2 }; await store.fetchCounts();
    expect(store.unreadMessagesCount).toBe(5);
    expect(api.get.mock.calls.every(([url]) => url === '/communications/unread-summary')).toBe(true);
  });
  it('still fetches the global badge when no working agency is selected', async () => {
    state.currentAgency = null; api.get.mockResolvedValue({ data: snapshot(6) });
    const store = useCommunicationsCountsStore(); await store.fetchCounts();
    expect(store.unreadMessagesCount).toBe(6);
  });
  it('coalesces repeated fetches and preserves separate work counters', async () => {
    state.user.role = 'admin'; const pending = [];
    api.get.mockImplementation(url => new Promise(resolve => pending.push(() => resolve({ data: url === '/communications/unread-summary'
      ? snapshot(6) : { tickets: { open: 2, in_progress: 3 }, engagement: { pendingCount: 8, qualityIssuesCount: 4 }, count: 5 } }))));
    const store = useCommunicationsCountsStore(); const calls = [store.fetchCounts(), store.fetchCounts(), store.fetchCounts()];
    expect(api.get).toHaveBeenCalledTimes(3); pending.forEach(finish => finish()); await Promise.all(calls);
    expect(store.pendingDeliveryCount).toBe(8); expect(store.supportAttentionCount).toBe(5);
    expect(store.unreadMessagesCount).toBe(6);
  });
  it('keeps a visibly stale last confirmed value when one dependency fails', async () => {
    api.get.mockResolvedValueOnce({ data: snapshot(5) }).mockResolvedValueOnce({ data: snapshot(null, { status: 'partial', unreadByChannel: null }) });
    const store = useCommunicationsCountsStore(); await store.fetchUnread(); await store.fetchUnread();
    expect(store.unreadMessagesCount).toBe(5); expect(store.unreadCountStatus).toBe('stale');
    expect(store.unreadBadge.text).toBe('5?'); expect(store.unreadBadge.title).toContain('not current');
  });
  it('shows unknown instead of a successful zero before the first usable response', async () => {
    api.get.mockRejectedValue(new Error('offline')); const store = useCommunicationsCountsStore(); await store.fetchUnread();
    expect(store.unreadCountKnown).toBe(false); expect(store.unreadBadge.text).toBe('?');
  });
  it('clears cached counts on authorization failure', async () => {
    api.get.mockResolvedValueOnce({ data: snapshot(9) }).mockRejectedValueOnce({ response: { status: 403 } });
    const store = useCommunicationsCountsStore(); await store.fetchUnread(); await store.fetchUnread();
    expect(store.unreadCountKnown).toBe(false); expect(store.unreadMessagesCount).toBe(0);
  });
  it('rejects an email-only or inconsistent successful response', async () => {
    api.get.mockResolvedValue({ data: snapshot(5, { unreadByChannel: { email: 2 } }) });
    const store = useCommunicationsCountsStore(); await store.fetchUnread();
    expect(store.unreadCountStatus).toBe('unavailable');
  });
  it('ignores responses from the previous account', async () => {
    let finishOld; api.get.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValue({ data: snapshot(3) });
    const store = useCommunicationsCountsStore(); const old = store.fetchUnread();
    state.user = { id: 9, role: 'provider' }; await store.fetchUnread();
    finishOld({ data: snapshot(99) }); await old; expect(store.unreadMessagesCount).toBe(3);
  });
  it('does not overwrite a fresh post-read snapshot with an older in-flight response', async () => {
    let finishOld; api.get.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValue({ data: snapshot(2) });
    const store = useCommunicationsCountsStore(); const old = store.fetchUnread();
    await store.fetchUnread({ fresh: true }); finishOld({ data: snapshot(5) }); await old;
    expect(store.unreadMessagesCount).toBe(2);
  });
  it('clears a role-specific cached count immediately and ignores the old role response', async () => {
    vi.useFakeTimers(); let finishOld;
    api.get.mockResolvedValueOnce({ data: snapshot(9) })
      .mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValue({ data: snapshot(2) });
    const store = useCommunicationsCountsStore(); await store.fetchUnread();
    const old = store.fetchUnread(); state.user.role = 'staff';
    expect(store.unreadCountKnown).toBe(false);
    finishOld({ data: snapshot(90) }); await old;
    await vi.advanceTimersByTimeAsync(200);
    expect(store.unreadMessagesCount).toBe(2);
  });
  it('debounces read mutations from every surface without guessing a new unread number', async () => {
    vi.useFakeTimers(); api.get.mockResolvedValueOnce({ data: snapshot(5) }).mockResolvedValue({ data: snapshot(3) });
    const store = useCommunicationsCountsStore(); await store.fetchUnread();
    for (let index = 0; index < 5; index++) window.dispatchEvent(new CustomEvent(CONVERSA_READ_STATE_EVENT));
    expect(store.unreadMessagesCount).toBe(5);
    await vi.advanceTimersByTimeAsync(200);
    expect(api.get).toHaveBeenCalledTimes(2); expect(store.unreadMessagesCount).toBe(3);
  });
  it('invalidates a changed authorization ceiling without confusing it with ordinary organization selection', async () => {
    vi.useFakeTimers(); let finishOld;
    api.get.mockResolvedValueOnce({ data: snapshot(9) })
      .mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValue({ data: snapshot(1) });
    const store = useCommunicationsCountsStore(); await store.fetchUnread();
    const old = store.fetchUnread(); state.user.scopedAgencyId = 7;
    expect(store.unreadCountKnown).toBe(false);
    finishOld({ data: snapshot(90) }); await old; await vi.advanceTimersByTimeAsync(200);
    expect(store.unreadMessagesCount).toBe(1);
  });
  it('falls back to delivery counts if the separate work summary fails', async () => {
    state.user.role = 'admin'; api.get.mockImplementation(url => url === '/communications/center-summary'
      ? Promise.reject(new Error('unavailable')) : Promise.resolve({ data: url === '/communications/unread-summary' ? snapshot(4) : { count: 7, qualityIssuesCount: 2 } }));
    const store = useCommunicationsCountsStore(); await store.fetchCounts();
    expect(store.pendingDeliveryCount).toBe(7); expect(store.qualityIssuesCount).toBe(2); expect(store.unreadMessagesCount).toBe(4);
  });
  it('does not call staff unread endpoints for a school staff account', async () => {
    state.user.role = 'school_staff'; api.get.mockResolvedValue({ data: {} });
    await useCommunicationsCountsStore().fetchCounts();
    expect(api.get.mock.calls.some(([url]) => url === '/communications/unread-summary')).toBe(false);
  });
});
