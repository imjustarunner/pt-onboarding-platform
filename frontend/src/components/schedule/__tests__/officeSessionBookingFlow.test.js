import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DOMWrapper, flushPromises, shallowMount, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), push: vi.fn(async () => {}), user: null, agency: null }));
vi.mock('../../../services/api', () => ({ default: { get: mocks.get, post: mocks.post, patch: mocks.patch }, isApiRateLimited: () => false }));
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/innerstrength/dashboard', params: { organizationSlug: 'innerstrength' }, query: {} }), useRouter: () => ({ push: mocks.push, replace: vi.fn(), resolve: () => ({ href: '/dashboard' }) }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: mocks.user, isAuthenticated: true }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({
  currentAgency: mocks.agency || { id: 2, name: 'The Inner Strength Institute', slug: 'innerstrength', organization_type: 'agency', feature_flags: { hasClinicalOrg: true, medicalBillingEnabled: true }, logo_url: '/assets/branding/innerstrength-mark.png' },
  hydrateAgencyById:vi.fn(), fetchAgencies:vi.fn(async()=>[]), agencies: [{ id: 377, name: 'The Inner Strength Institute', slug: 'tisi', organization_type: 'agency', feature_flags: { hasClinicalOrg: true, medicalBillingEnabled: true } }], userAgencies: []
}) }));
import Grid from '../ScheduleAvailabilityGrid.vue';
import Header from '../AppointmentHeaderFields.vue';
import Logo from '../ScheduleAgencyLogo.vue';
import Preview from '../DefaultNotificationPreview.vue';
import SupervisionBody from '../SupervisionBody.vue';
import AppointmentScheduleCheck from '../AppointmentScheduleCheck.vue';

