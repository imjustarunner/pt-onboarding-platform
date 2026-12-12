import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {shallowMount,flushPromises} from '@vue/test-utils';
import {createPinia} from 'pinia';
import ClientDetailPanel from '../ClientDetailPanel.vue';
const {get,put}=vi.hoisted(()=>({get:vi.fn(),put:vi.fn()}));
vi.mock('../../../services/api',()=>({default:{get,put,post:vi.fn().mockResolvedValue({data:{}}),defaults:{baseURL:'/api'}}}));
vi.mock('vue-router',()=>({onBeforeRouteLeave:vi.fn(),useRoute:()=>({params:{organizationSlug:'auricwell-qa-demo'},query:{},path:'/auricwell-qa-demo/admin/clients'}),useRouter:()=>({push:vi.fn(),replace:vi.fn()})}));
const statuses = [
  {id:7, label:'Received', status_key:'received'},
  {id:11, label:'Current', status_key:'current'}
];
const changeStatus = 'button[aria-label="Change client status"]';
let wrapper;
beforeEach(()=>{
 localStorage.clear();
 get.mockReset().mockResolvedValue({data:[]});put.mockReset().mockResolvedValue({data:{}});
 window.alert=vi.fn();Element.prototype.scrollIntoView=vi.fn();
});
afterEach(()=>wrapper?.unmount());
async function openChart({agencyId=450, role='support', client={}, statusOptions=[]}={}) {
  localStorage.setItem('user',JSON.stringify({id:1434,role}));
  get.mockImplementation(async url => {
    if (url === '/users/me/agencies') return {data:[{id:agencyId}]};
    if (url === '/client-settings/client-statuses') return {data:statusOptions};
    return {data:[]};
  });
  wrapper = shallowMount(ClientDetailPanel, {
    props:{client:{id:2277,agency_id:450,client_type:'clinical',source:'PUBLIC_INTAKE_LINK',status:'PACKET',
      client_status_id:null, full_name:'Jules QA',grade:'Test answer',...client},agencyId:450},
    global:{plugins:[createPinia()],stubs:{ClientChartShell:false,ClinicalWorkspaceFrame:false,ClientStatusEditor:false,teleport:true}}
  });
  await flushPromises();
}
async function render() {
  await openChart();
  await wrapper.vm.startEditOverview();
  await flushPromises();
}
it('saves demographics with no configured lifecycle statuses without demanding termination',async()=>{
 await render();wrapper.vm.overviewForm.grade='5';await wrapper.vm.saveOverview();
 expect(window.alert).not.toHaveBeenCalled();
 expect(put).toHaveBeenCalledWith('/clients/2277',expect.objectContaining({grade:'5th'}));
 expect(put.mock.calls[0][1]).not.toHaveProperty('termination_reason');
 expect(put.mock.calls[0][1]).not.toHaveProperty('client_status_id');
});
it('still requires a reason for an explicitly selected configured termination',async()=>{
 await render();wrapper.vm.overviewClientStatuses=[{id:7,status_key:'terminated'}];wrapper.vm.overviewForm.client_status_id='7';
 await wrapper.vm.saveOverview();expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('termination reason'));
 expect(put).not.toHaveBeenCalled();
});
it('opens the status editor from Received and saves the selected status without erasing imported sex or a root organization',async()=>{
 await openChart({client:{gender:'Male',organization_id:450,agency_name:'Example agency',
   client_status_id:7,client_status_key:'received',client_status_label:'Received'},statusOptions:statuses});
 const badge=wrapper.get(changeStatus);
 expect(badge.isVisible()).toBe(true);
 expect(badge.text()).toContain('Received');
 await badge.trigger('click');
 await flushPromises();
 const dialog=wrapper.get('[role="dialog"][aria-labelledby="client-status-title"]');
 await dialog.get('select').setValue('11');
 put.mockResolvedValueOnce({data:{client:{client_status_id:11,client_status_label:'Current'}}});
 await dialog.get('form').trigger('submit');
 await flushPromises();
 expect(put).toHaveBeenCalledExactlyOnceWith('/clients/2277',{client_status_id:11},
   expect.objectContaining({headers:{'X-Agency-Id':'450'}}));
 expect(wrapper.emitted('updated').at(-1)[0]).toMatchObject({keepOpen:true,client:{
   id:2277,client_status_id:11,client_status_label:'Current',gender:'Male',organization_id:450}});
 expect(wrapper.find('[aria-labelledby="client-status-title"]').exists()).toBe(false);
});
it('shows None for no organization and preserves unsaved profile changes when the status badge is clicked',async()=>{
 await render();wrapper.vm.overviewForm.gender='female';await wrapper.get('button[aria-label="Change client status"]').trigger('click');await flushPromises();
 expect(wrapper.get('select[aria-label="Client organization"]').element.selectedOptions[0].textContent).toBe('None');expect(wrapper.get('select[aria-label="Client sex"]').element.value).toBe('female');
});

it.each([
  {role:'school_staff',agencyId:450},
  {role:'provider',agencyId:450},
  {role:'support',agencyId:999}
])('keeps the status editor closed for $role with membership in $agencyId', async identity => {
  await openChart(identity);
  expect(wrapper.find(changeStatus).exists()).toBe(false);
  await wrapper.vm.editHeaderStatus();
  expect(wrapper.find('[aria-labelledby="client-status-title"]').exists()).toBe(false);
  expect(put).not.toHaveBeenCalled();
});
it('requires paper processing before offering the status editor to support', async () => {
  await openChart({client:{source:'SCHOOL_UPLOAD',client_type:'school'}});
  expect(wrapper.get('[aria-label="Packet processing required"]').isVisible()).toBe(true);
  expect(wrapper.find(changeStatus).exists()).toBe(false);
  expect(put).not.toHaveBeenCalled();
});
