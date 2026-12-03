import { it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import Ratings from '../NoteAidObjectiveRatings.vue';
import { planObjectiveReview, formatObjectiveRatings } from '../../../utils/narrivaObjectiveReview.js';
import { formatObjectiveRatingLine } from '../../../utils/noteAidUiHelpers.js';
import { priorObjectiveRating, buildObjectiveRatingsContextText } from '../../../utils/noteAidTreatmentHelpers.js';
const history = [
  { id: 1, objective_id: 11, date_of_service: '2026-08-01', rated_at: '2026-09-25', scale_value: 8 },
  { id: 2, objective_id: 11, date_of_service: '2026-09-01', rated_at: '2026-09-02', scale_value: 4 },
  { id: 3, objective_id: 11, date_of_service: '2026-09-27', scale_value: 1 },
  { id: 4, objective_id: 11, date_of_service: '2026-09-15', scale_value: 9 },
  { id: 5, objective_id: 11, date_of_service: '2026-09-14', scale_value: 9, rater_kind: 'client' }
];
it('chooses the earlier service date, excluding future/same-day and different raters', () => {
  expect(priorObjectiveRating(history, { objectiveId: 11, dateOfService: '2026-09-15' }).id).toBe(2);
  expect(priorObjectiveRating(history, { objectiveId: 11, dateOfService: '2026-07-15' })).toBeNull();
  expect(priorObjectiveRating(history, { objectiveId: 11, dateOfService: '' })).toBeNull();
});
it('separates other raters and skips nonnumeric dispositions', () => {
  const rows = [
    { id: 1, objective_id: 11, date_of_service: '2026-09-01', scale_value: 3, rater_kind: 'other', rater_label: 'Guardian' },
    { id: 2, objective_id: 11, date_of_service: '2026-09-02', scale_value: 7, rater_kind: 'other', rater_label: 'Teacher' },
    { id: 3, objective_id: 11, date_of_service: '2026-09-03', scale_value: 8, disposition: 'deferred', rater_kind: 'other', rater_label: 'Guardian' }
  ];
  expect(priorObjectiveRating(rows, { objectiveId: 11, dateOfService: '2026-09-15', raterKind: 'other', raterLabel: 'Guardian' }).id).toBe(1);
});
for (const [start, previous, current, target] of [[8, 4, 6, 3], [7, 4, 5, 3], [4, 7, 5, 8]]) {
  it(`explains session decline and baseline improvement for ${start} → ${previous} → ${current}`, async () => {
    const wrapper = mount(Ratings, { props: { dateOfService: '2026-09-15', goals: [{ id: 1, goal_index: 1, goal_text: 'Synthetic goal', objectives: [{ id: 11, objective_index: 1, scale_start: start, scale_target: target }] }], previousRatings: [{ objective_id: 11, date_of_service: '2026-09-01', scale_value: previous }] } });
    expect(wrapper.find('.na-scale-goal-label').text()).toBe('Goal');
    expect(wrapper.find('.na-scale-goal-label').element.parentElement.textContent).toContain(String(target));
    await wrapper.findAll('.na-scale-btn')[current - 1].trigger('click');
    expect(wrapper.find('.na-obj-compact-list').text()).toContain(`Farther from goal since previous session on 2026-09-01 (${previous} → ${current})`);
    expect(wrapper.find('.na-obj-compact-list').text()).toContain(`Closer to goal since treatment started (${start} → ${current})`);
    const [entries] = wrapper.emitted('update:ratings').at(-1);
    expect(entries[0].progressLabel).toBe('regressed');
    expect(buildObjectiveRatingsContextText(entries)).toContain('since treatment started');
    await wrapper.setProps({ dateOfService: '2026-08-15' });
    expect(wrapper.find('.na-obj-compact-list').text()).toContain('No earlier session rating');
    expect(wrapper.vm.getRatings()[0].previousScaleValue).toBeNull();
    wrapper.unmount();
  });
}
it('does not treat an undated current score as a previous session', async () => {
  const wrapper = mount(Ratings, { props: { dateOfService: '2026-09-15', goals: [{ id: 1, objectives: [{ id: 11, scale_current: 9, scale_start: 8, scale_target: 3 }] }] } });
  expect(wrapper.find('.prev').exists()).toBe(false);
  await wrapper.findAll('.na-scale-btn')[5].trigger('click');
  expect(wrapper.text()).toContain('No earlier session rating');
  wrapper.unmount();
});
it('highlights reached objective and goal targets and includes the verified achievement in writer input', async () => {
  const wrapper = mount(Ratings, { props: { dateOfService: '2026-11-17', goals: [{ id: 1, goal_text: 'Synthetic goal', objectives: [{ id: 11, objective_text: 'Practice skill', scale_start: 2, scale_target: 8, scale_direction: 'increase' }] }] } });
  await wrapper.findAll('.na-scale-btn')[8].trigger('click');
  expect(wrapper.find('.na-obj-goal--achieved').exists()).toBe(true);
  expect(wrapper.find('.na-obj-card--achieved').exists()).toBe(true);
  expect(wrapper.text()).toContain('Goal achieved');
  const entries = wrapper.vm.getRatings();
  expect(entries[0].targetAchieved).toBe(true);
  expect(buildObjectiveRatingsContextText(entries)).toContain('Objective target achieved in this session');
  wrapper.unmount();
});

it('records the alternate measure without inventing a numeric scale or marking it deferred', async () => {
 const w = mount(Ratings, { props: { goals: [{ id: 1, goal_text: 'Goal', objectives: [{ id: 9, objective_text: 'Practice three times each week', measurement_method: 'Alternate measure: weekly practice count' }] }] } });
 expect(w.findAll('.na-scale-btn')).toHaveLength(0);
 const button = w.findAll('button').find(b => b.text() === 'Record observation');
 expect(button.element.disabled).toBe(true);
 await w.get('textarea').setValue('Practiced four times this week.'); await button.trigger('click');
 const entry = w.vm.getRatings()[0];
 expect(entry).toMatchObject({ disposition: 'measured', notes: 'Practiced four times this week.', scaleValue: null, progressLabel: null });
 expect(buildObjectiveRatingsContextText([entry])).toContain('Observation using objective measure: Practiced four times this week.');
 w.unmount();
});

it('keeps alternate observations in generation review and chart copy without scoring them', () => {
 const row={objectiveId:9,objectiveText:'Practice count',disposition:'measured',notes:'Four practices',raterKind:'clinician'};
 const goals=[{goal_text:'Goal',objectives:[{id:9,objective_text:'Practice count',measurement_method:'Alternate measure: practice count'}]}];
 const review=planObjectiveReview(goals,[row]); expect(review.missing).toEqual([]);
 expect(formatObjectiveRatings(review.objectives)).toContain('Observation using objective measure: Four practices');
 expect(formatObjectiveRatingLine(row)).toContain('Four practices');
 expect(planObjectiveReview([{objectives:[{id:9,scale_start:3,scale_target:7}]}],[row]).missing).toEqual([9]);
 expect(planObjectiveReview(goals,[{...row,notes:''}]).missing).toEqual([9]);
});

it('keeps alternate-measure typing locked when the parent requires spoken input', async () => {
 const w=mount(Ratings,{props:{readOnlyText:true,goals:[{id:1,objectives:[{id:9,skipScale:true}]}]}});
 expect(w.get('textarea').element.readOnly).toBe(true); await w.get('textarea').trigger('focus');
 expect(w.emitted('text-entry-attempt')).toHaveLength(1); expect(w.vm.getRatings()).toEqual([]); w.unmount();
});
it('lets a legacy imported objective be rated on its recorded 1–10 scale without inventing structured anchors', async()=>{
 const w=mount(Ratings,{props:{goals:[{id:1,objectives:[{id:11,objective_text:'Client will practice coping skills on a 1-10 scale from a current level of 3 to a goal of 8.',scale_start:null,scale_target:null}]}]}});
 expect(w.findAll('.na-scale-btn')).toHaveLength(10);expect(w.text()).toContain('not recorded separately');
 await w.findAll('.na-scale-btn')[5].trigger('click');
 const rating=w.emitted('update:ratings').at(-1)[0][0];expect(rating).toMatchObject({scaleValue:6,scaleStart:null,scaleTarget:null,progressLabel:null});
 w.unmount();
});
it('explains an objective with no numeric or alternate measure instead of silently hiding its controls',()=>{
 const w=mount(Ratings,{props:{goals:[{id:1,objectives:[{id:11,objective_text:'Practice new skills.'}]}]}});
 expect(w.findAll('.na-scale-btn')).toHaveLength(0);expect(w.text()).toContain('no recorded numeric scale');expect(w.text()).toContain('Deferred');w.unmount();
});
it('makes a corrected five selectable and immediately clears an accidental achieved score',async()=>{
 const w=mount(Ratings,{props:{goals:[{id:1,goal_text:'Goal',objectives:[{id:11,objective_text:'Coping skill',scale_start:4,scale_target:8,scale_direction:'increase'}]}]}});
 await w.findAll('.na-scale-btn')[7].trigger('click');
 expect(w.find('.na-obj-card--achieved').exists()).toBe(true);
 await w.findAll('button').find(b=>b.text().includes('Edit / expand')).trigger('click');
 const five=w.findAll('.na-scale-btn').find(b=>b.text().trim()==='5');expect(five.element.disabled).toBe(false);await five.trigger('click');
 expect(w.vm.getRatings()[0].scaleValue).toBe(5);expect(w.find('.na-obj-card--achieved').exists()).toBe(false);expect(w.find('.na-obj-goal--achieved').exists()).toBe(false);
 expect(w.emitted('improved').at(-1)[0]).toBe(false);expect(w.findAll('.na-scale-btn')).toHaveLength(10);w.unmount();
});
