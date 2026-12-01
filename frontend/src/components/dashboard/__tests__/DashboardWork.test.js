import {shallowMount,flushPromises} from '@vue/test-utils';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {reactive,ref} from 'vue';
import {createPinia} from 'pinia';
const mocks=vi.hoisted(()=>({push:vi.fn(),get:vi.fn(),user:{id:8,role:'provider'},queue:vi.fn(),invitedEvents:[]}));
vi.mock('vue-router',()=>({useRoute:()=>({params:{organizationSlug:'agency'}}),useRouter:()=>({push:mocks.push})}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:mocks.user})}));
vi.mock('../../../services/api',()=>({default:{get:mocks.get}}));
vi.mock('../../../composables/useDashboardOverview',()=>({useDashboardOverview:()=>Object.fromEntries(Object.entries({loading:false,error:'',summary:{},todayScheduleItems:[],nextScheduleItem:null,notesStats:{},directIndirect:{},supervisionHours:{},payPeriod:{},paycheckCompare:null,upcomingEvents:[],invitedCompanyEvents:mocks.invitedEvents,featuredEvent:null,recentActivityItems:[],unreadCount:0,notesToSignCount:0,taskCount:0}).map(([k,v])=>[k,ref(v)]).concat([
 ['sectionState',reactive({schedule:{loading:false,error:''},pay:{loading:false,error:''},activity:{loading:false,error:''},events:{loading:false,error:''}})],
 ['refresh',vi.fn()]
]))}));
vi.mock('../../../utils/noteAidWorkQueue.js',async importOriginal=>({...await importOriginal(),fetchWorkQueueFromApi:mocks.queue}));
import Home from '../DashboardOverviewHome.vue';
import Work from '../OverviewWorkCard.vue';
beforeEach(()=>{localStorage.clear();vi.clearAllMocks();mocks.get.mockResolvedValue({data:{notes:[],drafts:[]}});mocks.queue.mockResolvedValue([]);});
describe('dashboard work',()=>{
 it('waits for the agency and loads draft counts with the required scope',async()=>{
  mocks.get.mockImplementation(async(path,options)=>{
   if(path==='/clinical-notes/recent'){
    if(options?.params?.agencyId!==450)throw Error('agencyId is required');
    return {data:{drafts:[{id:7,status:'draft'}]}};
   }
   return {data:{}};
  });
  const w=shallowMount(Home,{props:{showNotes:true}});await flushPromises();
  expect(mocks.get).not.toHaveBeenCalled();
  await w.setProps({agencyId:450});await flushPromises();
  expect(w.findComponent({name:'OverviewMetricCards'}).props('noteAidInProgressCount')).toBe(1);
  w.unmount();
 });
 it('does not load clinical note counts for a dashboard without clinical access',async()=>{
  const w=shallowMount(Home,{props:{agencyId:450,showNotes:false}});await flushPromises();
  expect(mocks.get).not.toHaveBeenCalled();expect(mocks.queue).not.toHaveBeenCalled();w.unmount();
 });
 it('lets staff hide and reorder cards and restores their choices',async()=>{
  let w=shallowMount(Home,{global:{stubs:{DashboardOverviewSection:false,DashboardCardEditor:false},renderStubDefaultSlot:true},props:{agencyId:2,showNotes:true,showSchedule:true,showPayroll:true}});await flushPromises();
  expect(w.find('overview-pay-period-card-stub').exists()).toBe(true);
  expect(w.find('overview-events-card-stub').exists()).toBe(true);
  expect(w.find('.ov-header-actions .ov-customize').exists()).toBe(true);
  const initialWorkOrder=Number(w.get('overview-work-card-stub').element.style.order);
  await w.get('.ov-customize').trigger('click');
  const editor=w.get('.ov-card-editor');
  await editor.findAll('label').find(l=>l.text().includes('Events for you')).get('input').setValue(false);
  await editor.get('[aria-label="Move Note Workspace down"]').trigger('click');
  await flushPromises();expect(w.find('overview-events-card-stub').exists()).toBe(false);
  const movedWorkOrder=Number(w.get('overview-work-card-stub').element.style.order);expect(movedWorkOrder).toBe(initialWorkOrder+1);w.unmount();
  w=shallowMount(Home,{global:{stubs:{DashboardOverviewSection:false,DashboardCardEditor:false},renderStubDefaultSlot:true},props:{agencyId:2,showNotes:true}});await flushPromises();expect(w.find('overview-events-card-stub').exists()).toBe(false);expect(Number(w.get('overview-work-card-stub').element.style.order)).toBe(movedWorkOrder);w.unmount();
 });
 it('opens the selected exact work queue item in Note Workspace',async()=>{const w=shallowMount(Work);await flushPromises();w.findComponent({name:'NoteAidWorkQueuePanel'}).vm.$emit('select',{id:42,agencyId:2});await flushPromises();expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({query:expect.objectContaining({workQueueId:'42',agencyId:'2',launchIntent:'work_queue'})}));w.unmount();});
});