const serviceLocations = [
  { id: 51, name: 'Office', place_of_service: '11', location_kind: 'office_pos', billing_office_location_id: 88, physical_office_location_id: 8, billing_office_name: 'Main office', street_address: '123 Main St' },
  { id: 52, name: 'Virtual', place_of_service: '10', billing_office_location_id: 88, physical_office_location_id: 8 },
  { id: 53, name: "Client's home", place_of_service: '12', billing_office_location_id: 88, physical_office_location_id: 8 }
];
let wrapper;
beforeEach(() => {
  setActivePinia(createPinia()); localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks();
  mocks.user = { id: 7, role: 'super_admin' };mocks.agency=null;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-12T21:00:00Z'));
  mocks.get.mockImplementation(async (url, opts) => ({ data:
    url.includes('/booking-access') ? { enabled: true, serviceOfferings: opts?.params?.businessType === 'tutoring' ? ['tutoring'] : ['counseling', 'tutoring'] } :
    url.includes('/booking-locations') ? { serviceLocations } :
    url.includes('/booking-metadata') ? { meetingPolicy:{providerId:7,usesGoogleSso:false,externalLinksAllowed:true}, serviceLocations, serviceCodes: [{ code: '90837', label: 'Psychotherapy', allowedPlaceOfService: ['11', '12', '02', '10'] }] } :
    url === '/offices' ? [{ id: 8, name: 'Main office', agencyIds: [2, 377] }] :
    url.includes('agencies') ? [] : {}
  }));
  mocks.post.mockResolvedValue({ data: {} });
  mocks.patch.mockResolvedValue({ data: { ok: true } });
});
afterEach(async () => { wrapper?.unmount(); await flushPromises(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('shows session cadence, a header comment action and one cancellation entry',async()=>{
 const event={id:910,eventId:910,kind:'PERSONAL_EVENT',eventKind:'PERSONAL_EVENT',label:'Client session',agencyId:2,providerId:7,appointmentId:821,clientId:2031,canEdit:true,startAt:'2026-12-04T00:00:00Z',endAt:'2026-12-04T01:00:00Z',isClientSession:true};
 const appointment={id:821,agencyId:2,providerUserId:7,status:'scheduled',businessType:'mental_health',modality:'TELEHEALTH',serviceCode:'90837',sourceTimezone:'America/Denver',startAt:event.startAt,endAt:event.endAt,recurrenceSeriesId:'series',recurrenceFrequency:'BIWEEKLY'};
 const base=mocks.get.getMockImplementation();mocks.get.mockImplementation((path,...args)=>path==='/appointments/821'?Promise.resolve({data:{appointment}}):base(path,...args));
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'}}}});await flushPromises();const s=wrapper.vm.$.setupState;
 await s.openAppointmentEditInScheduleModal({item:event,dayName:'Thursday',hour:17});await flushPromises();
 expect(wrapper.findComponent({name:'AppointmentInfoPanel'}).props('recurrenceLabel')).toBe('Repeats · Every 2 weeks');
 expect(wrapper.get('.nr-head-context').findComponent({name:'SecureSessionCommentButton'}).props('appointmentId')).toBe(821);
 expect(wrapper.find('[data-testid="appointment-quick-note-btn"]').exists()).toBe(false);expect(wrapper.find('[data-testid="appointment-change-workflow-btn"]').exists()).toBe(false);
 expect(wrapper.findAll('button').filter(b=>b.text()==='Cancel / Missed session')).toHaveLength(1);
});

it.each(['provider','admin','support'])('keeps a December 3 Denver 5 PM appointment at 5 PM when a %s opens it',async role=>{
 mocks.user={id:7,role};mocks.agency={id:2,slug:'test',organization_type:'agency',timezone:'America/Denver'};
 const event={id:910,eventId:910,kind:'PERSONAL_EVENT',eventKind:'PERSONAL_EVENT',label:'Client session',agencyId:2,providerId:7,appointmentId:821,clientId:2031,canEdit:true,canReschedule:true,startAt:'2026-12-04T00:00:00Z',endAt:'2026-12-04T01:00:00Z',timeZone:'America/Denver',isClientSession:true};
 const appointment={id:821,agencyId:2,providerUserId:7,status:'scheduled',businessType:'mental_health',modality:'TELEHEALTH',serviceCode:'90837',sourceTimezone:'America/Denver',startAt:'2026-12-04 00:00:00',endAt:'2026-12-04 01:00:00',addonServiceCodes:['99051']};
 const base=mocks.get.getMockImplementation();mocks.get.mockImplementation((path,...args)=>path==='/appointments/821'?Promise.resolve({data:{appointment}}):base(path,...args));
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'},AppointmentScheduleCheck:false}}});await flushPromises();
 const s=wrapper.vm.$.setupState;s.weekStart='2026-11-30';s.summary={weekStart:'2026-11-30',scheduleEvents:[event]};await nextTick();
 expect(s.cellBlocks('Thursday',17,0).some(b=>b.appointmentId===821)).toBe(true);
 expect(s.cellBlocks('Thursday',10,0).some(b=>b.appointmentId===821)).toBe(false);
 expect(s.quarterClockLabel('2026-12-04T00:15:00Z')).toMatch(/^(5|17):15(?:\s*PM)?$/i);
 await s.openAppointmentEditInScheduleModal({item:event,dayName:'Thursday',hour:17});await flushPromises();
 expect(s.editorDateYmd).toBe('2026-12-03');expect(s.editorStartTime).toBe('17:00');
 expect(s.editorSavedSchedule.id).toBe(821);expect(wrapper.findComponent(AppointmentScheduleCheck).find('[role="alert"]').exists()).toBe(false);
 expect(mocks.patch).not.toHaveBeenCalled();expect(mocks.post).not.toHaveBeenCalled();
 event.startAt='2026-12-03T17:00:00Z';event.endAt='2026-12-03T18:00:00Z';
 await s.openAppointmentEditInScheduleModal({item:event,dayName:'Thursday',hour:10});await flushPromises();
 expect(s.editorStartTime).toBe('10:00');
 expect(wrapper.findComponent(AppointmentScheduleCheck).get('[role="alert"]').text()).toContain('different times');
 expect(mocks.patch).not.toHaveBeenCalled();expect(mocks.post).not.toHaveBeenCalled();
 event.calendarStartAt=event.startAt;event.calendarEndAt=event.endAt;event.calendarTimingMismatch=true;
 event.startAt='2026-12-04T00:00:00Z';event.endAt='2026-12-04T01:00:00Z';
 s.summary={weekStart:'2026-11-30',scheduleEvents:[{...event}]};await nextTick();
 const corrected=s.cellBlocks('Thursday',17,0).find(b=>b.appointmentId===821);expect(corrected).toBeTruthy();
 expect(s.cellBlocks('Thursday',10,0).some(b=>b.appointmentId===821)).toBe(false);
 await s.openAppointmentEditInScheduleModal({item:corrected,dayName:'Thursday',hour:17});await flushPromises();
 expect(s.editorStartTime).toBe('17:00');expect(s.editorEndTime).toBe('18:00');
 expect(wrapper.findComponent(AppointmentScheduleCheck).get('details').text()).toContain('Older calendar copy');
 expect(mocks.patch).not.toHaveBeenCalled();expect(mocks.post).not.toHaveBeenCalled();
});

it('uses the viewed provider’s reserved room when a staff member opens Book Session', async () => {
  wrapper = shallowMount(Grid, { props: { userId: 9, agencyId: 2 }, global: { stubs: { Teleport: true, RouterLink: true } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-11-23'; s.modalDay = 'Thursday'; s.modalHour = 11; s.modalStartHour = 11; s.modalEndHour = 12;
  s.selectedActionAgencyId = 2;
  s.modalContext = { agencyId: 2, dateYmd: '2026-11-26', hour: 11, officeLocationId: 8, roomId: 10, assignedProviderId: 9, slotState: 'ASSIGNED_BOOKED' };
  s.showRequestModal = true;
  await flushPromises();
  await s.onQuickActionSelect({ id: 'individual_session' });
  await flushPromises();
  expect(s.editorModality).toBe('IN_PERSON');
  expect(s.editorOfficeLocationId).toBe(8);
  expect(s.editorRoomId).toBe(10);
  expect(s.scheduleActorUserId).toBe(9);
});

async function openWholeOfficeBlockSession(dateYmd, recurrence) {
  mocks.user = { id: 7, role: 'provider' };
  mocks.agency = { id: 2, organization_type: 'agency', timezone: 'America/Denver' };
  const baseGet = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((url, ...args) => url.includes('/virtual-session-clients')
    ? Promise.resolve({ data: { clients: [{ id: 81, displayName: 'Synthetic assigned client' }] } })
    : baseGet(url, ...args));
  const track = vi.fn();
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2, weekStartYmd: dateYmd }, global: { stubs: {
    Teleport: false, RouterLink: true,
    ClinicalWorkspaceFrame: { template: '<div><slot /></div>' },
    ScheduleBookingJobs: { template: '<div/>', setup: (_, { expose }) => { expose({ track }); return {}; } }
  } } });
  await flushPromises();
  const state = wrapper.vm.$.setupState;
  state.viewMode = 'office_layout';
  state.selectedOfficeLocationId = 8;
  await flushPromises();
  const slots = [16, 17].map((hour, index) => ({
    id: 40 + index, eventId: 40 + index, date: dateYmd, hour, roomId: 10, buildingId: 8,
    state: 'assigned_available', assignedProviderId: 7, agencyId: 2, standingAssignmentId: 104,
    roomNumber: 10, assignedFrequency: 'WEEKLY', buildingTimezone: 'America/Denver'
  }));
  state.officeGrid = { location: { id: 8 }, rooms: [{ id: 10, room_number: 10 }], slots };
  state.openOfficeOccupiedHourAction({
    key: `${dateYmd}|16|10`, dateYmd, dayName: 'Monday', hour: 16, roomId: 10, buildingId: 8, slot: slots[0]
  });
  await flushPromises();
  expect(state.officeSelectionChoice.rows.map(slot => slot.hour)).toEqual([16, 17]);
  state.chooseOfficeSelection('block');
  await flushPromises();
  await state.onQuickActionSelect({ id: 'individual_session' });
  await flushPromises();
  state.modalStartHour = 16;
  state.modalStartMinute = 30;
  state.modalEndHour = 17;
  state.modalEndMinute = 30;
  state.virtualSessionSelectedClientIds = [81];
  await flushPromises();
  state.bookingServiceCode = '90837';
  state.editorRecurrenceFrequency = recurrence;
  if (recurrence === 'WEEKLY') {
    state.editorRecurrenceEndMode = 'count';
    state.editorRecurrenceOccurrenceCount = 3;
  }
  await nextTick();
  expect(state.bookingClassificationInvalidReason).toBe('');
  expect(state.primarySessionClientId).toBe(81);
  expect(state.editorStartTime).toBe('16:30');
  expect(state.editorEndTime).toBe('17:30');
  return { state, track };
}

const submittedOfficeBookings = () => mocks.post.mock.calls
  .filter(([path]) => path === '/office-schedule/booking-requests').map(([, payload]) => payload);

it.each([
  ['ONCE', '2026-12-14', '2026-12-15', undefined],
  ['WEEKLY', '2026-12-21', '2026-12-22', 3]
])('submits one %s booking for the exact edited time from the whole office block', async (recurrence, dateYmd, nextDay, bookedOccurrenceCount) => {
  const { state, track } = await openWholeOfficeBlockSession(dateYmd, recurrence);
  mocks.post.mockImplementation(async () => ({ data: { kind: 'booking_job',
    job: { id: `job-${submittedOfficeBookings().length}`, status: 'queued' } } }));
  const submit = new DOMWrapper(document.querySelector('.nr-btn-submit'));
  expect(submit.text()).toBe('Schedule session');
  await submit.trigger('click');
  await flushPromises();
  expect(state.modalError).toBe('');
  expect(submittedOfficeBookings()).toEqual([expect.objectContaining({
    agencyId: 2, requestedProviderId: 7, clientId: 81, officeLocationId: 8, roomId: 10,
    startAt: `${dateYmd}T23:30:00.000Z`, endAt: `${nextDay}T00:30:00.000Z`,
    recurrence, ...(bookedOccurrenceCount ? { bookedOccurrenceCount } : {}),
    asyncOwnedSession: true, backgroundBooking: true
  })]);
  if (!bookedOccurrenceCount) expect(submittedOfficeBookings()[0]).not.toHaveProperty('bookedOccurrenceCount');
  expect(track).toHaveBeenCalledExactlyOnceWith({ id: 'job-1', status: 'queued' }, expect.objectContaining({ restore: true }));
});

it('accepts one submission when Schedule session is activated twice before validation finishes', async () => {
  const { state, track } = await openWholeOfficeBlockSession('2026-12-14', 'ONCE');
  const job = { id: 'job-1', status: 'queued' };
  mocks.post.mockResolvedValue({ data: { kind: 'booking_job', job } });
  await Promise.all([state.submitRequest(), state.submitRequest()]);
  expect(submittedOfficeBookings()).toHaveLength(1);
  expect(track).toHaveBeenCalledExactlyOnceWith(job, expect.objectContaining({ restore: true }));
});

it('reuses the exact weekly request after the server response is lost', async () => {
  const { state, track } = await openWholeOfficeBlockSession('2026-12-21', 'WEEKLY');
  const job = { id: 'existing-job', status: 'queued' };
  mocks.post.mockRejectedValueOnce(new Error('Network disconnected after submission'))
    .mockResolvedValueOnce({ data: { kind: 'booking_job', job } });
  await state.submitRequest();
  expect(state.showRequestModal).toBe(true);
  expect(track).not.toHaveBeenCalled();
  const [original] = submittedOfficeBookings();
  expect(original.clientRequestId).toEqual(expect.any(String));
  await state.submitRequest();
  expect(submittedOfficeBookings()).toEqual([original, original]);
  expect(track).toHaveBeenCalledExactlyOnceWith(job, expect.objectContaining({ restore: true }));
});

it('shows only checked rooms and explains the wider room window', async () => {
  mocks.user = { id: 7, role: 'provider' };
  mocks.agency = { id: 2, organization_type: 'agency', timezone: 'America/Denver' };
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((url, ...args) => url.includes('/available-rooms-for-slot')
    ? Promise.resolve({ data: {
      rooms: [{ id: 8, label: 'Office #8' }], anyRoomAvailable: true, checkedOccurrences: 1,
      roomBlock: { startAt: '2026-12-10T00:00:00.000Z', endAt: '2026-12-10T02:00:00.000Z', timeZone: 'America/Denver', includesBuffer: true }
    } }) : base(url, ...args));
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2 }, global: { stubs: { Teleport: true, RouterLink: true } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-12-07';
  s.modalDay = 'Wednesday';
  s.modalHour = 17;
  s.modalStartHour = 17;
  s.modalEndHour = 18;
  s.modalContext = { agencyId: 2, dateYmd: '2026-12-09', hour: 17, officeLocationId: 8 };
  s.showRequestModal = true;
  await flushPromises();
  await s.onQuickActionSelect({ id: 'individual_session' });
  s.editorModality = 'IN_PERSON';
  s.modalStartMinute = 15;
  s.modalEndMinute = 15;
  s.editorOfficeLocationId = 8;
  s.editorPreferredRoomId = 99;
  s.editorAttachOfficeRequest = true;
  await flushPromises();
  expect(mocks.get).toHaveBeenCalledWith('/office-schedule/available-rooms-for-slot', expect.objectContaining({
    params: expect.objectContaining({ sessionBooking: true, providerId: 7, startAt: '2026-12-10T00:15:00.000Z', endAt: '2026-12-10T01:15:00.000Z' })
  }));
  expect(s.editorPreferredOpenRoomOptions.map(room => room.id)).toEqual([8]);
  expect(s.editorPreferredRoomId).toBe(0);
  expect(s.editorPreferredRoomsHint).toContain('5:00 PM to 7:00 PM');
  mocks.get.mockImplementation((url, ...args) => url.includes('/available-rooms-for-slot')
    ? Promise.reject(new Error('Room lookup unavailable')) : base(url, ...args));
  s.modalEndMinute = 30;
  await flushPromises();
  expect(s.editorPreferredOpenRoomOptions).toEqual([]);
  expect(s.editorAnySessionRoomAvailable).toBe(false);
  expect(s.editorPreferredRoomsHint).toContain('Could not verify room availability');
});

it('keeps appointment cadence separate and detects dates outside a biweekly reservation', async () => {
  const track = vi.fn();
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2 }, global: { stubs: { Teleport: false, RouterLink: true, ScheduleBookingJobs: {template:'<div/>',setup:(_, {expose})=>{expose({track});return {};}} } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-11-23'; s.modalDay = 'Thursday'; s.modalHour = 15; s.modalStartHour = 15; s.modalEndHour = 16;
  s.selectedActionAgencyId = 2;
  s.modalContext = { agencyId: 2, dateYmd: '2026-11-26', hour: 15, officeLocationId: 8, roomId: 10, assignedProviderId: 7, slotState: 'ASSIGNED_BOOKED', bookedFrequency: 'BIWEEKLY', frequencyLabel: 'Every 2 weeks', bookingActiveUntilDate: '2027-02-18', standingAssignmentId: 19 };
  s.showRequestModal = true;
  await flushPromises();
  s.bookingStripFrequency = 'BIWEEKLY'; s.bookingStripUntil = '2027-02-18'; s.bookingAccess = { enabled: true };
 expect(s.canBookFromGrid).toBe(true);
  s.scheduleEventOccurrenceCount = 2;
  s.onQuickActionSelect({ id: 'individual_session' });
  await flushPromises();
  expect(s.requestType).toBe('individual_session');
  expect(s.editorModality).toBe('IN_PERSON'); expect(s.bookingModality).toBe('IN_PERSON');
  expect(s.editorOfficeLocationId).toBe(8); expect(s.editorRoomId).toBe(10);
  expect(s.editorRecurrenceFrequency).toBe('ONCE');
  expect(s.editorRecurrenceUntilDate).toBe('');
  s.editorRecurrenceFrequency = 'WEEKLY';
  s.editorRecurrenceEndMode = 'count';
  s.editorRecurrenceOccurrenceCount = 2;
  await nextTick();
  expect(s.uncoveredReservationDates).toEqual(['2026-12-03']);
  s.editorRecurrenceFrequency = 'BIWEEKLY';
  s.editorRecurrenceEndMode = 'until';
  s.editorRecurrenceUntilDate = '2027-02-18';
  await nextTick();
  expect(s.uncoveredReservationDates).toEqual([]);
  expect(s.editorRecurrenceWeekdays).toEqual(['Thu']);
  expect(s.editorServiceLocationId).toBe(51); expect(s.bookingServiceLocationId).toBe(51);
  expect(s.editorServiceLocationOptions.map(row => row.id)).toEqual([51, 53]);
  expect(s.editorServiceLocationOptions[0].label).toContain('Main office');
  expect(s.editorServiceLocationOptions[0].label).toContain('123 Main St');
  s.virtualSessionSelectedClientIds = [81];
  await flushPromises(); // The catalog is now scoped to the selected client.
  s.bookingServiceCode = '90837';
  await nextTick();
  expect(s.bookingClassificationInvalidReason).toBe('');
  expect(s.normalizeBookingSelectionPayload()).toMatchObject({ agencyId: 2, clientId: 81, modality: 'IN_PERSON', serviceLocationId: 51 });
  s.editorNotificationMode = 'customizable';
  s.editorCustomReminders = [{id:'extra',channel:'email',offsetMinutes:60,message:'Arrive early',askConfirmation:true}];
  const job={id:'job-26',status:'queued',phase:'preparing',total:26,completed:0};
  mocks.post.mockResolvedValueOnce({data:{kind:'booking_job',job}});
  await s.submitRequest();
  expect(s.modalError).toBe('');
  expect(s.showRequestModal).toBe(false);expect(track).toHaveBeenCalledWith(job,{restore:true,clientLabel:'Client 81'});
  expect(mocks.get.mock.calls.some(([url])=>url.includes('/booking-jobs/job-26'))).toBe(false);
  expect(mocks.post).toHaveBeenCalledWith('/office-schedule/booking-requests', expect.objectContaining({
    agencyId: 2, clientId: 81, modality: 'IN_PERSON', serviceLocationId: 51,
    notificationMode:'customizable',customReminders:[expect.objectContaining({id:'extra',offsetMinutes:60,message:'Arrive early'})],
    officeLocationId: 8, roomId: 10, recurrence: 'BIWEEKLY', bookedOccurrenceCount: 7,
    startAt: '2026-11-26T22:00:00.000Z', endAt: '2026-11-26T23:00:00.000Z'
  }));
});

it('lets an admin edit the primary facilitator and add a cofacilitator while preserving the existing one', async () => {
  // Keep this permission test before the session in both runner time zones.
  vi.setSystemTime(new Date('2026-11-12T12:00:00Z'));
  mocks.user = { id: 507, role: 'admin' };
  const session = { id: 369, agencyId: 2, sessionType: 'group', supervisorUserId: 528, coFacilitatorUserId: 538, coFacilitatorUserIds: [538], startAt: '2026-11-13T01:00:00Z', endAt: '2026-11-13T02:00:00Z', modality: 'virtual', status: 'SCHEDULED' };
  const defaultGet = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((url, ...args) => url.includes('/schedule-summary') ? Promise.resolve({ data: { supervisionSessions: [session] } }) : defaultGet(url, ...args));
  wrapper = shallowMount(Grid, {
    props: { userId: 507, agencyId: 2 },
    global: { stubs: {
      Teleport: false, RouterLink: true,
      ClinicalWorkspaceFrame: { template: '<div><slot /></div>' },
      AppointmentEditorShell: { template: '<div><slot /></div>' }
    } }
  });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-11-09';
  s.summary = { supervisionSessions: [session] };
  s.openSupervisionEditInScheduleModal('Thursday', 18, 369, true);
  await flushPromises();
  expect(s.canSaveSelectedSupvSession).toBe(true);
  expect(s.supervisionFacilitatorUserId).toBe(528); expect(s.supervisionCoFacilitatorUserIds).toEqual([538]);
  const body = wrapper.findAllComponents(SupervisionBody).find(component => component.props('section') === 'details');
  expect(body.props('multipleCoFacilitators')).toBe(true);
  body.vm.$emit('update:coFacilitatorUserIds', [538, 507]);
  body.vm.$emit('update:facilitatorUserId', 507);
  await nextTick();
  expect(s.supervisionCoFacilitatorUserIds).toEqual([538]);
  body.vm.$emit('update:facilitatorUserId', 501);
  body.vm.$emit('update:coFacilitatorUserIds', [538, 507]);
  await nextTick();
  await s.saveSupvSession({ scope: 'single' });
  expect(s.supvModalError).toBe('');
  expect(mocks.patch).toHaveBeenCalledWith('/supervision/sessions/369', expect.objectContaining({ supervisorUserId: 501, coFacilitatorUserIds: [538, 507] }));
});

it('keeps session locations as a selector when the catalog is empty or loading', async () => {
  wrapper = mount(Header, { props: { bookSessionLayout: true, modality: 'IN_PERSON', locationOptionsLoading: true }, global: { stubs: { ScheduleAgencyLogo: true } } });
  expect(wrapper.get('fieldset.location-picker').element.disabled).toBe(true);
  expect(wrapper.text()).toContain('Loading locations');
  expect(wrapper.find('input[type="text"]').exists()).toBe(false);
  await wrapper.setProps({ locationOptionsLoading: false });
  expect(wrapper.text()).toContain('Billing settings');
});

it('uses the agency logo and falls back to its bundled mark if a logo fails', async () => {
  wrapper = mount(Logo, { props: { agencyId: 2, iconUrl: '/missing-icon.png' } });
  expect(wrapper.get('img').attributes('src')).toBe('/assets/branding/innerstrength-mark.png');
  await wrapper.get('img').trigger('error');
  expect(wrapper.get('img').attributes('src')).toBe('/missing-icon.png');
  await wrapper.get('img').trigger('error');
  expect(wrapper.get('img').attributes('src')).toBe('/assets/branding/innerstrength-favicon-v2.png');
});

it('previews configured notification timing and message text without sending', async () => {
  mocks.get.mockResolvedValue({ data: { settings: {
    platform: { channels: { email: 'available', sms: 'disabled' }, minRules: [] },
    channelsEnabled: { email: true },
    bookingConfirmation: { enabled: true, channels: ['email'], message: 'Your appointment is booked.' },
    standardReminder: { enabled: true, channels: ['email'], offsetValue: 2, offsetUnit: 'hours', message: 'Your session is coming up.' }
  } } });
  wrapper = mount(Preview, { props: { agencyId: 2 } });
  expect(mocks.get).not.toHaveBeenCalled();
  wrapper.get('details').element.open = true;
  await wrapper.get('details').trigger('toggle'); await flushPromises();
  expect(mocks.get).toHaveBeenCalledWith('/tenant-booking/agencies/2/session-notifications');
  expect(wrapper.text()).toContain('After booking'); expect(wrapper.text()).toContain('2 hours before');
  expect(wrapper.text()).toContain('Your appointment is booked.'); expect(wrapper.text()).toContain('Your session is coming up.');
  expect(mocks.post).not.toHaveBeenCalled();
});

async function openReservation() {
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2 }, global: { stubs: { Teleport: false, RouterLink: true, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' } } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-11-23'; s.modalDay = 'Thursday'; s.modalHour = 15; s.modalStartHour = 15; s.modalEndHour = 16;
  s.selectedActionAgencyId = 2;
  s.modalContext = { agencyId: 2, dateYmd: '2026-11-26', hour: 15, officeLocationId: 8, roomId: 10, roomLabel: 'Office #10', assignedProviderId: 7, slotState: 'ASSIGNED_BOOKED', bookedFrequency: 'WEEKLY', frequencyLabel: 'Weekly', standingAssignmentId: 19, officeEventId: 91 };
  s.showRequestModal = true;
  await flushPromises();
  s.syncBookingStripFromContext();
  await nextTick();
  return s;
}
it('shows reservation actions first and opens the editing fields explicitly', async () => {
  const s = await openReservation();
  const editor = new DOMWrapper(document.body).get('.modal-backdrop--request');
  const card = editor.get('[data-testid="selected-office-reservation"]');
  expect(card.text()).toContain('Thursday, November 26, 2026');
  expect(card.text()).toContain('3:00 PM–4:00 PM');
  expect(card.text()).toContain('Office #10');
  expect(editor.find('[data-testid="schedule-booking-meta"]').exists()).toBe(false);
  await card.findAll('button').find(button => button.text() === 'Edit room reservation').trigger('click');
  expect(editor.find('[data-testid="schedule-booking-meta"]').exists()).toBe(true);
  expect(editor.find('select[aria-label="Reservation edit scope"]').exists()).toBe(false);
  s.onModalStartTimeInput('16:00');
  await nextTick();
  s.onModalEndTimeInput('17:00');
  await nextTick();
  await s.saveBookingStripEdits();
  expect(s.bookingStripError).toBe('');
  expect(mocks.post).toHaveBeenCalledWith('/office-slots/8/assignments/19/reschedule',
    expect.objectContaining({ newHour: 16, blockHours: 1 }), expect.anything());
});
it('uses the selected session agency even when only the office owner agency is shown on the calendar', async () => {
  const s = await openReservation();
  s.selectedActionAgencyId = 377;
  await nextTick();
  s.onQuickActionSelect({ id: 'individual_session' }); await flushPromises();
  s.editorPracticeCategory = 'mental_health';
  // The assigned-client selector loads after the agency/service context changes.
  await flushPromises();
  s.bookingServiceCode = '90837'; s.bookingModality = 'IN_PERSON';
  s.bookingServiceLocationId = 51; s.virtualSessionSelectedClientIds = [81];
  await flushPromises();
  expect(s.editorAgencyId).toBe(377);
  expect(s.normalizeBookingSelectionPayload()).toMatchObject({ agencyId: 377 });
  expect(mocks.get).toHaveBeenCalledWith('/users/7/virtual-session-clients', expect.objectContaining({ params: expect.objectContaining({ agencyId: 377 }) }));
  await s.submitRequest();
  expect(s.modalError).toBe('');
  expect(mocks.post).toHaveBeenCalledWith('/office-schedule/booking-requests', expect.objectContaining({ agencyId: 377, clientId: 81 }));
});
it('selects the office as soon as locations arrive while the slower service catalog is still loading', async () => {
  const base = mocks.get.getMockImplementation();
  let resolveMetadata;
  const metadata = new Promise(resolve => { resolveMetadata = resolve; });
  mocks.get.mockImplementation((url, ...args) => url.includes('/booking-metadata') ? metadata : base(url, ...args));
  const s = await openReservation();
  s.onQuickActionSelect({ id: 'individual_session' }); await flushPromises();
  expect(s.bookingLocationsLoading).toBe(false); expect(s.bookingMetadataLoading).toBe(true);
  expect(s.editorServiceLocationId).toBe(51);
  expect(mocks.get.mock.calls.filter(([url]) => url.includes('/booking-locations'))).toHaveLength(1);
  resolveMetadata({ data: { serviceLocations, serviceCodes: [] } }); await flushPromises();
  await vi.waitFor(() => expect(s.bookingMetadataLoading).toBe(false), { timeout: 3000 });
});
it('shows one default delivery when platform and agency both set a 24-hour email reminder', async () => {
  mocks.get.mockResolvedValue({ data: { settings: {
    platform: { channels: { email: 'available' }, minRules: [{ channel: 'email', offsetValue: 24, offsetUnit: 'hours' }] },
    channelsEnabled: { email: true }, bookingConfirmation: { enabled: false },
    standardReminder: { enabled: true, channels: ['email'], offsetValue: 24, offsetUnit: 'hours', message: 'Practice reminder' }
  } } });
  wrapper = mount(Preview, { props: { agencyId: 377, dateYmd: '2026-11-26', startTime: '15:00', timezoneLabel: 'Mountain Time' } });
  wrapper.get('details').element.open = true;
  await wrapper.get('details').trigger('toggle'); await flushPromises();
  expect(wrapper.findAll('li')).toHaveLength(1); expect(wrapper.text()).toContain('Practice reminder');
});

it('shares catalog requests, isolates practices and retries failed reads', async () => {
  const { createBookingCatalogCache } = await import('../../../utils/bookingCatalogCache.js');
  let resolve;
  const get = vi.fn().mockImplementation(() => new Promise(done => { resolve = done; }));
  const read = createBookingCatalogCache({ get });
  const first = read('/locations', { agencyId: 377, providerId: 501 });
  const second = read('/locations', { agencyId: 377, providerId: 501 });
  expect(get).toHaveBeenCalledOnce();
  resolve({ data: { serviceLocations: [44] } });
  expect(await first).toEqual(await second);
  await read('/locations', { agencyId: 377, providerId: 501 }); expect(get).toHaveBeenCalledOnce();
  get.mockRejectedValueOnce(new Error('temporary failure'));
  await expect(read('/locations', { agencyId: 2, providerId: 501 })).rejects.toThrow('temporary failure');
  get.mockResolvedValue({ data: { serviceLocations: [1] } });
  expect(await read('/locations', { agencyId: 2, providerId: 501 })).toEqual({ serviceLocations: [1] });
  expect(get).toHaveBeenCalledTimes(3);
});

it('shows a saved office client appointment when the room-reservation layer is hidden',async()=>{
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:false,RouterLink:true}}});await flushPromises();const s=wrapper.vm.$.setupState;
 s.weekStart='2026-11-23';s.showMyRooms=false;s.summary={weekStart:'2026-11-23',officeEvents:[{id:18510,appointmentId:264,clientId:81,agencyId:2,_agencyId:2,buildingId:8,roomId:10,startAt:'2026-11-26T22:00:00Z',endAt:'2026-11-26T23:00:00Z',status:'BOOKED'}]};await nextTick();
 expect(s.summary.scheduleEvents).toEqual([expect.objectContaining({kind:'PERSONAL_EVENT',appointmentId:264,officeEventId:18510})]);
 const item={...s.summary.scheduleEvents[0],eventId:-18510,eventKind:'PERSONAL_EVENT'};expect(s.isEditableScheduleStackItem(item)).toBe(true);expect(s.isClientSessionScheduleEvent(item)).toBe(true);
 await s.openAppointmentEditInScheduleModal({item,dayName:'Thursday',hour:15});await flushPromises();expect(s.editorAppointmentId).toBe(264);
 expect(mocks.get.mock.calls.some(([url])=>String(url).includes('/schedule-events/-18510'))).toBe(false);
});


