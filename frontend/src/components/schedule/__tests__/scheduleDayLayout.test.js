import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
const m = vi.hoisted(() => ({ get: vi.fn(), route: null, summary: {}, user: null }));
vi.mock('../../../services/api', () => ({ default: { get: m.get, put: vi.fn(), post: vi.fn() }, isApiRateLimited: () => false }));
vi.mock('vue-router', () => ({ useRoute: () => m.route, useRouter: () => ({ push: vi.fn(), replace: vi.fn(async()=>{}), resolve: () => ({ href: '/dashboard' }) }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: m.user || { id: 7, role: 'provider' }, isAuthenticated: true }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2, name: 'Test' }, agencies: [], userAgencies: [] }) }));
import Grid from '../ScheduleAvailabilityGrid.vue';
import { clearScheduleSummaryCache } from '../../../utils/scheduleSummaryCache.js';
let wrapper;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-13T18:00:00Z'));
  m.user=null;setActivePinia(createPinia()); localStorage.clear(); clearScheduleSummaryCache(); vi.clearAllMocks();
  m.route = reactive({ path: '/dashboard', params: {}, query: {} });
  m.summary = { providerId: 7, weekStart: '2026-10-12', scheduleEvents: [], scheduleAgencyIds: [2] };
  m.get.mockImplementation(async url => ({ data: url.includes('/schedule-summary') ? m.summary : {} }));
});
afterEach(() => { wrapper?.unmount(); clearScheduleSummaryCache(); vi.useRealTimers(); });
async function mount() {
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2, mode: 'self', weekStartYmd: '2026-10-12' }, global: { stubs: { Teleport: false, RouterLink: true, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' } } } });
  await flushPromises();
  const state = wrapper.vm.$.setupState;
  await state.load({ forceRefresh: true });
  await flushPromises();
  return state;
}
it('renders an all-day block once above the hourly grid, retaining its conflict/edit lookup', async () => {
  m.summary.scheduleEvents = [{ id: 71, kind: 'SCHEDULE_HOLD', agencyId: 2, title: 'Unavailable today', allDay: true, startDate: '2026-10-13', endDate: '2026-10-14' }];
  const state = await mount();
  expect(wrapper.findAll('.sched-all-day-item')).toHaveLength(1);
  expect(wrapper.find('.sched-all-day-item').text()).toBe('Unavailable today');
  expect(state.cellBlocks('Tuesday', 9).some(b => b.eventId === 71)).toBe(false);
  expect(state.scheduleEventsInCell('Tuesday', 9)).toHaveLength(1);
  expect(state.hours[0]).toBe(7);
  state.focusedDays = ['Tuesday']; state.scheduleSpanMode = 'agenda';
  await flushPromises();
  expect(state.agendaItems.filter(item => item.eventId === 71)).toHaveLength(1);
  expect(state.agendaItems.find(item => item.eventId === 71).timeLabel).toBe('All day');
});
it('expands for office reservations, supervision and recurring openings and exposes the 24-hour toggle', async () => {
  m.summary.officeEvents = [{ id: 8, startAt: '2026-10-13T05:00:00', endAt: '2026-10-13T06:00:00' }];
  m.summary.supervisionSessions = [{ id: 9, startAt: '2026-10-13T22:30:00', endAt: '2026-10-13T23:15:00' }];
  const state = await mount();
  expect(state.hours[0]).toBe(5); expect(state.hours.at(-1)).toBe(23);
  expect(state.gridStyle.gridTemplateColumns).toMatch(/^56px/);
  await wrapper.find('.sched-head-cell-corner .sched-hours-toggle').trigger('click');
  expect(state.hours).toHaveLength(24);
  await wrapper.find('.sched-head-cell-corner .sched-hours-toggle').trigger('click');
  expect(state.hours[0]).toBe(5);
});
it('opens the chooser at the selected quarter and keeps a one-hour duration', async () => {
  const state = await mount();
  state.onScheduleCellPlusClick('Tuesday', 7, null, 45);
  await flushPromises();
  expect(state.showRequestModal).toBe(true);
  expect(state.modalStartHour).toBe(7); expect(state.modalStartMinute).toBe(45);
  expect(state.modalEndHour).toBe(8); expect(state.modalEndMinute).toBe(45);
});
it('opens the dedicated day cancellation dialog from the day header', async () => {
  const state = await mount();
  const button = wrapper.findAll('.sched-day-cancel').find(button => button.attributes('aria-label')?.includes('Tuesday'));
  await button.trigger('click');
  expect(state.cancelDayDate).toBe('2026-10-13');
  const dialog = wrapper.findComponent({ name: 'DayCancellationDialog' });
  expect(dialog.props()).toMatchObject({ providerId: 7, agencyId: 2, date: '2026-10-13' });
});
it('loads internal alert badges separately and clears them when switching providers', async () => {
  const get = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => url === '/appointments/staff-alerts'
    ? { data: { alerts: [{ appointmentId: 91, providerScheduleEventId: 72, officeEventId: 83, text: 'Prepare intake forms' }] } }
    : get(url, options));
  const state = await mount();
  expect(state.staffAlertForBlock({ kind: 'sevt', eventId: 72 })).toBe('Prepare intake forms');
  expect(state.staffAlertForBlock({ kind: 'ob', isOfficeBlock: true, eventId: 83 })).toBe('Open appointment for staff reminder');
  state.clientNameDisplay='full';expect(state.staffAlertForBlock({kind:'ob',isOfficeBlock:true,eventId:83})).toBe('Prepare intake forms');
  expect(m.get).toHaveBeenCalledWith('/appointments/staff-alerts', expect.objectContaining({ params: expect.objectContaining({ providerId: 7, agencyId: 2 }) }));
  m.get.mockImplementation((url, options) => url === '/appointments/staff-alerts' ? new Promise(() => {}) : get(url, options));
  await wrapper.setProps({ userId: 8 });
  expect(state.staffAlertForBlock({ kind: 'sevt', eventId: 72 })).toBe('');
});

