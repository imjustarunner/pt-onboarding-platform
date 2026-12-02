import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,shallowMount} from '@vue/test-utils';
import {createPinia,setActivePinia} from 'pinia';
import {reactive} from 'vue';
const m=vi.hoisted(()=>({get:vi.fn(),put:vi.fn().mockResolvedValue({}),post:vi.fn(),push:vi.fn(),user:null,agency:null,route:null}));
vi.mock('../../../services/api',()=>({default:{get:m.get,put:m.put,post:m.post},isApiRateLimited:()=>false}));
vi.mock('vue-router',()=>({useRoute:()=>m.route,useRouter:()=>({push:m.push,replace:vi.fn(),resolve:()=>({href:'/dashboard'})})}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({get user(){return m.user;},isAuthenticated:true})}));
vi.mock('../../../store/agency',()=>({useAgencyStore:()=>({get currentAgency(){return m.agency;},agencies:[],userAgencies:[],hydrateAgencyById:vi.fn()})}));
import Grid from '../ScheduleAvailabilityGrid.vue';
import {clearScheduleSummaryCache} from '../../../utils/scheduleSummaryCache.js';
let wrapper;
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-12T18:00:00Z'));
 setActivePinia(createPinia());localStorage.clear();clearScheduleSummaryCache();vi.clearAllMocks();
 m.user=reactive({id:1496,role:'provider',status:'ACTIVE_EMPLOYEE',workspaceServiceContext:{agencyId:453,canTutor:true,canClinical:false,learningOnly:true}});
 m.agency={id:453,name:'NLU QA'};
 m.route=reactive({path:'/nlu-qa-demo/my-schedule',params:{organizationSlug:'nlu-qa-demo'},query:{}});
 m.get.mockImplementation(async url=>({data:url.includes('/schedule-summary')?{providerId:1496,weekStart:'2026-11-09',scheduleEvents:[],scheduleAgencyIds:[453]}:url==='/appointments/booking-access'?{enabled:true}:{}}));
});
afterEach(()=>{wrapper?.unmount();clearScheduleSummaryCache();vi.useRealTimers();});
async function mountGrid(compactPageChrome){
 wrapper=shallowMount(Grid,{props:{userId:1496,agencyId:453,mode:'self',weekStartYmd:'2026-11-09',compactPageChrome},global:{stubs:{Teleport:false,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'}}}});
 await flushPromises();const state=wrapper.vm.$.setupState;await state.load({forceRefresh:true});await flushPromises();return state;
}
it('saves the viewer’s time-zone choice without changing appointments, office assignment or Google settings',async()=>{
 m.agency.timezone='America/Denver';
 const state=await mountGrid(true);
 expect(state.bookingTimezoneIana).toBe('America/Denver');
 const writes=m.post.mock.calls.length;
 state.setCalendarDisplayTimezone('America/New_York');await flushPromises();
 expect(state.bookingTimezoneIana).toBe('America/New_York');
 expect(m.get.mock.calls.some(([url,options])=>url.includes('/schedule-summary') && options?.params?.timeZone==='America/New_York')).toBe(true);
 expect(state.parseGridEventDate('2026-11-24T19:00:00Z').getHours()).toBe(14);
 expect(state.officeTimezoneIana).toBe('America/Denver');
 expect(m.agency.timezone).toBe('America/Denver');
 expect(m.post.mock.calls.length).toBe(writes);
 expect(m.put.mock.calls.every(([url])=>url==='/users/1496/preferences')).toBe(true);
 expect(JSON.parse(localStorage.getItem('schedule.displayPrefs.v1:1496')).calendarDisplayTimezone).toBe('America/New_York');
 await state.saveDisplayPrefsToServer();
 expect(m.put).toHaveBeenCalledWith('/users/1496/preferences',expect.objectContaining({schedule_display_prefs:expect.objectContaining({calendarDisplayTimezone:'America/New_York'})}),expect.any(Object));
 await state.beginEditScheduleStackItem({eventId:88,eventKind:'TEAM_MEETING',meetingSubtype:'interview',agencyId:453,providerId:1496,
   timeZone:'America/Denver',startAt:'2026-11-24T19:00:00Z',endAt:'2026-11-24T20:00:00Z',label:'Synthetic interview'});
 expect(state.scheduleEventEditTimeZone).toBe('America/Denver');
 expect(state.scheduleEventEditForm.startAt.slice(0,16)).toBe('2026-11-24T12:00');
 state.viewMode='office_layout';expect(state.bookingTimezoneIana).toBe('America/Denver');
 state.viewMode='open_finder';expect(state.bookingTimezoneIana).toBe('America/New_York');
});
it.each([true,false])('keeps tutoring booking available and omits clinical note entry in calendar chrome %s',async compact=>{
 const state=await mountGrid(compact);
 expect(wrapper.find('button[title="Open Note Workspace"]').exists()).toBe(false);
 expect(wrapper.text()).toContain('Book session');
 expect(m.get).toHaveBeenCalledWith('/appointments/booking-access',expect.objectContaining({params:expect.objectContaining({businessType:'tutoring',agencyId:453})}));
 state.openScheduleNoteAid();expect(m.push).not.toHaveBeenCalled();
});
it('restores the note control only when the same agency grants clinical work',async()=>{
 await mountGrid(true);
 m.user.workspaceServiceContext={agencyId:453,canTutor:true,canClinical:true,learningOnly:false};await flushPromises();
 expect(wrapper.find('button[title="Open Note Workspace"]').exists()).toBe(true);
});
it('keeps tutoring appointments out of the clinical chart and note context paths',async()=>{
 const state=await mountGrid(true);
 state.stackDetailsItems=[{eventId:598,eventKind:'PERSONAL_EVENT',clientId:2545,businessType:'tutoring'}];
 state.scheduleEventEditId=598;state.requestType='edit_schedule_event';state.editorAppointmentId=290;
 state.editorAgencyId=453;state.virtualSessionSelectedClientIds=[2545];
 await flushPromises();await state.loadEditorClinicalChart();
 expect(state.editorIsLearning).toBe(true);
 expect(state.editorWorkspaceTabs.map(tab=>tab.id)).toContain('learning');
 expect(state.editorWorkspaceTabs.map(tab=>tab.id)).not.toContain('clinical');
 expect(await state.ensureEditorClinicalContext()).toBe(false);
 expect(m.get.mock.calls.some(([url])=>url.includes('/medical-billing/'))).toBe(false);
});
it('subtracts a booked appointment from the visible virtual opening without changing published hours',async()=>{
 const state=await mountGrid(true);state.showQuarterDetail=false;
 const event={id:598,kind:'PERSONAL_EVENT',appointmentId:290,clientId:2545,status:'SCHEDULED',startAt:'2026-11-09T17:15:00Z',endAt:'2026-11-09T18:15:00Z'};
 state.summary={...state.summary,weekStart:'2026-11-09',virtualWorkingHours:[{id:50,agencyId:453,dayOfWeek:'Monday',frequency:'WEEKLY',sessionType:'BOTH',startTime:'09:00:00',endTime:'12:00:00'}],scheduleEvents:[event]};
 await flushPromises();
 const ten=state.cellBlocks('Monday',10,0).filter(b=>b.kind==='portal');
 const eleven=state.cellBlocks('Monday',11,0).filter(b=>b.kind==='portal');
 expect(ten.map(b=>b.virtualSlice)).toEqual([{topPct:0,heightPct:25}]);
 expect(eleven.map(b=>b.virtualSlice)).toEqual([{topPct:25,heightPct:75}]);
 expect(state.summary.virtualWorkingHours[0].startTime).toBe('09:00:00');
 expect(state.summary.virtualWorkingHours[0].endTime).toBe('12:00:00');
});

it('keeps a chosen thirty-minute tutoring duration and accepts midnight as the end of the service day',async()=>{
 const state=await mountGrid(true);state.requestType='individual_session';state.editorPracticeCategory='tutoring';state.editorTenantServices=[{id:320,businessType:'tutoring',serviceCode:'TUTORING',defaultDurationMinutes:60}];state.editorTenantServiceId=320;
 state.modalHour=16;state.modalStartHour=16;state.modalStartMinute=0;state.modalEndHour=16;state.modalEndMinute=30;await flushPromises();
 state.onEditorPrimaryServiceCode('TUTORING');await flushPromises();expect(state.modalEndHour).toBe(16);expect(state.modalEndMinute).toBe(30);
 state.modalHour=23;state.modalStartHour=23;state.modalStartMinute=0;state.onEditorEndTime('00:00');await flushPromises();expect(state.modalEndHour).toBe(24);expect(state.editorEndTime).toBe('00:00');
});
it('shows a read-only final record and hides internal status choices',async()=>{const state=await mountGrid(true);state.stackDetailsItems=[{eventId:598,eventKind:'PERSONAL_EVENT',clientId:2545,businessType:'tutoring'}];state.scheduleEventEditId=598;state.requestType='edit_schedule_event';state.editorAppointmentId=370;state.editorAgencyId=453;state.editorStatus='no_show';state.editorStatusBaseline='no_show';await flushPromises();expect(state.editorOutcomeReadOnly).toBe(true);expect(state.editorWorkspaceTabs.map(t=>t.id)).not.toContain('edit');expect(state.editorPublicStatusOptions.map(s=>s.value)).not.toEqual(expect.arrayContaining(['BOOKED','ASSIGNED','TEMPORARY']));expect(state.requestSubmitDisabled).toBe(true);});
