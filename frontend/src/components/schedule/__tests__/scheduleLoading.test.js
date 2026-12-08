import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DOMWrapper, flushPromises, shallowMount, mount as mountComponent } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';

const m = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), patch:vi.fn(), hydrate: vi.fn(), route: null, failSchedule: false, role: 'provider' }));
vi.mock('../../../services/api', () => ({ default: { get: m.get, put: m.put, post: m.post, patch:m.patch }, isApiRateLimited: () => false, apiRateLimitRetryAt: () => 0 }));
vi.mock('vue-router', () => ({ useRoute: () => m.route, useRouter: () => ({ push: vi.fn(), replace: vi.fn(), resolve: () => ({ href: '/dashboard' }) }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 7, role: m.role, has_supervisor_privileges: true }, isAuthenticated: true }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: null, agencies: [], userAgencies: [], hydrateAgencyById: m.hydrate }) }));
import Grid from '../ScheduleAvailabilityGrid.vue';
import RecurrenceControls from '../RecurrenceControls.vue';
import { clearScheduleSummaryCache, getScheduleSummaryStale, setScheduleSummary } from '../../../utils/scheduleSummaryCache.js';

const summary = { providerId: 7, weekStart: '2026-10-12', scheduleEvents: [], scheduleAgencyIds: [] };
let wrapper;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-10-13T18:00:00Z'));
  setActivePinia(createPinia());
  localStorage.clear();
  clearScheduleSummaryCache();
  vi.clearAllMocks();
  m.put.mockReset().mockResolvedValue({ data: {} });
  m.patch.mockReset().mockResolvedValue({data:{}});
  m.post.mockReset().mockResolvedValue({data:{}});
  m.failSchedule = false;
  m.role = 'provider';
  m.route = reactive({ path: '/dashboard', params: {}, query: {} });
  m.get.mockImplementation(async (url) => {
    if (url.includes('/schedule-summary')) {
      if (m.failSchedule) throw { response: { status: 503, data: { error: { message: 'Schedule temporarily unavailable.' } } } };
      return { data: summary };
    }
    if (url.endsWith('/agencies')) throw { response: { status: 403 } };
    return { data: {} };
  });
});
afterEach(() => {
  wrapper?.unmount();
  clearScheduleSummaryCache();
  vi.useRealTimers();
});
async function mount({ realChangeWizard = false } = {}) {
  wrapper = shallowMount(Grid, {
    props: { userId: 7, mode: 'self', weekStartYmd: '2026-10-12' },
    global: { stubs: { Teleport: false, RouterLink: true, AppointmentChangeWizard: !realChangeWizard, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' } } }
  });
  await flushPromises();
  return wrapper.vm.$.setupState;
}

it('loads the signed-in provider calendar even when the optional agency request is denied', async () => {
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500);
  await flushPromises();
  expect(m.get).toHaveBeenCalledWith('/users/7/schedule-summary', expect.objectContaining({ params: expect.objectContaining({ includeAllAgencies: 'true' }) }));
  expect(state.summary).toMatchObject(summary);
  expect(state.error).toBe('');
  expect(wrapper.find('[data-testid="my-schedule-empty"]').exists()).toBe(false);
});

it('shows a load error without throwing, and lets the provider retry successfully', async () => {
  const state = await mount();
  m.failSchedule = true;
  await expect(state.load({ forceRefresh: true })).resolves.toBeUndefined();
  await flushPromises();
  expect(state.loading).toBe(false);
  expect(wrapper.find('[role="alert"]').text()).toContain('Schedule temporarily unavailable.');
  m.failSchedule = false;
  await wrapper.find('[data-testid="schedule-retry"]').trigger('click');
  await flushPromises();
  expect(state.summary).toMatchObject(summary);
  expect(state.error).toBe('');
});

it('keeps a cached calendar visible after a transient refresh failure', async () => {
  setScheduleSummary('7|all|2026-10-12|monday|true|false|false||tz:America/Denver', summary);
  vi.setSystemTime(new Date(Date.now() + 120_000));
  m.failSchedule = true;
  const state = await mount();
  await expect(state.load()).resolves.toBeUndefined();
  await flushPromises();
  expect(state.summary).toMatchObject(summary);
  expect(state.error).toContain('previously loaded schedule');
});

it('keeps an admin deleted-items response out of the ordinary calendar cache', async () => {
  m.role = 'admin';
  m.get.mockImplementation(async (url, config) => ({ data: url.includes('/schedule-summary')
    ? { ...summary, deletedView: config?.params?.showDeleted === '1' }
    : {} }));
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500);
  await wrapper.setProps({ compactPageChrome: true });
  await wrapper.find('[data-testid="schedule-command-settings"]').trigger('click');
  await wrapper.find('[data-testid="schedule-show-deleted"]').setValue(true);
  await flushPromises();
  const key = '7|all|2026-10-12|monday|true|false|false||tz:America/Denver';
  expect(state.summary.deletedView).toBe(true);
  expect(getScheduleSummaryStale(key + '|deleted:1').data.deletedView).toBe(true);
  await wrapper.find('[data-testid="schedule-show-deleted"]').setValue(false);
  await flushPromises();
  expect(state.summary.deletedView).toBe(false);
  expect(getScheduleSummaryStale(key).data.deletedView).toBe(false);
});

it('keeps the loaded calendar visible when a forced background refresh fails', async () => {
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500);
  m.failSchedule = true;
  await state.load({ forceRefresh: true });
  expect(state.summary).toMatchObject(summary);
  expect(state.error).toContain('previously loaded schedule');
});

it('waits for Retry-After and recovers an initially throttled calendar automatically', async () => {
  const get = m.get.getMockImplementation();
  let reads = 0;
  m.get.mockImplementation(async (url, options) => {
    if (url.includes('/schedule-summary') && options.params.weekStart === summary.weekStart && ++reads === 1) {
      throw { response: { status: 429, headers: { 'retry-after': '60' } } };
    }
    return get(url, options);
  });
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500);
  expect(state.summary).toBeNull();
  expect(wrapper.find('[data-testid="schedule-retry"]').element.disabled).toBe(true);
  expect(state.error).toContain('retry automatically');
  await vi.advanceTimersByTimeAsync(30000);
  await state.load({ forceRefresh: true });
  expect(reads).toBe(1);
  await vi.advanceTimersByTimeAsync(31000);
  await flushPromises();
  expect(reads).toBe(2);
  expect(state.summary).toMatchObject(summary);
  expect(state.error).toBe('');
});

it('cancels a pending cooldown retry when the calendar closes', async () => {
  const get = m.get.getMockImplementation();
  let reads = 0;
  m.get.mockImplementation(async (url, options) => {
    if (url.includes('/schedule-summary')) {
      reads++;
      throw { response: { status: 429, headers: { 'retry-after': '60' } } };
    }
    return get(url, options);
  });
  await mount();
  await vi.advanceTimersByTimeAsync(500);
  expect(reads).toBe(1);
  wrapper.unmount(); wrapper = null;
  await vi.advanceTimersByTimeAsync(61000);
  expect(reads).toBe(1);
});

it('keeps the calendar mounted with inline progress while a refresh is pending', async () => {
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500);
  await flushPromises();
  const grid = wrapper.find('.sched-grid-wrap').element;
  let resolveSchedule;
  const get = m.get.getMockImplementation();
  m.get.mockImplementation((url, options) => url.includes('/schedule-summary')
    ? new Promise(resolve => { resolveSchedule = resolve; }) : get(url, options));
  const refreshing = state.load({ forceRefresh: true });
  await flushPromises();
  expect(state.loading).toBe(false);
  expect(state.refreshingSchedule).toBe(true);
  expect(state.summary).toMatchObject(summary);
  expect(wrapper.find('.sched-grid-wrap').element).toBe(grid);
  expect(wrapper.find('.sched-corner-loading').text()).toContain('Refreshing');
  expect(wrapper.find('[data-testid="my-schedule-empty"]').exists()).toBe(false);
  resolveSchedule({ data: summary });
  await refreshing;
  await flushPromises();
  expect(wrapper.find('.sched-grid-wrap').element).toBe(grid);
  expect(wrapper.find('.sched-corner-loading').exists()).toBe(false);
});

it.each([401, 403])('clears cached schedule data when the calendar request is denied with %s', async (status) => {
  const key = '7|all|2026-10-12|monday|true|false|false||tz:America/Denver';
  setScheduleSummary(key, summary);
  vi.setSystemTime(new Date(Date.now() + 120_000));
  const get = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => {
    if (url.includes('/schedule-summary')) throw { response: { status, data: {} } };
    return get(url, options);
  });
  const state = await mount();
  await expect(state.load()).resolves.toBeUndefined();
  await flushPromises();
  expect(state.summary).toBeNull();
  expect(state.error).toBeTruthy();
  expect(getScheduleSummaryStale(key)).toBeNull();
  expect(wrapper.find('[data-testid="schedule-retry"]').exists()).toBe(true);
});

it.each([
  { scheduleSideBySide: true, rowHeightMode: 'compact', spanMode: 'week' },
  { scheduleSideBySide: true, rowHeightMode: 'xl', spanMode: 'day', hideWeekend: true },
  { spanMode: 'agenda', weekStartsOn: 'sunday', showAllHours: true }
])('loads My Schedule with saved display settings %j', async (prefs) => {
  localStorage.setItem('schedule.displayPrefs.v1:7', JSON.stringify(prefs));
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500);
  await flushPromises();
  expect(state.summary).toMatchObject(summary);
  expect(state.error).toBe('');
  expect(wrapper.find('[data-testid="my-schedule-empty"]').exists()).toBe(false);
});

it('keeps app appointments loaded when a saved Google overlay reports a permission error', async () => {
  localStorage.setItem('schedule.overlayPrefs.v2:7:multi', JSON.stringify({ showGoogleEvents: true, viewMode: 'open_finder' }));
  const get = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => {
    if (url.includes('/schedule-summary')) return { data: { ...summary, googleCalendarEnabled: true, googleEvents: [], googleEventsError: 'Request failed with status code 403' } };
    return get(url, options);
  });
  const state = await mount();
  await vi.advanceTimersByTimeAsync(1000);
  await flushPromises();
  expect(state.summary).toMatchObject(summary);
  expect(state.error).toBe('');
  expect(wrapper.find('[data-testid="my-schedule-empty"]').exists()).toBe(false);
});

