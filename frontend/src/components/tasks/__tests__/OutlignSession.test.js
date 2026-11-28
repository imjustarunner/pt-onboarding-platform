import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import ProjectSession from '../ProjectSession.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 1, first_name: 'Synthetic' } }) }));
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));
let session;
beforeEach(() => { vi.useFakeTimers(); vi.resetAllMocks(); session = { instanceId: 'one', hostUserId: 2, mode: 'in_person', tab: 'tasks' }; api.get.mockImplementation(async () => ({ data: { session, videoConfigured: false } })); api.post.mockImplementation(async () => ({ data: { session } })); api.put.mockResolvedValue({ data: {} }); api.delete.mockResolvedValue({ data: {} }); });
afterEach(() => vi.useRealTimers());
const open = async () => { const w = shallowMount(ProjectSession, { props: { projectId: 20, currentTab: 'overview', canEdit: true } }); await flushPromises(); return w; };
describe('Project sessions', () => {
  it('joins the shared project view, follows the presenter and supports independent browsing', async () => {
    const w = await open(); await w.findAll('button').find(b => b.text().includes('Join')).trigger('click'); await flushPromises();
    expect(w.emitted('sync-tab')[0]).toEqual(['tasks']);
    await w.get('input[type=checkbox]').setValue(false); session = { ...session, tab: 'lists' };
    await vi.advanceTimersByTimeAsync(3000); await flushPromises(); expect(w.emitted('sync-tab')).toHaveLength(1);
    await w.get('input[type=checkbox]').setValue(true); expect(w.emitted('sync-tab').at(-1)).toEqual(['lists']); w.unmount();
  });
  it('only publishes tab changes for the host and ends the session for everyone', async () => {
    session.hostUserId = 1; const w = await open(); await w.findAll('button').find(b => b.text().includes('Join')).trigger('click'); await flushPromises();
    await w.setProps({ currentTab: 'tasks' }); await w.setProps({ currentTab: 'lists' }); await flushPromises();
    expect(api.put).toHaveBeenCalledWith('/task-projects/20/session', { tab: 'lists' }, expect.any(Object));
    await w.findAll('button').find(b => b.text() === 'End for everyone').trigger('click'); await flushPromises(); expect(api.delete).toHaveBeenCalledWith('/task-projects/20/session', expect.any(Object)); w.unmount();
  });
  it('leaves when the session ends and stops polling after unmount', async () => {
    const w = await open(); await w.findAll('button').find(b => b.text().includes('Join')).trigger('click'); await flushPromises(); session = null;
    await vi.advanceTimersByTimeAsync(3000); await flushPromises(); expect(w.text()).toContain('The session ended'); w.unmount();
    const calls = api.get.mock.calls.length; await vi.advanceTimersByTimeAsync(9000); expect(api.get).toHaveBeenCalledTimes(calls);
  });
  it('keeps video unavailable when the environment is unconfigured', async () => {
    session = null; const w = await open(); expect(w.findAll('button').find(b => b.text() === 'Start video session').element.disabled).toBe(true); w.unmount();
  });
});