it('offers tutoring booking and both new/current-student openings without a clinical transition',async()=>{
 mocks.user={id:1496,role:'provider',workspaceServiceContext:{agencyId:453,canTutor:true,canClinical:false,learningOnly:true}};mocks.agency={id:453,slug:'nlu-qa-demo',organization_type:'agency',feature_flags:{qaSandbox:{program:'tutoring'}}};
 wrapper=shallowMount(Grid,{props:{userId:1496,agencyId:453},global:{stubs:{Teleport:false,RouterLink:true}}});await flushPromises();const s=wrapper.vm.$.setupState;
 expect(mocks.get).toHaveBeenCalledWith('/appointments/booking-access',expect.objectContaining({params:expect.objectContaining({agencyId:453,providerUserId:1496,businessType:'tutoring'})}));
 s.openAppointmentEditor({kind:'portal_intake',defaults:{availableForIntake:true}});await flushPromises();expect(s.editorOpeningServiceType).toBe('tutoring');expect(s.editorAvailableForIntake).toBe(true);expect(s.editorAvailableForSession).toBe(true);
 s.editingOpenSlot={virtualHoursId:246};s.openAppointmentEditor({mode:'edit',kind:'portal_intake',defaults:{serviceType:'tutoring',availableForIntake:true,availableForSession:false}});await flushPromises();expect(s.editorAvailableForSession).toBe(false);
 s.editorPracticeCategory='tutoring';s.editorTenantServices=[{id:320,businessType:'tutoring',serviceCode:'TUTORING',name:'Tutoring session',enrollmentLabel:'Tutoring — Math',defaultDurationMinutes:60}];await nextTick();expect(s.editorHeaderServiceOptions[0]).toMatchObject({id:320,name:'Tutoring — Math'});expect(s.editorHeaderServiceOptions[0].label).toContain('TUTORING');
 s.requestType='individual_session';await nextTick();s.editorPracticeCategory='tutoring';s.editorCanSetTutoringPrice=true;s.editorIndividualPrice={amountCents:100,reason:'Synthetic one-dollar session'};
 expect(s.normalizeBookingSelectionPayload().tutoringSessionPrice).toBeUndefined();
 s.editorPackageEntitlementId=77;expect(s.normalizeBookingSelectionPayload().packageEntitlementId).toBe(77);
 s.editorPackageEntitlementId=0;s.editorCanSetTutoringPrice=false;expect(s.normalizeBookingSelectionPayload().tutoringSessionPrice).toBeUndefined();
});
it('lets an admin open the booking chooser while requiring an eligible provider before submitting', async () => {
  mocks.user = { id: 1807, role: 'admin' };
  mocks.agency = { id: 453, slug: 'nlu-qa-demo', organization_type: 'agency', feature_flags: {} };
  const error = 'This provider cannot book clinical sessions for this practice.';
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((url, options) => url.endsWith('/booking-access')
    ? Promise.resolve({ data: options.params.scope === 'agency' ? { enabled: true } : { enabled: false, reason: error } })
    : base(url, options));
  wrapper = shallowMount(Grid, { props: { userId: 1807, agencyId: 453 }, global: { stubs: { Teleport: false, RouterLink: true } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  expect(mocks.get).toHaveBeenCalledWith('/appointments/booking-access', expect.objectContaining({
    params: expect.objectContaining({ agencyId: 453, providerUserId: 1807, businessType: 'any', scope: 'agency' })
  }));
  expect(s.clientSessionBookingEnabled).toBe(true);
  await s.onQuickActionSelect({ id: 'individual_session' });
  await s.submitRequest();
  expect(s.modalError).toBe(error);
  expect(mocks.post).not.toHaveBeenCalled();
});
it('uses Finley’s tutoring form and pricing capability when the viewer is the QA administrator',async()=>{
 mocks.user={id:1807,role:'admin'};mocks.agency={id:453,slug:'nlu-qa-demo',organization_type:'agency',feature_flags:{}};
 const base=mocks.get.getMockImplementation();mocks.get.mockImplementation((url,...args)=>url.includes('/booking-options')?Promise.resolve({data:{canSetTutoringSessionPrice:true,services:[{id:320,businessType:'tutoring',serviceCode:'TUTORING',name:'Math',defaultDurationMinutes:60,quotes:{TELEHEALTH:{amountCents:5000,rateCents:5000,rateUnit:'hour'}}}]}}):base(url,...args));
 wrapper=shallowMount(Grid,{props:{userId:1496,agencyId:453},global:{stubs:{Teleport:false,RouterLink:true}}});await flushPromises();const s=wrapper.vm.$.setupState;
 s.onQuickActionSelect({id:'individual_session'});await flushPromises();await s.loadEditorTenantServices();await nextTick();
 expect(s.editorPracticeCategory).toBe('tutoring');expect(s.editorIsLearning).toBe(true);expect(s.editorTenantServiceId).toBe(320);expect(s.editorCanSetTutoringPrice).toBe(true);
});

it.each([
 ['mental_health',''],['mental_health','https://video.example.test/counseling'],
 ['tutoring',''],['tutoring','https://video.example.test/tutoring']
])('books one NLU %s appointment with an optional external link (%s)',async(businessType,url)=>{
 mocks.agency={id:6,slug:'nlu',organization_type:'agency',feature_flags:{hasClinicalOrg:true,medicalBillingEnabled:true}};
 const base=mocks.get.getMockImplementation();
 mocks.get.mockImplementation((path,...args)=>path.includes('/virtual-session-clients')?Promise.resolve({data:{clients:[{id:81,full_name:'Synthetic Client'}]}}):path.includes('/booking-options')?Promise.resolve({data:{sessionOnly:true,clientSessionCategories:[businessType],services:[{id:320,businessType,serviceCode:businessType==='tutoring'?'TUTORING':'90837',name:'Configured service',defaultDurationMinutes:60}]}}):base(path,...args));
 mocks.post.mockImplementation(async(path,payload)=>({data:path==='/appointments'?{appointment:{id:821,agencyId:6,businessType,videoRoomMode:payload.videoRoomMode,externalMeetingUrl:payload.externalMeetingUrl||null,providerScheduleEventId:910}}:path.includes('counseling')?{meetUrl:'https://meet.google.com/abc-defg-hij'}:{}}));
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:6},global:{stubs:{Teleport:false,RouterLink:true}}});await flushPromises();
 const s=wrapper.vm.$.setupState;
 s.weekStart='2026-11-23';s.modalDay='Thursday';s.modalHour=15;s.modalStartHour=15;s.modalEndHour=16;s.selectedActionAgencyId=6;
 s.modalContext={agencyId:6,dateYmd:'2026-11-26',hour:15,assignedProviderId:7};s.showRequestModal=true;await flushPromises();
 s.onQuickActionSelect({id:'individual_session'});await flushPromises();
 s.editorPracticeCategory=businessType;s.editorModality='TELEHEALTH';s.bookingModality='TELEHEALTH';await flushPromises();
 s.editorTenantServices=[{id:320,businessType,serviceCode:businessType==='tutoring'?'TUTORING':'90837',name:'Configured service',defaultDurationMinutes:60}];
 s.editorTenantServiceId=320;await flushPromises();
 if(businessType==='tutoring')s.editorVideoRoomMode='external';
 s.editorExternalMeetingUrl=url;s.virtualSessionSelectedClientIds=[81];await flushPromises();s.bookingServiceCode=businessType==='tutoring'?'TUTORING':'90837';
 expect(s.editorExternalMeetingUrl).toBe(url);s.clientSessionBookingEnabled=true;await nextTick();
 expect(mocks.get).toHaveBeenCalledWith('/tenant-booking/agencies/6/booking-options',expect.objectContaining({params:expect.objectContaining({providerId:7,clientId:81,sessionOnly:'1'})}));
 expect({enabled:s.editorExternalMeetingsEnabled,agency:s.editorAgencyId,modality:s.editorModality,editing:s.isAppointmentEditMode,mode:s.editorVideoRoomMode}).toEqual({enabled:true,agency:6,modality:'TELEHEALTH',editing:false,mode:businessType==='tutoring'?'external':'google_meet'});expect(s.isQuarterHourRequestType).toBe(true);expect(s.submitActionLabel).toBe(businessType==='tutoring'?'Schedule':'Schedule & create Meet link');
 if (businessType === 'mental_health') await s.onEditorServiceLocationId(s.editorServiceLocationOptions[0].id);
 await s.submitRequest();await flushPromises();
 expect(s.modalError).toBe('');
 expect(mocks.post).toHaveBeenCalledWith('/appointments',expect.objectContaining({agencyId:6,providerUserId:7,videoRoomMode:businessType==='tutoring'?'external':'google_meet',participants:[expect.objectContaining({clientId:81})]}), {skipGlobalLoading:true});
 if(businessType==='mental_health'){
  expect(mocks.post.mock.calls.filter(([path])=>path.includes('counseling'))).toHaveLength(1);
  expect(s.virtualSessionScheduledSessionKey).toBe('google-meet-appointment:821');return;
 }
 expect(mocks.post.mock.calls.some(([path])=>path.includes('counseling'))).toBe(false);
 expect(s.virtualSessionScheduledSessionKey).toBe('external-appointment:821');expect(s.submitActionLabel).toBe(url?'Open external meeting':'Done');
 const open=vi.spyOn(window,'open').mockImplementation(()=>null);await s.submitRequest();
 expect(mocks.post.mock.calls.filter(([path])=>path==='/appointments')).toHaveLength(1);
 if(url)expect(open).toHaveBeenCalledWith(url,'_blank','noopener,noreferrer');else expect(s.showRequestModal).toBe(false);
});

