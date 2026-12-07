import {beforeEach,it,expect,vi} from 'vitest';
import {shallowMount,flushPromises} from '@vue/test-utils';
import {createPinia} from 'pinia';
import {createMemoryHistory,createRouter} from 'vue-router';
import Panel from '../TaskDetailSidePanel.vue';
import api from '../../../services/api';
vi.mock('../PaperPacketTaskAction.vue',()=>({default:{template:'<div />'}}));
vi.mock('../../admin/clientChart/ClientEhrBringUpToDatePanel.vue',()=>({default:{template:'<div />'}}));
vi.mock('../../clinical/H0002ScreeningReview.vue',()=>({default:{name:'H0002ScreeningReview',template:'<div />'}}));
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn(),patch:vi.fn()}}));
beforeEach(()=>{vi.resetAllMocks();api.get.mockResolvedValue({data:[]});api.post.mockResolvedValue({data:{description:'Synthetic source summary.'}});});
const task={id:100,title:'Synthetic review task',task_type:'custom',status:'pending',assigned_to_agency_id:2,assigned_to_user_id:8,metadata:{}};
async function open(item=task){const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:organizationSlug/tasks',component:{template:'<div />'}}]});await router.push('/qa/tasks');const wrapper=shallowMount(Panel,{props:{item,agencyId:2},global:{plugins:[createPinia(),router]}});await flushPromises();return wrapper;}
it('opens a normal task into an actionable details panel',async()=>{const w=await open();try{expect(w.get('[role="dialog"]').text()).toContain('Synthetic review task');expect(w.find('textarea').exists()).toBe(true);}finally{w.unmount();}});
it('opens a prepared screening after the clinician confirms PHI access',async()=>{const w=await open({...task,source_ref_type:'school_intake_review',has_encrypted_description:1,metadata:{screeningWorkflow:true,clinicalSessionId:400,requiresPhiConfirm:true}});try{const confirm=w.findAll('button').find(b=>b.text().includes('show client details'));await confirm.trigger('click');await flushPromises();const review=w.findAll('button').find(b=>b.text()==='Open H0002 review');expect(review).toBeTruthy();await review.trigger('click');expect(w.findComponent({name:'H0002ScreeningReview'}).exists()).toBe(true);}finally{w.unmount();}});

it('offers preparation for an unlinked screening and explains a failure with a retry',async()=>{
 const w=await open({...task,source_ref_type:'school_intake_review',metadata:{insuranceCategory:'medicaid'}});
 try{
  const confirm=w.findAll('button').find(b=>b.text().includes('show client details'));await confirm.trigger('click');await flushPromises();
  api.post.mockRejectedValueOnce({response:{data:{error:{message:'Configure the H0002 billing supervisor before preparing screenings'}}}});
  let button=w.findAll('button').find(b=>b.text()==='Open H0002 review');await button.trigger('click');await flushPromises();
  expect(w.text()).toContain('Configure the H0002 billing supervisor');
  api.post.mockResolvedValueOnce({data:{sessionId:400,agencyId:2}});await button.trigger('click');await flushPromises();
  expect(w.findComponent({name:'H0002ScreeningReview'}).exists()).toBe(true);
  expect(api.post).toHaveBeenCalledWith('/medical-billing/screening-tasks/100/open',{},expect.anything());
 }finally{w.unmount();}
});
it('closes a non-Medicaid task through the explicit no-screening action',async()=>{
 const w=await open({...task,source_ref_type:'school_intake_review'});
 try{
  await w.findAll('button').find(b=>b.text().includes('show client details')).trigger('click');await flushPromises();
  const select=w.findAll('select').find(s=>s.find('option[value="medicaid_not_confirmed"]').exists());await select.setValue('medicaid_not_confirmed');
  await w.findAll('button').find(b=>b.text()==='Close task without screening').trigger('click');await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/medical-billing/screening-tasks/100/close',{reason:'medicaid_not_confirmed'},expect.anything());
  expect(w.emitted('close')).toBeTruthy();expect(w.emitted('changed')).toBeTruthy();
 }finally{w.unmount();}
});
