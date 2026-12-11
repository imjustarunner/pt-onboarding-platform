import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { reactive, nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
const m = vi.hoisted(() => ({get:vi.fn(),put:vi.fn(),route:null,prefs:{},colors:{},summary:{},role:'admin'}));
vi.mock('../../../services/api', () => ({default:{get:m.get,put:m.put,post:vi.fn(),delete:vi.fn(),patch:vi.fn()},isApiRateLimited:()=>false}));
vi.mock('vue-router', () => ({useRoute:()=>m.route,useRouter:()=>({push:vi.fn(),replace:vi.fn(),resolve:()=>({href:'/dashboard'})})}));
vi.mock('../../../store/auth', () => ({useAuthStore:()=>({user:{id:7,role:m.role},isAuthenticated:true})}));
vi.mock('../../../store/agency', () => ({useAgencyStore:()=>({currentAgency:{id:2,name:'Test agency',slug:'test',organization_type:'agency',timezone:'America/Denver'},agencies:[],userAgencies:[]})}));
import Grid from '../ScheduleAvailabilityGrid.vue';
import { clearScheduleSummaryCache } from '../../../utils/scheduleSummaryCache.js';
let wrapper;
// These fixtures describe Mountain wall times on October 13 (MDT, UTC−6).
// API timestamps are instants, independent of the browser/test runner's timezone.
const event=(id,start,end)=>({id,kind:'SCHEDULE_HOLD',title:`Block ${id}`,startAt:`2026-10-13T${start}:00-06:00`,endAt:`2026-10-13T${end}:00-06:00`,agencyId:2,providerId:7});
async function mount(props={}, {focusedDay=null}={}) {
  wrapper=shallowMount(Grid,{props:{userId:7,agencyId:2,weekStartYmd:'2026-10-12',...props},global:{stubs:{Teleport:false,RouterLink:true,ClinicalWorkspaceFrame:{template:'<div><slot /></div>'}}}});
  await flushPromises();
  const s=wrapper.vm.$.setupState;
  expect(s.bookingTimezoneIana).toBe('America/Denver');
  if(focusedDay){s.scheduleSpanMode='day';s.focusedDays=[focusedDay];}
  s.summary=m.summary;
  await nextTick();
  return s;
}
async function hoverCell(cell, options) {
  await cell.trigger('mouseenter', options);
  await vi.advanceTimersByTimeAsync(200);
  await nextTick();
}
beforeEach(()=>{
  vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});vi.setSystemTime(new Date('2026-10-12T18:00:00Z'));
  clearScheduleSummaryCache();
  setActivePinia(createPinia());localStorage.clear();vi.clearAllMocks();m.prefs={};m.colors={};m.role='admin';
  m.summary={weekStart:'2026-10-12',scheduleEvents:[event(1,'09:00','14:30'),event(2,'11:00','12:00'),event(3,'13:00','14:00'),event(4,'16:00','17:00')]};
  m.route=reactive({path:'/dashboard',params:{},query:{}});
  m.get.mockImplementation(async url=>({data:url.endsWith('/preferences')?{schedule_display_prefs:m.prefs,schedule_color_overrides:m.colors}:url.includes('/schedule-summary')?m.summary:url.includes('agencies')?[]:{}}));
  m.put.mockResolvedValue({data:{}});
});
afterEach(()=>{wrapper?.unmount();vi.useRealTimers();});
it('keeps long events separate from later overlaps and restores full width afterward',async()=>{
  const s=await mount();s.scheduleSideBySide=true;await nextTick();
  const at=hour=>s.cellBlocks('Tuesday',hour,0).filter(b=>b.kind==='sevt');
  expect(at(9)[0].sideBySideLane).toEqual({col:0,cols:2});
  expect(at(11)[0].sideBySideLane).toEqual({col:1,cols:2});
  expect(at(13)[0].sideBySideLane).toEqual({col:1,cols:2});
  expect(at(16)[0].sideBySideLane).toEqual({col:0,cols:1});
  expect(s.cellBlockStyle(at(11)[0]).left).toContain('50%');
});
it('renders every event rather than capping crowded slots',async()=>{
  m.summary.scheduleEvents=Array.from({length:6},(_,i)=>event(i+1,'11:00','12:00'));
  const s=await mount();s.scheduleSideBySide=true;await nextTick();
  const blocks=s.cellBlocks('Tuesday',11,0);
  expect(blocks).toHaveLength(6);expect(blocks.some(b=>b.kind==='more')).toBe(false);
  expect(new Set(blocks.map(b=>b.sideBySideLane.col)).size).toBe(6);
});
it('offers the saved side-by-side toggle on hover and zooms a single item when enabled',async()=>{
  const s=await mount({}, {focusedDay:'Tuesday'});s.scheduleSideBySide=false;await nextTick();
  const overlap=wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="11"] .cell-blocks');
  await hoverCell(overlap);
  expect(wrapper.findAll('.cell-expanded-item')).toHaveLength(2);
  await wrapper.find('.cell-layout-toggle').trigger('click');
  expect(s.scheduleSideBySide).toBe(true);
  expect(wrapper.find('[data-testid="schedule-side-by-side-setting"]').attributes('aria-checked')).toBe('true');
  await overlap.trigger('mouseleave');
  await hoverCell(wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="16"] .cell-blocks'));
  await vi.advanceTimersByTimeAsync(150);
  expect(wrapper.find('[aria-label="Enlarged schedule items"]').exists()).toBe(true);
  expect(wrapper.findAll('.cell-expanded-item')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(700);
  await flushPromises();
  expect(m.put).toHaveBeenCalledWith('/users/7/preferences',expect.objectContaining({schedule_display_prefs:expect.objectContaining({scheduleSideBySide:true})}),expect.anything());
});
it('uses the viewer preference without delegated edit permission and preserves their other settings',async()=>{
  m.role='provider';
  m.prefs={scheduleSideBySide:true,rowHeightMode:'large',holdReasons:[{code:'CUSTOM',label:'Custom'}]};
  const s=await mount({mode:'admin',userId:91}, {focusedDay:'Tuesday'});expect(s.canAssistScheduleDisplay).toBe(false);expect(s.scheduleSideBySide).toBe(true);
  s.scheduleSideBySide=false;await flushPromises();
  expect(m.put).toHaveBeenLastCalledWith('/users/7/preferences',{schedule_display_prefs:{...m.prefs,layoutDefaultsVersion:2,scheduleSideBySide:false}},expect.anything());
  expect(m.put.mock.calls.some(([url])=>url.includes('/91/'))).toBe(false);
  wrapper.unmount();m.prefs={scheduleSideBySide:true};await mount({}, {focusedDay:'Tuesday'});
  expect(wrapper.vm.$.setupState.scheduleSideBySide).toBe(true);
});
it('hovering a later part of a long event shows the events at that time',async()=>{
  const s=await mount();
  const owner=wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="9"] .cell-blocks');
  const later=wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="11"]');
  vi.spyOn(later.element,'getBoundingClientRect').mockReturnValue({top:400,bottom:500});
  await hoverCell(owner,{clientY:450});
  expect(s.calendarStackContext.hour).toBe(11);
  expect(s.calendarStackItems.map(b=>b.eventId)).toEqual([1,2]);
  expect(wrapper.findAll('.cell-expanded-item')).toHaveLength(2);
});