it('opens an existing external appointment and saves an added link to that same appointment',async()=>{
 mocks.agency={id:6,slug:'nlu',organization_type:'agency',timezone:'America/Denver'};
 const event={id:910,eventId:910,kind:'PERSONAL_EVENT',eventKind:'PERSONAL_EVENT',label:'Virtual session',title:'Virtual session',agencyId:6,providerId:7,appointmentId:821,clientId:81,canEdit:true,startAt:'2026-11-26T22:00:00Z',endAt:'2026-11-26T23:00:00Z',timeZone:'America/Denver',isClientSession:true};
 const appointment={id:821,agencyId:6,providerUserId:7,status:'scheduled',businessType:'mental_health',modality:'TELEHEALTH',serviceCode:'90837',videoRoomMode:'external',externalMeetingUrl:null};
 const base=mocks.get.getMockImplementation();mocks.get.mockImplementation((path,...args)=>path==='/appointments/821'?Promise.resolve({data:{appointment}}):path==='/users/7/schedule-events/910'?Promise.resolve({data:{event}}):base(path,...args));
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:6},global:{stubs:{Teleport:false,RouterLink:true}}});await flushPromises();const s=wrapper.vm.$.setupState;
 s.weekStart='2026-11-23';await s.openAppointmentEditInScheduleModal({item:event,dayName:'Thursday',hour:15});await flushPromises();
 expect(s.editorAppointmentId).toBe(821);expect(s.editorVideoRoomMode).toBe('external');expect(s.editorExternalMeetingUrl).toBe('');
 s.editorExternalMeetingUrl='https://video.example.test/added';await nextTick();await s.saveScheduleStackItem(event,{scope:'single'});await flushPromises();
 expect(s.scheduleEventEditError).toBe('');expect(mocks.patch).toHaveBeenCalledWith('/appointments/821',expect.objectContaining({videoRoomMode:'external',externalMeetingUrl:'https://video.example.test/added'}),expect.any(Object));
 expect(s.officeReminderToast).toBe('Your session has been successfully updated.');
 expect(mocks.post.mock.calls.some(([path])=>path==='/appointments')).toBe(false);
});
it('does not offer external links for the scheduled SSO provider when booking staff have a different login policy',async()=>{
 mocks.agency={id:6,slug:'nlu',organization_type:'agency'};
 const base=mocks.get.getMockImplementation();mocks.get.mockImplementation((url,...args)=>url.includes('/booking-metadata')?Promise.resolve({data:{meetingPolicy:{providerId:7,usesGoogleSso:true,externalLinksAllowed:false},serviceCodes:[{code:'90837'}]}}):base(url,...args));
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:6},global:{stubs:{Teleport:false,RouterLink:true}}});await flushPromises();const s=wrapper.vm.$.setupState;
 s.weekStart='2026-11-23';s.selectedActionAgencyId=6;s.modalDay='Thursday';s.modalHour=15;s.modalEndHour=16;s.modalContext={agencyId:6,dateYmd:'2026-11-26',hour:15};s.showRequestModal=true;await flushPromises();
 s.onQuickActionSelect({id:'individual_session'});await flushPromises();expect(s.editorExternalMeetingsEnabled).toBe(false);expect(s.editorVideoRoomMode).toBe('google_meet');
});