it('loads memberships once, shows personal rooms by default, and keeps available-room counts off', async () => {
  const get = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => {
    if (url.endsWith('/agencies')) return { data: Array.from({ length: 300 }, (_, i) => ({ id: i + 1, name: `Tenant ${i + 1}`, organization_type: 'agency' })) };
    if (url === '/offices') return { data: [{ id: 1, name: 'Office' }] };
    return get(url, options);
  });
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500);
  await flushPromises();
  expect(m.get.mock.calls.filter(([url]) => url === '/users/me/agencies')).toHaveLength(1);
  expect(m.hydrate).not.toHaveBeenCalled();
  expect(state.selectedOfficeLocationId).toBe(-1);
  expect(state.showMyRooms).toBe(true);
  expect(state.showOfficeOverlay).toBe(false);
  expect(m.get.mock.calls.some(([url]) => /weekly-grid|assigned-offices/.test(url))).toBe(false);
  const select = wrapper.find('[data-tour="my-schedule-office-select"]');
  expect(select.exists()).toBe(true);
  expect(select.findAll('option').map(o => o.text())).toContain('All offices');
});

it('toggles personal reservations independently of available-room counts and remembers the choice', async () => {
  const get = m.get.getMockImplementation();
  m.get.mockImplementation((url, options) => {
    if (url.includes('/schedule-summary')) return Promise.resolve({ data: { ...summary, officeEvents: [
      // API instants for 10–11 AM Mountain, independent of the test runner's timezone.
      { id: 1, buildingId: 1, roomId: 10, assignedProviderId: 7, slotState: 'ASSIGNED_AVAILABLE', startAt: '2026-10-12T16:00:00Z', endAt: '2026-10-12T17:00:00Z' },
      { id: 2, buildingId: 2, roomId: 20, assignedProviderId: 7, bookedProviderId: 7, slotState: 'ASSIGNED_BOOKED', startAt: '2026-10-12T16:00:00Z', endAt: '2026-10-12T17:00:00Z' }
    ] } });
    return get(url, options);
  });
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500); await flushPromises();
  expect(state.bookingTimezoneIana).toBe('America/Denver');
  expect(state.cellBlocks('Monday', 10).map(b => b.kind)).toEqual(expect.arrayContaining(['oa','ob']));
  expect(state.showOfficeOverlay).toBe(false);
  await wrapper.find('[data-testid="my-schedule-room-toggle"]').trigger('click');
  expect(state.cellBlocks('Monday', 10).some(b => ['oa','ob'].includes(b.kind))).toBe(false);
  expect(state.showOfficeOverlay).toBe(false);
  expect(JSON.parse(localStorage.getItem('schedule.overlayPrefs.v2:7:multi')).showMyRooms).toBe(false);
  wrapper.unmount();
  const restored = await mount();
  expect(restored.showMyRooms).toBe(false);
  await wrapper.find('[data-testid="my-schedule-room-toggle"]').trigger('click');
  await vi.advanceTimersByTimeAsync(500); await flushPromises();
  expect(restored.cellBlocks('Monday', 10).map(b => b.kind)).toEqual(expect.arrayContaining(['oa','ob']));
});

it('hides an unavailable school action and restores it to its preferred position when allowed', async () => {
  const state = await mount();
  // This ordering fixture represents a provider whose session rollout is enabled.
  state.clientSessionBookingEnabled = true;
  state.modalDay = 'Tuesday'; state.modalHour = 15; state.modalEndHour = 20;
  state.slotActionPrefs = { order: ['school', 'schedule_hold', 'personal_event'], usage: { school: 999 } };
  await flushPromises();
  expect(state.availableQuickActions.find(a => a.id === 'school').disabledReason).toBeTruthy();
  expect(state.displayedChooserActions.map(a => a.id)).toEqual(expect.arrayContaining(['schedule_hold', 'personal_event']));
  expect(state.displayedChooserActions.every(a => !a.disabledReason)).toBe(true);
  expect(state.displayedChooserActions[0].id).toBe('schedule_hold');
  expect(state.moreQuickActions.some(a => a.id === 'school')).toBe(false);
  state.showMoreSlotActions = true;
  await flushPromises();
  const expanded = state.displayedChooserActions;
  expect(expanded.every(a => !a.disabledReason)).toBe(true);
  expect(expanded.some(a => a.id === 'school')).toBe(false);
  // Changing the selected time makes the action usable again and restores its preferred position.
  state.modalEndHour = 17;
  await flushPromises();
  expect(state.availableQuickActions.find(a => a.id === 'school').disabledReason).toBe('');
  expect(state.displayedChooserActions[0].id).toBe('school');
  expect(state.slotActionPrefs.order[0]).toBe('school');
});

it('keeps settings in one connected panel and shows only the selected section', async () => {
  const state = await mount();
  await vi.advanceTimersByTimeAsync(500); await flushPromises();
  await wrapper.setProps({ compactPageChrome: true });
  state.summary = { ...summary, googleCalendarEnabled: true };
  await wrapper.find('[data-testid="schedule-command-settings"]').trigger('click');
  const settings = wrapper.find('[data-testid="my-schedule-calendar-settings"]');
  expect(settings.attributes('open')).toBeDefined();
  for (const section of ['people', 'office', 'feeds', 'layout', 'more']) {
    const button = wrapper.find(`[aria-controls="sched-settings-${section}"]`);
    await button.trigger('click');
    expect(button.attributes('aria-selected')).toBe('true');
    expect(settings.attributes('open')).toBeDefined();
    expect(wrapper.find(`#sched-settings-${section}`).element.style.display).not.toBe('none');
    for (const other of ['people', 'office', 'feeds', 'layout', 'more'].filter(id => id !== section)) {
      expect(wrapper.find(`#sched-settings-${other}`).element.style.display).toBe('none');
    }
  }
  await wrapper.find('[aria-controls="sched-settings-more"]').trigger('click');
  expect(settings.attributes('open')).toBeDefined();
  expect(state.activeSettingsSection).toBe('more');
  expect(wrapper.find('[data-testid="schedule-client-name-display"]').exists()).toBe(true);
  expect(state.calendarSettingsOpen).toBe(true);
  // Nested disclosure toggle events must not collapse the toolbar itself.
  await settings.trigger('toggle');
  expect(state.calendarSettingsOpen).toBe(true);
  state.summary = { ...summary, googleCalendarEnabled: false };
  await flushPromises();
  expect(wrapper.find('[aria-controls="sched-settings-feeds"]').exists()).toBe(true);
  expect(wrapper.get('#sched-settings-feeds').text()).not.toContain('Google busy');
  expect(wrapper.get('#sched-settings-layout').find('[data-testid="my-schedule-color-key"]').exists()).toBe(true);
  expect(wrapper.get('#sched-settings-more').find('[data-testid="my-schedule-color-key"]').exists()).toBe(false);
});

it('submits ranked room preferences and the editor building from the provider request form', async () => {
  const api=(await import('../../../services/api')).default;
  api.post.mockResolvedValue({data:{ok:true,id:99}});
  const state=await mount();
  await wrapper.setProps({agencyId:2});
  state.requestType='office_request_only';
  state.modalDay='Tuesday';state.modalHour=17;state.modalEndHour=18;
  await flushPromises();
  state.modalStartHour=17;state.editorOfficeLocationId=1;
  state.editorPreferredRoomIds=[5,7];
  state.editorRecurrenceFrequency='WEEKLY';
  await state.submitRequest();
  const call=api.post.mock.calls.find(([url])=>url==='/availability/office-requests');
  expect(call, state.modalError).toBeTruthy();
  expect(call[1]).toMatchObject({agencyId:2,officeLocationIds:[1],preferredRoomIds:[5,7],requestedStartDate:'2026-10-13',slots:[{weekday:2,startHour:17,endHour:18}]});
  expect(call[1].slots[0].roomId).toBeUndefined();
  expect(call[1]).not.toHaveProperty('clientId');
});

it('submits every chosen office weekday with the edited time range and recurrence', async () => {
  const state = await mount();
  await wrapper.setProps({agencyId:2});
  m.post.mockResolvedValue({data:{id:1,requestIds:[1,2]}});
  state.requestType = 'office_request_only';
  expect(state.editorShowRecurrence).toBe(true);
  state.modalDay = 'Tuesday';
  state.modalHour = 17;
  state.modalStartHour = 17;
  state.modalEndHour = 19;
  state.editorRecurrenceFrequency = 'WEEKLY';
  expect(state.editorRecurrenceEndMode).toBe('indefinite');
  state.scheduleEventOccurrenceCount = 6;
  state.editorRecurrenceWeekdays = ['Tue','Wed'];
  await flushPromises();
  state.modalStartHour = 17;state.modalEndHour = 19;
  state.editorRecurrenceFrequency = 'WEEKLY';state.editorRecurrenceWeekdays = ['Tue','Wed'];
  state.editorRoomPreferenceAcknowledged = true;
  await state.submitRequest();
  expect(state.modalError).toBe('');
  expect(m.post).toHaveBeenCalledWith('/availability/office-requests', expect.objectContaining({
    recurrence:'WEEKLY', requestedStartDate:'2026-10-13',
    slots:[{weekday:2,startHour:17,endHour:19,roomId:undefined},{weekday:3,startHour:17,endHour:19,roomId:undefined}]
  }));
});

it('offers weekday choices for ongoing room requests without an unsupported end date',async()=>{
 const controls=mountComponent(RecurrenceControls,{props:{frequency:'WEEKLY',endMode:'indefinite',endModes:[],weekdays:['Tue']}});
 expect(controls.find('.rec-weekdays').exists()).toBe(true);
 expect(controls.find('input[type=date]').exists()).toBe(false);
 expect(controls.find('input[type=number]').exists()).toBe(false);
 await controls.findAll('.rec-day').find(b=>b.attributes('aria-pressed')==='false' && b.text().startsWith('W')).trigger('click');
 expect(controls.emitted('update:weekdays')[0][0]).toEqual(['Tue','Wed']);
 controls.unmount();
});

