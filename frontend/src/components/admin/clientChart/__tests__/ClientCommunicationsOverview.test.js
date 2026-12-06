import {beforeEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
const api=vi.hoisted(()=>({get:vi.fn()}));
vi.mock('../../../../services/api',()=>({default:api}));
import Overview from '../ClientCommunicationsOverview.vue';
import PortalStatus from '../ClientPortalStatus.vue';
const options={props:{clientId:5,agencyId:2,organizationId:3,viewerRole:'admin',canCompose:true,canDocument:true},global:{stubs:{ClientPortalStatus:true}}};
beforeEach(()=>{vi.clearAllMocks();api.get.mockImplementation(async path=>({data:path.endsWith('/secure-messages')?{records:[{id:10,created_at:'2026-12-01T12:00:00Z'}]}:path.endsWith('/history')?{comments:[{id:20,createdAt:'2026-12-02T12:00:00Z'}]}:path.endsWith('/comments')?[{id:1,created_at:'2026-12-03T12:00:00Z'}]:path.endsWith('/client-tickets')?{tickets:[{id:1,subject:'School ticket',created_at:'2026-12-04T12:00:00Z'}]}:{accounts:[]}}));});
it('offers channel pages, aggregates school sources and shows scoped unread activity',async()=>{
 const w=mount(Overview,{...options,props:{...options.props,providedSnapshot:{clientId:5,agencyId:2,unreadFamilyMessages:2,unreadCorrespondence:1},items:[{id:4,communicationPage:'team-communications',subject:'Staff update'},{id:5,communicationPage:'communication-audit',subject:'Internal skip'}]}});
 await flushPromises();expect(w.text()).toContain('3 unread family messages');expect(w.text()).toContain('School ticket');expect(w.text()).toContain('Staff update');expect(w.text()).not.toContain('Internal skip');
 const card=w.findAll('.communication-cards>button').find(button=>button.text().includes('School communications'));
 expect(card.text()).toContain('2 recent records');await card.trigger('click');expect(w.emitted('navigate').at(-1)).toEqual(['school-communications']);
 await w.findAll('button').find(button=>button.text()==='Create contact note').trigger('click');expect(w.emitted('contact-note')).toHaveLength(1);
 await w.findAll('button').find(button=>button.text()==='Refresh activity').trigger('click');expect(w.emitted('refresh')).toHaveLength(1);
 await w.setProps({historyError:'Communication history could not be loaded.'});expect(w.text()).toContain('Activity unavailable');expect(w.find('[role=alert]').text()).toContain('could not be loaded');
 await w.setProps({providedSnapshot:{clientId:6,agencyId:2,unreadFamilyMessages:99}});expect(w.text()).not.toContain('99 unread');w.unmount();
});
it('keeps available school activity when one source is unavailable',async()=>{
 const get=api.get.getMockImplementation();api.get.mockImplementation(path=>path.endsWith('/client-tickets')?Promise.reject(new Error('Access unavailable')):get(path));
 const w=mount(Overview,options);await flushPromises();expect(w.text()).toContain('Activity unavailable with current access');
 expect(w.findAll('.recent-activity li').length).toBe(3);w.unmount();
});
it('shows portal setup, the owner and sign-in evidence without starting a view-as session',async()=>{
 api.get.mockResolvedValue({data:{accounts:[{id:9,name:'Synthetic guardian',relationship:'Mother',available:true,passwordSetupStatus:'password_set',lastLogin:null}]}});
 const w=mount(PortalStatus,{props:{clientId:5,agencyId:2}});await flushPromises();expect(w.text()).toContain('Synthetic guardian');expect(w.text()).toContain('Password setup complete');expect(w.text()).toContain('No sign-in recorded');
 expect(api.get).toHaveBeenCalledTimes(1);expect(api.get.mock.calls[0][0]).toBe('/portal-admin/clients/5/accounts');
 api.get.mockRejectedValue(new Error('Access unavailable'));await w.setProps({clientId:6});await flushPromises();expect(w.text()).toContain('unavailable with the current access');expect(w.text()).not.toContain('No sign-in recorded');w.unmount();
});
