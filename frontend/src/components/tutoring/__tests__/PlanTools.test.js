import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi, afterEach } from 'vitest';
import PlanTools from '../tools/PlanTools.vue';
import { activityDayLabel, activityGradeLabel, groupPlanActivities, latestGoalTutorRating } from '../../../config/teachingTools/planActivityView.js';
const line = 'math.number.number-line', fraction = 'math.fractions.tiles';
const activity = (toolId = fraction, day = '2026-11-29', mode = 'collaborate') => ({ toolId, day, mode, instructionalGrade: 5 });
const goal = (activities = [], revision = 2) => ({ id: 10, title: 'Explain fraction comparisons', metadata_json: { teachingActivities: activities, teachingRevision: revision } });
const wrappers = [];
function create(activities = [], extra = {}) {
  const persist = vi.fn().mockResolvedValue(undefined);
  const wrapper = mount(PlanTools, { attachTo: document.body, props: { goal: goal(activities), grade: 5, persist, ...extra }, global: { stubs: { ToolPicker: { name: 'ToolPicker', props: ['grade', 'disabled'], emits: ['choose', 'grade'], template: '<div data-test="picker" />' } } } });
  wrappers.push(wrapper);
  return { wrapper, persist };
}
function button(wrapper, text) { return wrapper.findAll('button').find(node => node.text() === text); }
async function choose(wrapper, id = line) {
  await button(wrapper, 'Add activity').trigger('click');
  wrapper.findComponent({ name: 'ToolPicker' }).vm.$emit('choose', id);
  await flushPromises();
}
afterEach(() => { for (const wrapper of wrappers.splice(0)) wrapper.unmount(); document.body.innerHTML = ''; });
describe('goal activity planner', () => {
  it('chooses the latest dated tutor rating, without mutating evidence or using other evidence types', () => {
    const evidence = [
      { id: 1, plan_goal_id: 10, evidence_type: 'tutor_rating', rating: 'emerging', observed_at: '2026-11-01' },
      { id: 4, plan_goal_id: 10, evidence_type: 'worksheet_review', rating: 'mastered', observed_at: '2026-11-29' },
      { id: 2, plan_goal_id: 10, evidence_type: 'tutor_rating', rating: 'developing', observed_at: '2026-11-20' },
      { id: 3, plan_goal_id: 20, evidence_type: 'tutor_rating', rating: 'secure', observed_at: '2026-11-25' }
    ];
    expect(latestGoalTutorRating(evidence, 10)).toBe('developing');
    expect(evidence.map(item => item.id)).toEqual([1, 4, 2, 3]);
  });
  it('groups dates chronologically, preserves within-lesson order, and labels grade zero correctly', () => {
    const entries = [activity(line, '2026-12-02'), activity(fraction), activity(line)];
    const groups = groupPlanActivities(entries);
    expect(groups.map(group => group.day)).toEqual(['2026-11-29', '2026-12-02']);
    expect(groups[0].entries.map(row => row.index)).toEqual([1, 2]);
    expect(activityDayLabel('2026-11-29')).toContain('Nov 29, 2026');
    expect(activityGradeLabel(0)).toBe('Kindergarten');
    expect(activityGradeLabel(null)).toBe('All grades');
  });
  it('stages added tools without persistence and saves only when explicitly requested', async () => {
    const { wrapper, persist } = create();
    await choose(wrapper);
    expect(persist).not.toHaveBeenCalled();
    expect(wrapper.findAll('.pa-activity')).toHaveLength(1);
    expect(wrapper.emitted('dirty-change').at(-1)).toEqual([true]);
    await button(wrapper, 'Save activities').trigger('click'); await flushPromises();
    expect(persist).toHaveBeenCalledOnce();
    expect(persist.mock.calls[0][0].id).toBe(10);
    expect(persist.mock.calls[0][1][0]).toMatchObject({ toolId: line, mode: 'demonstrate', instructionalGrade: 5 });
    expect(wrapper.text()).toContain('Activities saved');
    expect(wrapper.emitted('dirty-change').at(-1)).toEqual([false]);
  });
  it('rejects a duplicate tool and mode for the same date without changing the staged list', async () => {
    const { wrapper } = create();
    await choose(wrapper);
    wrapper.findComponent({ name: 'ToolPicker' }).vm.$emit('choose', line); await flushPromises();
    expect(wrapper.findAll('.pa-activity')).toHaveLength(1);
    expect(document.body.textContent).toContain('already planned for that day');
  });
  it('reorders within a lesson while keeping later lesson assignments intact', async () => {
    const { wrapper, persist } = create([activity(fraction), activity(line), activity(line, '2026-12-02')]);
    await wrapper.get('[aria-label="Move Number line earlier in this lesson"]').trigger('click');
    await button(wrapper, 'Save activities').trigger('click'); await flushPromises();
    expect(persist.mock.calls[0][1].map(entry => [entry.toolId, entry.day])).toEqual([[line, '2026-11-29'], [fraction, '2026-11-29'], [line, '2026-12-02']]);
  });
  it('saves an in-progress row edit, preserving the original activity until validation succeeds', async () => {
    const { wrapper, persist } = create([activity()]);
    await wrapper.get('[aria-label="Edit Fraction tiles activity"]').trigger('click');
    await wrapper.get('.pa-inline-edit input').setValue('2026-12-05');
    expect(wrapper.emitted('dirty-change').at(-1)).toEqual([true]);
    await button(wrapper, 'Save activities').trigger('click'); await flushPromises();
    expect(persist.mock.calls[0][1][0].day).toBe('2026-12-05');
  });
  it('keeps unsaved edits when fresh activity props arrive and blocks overwriting a newer revision', async () => {
    const { wrapper, persist } = create([activity()]);
    await wrapper.get('[aria-label="Remove Fraction tiles activity"]').trigger('click');
    await wrapper.setProps({ goal: goal([activity(line)], 3) });
    expect(wrapper.findAll('.pa-activity')).toHaveLength(0);
    expect(wrapper.text()).toContain('changed elsewhere');
    expect(button(wrapper, 'Save activities').attributes('disabled')).toBeDefined();
    expect(persist).not.toHaveBeenCalled();
    await button(wrapper, 'Discard my edits and reload').trigger('click');
    expect(wrapper.text()).toContain('Number line');
    expect(wrapper.emitted('dirty-change').at(-1)).toEqual([false]);
  });
  it('does not discard a typed row edit when refreshed props arrive', async () => {
    const { wrapper } = create([activity()]);
    await wrapper.get('[aria-label="Edit Fraction tiles activity"]').trigger('click');
    await wrapper.get('.pa-inline-edit input').setValue('2026-12-05');
    await wrapper.setProps({ goal: goal([activity(fraction, '2026-12-03')], 3) });
    expect(wrapper.text()).toContain('changed elsewhere');
    expect(wrapper.get('.pa-inline-edit input').element.value).toBe('2026-12-05');
  });
  it('retains the staged list after a server conflict and requests a refresh instead of bypassing it', async () => {
    const persist = vi.fn().mockRejectedValue({ response: { status: 409, data: { error: { message: 'This goal changed.' } } } });
    const { wrapper } = create([activity()], { persist });
    await wrapper.get('[aria-label="Remove Fraction tiles activity"]').trigger('click');
    await button(wrapper, 'Save activities').trigger('click'); await flushPromises();
    expect(wrapper.findAll('.pa-activity')).toHaveLength(0);
    expect(wrapper.text()).toContain('This goal changed.');
    expect(button(wrapper, 'Save activities').attributes('disabled')).toBeDefined();
    await button(wrapper, 'Refresh plan').trigger('click');
    expect(wrapper.emitted('reload-request')).toHaveLength(1);
  });
  it('keeps staged choices and a manually chosen mode when new evidence arrives', async () => {
    const { wrapper } = create([], { evidence: [{ plan_goal_id: 10, evidence_type: 'tutor_rating', rating: 'developing', observed_at: '2026-11-01' }] });
    await choose(wrapper);
    const mode = document.querySelector('.pa-activity-setup select');
    mode.value = 'practice'; mode.dispatchEvent(new Event('change', { bubbles: true }));
    await wrapper.setProps({ evidence: [{ plan_goal_id: 10, evidence_type: 'tutor_rating', rating: 'mastered', observed_at: '2026-11-29' }] });
    expect(wrapper.findAll('.pa-activity')).toHaveLength(1);
    expect(document.querySelector('.pa-activity-setup select').value).toBe('practice');
  });
  it('reorders an unsorted legacy schedule within the displayed lesson', async () => {
    const { wrapper, persist } = create([activity(fraction), activity(line, '2026-12-02'), activity(line)]);
    const earlier = wrapper.findAll('[aria-label="Move Number line earlier in this lesson"]').find(node => node.attributes('disabled') === undefined);
    await earlier.trigger('click');
    await button(wrapper, 'Save activities').trigger('click'); await flushPromises();
    expect(persist.mock.calls[0][1].map(entry => [entry.toolId, entry.day])).toEqual([[line, '2026-11-29'], [fraction, '2026-11-29'], [line, '2026-12-02']]);
  });
  it('does not clear a newer incoming conflict when an older save resolves', async () => {
    let finish;
    const persist = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    const { wrapper } = create([activity()], { persist });
    await wrapper.get('[aria-label="Remove Fraction tiles activity"]').trigger('click');
    await button(wrapper, 'Save activities').trigger('click');
    await wrapper.setProps({ goal: goal([activity(line)], 3) });
    finish(); await flushPromises();
    expect(wrapper.text()).toContain('changed elsewhere');
    expect(button(wrapper, 'Save activities').attributes('disabled')).toBeDefined();
    expect(wrapper.findAll('.pa-activity')).toHaveLength(0);
  });
  it('disables adding, editing, removing and saving for a read-only plan', () => {
    const { wrapper } = create([activity()], { disabled: true });
    expect(button(wrapper, 'Add activity').attributes('disabled')).toBeDefined();
    expect(wrapper.get('[aria-label="Edit Fraction tiles activity"]').attributes('disabled')).toBeDefined();
    expect(wrapper.get('[aria-label="Remove Fraction tiles activity"]').attributes('disabled')).toBeDefined();
    expect(button(wrapper, 'Save activities').attributes('disabled')).toBeDefined();
  });
});
