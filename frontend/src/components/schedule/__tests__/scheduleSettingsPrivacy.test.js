import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { h, reactive } from 'vue';
const m = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), route: null, summary: {}, prefs: {}, role: 'admin' }));
vi.mock('../../../services/api', () => ({ default: { get: m.get, put: m.put, post: vi.fn() }, isApiRateLimited: () => false }));
vi.mock('vue-router', () => ({ useRoute: () => m.route, useRouter: () => ({ push: vi.fn(), replace: vi.fn(), resolve: () => ({ href: '/dashboard' }) }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 7, role: m.role }, isAuthenticated: true }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2, name: 'Practice' }, agencies: [{ id: 2, name: 'Practice' }, { id: 3, name: 'Other practice' }], userAgencies: [], hydrateAgencyById: vi.fn() }) }));
import Grid from '../ScheduleAvailabilityGrid.vue';
import Hub from '../../dashboard/ScheduleHubPanel.vue';
import { clearScheduleSummaryCache } from '../../../utils/scheduleSummaryCache.js';
let wrapper;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-10T18:00:00Z'));
  setActivePinia(createPinia()); localStorage.clear(); clearScheduleSummaryCache(); vi.clearAllMocks();
  m.role = 'admin';
  m.route = reactive({ path: '/dashboard', params: {}, query: {} });
  m.prefs = { schedule_display_prefs: { schedulePaletteVersion: 2, clientNameDisplay: 'full', unrelatedPreference: 'keep' } };
  m.summary = { providerId: 7, weekStart: '2026-11-09', scheduleEvents: [], scheduleAgencyIds: [2] };
  m.get.mockImplementation(async url => ({ data: url.includes('/schedule-summary') ? m.summary : url.endsWith('/schedule-display-preferences') ? {...m.prefs,subject:{id:Number(url.split('/')[2]),firstName:'Calendar',lastName:'Owner'}} : url.endsWith('/preferences') ? m.prefs : {} }));
  m.put.mockResolvedValue({ data: {} });
});
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; clearScheduleSummaryCache(); vi.useRealTimers(); });
const props = { userId: 7, agencyId: 2, mode: 'self', weekStartYmd: '2026-11-09', compactPageChrome: true };
const stubs = { Teleport: false, RouterLink: true, UserAvatar:false, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' } };
async function mountGrid(overrides = {}) {
  wrapper = shallowMount(Grid, { props: { ...props, ...overrides }, global: { stubs }, attachTo: document.body });
  await flushPromises();
  await wrapper.vm.$.setupState.load({ forceRefresh: true }); await flushPromises();
  return wrapper.vm.$.setupState;
}
it('puts organization beside View as and reveals the former header tools with Settings', async () => {
  wrapper = shallowMount(Hub, {
    props: { metaOnlyHeader: true }, attachTo: document.body,
    slots: { 'header-controls': '<span class="view-as-fixture">View as</span>', 'header-actions': '<button class="tasks-fixture">Tasks</button>', default: () => h(Grid, props) },
    global: { stubs: { ...stubs, ScheduleAvailabilityGrid: false } }
  });
  await flushPromises();
  const grid = wrapper.findComponent(Grid);
  await grid.vm.$.setupState.load({ forceRefresh: true }); await flushPromises();
  expect(wrapper.get('.sched-hub__utility-row').find('[aria-label="Schedule organization"]').exists()).toBe(true);
  expect(wrapper.find('.sched-hub__more').exists()).toBe(false);
  expect(wrapper.get('[data-testid="my-schedule-calendar-settings"]').element.open).toBe(false);
  const button = grid.findAll('button').find(b => b.text() === 'Settings▾');
  expect(button).toBeTruthy(); await button.trigger('click');
  const settings = wrapper.get('[data-testid="my-schedule-calendar-settings"]');
  expect(settings.element.open).toBe(true);
  expect(settings.find('.tasks-fixture').exists()).toBe(true);
  expect(settings.get('[data-testid="schedule-client-name-display"]').isVisible()).toBe(false);
  expect(settings.get('.tasks-fixture').isVisible()).toBe(false);
  const privacy = settings.findAll('[role="tab"]').find(tab => tab.text() === 'Privacy');
  await privacy.trigger('click');
  expect(settings.get('[data-testid="schedule-client-name-display"]').isVisible()).toBe(true);
  expect(settings.get('[aria-label="Time format"]').isVisible()).toBe(false);
  await settings.findAll('[role="tab"]').find(tab => tab.text() === 'More').trigger('click');
  expect(settings.get('.tasks-fixture').isVisible()).toBe(true);
  expect(settings.find('.sched-organization-list').isVisible()).toBe(false);
  await button.trigger('click'); expect(settings.element.open).toBe(false);
});
it('applies hide, initials and full names to timed, untimed, all-day, day and agenda cards', async () => {
  m.summary.scheduleEvents = [
    { id: 71, kind: 'PERSONAL_EVENT', clientId: 42, clientName: 'Jane Doe', agencyId: 2, title: 'Jane Doe visit', startAt: '2026-11-10T16:00:00Z', endAt: '2026-11-10T17:00:00Z', description: 'Client ID: 42 · Ask Jane Doe' },
    { id: 72, kind: 'PERSONAL_EVENT', clientId: 43, clientName: 'Alex Doe', agencyId: 2, title: 'Alex Doe visit', allDay: true, startDate: '2026-11-10', endDate: '2026-11-11' }
  ];
  m.summary.schoolSoftSessions = [{ agencyId: 2, providerId: 7, schoolId: 20, schoolName: 'North', date: '2026-11-10', clientId: 44, clientName: 'Jamie Doe', canceled: false }];
  const state = await mountGrid();
  state.toggleCalendarSettings(); await flushPromises();
  const select = wrapper.get('[data-testid="schedule-client-name-display"]');
  await select.setValue('hidden'); await flushPromises();
  expect(wrapper.get('.sched-grid-wrap').html()).not.toMatch(/Jane|Alex|Jamie|Doe/);
  state.setScheduleSpanMode('day'); state.focusedDays = ['Tuesday']; await flushPromises();
  expect(wrapper.get('.sched-grid-wrap').html()).not.toMatch(/Jane|Alex|Jamie|Doe/);
  state.setScheduleSpanMode('agenda'); await flushPromises();
  expect(state.agendaItems.filter(item => item.isClientSession).length).toBe(3);
  expect(wrapper.get('.sched-agenda').html()).not.toMatch(/Jane|Alex|Jamie|Doe/);
  await select.setValue('initials'); await flushPromises();
  expect(wrapper.get('.sched-agenda').text()).toContain('JD');
  expect(wrapper.get('.sched-agenda').text()).toContain('AD');
  expect(wrapper.get('.sched-agenda').html()).not.toMatch(/Jane|Alex|Jamie|Doe/);
  await select.setValue('full'); await flushPromises();
  expect(wrapper.get('.sched-agenda').text()).toContain('Jane Doe');
  expect(state.summary.scheduleEvents[0].clientName).toBe('Jane Doe');
});
it('saves and restores the viewer’s name preference while viewing someone else', async () => {
  m.role = 'provider';
  m.prefs.schedule_display_prefs.clientNameDisplay = 'initials';
  const state = await mountGrid({ userId: 8, mode: 'admin' });
  expect(state.clientNameDisplay).toBe('initials');
  await wrapper.get('[data-testid="schedule-client-name-display"]').setValue('hidden'); await flushPromises();
  expect(JSON.parse(localStorage.getItem('schedule.displayPrefs.v1:7')).clientNameDisplay).toBe('hidden');
  expect(m.put).toHaveBeenCalledWith('/users/7/preferences', { schedule_display_prefs: expect.objectContaining({ clientNameDisplay: 'hidden', unrelatedPreference: 'keep' }) }, expect.anything());
  expect(m.put.mock.calls.some(([url]) => url === '/users/8/preferences')).toBe(false);
});
it('keeps the latest saved choice when preference requests finish slowly', async () => {
  const state = await mountGrid({ userId: 8, mode: 'admin' });
  m.put.mockClear();
  let finishFirst;
  m.put.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
  state.clientNameDisplay = 'initials'; const first = state.saveClientNameDisplay(); await flushPromises();
  state.clientNameDisplay = 'hidden'; const last = state.saveClientNameDisplay(); await flushPromises();
  expect(m.put).toHaveBeenCalledTimes(1);
  finishFirst({ data: {} }); await first; await last;
  expect(m.put.mock.calls.at(-1)[1].schedule_display_prefs.clientNameDisplay).toBe('hidden');
});
it('keeps closures from every loaded organization, deduplicates districts, and filters the all-day row', async () => {
  const get = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => {
    if (!url.includes('/schedule-summary')) return get(url, options);
    const agencyId = Number(options.params.agencyId);
    return { data: { ...m.summary, agencyId, scheduleAgencyIds: [2, 3], schoolDayClosures: [
      { agencyId, schoolOrgId: agencyId * 10, eventId: agencyId, scope: 'district', districtName: `District ${agencyId}`, date: '2026-11-10', kind: 'no_school', fullDay: true },
      { agencyId, schoolOrgId: agencyId * 10 + 1, eventId: agencyId, scope: 'district', districtName: `District ${agencyId}`, date: '2026-11-10', kind: 'no_school', fullDay: true }
    ] } };
  });
  const state = await mountGrid({ userId: 8, mode: 'admin', agencyIds: [2, 3] });
  expect(state.allDayBlocksForDay('Tuesday').filter(b => b.kind === 'school-closure')).toHaveLength(2);
  expect(wrapper.findAll('.sched-all-day-item--closure')).toHaveLength(2);
  const select = wrapper.get('[aria-label="Schedule organization"]');
  await select.setValue('3'); await flushPromises();
  expect(wrapper.findAll('.sched-all-day-item--closure')).toHaveLength(1);
  expect(wrapper.get('.sched-all-day-item--closure').text()).toContain('District 3');
  await wrapper.get('.sched-all-day-item--closure').trigger('click');
  expect(state.schoolRailDetail.schoolClosure.districtName).toBe('District 3');
  await state.load({ forceRefresh: true });
  await select.setValue('0'); await state.load(); await flushPromises();
  expect(wrapper.findAll('.sched-all-day-item--closure')).toHaveLength(2);
});

