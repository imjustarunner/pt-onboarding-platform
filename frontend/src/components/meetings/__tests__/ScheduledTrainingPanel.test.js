// @vitest-environment jsdom
import {it,expect,vi,afterEach} from 'vitest';import {mount,flushPromises} from '@vue/test-utils';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),patch:vi.fn()}));
vi.mock('../../../services/api',()=>({default:m}));vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:4}})}));
import Panel from '../ScheduledTrainingPanel.vue';
import TrainingLog from '../../schedule/ScheduledTrainingLog.vue';
import {createRouter,createMemoryHistory} from 'vue-router';
afterEach(()=>{vi.clearAllMocks();});
const data=proctor=>({event:{id:7,title:'Crisis Training',videoAllowed:false,videoDefaultOn:false,muteAll:true},proctor,assets:[],participants:[{id:1,name:'Trainer',isHost:true},{id:4,name:'Student',is_required:1}],hands:[{user_id:4,status:proctor?'raised':'denied',name:'Student'}],approvedIds:[]});
it('offers private chat to the trainer after a denied hand without exposing proctor controls',async()=>{m.get.mockResolvedValue({data:data(false)});const w=mount(Panel,{props:{eventId:7,live:true}});await flushPromises();expect(w.text()).toContain('Please use private chat');expect(w.text()).not.toContain('Mute all attendees');await w.findAll('button').find(b=>b.text()==='Message Trainer').trigger('click');expect(w.emitted('private-chat')).toEqual([[1]]);w.unmount();});
it('allows proctors to approve a hand and revoke approvals by muting all',async()=>{m.get.mockResolvedValue({data:data(true)});const w=mount(Panel,{props:{eventId:7,live:true}});await flushPromises();await w.findAll('button').find(b=>b.text()==='Allow unmute').trigger('click');expect(m.post).toHaveBeenCalledWith('/team-meetings/7/training/hand',{action:'approve',userId:4});await w.findAll('button').find(b=>b.text()==='Mute all attendees').trigger('click');expect(m.patch).toHaveBeenCalledWith('/team-meetings/7/training',{muteAll:true},{skipGlobalLoading:true,timeout:10000});w.unmount();});
it('uses the authenticated invitation identity even if a different account is in the browser store',async()=>{
 const value=data(false);value.viewerUserId=8;value.hands=[{user_id:8,status:'approved'}];m.get.mockResolvedValue({data:value});
 const w=mount(Panel,{props:{eventId:7,live:true}});await flushPromises();expect(w.text()).toContain('Your request was approved');w.unmount();
});
it('shows the configured test reminder and requires a reason before mandatory training decline',async()=>{
 const value={...data(false),invited:true,reminderDescription:'Special schedule: 1 hour before.'};m.get.mockResolvedValue({data:value});m.post.mockResolvedValue({data:{ok:true}});
 const w=mount(Panel,{props:{eventId:7},global:{stubs:{MeetingAgendaPanel:true,MeetingGoalsActionsPanel:true}}});await flushPromises();
 expect(w.text()).toContain('Special schedule: 1 hour before.');expect(w.text()).not.toContain('24-hour reminder');
 await w.findAll('button').find(b=>b.text()==='Decline').trigger('click');const confirm=w.findAll('button').find(b=>b.text()==='Confirm decline');expect(confirm.element.disabled).toBe(true);
 await w.get('textarea').setValue('attended in the spring');await w.get('form').trigger('submit');await flushPromises();expect(m.post).toHaveBeenCalledWith('/team-meetings/7/training/rsvp',{response:'declined',reason:'attended in the spring'});w.unmount();
});
it('lets optional staff register from agency-visible training and dismiss without a reason',async()=>{
 const value={...data(false),invited:false,canRegister:true,viewerInvitation:{id:4,is_required:0,rsvp:'pending'}};m.get.mockResolvedValue({data:value});m.post.mockResolvedValue({data:{ok:true}});
 const w=mount(Panel,{props:{eventId:7},global:{stubs:{MeetingAgendaPanel:true,MeetingGoalsActionsPanel:true}}});await flushPromises();
 await w.findAll('button').find(b=>b.text()==='Decline and stop reminders').trigger('click');await flushPromises();
 expect(m.post).toHaveBeenCalledWith('/team-meetings/7/training/rsvp',{response:'declined',reason:''});expect(w.find('textarea').exists()).toBe(false);expect(w.emitted('rsvp-saved')).toHaveLength(1);w.unmount();
});
it('shows confirmed attendees to everyone and uses separate own response after a decline',async()=>{
 const value={...data(false),invited:true,viewerInvitation:{id:4,is_required:0,rsvp:'declined'},participants:[{id:1,name:'Trainer',isHost:true,rsvp:'pending'},{id:9,name:'Confirmed person',rsvp:'accepted'},{id:10,name:'Pending person',rsvp:'pending'}]};m.get.mockResolvedValue({data:value});
 const w=mount(Panel,{props:{eventId:7},global:{stubs:{MeetingAgendaPanel:true,MeetingGoalsActionsPanel:true}}});await flushPromises();
 expect(w.text()).toContain('Your response: Not attending');await w.findAll('button').find(b=>b.text()==='RSVP').trigger('click');expect(w.text()).toContain('Confirmed person');expect(w.text()).not.toContain('Pending person');w.unmount();
});