it('finishes a pending preference save when leaving and never writes it again later',async()=>{
  vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});
  const s=await mount();m.put.mockClear();
  const choice=!s.scheduleSideBySide;s.scheduleSideBySide=choice;await nextTick();
  expect(m.put).not.toHaveBeenCalled();
  wrapper.unmount();
  expect(m.put).toHaveBeenCalledTimes(1);
  expect(m.put).toHaveBeenCalledWith('/users/7/preferences',expect.objectContaining({schedule_display_prefs:expect.objectContaining({scheduleSideBySide:choice})}),expect.anything());
  await vi.advanceTimersByTimeAsync(1000);
  expect(m.put).toHaveBeenCalledTimes(1);
});

it('fades overlapping holds behind appointments without taking a side-by-side lane',async()=>{
  m.summary.scheduleEvents=[event(1,'09:00','15:00'),{...event(2,'11:00','12:00'),kind:'PERSONAL_EVENT',clientId:20}];
  const s=await mount();
  for(const side of [false,true]) {
    s.scheduleSideBySide=side;await nextTick();
    const hold=s.cellBlocks('Tuesday',9,0)[0], appointment=s.cellBlocks('Tuesday',11,0)[0];
    expect(hold.backgroundContext).toBe(true);expect(appointment.backgroundContext).toBe(false);
    expect(s.cellBlockStyle(hold).zIndex).toBeLessThan(s.cellBlockStyle(appointment).zIndex);
    expect(s.cellBlockStyle(hold).opacity).toBeLessThan(0.5);
    if(side)expect(appointment.sideBySideLane).toEqual({col:0,cols:1});
  }
});
it('omits exact-hour time from the grid but retains it in hover and off-hour cards',async()=>{
  m.summary.scheduleEvents=[{...event(1,'13:00','14:00'),kind:'PERSONAL_EVENT',title:'Planning'},{...event(2,'14:30','15:30'),kind:'TEAM_MEETING',title:'Team meeting'}];
  const s=await mount();s.scheduleSideBySide=true;await nextTick();
  const full=s.cellBlocks('Tuesday',13,0)[0], partial=s.cellBlocks('Tuesday',14,0)[0];
  expect(s.gridBlockLabel(full)).not.toContain('1:00');expect(s.gridBlockLabel(full)).toContain('Planning');
  expect(s.gridBlockLabel(partial)).toContain(s.clockRangeLabel(partial.startAt,partial.endAt));
  await hoverCell(wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="13"] .cell-blocks'));
  expect(wrapper.find('.cell-expanded-item').text()).toContain(s.clockRangeLabel(full.startAt,full.endAt));
  s.scheduleSideBySide=false;expect(s.gridBlockLabel(full)).toContain(s.clockRangeLabel(full.startAt,full.endAt));
});
it('uses distinct custom colors and saves only viewer preferences without delegated edit permission',async()=>{
  m.role='provider';
  m.colors={interview:'#123456'};
  m.prefs={rowHeightMode:'large',holdReasons:[{code:'CUSTOM',label:'Custom'}],singleColorEnabled:false,singleColor:'#123ABC'};
  const s=await mount({mode:'admin',userId:91});
  expect(s.canAssistScheduleDisplay).toBe(false);
  expect(s.scheduleColors.interview).toBe('#123456');
  const interview={kind:'sevt',eventKind:'TEAM_MEETING',meetingSubtype:'interview'};
  expect(s.cellBlockStyle(interview)['--blockFill']).not.toBe(s.cellBlockStyle({kind:'supv'})['--blockFill']);
  s.scheduleColors={...s.scheduleColors,interview:'#123456',supervision:'#654321'};
  expect(s.cellBlockStyle(interview)['--blockFill']).toBe('rgba(18, 52, 86, 0.12)');
  await s.saveScheduleColors();
  expect(m.put).toHaveBeenLastCalledWith('/users/7/preferences',{
    schedule_color_overrides:expect.objectContaining({interview:'#123456',supervision:'#654321'}),
    schedule_display_prefs:{...m.prefs,schedulePaletteVersion:2}
  },expect.anything());
  expect(m.put.mock.calls.some(([url])=>url.includes('/91/'))).toBe(false);
});

