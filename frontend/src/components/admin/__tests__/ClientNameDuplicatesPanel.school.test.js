import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
import api from '../../../services/api';
import Panel from '../ClientNameDuplicatesPanel.vue';
let wrapper;
const charts=()=>[
 {id:1,agency_id:4,client_type:'school',organization_id:8,organization_type:'school',full_name:'SamRiv',initials:'SamRiv',status:'ACTIVE',submission_date:'2025-10-03',updated_at:'2026-12-02'},
 {id:2,agency_id:4,client_type:'school',organization_id:8,organization_type:'school',full_name:'Samuel Rivera',initials:'Sam Riv',date_of_birth:'2016-07-16',status:'ACTIVE',submission_date:'2026-11-27',updated_at:'2026-11-27'}
];
const preview=()=>({keep:{id:1},others:[{id:2}],fields:[
 {key:'full_name',label:'Full name',keepValue:'SamRiv',otherValues:[{id:2,value:'Samuel Rivera'}],chosenValue:'Samuel Rivera',chosenSourceId:2,locked:true},
 {key:'status',label:'Status',keepValue:'ACTIVE',otherValues:[{id:2,value:'ACTIVE'}],chosenValue:'ACTIVE',chosenSourceId:1,locked:true}
],schoolReconciliation:{careSource:{id:1,status:'Being Seen',school:'Example School',provider:'Prior Provider'},updateSource:{id:2,complete:true},identity:{birthDate:'2016-07-16',missingBirthDate:true,requiresSourceVerification:true},previewToken:'fixture-review-token'}});
beforeEach(()=>{api.get.mockReset();api.post.mockReset();api.post.mockImplementation(async path=>({data:path.endsWith('/preview')?preview():{ok:true,result:{keepId:1}}}));});
afterEach(()=>wrapper?.unmount());
it('focuses a visible merge alert with the server conflict and request reference while keeping the review',async()=>{
 wrapper=mount(Panel,{props:{selectedRecords:charts()},attachTo:document.body});await flushPromises();
 const message='Both charts contain overlapping paperwork items. Resolve that overlap before merging; no records were changed.';
 api.post.mockRejectedValueOnce({response:{status:409,data:{error:{message}},headers:{'x-request-id':'64793590-2677-4145-ad07-1cb95cb8db29'}}});
 await wrapper.findAll('label').find(label=>label.text().includes('verified the identity')).get('input').setValue(true);
 await wrapper.findAll('button').find(button=>button.text()==='Merge client records').trigger('click');await flushPromises();
 const alert=wrapper.get('[role="alert"]');
 expect(alert.text()).toContain(message);expect(alert.text()).toContain('64793590-2677-4145-ad07-1cb95cb8db29');
 expect(document.activeElement).toBe(alert.element);expect(wrapper.emitted('merged')).toBeUndefined();
 expect(wrapper.text()).toContain('School care status: Being Seen');
 expect(wrapper.get('.cnd-panel').element.children[1]).toBe(alert.element);
});
it('defaults to the older school chart and shows its Being Seen status beside the completed newer update',async()=>{
 wrapper=mount(Panel,{props:{selectedRecords:charts()}});await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/clients/merge/preview',{keepId:1,sourceIds:[2],fieldChoices:{},schoolReconciliation:true},{skipGlobalLoading:true});
 expect(wrapper.text()).toContain('School care status: Being Seen');expect(wrapper.text()).toContain('Bring up to date: retain work from chart #2 · Completed');
 expect(wrapper.text()).toContain('birth date is missing');
 expect(wrapper.get('input[aria-label="Status, Chart #2"]').element.disabled).toBe(true);
});
it('requires source verification and submits the reviewed school token without trusting initials alone',async()=>{
 wrapper=mount(Panel,{props:{selectedRecords:charts()}});await flushPromises();
 const button=wrapper.findAll('button').find(button=>button.text()==='Merge client records');expect(button.element.disabled).toBe(true);
 await wrapper.findAll('label').find(label=>label.text().includes('verified the identity')).get('input').setValue(true);
 await button.trigger('click');await flushPromises();
 expect(api.post).toHaveBeenLastCalledWith('/clients/merge',expect.objectContaining({keepId:1,sourceIds:[2],schoolReconciliation:true,confirmSchoolIdentity:true,schoolPreviewToken:'fixture-review-token'}),expect.anything());
 expect(wrapper.emitted('merged')).toHaveLength(1);expect(wrapper.text()).toContain('View retained chart #2');
 await wrapper.findAll('button').find(button=>button.text()==='Open combined chart').trigger('click');
 expect(wrapper.emitted('open-client')[0][0].full_name).toBe('Samuel Rivera');
});
it('offers a fresh comparison after a stale-review rejection, retaining both original chart selections',async()=>{
 wrapper=mount(Panel,{props:{selectedRecords:charts()}});await flushPromises();api.post.mockRejectedValueOnce({response:{data:{error:{message:'A chart or its assignments changed.'}}}});
 await wrapper.findAll('label').find(label=>label.text().includes('verified the identity')).get('input').setValue(true);
 await wrapper.findAll('button').find(button=>button.text()==='Merge client records').trigger('click');await flushPromises();
 expect(wrapper.text()).toContain('assignments changed');expect(wrapper.emitted('merged')).toBeUndefined();
 await wrapper.findAll('button').find(button=>button.text()==='Refresh comparison').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenLastCalledWith('/clients/merge/preview',expect.objectContaining({keepId:1,sourceIds:[2]}),expect.anything());
});
it('shows the planned paperwork state and refreshes it when the selected update chart changes',async()=>{
 const data=preview();data.schoolReconciliation.updateOptions=[{id:1},{id:2,complete:true}];
 data.schoolReconciliation.paperwork={updateSourceId:2,items:[{paperworkStatusId:1,label:'ROI',isNeeded:false,sourceClientId:2},{paperworkStatusId:2,label:'Insurance',isNeeded:true,sourceClientId:2}]};
 api.post.mockResolvedValueOnce({data});wrapper=mount(Panel,{props:{selectedRecords:charts()}});await flushPromises();
 expect(wrapper.get('[aria-label="Combined paperwork checklist"]').text()).toContain('ROI: Received · Chart #2');
 expect(wrapper.get('[aria-label="Combined paperwork checklist"]').text()).toContain('Insurance: Needed · Chart #2');
 const refreshed=preview();refreshed.schoolReconciliation.paperwork={updateSourceId:1,items:[{paperworkStatusId:1,label:'ROI',isNeeded:true,sourceClientId:1}]};
 api.post.mockResolvedValueOnce({data:refreshed});await wrapper.get('.cnd-school-plan select').setValue('1');await flushPromises();
 expect(api.post).toHaveBeenLastCalledWith('/clients/merge/preview',expect.objectContaining({schoolUpdateSourceId:1}),expect.anything());
 expect(wrapper.get('[aria-label="Combined paperwork checklist"]').text()).toContain('ROI: Needed · Chart #1');
});
it('keeps conflicting or absent identity information out of an enabled merge action',async()=>{
 const incomplete=preview();incomplete.schoolReconciliation.identity.birthDate=null;api.post.mockResolvedValue({data:incomplete});
 wrapper=mount(Panel,{props:{selectedRecords:charts()}});await flushPromises();
 await wrapper.findAll('label').find(label=>label.text().includes('verified the identity')).get('input').setValue(true);
 expect(wrapper.findAll('button').find(button=>button.text()==='Merge client records').element.disabled).toBe(true);expect(wrapper.text()).toContain('Save a verified birth date');
});