it('keeps inherited school access out of personal appointment alert and waitlist requests', async () => {
  const tenants=[{id:2,name:'Practice',organization_type:'agency'},{id:377,name:'Other practice',organization_type:'agency'}];
  const schools=Array.from({length:300},(_,i)=>({id:1000+i,name:`School ${i}`,organization_type:'school'}));
  const get=m.get.getMockImplementation();
  m.get.mockImplementation(async(url,options)=>url==='/users/me/agencies'?{data:[...tenants,...schools]}:get(url,options));
  m.summary.scheduleAgencyIds=[2,377];
  const state=await mount();
  expect(state.effectiveAgencyIds).toEqual([2,377]);
  await wrapper.setProps({compactPageChrome:true});
  const waitlist=wrapper.findComponent({name:'ProviderEnrollmentWaitlist'});
  expect(waitlist.props('agencyIds')).toEqual([2,377]);
  expect(m.get.mock.calls.filter(([url])=>url==='/appointments/staff-alerts').length).toBeLessThanOrEqual(2);
  expect(m.get.mock.calls.filter(([url])=>/^\/agencies\//.test(url))).toHaveLength(0);
});

it('coalesces alerts when cached summaries are reapplied and refreshes after an alert edit', async () => {
  const state=await mount();
  for(let i=0;i<15;i++){await state.load();await flushPromises();}
  expect(m.get.mock.calls.filter(([url])=>url==='/appointments/staff-alerts')).toHaveLength(1);
  window.dispatchEvent(new Event('appointment-staff-alert-changed'));await flushPromises();
  expect(m.get.mock.calls.filter(([url])=>url==='/appointments/staff-alerts')).toHaveLength(2);
});

it('does not overlap pending alert requests or let an old provider overwrite the new provider', async () => {
  let finish;
  const get=m.get.getMockImplementation();
  m.get.mockImplementation((url,options)=>url==='/appointments/staff-alerts'&&options.params.providerId===7
    ?new Promise(resolve=>{finish=resolve}):get(url,options));
  const state=await mount();
  for(let i=0;i<5;i++){await state.load();await flushPromises();}
  expect(m.get.mock.calls.filter(([url])=>url==='/appointments/staff-alerts')).toHaveLength(1);
  await wrapper.setProps({userId:8});await flushPromises();
  finish({data:{alerts:[{appointmentId:91,text:'Other provider'}]}});await flushPromises();
  expect(state.staffAlertForBlock({appointmentId:91})).toBe('');
});

it('reuses cell projections on hover and clock ticks but updates them after schedule changes', async () => {
  m.summary.scheduleEvents=[{id:71,kind:'SCHEDULE_HOLD',agencyId:2,title:'Original',startAt:'2026-10-13T15:00:00Z',endAt:'2026-10-13T16:00:00Z'}];
  const state=await mount();
  const hour=state.parseGridEventDate(m.summary.scheduleEvents[0].startAt).getHours();
  const before=state.cellBlocks('Tuesday',hour);
  expect(before.some(b=>b.eventId===71)).toBe(true);
  state.hoveredBlockKey='hover-test';state.joinPromptNowMs+=15000;await flushPromises();
  expect(state.cellBlocks('Tuesday',hour)).toBe(before);
  state.rawSummary.scheduleEvents[0].title='Changed';await flushPromises();
  expect(state.cellBlocks('Tuesday',hour)).not.toBe(before);
  expect(state.cellBlocks('Tuesday',hour).some(b=>b.title.includes('Changed'))).toBe(true);
  state.rawSummary.scheduleEvents=[];await flushPromises();
  expect(state.cellBlocks('Tuesday',hour).some(b=>b.eventId===71)).toBe(false);
});

it('always renders a compact all-day lane and opens the five-day updater from colored school icons', async () => {
  const get = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => url.endsWith('/school-weekdays') ? { data: { eligible: true, days: ['Monday','Tuesday','Wednesday','Thursday','Friday'].map((day,i) => ({ day, status: i === 0 ? 'assigned' : i === 1 ? 'unavailable' : 'available', available: i !== 1, schools: i === 0 ? [{schoolName:'Cedar'}] : [] })) } } : get(url, options));
  await mount();
  expect(wrapper.find('.sched-all-day-label').text()).toBe('All Day');
  expect(wrapper.findAll('.school-weekday-icon--assigned')).toHaveLength(1);
  expect(wrapper.findAll('.school-weekday-icon--unavailable')).toHaveLength(1);
  expect(wrapper.findAll('.school-weekday-icon--available')).toHaveLength(3);
  await wrapper.find('.school-weekday-icon--unavailable').trigger('click');
  expect(wrapper.findComponent({ name: 'SchoolWeekdayEditor' }).props()).toMatchObject({ providerId: 7, agencyId: 2 });
});
it('opens a pending pushed school-availability request for the provider', async () => {
  const get = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => url.endsWith('/school-weekdays') ? { data: { eligible: true, pending: true, requestedAt: '2026-10-13T18:00:00Z', days: [] } } : get(url, options));
  await mount(); expect(wrapper.findComponent({ name: 'SchoolWeekdayEditor' }).exists()).toBe(true);
});

