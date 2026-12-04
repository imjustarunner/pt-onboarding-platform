import {it,expect,vi,beforeEach} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
import api from '../../../services/api';
import Overview from '../ClientPortalOverview.vue';
const props={client:{id:7,full_name:'Fictional Client'},agency:{id:2,name:'Practice'},actor:{id:1,role:'super_admin'}};
const accounts=[{id:10,name:'Parent One',relationship:'Parent',available:true,lastLogin:'2026-11-04T10:00:00Z'},{id:11,name:'Parent Two',relationship:'Parent',available:true}];
const global={stubs:{ClientUpdateModal:{props:{clientId:Number,agencyId:Number,clinicalMode:String},template:'<aside class="inline-document-assignment">Select documents and forms</aside>'},PortalAccountPreview:{props:['account'],template:'<aside class="preview">{{account.name}}</aside>'}}};
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data:{accounts}});});
it('starts with an overview and sharing actions, then supports either parent or both',async()=>{
 const w=mount(Overview,{props,global});await flushPromises();expect(w.findAll('.preview')).toHaveLength(0);expect(w.text()).toContain('Linked portal accounts');expect(w.text()).toContain('Parent One');
 await w.findAll('button').find(b=>b.text()==='Documents & assessments').trigger('click');expect(w.emitted('share-documents')).toBeUndefined();expect(w.find('.inline-document-assignment').exists()).toBe(true);expect(w.getComponent({ref:'assignmentWorkspace'}).props('clinicalMode')).toBe('full');
 await w.findAll('button').find(b=>b.text()==='View as Parent Two').trigger('click');expect(w.findAll('.preview')).toHaveLength(1);expect(w.get('.preview').text()).toBe('Parent Two');
 await w.findAll('button').find(b=>b.text()==='Show all linked portal views').trigger('click');expect(w.findAll('.preview')).toHaveLength(2);w.unmount();
});
it('does not expose or fetch View as/activity for provider roles',async()=>{for(const role of ['provider','staff','supervisor','client_guardian']){const w=mount(Overview,{props:{...props,actor:{id:1,role}},global});await flushPromises();expect(w.findAll('button').some(b=>b.text().startsWith('View as'))).toBe(false);w.unmount();}expect(api.get).not.toHaveBeenCalled();});
it('discards a late account response after the client changes',async()=>{let finish;api.get.mockReturnValueOnce(new Promise(resolve=>finish=resolve)).mockResolvedValue({data:{accounts:[]}});const w=mount(Overview,{props,global});await w.setProps({client:{id:8,full_name:'Another client'}});await flushPromises();finish({data:{accounts}});await flushPromises();expect(w.text()).not.toContain('Parent One');w.unmount();});
it('shows what was opened and the recorded network address',async()=>{const w=mount(Overview,{props,global});await flushPromises();api.get.mockResolvedValueOnce({data:{account:{id:10,name:'Parent One'},events:[{id:1,source:'portal',action:'data_read',route:'/api/guardian-portal/clients/:clientId/intake-documents',method:'GET',occurredAt:'2026-11-05T00:58:00Z',ipAddress:'192.0.2.10'}]}});await w.findAll('button').find(b=>b.text()==='Activity').trigger('click');await flushPromises();expect(w.text()).toContain('Opened enrollment documents');expect(w.text()).toContain('192.0.2.10');expect(w.text()).not.toContain('data_read');w.unmount();});

it('distinguishes a pending enrollment from access and displays the durable invitation outcome',async()=>{
 api.get.mockResolvedValue({data:{accounts:[{...accounts[1],enrollmentStatus:'pending',invitationId:28,invitationDeliveryStatus:'sent'}]}});
 const w=mount(Overview,{props,global});await flushPromises();
 expect(w.text()).toContain('Own enrollment and signatures pending');expect(w.text()).toContain('Invitation #28 · Invitation sent');
 expect(w.findAll('button').find(b=>b.text()==='View as Parent Two').attributes('disabled')).toBeUndefined();w.unmount();
});
it('does not present an enabled relationship as completed password setup',async()=>{
 api.get.mockResolvedValue({data:{accounts:[{...accounts[0],passwordSetupStatus:'setup_required'},{...accounts[1],passwordSetupStatus:'temporary_password_expired'}]}});
 const w=mount(Overview,{props,global});await flushPromises();expect(w.text()).toContain('Relationship access enabled');expect(w.text()).toContain('Password setup required');expect(w.text()).toContain('Temporary password expired');
 expect(w.findAll('button').find(b=>b.text()==='View as Parent One').attributes('disabled')).toBeUndefined();w.unmount();
});
it('opens the inline document assignment workspace from the shared quick action strip',async()=>{
 const w=mount(Overview,{props:{...props,showActions:false},global});await flushPromises();expect(w.find('.portal-actions').exists()).toBe(false);
 w.vm.openDocumentAssignments();await flushPromises();expect(w.find('.inline-document-assignment').exists()).toBe(true);w.unmount();
});

it('preserves an open document editor when navigating away from Portal', async()=>{
 const prepareToLeave=vi.fn(()=>false);
 const w=mount(Overview,{props,global:{stubs:{...global.stubs,ClientUpdateModal:{template:'<aside class="portal-editor" />',methods:{prepareToLeave}}}}});
 await flushPromises(); w.vm.openDocumentAssignments(); await flushPromises();
 expect(w.vm.prepareToLeave()).toBe(false);
 await w.findAll('button').find(button=>button.text()==='Done assigning documents').trigger('click');
 expect(w.find('.portal-editor').exists()).toBe(true);
 prepareToLeave.mockReturnValue(true);expect(w.vm.prepareToLeave()).toBe(true);
 w.unmount();
});

it('keeps the assignment workspace open when the same client is refreshed',async()=>{
 const w=mount(Overview,{props,global});await flushPromises();
 w.vm.openDocumentAssignments();await flushPromises();
 const calls=api.get.mock.calls.length;
 await w.setProps({client:{...props.client},agency:{...props.agency},actor:{...props.actor}});
 await flushPromises();
 expect(w.find('.inline-document-assignment').exists()).toBe(true);
 expect(api.get).toHaveBeenCalledTimes(calls);
 await w.findAll('button').find(b=>b.text()==='Refresh overview').trigger('click');await flushPromises();
 expect(w.find('.inline-document-assignment').exists()).toBe(true);
 await w.setProps({client:{id:8,full_name:'Other client'}});await flushPromises();
 expect(w.find('.inline-document-assignment').exists()).toBe(false);w.unmount();
});
