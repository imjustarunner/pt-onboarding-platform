import {beforeEach,expect,it,vi} from 'vitest';
import {shallowMount,mount,flushPromises} from '@vue/test-utils';
import Review from '../NoteAidTreatmentPlanImportReview.vue';
import History from '../TerminationTreatmentHistory.vue';
import Modes from '../NarrivaModeChooser.vue';
import Duration from '../../schedule/ClinicalDurationReview.vue';
import {terminationQuickSections} from '../../../utils/terminationNarratives.js';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
beforeEach(()=>{vi.resetAllMocks();api.get.mockResolvedValue({data:{policy:{renewAfterDays:90,flagAfterDays:75}}});});
it.each(['before_services','before_progress'])('writes an editable professional termination narrative for %s without session-count restrictions',kind=>{
 const sections=terminationQuickSections({kind,reason:'transfer of care',recommendation:'Continue with the receiving provider.'});
 expect(Object.keys(sections)).toEqual(['Reason for Termination','Treatment Modality and Interventions','Treatment Goals and Outcome','Recommendations']);
 expect(sections['Reason for Termination']).toContain('transfer of care');expect(sections.Recommendations).toContain('receiving provider');
 expect(JSON.stringify(sections)).not.toMatch(/first session|second session|third session/);
});
it('requires a reason before a termination shortcut can be applied',()=>{expect(()=>terminationQuickSections({kind:'before_services'})).toThrow(/reason/);});
it('offers manual and Narriva writing without displaying Smart Notes for termination',async()=>{
 const w=mount(Modes,{props:{hideSmart:true,allowSmart:false,documentLabel:'termination',modelValue:'manual'}});
 await w.find('button').trigger('click');
 expect(w.text()).not.toContain('Smart Notes');expect(w.text()).toContain('Manual');
 w.unmount();
});
it('places duration review above the appointment modal and requires an explicit code decision',async()=>{
 const w=mount(Duration,{props:{decision:{minutes:45,currentCode:'90837',proposedCode:'90834',proposedLabel:'90834'}},attachTo:document.body});
 const dialog=document.body.querySelector('[role="alertdialog"]');expect(dialog).not.toBeNull();expect(dialog.textContent).toContain('actual scheduled session');
 expect(w.emitted('decide')).toBeUndefined();dialog.querySelector('button').click();await flushPromises();expect(w.emitted('decide')).toEqual([[true]]);w.unmount();
});
it('shows documented treatment-plan progress, dated scores and gaps in either writing method',async()=>{
 api.get.mockResolvedValue({data:{outcomes:[{treatmentPlanId:2,objectiveId:7,goal:'Practice grounding',objective:'Use grounding during trauma reminders',comparisons:[{rater:'clinician:clinical observation',outcome:'improved',baseline:3,latest:6,target:8,observations:[{id:1,date:'2026-10-01',value:3},{id:2,date:'2026-12-01',value:6}]}]}]}});
 const w=mount(History,{props:{agencyId:2,clientId:4}});await flushPromises();expect(w.text()).toContain('Practice grounding');expect(w.text()).toContain('Baseline: 3');expect(w.text()).toContain('2026-12-01');expect(w.find('svg[role="img"]').exists()).toBe(true);w.unmount();
});
const plan={effectiveDate:'2026-12-01',presentingProblem:'Trauma reminders and worry interfere with functioning.',diagnoses:[{icd10Code:'F43.10',description:'Trauma',justification:'Documented symptoms'}],goals:[
 {goalText:'Improve coping',objectives:[{objectiveText:'Practice coping weekly',scaleCurrent:3,scaleTarget:8,interventions:['Grounding'],durationMonths:3}]},
 {goalText:'Improve sleep',objectives:[{objectiveText:'Practice bedtime routine',scaleCurrent:4,scaleTarget:8,interventions:['Sleep routine'],durationMonths:3}]}
]};
async function editor(){const w=shallowMount(Review,{props:{open:false,agencyId:2,clientId:4,mode:'generated',initialPlan:structuredClone(plan)}});await w.setProps({open:true});await flushPromises();return w;}
it('rewrites only the explicitly selected goal and objectives from the clinician’s instructions',async()=>{
 const w=await editor(),state=w.vm.$.setupState;expect(state.model.goals).toHaveLength(2);
 const other=JSON.stringify(state.model.goals[1]),baseline=state.model.goals[0].objectives[0].scaleCurrent;
 state.revisionGoalKeys=[state.model.goals[0].editorKey];state.providerNarrative='Focus this goal and its objective on trauma recovery and grounding.';
 api.post.mockResolvedValue({data:{proposal:{goals:[{ref:'1',goalText:'Develop trauma recovery skills'},{ref:'2',goalText:'Unrequested change'}],objectives:[{ref:'1.1',objectiveText:'Practice grounding for trauma reminders each week',durationMonths:3,interventions:['Grounding practice']},{ref:'2.1',objectiveText:'Unrequested objective'}]}}});
 await state.reviseSelectedGoals();await flushPromises();
 expect(state.model.goals[0].goalText).toBe('Develop trauma recovery skills');expect(state.model.goals[0].objectives[0].objectiveText).toContain('trauma reminders');expect(state.model.goals[0].objectives[0].scaleCurrent).toBe(baseline);
 expect(JSON.stringify(state.model.goals[1])).toBe(other);
 expect(api.post.mock.calls[0][1].draft.goals).toHaveLength(1);expect(api.post.mock.calls[0][1].revisionInstructions).toContain('trauma recovery');w.unmount();
});
it('requires a scope selection and does not rewrite every goal when a general instruction is entered',async()=>{
 const w=await editor(),state=w.vm.$.setupState;state.providerNarrative='Focus on trauma';const original=JSON.stringify(state.model.goals);
 await state.reviseSelectedGoals();expect(api.post).not.toHaveBeenCalled();expect(state.error).toContain('Choose the goals');expect(JSON.stringify(state.model.goals)).toBe(original);w.unmount();
});
it('updates a goal’s objectives when its individual Narriva update action is used',async()=>{
 const w=await editor(),state=w.vm.$.setupState;const other=JSON.stringify(state.model.goals[1]);state.startPlanAction('update_goal',state.model.goals[0]);state.actionInstructions='Use grounding for trauma reminders.';
 api.post.mockResolvedValue({data:{proposal:{goals:[{ref:'1',goalText:'Manage trauma reminders'}],objectives:[{ref:'1.1',objectiveText:'Use grounding three times each week',interventions:['Grounding'],durationMonths:3}]}}});
 await state.applyPlanAction();expect(state.model.goals[0].objectives[0].objectiveText).toContain('grounding three times');expect(JSON.stringify(state.model.goals[1])).toBe(other);w.unmount();
});