it('preserves a manually entered 36-minute intake when choosing its service and renders its exact calendar span', async () => {
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2 }, global: { stubs: { Teleport: true, RouterLink: true } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-11-23';
  s.modalDay = 'Thursday';
  s.modalHour = 15;
  s.modalStartHour = 15;
  s.modalEndHour = 16;
  s.requestType = 'individual_session';
  await flushPromises();
  s.onEditorStartTime('15:07');
  s.onEditorEndTime('15:43');
  s.applyEditorServiceDuration({ serviceCode: '90791', defaultDurationMinutes: 60 });
  await nextTick();
  expect(s.editorStartTime).toBe('15:07');
  expect(s.editorEndTime).toBe('15:43');

  s.showQuarterDetail = false;
  s.summary = { weekStart: '2026-11-23', scheduleEvents: [{ id: 70, appointmentId: 71, clientId: 81,
    kind: 'PERSONAL_EVENT', startAt: '2026-11-26T22:07:00Z', endAt: '2026-11-26T22:43:00Z' },
    { id: 78, appointmentId: 79, clientId: 89,
      kind: 'PERSONAL_EVENT', startAt: '2026-11-26T23:05:00Z', endAt: '2026-11-26T23:17:00Z' }] };
  await nextTick();
  expect(s.cellBlocks('Thursday', 15, 0).find(block => block.appointmentId === 71)?.timedSlice?.heightPct).toBe(60);
  expect(s.cellBlocks('Thursday', 16, 0).find(block => block.appointmentId === 79)?.timedSlice?.heightPct).toBe(20);
});