it.each([
  { left: 100, right: 240, side: 'right' },
  { left: 800, right: 940, side: 'left' }
])('positions the preview to the $side without covering the hovered day', async ({ left, right, side }) => {
  const s = await mount();
  const cell = wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="11"]');
  vi.spyOn(cell.element, 'getBoundingClientRect').mockReturnValue({ left, right, top: 200, bottom: 280 });
  await hoverCell(cell.find('.cell-blocks'), { clientY: 220 });
  const style = s.calendarStackPosition;
  const x = parseFloat(style.left), width = parseFloat(style.width);
  if (side === 'right') expect(x).toBeGreaterThanOrEqual(right);
  else expect(x + width).toBeLessThanOrEqual(left);
  expect(x).toBeGreaterThanOrEqual(12);
  expect(x + width).toBeLessThanOrEqual(window.innerWidth - 12);
  expect(parseFloat(style.top) + parseFloat(style.maxHeight)).toBeLessThanOrEqual(window.innerHeight - 12);
  expect(cell.attributes('title')).toBeUndefined();
  expect(cell.findAll('[title]')).toHaveLength(0);
  expect(cell.find('.cell-block').attributes('aria-label')).toBeTruthy();
});

it('closes on calendar scroll and resize but allows scrolling within the preview', async () => {
  await mount({}, {focusedDay:'Tuesday'});
  const owner = wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="11"] .cell-blocks');
  await hoverCell(owner);
  await wrapper.find('.cell-expanded-list').trigger('scroll');
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  window.dispatchEvent(new Event('scroll')); await nextTick();
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
  await hoverCell(owner);
  window.dispatchEvent(new Event('resize')); await nextTick();
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
});