it('keeps a one-time room request unsent when the user cancels confirmation', async () => {
 const state=await mount();await wrapper.setProps({agencyId:2});
 state.requestType='office_request_only';state.modalDay='Tuesday';state.modalHour=17;
 await flushPromises();state.modalStartHour=17;state.modalEndHour=18;
 state.editorOfficeLocationId=1;state.editorPreferredRoomIds=[7];state.editorRecurrenceFrequency='ONCE';
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
 try {
   const submit = state.submitRequest();
   await flushPromises();
   const confirmation = new DOMWrapper(document.body).get('[role="alertdialog"]');
   expect(confirmation.text()).toContain('Reserve this room once?');
   await confirmation.findAll('button')[0].trigger('click');
   await submit;
   expect(confirm).not.toHaveBeenCalled();
   expect(m.post.mock.calls.some(([url])=>url==='/availability/office-requests')).toBe(false);
 } finally { confirm.mockRestore(); }
});

it('hides Book Session until rollout and keeps nonclinical actions available', async () => {
  const state=await mount();await wrapper.setProps({agencyId:2});await flushPromises();
  state.showRequestModal=true;state.modalActionSource='plus_or_blank';
  await flushPromises();
  const book=state.displayedChooserActions.find(action=>action.id==='individual_session');
  expect(book).toBeUndefined();
  for(const id of ['portal_intake','office_request_only','supervision'])expect(state.availableQuickActions.find(action=>action.id===id).disabledReason).toBe('');
  expect(wrapper.text()).not.toContain('Book session · Coming soon');
  state.onQuickActionSelect({id:'individual_session',disabledReason:''});expect(state.requestType).toBe('');
  state.openAppointmentEditor({mode:'create',kind:'group_session'});expect(state.requestType).toBe('');
});

it('preselects the next quarter hour in the agency timezone even before seven', async () => {
  vi.setSystemTime(new Date('2026-10-13T10:08:00Z'));
  const original = m.get.getMockImplementation();
  m.get.mockImplementation(async (url, options) => url === '/appointments/booking-access'
    ? { data: { enabled: true, serviceOfferings: ['counseling'] } } : original(url, options));
  const state = await mount();
  await wrapper.setProps({ agencyId: 2 });
  await flushPromises();
  state.openUnifiedBookingPanel();
  await flushPromises();
  expect(state.modalStartHour).toBe(4);
  expect(state.modalStartMinute).toBe(15);
  expect(state.showAllHours).toBe(true);
});
it('resolves a client-session deep link to the chooser when rollout is disabled', async () => {
  const original = m.get.getMockImplementation();
  m.get.mockImplementation((url, options) => url === '/appointments/booking-access'
    ? Promise.resolve({ data: { enabled: false, availableBusinessTypes: [], reason: 'Clinical session booking is coming soon for this provider.' } })
    : original(url, options));
  const state=await mount();await wrapper.setProps({agencyId:2});await flushPromises();
  await state.openSlotActionModal({dayName:'Tuesday',hour:10,dateYmd:'2026-10-13',initialRequestType:'individual_session',preserveSelectionRange:false});
  await flushPromises();expect(state.showRequestModal).toBe(true);expect(state.showActionChooser).toBe(true);expect(state.requestType).toBe('');
  state.requestType='individual_session';await state.submitRequest();
  expect(state.modalError).toContain('coming soon');expect(m.post.mock.calls.some(([url])=>url==='/appointments')).toBe(false);
});

it('shows an access-check error when rollout status could not be fetched', async () => {
  const original = m.get.getMockImplementation();
  m.get.mockImplementation((url, options) => url === '/appointments/booking-access'
    ? Promise.reject({response: {status: 503}})
    : original(url, options));
  const state = await mount();
  await wrapper.setProps({agencyId:2});
  await flushPromises();
  state.requestType = 'individual_session';
  await state.submitRequest();
  expect(state.modalError).toContain('Booking access could not be verified');
  expect(m.post.mock.calls.some(([url])=>url==='/appointments')).toBe(false);
});

it('uses the chosen action agency and provider, and ignores an earlier provider’s delayed permission', async () => {
  const original=m.get.getMockImplementation();let resolveOld;
  m.get.mockImplementation(async (url,options)=>{
    if(url==='/appointments/booking-access') {
      if(options.params.providerUserId===7 && options.params.agencyId===2)return new Promise(resolve=>{resolveOld=resolve;});
      return {data:{enabled:options.params.providerUserId===8 && options.params.agencyId===3}};
    }
    return original(url,options);
  });
  const state=await mount();await wrapper.setProps({agencyId:2});await flushPromises();
  state.bookingTargetUserId=8;expect(state.clientSessionBookingEnabled).toBe(false);await flushPromises();
  resolveOld({data:{enabled:true}});await flushPromises();expect(state.clientSessionBookingEnabled).toBe(false);
  state.selectedActionAgencyId=3;await flushPromises();
  expect(m.get).toHaveBeenCalledWith('/appointments/booking-access',expect.objectContaining({params:{agencyId:3,providerUserId:8,businessType:'any',includeOfferings:'1'}}));
  expect(state.clientSessionBookingEnabled).toBe(true);
  state.bookingTargetUserId=9;expect(state.clientSessionBookingEnabled).toBe(false);await flushPromises();
});

it('opens a new clinical editor only for an enabled provider and preserves existing session edits', async () => {
  const original=m.get.getMockImplementation();m.get.mockImplementation(async (url,options)=>url==='/appointments/booking-access'?{data:{enabled:true}}:original(url,options));
  const state=await mount();await wrapper.setProps({agencyId:2});await flushPromises();
  state.openAppointmentEditor({mode:'create',kind:'individual_session'});expect(state.requestType).toBe('individual_session');
  state.clientSessionBookingEnabled=false;
  state.openAppointmentEditor({mode:'edit',kind:'individual_session',id:45});expect(state.requestType).toBe('edit_schedule_event');
});


it('persists the updated palette once and preserves a later custom choice that matches an old default', async () => {
  const original=m.get.getMockImplementation();
  const preferences={
    schedule_color_overrides:{client_session:'#059669',availability:'#16A34A',interview:'#123456'},
    schedule_display_prefs:{spanMode:'day',scheduleSideBySide:false,hideWeekend:true,customFuturePreference:'keep'}
  };
  m.get.mockImplementation(async (url,options)=>url==='/users/7/preferences'?{data:structuredClone(preferences)}:original(url,options));
  m.put.mockImplementation(async(url,body)=>{if(url==='/users/7/preferences')Object.assign(preferences,structuredClone(body));return {data:{}};});
  const state=await mount();
  expect(state.scheduleColors.client_session).toBe('#1D4ED8');
  expect(state.scheduleColors.availability).toBe('#06B6D4');
  expect(state.scheduleColors.interview).toBe('#123456');
  expect(preferences.schedule_display_prefs).toMatchObject({schedulePaletteVersion:2,customFuturePreference:'keep'});
  expect(state.scheduleSpanMode).toBe('day');expect(state.focusedDays).toEqual(['Tuesday']);
  expect(state.scheduleSideBySide).toBe(true);expect(state.hideWeekend).toBe(true);
  // This is now an intentional personal choice, not the unmigrated default.
  state.scheduleColors.client_session='#059669';await state.saveScheduleColors();
  expect(preferences.schedule_display_prefs.schedulePaletteVersion).toBe(2);
  wrapper.unmount();const restored=await mount();
  expect(restored.scheduleColors.client_session).toBe('#059669');
  expect(restored.scheduleColors.interview).toBe('#123456');
});

it('does not mark palette migration complete when its atomic save fails', async () => {
  const original=m.get.getMockImplementation();
  const preferences={schedule_color_overrides:{client_session:'#059669'},schedule_display_prefs:{spanMode:'day'}};
  m.get.mockImplementation(async(url,options)=>url==='/users/7/preferences'?{data:preferences}:original(url,options));
  m.put.mockRejectedValue(new Error('Unavailable'));
  const state=await mount();
  expect(state.scheduleColors.client_session).toBe('#1D4ED8');
  expect(state.collectDisplayPrefs().schedulePaletteVersion).toBe(0);
  expect(JSON.parse(localStorage.getItem('schedule.displayPrefs.v1:7')).schedulePaletteVersion).toBe(0);
});

it('restores the selected day view while preserving a deliberate current-version layout choice', async () => {
  const original=m.get.getMockImplementation();
  m.get.mockImplementation(async(url,options)=>url==='/users/7/preferences'?{data:{schedule_display_prefs:{layoutDefaultsVersion:2,scheduleDefaultsVersion:1,schedulePaletteVersion:2,spanMode:'day',scheduleSideBySide:false,hideWeekend:false}}}:original(url,options));
  const state=await mount();
  expect(state.scheduleSpanMode).toBe('day');expect(state.focusedDays).toEqual(['Tuesday']);
  expect(state.scheduleSideBySide).toBe(false);expect(state.hideWeekend).toBe(false);
  // Ordinary schedule refreshes do not revert choices made during this visit.
  state.scheduleSpanMode='day';await state.load({forceRefresh:true});await flushPromises();
  expect(state.scheduleSpanMode).toBe('day');
});

