import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useTasksStore } from '../../../store/tasks.js';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
beforeEach(() => { setActivePinia(createPinia()); vi.resetAllMocks(); });
it('ignores a late task response from the previous agency', async () => {
  let finish;
  api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  api.get.mockResolvedValueOnce({ data: [{ id: 8, title: 'South work' }] });
  const store = useTasksStore(), first = store.fetchTasks({ agencyId: 7, tenantId: 7 });
  await store.fetchTasks({ agencyId: 8, tenantId: 8 });
  finish({ data: [{ id: 7, title: 'North work' }] }); await first;
  expect(store.tasks).toEqual([{ id: 8, title: 'South work' }]);
});
it('ignores late task counts from the previous agency', async () => {
  let finish;
  api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  api.get.mockResolvedValueOnce({ data: { assigned: 8 } });
  const store = useTasksStore(), first = store.fetchTaskCounts(7, [], { tenantId: 7 });
  await store.fetchTaskCounts(8, [], { tenantId: 8 });
  finish({ data: { assigned: 7 } }); await first; expect(store.taskCounts.assigned).toBe(8);
});
it('keeps the selected agency when refreshing counts after completion', async () => {
  api.get.mockResolvedValue({ data: [] }); api.put.mockResolvedValue({ data: {} });
  const store = useTasksStore(); await store.fetchTasks({ agencyId: 8, tenantId: 8 }); await store.completeTask(10);
  expect(api.get).toHaveBeenLastCalledWith('/tasks/counts?agencyId=8&tenantId=8');
});
