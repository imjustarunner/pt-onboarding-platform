import {afterEach,it,expect,vi} from 'vitest';
import {mount,shallowMount,flushPromises} from '@vue/test-utils';
import Portal from '../HirePortalWorkspace.vue';
const http={get:vi.fn(async()=>({data:{available:false}})),post:vi.fn()};let w;
const fixture=(signed=true,submitted=false)=>({candidate:{id:8,firstName:'QA',lastName:'Hire',status:'ONBOARDING',workEmail:'qa@example.com'},agency:{id:2,name:'QA Company'},journey:{onboardingCompletedAt:submitted?'2026-12-01':null},workflow:{config:{},supervisor:{name:'QA Supervisor'},steps:{pre_hire:[],onboarding:[{key:'agreement',kind:'supervision-agreement',title:'Supervision agreement',complete:false,submissionComplete:signed,agreement:{}},{key:'handbook',kind:'handbook',title:'Handbook',complete:true},{key:'review',kind:'review',title:'Final review'}]},progress:{onboarding:{total:2,completed:signed?2:1,percent:signed?100:50,allDone:signed}}}});
afterEach(()=>w?.unmount());
const open=async data=>{w=shallowMount(Portal,{props:{data,token:'synthetic-only',http},global:{stubs:{SupervisionAgreementCard:true}}});await flushPromises();};
it('allows review submission while a supervisor countersignature is pending',async()=>{
 await open(fixture());await w.findAll('.hire-nav button').find(b=>b.text()==='Onboarding').trigger('click');await w.findAll('.steps button').at(-1).trigger('click');
 expect(w.text()).toContain('Awaiting supervisor');await w.get('input[type="checkbox"]').setValue(true);
 const submit=w.findAll('button').find(b=>b.text().startsWith('Submit onboarding'));expect(submit.element.disabled).toBe(false);await submit.trigger('click');expect(w.emitted('submit')).toHaveLength(1);
});
it('does not allow submission when the employee’s own signature is missing',async()=>{
 await open(fixture(false));await w.findAll('.hire-nav button').find(b=>b.text()==='Onboarding').trigger('click');await w.findAll('.steps button').at(-1).trigger('click');await w.get('input[type="checkbox"]').setValue(true);
 expect(w.findAll('button').find(b=>b.text().startsWith('Submit onboarding')).element.disabled).toBe(true);expect(w.emitted('submit')).toBeUndefined();
});
it('shows the submitted employee part separately and refreshes when the supervisor signs',async()=>{
 const data=fixture(true,true);await open(data);expect(w.text()).toContain('Your part is complete');expect(w.text()).toContain('Awaiting supervisor signature');expect(w.text()).toContain('You do not need to sign again');
 const refreshed=structuredClone(data);refreshed.workflow.steps.onboarding[0].complete=true;await w.setProps({data:refreshed});expect(w.text()).not.toContain('Awaiting supervisor signature');expect(w.text()).toContain('Waiting for review');
});