it.each(['agency_meeting','personal_event','schedule_hold','portal_intake','office_request_only','supervision','huddle'])('opens the canonical %s editor from a mobile selection without losing an early range',async action=>{m.user={id:7,role:action==='huddle'?'provider_plus':'provider',has_supervisor_privileges:action==='supervision'};const state=await mount();state.officeLocations=[{id:1,name:'Synthetic office',timezone:'America/Denver'}];Object.assign(m.route.query,{scheduleAction:action,scheduleAgencyId:'2',scheduleDate:'2026-12-02',scheduleStart:'05:15',scheduleEnd:'06:45',scheduleTimeZone:'America/New_York'});await vi.waitFor(async()=>{await flushPromises();expect(state.showRequestModal).toBe(true);expect(state.requestType).toBe(action);expect(state.modalStartMinute).toBe(15);expect(state.modalEndMinute).toBe(45);},{timeout:2500,interval:10});expect(state.showRequestModal).toBe(true);expect(state.modalError).toBe('');expect(state.requestType).toBe(action);expect(state.editorDateYmd).toBe('2026-12-02');expect(state.modalStartHour).toBe(5);expect(state.modalStartMinute).toBe(15);expect(state.modalEndHour).toBe(6);expect(state.modalEndMinute).toBe(45);expect(state.bookingTimezoneIana).toBe('America/New_York');expect(state.selectedActionAgencyId).toBe(2);state.showRequestModal=false;await flushPromises();expect(state.bookingTimezoneIana).toBe('America/Denver');});
it('does not force an unavailable supervision editor for an ordinary provider',async()=>{const state=await mount();state.officeLocations=[{id:1,timezone:'America/Denver'}];Object.assign(m.route.query,{scheduleAction:'supervision',scheduleAgencyId:'2',scheduleDate:'2026-12-02',scheduleStart:'05:15',scheduleEnd:'06:45',scheduleTimeZone:'America/Denver'});await vi.waitFor(async()=>{await flushPromises();expect(state.modalError).toContain('unavailable for your current account');},{timeout:2500,interval:10});expect(state.requestType).toBe('');expect(state.modalError).toContain('unavailable for your current account');});

