import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount, shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: { get: m.get, post: m.post, patch: m.patch }, isApiRateLimited: () => false }));
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/dashboard', params: {}, query: {} }), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), resolve: () => ({ href: '/dashboard' }) }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 501, role: 'provider' }, isAuthenticated: true }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2, name: 'Test', slug: 'test', organization_type: 'agency', timezone: 'America/Denver' }, agencies: [], userAgencies: [] }) }));
import Panel from '../AppointmentReschedulePanel.vue';
import Grid from '../ScheduleAvailabilityGrid.vue';
import { invalidateScheduleSummaryCacheForUser } from '../../../utils/scheduleSummaryCache.js';
let wrapper;
const info = { appointmentId: 18141, timeZone: 'America/Denver', hasSeries: true, canMoveSeries: true, inPerson: true, requiresOfficeRoom: true,
  startAt: '2026-11-18T00:00:00Z', endAt: '2026-11-18T01:00:00Z' };
beforeEach(() => {
  vi.clearAllMocks(); setActivePinia(createPinia()); localStorage.clear(); sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-18T15:00:00Z'));
  m.get.mockImplementation(async url => ({ data: url.endsWith('/reschedule') ? info : url.includes('agencies') ? [] : {} }));
  m.post.mockImplementation(async url => ({ data: url.endsWith('/options') ? { rooms: [{ id: 10, label: 'Your room', needsRequest: false }], selectedRoomId: 10 } : { ok: true } }));
  m.patch.mockResolvedValue({ data: { ok: true } });
});
afterEach(async () => { wrapper?.unmount(); await flushPromises(); invalidateScheduleSummaryCacheForUser(501); vi.restoreAllMocks(); vi.useRealTimers(); });

it('requires an occurrence choice, uses the destination reservation, and moves the existing appointment', async () => {
  wrapper = mount(Panel, { props: { appointmentId: 18141, initialStart: '2026-11-19T17:00:00', initialEnd: '2026-11-19T18:00:00' } });
  await flushPromises();
  expect(wrapper.text()).toContain('The selected room is assigned to the provider');
  expect(wrapper.get('button').element.disabled).toBe(true);
  await wrapper.get('select').setValue('single');
  await wrapper.get('button').trigger('click'); await flushPromises();
  expect(m.post).toHaveBeenCalledWith('/appointments/18141/reschedule', expect.objectContaining({ startAt: '2026-11-19T17:00:00', endAt: '2026-11-19T18:00:00', scope: 'single', roomId: 10, expectedStartAt: info.startAt }), expect.anything());
  expect(wrapper.emitted('saved')[0][0]).toMatchObject({ rescheduled: true, ok: true });
  expect(m.post.mock.calls.some(([url]) => url === '/appointments')).toBe(false);
});

it('checks a move as soon as the form opens, preserves the duration, and explains missing assigned rooms', async () => {
  m.post.mockImplementation(async url => ({ data: url.endsWith('/options') ? { rooms: [], selectedRoomId: null } : { ok: true } }));
  wrapper = mount(Panel, { props: { appointmentId: 18141 } }); await flushPromises();
  expect(m.post).toHaveBeenCalledWith('/appointments/18141/reschedule/options',
    { startAt: '2026-11-17T17:00:00', endAt: '2026-11-17T18:00:00' }, expect.anything());
  await wrapper.findAll('input')[0].setValue('2026-11-19T17:00'); await flushPromises();
  expect(wrapper.findAll('input')[1].element.value).toBe('2026-11-19T18:00');
  expect(wrapper.text()).toContain('No assigned room covers the appointment time.');
  expect(wrapper.findAll('select').some(element => element.element.options.length === 0)).toBe(false);
  expect(wrapper.findAll('button').find(button => button.text() === 'Move session').element.disabled).toBe(true);
  m.post.mockResolvedValueOnce({ data: { rooms: [{ id: 17, label: 'Assigned office · Room 4' }], selectedRoomId: 17 } });
  await wrapper.findAll('button').find(button => button.text() === 'Check assigned rooms again').trigger('click');
  await flushPromises();
  expect(wrapper.findAll('select').some(element => element.text().includes('Assigned office · Room 4'))).toBe(true);
});

