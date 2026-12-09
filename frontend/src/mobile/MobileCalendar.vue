<script setup>
import {serviceLocationDisplay} from '../utils/serviceLocationDisplay.js';
import {computed,defineAsyncComponent,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue';
import axios from 'axios';
import {Plus,CalendarDays,ChevronLeft,ChevronRight,RefreshCw,Pencil,GripVertical,ArrowUpRight,Building2,X,MessageSquare,ChevronDown,ChevronUp} from '@lucide/vue';
import {calendarClock,calendarInitialMinute,calendarMinute,calendarTimeInput,mobileScheduleHandoffFields,layoutMobileCalendar,localCalendarDay,shiftCalendarDay} from './mobileCalendar.js';
import MobileIdentityAvatar from './MobileIdentityAvatar.vue';
import MobilePersonProfile from './MobilePersonProfile.vue';
import {formatPhoneForDisplay} from '../utils/phoneDisplay.js';
import {readMobileViewPreference,writeMobileViewPreference} from './mobileViewPreferences.js';
import {mobileWorkspaceClient} from './clinicalTransport.js';
import {mobileAppointmentStatus,mobileAppointmentLocation} from './mobileAppointmentPresentation.js';
import SecureSessionCommentButton from '../components/session-comments/SecureSessionCommentButton.vue';
const props=defineProps({apiBase:String,sessionToken:String,userId:[String,Number],agencyId:[String,Number],timeZone:{type:String,default:()=>Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Denver'},visible:{type:Boolean,default:true},showIntro:{type:Boolean,default:true}});
const emit=defineEmits(['open','comments','message','open-full','open-snapshot','compose-email','intro-dismiss']);
const root=ref(null),sticky=ref(null),profile=ref(null),toolsCollapsed=ref(readMobileViewPreference(props.userId,'calendar','toolsCollapsed',!props.showIntro));
const now=ref(new Date()),followingClock=ref(true);let clockTimer;
const day=ref(localCalendarDay(new Date(),props.timeZone)),mode=ref('day'),office=ref(false),items=ref([]),officeData=ref({}),officeId=ref(''),loading=ref(true),error=ref(''),notice=ref(''),scroller=ref(null),grid=ref(null),selection=ref(null),editor=ref(null),editorOptions=ref({agencies:[],clients:[],services:[],locations:[]}),editorLoading=ref(false),saving=ref(false),editorError=ref(''),sameDayWarning=ref(false);
const DayCancellationDialog = defineAsyncComponent(() => import('../components/schedule/DayCancellationDialog.vue'));
const scheduling = computed(() => mobileWorkspaceClient(props.apiBase,props.sessionToken,'/schedule'));
const cancellationTarget = ref(null);
function openCancellation(appointment = null) {
  const timeZone = appointment?.sourceTimezone || props.timeZone;
  cancellationTarget.value = {
    providerId:Number(appointment?.providerUserId || props.userId),
    agencyId:Number(appointment?.agencyId || props.agencyId),
    date:appointment ? localCalendarDay(new Date(appointment.startAt),timeZone) : day.value,
    timeZone,
    appointmentId:appointment?.id
  };
}
function cancellationSaved() {
  closeEditor();
  cache.clear();
  void load(true);
}
const personalBlock = computed(() => ['personal_event','schedule_hold'].includes(editor.value?.action));
async function savePersonalBlock() {
  const entry = editor.value;
  if (saving.value || !entry?.date || (!entry.allDay && entry.end <= entry.start)) {
    editorError.value = 'Choose a date and an end time after the start time.';
    return;
  }
  saving.value = true;
  editorError.value = '';
  try {
    const timeZone = entry.timeZone || props.timeZone;
    await scheduling.value.post('/personal-blocks', {
      action: entry.action, agencyId: Number(entry.agencyId), title: entry.title, allDay: !!entry.allDay,
      timeZone, startDate: entry.date,
      ...(!entry.allDay ? {startAt: `${entry.date}T${entry.start}:00`, endAt: `${entry.date}T${entry.end}:00`} : {})
    });
    cache.clear();
    editor.value = null;
    notice.value = 'Added to your schedule.';
    await load(true);
  } catch (e) {
    editorError.value = e.response?.data?.error?.message || 'The event could not be saved.';
  } finally { saving.value = false; }
}
let version=0,editorVersion=0,drag=null,timer,observer,positionFrame=0,positionEpoch=0,pendingPosition=false,userScrolling=false;const cache=new Map(),positions=new Map();
const positionKey=()=>`${props.agencyId}:${day.value}`;const phone=person=>formatPhoneForDisplay(person.workPhone,person.workPhoneExtension);
function rememberPosition(key=positionKey()){if(scroller.value&&props.visible&&!office.value&&mode.value==='day'&&!pendingPosition)positions.set(key,scroller.value.scrollTop);}
function measure(){if(pendingPosition)queuePosition();}
function collapseTools(){toolsCollapsed.value=true;writeMobileViewPreference(props.userId,'calendar','toolsCollapsed',true);}
function toggleTools(){toolsCollapsed.value=!toolsCollapsed.value;writeMobileViewPreference(props.userId,'calendar','toolsCollapsed',toolsCollapsed.value);}
function onUserScroll(){if(!userScrolling)return;followingClock.value=false;pendingPosition=false;positions.set(positionKey(),scroller.value.scrollTop);collapseTools();if(props.showIntro)emit('intro-dismiss');}
function resetToday(){followingClock.value=true;now.value=new Date();rememberPosition();office.value=false;day.value=localCalendarDay(new Date(),props.timeZone);mode.value='day';positions.delete(positionKey());void positionDay();}
defineExpose({resetToday,editBooking,refresh:()=>{cache.clear();return load(true);}});const config=()=>({headers:{'X-Quick-View-Session':props.sessionToken},withCredentials:true});
function updateClock(){const previous=calendarMinute(now.value.toISOString(),props.timeZone);now.value=new Date();const current=calendarMinute(now.value.toISOString(),props.timeZone);if(props.visible&&followingClock.value&&!editor.value&&!drag&&day.value===current.day&&Math.floor(previous.minute/60)!==Math.floor(current.minute/60)){positions.delete(positionKey());void positionDay();}}
const nowMinute=computed(()=>day.value===localCalendarDay(now.value,props.timeZone)?calendarMinute(now.value.toISOString(),props.timeZone).minute:null);
const dayLabel=computed(()=>new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(`${day.value}T12:00:00Z`)));
const title=item=>item.hasClient?`${item.clientMaskedName || item.clientInitials || 'Client session'}${item.serviceCode?' · '+item.serviceCode:''}`:item.title || 'Schedule event';
const clock=value=>calendarClock(value,props.timeZone);
const layout=computed(()=>layoutMobileCalendar(items.value,day.value,props.timeZone));const allDay=computed(()=>items.value.filter(item=>item.allDay));const filteredOffices=computed(()=>!officeId.value?officeData.value.offices || []:(officeData.value.offices || []).filter(row=>Number(row.id)===Number(officeId.value)));const currentService=computed(()=>editorOptions.value.services?.find(row=>Number(row.id)===Number(editor.value?.tenantServiceId)));
function applyPosition(epoch){if(epoch!==positionEpoch||!props.visible||office.value||mode.value!=='day'||!scroller.value)return;const target=positions.get(positionKey())??calendarInitialMinute(items.value,day.value,props.timeZone,now.value)*1.2;scroller.value.scrollTop=target; // Reapply when a hidden mounted surface gains a real viewport.
 if(scroller.value.clientHeight>0)pendingPosition=false;}
function queuePosition(){if(typeof requestAnimationFrame!=='function')return;cancelAnimationFrame(positionFrame);const epoch=positionEpoch;positionFrame=requestAnimationFrame(()=>{applyPosition(epoch);positionFrame=requestAnimationFrame(()=>applyPosition(epoch));});}
async function positionDay(){pendingPosition=true;userScrolling=false;const epoch=++positionEpoch;await nextTick();applyPosition(epoch);queuePosition();}
let activeRead = null;

function displayResponse(data, isOffice) {
  officeData.value = isOffice ? data : {};
  items.value = isOffice ? [] : data.items;
}

async function load(force = false) {
  const isOffice = office.value;
  const key = JSON.stringify([props.userId, props.agencyId, props.timeZone, day.value, isOffice]);
  const token = props.sessionToken;
  if (activeRead?.key === key && activeRead.token === token && activeRead.version === version) return;
  activeRead?.controller.abort();
  activeRead = null;
  const request = ++version;
  const cached = cache.get(key);
  error.value = '';
  if (cached) {
    displayResponse(cached.data, isOffice);
    if (!force && Date.now() - cached.at < 60000) {
      loading.value = false;
      await positionDay();
      return;
    }
  } else {
    items.value = [];
    officeData.value = {};
  }

  const controller = new AbortController();
  activeRead = {key, token, version:request, controller};
  loading.value = true;
  try {
    const {data} = await axios.get(`${props.apiBase}/${isOffice ? 'office' : 'calendar/day'}`, {
      ...config(), params:{day:day.value, timeZone:props.timeZone}, signal:controller.signal, timeout:30000
    });
    if (request !== version || token !== props.sessionToken) return;
    const valid = isOffice
      ? Array.isArray(data?.mySlots) && Array.isArray(data?.locations) && Array.isArray(data?.offices)
      : Array.isArray(data?.items) && data.items.every(item => item && typeof item === 'object');
    if (!valid) throw new Error('Invalid schedule response');
    displayResponse(data, isOffice);
    cache.set(key, {data, at:Date.now()});
    if (cache.size > 8) cache.delete(cache.keys().next().value);
    await positionDay();
  } catch (e) {
    if (request !== version || token !== props.sessionToken) return;
    if ([401,403,423].includes(e.response?.status)) {
      cache.clear();
      items.value = [];
      officeData.value = {};
    }
    error.value = e.response?.data?.error?.message || 'Your schedule could not be loaded. Try again.';
  } finally {
    if (request === version) {
      loading.value = false;
      activeRead = null;
    }
  }
}

function selectDay(event) {
  const input = event.target;
  if (input.value && input.validity.valid && /^\d{4}-\d{2}-\d{2}$/.test(input.value)) day.value = input.value;
  else input.value = day.value;
}
async function moveDay(amount){day.value=shiftCalendarDay(day.value,amount);}
let daySwipe = null;
function startDaySwipe(event) {
  daySwipe = null;
  if (event.touches?.length !== 1 || event.target?.closest('.range-grip, .event-grip, .office-filter, input, select, textarea')) return;
  const touch = event.touches[0];
  const bounds = root.value?.getBoundingClientRect();
  if (bounds?.width && (touch.clientX - bounds.left < 24 || bounds.right - touch.clientX < 24)) return;
  const scrollArea = event.target?.closest('.day-scroll, .agenda, .all-day, .calendar-content-office');
  daySwipe = { id: touch.identifier, x: touch.clientX, y: touch.clientY, scrollArea, scrollTop: scrollArea?.scrollTop };
}
function endDaySwipe(event) {
  const gesture = daySwipe;
  daySwipe = null;
  if (!gesture || event.touches?.length || gesture.scrollArea?.scrollTop !== gesture.scrollTop) return;
  const touch = Array.from(event.changedTouches || []).find(item => item.identifier === gesture.id);
  if (!touch) return;
  const dx = touch.clientX - gesture.x, dy = touch.clientY - gesture.y;
  if (Math.abs(dx) >= 55 && Math.abs(dx) > 1.5 * Math.abs(dy)) moveDay(dx < 0 ? 1 : -1);
}
function cancelDaySwipe() {
  daySwipe = null;
}
async function loadOptions(agencyId){const request=++editorVersion;editorLoading.value=true;editorError.value='';try{const {data}=await axios.get(`${props.apiBase}/schedule/options`,{...config(),params:{agencyId}});if(request!==editorVersion)return;editorOptions.value={...editorOptions.value,...data};}catch(e){if(request===editorVersion)editorError.value=e.response?.data?.error?.message || 'Scheduling choices could not load.';}finally{if(request===editorVersion)editorLoading.value=false;}}
async function newBooking(start=420,end=start+60){editor.value={action:'',agencyId:Number(props.agencyId),date:day.value,start:calendarTimeInput(start),end:calendarTimeInput(Math.min(1439,end)),tenantServiceId:'',clientIds:[],serviceLocationId:'',modality:'IN_PERSON',notes:'',othersPresentNames:'',recurrence:'ONCE',occurrenceCount:12,notificationMode:'default',videoRoomMode:'unique_session'};sameDayWarning.value=false;await loadActions(editor.value.agencyId);}
async function loadActions(agencyId){const request=++editorVersion;editorLoading.value=true;editorError.value='';editorOptions.value={agencies:[],actions:[],clients:[],services:[],locations:[]};try{const {data}=await axios.get(`${props.apiBase}/schedule/actions`,{...config(),params:{agencyId}});if(request!==editorVersion)return;editorOptions.value=data;}catch(e){if(request===editorVersion)editorError.value=e.response?.data?.error?.message || 'Scheduling actions could not load.';}finally{if(request===editorVersion)editorLoading.value=false;}}
async function chooseScheduleAction(action){if(editorLoading.value||saving.value||!editorOptions.value.actions?.some(row=>row.id===action.id))return;if(action.id==='individual_session'){editor.value.action=action.id;await loadOptions(editor.value.agencyId);return;}if(['personal_event','schedule_hold'].includes(action.id)){editor.value.action=action.id;return;}const selected=mobileScheduleHandoffFields({scheduleAction:action.id,scheduleDate:editor.value.date,scheduleStart:editor.value.start,scheduleEnd:editor.value.end,scheduleTimeZone:editor.value.timeZone||props.timeZone});if(!selected.scheduleAction){editorError.value='Choose a valid date and start/end times.';return;}emit('open-full',{kind:'schedule',agencyId:Number(editor.value.agencyId),...selected});closeEditor();}
async function editBooking(item,minute=null){if(item.canceled)return;if(!item.appointmentId){emit('open-full',{kind:'schedule',agencyId:item.agencyId || props.agencyId});return;}const request=++editorVersion;editorLoading.value=true;editorError.value='';editor.value={id:item.appointmentId,agencyId:Number(item.agencyId || props.agencyId),date:day.value,start:'',end:'',clientIds:[]};sameDayWarning.value=false;try{const {data}=await axios.get(`${props.apiBase}/schedule/appointments/${item.appointmentId}`,config());if(request!==editorVersion)return;const a=data.appointment,start=calendarMinute(a.startAt,a.sourceTimezone || props.timeZone),end=calendarMinute(a.endAt,a.sourceTimezone || props.timeZone);editor.value={...a,date:minute===null?start.day:day.value,start:calendarTimeInput(minute===null?start.minute:minute),end:calendarTimeInput(minute===null?end.minute:Math.min(1439,minute+Math.max(15,end.minute-start.minute))),clientIds:(a.participants || []).filter(p=>p.role==='client').map(p=>Number(p.clientId)),timeZone:minute===null?(a.sourceTimezone || props.timeZone):props.timeZone,recurrence:'ONCE'};await loadOptions(a.agencyId);}catch(e){editorError.value=e.response?.data?.error?.message || 'This appointment could not be opened.';}finally{editorLoading.value=false;}}
function closeEditor(){if(saving.value)return;++editorVersion;editor.value=null;editorError.value='';selection.value=null;}
async function save(){const e=editor.value;if(!e || saving.value || editorLoading.value)return;editorError.value='';if(!e.date||!e.start||!e.end||e.end<=e.start||!e.tenantServiceId||!e.clientIds?.length){editorError.value='Choose a service, client, and valid start/end times.';return;}saving.value=true;try{const body={agencyId:Number(e.agencyId),tenantServiceId:Number(e.tenantServiceId),serviceCode:currentService.value?.serviceCode || e.serviceCode,serviceLocationId:Number(e.serviceLocationId)||null,startAt:`${e.date} ${e.start}:00`,endAt:`${e.date} ${e.end}:00`,timeZone:e.timeZone || props.timeZone,modality:e.modality,notes:e.notes || '',othersPresentNames:e.othersPresentNames || '',notificationMode:e.notificationMode || 'default',videoRoomMode:e.videoRoomMode || 'unique_session',participants:e.clientIds.map(id=>({role:'client',clientId:Number(id),receivesReminders:true})),...(!e.id?{recurrence:e.recurrence,occurrenceCount:Number(e.occurrenceCount)}:{}),acknowledgeSameDayServices:sameDayWarning.value};await axios[e.id?'patch':'post'](`${props.apiBase}/schedule/appointments${e.id?'/'+e.id:''}`,body,config());cache.clear();notice.value=e.id?'Appointment updated.':'Appointment scheduled.';saving.value=false;closeEditor();await load(true);}catch(error){sameDayWarning.value=error.response?.data?.error?.code==='SAME_DAY_SERVICE_WARNING';const created=error.response?.data?.createdAppointmentIds;editorError.value=(error.response?.data?.error?.message || 'The appointment was not saved. Your entries are preserved.')+(created?.length?` Some appointments were created (${created.join(', ')}). Review the full schedule before retrying.`:'');if(created?.length){cache.clear();await load(true);}}finally{saving.value=false;}}
async function recordConfirmation() {
  const appointment = editor.value;
  if (!appointment?.rsvpAvailable || saving.value) return;
  if (!window.confirm('Record that the client confirmed this appointment with you?')) return;
  saving.value = true;
  editorError.value = '';
  try {
    const {data} = await axios.post(
      `${props.apiBase}/schedule/appointments/${appointment.id}/staff-confirmation`,
      {clientConfirmedWithStaff: true},
      config()
    );
    appointment.status = data.status;
    appointment.rsvpStatus = 'confirmed';
    cache.clear();
    notice.value = 'Appointment confirmation recorded.';
    await load(true);
  } catch (error) {
    editorError.value = error.response?.data?.error?.message || 'Confirmation could not be recorded.';
  } finally {
    saving.value = false;
  }
}
function setService(){const service=currentService.value;if(!service)return;if(service.modality==='TELEHEALTH')editor.value.modality='TELEHEALTH';else if(service.modality==='IN_PERSON')editor.value.modality='IN_PERSON';}
function setLocation(){const location=editorOptions.value.locations?.find(p=>Number(p.id)===Number(editor.value.serviceLocationId));if(location)editor.value.modality=['02','10'].includes(String(location.placeOfService).padStart(2,'0'))?'TELEHEALTH':'IN_PERSON';}
function minuteAt(event){return Math.max(0,Math.min(1425,Math.floor((event.clientY-grid.value.getBoundingClientRect().top)/18)*15));}
function startDrag(event,item=null){if(event.button!==undefined&&event.button!==0)return;event.preventDefault();event.stopPropagation();drag={id:event.pointerId,node:event.currentTarget,start:minuteAt(event),item};event.currentTarget.setPointerCapture?.(event.pointerId);selection.value={start:drag.start,end:Math.min(1440,drag.start+60),moving:!!item};}
function moveDrag(event){if(!drag)return;const minute=minuteAt(event);selection.value=drag.item?{start:minute,end:Math.min(1440,minute+Math.max(15,calendarMinute(drag.item.endAt,props.timeZone).minute-calendarMinute(drag.item.startAt,props.timeZone).minute)),moving:true}:{start:Math.min(drag.start,minute),end:Math.min(1440,Math.max(drag.start,minute)+15)};}
function endDrag(){if(!drag)return;const current=drag,range=selection.value;drag=null;selection.value=null;if(current.item)void editBooking(current.item,range.start);else void newBooking(range.start,range.end);}
function cancelDrag(){drag=null;selection.value=null;}
watch([day,office,()=>props.agencyId,()=>props.timeZone],(value,previous)=>{if(previous&&!previous[1]&&mode.value==='day'&&scroller.value&&!pendingPosition)positions.set(`${previous[2]}:${previous[0]}`,scroller.value.scrollTop);void load();});watch(mode,(value,old)=>{if(old==='day'&&scroller.value&&!pendingPosition)positions.set(positionKey(),scroller.value.scrollTop);if(value==='day')void positionDay();});watch(()=>props.visible,value=>{if(value){measure();void load(true);}else if(scroller.value&&!office.value&&mode.value==='day'&&!pendingPosition)positions.set(positionKey(),scroller.value.scrollTop);});watch(()=>props.sessionToken,()=>{version++;editorVersion++;cache.clear();positions.clear();items.value=[];officeData.value={};editor.value=null;profile.value=null;if(props.visible)void load();});watch(notice,value=>{clearTimeout(timer);if(value)timer=setTimeout(()=>notice.value='',5000);});onMounted(()=>{clockTimer=setInterval(updateClock,30000);measure();if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(measure);for(const element of [sticky.value,root.value])if(element)observer.observe(element);}window.addEventListener('resize',measure);void load();});watch(scroller,element=>{if(element){observer?.observe(element);if(props.visible)void positionDay();}});onBeforeUnmount(()=>{activeRead?.controller.abort();clearInterval(clockTimer);version++;editorVersion++;cache.clear();positions.clear();clearTimeout(timer);observer?.disconnect();window.removeEventListener('resize',measure);if(typeof cancelAnimationFrame==='function')cancelAnimationFrame(positionFrame);});
</script>
<template>
 <section ref="root" class="mobile-calendar" aria-label="Your schedule"><div ref="sticky" class="calendar-sticky"><div class="calendar-heading"><strong>{{dayLabel}}</strong><button v-if="agencyId" type="button" @click="emit('open-snapshot')">Weekly snapshot</button><button aria-label="Refresh schedule" :disabled="loading" @click="load(true)"><RefreshCw :size="17"/></button></div><div class="calendar-toolbar"><button aria-label="Previous day" @click="moveDay(-1)"><ChevronLeft :size="18"/></button><button @click="resetToday">Today</button><input type="date" :value="day" @change="selectDay" aria-label="Calendar date" :title="timeZone"/><button aria-label="Next day" @click="moveDay(1)"><ChevronRight :size="18"/></button><button :aria-pressed="office" @click="office=!office"><Building2 :size="17"/>{{office?'My day':'Office'}}</button><button v-if="!office" class="tools-toggle" :aria-expanded="!toolsCollapsed" aria-label="Schedule display and actions" @click="toggleTools"><ChevronDown v-if="toolsCollapsed" :size="16"/><ChevronUp v-else :size="16"/></button></div><template v-if="!office"><div v-if="!toolsCollapsed" class="calendar-actions"><div class="modes"><button :aria-pressed="mode==='day'" @click="mode='day'">Day</button><button :aria-pressed="mode==='agenda'" @click="mode='agenda'">Agenda</button></div><button class="primary" @click="newBooking()"><Plus :size="16"/>Schedule</button><button @click="emit('open-full',{kind:'schedule',agencyId})"><ArrowUpRight :size="16"/>Full schedule</button><button type="button" v-if="userId" @click="openCancellation()">Cancel day</button></div><p v-if="showIntro&&!toolsCollapsed" class="hint">Tap a time to schedule. Drag a grip to select time or move an appointment, then review and save.</p></template></div>
 <p v-if="error" class="error" role="alert">{{error}}</p><p v-if="notice" class="notice" role="status">{{notice}}</p><p v-if="loading&&!items.length&&!officeData.mySlots" class="calendar-loading" role="status">Loading your schedule…</p>
 <p v-if="!office && mode==='day' && !loading && !error && !items.length" class="calendar-loading" role="status">Nothing scheduled this day.</p>
 <div class="calendar-content" @touchstart.passive="startDaySwipe" @touchend.passive="endDaySwipe" @touchcancel="cancelDaySwipe" :class="{'calendar-content-office':office,'calendar-past':day<localCalendarDay(now,timeZone)}">
 <template v-if="!office"><div v-if="allDay.length" class="all-day"><div v-for="item in allDay" :key="item.id"><button @click="emit('open',item)">{{title(item)}} · All day</button><button v-if="item.appointmentId" type="button" :aria-label="`Session comments for ${title(item)}`" @click="emit('comments',item)">🔒 Session comments</button><SecureSessionCommentButton v-if="item.appointmentId" :appointment-id="item.appointmentId" :client-id="item.clientId" icon-only /></div></div>
 <div v-if="mode==='day'" ref="scroller" class="day-scroll" aria-label="24 hour day schedule" @wheel="userScrolling=true" @touchstart="userScrolling=true" @pointerdown="userScrolling=true" @keydown="userScrolling=true" @scroll="onUserScroll"><div ref="grid" class="day-grid"><div v-if="nowMinute!==null" class="current-time" :style="{top:`${nowMinute*1.2}px`}" role="status" :aria-label="`Current time ${clock(now.toISOString())}`"><span>{{clock(now.toISOString())}}</span></div><div v-for="hour in 24" :key="hour" class="hour" :style="{top:(hour-1)*72+'px'}"><time>{{hour===1?'12 AM':hour<13?(hour-1)+' AM':hour===13?'12 PM':(hour-13)+' PM'}}</time><button class="hour-slot" :aria-label="`Schedule at ${calendarTimeInput((hour-1)*60)}`" @click="newBooking((hour-1)*60)"></button><button class="range-grip" :aria-label="`Drag to select time from ${calendarTimeInput((hour-1)*60)}`" @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="cancelDrag"><GripVertical :size="14"/></button></div><div v-if="selection" class="time-selection" :style="{top:selection.start*1.2+'px',height:(selection.end-selection.start)*1.2+'px'}">{{calendarTimeInput(selection.start)}}–{{calendarTimeInput(selection.end)}}</div><article v-for="row in layout" :key="row.item.id" class="event" :class="{reservation:row.item.kind==='OFFICE',canceled:row.item.canceled}" :style="{top:row.start*1.2+'px',height:Math.max(22,(row.end-row.start)*1.2-3)+'px',left:`calc(51px + (100% - 55px) * ${row.column/row.columns})`,width:`calc((100% - 55px) / ${row.columns} - 3px)`}"><button class="event-open" @click="emit('open',row.item)"><strong><img v-if="row.item.agencyLogoUrl" :src="row.item.agencyLogoUrl" :alt="row.item.agencyName || ''"/> {{title(row.item)}}</strong><small v-if="row.item.appointmentId" class="event-status">{{mobileAppointmentStatus(row.item)}}</small><small class="event-time">{{clock(row.item.startAt)}}–{{clock(row.item.endAt)}}<template v-if="mobileAppointmentLocation(row.item)"> · {{mobileAppointmentLocation(row.item)}}</template></small></button><div class="event-tools"><button v-if="row.item.appointmentId" type="button" class="event-comments-entry" :aria-label="`Session comments for ${title(row.item)}`" title="Session comments" @click="emit('comments',row.item)">🔒</button><SecureSessionCommentButton v-if="row.item.appointmentId" :appointment-id="row.item.appointmentId" :client-id="row.item.clientId" icon-only /><button v-if="!row.item.canceled" :aria-label="`Edit ${title(row.item)}`" @click="editBooking(row.item)"><Pencil :size="13"/></button><button v-if="row.item.appointmentId && !row.item.canceled" class="event-grip" :aria-label="`Drag to reschedule ${title(row.item)}`" @pointerdown="startDrag($event,row.item)" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="cancelDrag"><GripVertical :size="14"/></button></div></article></div></div>
 <div v-else class="agenda"><article v-for="item in items" :key="item.id"><button @click="emit('open',item)"><strong><img v-if="item.agencyLogoUrl" :src="item.agencyLogoUrl" :alt="item.agencyName || ''"/> {{title(item)}}</strong><small>{{item.allDay?'All day':clock(item.startAt)+'–'+clock(item.endAt)}}<template v-if="item.appointmentId"> · {{mobileAppointmentStatus(item)}}</template></small><small v-if="mobileAppointmentLocation(item)">{{mobileAppointmentLocation(item)}}</small></button><button v-if="item.appointmentId" type="button" :aria-label="`Session comments for ${title(item)}`" @click="emit('comments',item)">🔒 Session comments</button><SecureSessionCommentButton v-if="item.appointmentId" :appointment-id="item.appointmentId" :client-id="item.clientId" icon-only /><button v-if="!item.canceled" :aria-label="`Edit ${title(item)}`" @click="editBooking(item)"><Pencil :size="16"/></button></article><p v-if="!error&&!loading&&!items.length">Nothing scheduled this day.</p></div></template>
 <template v-else><div class="office-filter"><button :aria-pressed="!officeId" @click="officeId=''">All offices</button><button v-for="location in officeData.locations || []" :key="location.id" :aria-pressed="Number(officeId)===Number(location.id)" @click="officeId=String(location.id)">{{location.label || location.name}}</button></div><h3>My office reservations</h3><p class="hint">Office space and recurring room assignments for this day.</p><article class="reservation-card" v-for="slot in (officeData.mySlots || []).filter(row=>!officeId||Number(row.office_id)===Number(officeId))" :key="slot.id"><strong>{{slot.office_name}}</strong><small>{{clock(slot.start_at)}}–{{clock(slot.end_at)}} · {{slot.availability || 'Office reservation'}}</small></article><p v-if="!error&&!loading&&!(officeData.mySlots || []).length">No office reservations this day.</p><h3>Who's in today</h3><article v-for="building in filteredOffices" :key="building.id" class="office-card"><strong>{{building.label || building.name}}</strong><small>{{building.people.length}} people · {{building.slotCount}} reservations</small><div v-for="person in building.people" :key="person.providerId" class="person"><button class="person-photo" :aria-label="`View ${person.name}`" @click="profile={id:person.providerId,agencyId:person.agencyId||agencyId}"><MobileIdentityAvatar :photo="person.profilePhotoUrl" :agency-icon="person.agencyLogoUrl" :name="person.name"/></button><span class="office-person-content"><span class="office-person-title"><button class="person-name" @click="profile={id:person.providerId,agencyId:person.agencyId||agencyId}">{{person.name}}</button><strong v-if="person.credential" class="credential">{{person.credential}}</strong></span><button v-if="person.email" class="person-email" @click="emit('compose-email',{to:person.email})">{{person.email}}</button><a v-if="person.workPhoneExtension&&phone(person).telHref" :href="phone(person).telHref">Ext. {{person.workPhoneExtension}}</a><small v-if="person.agencyName">{{person.agencyName}}</small><small>{{clock(person.firstStart)}}–{{clock(person.lastEnd)}}{{person.rooms.length?' · '+person.rooms.join(', '):''}}</small></span><button @click="emit('message',person.providerId)"><MessageSquare :size="15"/>Message</button></div></article></template>
 </div>
 <MobilePersonProfile v-if="profile" :api-base="apiBase" :session-token="sessionToken" :person-id="profile.id" :agency-id="profile.agencyId" @close="profile=null" @message="profile=null;emit('message',$event.id)" @compose-email="profile=null;emit('compose-email',$event)"/>

 <Teleport to="body"><div v-if="editor" class="schedule-editor-overlay" @click.self="closeEditor"><section role="dialog" aria-modal="true" aria-label="Schedule appointment" @keydown.esc="closeEditor"><header><h2>{{editor.id?'Edit appointment':editor.action?'Book Session':'Schedule'}}</h2><button aria-label="Close appointment" :disabled="saving" @click="closeEditor"><X :size="20"/></button></header><SecureSessionCommentButton v-if="editor.id" :appointment-id="editor.id" :client-id="editor.clientIds?.length===1 ? editor.clientIds[0] : null" :disabled="editorLoading" /><p v-if="editorLoading" role="status">Loading scheduling choices…</p><p v-if="editorError" class="error" role="alert">{{editorError}}</p><div v-if="!editor.id&&!editor.action" class="schedule-action-chooser"><label>Agency<select v-model="editor.agencyId" :disabled="editorLoading" @change="loadActions(Number(editor.agencyId))"><option v-for="agency in editorOptions.agencies" :key="agency.id" :value="agency.id">{{agency.name}}</option></select></label><div class="editor-times"><label>Date<input type="date" v-model="editor.date" required/></label><label>Start<input type="time" v-model="editor.start" required/></label><label>End<input type="time" v-model="editor.end" required/></label></div><small>Times in {{editor.timeZone || timeZone}}</small><h3>What would you like to do?</h3><div class="schedule-action-grid"><button v-for="action in editorOptions.actions || []" :key="action.id" type="button" :data-schedule-action="action.id" :disabled="editorLoading" @click="chooseScheduleAction(action)"><strong>{{action.label}}</strong><small>{{action.description}}</small><ArrowUpRight v-if="!action.compact" :size="16" aria-label="Opens full schedule"/></button></div></div>
 <section v-if="editor.rsvpAvailable" class="editor-rsvp" aria-label="Appointment RSVP">
   <strong>{{editor.rsvpStatus === 'confirmed' ? 'Confirmed' : 'Awaiting RSVP'}}</strong>
   <button v-if="editor.rsvpStatus === 'unanswered'" type="button" :disabled="saving || editorLoading" @click="recordConfirmation">Record confirmation</button>
 </section>
 <form v-if="personalBlock" @submit.prevent="savePersonalBlock">
   <button type="button" class="back-actions" @click="editor.action=''">‹ All actions</button>
   <label>Title<input v-model="editor.title" maxlength="160" :placeholder="editor.action==='personal_event'?'Personal event':'Unavailable'"/></label>
   <label>Date<input type="date" v-model="editor.date" required/></label>
   <label><input type="checkbox" v-model="editor.allDay"/> All day</label>
   <div v-if="!editor.allDay" class="editor-times"><label>Start<input type="time" v-model="editor.start" required/></label><label>End<input type="time" v-model="editor.end" required/></label></div>
   <button class="primary save" :disabled="saving">{{saving?'Saving…':'Add to my calendar'}}</button>
 </form>
 <form v-else-if="editor.id||editor.action" @submit.prevent="save"><button v-if="!editor.id" type="button" class="back-actions" @click="editor.action='';loadActions(editor.agencyId)">‹ All actions</button><label>Agency<select v-model="editor.agencyId" :disabled="!!editor.id||saving" @change="editor.clientIds=[];editor.tenantServiceId='';editor.serviceLocationId='';loadOptions(Number(editor.agencyId))"><option v-for="agency in editorOptions.agencies" :key="agency.id" :value="agency.id">{{agency.name}}</option></select></label><div class="editor-times"><label>Date<input type="date" v-model="editor.date" required/></label><label>Start<input type="time" v-model="editor.start" required/></label><label>End<input type="time" v-model="editor.end" required/></label></div><small>Times in {{editor.timeZone || timeZone}}</small><label>Service<select v-model="editor.tenantServiceId" required @change="setService"><option value="">Choose service</option><option v-for="service in editorOptions.services" :key="service.id" :value="service.id">{{service.serviceCode?service.serviceCode+' · ':''}}{{service.name}}</option></select></label><label>Client<select v-model="editor.clientIds" multiple required><option v-for="client in editorOptions.clients" :key="client.id" :value="client.id">{{client.maskedName}}</option></select></label><small>Select more than one client for an eligible group service.</small><label>Location<select v-model="editor.serviceLocationId" @change="setLocation"><option value="">Choose location</option><option v-for="location in editorOptions.locations" :key="location.id" :value="location.id">{{serviceLocationDisplay(location)}}</option></select></label><label>Method<select v-model="editor.modality"><option value="IN_PERSON">In person</option><option value="TELEHEALTH">Telehealth</option></select></label><label>Other participants<input v-model="editor.othersPresentNames" placeholder="Parent, guardian, or other attendee"/></label><label>Scheduling notes<textarea v-model="editor.notes" rows="3"/></label><template v-if="!editor.id"><label>Repeat<select v-model="editor.recurrence"><option value="ONCE">One time</option><option value="WEEKLY">Weekly</option><option value="BIWEEKLY">Every two weeks</option><option value="MONTHLY">Monthly</option></select></label><label v-if="editor.recurrence!=='ONCE'">Occurrences<input type="number" v-model="editor.occurrenceCount" min="1" max="104"/></label></template><p v-if="sameDayWarning" class="warning">Review the same-day service warning above. Saving again acknowledges it; choose another date if appropriate.</p><button class="primary save" :disabled="saving||editorLoading">{{saving?'Saving…':sameDayWarning?'Acknowledge and save':editor.id?'Save appointment':'Schedule appointment'}}</button></form><button v-if="editor.id && !editor.canceled && Date.parse(editor.startAt)>now" type="button" :disabled="saving || editorLoading" @click="openCancellation(editor)">Cancel appointment</button><button class="full-schedule" @click="emit('open-full',{kind:'schedule',agencyId:editor.agencyId})">Open full scheduling tools <ArrowUpRight :size="14"/></button></section></div></Teleport>
 <Teleport to="body"><DayCancellationDialog v-if="cancellationTarget" v-bind="cancellationTarget" :transport="scheduling" base-path="/day-cancellation" @close="cancellationTarget=null" @saved="cancellationSaved"/></Teleport>
 </section>
</template>
<style scoped>
.editor-rsvp{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px;border:1px solid #dce5f0;border-radius:10px;background:#f2f6fb}

.mobile-calendar{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden;color:#203b5b;font:13px/1.45 system-ui;min-width:0;max-width:100%;background:#fff}.mobile-calendar button,.schedule-editor-overlay button{font:inherit;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:38px;border:1px solid #d8e2f1;border-radius:9px;background:#f4f7fd;color:#2b527d;padding:8px;cursor:pointer}.mobile-calendar input,.schedule-editor-overlay input,.schedule-editor-overlay select,.schedule-editor-overlay textarea{font:16px system-ui;border:1px solid #cbd9eb;border-radius:8px;padding:9px;background:#fff;color:#203b5b;box-sizing:border-box;max-width:100%;min-width:0}.calendar-toolbar{display:flex;align-items:center;gap:5px;padding:10px;flex-wrap:wrap}.calendar-toolbar input{flex:1;width:120px}.calendar-toolbar>button{flex-shrink:0}.day-heading{display:grid;padding:0 13px 10px;gap:3px}.day-heading small,.hint,.office-card>small{color:#677c95;font-size:11px}.calendar-actions{display:flex;gap:6px;flex-wrap:wrap;padding:5px 11px}.modes{display:flex;gap:4px}.modes [aria-pressed=true],.office-filter [aria-pressed=true],.mobile-calendar .primary,.schedule-editor-overlay .primary{background:#245cdb;color:white;border-color:#245cdb}.hint{padding:0 13px}.all-day{padding:10px;display:flex;gap:5px;flex-wrap:wrap}.day-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;border-top:1px solid #e1e8f3;position:relative}.day-grid{height:1728px;position:relative;min-width:0}.hour{position:absolute;left:0;right:0;height:72px;border-top:1px solid #e3eaf5;box-sizing:border-box}.hour time{position:absolute;left:4px;top:2px;width:43px;font-size:10px;color:#6b809a}.hour-slot{position:absolute;inset:0 0 0 48px;border:0!important;border-radius:0!important;background:transparent!important}.range-grip{position:absolute;left:31px;top:18px;width:18px;padding:0!important;min-height:29px!important;border:0!important;background:transparent!important;touch-action:none;opacity:.5}.event{position:absolute;display:flex;background:#eaf2ff;border:1px solid #c1d5fb;border-left:3px solid #4d80da;border-radius:7px;box-sizing:border-box;overflow:hidden;z-index:2}.event.reservation{background:#f3f4f8;border-color:#cbd4e0}.event-open{min-width:0;flex:1;align-items:flex-start!important;justify-content:flex-start!important;display:flex!important;flex-direction:column;gap:2px!important;padding:5px!important;border:0!important;background:transparent!important;border-radius:0!important;text-align:left;overflow:hidden}.event-open strong{font-size:11px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}.event-open small{font-size:10px}.event-tools{display:flex;flex-direction:column;flex-shrink:0}.event-tools button{padding:2px!important;min-height:23px!important;width:24px;border:0!important;background:transparent!important}.event-tools :deep(.aw-comment-button--icon){width:32px;min-height:32px!important;flex-shrink:0}.event-tools .event-comments-entry{min-height:28px!important;width:32px}.all-day>div{display:flex;align-items:center;gap:5px}.event-grip{touch-action:none}.time-selection{position:absolute;left:49px;right:4px;background:#79a6f788;border:2px solid #2461dd;box-sizing:border-box;z-index:4;pointer-events:none;font-size:11px;padding:3px}.agenda article{display:flex;border-top:1px solid #e3eaf5;gap:6px;padding:12px}.agenda article>button:first-child{flex:1;display:grid;text-align:left;justify-content:start;min-width:0}.agenda article small,.reservation-card small,.person small{display:block;color:#617a97;font-size:11px;margin-top:4px}.office-filter{display:flex;overflow:auto;gap:6px;padding:8px 12px}.office-filter button{flex-shrink:0;max-width:280px;white-space:normal}.mobile-calendar h3{font-size:15px;margin:20px 13px 5px}.reservation-card{padding:15px;border-bottom:1px solid #e0e7f2}.office-card{border:1px solid #d4deec;border-radius:11px;padding:14px;margin:12px}.office-card>small{display:block}.person{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:11px 0;border-top:1px solid #e7edf6;margin-top:7px}.person>span{min-width:0}.error,.warning{background:#fff0ec;color:#9b3536;padding:10px;border-radius:8px;margin:10px}.notice{background:#edf7ef;padding:10px;border-radius:8px}.schedule-editor-overlay{position:fixed;inset:0;z-index:2800;background:#16304d88;padding:14px;display:grid;place-items:center;color:#203b5b;font:13px/1.5 system-ui;box-sizing:border-box}.schedule-editor-overlay>section{background:#fff;border-radius:15px;padding:18px;width:100%;max-width:620px;max-height:90dvh;overflow:auto;box-sizing:border-box}.schedule-editor-overlay header{display:flex;align-items:center;justify-content:space-between;gap:10px}.schedule-editor-overlay h2{font-size:18px;margin:0}.schedule-editor-overlay label{display:grid;gap:5px;margin:12px 0;font-size:12px}.schedule-editor-overlay small{color:#6a7d95;font-size:11px}.editor-times{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr);gap:7px}.editor-times label{min-width:0}.save{width:100%;margin:12px 0}.full-schedule{margin-top:14px}button:disabled{opacity:.5;cursor:default}:focus-visible{outline:3px solid #7da4ec;outline-offset:2px}@media(max-width:500px){.editor-times{grid-template-columns:repeat(2,minmax(0,1fr))}.editor-times label:first-child{grid-column:1/-1}.calendar-toolbar input{min-width:130px}}
.calendar-sticky{position:relative;flex-shrink:0;z-index:12;background:#fff;border-bottom:1px solid #e1e8f3}.calendar-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px 0}.calendar-heading strong{font-size:12px}.calendar-heading button{min-height:32px;padding:5px}.calendar-toolbar{flex-wrap:nowrap;padding:7px 10px;gap:4px}.calendar-toolbar input{width:0;min-width:0;flex:1;font-size:16px;padding:8px 3px}.calendar-toolbar>button{padding:7px;min-height:36px}.calendar-toolbar .tools-toggle{padding:5px}.office-person-title{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:.35em;row-gap:1px}.person .person-name,.person .person-photo,.person .person-email{padding:0;background:none;border:0;min-height:0;text-align:left;justify-content:flex-start}.person .person-name{font-weight:700}.person .credential{font-size:11px}.office-person-content{flex:1;overflow-wrap:anywhere}.person .person-email{font-size:11px;display:block;color:#53769f;margin-top:4px;max-width:100%}.office-person-content>a{color:#2b527d;font-size:11px;display:inline-block;margin-top:4px}.person-photo{flex-shrink:0}.mobile-calendar button{user-select:none;-webkit-user-select:none}.person>button:last-child{font-size:11px;flex-shrink:0}@media(max-width:360px){.calendar-toolbar>button{font-size:11px;padding:6px 4px}.calendar-toolbar input{font-size:16px}.calendar-toolbar{padding-inline:6px}.person{gap:6px}.person>button:last-child{padding:6px}}
.calendar-content{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}.calendar-content-office,.agenda{overflow-y:auto;overscroll-behavior:contain;min-height:0;flex:1}.calendar-content-office{display:block}.all-day{flex-shrink:0;max-height:25%;overflow:auto}.calendar-loading{padding:5px 12px;margin:0;font-size:12px}.mobile-calendar>.error,.mobile-calendar>.notice{flex-shrink:0;margin:0;border-radius:0}.calendar-sticky{isolation:isolate}.day-scroll{overflow-x:hidden;scrollbar-gutter:stable}.calendar-content-office{scroll-padding-top:12px}
.schedule-action-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.schedule-action-grid>button{display:flex;flex-direction:column;align-items:flex-start;text-align:left;padding:13px;position:relative;background:#f7f9fd;min-height:100px}.schedule-action-grid strong{padding-right:15px}.schedule-action-grid small{font-size:11px}.schedule-action-grid svg{position:absolute;right:9px;top:12px}.schedule-action-chooser h3{font-size:14px;margin:15px 0 8px}.back-actions{margin-top:12px}@media(max-width:360px){.schedule-action-grid{grid-template-columns:1fr}}
.current-time{position:absolute;left:48px;right:0;border-top:2px solid #cb3c50;z-index:5;pointer-events:none}.current-time span{position:absolute;right:5px;top:-16px;background:#fff;color:#ad2a3c;font-size:10px;padding:0 3px}

.calendar-actions{flex-wrap:wrap}
.day-scroll,.agenda{touch-action:pan-y pinch-zoom}
.event-open strong img,.agenda button strong img{width:15px;height:15px;object-fit:contain;vertical-align:text-bottom}
.event.canceled{background:#edf0f5;border-color:#b6becb;color:#43556b}
.event.canceled .event-open small{color:#414e61}
.event-status{font-weight:700}
.event-open .event-time{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.calendar-past{background:#f4f6f9}
</style>