it('notifies the people picker when the calendar switches between a single organization and All organizations',async()=>{
 const state=await mountGrid();
 state.activeScheduleAgencyIds=[2];await flushPromises();
 expect(wrapper.emitted('schedule-organizations').at(-1)).toEqual([[2]]);
 state.activeScheduleAgencyIds=[2,3];await flushPromises();
 expect(wrapper.emitted('schedule-organizations').at(-1)).toEqual([[2,3]]);
});

it('saves the single-color switch and chosen color while keeping individual custom colors available',async()=>{
 const state=await mountGrid();m.put.mockClear();
 state.scheduleColors={...state.scheduleColors,school:'#abcdef',office_assigned:'#123456'};
 const button=wrapper.findAll('button[role="switch"]').find(b=>b.text()==='turn off the color');
 expect(button).toBeTruthy();await button.trigger('click');await flushPromises();
 expect(button.attributes('aria-checked')).toBe('true');
 await wrapper.get('input[aria-label="Calendar color"]').setValue('#223344');await flushPromises();
 const saved=m.put.mock.calls.at(-1)[1];
 expect(saved).toMatchObject({schedule_display_prefs:{singleColorEnabled:true,singleColor:'#223344'},schedule_color_overrides:{school:'#abcdef',office_assigned:'#123456'}});
 expect(new Set(Object.values(state.displayScheduleColors))).toEqual(new Set(['#223344']));
 await button.trigger('click');await flushPromises();
 expect(button.attributes('aria-checked')).toBe('false');
 expect(state.displayScheduleColors.school).toBe('#abcdef');expect(state.displayScheduleColors.office_assigned).toBe('#123456');
});
const subject={id:8,firstName:'Calendar',lastName:'Owner',profilePhotoUrl:'/uploads/test-owner.jpg'};
const targetPrefs={subject,schedule_display_prefs:{singleColorEnabled:true,singleColor:'#123456',schedulePaletteVersion:2,scheduleDefaultsVersion:1,rowHeightMode:'compact',hideWeekend:false,showMyRooms:false,scheduleSideBySide:false,layoutDefaultsVersion:2},schedule_color_overrides:{school:'#654321'}};
function mockAssistedCalendar(){
 m.prefs.schedule_display_prefs={...m.prefs.schedule_display_prefs,scheduleDefaultsVersion:1,rowHeightMode:'xl'};
 m.summary={...m.summary,providerId:8,scheduleSubject:subject};
 const get=m.get.getMockImplementation();
 m.get.mockImplementation((url,options)=>url.endsWith('/schedule-display-preferences')?Promise.resolve({data:{...targetPrefs,subject:{...subject,id:Number(url.split('/')[2])}}}):get(url,options));
}
it.each(['support','admin','clinical_practice_assistant','super_admin','superadmin'])('makes Settings edit the selected calendar automatically for %s and restores the viewer on returning to self',async role=>{
 m.role=role;mockAssistedCalendar();
 const state=await mountGrid({userId:8,mode:'admin'});m.put.mockClear();
 const banner=wrapper.get('[data-testid="schedule-subject-banner"]');
 expect(banner.text()).toContain('Calendar Owner’s schedule');
 expect(banner.get('img').attributes('src')).toContain('test-owner.jpg');
 expect(m.get).toHaveBeenCalledWith('/users/8/schedule-display-preferences',expect.anything());
 state.toggleCalendarSettings();await flushPromises();
 expect(state.editingScheduleDisplay).toBe(true);expect(wrapper.get('[data-testid="schedule-settings-owner"]').text()).toContain('Calendar Owner');expect(state.calendarSettingsOpen).toBe(true);
 expect(banner.text()).toContain('Changes here save to Calendar Owner');
 expect(state.singleColorEnabled).toBe(true);expect(state.rowHeightMode).toBe('compact');
 expect(m.put).not.toHaveBeenCalled();
 state.singleScheduleColor='#abcdef';await state.saveScheduleColors();await flushPromises();
 expect(m.put).toHaveBeenCalledWith('/users/8/schedule-display-preferences',expect.objectContaining({schedule_display_prefs:{singleColorEnabled:true,singleColor:'#abcdef',schedulePaletteVersion:2}}),expect.anything());
 state.rowHeightMode='large';state.setCalendarDisplayTimezone('America/New_York');await flushPromises();
 await wrapper.get('[aria-label="Close schedule settings"]').trigger('click');await flushPromises();
 expect(state.calendarSettingsOpen).toBe(false);expect(state.editingScheduleDisplay).toBe(true);
 expect(m.put.mock.calls.at(-1)[0]).toBe('/users/8/schedule-display-preferences');
 expect(m.put.mock.calls.at(-1)[1].schedule_display_prefs.rowHeightMode).toBe('large');
 await wrapper.setProps({userId:7,mode:'self'});await flushPromises();
 expect(state.editingScheduleDisplay).toBe(false);expect(state.singleColorEnabled).toBe(false);expect(state.rowHeightMode).toBe('xl');expect(state.calendarDisplayTimezone).toBe('');
 expect(m.put.mock.calls.some(([url])=>url==='/users/8/preferences')).toBe(false);
});
it('lets providers see the owner identity without offering delegated display edits',async()=>{
 m.role='provider';mockAssistedCalendar();await mountGrid({userId:8,mode:'admin'});
 expect(wrapper.get('[data-testid="schedule-subject-banner"]').text()).toContain('Calendar Owner’s schedule');
 expect(wrapper.get('[data-testid="schedule-subject-banner"]').find('button').exists()).toBe(false);
 expect(wrapper.get('[data-testid="schedule-subject-banner"]').text()).toContain('Display changes save to your own calendar.');
});
it('flushes pending display edits to their captured owner when switching staff calendars',async()=>{
 mockAssistedCalendar();const state=await mountGrid({userId:8,mode:'admin'});
 await state.toggleAssistedDisplay();await flushPromises();m.put.mockClear();
 state.rowHeightMode='large';await flushPromises();
 await wrapper.setProps({userId:9});await flushPromises();
 expect(m.put.mock.calls[0][0]).toBe('/users/8/schedule-display-preferences');
 expect(m.put.mock.calls[0][1].schedule_display_prefs.rowHeightMode).toBe('large');
 expect(state.editingScheduleDisplay).toBe(true);expect(state.displayPreferenceUserId).toBe(9);
 expect(m.put.mock.calls.some(([url])=>url==='/users/9/schedule-display-preferences')).toBe(false);
 expect(m.put.mock.calls.some(([url])=>url==='/users/7/preferences')).toBe(false);
});
it('captures colors before a slow save and never copies a later calendar’s values to its old owner',async()=>{
 mockAssistedCalendar();const state=await mountGrid({userId:8,mode:'admin'});
 await state.toggleAssistedDisplay();await flushPromises();m.put.mockClear();
 let finish;
 m.get.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 state.singleScheduleColor='#112233';const saving=state.saveScheduleColors();
 await wrapper.setProps({userId:9});await flushPromises();
 state.singleScheduleColor='#aabbcc';finish({data:targetPrefs});await saving;
 expect(m.put.mock.calls.find(([url])=>url==='/users/8/schedule-display-preferences')[1].schedule_display_prefs.singleColor).toBe('#112233');
});
it('keeps denied assisted settings blocked without falling back to the viewer account',async()=>{
 mockAssistedCalendar();const state=await mountGrid({userId:8,mode:'admin'});
 m.get.mockRejectedValueOnce({response:{status:403,data:{error:{message:'Access denied'}}}});
 await state.loadMyScheduleColors();await flushPromises();
 expect(state.editingScheduleDisplay).toBe(true);expect(state.displayPreferencesReady).toBe(false);
 expect(wrapper.get('[data-testid="schedule-settings-controls"]').element.disabled).toBe(true);
 expect(wrapper.get('[data-testid="schedule-subject-banner"] [role="alert"]').text()).toBe('Access denied');
 m.put.mockClear();state.singleColorEnabled=true;state.rowHeightMode='large';state.clientNameDisplay='hidden';
 await state.saveScheduleColors();await state.saveClientNameDisplay();state.saveDisplayPrefs();await flushPromises();await state.flushPendingDisplaySave();
 expect(m.put).not.toHaveBeenCalled();
});
it('honors custom colors and a uniform palette for school, office, meetings and external items in calendar and agenda views',async()=>{
 const state=await mountGrid();
 const blocks=[{kind:'school',isSchoolRail:true,schoolColor:'#ff0000'},{kind:'school-soft'},{kind:'school-closure'},{kind:'request'},{kind:'oa',officeStatus:'occupied'},{kind:'oa',officeStatus:'vacant'},{kind:'oa'},{kind:'ot'},{kind:'ob'},{kind:'sevt',eventKind:'TEAM_MEETING',meetingSubtype:'town_hall'},{kind:'supv'},{kind:'gbusy'},{kind:'peerbusy',peerUserId:9}];
 state.scheduleColors={...state.scheduleColors,school:'#112233',school_soft:'#112233',school_closure:'#112233',request:'#112233',office_assigned:'#112233',office_occupied:'#112233',office_vacant:'#112233',office_temporary:'#112233',office_booked:'#112233'};
 for(const block of blocks.slice(0,9))expect(state.cellBlockStyle(block)['--blockFill']).toBe('rgba(17, 34, 51, 0.12)');
 state.singleColorEnabled=true;state.singleScheduleColor='#445566';
 for(const block of blocks){expect(state.cellBlockStyle(block)['--blockFill']).toBe('rgba(68, 85, 102, 0.12)');expect(state.agendaItemStyle(block)['--blockFill']).toBe('rgba(68, 85, 102, 0.12)');}
});

