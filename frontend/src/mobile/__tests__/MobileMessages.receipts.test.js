import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createRouter, createWebHistory } from 'vue-router';
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('axios', () => ({ default: api }));
vi.mock('../../services/api', () => ({ default: api }));
import MobileMessages from '../MobileMessages.vue';

let wrapper, router, observed, epoch;
const rows = [100, 101].map(id => ({ id, thread_id: 11, sender_user_id: 2, body: `Secure body ${id}`, created_at: '2026-12-06T12:00:00Z' }));
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear(); epoch = '4';
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.stubGlobal('IntersectionObserver', class { constructor(callback) { observed = callback; } observe() {} disconnect() {} });
  api.get.mockImplementation(async url => ({ data: url.endsWith('/messages/inbox')
    ? { items: [], counts: { all: { unread: 2 }, secure: { unread: 2 } } }
    : url.endsWith('/messages/chat/11') ? { id: 11, message_channel: 'secure', thread_type: 'direct', participants: [] }
    : { messages: rows, readEpoch: epoch, firstUnreadId: 100, hasOlder: false } }));
  api.post.mockResolvedValue({ data: { readAcknowledged: true, applied: true, recordedViews: 1, readStateChanged: true } });
});
afterEach(() => { wrapper?.unmount(); router?.options.history.destroy(); document.body.innerHTML = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function start() {
  router = createRouter({ history: createWebHistory(), routes: [{ path: '/:pathMatch(.*)*', component: { template: '<span />' } }] });
  await router.push('/mobile/workspace?view=home&suite=secure&threadId=11&secure=1');
  wrapper = mount(MobileMessages, { attachTo: document.body, props: { apiBase: '/api/quick-view', sessionToken: 'scoped', userId: 1, visible: true }, global: { plugins: [router] } });
  await flushPromises();
}
describe('mobile exact visible personal receipts', () => {
  it('keeps concealed secure messages unread and acknowledges only the explicitly revealed body', async () => {
    await start();
    observed([{ isIntersecting: true, intersectionRatio: 1, target: wrapper.get('[data-message-id="100"]').element }]);
    await flushPromises(); expect(api.post).not.toHaveBeenCalled();
    await wrapper.findAll('.mm-secure-toggle')[0].trigger('click'); await flushPromises();
    expect(wrapper.text()).toContain('Secure body 100'); expect(wrapper.text()).not.toContain('Secure body 101');
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/api/quick-view/messages/chat/11/viewed',
      { messageIds: [100], observedReadEpoch: '4' }, expect.any(Object));
    observed([{ isIntersecting: true, intersectionRatio: 1, target: wrapper.get('[data-message-id="100"]').element }]);
    await flushPromises(); expect(api.post).toHaveBeenCalledTimes(1);
  });
  it('never retries a stale body version after a deliberate Mark unread', async () => {
    api.post.mockResolvedValue({ data: { readAcknowledged: false, applied: false, stale: true, readEpoch: '5' } });
    await start(); const countReads = () => api.get.mock.calls.filter(([url]) => url.endsWith('/messages/inbox')).length;
    const before = countReads();
    await wrapper.findAll('.mm-secure-toggle')[0].trigger('click'); await flushPromises();
    await wrapper.findAll('.mm-secure-toggle')[0].trigger('click');
    await wrapper.findAll('.mm-secure-toggle')[0].trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1); expect(countReads()).toBe(before);
    expect(wrapper.text()).toContain('Secure body 100');
  });
  it('does not acknowledge an unfocused or unversioned secure body', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    await start(); await wrapper.findAll('.mm-secure-toggle')[0].trigger('click'); await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
    wrapper.unmount(); router.options.history.destroy();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true); epoch = undefined;
    await start(); await wrapper.findAll('.mm-secure-toggle')[0].trigger('click'); await flushPromises();
    expect(api.post).not.toHaveBeenCalled();
  });
});