it('shows the additional hour and sends approval only when moving the exact visit', async () => {
  const extensionWindow = { startAt: '2026-12-22T01:00:00.000Z', endAt: '2026-12-22T02:00:00.000Z' };
  m.post.mockImplementation(async url => ({ data: url.endsWith('/options')
    ? { rooms: [{ id: 11, label: 'Windchime · Room 11', extensionWindow }], selectedRoomId: 11 }
    : { ok: true } }));
  wrapper = mount(Panel, { props: { appointmentId: 18141, initialStart: '2026-12-21T17:15', initialEnd: '2026-12-21T18:15' } });
  await flushPromises();
  expect(wrapper.text()).toContain('reserve 6:00 PM to 7:00 PM in the same room');
  expect(m.post.mock.calls.every(([url]) => url.endsWith('/options'))).toBe(true);
  await wrapper.get('select').setValue('single'); await flushPromises();
  await wrapper.findAll('button').find(button => button.text() === 'Reserve extra hour and move').trigger('click');
  await flushPromises();
  expect(m.post).toHaveBeenCalledWith('/appointments/18141/reschedule', expect.objectContaining({
    scope: 'single', roomId: 11, startAt: '2026-12-21T17:15:00', endAt: '2026-12-21T18:15:00', allowRoomExtension: true
  }), expect.anything());
});

it('ignores an older room check after the user changes the destination again', async () => {
  let finish;
  m.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  wrapper = mount(Panel, { props: { appointmentId: 18141, initialStart: '2026-11-19T17:00', initialEnd: '2026-11-19T18:00' } }); await flushPromises();
  await wrapper.findAll('input')[0].setValue('2026-11-20T17:00'); await flushPromises();
  finish({ data: { rooms: [{ id: 99, label: 'Stale room' }], selectedRoomId: 99 } }); await flushPromises();
  expect(wrapper.text()).not.toContain('Stale room'); expect(wrapper.text()).toContain('Your room');
});

it('prevents blindly repeating a move whose response was lost', async () => {
  wrapper = mount(Panel, { props: { appointmentId: 18141, initialStart: '2026-11-19T17:00', initialEnd: '2026-11-19T18:00' } }); await flushPromises();
  await wrapper.get('select').setValue('single');
  m.post.mockRejectedValueOnce(new Error('response lost'));
  await wrapper.get('button').trigger('click'); await flushPromises();
  expect(wrapper.text()).toContain('Refresh the schedule'); expect(wrapper.get('button').element.disabled).toBe(true);
});

it('converts a dropped calendar time into the appointment timezone before checking rooms', async () => {
  wrapper = mount(Panel, { props: { appointmentId: 18141, initialStart: '2026-11-19T17:00', initialEnd: '2026-11-19T18:00', initialTimeZone: 'America/New_York' } }); await flushPromises();
  expect(wrapper.findAll('input').map(i => i.element.value)).toEqual(['2026-11-19T15:00', '2026-11-19T16:00']);
  expect(m.post).toHaveBeenCalledWith('/appointments/18141/reschedule/options', { startAt: '2026-11-19T15:00:00', endAt: '2026-11-19T16:00:00' }, expect.anything());
});

