import {mount,flushPromises} from '@vue/test-utils';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const api=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),patch:vi.fn()}));
vi.mock('axios',()=>({default:api}));
vi.mock('../../services/api',()=>({default:api}));
import Calendar from '../MobileCalendar.vue';
import {secureCommentState,setSecureCommentsScope} from '../../components/session-comments/sessionComments';
let w;
const choices={actions:[{id:'individual_session',label:'Book Session',compact:true},{id:'agency_meeting',label:'Schedule Meeting'}],agencyId:2,agencies:[{id:2,name:'Synthetic agency'}],services:[{id:9,serviceCode:'90837',name:'Psychotherapy',modality:'EITHER'}],clients:[{id:12,maskedName:'Fic* Cli*'}],locations:[{id:4,name:'Office',placeOfService:'11'}]};
const appointment={id:60,agencyId:2,providerUserId:7,tenantServiceId:9,sourceTimezone:'America/Denver',startAt:'2026-11-11T18:00:00Z',endAt:'2026-11-11T19:00:00Z',serviceLocationId:4,modality:'IN_PERSON',participants:[{role:'client',clientId:12}]};
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-11T11:00:00Z'));localStorage.clear();vi.resetAllMocks();api.get.mockImplementation(async url=>({data:(url.endsWith('/options')||url.endsWith('/actions'))?choices:url.includes('/schedule/appointments/')?{appointment}:{items:[]}}));api.post.mockResolvedValue({data:{ok:true}});api.patch.mockResolvedValue({data:{ok:true}});});
afterEach(()=>{w?.unmount();vi.useRealTimers();});
async function start(){w=mount(Calendar,{props:{apiBase:'/api/quick-view',sessionToken:'synthetic',agencyId:2,userId:7,timeZone:'America/Denver'},global:{stubs:{Teleport:true}}});await flushPromises();}
async function booking(){await w.get('.calendar-actions .primary').trigger('click');await flushPromises();await w.get('[data-schedule-action="individual_session"]').trigger('click');await flushPromises();const dialog=w.get('[role="dialog"]'),selects=dialog.findAll('select');await selects[1].setValue('9');await selects[2].setValue(['12']);await selects[3].setValue('4');await dialog.get('input[type="date"]').setValue('2026-11-11');return dialog;}
it('keeps the cached day visible while refreshing the schedule on return',async()=>{
 const event={id:'a',title:'Booked session',startAt:appointment.startAt,endAt:appointment.endAt};
 api.get.mockResolvedValueOnce({data:{items:[event]}});
 await start();
 expect(w.get('.modes button').attributes('aria-pressed')).toBe('true');
 expect(w.findAll('.hour')).toHaveLength(24);
 expect(w.get('.day-scroll').element.scrollTop).toBe(504);
 await w.setProps({visible:false});
 let finish;
 api.get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 await w.setProps({visible:true});
 expect(w.text()).toContain('Booked session');
 finish({data:{items:[{...event,title:'Updated session'}]}});
 await flushPromises();
 expect(w.text()).toContain('Updated session');
 expect(w.text()).not.toContain('Booked session');
});
it('opens authorized scheduling choices and submits the selected local time to the canonical adapter',async()=>{await start();const dialog=await booking();await dialog.get('form').trigger('submit');await flushPromises();expect(api.post).toHaveBeenCalledWith('/api/quick-view/schedule/appointments',expect.objectContaining({agencyId:2,tenantServiceId:9,serviceLocationId:4,startAt:'2026-11-11 07:00:00',endAt:'2026-11-11 08:00:00',timeZone:'America/Denver',participants:[{role:'client',clientId:12,receivesReminders:true}]}),expect.any(Object));expect(w.find('[role="dialog"]').exists()).toBe(false);});
it('keeps entries after a service warning and requires explicit acknowledgement before retrying',async()=>{await start();api.post.mockRejectedValueOnce({response:{status:409,data:{error:{code:'SAME_DAY_SERVICE_WARNING',message:'A same day service exists.'}}}});const dialog=await booking();await dialog.get('form').trigger('submit');await flushPromises();expect(w.get('[role="dialog"]').text()).toContain('A same day service exists.');expect(dialog.get('input[type="date"]').element.value).toBe('2026-11-11');expect(api.post).toHaveBeenCalledTimes(1);await dialog.get('form').trigger('submit');await flushPromises();expect(api.post.mock.calls[1][1].acknowledgeSameDayServices).toBe(true);});
it('dragging time opens review without creating or moving an appointment immediately',async()=>{await start();w.get('.day-grid').element.getBoundingClientRect=()=>({top:0});const grip=w.get('.range-grip');for(const [type,clientY] of [['pointerdown',540],['pointermove',612],['pointerup',612]]){const event=new Event(type,{bubbles:true});Object.defineProperties(event,{pointerId:{value:1},clientY:{value:clientY},button:{value:0}});grip.element.dispatchEvent(event);}await flushPromises();expect(w.get('[role="dialog"] input[type="time"]').element.value).toBe('07:30');expect(w.get('.schedule-action-chooser').exists()).toBe(true);expect(api.post).not.toHaveBeenCalled();expect(api.patch).not.toHaveBeenCalled();});
it('loads canonical appointment details for editing and preserves the source timezone',async()=>{api.get.mockImplementation(async url=>({data:(url.endsWith('/options')||url.endsWith('/actions'))?choices:url.includes('/schedule/appointments/')?{appointment}:{items:[{id:'a',appointmentId:60,agencyId:2,title:'Session',startAt:appointment.startAt,endAt:appointment.endAt}]}}));await start();await w.get('[aria-label="Edit Session"]').trigger('click');await flushPromises();const dialog=w.get('[role="dialog"]');expect(dialog.get('input[type="time"]').element.value).toBe('11:00');await dialog.get('form').trigger('submit');await flushPromises();expect(api.patch).toHaveBeenCalledWith('/api/quick-view/schedule/appointments/60',expect.objectContaining({timeZone:'America/Denver',startAt:'2026-11-11 11:00:00'}),expect.any(Object));});
it('reschedules a dragged card in the displayed timezone rather than shifting it into the appointment source zone',async()=>{
 api.get.mockImplementation(async url=>({data:(url.endsWith('/options')||url.endsWith('/actions'))?choices:url.includes('/schedule/appointments/')?{appointment:{...appointment,sourceTimezone:'America/Los_Angeles'}}:{items:[{id:'a',appointmentId:60,agencyId:2,title:'Session',startAt:appointment.startAt,endAt:appointment.endAt}]}}));
 await start();await w.get('.calendar-toolbar input[type="date"]').setValue('2026-11-11');await flushPromises();w.get('.day-grid').element.getBoundingClientRect=()=>({top:0});
 const grip=w.get('.event-grip');for(const[type,clientY]of[['pointerdown',720],['pointermove',792],['pointerup',792]]){const event=new Event(type,{bubbles:true});Object.defineProperties(event,{pointerId:{value:1},clientY:{value:clientY},button:{value:0}});grip.element.dispatchEvent(event);}await flushPromises();
 await w.get('[role="dialog"] form').trigger('submit');await flushPromises();expect(api.patch).toHaveBeenCalledWith('/api/quick-view/schedule/appointments/60',expect.objectContaining({startAt:'2026-11-11 11:00:00',timeZone:'America/Denver'}),expect.any(Object));
});
it('keeps session opening separate from comments and exposes the canonical unread indicator',async()=>{
 const item={id:'a',appointmentId:60,clientId:12,clinicalSessionId:77,agencyId:2,hasClient:true,clientMaskedName:'Fic* Cli*',startAt:appointment.startAt,endAt:appointment.endAt};
 setSecureCommentsScope('calendar-fixture',true);api.get.mockImplementation(async url=>({data:url.endsWith('/badges')?{appointments:[{appointmentId:60,clientId:12,count:1,unreadCount:1}]}:{items:[item]}}));
 await start();await w.get('.calendar-toolbar input[type="date"]').setValue('2026-11-11');await flushPromises();
 await w.get('.event-open').trigger('click');expect(w.emitted('open')[0][0]).toMatchObject({appointmentId:60,clinicalSessionId:77});expect(w.emitted('comments')).toBeUndefined();
 await w.get('[aria-label="Session comments for Fic* Cli*"]').trigger('click');expect(w.emitted('comments')[0][0]).toMatchObject({appointmentId:60,clientId:12});
 expect(w.get('.aw-comment-button--unread').attributes('aria-label')).toContain('1 unread');await w.get('.aw-comment-button--unread').trigger('click');expect(secureCommentState.selected).toEqual({appointmentId:60,clientId:12});setSecureCommentsScope('',false);
});

