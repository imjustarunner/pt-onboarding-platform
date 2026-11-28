import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), agencies: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../User.model.js', () => ({ default: { getAgencies: m.agencies } }));
vi.mock('../../services/providerUpdateTasks.service.js', () => ({ assertProviderUpdateTaskStatus: vi.fn() }));
vi.mock('../../services/documentCountersignTasks.service.js', () => ({ assertCountersignTaskCompletion: vi.fn() }));
vi.mock('../../services/taskDescriptionEncryption.service.js', () => ({ ENCRYPTED_TASK_DESCRIPTION_PLACEHOLDER: '[Private]', encryptTaskDescriptionText: vi.fn(), resolveTaskDescriptionPlaintext: r => r.description }));
import TaskProject from '../TaskProject.model.js';
import Task from '../Task.model.js';
beforeEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); m.execute.mockResolvedValue([[]]); m.agencies.mockResolvedValue([{ id: 7 }]); });
it('does not treat management in another agency as project administration', async () => {
  vi.spyOn(TaskProject, 'findById').mockResolvedValue({ id: 20, agency_id: 8, created_by_user_id: 9 });
  vi.spyOn(TaskProject, 'findMembership').mockResolvedValue(null);
  expect((await TaskProject.canView(20, 1, { canViewAll: true })).ok).toBe(false);
});
it('preserves a project viewer’s role when they manage a different agency', async () => {
  vi.spyOn(TaskProject, 'findById').mockResolvedValue({ id: 20, agency_id: 8, created_by_user_id: 9 });
  vi.spyOn(TaskProject, 'findMembership').mockResolvedValue({ role: 'viewer' });
  expect((await TaskProject.canView(20, 1, { canViewAll: true })).role).toBe('viewer');
});
it('shows directly attached tasks even when they also belong to an unattached list', async () => {
  await TaskProject.listTasks(20, 1);
  const sql = m.execute.mock.calls[0][0]; expect(sql).toContain('(t.project_id = ?)'); expect(sql).not.toContain('t.project_id = ? AND t.task_list_id IS NULL');
});
it('passes agency scope into personal task counts and list/project/action counts', async () => {
  const find = vi.spyOn(Task, 'findByUser').mockResolvedValue([]);
  vi.spyOn(Task, 'getTrainingTaskCount').mockResolvedValue(0); vi.spyOn(Task, 'getDocumentTaskCount').mockResolvedValue(0);
  await Task.getHubCounts(1, { agencyIdFilter: 7 }); expect(find).toHaveBeenCalledWith(1, { agencyIdFilter: 7 });
  for (const [sql, values] of m.execute.mock.calls.filter(([sql]) => sql.includes('COUNT('))) expect(values).toContain(7);
});