it('renders a school session once beside its named assignment rail with details on click',async()=>{
 const state=await mount();
 // This saved appointment is 8:30–9:15 AM Mountain; school hours are local wall times.
 state.summary={...summary,schoolAssignments:[{assignmentId:10,schoolOrgId:451,agencyId:450,schoolName:'Cedar Grove',dayOfWeek:'Monday',startTime:'08:00',endTime:'15:00'}],scheduleEvents:[{id:80,appointmentId:20,clientId:5,agencyId:450,kind:'PERSONAL_EVENT',schoolOrganizationId:451,calendarLocationKind:'school',schoolName:'Cedar Grove',locationLabel:'Cedar Grove',title:'School session',startAt:'2026-10-12T14:30:00Z',endAt:'2026-10-12T15:15:00Z'}]};
 await flushPromises();
 expect(state.bookingTimezoneIana).toBe('America/Denver');
 const occupied=state.cellBlocks('Monday',8,0,true);
 expect(occupied.filter(b=>b.kind==='sevt')).toHaveLength(1);
 expect(occupied.filter(b=>b.kind==='school')).toHaveLength(1);
 expect(occupied.find(b=>b.kind==='school')).toMatchObject({schoolRail:true,schoolName:'Cedar Grove',assignmentId:10});
 expect(occupied.find(b=>b.kind==='sevt')).toMatchObject({besideSchoolRail:true,schoolRailCount:1});
 expect(occupied.find(b=>b.kind==='sevt').shortLabel).toContain('Cedar Grove');
 expect(state.cellBlocks('Monday',10,0,true).some(b=>b.kind==='school')).toBe(true);
 expect(wrapper.find('[aria-label="Assigned school hours"]').exists()).toBe(false);
 const rail=wrapper.get('.cell-block-school-rail');
 expect(rail.text()).toContain('Cedar Grove');
 expect(rail.attributes('aria-label')).toContain('open school details');
 await rail.trigger('click');
 expect(state.schoolRailDetail).toMatchObject({agencyId:450,schoolOrganizationId:451,assignmentId:10,startTime:'08:00',endTime:'15:00'});
 wrapper.findComponent({name:'SchoolAssignmentRailPanel'}).vm.$emit('request-change');
 await flushPromises();
 expect(state.schoolAssignmentReview).toMatchObject({agencyId:450,schoolId:451,assignmentId:10});
 state.summary={...state.summary,scheduleEvents:state.summary.scheduleEvents.map(event=>({...event,appointmentStatus:'canceled_by_provider'}))};
 expect(state.cellBlocks('Monday',8,0,true).some(b=>b.kind==='school')).toBe(true);
});
it('keeps saved event insertion idempotent without a post-save wall-time error',async()=>{
 const state=await mount();state.summary={...summary,scheduleEvents:[{id:9,agencyId:450,kind:'PERSONAL_EVENT',title:'Session',startAt:'2026-10-12T15:00:00.000Z',endAt:'2026-10-12T16:00:00.000Z'}]};
 expect(()=>state.patchScheduleSummaryWithBookedEvent({eventId:9,agencyId:450,title:'Session',startAt:'2026-10-12T15:00:00Z',endAt:'2026-10-12T16:00:00Z',wallTimeZone:'UTC'})).not.toThrow();
 expect(state.summary.scheduleEvents).toHaveLength(1);
});
it('hydrates the canonical service and status when opening a saved appointment',async()=>{
 const state=await mount();const fallback=m.get.getMockImplementation();
 m.get.mockImplementation(async(url,...args)=>url==='/appointments/20'?{data:{appointment:{id:20,status:'client_confirmed',clinicalSessionId:159,tenantServiceId:287,serviceLocationId:19,billing:{serviceCode:'PRO_BONO_SERVICE'}}}}:fallback(url,...args));
 state.editorAppointmentId=20;await state.loadEditorReminders();
 expect(state.editorStatus).toBe('client_confirmed');expect(state.bookingServiceCode).toBe('PRO_BONO_SERVICE');expect(state.editorServiceLocationId).toBe(19);expect(state.editorClinicalSessionId).toBe(159);
 state.bookingServiceCodeOptions=[{code:'90837'}];await flushPromises();expect(state.bookingServiceCode).toBe('PRO_BONO_SERVICE');
});
it.each(['no_show','canceled_by_provider'])('opens the full outcome workflow for %s rather than silently saving calendar-only state',async status=>{
 const state=await mount();state.requestType='individual_session';state.editorAppointmentId=20;
 const open=vi.spyOn(state.appointmentChange,'openWizard').mockResolvedValue();
 state.onEditorStatus(status);await flushPromises();
 expect(open).toHaveBeenCalledWith(expect.objectContaining({appointmentId:20}));
 expect(state.appointmentChange.facts.eventType).toBe(status==='no_show'?'no_show':'canceled');
 open.mockRestore();
});
it('routes clinical Cancel event through reason, fee, and notification review',async()=>{
 const state=await mount();const open=vi.spyOn(state.appointmentChange,'openWizard').mockResolvedValue();
 state.openCancelMeetingConfirm({eventId:80,appointmentId:20,clientId:5,isClientSession:true,startAt:'2026-10-12T15:00:00Z',endAt:'2026-10-12T16:00:00Z'});await flushPromises();
 expect(open).toHaveBeenCalledWith(expect.objectContaining({appointmentId:20}));expect(state.showCancelMeetingModal).toBe(false);expect(state.appointmentChange.facts.eventType).toBe('canceled');open.mockRestore();
});

it('does not use another open appointment as a fallback when canceling an unlinked client event',async()=>{
 const state=await mount();state.editorAppointmentId=99;state.scheduleEventEditId=90;
 const open=vi.spyOn(state.appointmentChange,'openWizard').mockResolvedValue();
 state.openCancelMeetingConfirm({eventId:80,clientId:5,isClientSession:true});
 expect(open).not.toHaveBeenCalled();expect(state.modalError).toContain('appointment link');expect(state.showCancelMeetingModal).toBe(false);open.mockRestore();
});

it('saves explicitly changed clinical fields to the canonical appointment before refreshing its calendar',async()=>{
 const state=await mount();
 const item={eventId:80,eventKind:'PERSONAL_EVENT',appointmentId:20,clientId:5,agencyId:450,canEdit:true,startAt:'2026-10-12T15:00:00Z',endAt:'2026-10-12T16:00:00Z'};
 state.requestType='edit_schedule_event';state.scheduleEventEditId=80;state.stackDetailsItems=[item];state.editorAppointmentId=20;
 state.scheduleEventEditForm={title:'School session',description:'Client id: 5',startAt:'2026-10-12T09:00',endAt:'2026-10-12T10:00',agencyId:450,clientId:5,isPrivate:false};
 state.editorStatus='scheduled';state.editorStatusBaseline='scheduled';
 state.editorAppointmentBaseline={id:20,serviceCode:'PRO_BONO_SERVICE',tenantServiceId:10,serviceLocationId:12,modality:'IN_PERSON'};
 state.editorTenantServiceId=11;state.editorModality='IN_PERSON';await flushPromises();state.editorServiceLocationId=13;state.bookingServiceCode='90791';
 await state.saveScheduleStackItem(item,{pastConfirmed:true});
 expect(m.patch).toHaveBeenCalledWith('/appointments/20',{serviceCode:'90791',tenantServiceId:11,serviceLocationId:13},{skipGlobalLoading:true});
 expect(m.patch.mock.calls.findIndex(([url])=>url==='/appointments/20')).toBeLessThan(m.patch.mock.calls.findIndex(([url])=>url==='/users/7/schedule-events/80'));
});


it('keeps the linked appointment context through a real calendar cell and cancel button', async () => {
 const state = await mount({realChangeWizard:true});state.clientNameDisplay='full';
 // Keep the real 9:15 AM Mountain calendar-cell click, including on UTC CI hosts.
 const raw = {id:442,appointmentId:104,clinicalSessionId:166,officeEventId:null,clientId:2273,tenantServiceId:34,serviceCode:'90834',serviceLocationId:125,modality:'TELEHEALTH',agencyId:450,kind:'PERSONAL_EVENT',title:'Virtual session · Blake QA-SchoolEN-1027',description:'Client id: 2273',startAt:'2026-10-12T15:15:00Z',endAt:'2026-10-12T16:00:00Z'};
 state.summary={...summary,scheduleEvents:[raw]};
 expect(state.bookingTimezoneIana).toBe('America/Denver');
 const fallback=m.get.getMockImplementation();
 m.get.mockImplementation(async(url,...args)=>url==='/appointments/104'?{data:{appointment:{id:104,status:'scheduled',addonServiceCodes:['99051'],clinicalSessionId:166,tenantServiceId:34,serviceCode:'90834',serviceLocationId:125,modality:'TELEHEALTH'}}}:fallback(url,...args));
 const item=state.cellBlocks('Monday',9,15,true).find(block=>block.kind==='sevt');
 expect(item).toMatchObject({appointmentId:104,clinicalSessionId:166,officeEventId:null,clientId:2273,serviceCode:'90834',tenantServiceId:34,serviceLocationId:125,modality:'TELEHEALTH'});
 await flushPromises();
 const cell=wrapper.findAll('.cell-block-sevt').find(cell=>cell.attributes('aria-label')?.includes('Virtual session'));
 expect(cell).toBeTruthy();await cell.trigger('click');await flushPromises();
 expect(state.scheduleEventEditForm.clientId).toBe(2273);
 expect(state.editorOfficeEventId).toBe(0);
 expect(state.editorAppointmentId).toBe(104);expect(state.editorClinicalSessionId).toBe(166);
 expect(state.editorSessionServiceCode).toBe('90834');
 expect(state.editorInfoServiceLabel).toContain('90834 + 99051');
 expect(state.editorInfoWhenDateLabel).toContain('Monday');
 expect(state.editorServiceLocationId).toBe(125);
 m.post.mockResolvedValue({data:{appointment:{id:104},sessions:[{id:166,clientId:2273}]}});
 const dialog=new DOMWrapper(document.body).get('.modal-backdrop--request');
 expect(wrapper.find('.modal-backdrop--request').exists()).toBe(false);
 const sessionTab=dialog.findAll('button').find(button=>button.text().includes('Session note'));
 expect(sessionTab).toBeTruthy();await sessionTab.trigger('click');await flushPromises();
 expect(m.post).toHaveBeenCalledWith('/appointments/104/context');
 expect(wrapper.findComponent({name:'OfficeEventSessionNotePanel'}).props()).toMatchObject({clinicalSessionId:166,officeEventId:0,clientId:2273,serviceCode:'90834'});
 const button=dialog.findAll('button').find(button=>button.text()==='Cancel / Missed session');
 expect(button).toBeTruthy();
 await button.trigger('click');await flushPromises();
 expect(state.appointmentChange.open.value).toBe(true);
 expect(m.get).toHaveBeenCalledWith('/appointments/104/change',{skipGlobalLoading:true});
 expect(state.appointmentChange.facts.eventType).toBe('canceled');
 expect(document.body.querySelector('[aria-labelledby="acw-title"]')?.textContent).toContain('What happened to this appointment?');
});

