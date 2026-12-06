import {mount,flushPromises} from '@vue/test-utils';
import {beforeEach,it,expect,vi} from 'vitest';
const api=vi.hoisted(()=>({get:vi.fn(),put:vi.fn()}));
vi.mock('../../../services/api',()=>({default:api}));
import MeetingNotificationCenter from '../MeetingNotificationCenter.vue';
const detail=()=>({items:[{id:'email-50',meetingType:'team',meetingId:7,communicationId:50,channel:'email',label:'Invitation · work email',recipientName:'Test Staff',recipientAddress:'work@example.test',status:'sent',openTrackingAvailable:true,emailRecordAvailable:true},{id:'email-51',meetingType:'team',meetingId:7,communicationId:51,channel:'email',label:'Invitation · personal copy',recipientAddress:'personal@example.test',status:'delivered',openedAt:'2026-12-06T10:00:00Z',emailRecordAvailable:true}],hasMore:false,settings:{rsvpEnabled:true},notifyParticipants:true,rsvpEnabled:true,attendees:[{id:11,name:'Test Staff',rsvp:'accepted',hasPersonalEmail:true}],availableChannels:['email','in_app']});
const button=(w,text)=>w.findAll('button').find(item=>item.text()===text);
const label=(w,text)=>w.findAll('label').find(item=>item.text().includes(text));
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data:detail()});api.put.mockResolvedValue({data:{ok:true}});});
const mountCenter=async(props={})=>{const w=mount(MeetingNotificationCenter,{props:{meetingId:7,meetingType:'team',agencyId:2,...props},global:{stubs:{SavedAppointmentEmail:{props:['communicationId','meetingId','meetingType'],template:'<button>View saved email {{communicationId}}</button>'}}}});await flushPromises();return w;};
it('shows separate recipients, truthful send/open evidence, saved emails and RSVP state',async()=>{
 const w=await mountCenter();expect(w.text()).toContain('work@example.test');expect(w.text()).toContain('personal@example.test');expect(w.text()).toContain('No open detected');expect(w.text()).toContain('Open detected');expect(w.text()).toContain('Delivery confirmed');expect(w.text()).toContain('Attending');expect(w.text()).toContain('View saved email 50');expect(w.text()).toContain('View saved email 51');w.unmount();
});
it('turns RSVP off without changing other meeting options or issuing messages',async()=>{
 const w=await mountCenter();await label(w,'Allow RSVP').find('input').setValue(false);await button(w,'Save meeting notifications').trigger('click');await flushPromises();expect(api.put).toHaveBeenCalledWith('/team-meetings/notification-center/team/7',{settings:{rsvpEnabled:false,invitationMessage:'',personalEmailInviteeIds:[],invitationChannels:['email','in_app']},notifyParticipants:true},expect.any(Object));expect(w.emitted('saved')).toHaveLength(1);w.unmount();
});
it('saves custom in-app attempts with individually selectable RSVP requests',async()=>{
 const w=await mountCenter();await label(w,'Customize each reminder attempt').find('input').setValue(true);await button(w,'Add reminder').trigger('click');const field=w.findAll('fieldset').at(-1);await field.findAll('input[type=checkbox]').find(input=>input.element.value==='email').setValue(false);await field.findAll('input[type=checkbox]').find(input=>input.element.value==='in_app').setValue(true);await label(w,'Request RSVP if still unanswered').find('input').setValue(false);await button(w,'Save meeting notifications').trigger('click');await flushPromises();expect(api.put.mock.calls[0][1].settings.notificationRules[0]).toMatchObject({channels:['in_app'],askConfirmation:false,offsetMinutes:60});w.unmount();
});
it('searches across meetings with agency-scoped recipient and channel filters',async()=>{
 const w=await mountCenter({meetingId:0});await w.find('input[type=search]').setValue('personal@example.test');await w.find('select').setValue('email');await w.find('form').trigger('submit');await flushPromises();expect(api.get).toHaveBeenLastCalledWith('/team-meetings/notification-history',expect.objectContaining({params:expect.objectContaining({agencyId:2,search:'personal@example.test',channel:'email',offset:0}),skipTeamMeetingAccess:true}));w.unmount();
});
it('clears a previous meeting’s drafts on a calendar context change',async()=>{
 const w=await mountCenter();await label(w,'Allow RSVP').find('input').setValue(false);await w.setProps({meetingId:8});await flushPromises();expect(label(w,'Allow RSVP').find('input').element.checked).toBe(true);expect(api.get.mock.calls.at(-1)[0]).toBe('/team-meetings/notification-center/team/8');w.unmount();
});