it('restores a saved single-color preference on the owner’s next visit',async()=>{
 m.prefs.schedule_display_prefs={scheduleDefaultsVersion:1,schedulePaletteVersion:2,singleColorEnabled:true,singleColor:'#789abc'};
 const state=await mountGrid();
 expect(state.singleColorEnabled).toBe(true);expect(new Set(Object.values(state.displayScheduleColors))).toEqual(new Set(['#789ABC']));
 expect(wrapper.get('input[aria-label="Calendar color"]').element.value).toBe('#789abc');
});
it('keeps settings open and retries a failed save before closing without changing the owner',async()=>{
 mockAssistedCalendar();const state=await mountGrid({userId:8,mode:'admin'});
 state.toggleCalendarSettings();await flushPromises();
 state.rowHeightMode='large';await flushPromises();
 m.put.mockRejectedValueOnce(Error('Connection interrupted'));
 await state.closeCalendarSettings();await flushPromises();
 expect(state.editingScheduleDisplay).toBe(true);expect(wrapper.get('[data-testid="schedule-subject-banner"] [role="alert"]').text()).toContain('could not be saved');
 await state.closeCalendarSettings();await flushPromises();
 expect(state.editingScheduleDisplay).toBe(true);expect(state.calendarSettingsOpen).toBe(false);
 expect(wrapper.get('[data-testid="schedule-subject-banner"]').find('[role="alert"]').exists()).toBe(false);
 expect(m.put.mock.calls.at(-1)[1].schedule_display_prefs.rowHeightMode).toBe('large');
});