it('keeps quarter-hour clinical starts and a 45-minute service instead of replacing it during billing preview', async () => {
 const get=m.get.getMockImplementation();m.get.mockImplementation((url,...args)=>url==='/office-schedule/booking-metadata'?Promise.resolve({data:{serviceCodes:[{code:'90834',defaultDurationMinutes:45},{code:'90837',defaultDurationMinutes:60}]}}):get(url,...args));
 const state=await mount();state.selfScheduleAgencyOptions=[{id:450,organization_type:'agency',name:'Synthetic agency',feature_flags:{medicalBillingEnabled:true}}];state.selectedActionAgencyId=450;state.requestType='individual_session';state.showRequestModal=true;await flushPromises();
 state.modalDay='Monday';state.modalHour=9;state.modalStartHour=9;state.modalStartMinute=0;state.modalEndHour=10;state.modalEndMinute=0;
 state.editorPracticeCategory='mental_health';state.editorTenantServices=[{id:34,serviceCode:'90834',businessType:'mental_health',defaultDurationMinutes:45},{id:37,serviceCode:'90837',businessType:'mental_health',defaultDurationMinutes:60}];
 state.onEditorStartTime('09:15');await flushPromises();
 state.onEditorPrimaryServiceCode('90834');await flushPromises();
 expect(state.editorStartTime).toBe('09:15');expect(state.editorEndTime).toBe('10:00');expect(state.bookingServiceCode).toBe('90834');
 state.onEditorEndTime('10:15');await flushPromises();
 m.post.mockResolvedValue({data:{overflowApplied:true,effectiveServiceCode:'90837',units:1}});
 await state.refreshBookingUnitPreview();expect(state.bookingServiceCode).toBe('90834');expect(state.bookingUnitPreview).toContain('90837');
 state.onEditorEndTime('09:45');await flushPromises();
 expect(state.editorEndTime).toBe('09:45');expect(state.bookingServiceCode).toBe('90834');
 state.onEditorStartTime('10:15');await flushPromises();
 expect(state.editorStartTime).toBe('10:15');expect(state.editorEndTime).toBe('10:45');
});

it('loads the exact linked clinical session before permitting session-source entry', async () => {
 const state=await mount();state.requestType='edit_schedule_event';state.scheduleEventEditId=80;state.editorAppointmentId=20;
 state.scheduleEventEditForm={clientId:2273,startAt:'2026-10-12T09:15',endAt:'2026-10-12T10:00',agencyId:450,id:80};state.modalContext={officeEventId:999};
 m.post.mockResolvedValue({data:{appointment:{id:20},sessions:[{id:167,clientId:2273},{id:168,clientId:2274}]}});
 expect(state.editorOfficeEventId).toBe(0);
 expect(await state.ensureEditorClinicalContext()).toBe(true);
 expect(state.editorClinicalSessionId).toBe(167);expect(state.editorClinicalContextReady).toBe(true);
 state.scheduleEventEditForm={...state.scheduleEventEditForm,clientId:2274};
 expect(state.editorClinicalContextReady).toBe(false);
 expect(await state.ensureEditorClinicalContext()).toBe(true);expect(state.editorClinicalSessionId).toBe(168);
});

it('does not create an unlinked source or select another group client when context linking fails',async()=>{
 const state=await mount();state.requestType='edit_schedule_event';state.scheduleEventEditId=80;state.editorAppointmentId=20;
 state.scheduleEventEditForm={clientId:2273,startAt:'2026-10-12T09:15',endAt:'2026-10-12T10:00',agencyId:450};
 m.post.mockResolvedValue({data:{appointment:{id:20,clinicalSessionId:168},sessions:[{id:168,clientId:2274}]}});
 expect(await state.ensureEditorClinicalContext()).toBe(false);expect(state.editorClinicalContextReady).toBe(false);
 expect(state.editorClinicalContextError).toContain('for this client');
 expect(m.post.mock.calls.some(([url])=>url==='/clinical-notes/drafts')).toBe(false);
});


it('preserves edits when a delayed appointment hydration finishes after the user selected another service',async()=>{
 const state=await mount();state.editorAppointmentId=20;state.editorStatus='scheduled';state.editorStatusBaseline='scheduled';
 state.editorAppointmentBaseline={id:20,serviceCode:'90837',tenantServiceId:37,serviceLocationId:125,modality:'IN_PERSON'};
 state.editorTenantServiceId=34;state.bookingServiceCode='90834';state.editorServiceLocationId=125;state.editorModality='IN_PERSON';await flushPromises();
 const fallback=m.get.getMockImplementation();m.get.mockImplementation(async(url,...args)=>url==='/appointments/20'?{data:{appointment:{id:20,status:'scheduled',serviceCode:'90837',tenantServiceId:37,serviceLocationId:125,modality:'IN_PERSON'}}}:fallback(url,...args));
 await state.loadEditorReminders();expect(state.bookingServiceCode).toBe('90834');expect(state.editorTenantServiceId).toBe(34);expect(state.editorServiceLocationId).toBe(125);
 expect(state.editorAppointmentBaseline.serviceCode).toBe('90837');
});

it('keeps the appointment open if its pending session source cannot be saved before opening the full note',async()=>{
 const state=await mount();state.editorClinicalSessionId=167;
 const savePendingDraft=vi.fn().mockRejectedValue(new Error('Keep the unsaved source'));
 state.editorSessionNotePanel={savePendingDraft};
 await state.openEditorClinicalNote();expect(savePendingDraft).toHaveBeenCalledOnce();expect(state.scheduleEventEditError).toBe('Keep the unsaved source');
});


it('applies explicit service defaults repeatedly and preserves custom durations and saved opening times',async()=>{
 const state=await mount();state.requestType='individual_session';state.showRequestModal=true;await flushPromises();state.modalDay='Monday';state.modalHour=13;state.modalStartHour=13;state.modalStartMinute=15;state.modalEndHour=14;state.modalEndMinute=15;
 state.bookingMetadata={serviceCodes:[{code:'90832',defaultDurationMinutes:30,minDurationMinutes:16},{code:'90834',defaultDurationMinutes:45},{code:'90837',defaultDurationMinutes:60},{code:'CUSTOM',defaultDurationMinutes:55}],serviceLocations:[]};await flushPromises();
 for(const [code,end] of [['90832','13:45'],['90834','14:00'],['90837','14:15'],['90832','13:45'],['CUSTOM','14:10']]){state.onEditorPrimaryServiceCode(code);await flushPromises();expect(state.editorEndTime).toBe(end);expect(state.editorStartTime).toBe('13:15');}
 state.editorAppointmentId=88;state.editorHydratingAppointment=true;state.bookingServiceCode='90834';await flushPromises();expect(state.editorEndTime).toBe('14:10');state.editorHydratingAppointment=false;
 state.onEditorPrimaryServiceCode('90832');await flushPromises();expect(state.editorEndTime).toBe('13:45');
});

it('retains office identities through location projection and matches the requested physical office',async()=>{
 const state=await mount();state.requestType='individual_session';state.showRequestModal=true;await flushPromises();state.bookingMetadata={serviceCodes:[],serviceLocations:[{id:1,name:'Telehealth',placeOfService:'10'},{id:2,name:'Denver',placeOfService:'11',billing_office_location_id:701},{id:3,name:'Lakewood',placeOfService:'11',billingOfficeLocationId:702}]};
 state.editorModality='IN_PERSON';state.editorOfficeLocationId=702;await flushPromises();state.preferDefaultServiceLocation({force:true});expect(state.editorServiceLocationId).toBe(3);expect(state.editorServiceLocationOptions.find(row=>row.id===3).billingOfficeLocationId).toBe(702);
 state.editorOfficeLocationId=701;state.preferDefaultServiceLocation({force:true});expect(state.editorServiceLocationId).toBe(2);
});

it('defaults a new one-hour session to eligible 90837 without changing a saved service',async()=>{
 const state=await mount();
 // The catalog is shared for a booking context, so provide its response before opening.
 const fallback=m.get.getMockImplementation();m.get.mockImplementation(async(url,...args)=>url==='/office-schedule/booking-metadata'?{data:{serviceCodes:[{code:'90832',defaultDurationMinutes:30},{code:'90837',defaultDurationMinutes:60}],serviceLocations:[]}}:fallback(url,...args));
 state.requestType='individual_session';state.showRequestModal=true;state.modalHour=13;state.modalStartHour=13;state.modalStartMinute=0;state.modalEndHour=14;state.modalEndMinute=0;await flushPromises();state.bookingServiceCode='';
 await state.loadBookingMetadataForProvider();expect(state.bookingServiceCode).toBe('90837');expect(state.editorEndTime).toBe('14:00');
 expect(m.get.mock.calls.filter(([url])=>url==='/office-schedule/booking-metadata')).toHaveLength(1);
 state.editorAppointmentId=88;state.bookingServiceCode='90832';await state.loadBookingMetadataForProvider();expect(state.bookingServiceCode).toBe('90832');expect(state.editorEndTime).toBe('14:00');
});