it('shows colored RSVP totals and authorized decline reasons in the event record',async()=>{
 const value={...data(true),invited:true,canSeeDeclined:true,participants:[{id:1,name:'Trainer',isHost:true,rsvp:'accepted'},{id:4,name:'Student',rsvp:'declined',rsvp_decline_reason:'Attended in spring'},{id:5,name:'Pending',rsvp:'pending'}]};m.get.mockResolvedValue({data:value});
 const w=mount(Panel,{props:{eventId:7},global:{stubs:{MeetingAgendaPanel:true,MeetingGoalsActionsPanel:true,MeetingAttendancePanel:true,MeetingNotesPanel:true}}});await flushPromises();
 expect(w.get('.training-response-summary .rsvp-status--declined').text()).toContain('1');await w.findAll('button').find(b=>b.text()==='RSVP').trigger('click');expect(w.text()).toContain('Attended in spring');expect(w.find('.rsvp-status--pending').exists()).toBe(true);w.unmount();
});

it('keeps the decline form and reason on a failed save, then displays the saved decline',async()=>{
 const value={...data(false),invited:true,viewerInvitation:{id:4,is_required:1,rsvp:'accepted'}};
 m.get.mockResolvedValue({data:value});m.post.mockRejectedValueOnce({response:{data:{error:{message:'Please try again'}}}});
 const w=mount(Panel,{props:{eventId:7},global:{stubs:{MeetingAgendaPanel:true,MeetingGoalsActionsPanel:true}}});await flushPromises();
 await w.findAll('button').find(b=>b.text()==='Decline').trigger('click');
 await w.get('textarea').setValue('  Already attended  ');await w.get('form').trigger('submit');await flushPromises();
 expect(w.get('textarea').element.value).toBe('  Already attended  ');expect(w.get('[role=alert]').text()).toBe('Please try again');expect(w.text()).toContain('Your response: Attending');
 m.post.mockResolvedValueOnce({data:{ok:true,response:'declined'}});
 m.get.mockResolvedValueOnce({data:{...value,viewerInvitation:{...value.viewerInvitation,rsvp:'declined',rsvp_decline_reason:'Already attended'}}});
 await w.get('form').trigger('submit');await flushPromises();
 expect(m.post).toHaveBeenLastCalledWith('/team-meetings/7/training/rsvp',{response:'declined',reason:'Already attended'});
 expect(w.find('form').exists()).toBe(false);expect(w.text()).toContain('Your response: Not attending');expect(w.text()).toContain('Reason: Already attended');
 await w.findAll('button').find(b=>b.text()==='Decline').trigger('click');expect(w.get('textarea').element.value).toBe('Already attended');
 await w.findAll('button').find(b=>b.text()==='Cancel').trigger('click');expect(w.text()).toContain('Your response: Not attending');w.unmount();
});
it('prevents a second RSVP while saving a decline',async()=>{
 const value={...data(false),invited:true};m.get.mockResolvedValue({data:value});let finish;m.post.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 const w=mount(Panel,{props:{eventId:7},global:{stubs:{MeetingAgendaPanel:true,MeetingGoalsActionsPanel:true}}});await flushPromises();
 await w.findAll('button').find(b=>b.text()==='Decline').trigger('click');await w.get('textarea').setValue('Unavailable');
 await w.get('form').trigger('submit');await w.get('form').trigger('submit');expect(m.post).toHaveBeenCalledTimes(1);expect(w.get('textarea').element.disabled).toBe(true);expect(w.text()).not.toContain('I’m attending');
 finish({data:{ok:true}});await flushPromises();w.unmount();
});

