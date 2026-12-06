import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createRouter, createMemoryHistory } from 'vue-router';
const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: m.get, post: vi.fn(async()=>({data:{}})), put: vi.fn(async()=>({data:{}})) }, isApiRateLimited: () => false }));
import DashboardView from '../DashboardView.vue';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
let wrapper;
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  m.get.mockImplementation(async url => {
    if (url.endsWith('/onboarding-checklist')) return new Promise(() => {});
    return { data: [] };
  });
});
afterEach(() => { wrapper?.unmount(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('mounts My Schedule without mounting the overview while the onboarding request is still pending', async () => {
  const pinia=createPinia();setActivePinia(pinia);
  useAuthStore().user={id:7,role:'provider',status:'active',first_name:'Test',last_name:'Provider',has_provider_access:true};
  const agency={id:2,name:'Agency',organization_type:'agency'};
  useAgencyStore().currentAgency=agency;useAgencyStore().userAgencies=[agency];useAgencyStore().agencies=[agency];
  const router=createRouter({history:createMemoryHistory(),routes:[{path:'/dashboard',component:DashboardView}]});
  await router.push('/dashboard?tab=my_schedule');await router.isReady();
  wrapper=shallowMount(DashboardView,{global:{plugins:[pinia,router],renderStubDefaultSlot:true}});
  await flushPromises();
  expect(wrapper.find('schedule-availability-grid-stub').exists()).toBe(true);
  expect(wrapper.find('dashboard-overview-home-stub').exists()).toBe(false);
  wrapper.vm.$.setupState.updateRailCollapsedMode();
  await flushPromises();
  const modeControls = wrapper.get('.rail-mode-controls').element;
  expect(wrapper.get('.rail-mode-controls').attributes('aria-hidden')).toBe('true');
  await wrapper.get('.dashboard-rail-wrap').trigger('mouseenter');
  expect(wrapper.get('.rail-mode-controls').element).toBe(modeControls);
  expect(wrapper.get('.rail-mode-controls').attributes('aria-hidden')).toBe('false');

  expect(m.get.mock.calls.some(([url])=>url.endsWith('/onboarding-checklist'))).toBe(true);
});

it('lets an ordinary provider view a coworker without mounting schedule editing controls', async () => {
  m.get.mockImplementation(async (url, options) => ({ data: url === '/staff/directory' ? { staff: [{ id: options?.params?.agencyId === 6 ? 19 : 8, displayName: 'Test Coworker', workEmail: 'work@example.test' }] } : [] }));
  const pinia = createPinia(); setActivePinia(pinia);
  useAuthStore().user = { id: 7, role: 'provider', status: 'ACTIVE_EMPLOYEE', has_provider_access: true };
  const agency = { id: 2, name: 'Agency', organization_type: 'agency' };
  const secondAgency = { id: 6, name: 'Other practice', organization_type: 'agency' };
  useAgencyStore().currentAgency = agency; useAgencyStore().userAgencies = [agency, secondAgency]; useAgencyStore().agencies = [agency, secondAgency];
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/dashboard', component: DashboardView }] });
  await router.push('/dashboard?tab=my_schedule'); await router.isReady();
  wrapper = shallowMount(DashboardView, { global: { plugins: [pinia, router], renderStubDefaultSlot: true } });
  await flushPromises();
  const state = wrapper.vm.$.setupState;
  expect(m.get).toHaveBeenCalledWith('/staff/directory', expect.objectContaining({ params: { agencyId: 2, activeOnly:true, schedulePicker:true } }));
  state.onScheduleModalChangeUser(8); await flushPromises();
  const coworkerGrid=wrapper.findComponent({name:'ScheduleAvailabilityGrid'});
  expect(coworkerGrid.props('userId')).toBe(8);
  expect(coworkerGrid.props('teamCalendar')).toBe(true);
  expect(coworkerGrid.props('teamAvailabilityOnly')).toBe(true);
  state.clearMyScheduleViewAs(); await flushPromises();
  const ownGrid=wrapper.findComponent({name:'ScheduleAvailabilityGrid'});
  expect(ownGrid.props('userId')).toBe(7);
  expect(ownGrid.props('teamAvailabilityOnly')).toBe(false);
  ownGrid.vm.$emit('schedule-organizations', [2, 6]); await flushPromises();
  expect(m.get).toHaveBeenCalledWith('/staff/directory', expect.objectContaining({ params: { agencyId: 6, activeOnly: true, schedulePicker: true } }));
  expect(state.employeeSchedulePickerOptions.map(person => person.id).sort((a, b) => a - b)).toEqual([8, 19]);
  state.onScheduleModalChangeUser(19); await flushPromises();
  const otherOrganization = wrapper.findComponent({name: 'ScheduleAvailabilityGrid'});
  expect(otherOrganization.props('userId')).toBe(19); expect(otherOrganization.props('agencyId')).toBe(6);
  expect(otherOrganization.props('teamAvailabilityOnly')).toBe(true);
});
it('uses the active agency staff directory for administrator employee calendar choices too',async()=>{
  m.get.mockImplementation(async url=>({data:url==='/staff/directory'?{staff:[{id:8,displayName:'Active Employee',workEmail:'staff@example.test'}]}:[]}));
  const pinia=createPinia();setActivePinia(pinia);useAuthStore().user={id:7,role:'super_admin',status:'ACTIVE_EMPLOYEE'};
  const agency={id:2,name:'Agency',organization_type:'agency'};useAgencyStore().currentAgency=agency;useAgencyStore().userAgencies=[agency];useAgencyStore().agencies=[agency];
  const router=createRouter({history:createMemoryHistory(),routes:[{path:'/dashboard',component:DashboardView}]});await router.push('/dashboard?tab=my_schedule');await router.isReady();
  wrapper=shallowMount(DashboardView,{global:{plugins:[pinia,router],renderStubDefaultSlot:true}});await flushPromises();
  expect(m.get).toHaveBeenCalledWith('/staff/directory',expect.objectContaining({params:{agencyId:2,activeOnly:true,schedulePicker:true}}));
  expect(m.get.mock.calls.some(([url])=>url==='/users')).toBe(false);
  expect(wrapper.vm.$.setupState.employeeSchedulePickerOptions.map(person=>person.id)).toEqual([8]);
  expect(wrapper.vm.$.setupState.employeesDirectoryRows[0].agencyName).toBe('Agency');
});

it.each([['',''],['&weekStart=2026-11-30','2026-11-30']])('opens today rather than a stale saved week while honoring explicit links %s',async(suffix,expected)=>{
 localStorage.setItem('dashboard.scheduleViewPref.v1:7',JSON.stringify({mode:'self',selfWeekStartYmd:'2025-01-06'}));
 const pinia=createPinia();setActivePinia(pinia);useAuthStore().user={id:7,role:'provider',status:'active',has_provider_access:true};
 const agency={id:2,name:'Agency',organization_type:'agency'};useAgencyStore().currentAgency=agency;useAgencyStore().userAgencies=[agency];useAgencyStore().agencies=[agency];
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/dashboard',component:DashboardView}]});await router.push('/dashboard?tab=my_schedule'+suffix);await router.isReady();
 wrapper=shallowMount(DashboardView,{global:{plugins:[pinia,router],renderStubDefaultSlot:true}});await flushPromises();expect(wrapper.vm.$.setupState.selfScheduleWeekStartYmd).toBe(expected);
});

it('keeps a cross-organization View as selection when the target grid reports a narrower organization scope',async()=>{
  m.get.mockImplementation(async(url,options)=>({data:url==='/staff/directory'?{staff:[{id:options.params.agencyId===6?19:8,displayName:'Staff example'}]}:[]}));
  const pinia=createPinia();setActivePinia(pinia);useAuthStore().user={id:7,role:'super_admin',status:'ACTIVE_EMPLOYEE',has_provider_access:true};
  const agency={id:2,name:'Agency',organization_type:'agency'},other={id:6,name:'Other practice',organization_type:'agency'};
  useAgencyStore().currentAgency=agency;useAgencyStore().userAgencies=[agency,other];useAgencyStore().agencies=[agency,other];
  const router=createRouter({history:createMemoryHistory(),routes:[{path:'/dashboard',component:DashboardView}]});await router.push('/dashboard?tab=my_schedule');await router.isReady();
  wrapper=shallowMount(DashboardView,{global:{plugins:[pinia,router],renderStubDefaultSlot:true}});await flushPromises();
  wrapper.findComponent({name:'ScheduleAvailabilityGrid'}).vm.$emit('schedule-organizations',[2,6]);await flushPromises();
  const state=wrapper.vm.$.setupState;state.onScheduleModalChangeUser(19);await flushPromises();
  const grid=wrapper.findComponent({name:'ScheduleAvailabilityGrid'});expect(grid.props()).toMatchObject({userId:19,agencyId:6});
  grid.vm.$emit('schedule-organizations',[]);await flushPromises();
  grid.vm.$emit('schedule-organizations',[2]);await flushPromises();
  expect(state.myScheduleViewAsUserId).toBe(19);expect(grid.props('agencyId')).toBe(6);expect(state.pickerAgencyIds).toEqual([2,6]);
});