it('paints native sessions and releases loading while Google is still pending', async () => {
  let finishGoogle;
  const native = {...summary, googleCalendarEnabled:true, googleSyncPending:true,
    scheduleEvents:[{id:11, kind:'PERSONAL_EVENT',clientId:42,clientName:'Jane Example',title:'Client session',agencyId:2,startAt:'2026-10-13T16:00:00Z',endAt:'2026-10-13T17:00:00Z'}]};
  const original = m.get.getMockImplementation();
  m.get.mockImplementation((url, config) => {
    if (!url.includes('/schedule-summary')) return original(url,config);
    if (config.params.skipGoogleSync === 'true') return Promise.resolve({data:native});
    return new Promise(resolve => {finishGoogle = resolve;});
  });
  const state = await mount(); await vi.advanceTimersByTimeAsync(30); await flushPromises();
  expect(state.loading).toBe(false); expect(state.summary.scheduleEvents[0].clientName).toBe('Jane Example'); expect(finishGoogle).toBeTypeOf('function');
  expect(m.get).toHaveBeenCalledWith('/users/7/schedule-summary',expect.objectContaining({params:expect.objectContaining({skipGoogleSync:'true',includeGoogleEvents:'false',includeGoogleBusy:'false'})}));
  finishGoogle({data:{...native,googleSyncPending:false,googleEvents:[{id:'external'}]}}); await flushPromises();
  expect(state.summary.googleEvents[0].id).toBe('external'); expect(state.loading).toBe(false);
});
it('keeps Google enrichment off for password accounts even with a saved overlay preference', async () => {
  const state = await mount(); state.googleEventsPreference=true; await vi.advanceTimersByTimeAsync(30); await flushPromises();
  const calls = m.get.mock.calls.filter(([url])=>url.includes('/schedule-summary'));
  expect(calls.every(([,config])=>config.params.skipGoogleSync==='true')).toBe(true);
  expect(state.googleCalendarEnabled).toBe(false); expect(state.showGoogleEvents).toBe(false);
});
it('opens an office-only canonical client session in the app editor instead of the company-event viewer', async () => {
  const state = await mount();
  state.summary={...summary,scheduleAgencyIds:[2],officeEvents:[{id:32,appointmentId:264,clinicalSessionId:320,clientId:42,clientName:'Jane Example',agencyId:2,providerId:7,assignedProviderId:7,roomId:10,buildingId:1,buildingName:'Windchime',roomLabel:'Office #10',startAt:'2026-10-13T16:00:00Z',endAt:'2026-10-13T17:00:00Z',status:'BOOKED',slotState:'ASSIGNED_BOOKED',canEdit:true}]};
  await flushPromises();
  const block=state.buildCellBlocks('Tuesday',10,0).find(block=>block.kind==='sevt');
  expect(block).toBeTruthy(); expect(block.eventId).toBe(-32);
  state.dispatchCellBlockAction(block,'Tuesday',10,0); await flushPromises();
  expect(state.showStackDetailsModal).toBe(false); expect(state.showRequestModal).toBe(true); expect(state.requestType).toBe('edit_schedule_event');
  expect(state.editorAppointmentId).toBe(264);
});
it('does not replace a newly selected week with a late Google reconciliation response', async()=>{
  let finishGoogle;
  const original=m.get.getMockImplementation();
  m.get.mockImplementation((url,config)=>{
    if(!url.includes('/schedule-summary'))return original(url,config);
    if(config.params.skipGoogleSync==='false')return new Promise(resolve=>{finishGoogle=resolve;});
    return Promise.resolve({data:{...summary,weekStart:config.params.weekStart,googleCalendarEnabled:config.params.weekStart==='2026-10-12',googleSyncPending:true}});
  });
  const state=await mount();await vi.advanceTimersByTimeAsync(30);await flushPromises();
  expect(finishGoogle).toBeTypeOf('function');
  state.weekStart='2026-10-19';await state.load({forceRefresh:true});
  finishGoogle({data:{...summary,googleCalendarEnabled:true,googleSyncPending:false,scheduleEvents:[{id:999,title:'Stale week'}]}});await flushPromises();
  expect(state.summary.weekStart).toBe('2026-10-19');expect(state.summary.scheduleEvents).toEqual([]);
});
it('keeps the owned room location when a session agency differs from its room reservation agency', async()=>{
 const state=await mount();
 const startAt='2026-10-13T16:00:00Z',endAt='2026-10-13T17:00:00Z';
 state.summary={...summary,scheduleAgencyIds:[2,3],scheduleEvents:[{id:11,kind:'PERSONAL_EVENT',clientId:42,appointmentId:264,agencyId:3,providerId:7,roomId:10,officeLocationId:1,modality:'IN_PERSON',startAt,endAt}],officeEvents:[{id:32,agencyId:2,assignedProviderId:7,roomId:10,buildingId:1,buildingName:'Windchime',roomNumber:10,startAt,endAt}]};
 state.mergeDiscoveredScheduleAgencies([2,3]);await flushPromises();state.activeScheduleAgencyIds=[3];await flushPromises();
 expect(state.summary.scheduleEvents).toHaveLength(1);expect(state.summary.scheduleEvents[0].locationLabel).toBe('Windchime · Office #10');
 expect(state.summary.officeEvents).toHaveLength(0);
});
it('returns to Calendars when a viewed coworker has no Google connection', async()=>{
 const state=await mount();state.summary={...summary,googleCalendarEnabled:true};
 state.toggleSettingsSection('feeds');await flushPromises();
 expect(state.activeSettingsSection).toBe('feeds');
 await wrapper.setProps({userId: 9});
 state.summary={...summary,providerId:9,googleCalendarEnabled:false};await flushPromises();
 expect(state.activeSettingsSection).toBe('calendars');
 expect(wrapper.find('[aria-controls="sched-settings-feeds"]').exists()).toBe(false);
});

async function openBookedOfficeChoice() {
 const state=await mount();state.viewMode='office_layout';state.selectedOfficeLocationId=8;await flushPromises();
 const slots=Array.from({length:6},(_,i)=>({id:40+i,eventId:40+i,date:'2026-10-18',hour:8+i,roomId:10,buildingId:8,state:'assigned_booked',bookedProviderId:7,assignedProviderId:7,roomNumber:10,roomLabel:'Office #10',buildingName:'Example office'}));
 state.officeGrid={location:{id:8},rooms:[{id:10,room_number:10}],slots};
 state.openOfficeOccupiedHourAction({key:'2026-10-18|11|10',dateYmd:'2026-10-18',dayName:'Sunday',hour:11,roomId:10,buildingId:8,slot:slots[3]});await flushPromises();return state;
}
it.each([['hour',[11]],['block',[8,9,10,11,12,13]]])('opens a booked office using the in-app %s choice',async(choice,hours)=>{
 const native=vi.spyOn(window,'confirm').mockImplementation(()=>{throw new Error('A browser dialog must not be used.');});
 try{const state=await openBookedOfficeChoice();expect(state.officeSelectionChoice.rows).toHaveLength(6);expect(state.showRequestModal).toBe(false);
 state.chooseOfficeSelection(choice);await flushPromises();expect(state.selectedActionSlots.map(row=>row.hour)).toEqual(hours);expect(state.showRequestModal).toBe(true);expect(native).not.toHaveBeenCalled();}finally{native.mockRestore();}
});
it('backs out of the booked-office choice without opening an editor or sending a request',async()=>{
 const state=await openBookedOfficeChoice();state.closeOfficeSelectionChoice();await flushPromises();expect(state.officeSelectionChoice).toBeNull();expect(state.selectedActionSlots).toEqual([]);expect(state.showRequestModal).toBe(false);expect(m.post).not.toHaveBeenCalled();
});
it('dismisses a pending office choice when its calendar context changes',async()=>{
 const state=await openBookedOfficeChoice();state.weekStart='2026-10-19';await flushPromises();expect(state.officeSelectionChoice).toBeNull();expect(state.showRequestModal).toBe(false);
});

it('queries the displayed timezone and ignores an older week response after navigation', async () => {
  const state=await mount();await vi.advanceTimersByTimeAsync(500);await flushPromises();
  const base=m.get.getMockImplementation(), pending=[];
  m.get.mockImplementation((url,options)=>url.includes('/schedule-summary') ? new Promise(resolve=>pending.push({options,resolve})) : base(url,options));
  const older=state.load({forceRefresh:true});await flushPromises();
  state.weekStart='2026-10-19';
  const newer=state.load({forceRefresh:true});await flushPromises();
  expect(pending).toHaveLength(2);
  expect(pending[1].options.params).toMatchObject({weekStart:'2026-10-19',timeZone:'America/Denver'});
  pending[1].resolve({data:{...summary,weekStart:'2026-10-19'}});await newer;
  pending[0].resolve({data:summary});await older;
  expect(state.summary.weekStart).toBe('2026-10-19');
});

it('keeps a cached week selected even when the previous week finishes loading later', async () => {
  const state=await mount();await vi.advanceTimersByTimeAsync(500);await flushPromises();
  const base=m.get.getMockImplementation();let finish;
  m.get.mockImplementation((url,options)=>url.includes('/schedule-summary') ? new Promise(resolve=>{finish=resolve;}) : base(url,options));
  const older=state.load({forceRefresh:true});await flushPromises();
  const nextWeek={...summary,weekStart:'2026-10-19'};
  setScheduleSummary(`7|all|2026-10-19|monday|${state.googleBusyPreference}|${state.googleEventsPreference}|false||tz:America/Denver`,nextWeek);
  state.weekStart='2026-10-19';await state.load();
  finish({data:summary});await older;
  expect(state.summary.weekStart).toBe('2026-10-19');
});

it('forces a new single-agency calendar read after saving while the older read is pending', async () => {
  const state=await mount();await vi.advanceTimersByTimeAsync(500);await flushPromises();
  await wrapper.setProps({mode:'admin',agencyId:2});await flushPromises();
  const base=m.get.getMockImplementation(),pending=[];
  m.get.mockImplementation((url,options)=>url.includes('/schedule-summary') ? new Promise(resolve=>pending.push(resolve)) : base(url,options));
  const older=state.load();await flushPromises();
  const fresh=state.load({forceRefresh:true});await flushPromises();
  expect(pending).toHaveLength(2);
  pending[1]({data:{...summary,updatedMarker:true}});await fresh;
  pending[0]({data:summary});await older;
  expect(state.summary.updatedMarker).toBe(true);
});