it('confirms camera permission without hiding the meeting while the follow-up refresh is slow',async()=>{
 const value=data(true);m.get.mockResolvedValueOnce({data:value});m.patch.mockResolvedValue({data:{ok:true}});
 const w=mount(Panel,{props:{eventId:7,live:true}});await flushPromises();
 let finish;m.get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 await w.get('input[type=checkbox]').setValue(true);await flushPromises();
 expect(m.patch).toHaveBeenCalledWith('/team-meetings/7/training',{videoAllowed:true},{skipGlobalLoading:true,timeout:10000});
 expect(w.emitted('state').at(-1)[0].event.videoAllowed).toBe(true);
 expect(w.get('input[type=checkbox]').element.checked).toBe(true);
 expect(w.get('input[type=checkbox]').element.disabled).toBe(true);
 finish({data:{...value,event:{...value.event,videoAllowed:true}}});await flushPromises();
 expect(w.get('input[type=checkbox]').element.disabled).toBe(false);w.unmount();
});

it('ignores an old poll that finishes after the trainer enables cameras',async()=>{
 const value=data(true);m.get.mockResolvedValueOnce({data:value});m.patch.mockResolvedValue({data:{ok:true}});
 const w=mount(Panel,{props:{eventId:7,live:true}});await flushPromises();
 let finishOld;m.get.mockImplementationOnce(()=>new Promise(resolve=>{finishOld=resolve;}));
 const pending=w.vm.load();await flushPromises();
 m.get.mockResolvedValueOnce({data:{...value,event:{...value.event,videoAllowed:true}}});
 await w.get('input[type=checkbox]').setValue(true);await flushPromises();
 const savedCount=w.emitted('state').length;
 finishOld({data:value});await pending;await flushPromises();
 expect(w.emitted('state').slice(savedCount).every(([state])=>state.event.videoAllowed)).toBe(true);
 expect(w.get('input[type=checkbox]').element.checked).toBe(true);w.unmount();
});

it('refreshes a quiet training at 30 seconds and a moderation signal immediately', async () => {
 vi.useFakeTimers();
 const value = data(false);
 m.get.mockResolvedValue({data:value});
 const panel = mount(Panel, {props:{eventId:7, live:true}});
 try {
   await flushPromises(); expect(m.get).toHaveBeenCalledTimes(1);
   await vi.advanceTimersByTimeAsync(20000); expect(m.get).toHaveBeenCalledTimes(1);
   await vi.advanceTimersByTimeAsync(10000); expect(m.get).toHaveBeenCalledTimes(2);
   const approved = {...value, approvedIds:[4]};
   m.get.mockResolvedValueOnce({data:approved});
   await panel.vm.reloadAfterChange();
   expect(panel.emitted('state').at(-1)[0].approvedIds).toEqual([4]);
 } finally { panel.unmount(); vi.useRealTimers(); }
});

