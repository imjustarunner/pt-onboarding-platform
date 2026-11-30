import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
const state=vi.hoisted(()=>({bundle:null,save:vi.fn()}));
vi.mock('@/services/tutoringLearningOs',()=>({
  fetchLearningOverview:vi.fn(async()=>({subjects:[{subject:{id:1,subject_label:'Reading'}},{subject:{id:2,subject_label:'Mathematics'}}]})),
  listSubjectPlans:vi.fn(async id=>({plans:id===1&&state.bundle?[state.bundle.plan]:[]})),
  fetchEvidence:vi.fn(async()=>({evidence:[]})),
  getLearningPlan:vi.fn(async()=>structuredClone(state.bundle)),
  saveLearningPlan:state.save
}));
import Panel from '../ClientLearningOsPanel.vue';
it('saves plan details and nested objectives through the new workspace, then clears the plan on subject change',async()=>{
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  state.bundle=null;
  state.save.mockImplementation(async payload=>{
    state.bundle=state.bundle||{plan:{id:7,student_subject_id:1,status:'draft'},goals:[],objectives:[]};
    Object.assign(state.bundle.plan,{...(payload.title!==undefined?{title:payload.title}:{}),...(payload.parentSummary!==undefined?{parent_summary:payload.parentSummary}:{}),...(payload.strengths?{strengths_json:payload.strengths}:{})});
    if(payload.goals){state.bundle.goals=[{...payload.goals[0],id:8}];state.bundle.objectives=(payload.goals[0].objectives||[]).map(o=>({...o,id:9,plan_goal_id:8}));}
    return {plan:structuredClone(state.bundle),guardianSharing:{}};
  });
  const w=mount(Panel,{props:{clientId:5,agencyId:6,initialTab:'plan',initialSubjectId:1},global:{stubs:{PlanTools:true,LearningAttendanceHistory:true}}});
  await flushPromises();
  const button=text=>w.findAll('button').find(b=>b.text()===text);
  await button('Create plan').trigger('click');await flushPromises();
  await w.get('.lp-editor input[maxlength="255"]').setValue('Reading fluency');
  await w.get('.lp-editor textarea[maxlength="16000"]').setValue('Parent can help with daily practice.');
  await w.get('textarea[aria-label="Strengths"]').setValue('Curious\nPersistent');
  await w.get('.lp-editor form').trigger('submit');await flushPromises();
  expect(state.save).toHaveBeenCalledWith(expect.objectContaining({studentSubjectId:1,title:'Reading fluency',parentSummary:'Parent can help with daily practice.',strengths:['Curious','Persistent']}));
  await button('＋ Add goal').trigger('click');await flushPromises();
  await w.get('.lp-editor input[maxlength="255"]').setValue('Read confidently');
  await w.get('.lp-editor textarea[required]').setValue('Read four of five words independently.');
  await button('Add objective').trigger('click');
  await w.get('input[aria-label="Objective title"]').setValue('Practice 10 minutes daily');
  await w.get('.lp-editor form').trigger('submit');await flushPromises();
  expect(state.save).toHaveBeenLastCalledWith(expect.objectContaining({id:7,studentSubjectId:1,goals:[expect.objectContaining({title:'Read confidently',objectives:[{title:'Practice 10 minutes daily',description:null}]})]}));
  expect(w.text()).toContain('Practice 10 minutes daily');
  await w.get('select[aria-label="Learning subject"]').setValue('2');await flushPromises();
  expect(w.text()).not.toContain('Reading fluency');
  expect(w.text()).not.toContain('Practice 10 minutes daily');
  w.unmount();
});