it('keeps week navigation and the current calendar usable throughout a slow refresh', async()=>{
 const state=await mount();await vi.advanceTimersByTimeAsync(500);await flushPromises();
 const base=m.get.getMockImplementation();let finish;
 m.get.mockImplementation((url,config)=>url.includes('/schedule-summary')?new Promise(r=>{finish=r;}):base(url,config));
 const refresh=state.load({forceRefresh:true});await flushPromises();
 expect(state.loading).toBe(false);expect(state.refreshingSchedule).toBe(true);expect(state.summary.weekStart).toBe('2026-10-12');
 const next=wrapper.find('button[aria-label="Next week"]');expect(next.attributes('disabled')).toBeUndefined();
 setScheduleSummary(`7|all|2026-10-19|monday|${state.googleBusyPreference}|${state.googleEventsPreference}|false||tz:America/Denver`,{...summary,weekStart:'2026-10-19'});
 await next.trigger('click');expect(state.summary.weekStart).toBe('2026-10-19');expect(state.loading).toBe(false);
 finish({data:summary});await refresh;expect(state.summary.weekStart).toBe('2026-10-19');
});
it('preloads adjacent weeks, reuses them on navigation, and warms onward from a cache hit', async()=>{
 const base=m.get.getMockImplementation();
 m.get.mockImplementation((url,config)=>url.includes('/schedule-summary')?Promise.resolve({data:{...summary,weekStart:config.params.weekStart}}):base(url,config));
 const state=await mount();await vi.advanceTimersByTimeAsync(850);await flushPromises();
 const reads=()=>m.get.mock.calls.filter(([url])=>url.includes('/schedule-summary'));
 expect(reads().map(([,c])=>c.params.weekStart)).toEqual(['2026-10-12','2026-10-19','2026-10-05']);
 state.nextWeek();await flushPromises();expect(state.summary.weekStart).toBe('2026-10-19');expect(state.loading).toBe(false);expect(reads()).toHaveLength(3);
 await vi.advanceTimersByTimeAsync(850);expect(reads().at(-1)[1].params.weekStart).toBe('2026-10-26');
 state.prevWeek();await flushPromises();expect(state.summary.weekStart).toBe('2026-10-12');expect(state.loading).toBe(false);
});
it('allows navigating away from an uncached week while its request is pending without painting the old week',async()=>{
 const state=await mount();await vi.advanceTimersByTimeAsync(500);await flushPromises();
 const base=m.get.getMockImplementation();let finish;
 m.get.mockImplementation((url,config)=>url.includes('/schedule-summary')?new Promise(r=>{finish=r;}):base(url,config));
 state.nextWeek();await flushPromises();expect(state.summary).toBeNull();expect(state.loading).toBe(true);
 const previous=wrapper.find('button[aria-label="Previous week"]');expect(previous.attributes('disabled')).toBeUndefined();
 await previous.trigger('click');expect(state.summary.weekStart).toBe('2026-10-12');expect(state.loading).toBe(false);
 finish({data:{...summary,weekStart:'2026-10-19'}});await flushPromises();expect(state.summary.weekStart).toBe('2026-10-12');
});

it('does not let an incidental cached read supersede an explicit refresh', async()=>{
 const state=await mount();await vi.advanceTimersByTimeAsync(500);await flushPromises();const base=m.get.getMockImplementation();let finish;
 m.get.mockImplementation((url,config)=>url.includes('/schedule-summary')?new Promise(r=>{finish=r;}):base(url,config));
 const refresh=state.load({forceRefresh:true});const watcherRead=state.load();
 finish({data:{...summary,marker:'updated'}});await Promise.all([refresh,watcherRead]);expect(state.summary.marker).toBe('updated');
});
it('polls quietly after freshness expires, without overlapping a slow current-week read',async()=>{
 vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout','setInterval','clearInterval']});
 const base=m.get.getMockImplementation();let currentReads=0,finish;
 m.get.mockImplementation((url,config)=>{
  if(!url.includes('/schedule-summary'))return base(url,config);
  if(config.params.weekStart===summary.weekStart && ++currentReads>1)return new Promise(r=>{finish=r;});
  return Promise.resolve({data:{...summary,weekStart:config.params.weekStart}});
 });
 const state=await mount();await vi.advanceTimersByTimeAsync(90000);expect(currentReads).toBe(1);
 await vi.advanceTimersByTimeAsync(45000);expect(currentReads).toBe(2);expect(state.loading).toBe(false);expect(state.refreshingSchedule).toBe(true);
 await vi.advanceTimersByTimeAsync(45000);expect(currentReads).toBe(2);finish({data:summary});await flushPromises();
});

it('keeps cached staff alerts for the selected week when another week finishes late',async()=>{
 const state=await mount();await vi.advanceTimersByTimeAsync(500);state.mergeDiscoveredScheduleAgencies([2]);
 const base=m.get.getMockImplementation();let finish;
 const currentWindowStart = new Date(`${summary.weekStart}T00:00:00`).toISOString();
 m.get.mockImplementation((url,config)=>url==='/appointments/staff-alerts' ? (config.params.windowStart === currentWindowStart?Promise.resolve({data:{alerts:[{appointmentId:1,text:'Current week'}]}}):new Promise(r=>{finish=r;})) : base(url,config));
 state.summary={...summary,scheduleAgencyIds:[2]};await state.loadScheduleStaffAlerts({type:'appointment-staff-alert-changed'});await flushPromises();
 state.summary={...summary,weekStart:'2026-10-19',scheduleAgencyIds:[2]};await flushPromises();expect(finish).toBeTypeOf('function');
 state.summary={...summary,scheduleAgencyIds:[2]};await flushPromises();expect(state.scheduleStaffAlerts[0].text).toBe('Current week');
 finish({data:{alerts:[{appointmentId:2,text:'Other week'}]}});await flushPromises();expect(state.scheduleStaffAlerts[0].text).toBe('Current week');
});

it('loads one team calendar across organizations, with no Google request or editor for busy-only entries', async () => {
  const state = await mount();
  const base = m.get.getMockImplementation();
  m.get.mockImplementation((url, config) => url === '/users/8/schedule-summary'
    ? Promise.resolve({ data: { ...summary, providerId: 8, googleCalendarEnabled: true, googleSyncPending: true,
      crossOrganizationBusy: [{ startAt: '2026-10-14T00:00:00Z', endAt: '2026-10-14T01:00:00Z' }] } })
    : base(url, config));
  await wrapper.setProps({ userId: 8, mode: 'admin', teamCalendar: true, agencyId: 2, agencyIds: [2, 3] });
  await vi.advanceTimersByTimeAsync(100);
  await flushPromises();
  const reads = m.get.mock.calls.filter(([url]) => url === '/users/8/schedule-summary');
  expect(reads).toHaveLength(1);
  expect(reads[0][1].params).toMatchObject({ teamCalendar: 'true', agencyId: 2, skipGoogleSync: 'true', includeGoogleBusy: 'false', includeGoogleEvents: 'false' });
  const block = state.buildCellBlocks('Tuesday', 18, 0).find(item => item.peerOnly);
  expect(block).toMatchObject({ peerOnly: true, canEdit: false, canReschedule: false, eventId: null });
  state.dispatchCellBlockAction(block, 'Tuesday', 18, 0);
  expect(state.showRequestModal).toBe(false);
});

it('keeps an explicit Google opt-out after reopening My Schedule through a different organization route', async () => {
  const state = await mount();
  await vi.advanceTimersByTimeAsync(100);
  state.googleBusyPreference = false;
  state.googleEventsPreference = false;
  await flushPromises();
  expect(JSON.parse(localStorage.getItem('schedule.overlayPrefs.v2:7:multi'))).toMatchObject({ showGoogleBusy: false, showGoogleEvents: false });
  wrapper.unmount();
  const reopened = await mount();
  await wrapper.setProps({ agencyId: 2 });
  await vi.advanceTimersByTimeAsync(100);
  expect(reopened.googleBusyPreference).toBe(false);
  expect(reopened.googleEventsPreference).toBe(false);
});

it('opens the bulk scheduler on the shared calendar and blocks editing on a read-only team calendar',async()=>{
 const state=await mount();state.openBulkScheduler();await flushPromises();
 expect(state.showBulkScheduler).toBe(true);state.bulkSchedulerAgencyId=2;await flushPromises();
 const planner=wrapper.findComponent({name:'ProviderDayPlanner'});expect(planner.exists()).toBe(true);expect(planner.props('providerId')).toBe(7);
 await wrapper.setProps({teamAvailabilityOnly:true});expect(state.canUseBulkScheduler).toBe(false);
});
it('retains day view on reload and uses the calendar timezone when Today crosses a browser date boundary',async()=>{
 vi.setSystemTime(new Date('2026-11-30T02:00:00Z'));
 localStorage.setItem('schedule.displayPrefs.v1:7',JSON.stringify({layoutDefaultsVersion:2,spanMode:'day',hideWeekend:false}));
 const state=await mount();state.goToTodayWeek();await flushPromises();
 expect(state.scheduleSpanMode).toBe('day');expect(state.focusedDays).toEqual(['Sunday']);expect(state.weekStart).toBe('2026-11-23');
 wrapper.unmount();wrapper=undefined;
 const again=await mount();again.goToTodayWeek();await flushPromises();expect(again.focusedDays).toEqual(['Sunday']);
});

it('submits every canonical appointment through durable background booking with a unique request ID',async()=>{
 const state=await mount();m.post.mockResolvedValueOnce({data:{kind:'booking_job',job:{id:'job-1',kind:'appointment_booking',status:'queued'}}});
 const result=await state.postScheduledAppointments({agencyId:2,providerUserId:7,modality:'TELEHEALTH',startAt:'2027-01-04T08:00:00',endAt:'2027-01-04T09:00:00',timeZone:'America/Denver'});
 expect(result.data.job.status).toBe('queued');expect(m.post).toHaveBeenCalledWith('/appointments',expect.objectContaining({backgroundBooking:true,clientRequestId:expect.stringMatching(/^[a-f0-9-]{36}$/i),reviewBookingConflicts:true}),{skipGlobalLoading:true});
});

it('shows a foreground code review on Save after correcting an existing unsigned past session',async()=>{
 const state=await mount();state.selfScheduleAgencyOptions=[{id:450,organization_type:'agency',feature_flags:{medicalBillingEnabled:true}}];state.selectedActionAgencyId=450;state.requestType='individual_session';state.showRequestModal=true;await flushPromises();
 state.editorHydratingAppointment=true;state.editorAppointmentId=101;state.editorPracticeCategory='mental_health';state.bookingServiceCode='90837';state.modalDay='Monday';state.modalStartHour=9;state.modalStartMinute=0;state.modalEndHour=10;state.modalEndMinute=0;state.editorAppointmentBaseline={id:101,hydrated:true,serviceCode:'90837',status:'scheduled'};await flushPromises();state.editorHydratingAppointment=false;
 state.onEditorEndTime('09:45');await flushPromises();
 expect(state.bookingDurationDecision).toBeNull();
 const saving=state.submitRequest();await flushPromises();
 expect(state.bookingDurationDecision).toMatchObject({minutes:45,currentCode:'90837',proposedCode:'90834'});expect(state.bookingServiceCode).toBe('90837');
 state.decideBookingDurationCode(true);await saving;await flushPromises();expect(state.bookingServiceCode).toBe('90834');expect(state.editorEndTime).toBe('09:45');
});
it('offers attendance choices for past clinical visits and confirmation only for a future visit',async()=>{
 const state=await mount();state.requestType='individual_session';state.showRequestModal=true;await flushPromises();state.editorPracticeCategory='mental_health';state.modalDay='Monday';state.modalStartHour=9;
 expect(state.editorPublicStatusOptions.some(row=>row.value==='confirmed')).toBe(false);expect(state.editorPublicStatusOptions.some(row=>row.value==='client_confirmed')).toBe(false);
 state.modalDay='Friday';await flushPromises();expect(state.editorPublicStatusOptions.some(row=>row.value==='confirmed')).toBe(true);expect(state.editorPublicStatusOptions.some(row=>row.value==='completed')).toBe(false);
});

