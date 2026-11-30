import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
const state=vi.hoisted(()=>({bundle:null,save:vi.fn()}));
vi.mock('@/services/tutoringLearningOs',()=>({
  fetchLearningOverview:vi.fn(async()=>({subjects:[{subject:{id:1,subject_label:'Reading'}},{subject:{id:2,subject_label:'Mathematics'}}]})),
  listSubjectPlans:vi.fn(async()=>({plans:[]})),
  getLearningPlan:vi.fn(async()=>state.bundle),
  saveLearningPlan:state.save
}));
import Panel from '../ClientLearningOsPanel.vue';
it('saves the editable learning plan with nested objectives and family summary, and clears it when switching subjects',async()=>{
  state.save.mockImplementation(async payload=>{
    state.bundle={plan:{id:7,student_subject_id:1,status:'draft',title:payload.title,parent_summary:payload.parentSummary},goals:[{id:8,...payload.goals[0]}],objectives:payload.goals[0].objectives.map(o=>({...o,id:9,plan_goal_id:8}))};
    return {plan:state.bundle,guardianSharing:{}};
  });
  const w=mount(Panel,{props:{clientId:5,agencyId:6},global:{stubs:{PlanTools:true,LearningAttendanceHistory:true}}});
  await flushPromises();
  const button=text=>w.findAll('button').find(b=>b.text()===text);
  await button('Plan').trigger('click');await flushPromises();
  await button('Create learning plan').trigger('click');
  const form=w.find('.learning-plan-editor');
  await form.find('input').setValue('Reading fluency');
  await form.find('textarea').setValue('Parent can help with daily practice.');
  await form.find('fieldset input').setValue('Read confidently');
  await button('Add objective').trigger('click');
  const goalInputs=form.findAll('fieldset input');
  await goalInputs.at(-1).setValue('Practice 10 minutes daily');
  await form.trigger('submit');await flushPromises();
  expect(state.save).toHaveBeenCalledWith(expect.objectContaining({studentSubjectId:1,title:'Reading fluency',parentSummary:'Parent can help with daily practice.',goals:[expect.objectContaining({title:'Read confidently',objectives:[expect.objectContaining({title:'Practice 10 minutes daily'})]})]}));
  await w.findAll('button').find(b=>b.text()==='Overview').trigger('click');
  await w.findAll('button').filter(b=>b.text()==='Plan')[1].trigger('click');await flushPromises();
  expect(w.find('.learning-plan-editor').exists()).toBe(false);
  w.unmount();
});