it('keeps user day scroll on a cached return and dismisses only the first-access hint on interaction',async()=>{await start();const scroll=w.get('.day-scroll');scroll.element.scrollTop=720;await scroll.trigger('touchstart');await scroll.trigger('scroll');expect(w.emitted('intro-dismiss')).toHaveLength(1);expect(w.get('[aria-label="Schedule display and actions"]').attributes('aria-expanded')).toBe('false');await w.setProps({visible:false,showIntro:false});await w.setProps({visible:true});await flushPromises();expect(w.get('.day-scroll').element.scrollTop).toBe(720);expect(w.find('.hint').exists()).toBe(false);});
it('returns to the current personal day when Today is pressed from Office',async()=>{await start();await w.get('[aria-pressed="false"]').trigger('click');await flushPromises();expect(w.find('.day-scroll').exists()).toBe(false);await w.vm.resetToday();await flushPromises();expect(w.find('.day-scroll').exists()).toBe(true);});
it('repositions a hidden mounted calendar after it becomes visible',async()=>{w=mount(Calendar,{props:{apiBase:'/api/quick-view',sessionToken:'synthetic',agencyId:2,userId:7,timeZone:'America/Denver',visible:false},global:{stubs:{Teleport:true}}});await flushPromises();expect(w.get('.day-scroll').element.scrollTop).toBe(0);await w.setProps({visible:true});await flushPromises();expect(w.get('.day-scroll').element.scrollTop).toBe(504);});

