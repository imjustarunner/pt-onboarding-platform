import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: mocks, isApiRateLimited: () => false }));
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/nlu-qa-demo/my-schedule', params: { organizationSlug: 'nlu-qa-demo' }, query: {} }), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), resolve: () => ({ href: '/dashboard' }) }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 7, role: 'provider' }, isAuthenticated: true }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ hydrateAgencyById: vi.fn(), currentAgency: { id: 453, slug: 'nlu-qa-demo', organization_type: 'agency' }, agencies: [], userAgencies: [{ id: 453, slug: 'nlu-qa-demo', organization_type: 'agency' }, { id: 2, slug: 'itsco', organization_type: 'agency' }] }) }));
import Grid from '../ScheduleAvailabilityGrid.vue';

let wrapper;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); setActivePinia(createPinia()); vi.clearAllMocks();
  mocks.get.mockImplementation(async url => ({ data: url === '/users/me/agencies' ? [{ id: 453, slug: 'nlu-qa-demo', organization_type: 'agency' }, { id: 2, slug: 'itsco', organization_type: 'agency' }] : url.includes('/agencies') ? [] : {} }));
});
afterEach(async () => { wrapper?.unmount(); await flushPromises(); });
async function mount(agencyId = 453) {
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId }, global: { stubs: { Teleport: true, RouterLink: true } } });
  await flushPromises();
  const s = wrapper.vm.$.setupState;
  s.requestType = 'individual_session'; s.selectedActionAgencyId = agencyId;
  s.modalHour = 23; s.modalStartHour = 23; s.modalStartMinute = 45; s.modalEndHour = 23; s.modalEndMinute = 59;
  await flushPromises(); return s;
}
it('keeps an NLU 11:45 PM–12:15 AM booking after ordinary editor updates and validation', async () => {
  const s = await mount();
  expect(s.allowsOvernightSession).toBe(true);
  s.onEditorEndTime('00:15'); await flushPromises(); s.ensureModalEndTimeValid();
  expect([s.modalEndHour, s.modalEndMinute, s.editorEndTime, s.editorEndsNextDay]).toEqual([24, 15, '00:15', true]);
  s.onEditorStartTime('23:30'); await flushPromises();
  expect([s.modalEndHour, s.modalEndMinute]).toEqual([24, 0]);
  s.nudgeModalEnd(15); await flushPromises(); expect(s.editorEndTime).toBe('00:15');
  s.onModalEndTimeInput('01:15'); await flushPromises(); expect(s.modalEndHour).toBe(25);
});
it('preserves the existing same-day limit for other agencies', async () => {
  const s = await mount(2);
  expect(s.allowsOvernightSession).toBe(false);
  s.onEditorStartTime('23:59'); await flushPromises();
  expect(s.modalEndHour).toBe(24); expect(s.modalEndMinute).toBe(0);
  s.onEditorEndTime('00:15'); await flushPromises(); expect(s.modalEndHour).toBe(0);
});
it('sends the next calendar date to the existing appointment endpoint', async () => {
  const s = await mount();
  s.weekStart = '2026-11-23'; s.modalDay = 'Saturday';
  s.virtualSessionSelectedClientIds = [81]; s.editorPracticeCategory = 'tutoring';
  mocks.post.mockImplementation(async (url, body) => ({ data: url === '/appointments' ? {
    appointment: { id: 91, ...body, videoRoomMode: 'none' }
  } : {} }));
  await s.completePlatformVirtualSessionBooking({ dayName: 'Saturday', hour: 23, startMinute: 45, endHour: 24, endMinute: 15, alsoBookOffice: false });
  const request = mocks.post.mock.calls.find(([url]) => url === '/appointments');
  expect(request[1]).toMatchObject({ agencyId: 453, startAt: '2026-11-28T23:45:00', endAt: '2026-11-29T00:15:00' });
  expect(request[1].participants[0]).toMatchObject({ clientId: 81 });
});
