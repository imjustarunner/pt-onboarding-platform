import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import Workspace from '../LearningPlanWorkspace.vue';
import { evidenceForGoal, filterPlanGoals, formatPlanDate, goalEditorPayload, planMetrics } from '../../../config/learningPlanWorkspace.js';

const subject = { id: 18, subject_label: 'Mathematics', school_grade: '5' };
const makeBundle = () => ({
  plan: { id: 8, student_subject_id: 18, title: 'Fraction reasoning', status: 'active', approved_at: '2026-11-01', parent_summary: 'Use visual models to explain fractions.' },
  teachingTools: true,
  goals: [
    { id: 11, title: 'Compare fractions', status: 'developing', sort_order: 0, baseline_text: 'One prompt needed.', success_criteria: 'Four of five independently.', metadata_json: { teachingRevision: 3, teachingActivities: [{ day: '2026-12-02', mode: 'collaborate', toolId: 'math.fractions.tiles', instructionalGrade: 5 }] } },
    { id: 12, title: 'Add decimals', status: 'secure', sort_order: 1, success_criteria: 'Nine of ten accurately.', metadata_json: {} }
  ],
  objectives: [{ id: 111, plan_goal_id: 11, title: 'Use equal wholes' }],
  guardianFeedback: { ratings: [], acknowledgments: [] }
});
const toolsStub = defineComponent({
  props: ['goal'], emits: ['dirty-change'],
  setup(props, { emit, expose }) {
    const busy = ref(false), draft = ref(false);
    expose({ busy });
    return { busy, draft, edit() { draft.value = true; emit('dirty-change', true); } };
  },
  template: '<section class="tool-stub"><button @click="edit">Stage activity {{ goal.id }}</button><button @click="busy = true">Begin saving {{ goal.id }}</button><span v-if="draft">Activity draft {{ goal.id }}</span></section>'
});
const mounted = [];
function render(overrides = {}) {
  const bundle = makeBundle();
  const wrapper = mount(Workspace, { attachTo: document.body, props: { bundle, plans: [bundle.plan], subject, evidence: [], persistPlan: vi.fn(async () => bundle), persistTools: vi.fn(), persistFamily: vi.fn(), approvePlan: vi.fn(async () => ({})), ...overrides }, global: { stubs: { PlanTools: toolsStub } } });
  mounted.push(wrapper); return wrapper;
}
const click = (wrapper, label) => wrapper.findAll('button').find(button => button.text() === label).trigger('click');
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  vi.spyOn(window, 'confirm').mockReturnValue(false);
});
afterEach(() => { mounted.splice(0).forEach(wrapper => wrapper.unmount()); vi.restoreAllMocks(); });

