import {beforeEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
const m=vi.hoisted(()=>({get:vi.fn()}));
vi.mock('../../../services/api',()=>({default:{get:m.get}}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:7,role:'admin'}})}));
import Tab from '../ClientCommunicationsTab.vue';
const stubs={ClientCommunicationsOverview:true,ClientReminderTextConsent:true,ClientChartLiveCommunications:true,GuardianContactCard:true,SecureSessionCommentHistory:true,ClientSecureMessageRecords:true,SchoolAbsenceRecords:true,ClientNotificationHistory:true,EmailThreadReader:true};
beforeEach(()=>{m.get.mockImplementation(async url=>({data:url.endsWith('/communications')?{guardians:[{id:9,email:'family@example.test',phone:'+13035550100'}],items:[
 {id:1,channel:'email',subject:'Family email',recipientIsGuardian:true},
 {id:2,channel:'sms',body:'Family text',toNumber:'+13035550100'},
 {id:3,channel:'email',subject:'Provider assignment',recipientUserRole:'provider'},
 {id:4,channel:'in_app',subject:'Schedule record updated without notification',deliveryStatus:'skipped'}],conversations:[]}:url.endsWith('/sms-audit')?{items:[]}:{}}));});
it('shows only the selected channel and preserves the inline guardian email composer',async()=>{
 const w=mount(Tab,{props:{clientId:5,agencyId:2,page:'email'},global:{stubs}});await flushPromises();
 expect(w.text()).toContain('Family email');expect(w.text()).not.toContain('Provider assignment');expect(w.text()).not.toContain('Schedule record updated without notification');
 expect(w.findComponent({name:'GuardianContactCard'}).exists()).toBe(true);expect(w.findComponent({name:'SecureSessionCommentHistory'}).exists()).toBe(false);
 await w.setProps({page:'team-communications'});await flushPromises();expect(w.text()).toContain('Provider assignment');expect(w.text()).not.toContain('Family email');
 await w.setProps({page:'sms'});await flushPromises();expect(w.text()).toContain('Family text');expect(w.text()).not.toContain('Provider assignment');w.unmount();
});
it('provides an overview with consent and opens contact documentation without sending a message',async()=>{
 const w=mount(Tab,{props:{clientId:5,agencyId:2,canReviewRecipientConsent:true},global:{stubs:{...stubs,ClientManualNoteForm:true}}});await flushPromises();
 expect(w.findComponent({name:'ClientCommunicationsOverview'}).exists()).toBe(true);expect(w.findComponent({name:'ClientReminderTextConsent'}).exists()).toBe(true);
 w.vm.openContactNote();await flushPromises();expect(w.find('[aria-label="Create a contact note"]').exists()).toBe(true);w.unmount();
});
