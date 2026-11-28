import { beforeEach, expect, it, vi } from 'vitest';
import { useMomentumDigestFocus } from '../useMomentumDigestFocus.js';
import api from '../../services/api';
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); api.put.mockResolvedValue({ data: {} }); api.get.mockImplementation(async url => ({ data: url === '/me/task-focus' ? [{ id: 10, title: 'Chosen task', task_type: 'custom', status: 'pending' }] : url.includes('digest') ? { topFocus: ['Suggested task'] } : [] })); });
it('gives explicit focus choices priority over digest suggestions', async () => {
  const focus = useMomentumDigestFocus({ userId: 1, agencyId: 7 }); await focus.fetch(); expect(focus.items.value).toEqual([expect.objectContaining({ task_id: 10, label: 'Chosen task' })]);
});
it('completes a chosen custom task without deleting the task', async () => {
  const focus = useMomentumDigestFocus({ userId: 1, agencyId: 7 }); await focus.fetch(); await focus.act(focus.items.value[0]); expect(api.put).toHaveBeenCalledWith('/tasks/10/complete', {}, expect.any(Object)); expect(api.delete).not.toHaveBeenCalled();
});