const calendarDetail = () => ({
  ...data(false), invited:true, sessionUpcoming:true, canManageSchedule:true, canManageSessionRsvp:true,
  sessionRegistrationClosesAt:'2099-05-02T17:30:00Z',
  event:{id:7,providerId:2,title:'Training two',timeZone:'America/Denver',startAt:'2099-05-02T18:00:00Z',endAt:'2099-05-02T19:00:00Z',rsvpEnabled:true,notifyParticipants:false}
});
const button = (wrapper,label) => wrapper.findAll('button').find(b=>b.text()===label);
it('lets a staff member RSVP on the RSVP tab and enter the selected date from My Meetings',async()=>{
  const entries = [
    {id:7,title:'First session',start_at:'2099-05-01 18:00:00',canJoin:true},
    {id:42,title:'Second session',start_at:'2099-05-02 18:00:00',event_timezone:'Legacy zone',canJoin:false}
  ];
  const details = {...calendarDetail(),invited:false,canJoin:false,canRegisterForSession:true,canManageSchedule:false,canManageSessionRsvp:false};
  details.event = {...details.event,id:42,title:'Second session'};
  m.get.mockImplementation(async path=>{
    if(path==='/team-meetings/training-calendar') return {data:{events:entries}};
    if(path==='/team-meetings/training-logs') return {data:{logs:[]}};
    if(path==='/team-meetings/42/training') return {data:{...details}};
    throw new Error('Unexpected path '+path);
  });
  m.post.mockImplementationOnce(async()=>{
    details.canJoin=true;
    details.invited=true;
    details.viewerInvitation={id:4,rsvp:'accepted'};
    entries[1].canJoin=true;
    return {data:{ok:true}};
  });
  const router=createRouter({history:createMemoryHistory(),routes:[
    {path:'/',component:{template:'<div />'}},
    {path:'/join/team-meeting/:id',component:{template:'<div />'}}
  ]});
  await router.push('/');
  const list=mount(TrainingLog,{props:{agencyId:2,expanded:true},global:{plugins:[router]}});
  try {
    await flushPromises();
    const [first,second]=list.findAll('li');
    expect(first.get('a').attributes('href')).toBe('/join/team-meeting/7');
    expect(second.find('a').exists()).toBe(false);
    await second.get('button').trigger('click');
    await flushPromises();
    await button(second,'RSVP').trigger('click');
    expect(second.text()).toContain('to get the join link');
    expect(button(second,'I’m attending').isVisible()).toBe(true);
    await button(second,'I’m attending').trigger('click');
    await flushPromises();
    expect(m.post).toHaveBeenCalledWith('/team-meetings/42/training/rsvp',{response:'accepted',reason:'',scope:'single'});
    expect(second.text()).toContain('Your response: Attending');
    expect(second.findAll('a')).toHaveLength(1);
    const join=second.get('a');
    expect(join.text()).toBe('Join training');
    expect(join.attributes('href')).toBe('/join/team-meeting/42');
    await join.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.params.id).toBe('42');
  } finally { list.unmount(); }
});
it('shows room access independently of RSVP and keeps a second join link out of the lobby',async()=>{
  const value={...calendarDetail(),invited:false,canJoin:true};
  value.event.rsvpEnabled=false;
  m.get.mockResolvedValue({data:value});
  const panel=mount(Panel,{props:{eventId:7,sessionOnly:true,showJoin:true},global:{stubs:{RouterLink:true}}});
  try {
    await flushPromises();
    expect(panel.getComponent({name:'RouterLink'}).props('to')).toBe('/join/team-meeting/7');
    expect(button(panel,'I’m attending')).toBeUndefined();
    await panel.setProps({showJoin:false});
    expect(panel.findComponent({name:'RouterLink'}).exists()).toBe(false);
    await panel.setProps({showJoin:true});
    m.get.mockResolvedValue({data:{...value,canJoin:false,invited:true}});
    await panel.vm.reloadAfterChange();
    expect(panel.findComponent({name:'RouterLink'}).exists()).toBe(false);
  } finally { panel.unmount(); }
});
it('shows a loading state, recovers from a failed read, and keeps details visible with a legacy timezone',async()=>{
  let fail;
  m.get.mockImplementationOnce(()=>new Promise((_,reject)=>{fail=reject;}));
  const panel=mount(Panel,{props:{eventId:7,sessionOnly:true}});
  expect(panel.text()).toContain('Loading training details');
  await flushPromises();
  fail(Error('offline'));
  await flushPromises();
  const value=calendarDetail();
  value.event.timeZone='Old time zone';
  m.get.mockResolvedValueOnce({data:value});
  await button(panel,'Retry training details').trigger('click');
  await flushPromises();
  expect(panel.text()).toContain('Training two');
  expect(panel.text()).toContain('2099-05-02T18:00:00.000Z');
  expect(button(panel,'Edit this session')).toBeDefined();
  panel.unmount();
});
it('uses the displayed date and the trainer calendar for time edits and confirmed cancellation',async()=>{
  const value=calendarDetail();
  m.get.mockResolvedValue({data:value});
  m.patch.mockResolvedValue({data:{ok:true}});
  m.delete=vi.fn().mockResolvedValue({data:{cancelledCount:1}});
  const panel=mount(Panel,{props:{eventId:7,sessionOnly:true}});
  await flushPromises();
  await button(panel,'Edit this session').trigger('click');
  const [start,end]=panel.findAll('input[type=datetime-local]');
  expect(start.element.value).toBe('2099-05-02T12:00');
  await start.setValue('2099-05-03T13:00');
  await end.setValue('2099-05-03T14:00');
  await panel.get('form').trigger('submit');
  await flushPromises();
  expect(m.patch).toHaveBeenCalledWith('/users/2/schedule-events/7',{scope:'single',title:'Training two',timeZone:'America/Denver',startAt:'2099-05-03T19:00:00.000Z',endAt:'2099-05-03T20:00:00.000Z'});
  expect(panel.emitted('changed')).toHaveLength(1);
  await button(panel,'Cancel this session').trigger('click');
  expect(m.delete).not.toHaveBeenCalled();
  await panel.get('form textarea').setValue('Schedule changed');
  await panel.get('form').trigger('submit');
  await flushPromises();
  expect(m.delete).toHaveBeenCalledWith('/users/2/schedule-events/7',{params:{scope:'single',notifyParticipants:false},data:{cancelReason:'Schedule changed'}});
  expect(panel.emitted('cancelled')).toHaveLength(1);
  panel.unmount();
});
it('lets the organizer enable registration and an attendee RSVP to only the selected date',async()=>{
  const value=calendarDetail();
  value.event.rsvpEnabled=false;
  m.get.mockResolvedValue({data:value});
  const panel=mount(Panel,{props:{eventId:7,sessionOnly:true}});
  await flushPromises();
  expect(panel.text()).toContain('RSVP is turned off');
  await button(panel,'RSVP settings').trigger('click');
  await panel.get('form input[type=checkbox]').setValue(true);
  m.patch.mockImplementationOnce(async()=>{value.event.rsvpEnabled=true;return {data:{ok:true}};});
  await panel.get('form').trigger('submit');
  await flushPromises();
  expect(m.patch).toHaveBeenCalledWith('/team-meetings/7/training/registration',{rsvpEnabled:true,registrationClosesAt:'2099-05-02T17:30:00.000Z'});
  m.get.mockResolvedValue({data:{...value,canManageSessionRsvp:false,canManageSchedule:false}});
  m.post.mockResolvedValue({data:{ok:true}});
  await panel.vm.reloadAfterChange();
  expect(button(panel,'RSVP settings')).toBeUndefined();
  expect(button(panel,'Cancel this session')).toBeUndefined();
  expect(panel.text()).toContain('Your response applies to this session only.');
  await button(panel,'I’m attending').trigger('click');
  await flushPromises();
  expect(m.post).toHaveBeenCalledWith('/team-meetings/7/training/rsvp',{response:'accepted',reason:'',scope:'single'});
  panel.unmount();
});