it('lets the pointer cross into the side preview and dismisses after leaving', async () => {
  // Settle asynchronous startup before controlling the hover-dismiss clock.
  // This interaction needs only Tuesday, not repeated full-week rerenders.
  await mount({}, {focusedDay:'Tuesday'});
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const owner = wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="11"] .cell-blocks');
  await hoverCell(owner);
  await owner.trigger('mouseleave');
  vi.advanceTimersByTime(80);await nextTick();
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  await wrapper.find('.cell-expanded-list').trigger('mouseenter');
  vi.advanceTimersByTime(200);await nextTick();
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  await owner.trigger('mouseleave');
  vi.advanceTimersByTime(949);await nextTick();
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  vi.advanceTimersByTime(1);await nextTick();
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
});

it('keeps narrow days clear on hover while retaining explicit preview access', async () => {
  await mount({}, {focusedDay:'Tuesday'});
  const cell = wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="11"]');
  vi.spyOn(cell.element, 'getBoundingClientRect').mockReturnValue({ left: 12, right: window.innerWidth - 12, top: 200, bottom: 280 });
  await hoverCell(cell.find('.cell-blocks'));
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
  await cell.find('.cell-multi-pick-badge').trigger('click');
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  await cell.find('.cell-blocks').trigger('keydown', { key: 'Escape' });
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
});

it('keeps the original hour when crossing the gap into a preview beside a later row', async () => {
  const s = await mount();
  const owner = wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="11"] .cell-blocks');
  await hoverCell(owner);
  vi.spyOn(wrapper.find('.cell-expanded-list').element, 'getBoundingClientRect')
    .mockReturnValue({ left: 250, right: 670, top: 200, bottom: 640 });
  vi.spyOn(wrapper.find('.sched-cell[data-day="Tuesday"][data-hour="13"]').element, 'getBoundingClientRect')
    .mockReturnValue({ left: 100, right: 240, top: 400, bottom: 480 });
  await owner.trigger('mouseleave');
  await owner.trigger('mouseenter', { clientX: 300, clientY: 450 });
  expect(s.calendarStackContext.hour).toBe(11);
  expect(s.calendarStackItems.map(b => b.eventId)).toEqual([1, 2]);
});

it('keeps an explicit parent week with legacy layout defaults at either entry point', async () => {
  m.prefs = {spanMode:'day',scheduleSideBySide:false,hideWeekend:true};
  for (const path of ['/dashboard','/itsco/my-schedule']) {
    m.route.path=path;
    const s=await mount({mode:'self',compactPageChrome:true,spanMode:'week'});
    expect(s.scheduleSpanMode).toBe('week');
    expect(s.focusedDays).toEqual([]);
    expect(s.hideWeekend).toBe(true);
    expect(s.scheduleSideBySide).toBe(true);
    wrapper.unmount();
  }
});
it('keeps saved agenda and post-rollout layout choices without an explicit parent view', async () => {
  m.prefs={layoutDefaultsVersion:2,spanMode:'agenda',scheduleSideBySide:false,hideWeekend:true};
  const s=await mount({mode:'self'});
  expect(s.scheduleSpanMode).toBe('agenda');
  expect(s.scheduleSideBySide).toBe(false);
  expect(s.hideWeekend).toBe(true);
  s.setScheduleSpanMode('day');await nextTick();
  expect(s.scheduleSpanMode).toBe('day');
});
it('keeps compact settings discoverable without the old permanent helper', async () => {
  await mount({mode:'self',compactPageChrome:true});
  expect(wrapper.find('.sched-settings-tip').exists()).toBe(false);
  const settings = wrapper.get('[data-tour="my-schedule-settings"]');
  expect(settings.attributes('title')).toContain('layout');
  await settings.trigger('click');
  expect(settings.attributes('aria-expanded')).toBe('true');
});