async function clinicalDurationEdit({start='11:15',end='12:00',serviceCode='90834'}={}) {
 const state=await mount();
 const item={key:'duration-regression',eventId:80,eventKind:'PERSONAL_EVENT',appointmentId:20,providerId:7,agencyId:450,clientId:5,serviceCode:'90837',title:'Clinical session',startAt:'2026-10-12T17:00:00Z',endAt:'2026-10-12T18:00:00Z'};
 state.editorHydratingAppointment=true;
 state.requestType='edit_schedule_event';state.scheduleEventEditId=80;state.stackDetailsItems=[item];state.editorAppointmentId=20;
 state.modalHour=11;state.modalStartHour=11;state.modalStartMinute=0;state.modalEndHour=12;state.modalEndMinute=0;
 state.scheduleEventEditTimeZone='America/Denver';
 state.scheduleEventEditForm={title:'Clinical session',description:'Client id: 5',startAt:`2026-10-12T${start}`,endAt:`2026-10-12T${end}`,agencyId:450,clientId:5,isPrivate:false};
 state.editorStatus='scheduled';state.editorStatusBaseline='scheduled';state.bookingServiceCode=serviceCode;
 state.editorAppointmentBaseline={id:20,hydrated:true,serviceCode:'90837',tenantServiceId:37,serviceLocationId:12,modality:'IN_PERSON'};
 state.editorTenantServiceId=34;state.editorModality='IN_PERSON';state.editorServiceLocationId=12;
 await flushPromises();state.editorHydratingAppointment=false;
 expect(state.editorIsClinical).toBe(true);
 return {state,item};
}
it('reviews and saves the edited 11:15–12:00 session as 45 minutes and 90834 despite a stale 60-minute chooser',async()=>{
 const {state,item}=await clinicalDurationEdit();
 expect(state.modalSessionDurationMinutes).toBe(45);expect(state.modalDurationLabel).toBe('45 min');
 expect(state.bookingServiceSelectionIssue).not.toMatch(/60 minutes/);
 const saving=state.saveScheduleStackItem(item,{pastConfirmed:true});await flushPromises();
 expect(state.bookingDurationDecision).toBeNull();await saving;
 expect(state.appointmentMoveDraft).toMatchObject({appointmentId:20,newStartAt:'2026-10-12T11:15:00',newEndAt:'2026-10-12T12:00:00',timeZone:'America/Denver'});
 expect(m.patch).not.toHaveBeenCalled();
 await state.onSessionMoved({pendingApproval:false});await flushPromises();
 expect(m.patch).toHaveBeenCalledWith('/appointments/20',expect.objectContaining({serviceCode:'90834',tenantServiceId:34}),expect.anything());
});
it('uses the edited 30-minute interval when offering an explicit correction and lets the provider go back',async()=>{
 const {state}=await clinicalDurationEdit({start:'11:15',end:'11:45',serviceCode:'90837'});
 const review=state.reviewBookingDurationCode();await flushPromises();
 expect(state.bookingDurationDecision).toMatchObject({minutes:30,currentCode:'90837',proposedCode:'90832'});
 state.decideBookingDurationCode(false);expect(await review).toBe(false);
 expect(state.bookingServiceCode).toBe('90837');expect(state.editorEndTime).toBe('11:45');expect(m.patch).not.toHaveBeenCalled();
});
it('keeps an explicitly edited end time when the provider subsequently selects its service code',async()=>{
 const {state}=await clinicalDurationEdit();
 state.bookingMetadata={serviceCodes:[{code:'90834',defaultDurationMinutes:45}],serviceLocations:[]};
 state.onEditorEndTime('12:05');state.onEditorPrimaryServiceCode('90834');await flushPromises();
 expect(state.editorStartTime).toBe('11:15');expect(state.editorEndTime).toBe('12:05');expect(state.modalSessionDurationMinutes).toBe(50);
});

it('lets the provider finish changing time and service in either order before reviewing on Save',async()=>{
 const {state}=await clinicalDurationEdit();state.showRequestModal=true;await flushPromises();
 expect(state.editorIsClinical).toBe(true);
 state.bookingMetadata={serviceCodes:[{code:'90834',defaultDurationMinutes:45},{code:'90837',defaultDurationMinutes:60}],serviceLocations:[]};
 state.onEditorPrimaryServiceCode('90837');await flushPromises();
 expect(state.editorEndTime).toBe('12:15');expect(state.bookingDurationDecision).toBeNull();
 state.onEditorEndTime('12:00');await flushPromises();
 expect(state.modalSessionDurationMinutes).toBe(45);expect(state.bookingDurationDecision).toBeNull();
 state.onEditorPrimaryServiceCode('90834');await flushPromises();
 expect(state.bookingDurationDecision).toBeNull();expect(await state.reviewBookingDurationCode()).toBe(true);
});
it('accepts a service correction for the current interval without replacing a custom end time',async()=>{
 const {state}=await clinicalDurationEdit({end:'12:05',serviceCode:'90837'});
 state.editorTenantServices=[{id:34,serviceCode:'90834',defaultDurationMinutes:45,businessType:'mental_health'},{id:37,serviceCode:'90837',defaultDurationMinutes:60,businessType:'mental_health'}];
 const review=state.reviewBookingDurationCode();await flushPromises();
 expect(state.bookingDurationDecision).toMatchObject({minutes:50,proposedCode:'90834'});
 state.decideBookingDurationCode(true);expect(await review).toBe(true);
 expect(state.bookingServiceCode).toBe('90834');expect(state.editorTenantServiceId).toBe(34);
 expect(state.editorStartTime).toBe('11:15');expect(state.editorEndTime).toBe('12:05');
});

it.each([
 ['2026-10-13T23:30','2026-10-14T00:15',45],
 ['2026-11-01T01:30','2026-11-01T02:15',105],
 ['2026-10-12T11:15','2026-10-12T11:00',0]
])('calculates the actual edited interval %s to %s in its saved timezone',async(startAt,endAt,minutes)=>{
 const {state}=await clinicalDurationEdit();
 state.scheduleEventEditForm={...state.scheduleEventEditForm,startAt,endAt};await flushPromises();
 expect(state.modalSessionDurationMinutes).toBe(minutes);
 if(!minutes)expect(state.modalDurationLabel).toBe('—');
});
it('sends the edited minutes to billing preview without replacing the provider’s selected service',async()=>{
 const {state}=await clinicalDurationEdit();
 state.selfScheduleAgencyOptions=[{id:450,organization_type:'agency',name:'Synthetic agency',feature_flags:{medicalBillingEnabled:true}}];
 state.selectedActionAgencyId=450;state.showRequestModal=true;await flushPromises();
 m.post.mockResolvedValue({data:{units:1,effectiveServiceCode:'90834'}});
 await state.refreshBookingUnitPreview();await flushPromises();
 expect(m.post).toHaveBeenCalledWith('/medical-billing/service-codes/preview-units',{agencyId:450,serviceCode:'90834',minutes:45},expect.anything());
 expect(state.bookingServiceCode).toBe('90834');expect(state.bookingUnitPreview).toContain('45 min');
});

it('opens the particular training date from a calendar tile and from the overlapping event picker',async()=>{
  const state=await mount();
  const second={eventId:42,meetingSubtype:'training',eventKind:'TEAM_MEETING',label:'Second session',providerId:7};
  const third={...second,eventId:43,label:'Third session'};
  await state.openAppointmentEditInScheduleModal({item:second,items:[second,third],focusEventId:42});
  await flushPromises();
  let panel=wrapper.findComponent({name:'ScheduledTrainingPanel'});
  expect(panel.props()).toMatchObject({eventId:42,sessionOnly:true,showJoin:true,initialTitle:'Second session'});
  await state.pickScheduleEventForEdit(third);
  await flushPromises();
  panel=wrapper.findComponent({name:'ScheduledTrainingPanel'});
  expect(panel.props()).toMatchObject({eventId:43,sessionOnly:true,showJoin:true,initialTitle:'Third session'});
  panel.vm.$emit('cancelled');
  await flushPromises();
  expect(state.selectedTrainingEventId).toBeNull();
});
it('keeps verified publication services when the separate agency-wide booking check fails',async()=>{
  m.role='admin';
  const original=m.get.getMockImplementation();
  m.get.mockImplementation(async(url,options)=>{
    if(url!=='/appointments/booking-access')return original(url,options);
    if(options.params.scope==='agency')throw {response:{status:503}};
    return {data:{enabled:false,serviceOfferings:['counseling'],enabledPublicationServices:['counseling','tutoring']}};
  });
  const state=await mount();
  await wrapper.setProps({agencyId:2});
  await flushPromises();
  expect(state.editorServiceChoices).toEqual([{value:'counseling',label:'Counseling'}]);
  expect(state.clientSessionBookingEnabled).toBe(false);
});

it('lets the assigned provider prepare documentation after a reschedule request and distinguishes each visit end', async () => {
  const state = await mount();
  state.requestType = 'edit_schedule_event';
  state.scheduleEventEditId = 80;
  state.stackDetailsItems = [{ eventId:80,eventKind:'PERSONAL_EVENT',appointmentId:20,clientId:5,canEdit:true }];
  state.scheduleEventEditForm = { clientId:5 };
  state.editorAppointmentId = 20;
  state.editorStatusBaseline = 'reschedule_requested';
  state.editorAppointmentBaseline = { id:20, providerUserId:7, endAt:new Date(Date.now()-3600000).toISOString() };
  expect(state.editorCanPrepareClinicalSession).toBe(true);
  expect(state.editorPendingVisitEnded).toBe(true);
  state.editorAppointmentBaseline = { ...state.editorAppointmentBaseline, endAt:new Date(Date.now()+3600000).toISOString() };
  expect(state.editorPendingVisitEnded).toBe(false);
  state.editorStatusBaseline = 'rescheduled';
  expect(state.editorCanPrepareClinicalSession).toBe(false);
});
