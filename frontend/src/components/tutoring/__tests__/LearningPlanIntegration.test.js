import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
const api = vi.hoisted(() => ({ fetchLearningOverview: vi.fn(), listSubjectPlans: vi.fn(), getLearningPlan: vi.fn(), fetchEvidence: vi.fn(), saveLearningPlan: vi.fn(), approveLearningPlan: vi.fn(), saveGoalTools: vi.fn() }));
vi.mock('../../../services/tutoringLearningOs.js', () => api);
import Panel from '../../admin/clientChart/ClientLearningOsPanel.vue';
let wrapper, bundle;
const clone = value => JSON.parse(JSON.stringify(value));
const workspaceStub = defineComponent({ name: 'LearningPlanWorkspace', props: ['bundle', 'persistPlan', 'approvePlan', 'persistTools'], setup(_, { expose }) { expose({ guardLeave: () => true }); }, template: '<div class="workspace-stub">{{ bundle?.plan?.title }}</div>' });
beforeEach(() => {
  vi.clearAllMocks();
  bundle = { plan: { id: 8, student_subject_id: 18, title: 'Saved plan', status: 'active', approved_at: '2026-11-01' }, goals: [{ id: 11, title: 'Fractions', metadata_json: { teachingActivities: [], teachingRevision: 2 } }], objectives: [{ id: 111, plan_goal_id: 11 }], teachingTools: true, guardianFeedback: { ratings: [] } };
  api.fetchLearningOverview.mockResolvedValue({ subjects: [{ subject: { id: 18, subject_label: 'Mathematics', school_grade: '5' } }] });
  api.listSubjectPlans.mockResolvedValue({ plans: [bundle.plan] });
  api.getLearningPlan.mockImplementation(async () => clone(bundle)); api.fetchEvidence.mockResolvedValue({ evidence: [] });
  api.saveLearningPlan.mockImplementation(async () => ({ plan: clone(bundle), guardianSharing: { needsRetry: false } }));
});
afterEach(() => { wrapper?.unmount(); });
async function render() { wrapper = mount(Panel, { props: { clientId: 4, initialTab: 'plan', initialSubjectId: 18 }, global: { stubs: { LearningPlanWorkspace: workspaceStub } } }); await flushPromises(); return wrapper.findComponent(workspaceStub); }
it('opens the appropriate saved plan and passes evidence to the actual workspace contract', async () => {
  const child = await render(); expect(child.props('bundle').plan.id).toBe(8);
  expect(api.listSubjectPlans).toHaveBeenCalledWith(18); expect(api.fetchEvidence).toHaveBeenCalledWith(18);
});
it('accepts a committed new goal even if the subsequent refresh fails, preventing a duplicate retry', async () => {
  const child = await render();
  const committed = clone(bundle); committed.goals.push({ id: 12, title: 'New saved goal' });
  api.saveLearningPlan.mockResolvedValueOnce({ plan: committed, guardianSharing: {} });
  api.getLearningPlan.mockRejectedValueOnce(new Error('Read unavailable'));
  const saved = await child.props('persistPlan')({ goals: [{ title: 'New saved goal', successCriteria: 'One example.' }] }); await flushPromises();
  expect(saved.goals).toHaveLength(2); expect(child.props('bundle').goals).toHaveLength(2);
  expect(wrapper.text()).toContain('Changes were saved.'); expect(api.saveLearningPlan).toHaveBeenCalledOnce();
  expect(child.props('bundle').teachingTools).toBe(true); expect(child.props('bundle').objectives[0].id).toBe(111);
});
it('retries family sharing on an approved plan without rewriting its approval record', async () => {
  const child = await render(); await child.props('approvePlan')(8); await flushPromises();
  expect(api.approveLearningPlan).not.toHaveBeenCalled();
  expect(api.saveLearningPlan).toHaveBeenCalledWith({ id: 8, studentSubjectId: 18 });
  expect(child.props('bundle').plan.approved_at).toBe('2026-11-01');
});
it('blocks parent navigation while an activity mutation is in flight and uses the captured revision', async () => {
  const child = await render(); let resolve;
  api.saveGoalTools.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const pending = child.props('persistTools')(child.props('bundle').goals[0], []); await flushPromises();
  expect(wrapper.vm.guardLeave()).toBe(false);
  expect(api.saveGoalTools).toHaveBeenCalledWith(8, 11, { activities: [], revision: 2 });
  resolve({ activities: [], revision: 3 }); await pending; await flushPromises();
  expect(child.props('bundle').goals[0].metadata_json.teachingRevision).toBe(3);
});