it.each(['provider','admin','super_admin'])('opens My Work without the testing import action for %s',async role=>{
 mocks.user.role=role;const w=shallowMount(Work,{global:{plugins:[createPinia()],stubs:{NoteAidWorkQueuePanel:false}}});await flushPromises();
 const panel=w.findComponent({name:'NoteAidWorkQueuePanel'});expect(panel.text()).not.toContain('Add work');
 panel.vm.$emit('open-work');await flushPromises();expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({query:expect.objectContaining({launchIntent:'work_queue'})}));
 w.unmount();mocks.user.role='provider';
});

it('closes dashboard customization with Escape or an outside click',async()=>{
 const w=shallowMount(Home,{attachTo:document.body,global:{stubs:{DashboardCardEditor:false}},props:{agencyId:2}});await flushPromises();
 const trigger=w.get('.ov-customize');
 await trigger.trigger('click');expect(w.find('.ov-card-editor').exists()).toBe(true);
 await w.get('.ov-card-editor').trigger('keydown',{key:'Escape'});
 expect(w.find('.ov-card-editor').exists()).toBe(false);expect(document.activeElement).toBe(trigger.element);
 await trigger.trigger('click');
 document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));await flushPromises();
 expect(trigger.attributes('aria-expanded')).toBe('false');expect(w.find('.ov-card-editor').exists()).toBe(false);w.unmount();
});


it('passes all company invitations, including declined ones, to the dashboard Events card',async()=>{
 mocks.invitedEvents=[{id:90,title:'Anniversary',isInvitedCompanyEvent:true,myRsvp:null},{id:91,title:'Declined dinner',isInvitedCompanyEvent:true,myRsvp:'no'}];
 const w=shallowMount(Home,{global:{stubs:{DashboardOverviewSection:false},renderStubDefaultSlot:true},props:{agencyId:2}});await flushPromises();
 expect(w.findComponent({name:'OverviewEventsCard'}).props('invitedEvents')).toEqual(mocks.invitedEvents);
 w.unmount();mocks.invitedEvents=[];
});

it('collapses the Schedule from its header and restores it from the summary', async () => {
 const w = shallowMount(Home, { props: { agencyId: 2, showSchedule: true }, global: {
  plugins: [createPinia()],
  stubs: { DashboardOverviewSection: false, OverviewTodaySchedule: false, CollapseControl: false }
 } });
 await flushPromises();
 const schedule = w.get('[data-tour="dash-section-schedule"]');
 await schedule.get('header button[aria-label="Collapse My Schedule to a summary card"]').trigger('click');
 expect(schedule.element.style.display).toBe('none');
 await w.get('[aria-label="Expand My Schedule"]').trigger('click');
 expect(w.find('[aria-label="Expand My Schedule"]').exists()).toBe(false);
 expect(w.get('[data-tour="dash-section-schedule"]').element.style.display).not.toBe('none');
 expect(w.find('[data-tour="dash-section-notes"]').exists()).toBe(false);
 w.unmount();
});
