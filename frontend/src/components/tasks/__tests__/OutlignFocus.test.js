import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import OutlignFocus from '../OutlignFocus.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 1 } }) }));
const task = { id: 10, title: 'Plan launch', status: 'pending' };
beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockImplementation(async url => ({ data: url === '/me/task-focus' ? [] : { tasks: [task] } }));
  api.put.mockResolvedValue({ data: { ok: true } }); api.delete.mockResolvedValue({ data: { ok: true } }); api.post.mockResolvedValue({ data: { event: { id: 101 } } });
});
describe('user-controlled focus', () => {
  it('adds and removes task references without creating or deleting a task', async () => {
    const w = mount(OutlignFocus, { props: { agencyId: 7 } }); await flushPromises();
    await w.findAll('button').find(b => b.text() === 'Add tasks to focus').trigger('click');
    await w.get('.focus-picker-results button').trigger('click'); await flushPromises();
    expect(api.put).toHaveBeenCalledWith('/me/task-focus/10', expect.objectContaining({ day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }), expect.any(Object));
    await w.get('[aria-label="Remove Plan launch from focus"]').trigger('click'); await flushPromises();
    expect(api.delete.mock.calls[0][0]).toBe('/me/task-focus/10'); expect(api.post).not.toHaveBeenCalled(); w.unmount();
  });
  it('starts the existing focus experience with a private scheduled block and the chosen task', async () => {
    api.get.mockImplementation(async url => ({ data: url === '/me/task-focus' ? [task] : { tasks: [task] } }));
    const w = mount(OutlignFocus, { props: { agencyId: 7 } }); await flushPromises();
    await w.findAll('button').find(b => b.text() === 'Start 25-minute focus session').trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/users/1/schedule-events', expect.objectContaining({ agencyId: 7, focusSessionEnabled: true, isPrivate: true }), expect.any(Object));
    expect(api.post).toHaveBeenCalledWith('/schedule-block-assignments/101', { assignableType: 'task', assignableId: 10 }, expect.any(Object));
    expect(w.emitted('start-focus')[0][0].id).toBe(101); w.unmount();
  });
  it('retries failed task attachment using the saved focus block', async () => {
    api.get.mockImplementation(async url => ({ data: url === '/me/task-focus' ? [task] : { tasks: [task] } }));
    api.post.mockImplementation(async url => { if (url.includes('assignments')) throw new Error('offline'); return { data: { event: { id: 101 } } }; });
    const w = mount(OutlignFocus, { props: { agencyId: 7 } }); await flushPromises();
    const start = () => w.findAll('button').find(b => b.text() === 'Start 25-minute focus session').trigger('click');
    await start(); await flushPromises(); await start(); await flushPromises();
    expect(api.post.mock.calls.filter(([u]) => u === '/users/1/schedule-events')).toHaveLength(1);
    expect(w.emitted('start-focus')).toBeUndefined(); w.unmount();
  });
  it('ignores old agency responses after the agency changes', async () => {
    let finish; api.get.mockImplementation(url => url === '/me/task-focus' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ data: { tasks: [] } }));
    const w = mount(OutlignFocus, { props: { agencyId: 7 } }); const old = finish;
    api.get.mockResolvedValue({ data: [] }); await w.setProps({ agencyId: 8 }); await flushPromises();
    old({ data: [task] }); await flushPromises(); expect(w.text()).not.toContain(task.title); w.unmount();
  });
});