it('adds a private personal event during an office reservation without editing the room', async () => {
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2 }, global: { stubs: { Teleport: true, RouterLink: true, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' } } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-11-23';
  s.modalDay = 'Thursday';
  s.modalHour = 8;
  s.modalStartHour = 8;
  s.modalEndHour = 9;
  s.modalContext = { agencyId: 2, dateYmd: '2026-11-26', hour: 8, officeEventId: 10,
    officeLocationId: 8, roomId: 20, assignedProviderId: 7, slotState: 'ASSIGNED_BOOKED' };
  s.modalActionSource = 'office_block';
  s.showRequestModal = true;
  await nextTick();
  const actions = wrapper.findAll('button').filter(button => button.text().includes('Add a personal plan'));
  expect(actions).toHaveLength(1);
  const [action] = actions;
  await action.trigger('click');
  await flushPromises();
  expect(s.requestType).toBe('personal_event');
  expect(s.scheduleEventAgencyScope).toBe(0);
  s.scheduleEventTitle = 'Personal reminder';
  s.onModalStartTimeInput('08:07');
  s.onModalEndTimeInput('08:19');
  await nextTick();
  await s.submitRequest();
  expect(s.modalError).toBe('');
  expect(mocks.post).toHaveBeenCalledExactlyOnceWith('/users/7/schedule-events', expect.objectContaining({
    agencyId: null, kind: 'PERSONAL_EVENT', title: 'Personal reminder', isPrivate: true,
    startAt: '2026-11-26T08:07:00', endAt: '2026-11-26T08:19:00', timeZone: 'America/Denver'
  }));
  expect(mocks.patch).not.toHaveBeenCalled();
});

it.each([
 ['Confirm room use', null, 'occupancy', {usage:'occupied',date:'2026-11-26'}],
 ['Cancel this date · Mark vacant', 'Mark vacant', 'occupancy', {usage:'vacant',date:'2026-11-26'}],
 ['Forfeit room now and forward', 'Forfeit reservation', 'forfeit', {acknowledged:true,scope:'future',date:'2026-11-26'}]
])('keeps %s in the room reservation card', async (label, confirm, path, payload) => {
  mocks.user={id:7,role:'provider'};
  wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'}}}});
  await flushPromises();
  const s=wrapper.vm.$.setupState;
  s.weekStart='2026-11-23';s.modalDay='Thursday';s.modalHour=10;s.modalStartHour=10;s.modalEndHour=11;
  s.modalContext={agencyId:2,officeLocationId:8,officeEventId:40,roomId:9,assignedProviderId:7,
    standingAssignmentId:19,slotState:'ASSIGNED_AVAILABLE',dateYmd:'2026-11-26'};
  s.modalActionSource='office_block';s.showRequestModal=true;
  await nextTick();
  await wrapper.get('[data-testid="selected-office-reservation"]').findAll('button')
    .find(button => button.text() === label).trigger('click');
  if (confirm) {
    expect(mocks.post).not.toHaveBeenCalled();
    await wrapper.get('[role="alertdialog"]').findAll('button').find(button => button.text() === confirm).trigger('click');
  }
  await flushPromises();
  expect(s.modalError).toBe('');
  expect(mocks.post).toHaveBeenCalledExactlyOnceWith('/office-slots/8/events/40/'+path,payload,{skipGlobalLoading:true});
});

it.each([['vacant','Assigned available · Vacant'], ['occupied','Assigned available · Occupied']])('reopens a reservation with the saved %s state', async (usage, label) => {
  mocks.user={id:7,role:'provider'};
  wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'}}}});
  await flushPromises();
  const s=wrapper.vm.$.setupState;
  s.modalDay='Thursday';s.modalStartHour=10;s.modalEndHour=11;s.modalHour=10;
  s.modalContext=s.buildModalContext({dayName:'Thursday',hour:10,dateYmd:'2026-11-26',roomId:9,slot:{
    agencyId:2,officeLocationId:8,officeEventId:40,roomId:9,assignedProviderId:7,
    standingAssignmentId:19,slotState:'ASSIGNED_AVAILABLE',roomOccupancy:usage
  }});
  s.modalActionSource='office_block';s.showRequestModal=true;
  await nextTick();
  const card=wrapper.get('[data-testid="selected-office-reservation"]');
  expect(card.classes()).toContain(`nr-selected-reservation--${usage}`);
  expect(card.text()).toContain(label);
});

it('shows vacancy on the calendar and lets the reservation close before the request finishes', async () => {
  mocks.user={id:7,role:'provider'};
  let complete;
  mocks.post.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'}}}});
  await flushPromises();
  const s=wrapper.vm.$.setupState;
  const event={id:40,agencyId:2,buildingId:8,roomId:9,assignedProviderId:7,standingAssignmentId:19,
    slotState:'ASSIGNED_AVAILABLE',startAt:'2026-11-26T17:00:00Z',endAt:'2026-11-26T18:00:00Z'};
  s.weekStart='2026-11-23';s.summary={providerId:7,weekStart:s.weekStart,officeEvents:[event]};
  s.modalDay='Thursday';s.modalHour=10;s.modalStartHour=10;s.modalEndHour=11;
  s.modalContext=s.buildModalContext({dayName:'Thursday',dateYmd:'2026-11-26',hour:10,roomId:9,slot:event});
  s.modalActionSource='office_block';s.showRequestModal=true;
  await nextTick();
  const save=s.changeSelectedRoomReservation('occupancy','vacant');
  await nextTick();
  expect(s.summary.officeEvents[0].roomOccupancy).toBe('vacant');
  expect(wrapper.get('[data-testid="selected-office-reservation"]').text()).toContain('Assigned available · Vacant');
  expect(s.submitting).toBe(false);
  s.closeModal();
  expect(s.showRequestModal).toBe(false);
  complete({data:{ok:true}});
  await save;
  expect(s.showRequestModal).toBe(false);
});

it('opens a direct conversation with the person borrowing the room', async () => {
  wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true}}});
  await flushPromises();
  const s=wrapper.vm.$.setupState;
  s.borrowedRoom={id:10,agencyId:2,name:'Test coworker',room:'Main office'};
  s.borrowedRoomDialog={close:vi.fn()};
  s.messageRoomBorrower();
  expect(mocks.push).toHaveBeenCalledWith({
    path:'/innerstrength/messages',
    query:{view:'workspace',agencyId:'2',openChatWith:'10',openChatWithName:'Test coworker'}
  });
});