async function grid() {
  wrapper = shallowMount(Grid, { props: { userId: 501, agencyId: 2 }, global: { stubs: { Teleport: false, RouterLink: true } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.weekStart = '2026-11-16';
  const event = { id: -18141, appointmentId: 18141, kind: 'PERSONAL_EVENT', title: 'Client session', clientId: 8,
    agencyId: 2, providerId: 501, canEdit: true, canReschedule: true, modality: 'IN_PERSON', timeZone: 'America/Denver',
    startAt: info.startAt, endAt: info.endAt };
  s.summary = { weekStart: '2026-11-16', scheduleEvents: [event] };
  return { s, event };
}

it('shows a draggable appointment for a past session with a display-only negative event ID', async () => {
  const { s } = await grid();
  const block = s.cellBlocks('Tuesday', 17, 0).find(b => b.kind === 'sevt');
  expect(block.appointmentId).toBe(18141); expect(s.isAppointmentBlockDraggable(block)).toBe(true);
  s.onAppointmentPointerDown({ button: 0, clientX: 10, clientY: 10, stopPropagation() {} }, block, 'Tuesday', 17, 0);
  expect(s.appointmentDragState.appointmentId).toBe(18141);
  s.openAppointmentMoveConfirm(s.appointmentDragState, { dayName: 'Thursday', hour: 17, minute: 0 });
  expect(s.appointmentMoveDraft).toMatchObject({ appointmentId: 18141, newStartAt: '2026-11-19T17:00:00' });
});

it('routes edits of a display-only session through its appointment instead of PATCHing a negative event ID', async () => {
  const { s, event } = await grid();
  const item = s.buildScheduleStackItemFromEvent(event);
  await s.openAppointmentEditInScheduleModal({ item, dayName: 'Tuesday', hour: 17 }); await flushPromises();
  s.scheduleEventEditForm.startAt = '2026-11-19T17:00'; s.scheduleEventEditForm.endAt = '2026-11-19T18:00';
  const saving = s.saveScheduleStackItem(item);
  await flushPromises();
  expect(s.scheduleConfirmation?.title).toBe('Update a past event?');
  s.resolveScheduleConfirmation(true);
  await saving;
  expect(s.appointmentMoveDraft).toMatchObject({ appointmentId: 18141, newStartAt: '2026-11-19T17:00:00' });
  expect(m.patch.mock.calls.some(([url]) => url.includes('schedule-events/-'))).toBe(false);
});
it('does not permit dragging a signed clinical visit even when its old projection says editable',async()=>{
 const {s,event}=await grid();s.summary={weekStart:'2026-11-16',scheduleEvents:[{...event,hasSignedNote:true}]};await flushPromises();
 const block=s.cellBlocks('Tuesday',17,0).find(b=>b.kind==='sevt');expect(s.isAppointmentBlockDraggable(block)).toBe(false);
});
it('returns to the refreshed calendar after voiding instead of reopening the voided editor',async()=>{
 const {s}=await grid();s.showRequestModal=true;s.appointmentChange.open.value=true;
 s.onAppointmentChangeCompleted({appointment:{id:18141,status:'voided'},noteId:45});await flushPromises();expect(s.showRequestModal).toBe(false);expect(s.appointmentChange.open.value).toBe(false);
});
it('keeps Open for booking visible when services have not loaded, then opens the publication editor',async()=>{
 const {s}=await grid();s.modalContext={slotState:'ASSIGNED_AVAILABLE',officeEventId:91,assignedProviderId:501,bookedProviderId:501,roomId:10,officeLocationId:3};s.modalActionSource='office_block';s.selectedProviderOfferings=[];
 const action=s.chooserCardActions.find(a=>a.id==='portal_intake');expect(action?.label).toBe('Open for booking');expect(action.disabledReason).toBe('');
 await s.onQuickActionSelect(action);await flushPromises();expect(s.requestType).toBe('portal_intake');expect(s.editorOpenInPerson).toBe(true);expect(s.editorOpenVirtual).toBe(false);
});

it('allows school moves with no office selector even when they are in person', async () => {
  m.get.mockResolvedValue({ data: { ...info, requiresOfficeRoom: false } });
  m.post.mockImplementation(async url => ({ data: url.endsWith('/options') ? { rooms: [], selectedRoomId: null, requiresReservedRoom: false } : { ok: true } }));
  wrapper = mount(Panel, { props: { appointmentId: 18141, initialStart: '2026-11-19T17:00', initialEnd: '2026-11-19T18:00' } });
  await flushPromises();
  expect(wrapper.text()).not.toContain('Office room');
  expect(wrapper.text()).not.toContain('Reserve a room');
  await wrapper.get('select').setValue('single');
  expect(wrapper.get('button').element.disabled).toBe(false);
  await wrapper.get('button').trigger('click'); await flushPromises();
  expect(m.post).toHaveBeenCalledWith('/appointments/18141/reschedule', expect.objectContaining({ roomId: null, scope: 'single' }), expect.anything());
});

it('selects the physical Windchime building from either billing-specific location choice', async () => {
  const { s } = await grid();
  s.bookingMetadata = { serviceLocations: [16, 22].map(id => ({ id, name: 'Office', place_of_service: '11',
    billing_office_location_id: id, physical_office_location_id: 1, physical_office_name: '437 Windchime' })) };
  await s.onEditorServiceLocationId(22); await flushPromises();
  expect(s.editorOfficeLocationId).toBe(1);
  expect(s.editorLocationAddress).toBe('437 Windchime');
  expect(s.editorServiceLocationOptions.filter(row => row.placeOfService === '11')).toMatchObject([{ id: 22, label: '437 Windchime' }]);
});
it('makes a past office correction without a room or family notification controls',async()=>{
 m.post.mockImplementation(async url=>({data:url.endsWith('/options')?{...info,isPast:true,requiresOfficeRoom:false,rooms:[],conflicts:[],selectedRoomId:null}:{ok:true}}));
 wrapper=mount(Panel,{props:{appointmentId:18141,initialStart:'2026-11-17T17:00',initialEnd:'2026-11-17T18:00'}});await flushPromises();
 await wrapper.get('select').setValue('single');expect(wrapper.text()).not.toContain('Office room');expect(wrapper.text()).not.toContain('Notify the family');
 await wrapper.get('button').trigger('click');await flushPromises();expect(m.post).toHaveBeenCalledWith('/appointments/18141/reschedule',expect.objectContaining({roomId:null,noticeChoice:{timing:'none',channel:'default'}}),expect.anything());
});
it('requires an explicit overlap review and sends the precise reviewed conflict keys',async()=>{
 m.post.mockImplementation(async url=>({data:url.endsWith('/options')?{...info,requiresOfficeRoom:false,rooms:[],conflicts:[{key:'reviewed-key',reason:'a client appointment',allowOverlap:true}]}:{ok:true}}));
 wrapper=mount(Panel,{props:{appointmentId:18141,initialStart:'2026-11-19T17:00',initialEnd:'2026-11-19T18:00'}});await flushPromises();await wrapper.get('select').setValue('single');
 expect(wrapper.get('button').element.disabled).toBe(true);expect(wrapper.text()).toContain('another appointment on this calendar');
 await wrapper.get('input[type="checkbox"]').setValue(true);expect(wrapper.get('button').element.disabled).toBe(false);
 await wrapper.get('button').trigger('click');await flushPromises();expect(m.post).toHaveBeenCalledWith('/appointments/18141/reschedule',expect.objectContaining({acknowledgedTimeConflicts:['reviewed-key']}),expect.anything());
});
it('highlights only active appointment overlaps and clears the warning once times no longer overlap',async()=>{
 const {s,event}=await grid();s.summary={weekStart:'2026-11-16',scheduleEvents:[event,{...event,id:89,appointmentId:89}]};await flushPromises();
 expect(s.cellBlocks('Tuesday',17,0).filter(b=>b.kind==='sevt').every(b=>b.scheduleOverlap)).toBe(true);
 s.summary={weekStart:'2026-11-16',scheduleEvents:[event,{...event,id:89,appointmentId:89,startAt:event.endAt,endAt:'2026-11-18T02:00:00Z'}]};await flushPromises();
 expect(s.cellBlocks('Tuesday',17,0).filter(b=>b.kind==='sevt').every(b=>!b.scheduleOverlap)).toBe(true);
});

it('keeps a rejected session edit visible and confirms only after a successful save', async () => {
  const { s, event } = await grid();
  const item = s.buildScheduleStackItemFromEvent(event);
  await s.openAppointmentEditInScheduleModal({ item, dayName: 'Tuesday', hour: 17 });
  await flushPromises();
  m.patch.mockRejectedValueOnce({ response: { data: { error: { message: 'The session changed. Reopen it to review.' } } } });
  await s.saveScheduleStackItem(item, { pastConfirmed: true });
  expect(s.scheduleEventEditError).toContain('The session changed');
  expect(s.showRequestModal).toBe(true);
  expect(s.officeReminderToast).not.toContain('successfully updated');
  await s.saveScheduleStackItem(item, { pastConfirmed: true });
  expect(s.officeReminderToast).toBe('Your session has been successfully updated.');
  expect(s.showRequestModal).toBe(false);
});