describe('Learning plan workspace', () => {
  it('filters by skill text and secure status without changing saved plan order or records', () => {
    const goals = makeBundle().goals;
    expect(filterPlanGoals(goals, { query: 'nine of ten' }).map(goal => goal.id)).toEqual([12]);
    expect(filterPlanGoals(goals, { status: 'secure' }).map(goal => goal.id)).toEqual([12]);
    expect(filterPlanGoals(goals, { sort: 'az' }).map(goal => goal.id)).toEqual([12, 11]);
    expect(goals.map(goal => goal.id)).toEqual([11, 12]);
  });
  it('shows distinct plan, alphabetical and status ordering for three different goals', () => {
    const goals = [
      {id:1, title:'Multiply fractions', status:'developing', sort_order:0},
      {id:2, title:'Add fractions', status:'secure', sort_order:1},
      {id:3, title:'Compare fractions', status:'not_assessed', sort_order:2}
    ];
    expect(filterPlanGoals(goals, {sort:'plan'}).map(goal => goal.id)).toEqual([1,2,3]);
    expect(filterPlanGoals(goals, {sort:'az'}).map(goal => goal.id)).toEqual([2,3,1]);
    expect(filterPlanGoals(goals, {sort:'status'}).map(goal => goal.id)).toEqual([3,1,2]);
  });
  it('counts saved ratings and linked evidence, excluding other-plan observations and past activities', () => {
    const goals = makeBundle().goals;
    const evidence = [{ id: 1, plan_goal_id: 11, observed_at: '2026-11-03' }, { id: 2, plan_goal_id: 11, observed_at: '2026-11-05' }, { id: 3, plan_goal_id: 90 }];
    expect(planMetrics(goals, evidence, '2026-12-03')).toMatchObject({ secure: 1, total: 2, evidenceCount: 2, activityCount: 1, next: null });
    expect(evidenceForGoal(evidence, 11).map(row => row.id)).toEqual([2, 1]);
    expect(formatPlanDate('not a date')).toBe('Not recorded');
  });
  it('sends only editable goal fields, retaining goal identity and leaving provenance and ratings out', async () => {
    const persistPlan = vi.fn(async () => makeBundle());
    const wrapper = render({ persistPlan });
    await click(wrapper, 'Edit goal'); await flushPromises();
    const dialog = wrapper.get('.lp-editor');
    await dialog.get('input[maxlength="255"]').setValue('Explain two fractions');
    await dialog.get('form').trigger('submit'); await flushPromises();
    expect(persistPlan).toHaveBeenCalledWith({ goals: [{ id: 11, title: 'Explain two fractions', baselineText: 'One prompt needed.', successCriteria: 'Four of five independently.', description: null, measurementMethod: null }] });
    expect(wrapper.get('.lp-editor').attributes('open')).toBeUndefined();
  });
  it('keeps edits after a failed save and guards leaving the plan', async () => {
    const wrapper = render({ persistPlan: vi.fn(async () => { throw new Error('Save unavailable'); }) });
    await click(wrapper, 'Edit goal'); await flushPromises();
    await wrapper.get('.lp-editor input[maxlength="255"]').setValue('Keep this edit');
    await wrapper.get('.lp-editor form').trigger('submit'); await flushPromises();
    expect(wrapper.get('.lp-editor input[maxlength="255"]').element.value).toBe('Keep this edit');
    expect(wrapper.get('.lp-editor [role="alert"]').text()).toBe('Save unavailable');
    expect(wrapper.vm.guardLeave()).toBe(false);
    expect(window.confirm).toHaveBeenCalledOnce();
  });
  it('adds a goal without replacing IDs and selects the returned new record', async () => {
    const saved = makeBundle(); saved.goals.push({ id: 13, title: 'Explain a model', success_criteria: 'Three explanations.', sort_order: 2 });
    const persistPlan = vi.fn(async () => saved);
    const wrapper = render({ persistPlan });
    await click(wrapper, '＋ Add goal'); await flushPromises();
    await wrapper.get('.lp-editor input[maxlength="255"]').setValue('Explain a model');
    await wrapper.get('.lp-editor textarea[required]').setValue('Three explanations.');
    await wrapper.get('.lp-editor form').trigger('submit'); await flushPromises();
    const payload = persistPlan.mock.calls[0][0].goals[0];
    expect(payload).toMatchObject({ title: 'Explain a model', sortOrder: 2 }); expect(payload).not.toHaveProperty('id');
    await wrapper.setProps({ bundle: saved });
    expect(wrapper.get('.lp-detail-header h3').text()).toBe('Explain a model');
  });
  it('retains staged activity state when switching selected goals', async () => {
    const wrapper = render();
    await click(wrapper, 'Stage activity 11');
    await wrapper.findAll('.lp-goal-item')[1].trigger('click');
    await wrapper.findAll('.lp-goal-item')[0].trigger('click');
    expect(wrapper.text()).toContain('Activity draft 11');
    expect(wrapper.vm.guardLeave()).toBe(false);
  });
  it('blocks navigation during a goal save without offering to discard a pending mutation', async () => {
    let resolve;
    const wrapper = render({ persistPlan: vi.fn(() => new Promise(done => { resolve = done; })) });
    await click(wrapper, 'Edit goal'); await flushPromises();
    await wrapper.get('.lp-editor input[maxlength="255"]').setValue('Pending edit');
    await wrapper.get('.lp-editor form').trigger('submit');
    expect(wrapper.vm.guardLeave()).toBe(false); expect(window.confirm).not.toHaveBeenCalled();
    resolve(makeBundle()); await flushPromises();
  });
  it('blocks leaving while a child activity save is pending', async () => {
    const wrapper = render(); await click(wrapper, 'Begin saving 11');
    expect(wrapper.vm.guardLeave()).toBe(false); expect(window.confirm).not.toHaveBeenCalled();
  });
  it('requires tutor verification before saving a changed family question', async () => {
    const persistFamily = vi.fn(async () => ({})); const wrapper = render({ persistFamily });
    await click(wrapper, 'Family connection'); await click(wrapper, 'Add question'); await flushPromises();
    await wrapper.get('.lp-editor textarea').setValue('From 1 to 10, how confident is the learner?');
    await wrapper.get('.lp-editor form').trigger('submit'); await flushPromises();
    expect(persistFamily).not.toHaveBeenCalled(); expect(wrapper.get('.lp-editor [role="alert"]').text()).toContain('Review the question');
    await wrapper.get('.lp-editor input[type="checkbox"]').setValue(true);
    await wrapper.get('.lp-editor form').trigger('submit'); await flushPromises();
    expect(persistFamily).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }), 'From 1 to 10, how confident is the learner?', true);
  });
  it('rejects empty or oversized new goals before making a request', () => {
    expect(() => goalEditorPayload({ title: '', successCriteria: 'Two tries.' })).toThrow('clear title');
    expect(() => goalEditorPayload({ title: 'Read', baselineText: 'a'.repeat(513), successCriteria: 'Two tries.' })).toThrow('too long');
  });
});