it('waits for delayed canonical office context before asserting the mobile booking editor is ready',async()=>{
 const state=await mount();
 state.officeLocations=[{id:1,name:'Synthetic office',timezone:'America/Denver'}];
 state.selectedOfficeLocationId=1;
 await flushPromises();
 // Deliberately hold a real awaited prerequisite rather than depending on how
 // quickly this runner resolves lazy imports, HTTP mocks and Vue rendering.
 let releaseOffice,officeStarted=false;
 const officeReady=new Promise(resolve=>releaseOffice=resolve),get=m.get.getMockImplementation();
 m.get.mockImplementation((url,options)=>{if(url==='/offices/1'){officeStarted=true;return officeReady;}return get(url,options);});
 Object.assign(m.route.query,{scheduleAction:'portal_intake',scheduleAgencyId:'2',scheduleDate:'2026-12-02',scheduleStart:'05:15',scheduleEnd:'06:45',scheduleTimeZone:'America/New_York'});
 try{
  await vi.waitFor(()=>expect(officeStarted).toBe(true),{timeout:2500,interval:10});
  expect(state.showRequestModal).toBe(false);
  releaseOffice({data:{agencies:[{id:2}]}});
  await vi.waitFor(async()=>{await flushPromises();expect(state.showRequestModal).toBe(true);expect(state.requestType).toBe('portal_intake');expect(state.modalStartMinute).toBe(15);expect(state.modalEndMinute).toBe(45);},{timeout:2500,interval:10});
  expect(state.editorDateYmd).toBe('2026-12-02');
  expect(state.bookingTimezoneIana).toBe('America/New_York');
  expect(state.modalError).toBe('');
 }finally{releaseOffice({data:{agencies:[{id:2}]}});}
});

it('renders the booking dialog at the document level above the application navigation',async()=>{
  const state=await mount();state.onScheduleCellPlusClick('Tuesday',11,null,0);await flushPromises();
  const dialog=document.querySelector('[data-schedule-ui="v2"]');expect(dialog).not.toBeNull();expect(dialog.parentElement).toBe(document.body);
});