it('offers one publication action and preselects in-person for an office reservation', async () => {
  wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true}}});
  await flushPromises();
  const s=wrapper.vm.$.setupState;
  s.modalContext={agencyId:2,officeLocationId:8,officeEventId:40,roomId:9,assignedProviderId:7,slotState:'ASSIGNED_BOOKED'};
  s.modalActionSource='office_block';s.showRequestModal=true;
  const openingActions=s.visibleQuickActions.filter(action=>['portal_intake','attach_open_for_booking'].includes(action.id));
  expect(openingActions.map(action=>action.id)).toEqual(['portal_intake']);
  await s.onQuickActionSelect(openingActions[0]);
  expect(s.editorOpenInPerson).toBe(true);
  expect(s.editorOpenVirtual).toBe(false);
  expect(s.editorAttachOfficeRequest).toBe(false);
});

it('offers available dates and keeps the original cadence when a provider skips an overlap',async()=>{
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true}}});
 await flushPromises();
 const s=wrapper.vm.$.setupState;
 const submit=vi.fn().mockRejectedValueOnce({response:{data:{error:{
  code:'REVIEW_BOOKING_CONFLICTS',review:'review-1',conflicts:[{date:'2026-12-10',reasons:['planned out']}],
  canBookAvailable:true,canOverlap:true,availableCount:2,requestedCount:3
 }}}}).mockResolvedValueOnce({data:{appointments:[{id:1},{id:2}],skippedDates:[{date:'2026-12-10',reasons:['planned out']}]}});
 const save=s.withBookingConflictReview({recurrence:'BIWEEKLY',occurrenceCount:3},submit);
 await flushPromises();
 expect(s.scheduleConfirmation.conflicts).toEqual([{date:'2026-12-10',reasons:['planned out']}]);
 expect(s.scheduleConfirmation.choices.map(choice=>choice.label)).toContain('Book all available dates');
 s.resolveScheduleConfirmation('available');
 await save;
 expect(submit).toHaveBeenLastCalledWith({
  recurrence:'BIWEEKLY',occurrenceCount:3,reviewBookingConflicts:true,bookingConflictChoice:'available',bookingConflictReview:'review-1'
 });
 expect(s.scheduleChangeNotice).toContain('Skipped');
});

it('marks room usage directly from the card and does not open the reservation editor',async()=>{
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2},global:{stubs:{Teleport:true,RouterLink:true}}});await flushPromises();
 const s=wrapper.vm.$.setupState;
 await s.updateRoomCardOccupancy({officeLocationId:8,officeEventId:91,dateYmd:'2026-11-24',hour:10},'vacant');
 expect(mocks.post).toHaveBeenCalledWith('/office-slots/8/events/91/occupancy',{usage:'vacant',date:'2026-11-24'},{skipGlobalLoading:true});
 expect(s.showRequestModal).toBe(false);
});

it('recovers the existing Google copy from Info and opens the scoped guardian account directly', async () => {
  const event = {
    id: 910, eventId: 910, kind: 'PERSONAL_EVENT', eventKind: 'PERSONAL_EVENT', label: 'Client session',
    agencyId: 2, providerId: 7, appointmentId: 821, clientId: 2031, canEdit: true, isClientSession: true,
    startAt: '2026-12-04T00:00:00Z', endAt: '2026-12-04T01:00:00Z'
  };
  const appointment = {
    id: 821, agencyId: 2, providerUserId: 7, status: 'scheduled', businessType: 'mental_health',
    modality: 'IN_PERSON', officeEventId: 45, startAt: event.startAt, endAt: event.endAt
  };
  const savedUrl = 'https://calendar.google.com/calendar/event?eid=example';
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((path, ...args) => path === '/appointments/821'
    ? Promise.resolve({ data: { appointment } })
    : base(path, ...args));
  mocks.post.mockResolvedValue({ data: { url: savedUrl, existing: false } });
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2 }, global: {
    stubs: { Teleport: true, RouterLink: true, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' } }
  } });
  await flushPromises();
  const state = wrapper.vm.$.setupState;
  state.rawSummary = { providerId: 7, googleCalendarEnabled: true, scheduleEvents: [event] };
  await state.openAppointmentEditInScheduleModal({ item: event, dayName: 'Thursday', hour: 17 });
  await flushPromises();
  expect(mocks.post).not.toHaveBeenCalled();
  await wrapper.findAll('button').find(button => button.text() === 'Recover Google Calendar copy').trigger('click');
  await flushPromises();
  expect(mocks.post).toHaveBeenCalledExactlyOnceWith('/appointments/821/google-calendar-copy/recover', {}, { skipGlobalLoading: true });
  expect(wrapper.findAll('a').find(link => link.text() === 'View Google Calendar copy').attributes('href')).toBe(savedUrl);
  wrapper.findComponent({ name: 'AppointmentInfoPanel' }).vm.$emit('open-guardian', 52);
  expect(mocks.push).toHaveBeenCalledWith({
    path: '/innerstrength/admin/users/52',
    query: { agencyId: '2', tab: 'account', section: 'workspace-security' }
  });
});