it('keeps colors, privacy and layout edits on the selected person after repeatedly opening and closing Settings',async()=>{
 mockAssistedCalendar();localStorage.setItem('schedule.displayPrefs.v1:7',JSON.stringify({singleColor:'#fedcba',rowHeightMode:'xl',clientNameDisplay:'initials'}));
 const ownLocal=localStorage.getItem('schedule.displayPrefs.v1:7');
 const state=await mountGrid({userId:8,mode:'admin'});m.put.mockClear();
 for(let step=0;step<2;step++){
  state.toggleCalendarSettings();await flushPromises();state.singleScheduleColor='#abcdef';await state.saveScheduleColors();
  state.rowHeightMode=step?'xl':'large';state.showAllHours=true;state.showMyRooms=true;await flushPromises();
  state.clientNameDisplay='hidden';await state.saveClientNameDisplay();await state.closeCalendarSettings();await flushPromises();
 }
 expect(m.put.mock.calls.length).toBeGreaterThan(3);
 expect(m.put.mock.calls.every(([url])=>url==='/users/8/schedule-display-preferences')).toBe(true);
 expect(localStorage.getItem('schedule.displayPrefs.v1:7')).toBe(ownLocal);
 expect(JSON.parse(localStorage.getItem('schedule.displayPrefs.v1:8'))).toMatchObject({singleColor:'#abcdef',rowHeightMode:'xl',clientNameDisplay:'hidden',showAllHours:true,showMyRooms:true});
});
it('ignores a late previous-owner load and blocks writes while the new owner is loading',async()=>{
 mockAssistedCalendar();const state=await mountGrid({userId:8,mode:'admin'});let finishOld,finishNew;
 const get=m.get.getMockImplementation();m.get.mockImplementation((url,options)=>url==='/users/8/schedule-display-preferences'?new Promise(resolve=>{finishOld=resolve;}):url==='/users/9/schedule-display-preferences'?new Promise(resolve=>{finishNew=resolve;}):get(url,options));
 const old=state.loadMyScheduleColors();await flushPromises();await wrapper.setProps({userId:9});await flushPromises();m.put.mockClear();
 expect(state.displayPreferenceUserId).toBe(9);expect(state.displayPreferencesReady).toBe(false);
 state.rowHeightMode='xl';state.saveDisplayPrefs();await state.saveScheduleColors();expect(m.put).not.toHaveBeenCalled();
 finishNew({data:{...targetPrefs,subject:{...subject,id:9,firstName:'New'},schedule_display_prefs:{...targetPrefs.schedule_display_prefs,singleColor:'#112233',rowHeightMode:'normal'}}});await flushPromises();
 finishOld({data:targetPrefs});await old;await flushPromises();
 expect(state.scheduleSubjectName).toBe('New Owner');expect(state.singleScheduleColor).toBe('#112233');expect(state.rowHeightMode).toBe('normal');
 expect(state.displayPreferencesReady).toBe(true);expect(m.put).not.toHaveBeenCalled();
});

it('blocks settings when a response identifies a different calendar owner',async()=>{
 mockAssistedCalendar();const get=m.get.getMockImplementation();
 m.get.mockImplementation((url,options)=>url==='/users/8/schedule-display-preferences'?Promise.resolve({data:{...targetPrefs,subject:{...subject,id:9}}}):get(url,options));
 const state=await mountGrid({userId:8,mode:'admin'});m.put.mockClear();
 expect(state.displayPreferenceUserId).toBe(8);expect(state.displayPreferencesReady).toBe(false);expect(wrapper.get('[data-testid="schedule-settings-controls"]').element.disabled).toBe(true);
 state.singleScheduleColor='#abcdef';await state.saveScheduleColors();state.saveDisplayPrefs();await state.flushPendingDisplaySave();
 expect(m.put).not.toHaveBeenCalled();
});