it('keeps reference codes off calendar cards and copies them from the opened details',async()=>{
 m.summary.scheduleEvents=[{id:71,kind:'PERSONAL_EVENT',clientId:5,agencyId:2,title:'Demo session',appointmentId:91,appointmentReference:'S0123456789ABCDEFABCD',scheduleReference:'MABCDEF0123456789ABCD',startAt:'2026-10-13T15:00:00Z',endAt:'2026-10-13T16:00:00Z'}];
 const writeText=vi.fn(async()=>{});Object.defineProperty(navigator,'clipboard',{value:{writeText},configurable:true});await mount();
 expect(wrapper.find('.cell-record-reference').exists()).toBe(false);expect(wrapper.text()).not.toContain('S0123456789ABCDEFABCD');
 await wrapper.find('.cell-block-sevt').trigger('click');await flushPromises();
 const control=document.querySelector('.schedule-record-footer button');expect(control?.textContent).toBe('S0123456789ABCDEFABCD');control.click();await flushPromises();expect(writeText).toHaveBeenCalledWith('S0123456789ABCDEFABCD');
});
it('does not require an invisible clinical code for tutoring and shows the actual format quote',async()=>{
 m.user={id:7,role:'provider',workspaceServiceContext:{agencyId:2,canTutor:true,canChildcare:true,canClinical:false,learningOnly:true}};
 const svc={id:320,businessType:'tutoring',serviceCode:'TUTORING',defaultDurationMinutes:60,quotes:{TELEHEALTH:{amountCents:5000,rateCents:5000,rateUnit:'hour'},IN_PERSON:{amountCents:5500,rateCents:5500,rateUnit:'hour'}}};
 m.get.mockImplementation(async url=>({data:url.includes('/schedule-summary')?m.summary:url.includes('booking-options')?{services:[svc]}:{}}));
 // Set the editable start too: modalHour alone leaves that clock at 7.
 const state=await mount();state.requestType='individual_session';state.editorPracticeCategory='tutoring';await state.loadEditorTenantServices();state.editorTenantServiceId=320;state.editorModality='TELEHEALTH';state.modalHour=10;state.modalStartHour=10;state.modalEndHour=11;
 await flushPromises();expect(state.editorIsLearning).toBe(true);expect(state.bookingClassificationInvalidReason).toBe('');expect(state.modalSessionDurationMinutes).toBe(60);expect(state.editorTutoringQuote.amountCents).toBe(5000);
 state.editorModality='IN_PERSON';await flushPromises();expect(state.editorTutoringQuote.amountCents).toBe(5500);
 state.onEditorEndTime('10:45');await flushPromises();expect(state.modalSessionDurationMinutes).toBe(45);expect(state.editorTutoringQuote.amountCents).toBe(4125);
});
it('discards a late counseling roster when a mixed provider switches to tutoring',async()=>{
 m.user={id:7,role:'provider',workspaceServiceContext:{agencyId:2,canTutor:true,canClinical:true,canChildcare:true,learningOnly:false}};
 const state=await mount();state.requestType='individual_session';state.editorPracticeCategory='mental_health';await flushPromises();let finish;
 m.get.mockImplementation(async(url,options)=>url.includes('virtual-session-clients')?(options?.params?.serviceType==='tutoring'?{data:{clients:[{id:2545,displayName:'Parker QA'}],guardians:[]}}:new Promise(r=>finish=r)):{data:{}});
 const old=state.loadVirtualSessionClients();state.editorPracticeCategory='tutoring';await state.loadVirtualSessionClients();finish({data:{clients:[{id:999,displayName:'Other counseling profile'}],guardians:[]}});await old;await flushPromises();expect(state.virtualSessionClients.map(c=>c.id)).toEqual([2545]);
});

it('labels legacy openings explicitly and filters service hours while keeping busy appointments visible',async()=>{
 m.user={id:7,role:'provider',workspaceServiceContext:{agencyId:2,canTutor:true,canClinical:true,learningOnly:false}};
 m.summary.virtualWorkingHours=[{id:1,agencyId:2,dayOfWeek:'Tuesday',startTime:'10:00',endTime:'11:00',sessionType:'BOTH',frequency:'WEEKLY',serviceType:'tutoring'},{id:2,agencyId:2,dayOfWeek:'Tuesday',startTime:'11:00',endTime:'12:00',sessionType:'BOTH',frequency:'ONCE',startDate:'2026-10-13'}];
 m.summary.scheduleEvents=[{id:91,agencyId:2,kind:'PERSONAL_EVENT',title:'Existing counseling booking',appointmentId:90,startAt:'2026-10-13T19:00:00Z',endAt:'2026-10-13T20:00:00Z'}];
 const state=await mount();expect(state.cellBlocks('Tuesday',10).some(b=>b.shortLabel?.includes('Tutoring'))).toBe(true);expect(state.cellBlocks('Tuesday',11).some(b=>b.shortLabel?.includes('Unclassified'))).toBe(true);
 state.openingServiceFilter='tutoring';await flushPromises();expect(state.cellBlocks('Tuesday',11).some(b=>b.kind==='portal')).toBe(false);expect(state.scheduleEventsInCell('Tuesday',13)).toHaveLength(1);
});

it('retains a saved recurring opening end date when reopening it for ordinary editing',async()=>{
 const state=await mount();await state.openSlotActionModal({dayName:'Tuesday',hour:10,dateYmd:'2026-10-13',initialRequestType:'portal_intake',sourceOpenSlot:{virtualHoursId:18,agencyId:2,startAt:'2026-10-13T10:00:00',startTime:'10:00',endTime:'11:00',serviceType:'tutoring',frequency:'WEEKLY',startDate:'2026-10-13',endDate:'2026-12-15'}});await flushPromises();expect(state.editorRecurrenceUntilDate).toBe('2026-12-15');expect(state.editorRecurrenceEndMode).toBe('until');
});