it('delays a hover preview and clears it after leaving for an empty slot', async () => {
  await mount({}, {focusedDay:'Tuesday'});
  const owner = wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="11"] .cell-blocks');
  await owner.trigger('mouseenter');
  await vi.advanceTimersByTimeAsync(199);
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  await wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="11"] .cell-blocks').trigger('mouseleave');
  await wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="15"]').trigger('mouseenter');
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  await vi.advanceTimersByTimeAsync(950);
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
});
it('opens the move dialog when the target local time happens to equal the original UTC clock', async () => {
  const s = await mount({}, {focusedDay:'Tuesday'});
  s.openAppointmentMoveConfirm({appointmentId:55, kind:'sevt', durationMs:3600000,
    startAt:'2026-10-13T11:00:00Z',endAt:'2026-10-13T12:00:00Z'}, {dayName:'Tuesday',hour:11,minute:0});
  await nextTick();
  expect(s.appointmentMoveDraft.newStartAt).toBe('2026-10-13T11:00:00');
  expect(s.showAppointmentMoveModal).toBe(true);
});

it('preserves the exact start, height and lane of a highlighted one-minute overlap',async()=>{
  m.summary.scheduleEvents=[{...event(1,'13:00','13:53'),appointmentId:51},{...event(2,'13:52','14:52'),appointmentId:52}];
  const s=await mount({}, {focusedDay:'Tuesday'});
  s.scheduleSideBySide=true;
  await nextTick();
  const cards=s.cellBlocks('Tuesday',13,0).filter(b=>b.kind==='sevt');
  expect(cards).toHaveLength(2);
  const block=cards.find(b=>Number(b.appointmentId)===52);
  expect(block.scheduleOverlap).toBe(true);
  expect(parseFloat(s.cellBlockStyle(cards.find(b=>Number(b.appointmentId)===51)).top)).toBe(0);
  const style=s.cellBlockStyle(block);
  expect(parseFloat(style.top)).toBeCloseTo(86.67);
  expect(style.height).toContain('100%');
  expect(style.left).toContain('50%');
  expect(style.outline).toContain('solid');
});

it('keeps a clicked chooser open across other rows until the user makes a selection or dismisses it',async()=>{
  await mount({}, {focusedDay:'Tuesday'});
  const cell=wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="11"]');
  await cell.get('.cell-multi-pick-badge').trigger('click');
  await cell.get('.cell-blocks').trigger('mouseleave');
  await hoverCell(wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="16"] .cell-blocks'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(wrapper.findAll('.cell-expanded-item')).toHaveLength(2);
  await cell.get('.cell-blocks').trigger('keydown',{key:'Escape'});
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
});

it('anchors a magnified chooser using the displayed item edge',async()=>{
 const s=await mount({}, {focusedDay:'Tuesday'});
 const cell=wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="11"]');
 const owner=cell.get('.cell-blocks');
 Object.defineProperty(owner.element,'currentCSSZoom',{value:1.5});
 vi.spyOn(cell.element,'getBoundingClientRect').mockReturnValue({left:108,right:308,top:75,bottom:165});
 await hoverCell(owner,{clientY:110});
 expect(parseFloat(s.calendarStackPosition.left)*1.5).toBeCloseTo(308);
 expect(parseFloat(s.calendarStackPosition.top)*1.5).toBeCloseTo(Math.max(12,Math.min(110 - 48*1.5,window.innerHeight - 660 - 12)));
});

it('gives a hover preview time to cross the next row and keeps it open while the pointer is inside', async () => {
  await mount({}, { focusedDay: 'Tuesday' });
  const owner = wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="11"] .cell-blocks');
  await hoverCell(owner);
  await owner.trigger('mouseleave');
  await wrapper.get('.sched-cell[data-day="Tuesday"][data-hour="12"]').trigger('mouseenter');
  await vi.advanceTimersByTimeAsync(650);
  const list = wrapper.get('.cell-expanded-list');
  await list.trigger('mouseenter');
  await vi.advanceTimersByTimeAsync(1000);
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(true);
  await list.trigger('mouseleave');
  await vi.advanceTimersByTimeAsync(1000);
  expect(wrapper.find('.cell-expanded-list').exists()).toBe(false);
});