it('applies an explicitly requested objective target while preserving the recorded baseline and other goals',async()=>{
 const w=await editor(),state=w.vm.$.setupState,goal=state.model.goals[0],objective=goal.objectives[0];
 const other=JSON.stringify(state.model.goals[1]),baseline=objective.scaleCurrent;
 state.startPlanAction('update_objective',goal,objective);state.actionInstructions='Target score 9 over 6 months with grounding practice.';
 api.post.mockResolvedValue({data:{proposal:{objectives:[{ref:'1.1',objectiveText:'Practice grounding weekly over 6 months.',target:9,durationMonths:6,interventions:['Grounding']}]}}});
 await state.applyPlanAction();expect(objective.scaleCurrent).toBe(baseline);expect(objective.scaleTarget).toBe(9);expect(objective.durationMonths).toBe(6);expect(JSON.stringify(state.model.goals[1])).toBe(other);w.unmount();
});
it('keeps every selected goal unchanged if Narriva omits an objective from a requested rewrite',async()=>{
 const w=await editor(),state=w.vm.$.setupState,original=JSON.stringify(state.model.goals);
 state.revisionGoalKeys=[state.model.goals[0].editorKey];state.providerNarrative='Focus on grounding for trauma reminders.';
 api.post.mockResolvedValue({data:{proposal:{goals:[{ref:'1',goalText:'Grounding'}],objectives:[]}}});
 await state.reviseSelectedGoals();expect(JSON.stringify(state.model.goals)).toBe(original);expect(state.error).toContain('every requested goal and objective');w.unmount();
});