it('offers canonical scheduling types before loading clinical choices and preserves the selected local range',async()=>{await start();await w.get('.calendar-actions .primary').trigger('click');await flushPromises();expect(w.find('.schedule-action-chooser').exists()).toBe(true);expect(api.get.mock.calls.some(([url])=>url.endsWith('/options'))).toBe(false);await w.get('[role="dialog"] input[type="date"]').setValue('2026-11-12');const times=w.findAll('[role="dialog"] input[type="time"]');await times[0].setValue('05:15');await times[1].setValue('06:45');await w.get('[data-schedule-action="agency_meeting"]').trigger('click');expect(w.emitted('open-full')[0][0]).toEqual({kind:'schedule',agencyId:2,scheduleAction:'agency_meeting',scheduleDate:'2026-11-12',scheduleStart:'05:15',scheduleEnd:'06:45',scheduleTimeZone:'America/Denver'});expect(api.post).not.toHaveBeenCalled();});
it('positions the visible day at its earliest 5am event after a delayed response',async()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-11T11:00:00Z'));let resolve;api.get.mockImplementationOnce(()=>new Promise(done=>resolve=done));await start();const day=w.get('.calendar-toolbar input[type="date"]').element.value;resolve({data:{items:[{id:'early',startAt:day+'T12:00:00Z',endAt:day+'T13:00:00Z'}]}});await flushPromises();expect(w.get('.day-scroll').element.scrollTop).toBe(360);});
it('keeps controls outside both the day and office scrolling surfaces',async()=>{await start();const controls=w.get('.calendar-sticky');expect(controls.element.closest('.calendar-content')).toBe(null);expect(w.get('.day-scroll').element.closest('.calendar-content')).not.toBe(null);await w.get('.calendar-toolbar button[aria-pressed]').trigger('click');await flushPromises();expect(w.get('.calendar-content-office').exists()).toBe(true);expect(controls.element.closest('.calendar-content-office')).toBe(null);});

it('shows current time and rolls the current hour forward without overriding manual browsing',async()=>{vi.useFakeTimers({toFake:['Date','setInterval','clearInterval']});vi.setSystemTime(new Date('2026-11-11T18:59:45Z'));await start();expect(w.get('.day-scroll').element.scrollTop).toBe(792);expect(w.get('.current-time').attributes('aria-label')).toContain('11:59');await vi.advanceTimersByTimeAsync(30000);await flushPromises();expect(w.get('.day-scroll').element.scrollTop).toBe(864);const scroll=w.get('.day-scroll');await scroll.trigger('wheel');scroll.element.scrollTop=500;await scroll.trigger('scroll');await vi.advanceTimersByTimeAsync(3600000);expect(scroll.element.scrollTop).toBe(500);});

it('swipes across dates and keeps vertical scrolling and time grips independent', async () => {
  await start();
  const swipe = async (element, endX, endY) => {
    const makeTouch = (clientX, clientY) => ({ identifier: 1, clientX, clientY });
    await element.trigger('touchstart', { touches: [makeTouch(160, 90)] });
    await element.trigger('touchend', { touches: [], changedTouches: [makeTouch(endX, endY)] });
    await flushPromises();
  };
  const date = () => w.get('.calendar-toolbar input[type="date"]').element.value;
  expect(date()).toBe('2026-11-11');
  await swipe(w.get('.day-grid'), 65, 100);
  expect(date()).toBe('2026-11-12');
  await swipe(w.get('.day-grid'), 250, 100);
  expect(date()).toBe('2026-11-11');
  await swipe(w.get('.day-grid'), 145, 240);
  await swipe(w.get('.range-grip'), 65, 100);
  expect(date()).toBe('2026-11-11');
});

it('keeps a failed or malformed calendar distinct from a successful empty day and permits retry', async () => {
  api.get.mockResolvedValueOnce({data:'<html>unavailable</html>'});
  await start();
  await w.get('.modes button:last-child').trigger('click');
  expect(w.get('[role="alert"]').text()).toMatch(/schedule could not be loaded/i);
  expect(w.text()).not.toContain('Nothing scheduled');
  await w.get('[aria-label="Refresh schedule"]').trigger('click');
  await flushPromises();
  expect(w.find('[role="alert"]').exists()).toBe(false);
  expect(w.text()).toContain('Nothing scheduled');
});

it('keeps one bounded read in flight when reopening Today and ignores a superseded day', async () => {
  let complete;
  api.get.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
  await start();
  const calendarReads=()=>api.get.mock.calls.filter(([url])=>url.endsWith('/calendar/day'));
  await w.setProps({visible:false});
  await w.setProps({visible:true});
  expect(calendarReads()).toHaveLength(1);
  const options=calendarReads()[0][1];
  expect(options.timeout).toBeGreaterThan(0);
  await w.get('[aria-label="Next day"]').trigger('click');
  await flushPromises();
  expect(options.signal.aborted).toBe(true);
  complete({data:{items:[{id:'old',title:'Prior day',startAt:appointment.startAt,endAt:appointment.endAt}]}});
  await flushPromises();
  expect(w.text()).not.toContain('Prior day');
});

it('retains the last valid calendar day when the date control is cleared', async () => {
  await start();
  const input=w.get('[aria-label="Calendar date"]');
  const previous=input.element.value;
  await input.setValue('');
  await flushPromises();
  expect(input.element.value).toBe(previous);
});
