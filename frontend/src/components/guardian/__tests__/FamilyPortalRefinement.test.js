import {beforeEach,describe,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import InsuranceCards from '../../billing/InsuranceCardTasks.vue';
import FamilyNotificationChoices from '../FamilyNotificationChoices.vue';
import Checklist from '../PortalMigrationChecklist.vue';import Messages from '../GuardianMessagesPanel.vue';import Account from '../FamilyAccountSettings.vue';import api from '../../../services/api';
import * as familyDevice from '../../../mobile/familyContext.js';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:10,first_name:'Demo',last_name:'Parent'}})}));
vi.mock('vue-router',()=>({useRoute:()=>({query:{},params:{}}),useRouter:()=>({push:vi.fn()})}));
const steps=[{key:'information',title:'Verify information',complete:false},{key:'notifications',title:'Notification choices',complete:false},{key:'plan',title:'Review plan',complete:false,waiting:true}];
const overview=items=>({data:{enrolled:true,profile:{name:'Fictional Parent',agencyName:'ITSCO'},informationRevision:'r1',items}});
const stubs={GuardianClientDetails:true,FamilyNotificationChoices:true,GuardianPlanProgressPanel:true,GuardianPaymentInsuranceTab:true,InsuranceCardTasks:true,ConversaBrand:true,ConversaBadge:true,SecureMessageBanner:true,RouterLink:true};
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue(overview(steps.map(s=>({...s}))));api.post.mockResolvedValue({data:{}});api.put.mockResolvedValue({data:{}});Element.prototype.scrollIntoView=vi.fn();});
describe('family onboarding',()=>{
 it('shows one actionable section and explains team-held work',async()=>{const w=mount(Checklist,{props:{clientId:8,agencyId:2,active:true},global:{stubs}});await flushPromises();expect(w.findAll('.step-panel')).toHaveLength(1);expect(w.text()).toContain('Step 1 of 2');expect(w.text()).toContain('Waiting for your care team');expect(w.find('guardian-plan-progress-panel-stub').exists()).toBe(false);w.unmount();});
 it('requires the information confirmation and highlights the missing action',async()=>{const w=mount(Checklist,{props:{clientId:8,agencyId:2,active:true},global:{stubs}});await flushPromises();await w.find('.continue').trigger('click');expect(w.find('.confirmation.invalid').exists()).toBe(true);expect(api.post).not.toHaveBeenCalled();w.unmount();});
 it('saves the current information revision and advances only after server confirmation',async()=>{const w=mount(Checklist,{props:{clientId:8,agencyId:2,active:true},global:{stubs}});await flushPromises();await w.find('.confirmation input').setValue(true);api.get.mockResolvedValue(overview([{...steps[0],complete:true},steps[1],steps[2]]));await w.find('.continue').trigger('click');await flushPromises();expect(api.post).toHaveBeenCalledWith('/portal-migration/clients/8/information',{agencyId:2,confirmed:true,revision:'r1'});expect(w.find('family-notification-choices-stub').exists()).toBe(true);expect(w.find('guardian-client-details-stub').exists()).toBe(false);expect(Element.prototype.scrollIntoView).toHaveBeenCalled();w.unmount();});
 it('does not mark an unfinished plan as complete locally',async()=>{api.get.mockResolvedValue(overview([{key:'plan',title:'Plan',complete:false}]));const w=mount(Checklist,{props:{clientId:8,agencyId:2,active:true},global:{stubs}});await flushPromises();await w.find('.continue').trigger('click');await flushPromises();expect(w.find('[role=alert]').text()).toContain('not complete yet');expect(w.find('guardian-plan-progress-panel-stub').exists()).toBe(true);w.unmount();});
 it('finishes without blocking on work waiting for the team',async()=>{api.get.mockResolvedValue(overview([{...steps[0],complete:true},steps[2]]));const w=mount(Checklist,{props:{clientId:8,agencyId:2,active:true},global:{stubs}});await flushPromises();expect(w.text()).toContain('available onboarding steps are complete');await w.find('.onboarding-done button').trigger('click');expect(w.emitted('finished')).toHaveLength(1);w.unmount();});
 it('discards an old profile response',async()=>{let resolveOld;api.get.mockImplementationOnce(()=>new Promise(r=>resolveOld=r)).mockResolvedValueOnce({data:{enrolled:false}});const w=mount(Checklist,{props:{clientId:8,agencyId:2},global:{stubs}});await w.setProps({clientId:9});await flushPromises();resolveOld(overview(steps));await flushPromises();expect(w.text()).not.toContain('Fictional Parent');w.unmount();});
});
describe('secure message navigation',()=>{
 it('offers a new secure subject only for the current profile, with no text history',async()=>{api.get.mockImplementation(async url=>({data:url==='/guardian-portal/messages'?{threads:[{client_id:8,agency_id:2,client_label:'Avery',provider:{id:3,first_name:'Demo',last_name:'Provider'}},{client_id:9,agency_id:2,client_label:'Another dependent',provider:{id:4}}]}:{messages:[]}}));const w=mount(Messages,{props:{clientId:8},global:{stubs}});await flushPromises();expect(w.text()).toContain('New secure subject');expect(w.text()).not.toContain('Another dependent');expect(w.text()).not.toContain('Text history');w.unmount();});
 it('opens the authorized subject with its replies and reviewed recipients',async()=>{api.get.mockImplementation(async(url,{params}={})=>({data:url==='/guardian-portal/messages'?{threads:[{client_id:8,agency_id:2,client_label:'Avery',thread_id:5,available:true,provider:{id:3},participants:[{id:3,name:'Demo Provider'},{id:10,name:'Demo Parent'}]}]}:url.endsWith('/care-access')?{participants:[{id:3,name:'Demo Provider'},{id:10,name:'Demo Parent'}]}:params?.parentMessageId?[]:[{id:70,subject:'Session preparation',body:'QA update',sender_user_id:3,created_at:'2026-11-14T12:00:00Z'}]}));const w=mount(Messages,{props:{clientId:8},global:{stubs}});await flushPromises();await w.get('.subject-row').trigger('click');await flushPromises();expect(api.get).toHaveBeenCalledWith('/guardian-portal/messages/5',expect.objectContaining({params:expect.objectContaining({parentMessageId:70})}));expect(w.find('textarea').attributes('placeholder')).toBe('Write to everyone listed above…');expect(w.text()).toContain('Send reply');expect(w.text()).toContain('Demo Parent');w.unmount();});
 it('does not display database internals on failure',async()=>{api.get.mockRejectedValue({response:{status:500,data:{error:{message:"Unknown column 'user_id'"}}}});const w=mount(Messages,{props:{clientId:8},global:{stubs}});await flushPromises();expect(w.text()).not.toContain('Unknown column');expect(w.text()).toContain('Messages could not be loaded');w.unmount();});
});
it('offers editable contact details and a security tab without changing notification consent',async()=>{api.get.mockResolvedValue({data:{first_name:'Demo',last_name:'Parent',email:'demo@example.com',phone:null,timezone:'America/Denver'}});const w=mount(Account,{props:{agencyId:2},global:{stubs}});await flushPromises();await w.find('input[type=tel]').setValue('7195550100');await w.find('form').trigger('submit');await flushPromises();expect(api.put).toHaveBeenCalledWith('/guardian-portal/account',expect.objectContaining({phone:'7195550100',agencyId:2}));expect(api.post).not.toHaveBeenCalled();await w.findAll('nav button')[2].trigger('click');expect(w.find('router-link-stub').attributes('to')).toBe('/account-security');w.unmount();});