it('shows an assigned-client selector when Book session opens directly from the schedule', async () => {
 mocks.user = { id: 7, role: 'provider' };
 const base = mocks.get.getMockImplementation();
 mocks.get.mockImplementation((url, ...args) => url.includes('/virtual-session-clients')
  ? Promise.resolve({ data: { clients: [{ id: 81, displayName: 'Synthetic assigned client' }] } }) : base(url, ...args));
 wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2 }, global: { stubs: { Teleport: false, RouterLink: true, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' }, AppointmentEditorShell: false, AppointmentHeaderFields: false } } });
 await flushPromises();
 const s = wrapper.vm.$.setupState;
 s.bookingAccess = { enabled: true };
 expect(s.canBookFromGrid).toBe(true);
 s.openUnifiedBookingPanel(); await flushPromises();
 expect(s.showRequestModal).toBe(true); expect(s.requestType).toBe('individual_session'); expect(s.editorShowParticipant).toBe(true);
 const selector = document.querySelector('#appointment-primary-client') || wrapper.find('#appointment-primary-client').element;
 expect(selector).toBeTruthy(); expect(selector.textContent).toContain('Synthetic assigned client');
 selector.value = '81'; selector.dispatchEvent(new Event('change', { bubbles: true })); await flushPromises();
 expect(s.primarySessionClientId).toBe(81);
 expect(mocks.post).not.toHaveBeenCalled();
});

it('shows the 5:15–6:15 client session and usable room edges inside a 5–7 reservation',async()=>{
 mocks.user={id:7,role:'provider'};
 wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2,weekStartYmd:'2026-12-07'},global:{stubs:{Teleport:true,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'}}}});await flushPromises();
 const s=wrapper.vm.$.setupState;
 const visit={id:910,kind:'PERSONAL_EVENT',appointmentId:821,officeEventId:45,agencyId:2,clientId:81,clientName:'Synthetic client',providerId:7,officeLocationId:8,roomId:10,modality:'IN_PERSON',startAt:'2026-12-10T00:15:00Z',endAt:'2026-12-10T01:15:00Z'};
 const room={id:45,agencyId:2,appointmentId:821,clientId:81,clientName:'Synthetic client',assignedProviderId:7,bookedProviderId:7,buildingId:8,buildingName:'Main office',roomId:10,roomLabel:'Office #10',startAt:'2026-12-10T00:00:00Z',endAt:'2026-12-10T02:00:00Z',appointmentStartAt:visit.startAt,appointmentEndAt:visit.endAt,slotState:'ASSIGNED_BOOKED',status:'BOOKED'};
 s.summary={providerId:7,scheduleAgencyIds:[2],weekStart:'2026-12-07',scheduleEvents:[visit],officeEvents:[room]};s.selectedOfficeLocationId=8;await flushPromises();
 const before=s.buildCellBlocks('Wednesday',17,0,false,true).find(b=>b.isOfficeBuffer);
 const after=s.buildCellBlocks('Wednesday',18,0,false,true).find(b=>b.isOfficeBuffer);
 expect(before).toMatchObject({kind:'oa',officeStatus:'reserved',startAt:'2026-12-10T00:00:00.000Z',endAt:'2026-12-10T00:15:00.000Z',roomQuickContext:null});
 expect(after).toMatchObject({kind:'oa',officeStatus:'reserved',startAt:'2026-12-10T01:15:00.000Z',endAt:'2026-12-10T02:00:00.000Z'});
 expect(before.timedSlice).toMatchObject({topPct:0,heightPct:25});expect(after.timedSlice).toMatchObject({topPct:25,heightPct:75});
 const client=s.buildCellBlocks('Wednesday',17,0,false,true).find(b=>b.appointmentId===821);
 expect(client).toMatchObject({startAt:visit.startAt,endAt:visit.endAt});
 mocks.post.mockClear();s.onCellBlockClick({preventDefault(){},stopPropagation(){}},after,'Wednesday',18,0);await flushPromises();
 expect(s.showRequestModal).toBe(true);
 expect(s.modalContext).toMatchObject({ roomId:10, officeLocationId:8 });
 expect(s.sessionReservationContext).toMatchObject({ roomId:10, officeLocationId:8 });
 expect(s.editorModality).toBe('IN_PERSON');
 expect(s.effectiveModalStartHour).toBe(18);
 expect(s.modalStartMinute).toBe(15);
 expect(mocks.post).not.toHaveBeenCalled();
 s.setScheduleSpanMode('agenda');s.focusedDays=['Wednesday'];await flushPromises();
 expect(s.agendaItems.filter(b=>b.isOfficeBuffer)).toHaveLength(2);
 expect(s.agendaItems.find(b=>b.appointmentId===821)).toMatchObject({startAt:visit.startAt,endAt:visit.endAt});
 expect(s.rawSummary.officeEvents[0]).toEqual(room);
});

it('opens the selected 4:30 quarter hour in the reserved room under the provider’s only enabled agency', async () => {
  mocks.agency = { id: 2, name: 'Practice A', slug: 'itsco', organization_type: 'agency', timezone: 'America/Denver' };
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation(async (path, config) => path === '/appointments/booking-access'
    ? { data: { enabled: config.params.agencyId === 377 && config.params.providerUserId === 9, serviceOfferings: ['counseling'] } }
    : base(path, config));
  wrapper = shallowMount(Grid, { props: { userId: 9, agencyId: 2, agencyIds: [2, 377], weekStartYmd: '2026-12-07' },
    global: { stubs: { Teleport: true, RouterLink: true } } });
  await flushPromises();
  const state = wrapper.vm.$.setupState;
  const slot = { id: 46, agencyId: 2, bookedProviderId: 9, assignedProviderId: 9, buildingId: 8, roomId: 12,
    roomReservationSegment: true, slotState: 'ASSIGNED_BOOKED', status: 'BOOKED',
    startAt: '2026-12-10T23:30:00Z', endAt: '2026-12-11T00:00:00Z', buildingTimezone: 'America/Denver' };
  state.summary = { providerId: 9, scheduleAgencyIds: [2, 377], weekStart: '2026-12-07', scheduleEvents: [], officeEvents: [slot] };
  await flushPromises();
  state.onScheduleCellPlusClick('Thursday', 16, null, 30);
  await flushPromises();
  expect(state.requestType).toBe('individual_session');
  expect(state.editorAgencyId).toBe(377);
  expect(state.scheduleActorUserId).toBe(9);
  expect(state.editorStartTime).toBe('16:30');
  expect(state.editorEndTime).toBe('17:30');
  expect(state.editorOfficeLocationId).toBe(8);
  expect(state.editorRoomId).toBe(12);
  expect(state.editorModality).toBe('IN_PERSON');
  expect(mocks.agency.id).toBe(2);
});

it('lets staff change the booking agency inside the room chooser while retaining room actions', async () => {
  mocks.agency = { id: 2, name: 'Practice A', slug: 'itsco', organization_type: 'agency', timezone: 'America/Denver' };
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation(async (path, config) => path === '/appointments/booking-access'
    ? { data: { enabled: config.params.agencyId === 377, reason: 'No assigned service in this agency', serviceOfferings: ['counseling'] } }
    : base(path, config));
  wrapper = mount(Grid, { props: { userId: 9, agencyId: 2, agencyIds: [2, 377], weekStartYmd: '2026-12-07' },
    global: { stubs: { Teleport: true, RouterLink: true } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  await s.openSlotActionModal({ dayName: 'Thursday', hour: 16, minute: 30, roomId: 12, actionSource: 'office_block',
    slot: { id: 46, roomId: 12, buildingId: 8, assignedProviderId: 9, standingAssignmentId: 32,
      slotState: 'ASSIGNED_AVAILABLE', status: 'RELEASED', agencyId: 2, assignedFrequency: 'WEEKLY',
      startAt: '2026-12-10T23:30:00Z', endAt: '2026-12-11T00:00:00Z' } });
  await flushPromises();
  const card = wrapper.get('[data-testid="selected-office-reservation"]');
  expect(card.text()).toContain('Edit room reservation');
  expect(card.text()).toContain('4:30 PM–5 PM');
  await card.get('select').setValue(377);
  await flushPromises();
  expect({
    options: card.findAll('select option').map(option => option.element.value),
    selected: s.selectedActionAgencyId,
    access: s.clientSessionBookingEnabled,
    checks: mocks.get.mock.calls.filter(([path]) => path === '/appointments/booking-access').map(([, config]) => config.params.agencyId)
  }).toMatchObject({ options: ['2', '377'], selected: 377, access: true, checks: expect.arrayContaining([377]) });
  expect(s.roomSessionAction?.disabledReason).toBe('');
  const book = wrapper.get('[data-testid="selected-office-reservation"]').findAll('button')
    .find(button => button.text() === 'Book a session in this room');
  expect(book?.element.disabled).toBe(false);
  await book.trigger('click');
  await flushPromises();
  expect(s.editorAgencyId).toBe(377);
  expect(s.scheduleActorUserId).toBe(9);
  expect(s.editorRoomId).toBe(12);
  expect(s.editorStartTime).toBe('16:30');
});
