import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
const api=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),delete:vi.fn()}));
vi.mock('../../../services/api',()=>({default:api}));
import ManageHireTraining from '../ManageHireTraining.vue';
it('changes the individual assignment and sends a reason for removal of completed work',async()=>{
  api.get.mockResolvedValue({data:{training:{reviewRequired:true,items:[
    {id:2,title:'Ready course',kind:'module',ready:true,publish_status:'published'},
    {id:3,title:'Not reviewed',kind:'module',ready:false,publish_status:'published'}]}}});
  api.post.mockResolvedValue({});api.delete.mockResolvedValue({});
  const w=mount(ManageHireTraining,{props:{userId:5,agencyId:7,tasks:[{id:91,moduleId:8,title:'Completed course',status:'completed'}]}});
  expect(api.get).not.toHaveBeenCalled();
  const details=w.get('details');details.element.open=true;await details.trigger('toggle');await flushPromises();
  expect(w.text()).toContain('Ready course');expect(w.text()).not.toContain('Not reviewed');
  await w.findAll('select')[0].setValue('2');await w.findAll('form')[0].trigger('submit');await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/hiring/candidates/5/onboarding-training',{moduleId:2},expect.objectContaining({params:{agencyId:7}}));
  await w.findAll('select')[1].setValue('91');await w.get('input').setValue('Role changed');await w.findAll('form')[1].trigger('submit');await flushPromises();
  expect(api.delete).toHaveBeenCalledWith('/hiring/candidates/5/onboarding-training/91',expect.objectContaining({params:{agencyId:7},data:{reason:'Role changed'}}));
  expect(w.emitted('changed')).toHaveLength(2);
});