it('keeps manual commercial-card upload available when reminder eligibility is off',async()=>{api.get.mockResolvedValue({data:{tasks:[{profileId:1,cycle:'demo',clients:[{id:8,name:'Riley'}],state:'not_required',missingSlots:[],uploadSlots:['primary_front','primary_back'],slots:{primary_front:{encouraged:false,received:false},primary_back:{encouraged:false,received:false},secondary_front:{encouraged:false,received:false},secondary_back:{encouraged:false,received:false}}}]}});const w=mount(InsuranceCards,{props:{agencyId:2,clientId:8},global:{stubs:{InsuranceEmailReview:true}}});await flushPromises();expect(w.findAll('input[type=file]')).toHaveLength(2);expect(w.text()).not.toContain('Email me when a card side is missing');expect(api.post).not.toHaveBeenCalled();w.unmount();});

it('links guardians to the same account-code recovery and requires primary authentication for the inline reset',async()=>{
 api.get.mockImplementation(async url=>({data:url==='/quick-view/me/status'?{userId:10,requiresPassword:true,hasPasscode:true}:{first_name:'Demo',last_name:'Parent'}}));const w=mount(Account,{props:{agencyId:2},global:{stubs}});await flushPromises();await w.findAll('nav button')[2].trigger('click');await flushPromises();
 expect(w.get('a[href^="/account-security?"]').attributes('href')).toBe('/account-security?mobileCodeRecovery=1&expectedUserId=10');expect(w.getComponent({name:'QuickViewPrivacyPanel'}).props()).toMatchObject({expectedUserId:10,agencyId:2,passcodeOnly:true});expect(api.get).toHaveBeenCalledWith('/quick-view/me/status',expect.objectContaining({cookieAuthOnly:true,skipAuthRedirect:true,headers:{'X-Agency-Id':2}}));expect(api.post).not.toHaveBeenCalled();w.unmount();
});
it('uses the browser recovery link instead of authorizing code recovery with a family device grant',async()=>{
 const device=vi.spyOn(familyDevice,'familyDeviceContext').mockReturnValue({sessionToken:'synthetic-family-device'});try{api.get.mockResolvedValue({data:{first_name:'Demo',last_name:'Parent'}});const w=mount(Account,{props:{agencyId:2},global:{stubs}});await flushPromises();await w.findAll('nav button')[2].trigger('click');await flushPromises();expect(w.findComponent({name:'QuickViewPrivacyPanel'}).exists()).toBe(false);expect(w.get('a[href^="/account-security?"]').attributes('href')).toContain('expectedUserId=10');expect(api.get.mock.calls.some(([url])=>url==='/quick-view/me/status')).toBe(false);expect(api.post).not.toHaveBeenCalled();w.unmount();}finally{device.mockRestore();}
});


it('saves a changed appointment response text choice alongside the family notice preferences', async () => {
 api.get.mockResolvedValue({ data: {
   token: 'test-preference-token', revision: 1, version: 'v1',
   categories: [{ key: 'appointments', label: 'Appointment reminders' }],
   choices: { appointments: 'email' }, appointmentReplyTexts: { confirm: true, cancel: true }
 } });
 api.put.mockResolvedValue({ data: { revision: 2 } });
 const w = mount(FamilyNotificationChoices, { props: { agencyId: 2, clientId: 8 } });
 await flushPromises();
 await w.get('fieldset input').setValue(false);
 await w.get('.confirm input').setValue(true);
 await w.get('form').trigger('submit');
 await flushPromises();
 expect(api.put).toHaveBeenCalledWith('/portal-migration/clients/8/notification-choices', expect.objectContaining({
   preferences: expect.objectContaining({ choices: { appointments: 'email' }, appointmentReplyTexts: { confirm: false } })
 }));
 w.unmount();
});
