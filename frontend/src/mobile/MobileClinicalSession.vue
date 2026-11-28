<script setup>
import { computed, defineAsyncComponent, ref, watch, onBeforeUnmount, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ClinicalSessionRecordingPanel from '../components/clinical/ClinicalSessionRecordingPanel.vue';
import AppointmentStaffTools from '../components/schedule/AppointmentStaffTools.vue';
import AppointmentRemindersPanel from '../components/schedule/AppointmentRemindersPanel.vue';
import SecureSessionCommentButton from '../components/session-comments/SecureSessionCommentButton.vue';
import MobileClientSummary from './MobileClientSummary.vue';
import { mobileAppointmentStatus, mobileAppointmentLocation } from './mobileAppointmentPresentation.js';
import { localCalendarDay } from './mobileCalendar.js';
import { mobileWorkspaceClient, mobileClinicalClient } from './clinicalTransport.js';
import { backInMobile } from './mobileNavigation.js';
const props=defineProps({apiBase:String,sessionToken:String});
const emit=defineEmits(['open-main','contact','edit','refresh-calendar']);
const DayCancellationDialog = defineAsyncComponent(() => import('../components/schedule/DayCancellationDialog.vue'));
const schedule = computed(() => mobileWorkspaceClient(props.apiBase, props.sessionToken, '/schedule'));
const appointment = ref(null), tab = ref('note'), cancelOpen = ref(false);
const notificationPlan = ref(null), notificationsLoading = ref(false), notificationBusy = ref(false);
const notificationError = ref(''), notificationNotice = ref('');
const appointmentId = computed(() => Number(route.query.appointmentId) || null);
const appointmentPath = computed(() => `/appointments/${appointmentId.value}`);
const clientId = computed(() => context.value?.client?.id || Number(selection.value.clientId) || null);
const serviceDay = computed(() => appointment.value?.startAt && localCalendarDay(new Date(appointment.value.startAt), appointment.value.sourceTimezone || 'America/Denver'));
const appointmentTime = computed(() => {
  if (!appointment.value?.startAt || !appointment.value?.endAt) return '';
  const format = new Intl.DateTimeFormat(undefined,{timeStyle:'short',timeZone:appointment.value.sourceTimezone || 'America/Denver'});
  return `${format.format(new Date(appointment.value.startAt))}–${format.format(new Date(appointment.value.endAt))}`;
});
const canCancel = computed(() => appointment.value && !appointment.value.canceled
  && !['completed','no_show','rescheduled'].includes(appointment.value.status)
  && Date.parse(appointment.value.startAt) > now.value);
const canOpenNote = computed(() => context.value && !appointment.value?.canceled
  && !(Date.parse(appointment.value?.startAt || context.value.session?.startAt) > now.value));

async function loadNotifications() {
  const current = generation;
  notificationsLoading.value = true;
  notificationError.value = '';
  try {
    const {data} = await schedule.value.get(`${appointmentPath.value}/notifications`);
    if (current === generation) notificationPlan.value = data.plan;
  } catch (e) {
    if (current === generation) notificationError.value = e.response?.data?.error?.message || 'Could not load appointment notifications.';
  } finally {
    if (current === generation) notificationsLoading.value = false;
  }
}
async function sendReminder(channels) {
  if (notificationBusy.value) return;
  const current = generation;
  notificationBusy.value = true;
  notificationError.value = '';
  notificationNotice.value = '';
  try {
    await schedule.value.post(`${appointmentPath.value}/send-reminder`, {channels});
    if (current !== generation) return;
    notificationNotice.value = 'Reminder queued. Check delivery under Notifications.';
    await loadNotifications();
  } catch (e) {
    if (current === generation) notificationError.value = e.response?.data?.error?.message || 'Could not queue a reminder.';
  } finally {
    if (current === generation) notificationBusy.value = false;
  }
}
function cancellationSaved() {
  emit('refresh-calendar');
  void load();
}
const route=useRoute(),router=useRouter(),context=ref(null),loading=ref(false),error=ref('');let generation=0;
const client=computed(()=>mobileClinicalClient(props.apiBase,props.sessionToken));
const selection=computed(()=>Object.fromEntries(['workId','clinicalSessionId','officeEventId','clientId','draftId','noteId','recordingId'].filter(key=>route.query[key]).map(key=>[key,route.query[key]])));
const recorderOpen = ref(false);
const now = ref(Date.now());
let clock;
const recordingEnabled = computed(() => context.value?.preferences?.features?.recording === true);
const recordingWindow = computed(() => {
  const start = Date.parse(context.value?.session?.startAt);
  const end = Date.parse(context.value?.session?.endAt);
  return start <= now.value && end > now.value;
});
onMounted(() => { clock = setInterval(() => { now.value = Date.now(); }, 1000); });
function back(){backInMobile(router,{path:'/mobile/workspace',query:{view:'calendar'}});}
function openWriter(data={}){router.push({path:'/mobile/workspace',query:{...selection.value,view:'clinical',...(appointmentId.value?{appointmentId:String(appointmentId.value)}:{}),...(data.recordingId?{recordingId:String(data.recordingId)}:{}),...(data.clinicalSessionId?{clinicalSessionId:String(data.clinicalSessionId)}:{})}});}
async function load() {
  const current = ++generation;
  recorderOpen.value = false;
  context.value = null;
  appointment.value = null;
  notificationPlan.value = null;
  notificationsLoading.value = false;
  notificationBusy.value = false;
  notificationError.value = '';
  notificationNotice.value = '';
  loading.value = true;
  error.value = '';
  const fetchContext = selection.value.clinicalSessionId || selection.value.officeEventId || !appointmentId.value;
  const [appointmentResult, contextResult] = await Promise.allSettled([
    appointmentId.value ? schedule.value.get(appointmentPath.value) : null,
    fetchContext ? client.value.get('/context',{params:selection.value}) : null
  ]);
  if (current !== generation) return;
  appointment.value = appointmentResult.value?.data?.appointment || null;
  context.value = contextResult.value?.data || null;
  if (!appointment.value && !context.value) {
    const failure = appointmentResult.reason || contextResult.reason;
    error.value = failure?.response?.data?.error?.message || 'This session is unavailable.';
  }
  loading.value = false;
  if (appointment.value && tab.value === 'notifications') void loadNotifications();
}
watch(tab, value => { if (value === 'notifications' && !notificationPlan.value && appointmentId.value) void loadNotifications(); });
onBeforeUnmount(()=>{clearInterval(clock);generation++;context.value=null;});
watch(()=>JSON.stringify([selection.value,appointmentId.value,props.sessionToken]),()=>{tab.value='note';return load();},{immediate:true});
</script>
<template>
  <section class="mobile-clinical-session">
    <button type="button" class="mcs-back" @click="back">← Back</button>
    <p v-if="loading" role="status">Loading session…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="context || appointment">
      <header>
        <p>{{ appointment?.agencyName || 'Session' }}</p>
        <h2>{{ context?.client?.maskedName || appointment?.clientMaskedName || 'Client session' }}</h2>
        <small>{{ serviceDay || context?.session?.dateOfService }}<template v-if="appointmentTime"> · {{ appointmentTime }}</template></small>
        <small v-if="appointment && mobileAppointmentLocation(appointment)">{{ mobileAppointmentLocation(appointment) }}</small>
        <strong v-if="appointment" class="mcs-status" :class="{canceled:appointment.canceled}">{{ mobileAppointmentStatus(appointment) }}</strong>
      </header>
      <nav v-if="appointment && !recorderOpen" class="mcs-tabs" aria-label="Session sections">
        <button type="button" :aria-pressed="tab==='note'" @click="tab='note'">Session note</button>
        <button type="button" :aria-pressed="tab==='details'" @click="tab='details'">Appointment</button>
        <button type="button" :aria-pressed="tab==='notifications'" @click="tab='notifications'">Notifications</button>
        <button v-if="clientId" type="button" :aria-pressed="tab==='conversa'" @click="tab='conversa'">Conversa</button>
      </nav>
      <div v-if="tab==='note' && !recorderOpen" class="mcs-actions">
        <p v-if="!canOpenNote">{{ appointment?.canceled ? 'This appointment was canceled.' : Date.parse(appointment?.startAt) > now ? 'The note becomes available once the session starts.' : 'No clinical encounter is linked to this appointment.' }}</p>
        <button v-if="canOpenNote" type="button" class="mcs-action note" @click="openWriter()">
          <svg class="mcs-art" viewBox="0 0 60 60" aria-hidden="true">
            <g transform="rotate(-8 30 30)">
              <rect x="10" y="12" width="30" height="39" rx="4" fill="#70aab6"/>
              <rect x="15" y="7" width="30" height="39" rx="4" fill="#fff"/>
              <path d="M22 17h15m-15 6h12m-12 6h8" fill="none" stroke="#69919f" stroke-width="2.5" stroke-linecap="round"/>
            </g>
            <path d="m30 41 2-8 15-17a3 3 0 0 1 5 5L37 38z" fill="#f6c969" stroke="#173e51" stroke-width="1.5"/>
            <path d="m30 41 2-8 5 5z" fill="#dfae6b"/>
          </svg>
          <span>Open note</span><span class="mcs-arrow" aria-hidden="true">→</span>
        </button>
        <button v-if="canOpenNote && recordingEnabled && recordingWindow && (context.session?.id || context.session?.officeEventId)" type="button" class="mcs-action audio" @click="recorderOpen=true">
          <svg class="mcs-art" viewBox="0 0 60 60" aria-hidden="true">
            <rect x="16" y="4" width="28" height="51" rx="8" fill="#476571"/>
            <rect x="19" y="6" width="22" height="13" rx="5" fill="#c4d8dc"/>
            <path d="M23 10h14m-14 4h14" stroke="#698893" stroke-width="2" stroke-linecap="round"/>
            <rect x="20" y="23" width="20" height="9" rx="2" fill="#c6e6de"/>
            <path d="M22 28h3l2-3 3 5 2-4 2 2h4" fill="none" stroke="#366d67" stroke-linejoin="round"/>
            <circle cx="30" cy="42" r="6" fill="#d8e4e6"/><circle cx="30" cy="42" r="3" fill="#526e78"/>
          </svg>
          <span>Transcribe Full Session<small>Record with everyone’s consent</small></span>
          <span v-if="recordingEnabled" class="mcs-arrow" aria-hidden="true">→</span>
        </button>
      </div>
      <ClinicalSessionRecordingPanel v-else-if="recorderOpen && context" direct-launch :agency-id="context.agencyId" :client-id="context.client.id"
        :clinical-session-id="context.session.id" :office-event-id="context.session.officeEventId"
        base-url="/recording/session" :api-client="client" @close="recorderOpen=false" @narrative-ready="openWriter" />
      <section v-if="tab==='details' && appointment" class="mcs-details" aria-label="Appointment details">
        <p v-if="appointment.serviceCode">Service {{ appointment.serviceCode }}</p>
        <p v-if="appointment.cancellationReason">{{ appointment.cancellationReason }}</p>
        <SecureSessionCommentButton v-if="clientId" :appointment-id="appointmentId" :client-id="clientId" />
        <AppointmentStaffTools :appointment-id="appointmentId" :transport="schedule" />
        <div v-if="canCancel" class="mcs-tabs">
          <button type="button" @click="emit('edit', { ...appointment, appointmentId })">Edit appointment</button>
          <button type="button" @click="cancelOpen=true">Cancel appointment</button>
        </div>
      </section>
      <AppointmentRemindersPanel v-if="tab==='notifications' && appointment" :appointment-id="appointmentId"
        :loading="notificationsLoading" :error="notificationError" :busy="notificationBusy" :notice="notificationNotice"
        :plan-items="notificationPlan?.items || notificationPlan?.reminders || []"
        :attendees="notificationPlan?.attendees || notificationPlan?.participants || []"
        :available-at="notificationPlan?.additionalReminderAvailableAt || ''"
        :blocked-reason="notificationPlan?.additionalReminderUnavailableReason || ''"
        :manual-channels="notificationPlan?.manualReminderChannels || []"
        :can-push-extra="notificationPlan?.canSendAdditionalReminder===true && notificationPlan.additionalReminderAllowed!==false"
        @refresh="loadNotifications" @push-extra="sendReminder" />
      <MobileClientSummary v-if="tab==='conversa' && clientId && appointment" embedded :api-base="apiBase"
        :session-token="sessionToken" :client-id="clientId" :agency-id="appointment.agencyId"
        @open-main="emit('open-main',$event)" @contact="emit('contact',$event)" />
      <Teleport to="body"><DayCancellationDialog v-if="cancelOpen && appointment" :appointment-id="appointmentId"
        :provider-id="appointment.providerUserId" :agency-id="appointment.agencyId" :date="serviceDay" :time-zone="appointment.sourceTimezone"
        :transport="schedule" base-path="/day-cancellation" @close="cancelOpen=false" @saved="cancellationSaved" /></Teleport>
    </template>
  </section>
</template>
<style scoped>
.mobile-clinical-session{max-width:40rem;margin:0 auto;background:white;padding:clamp(16px,4vw,26px);color:#173754;border:1px solid #dae4ee;border-radius:16px}
.mobile-clinical-session button{font:inherit;cursor:pointer}.mcs-back{background:transparent;color:#275874;border:0;padding:8px 0}
.mobile-clinical-session header{margin:16px 0 20px}.mobile-clinical-session header p{font-size:.73rem;color:#596e84;text-transform:uppercase;letter-spacing:.1em;margin:0}.mobile-clinical-session h2{font-size:1.5rem;margin:5px 0}.mobile-clinical-session small{color:#546a80}
.mcs-actions{display:grid;gap:10px}
.mcs-action{display:grid;grid-template-columns:56px minmax(0,1fr) auto;align-items:center;gap:14px;text-align:left;min-height:76px;padding:10px 16px;border-radius:14px}
.mcs-action>span:first-of-type{font-size:1.05rem;font-weight:650;line-height:1.3}
.mcs-art{width:56px;height:56px;display:block}
.mcs-action .mcs-arrow{display:grid;place-items:center;width:28px;height:28px;border:1px solid currentColor;border-radius:50%;font-size:1rem}
.note{color:#fff;background:linear-gradient(110deg,#163e59,#1e576a);border:1px solid #214c60;box-shadow:0 3px 8px #193e5319}
.audio{color:#fff;background:linear-gradient(130deg,#154d92,#0b254e);border:1px solid #2d5b9a;border-left:3px solid #efbe55}
.mcs-action:disabled{opacity:1;cursor:default;color:#354e5b;background:#f3f6f7;border-color:#dae4e6}
.audio small{display:block;font-size:.82rem;font-weight:450;line-height:1.4;margin-top:3px;color:#e0e9f8}
.mcs-action:enabled:hover{box-shadow:0 3px 12px #193e532e}
.mcs-action:focus-visible{outline:3px solid #bd8300;outline-offset:2px}
.mobile-clinical-session [role=alert]{color:#9b2c2c}
@media(max-width:360px){.mcs-action{grid-template-columns:46px minmax(0,1fr) auto;gap:10px;padding:10px}.mcs-art{width:46px;height:46px}}
header small{display:block}
.mcs-tabs{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:14px}
.mcs-tabs button{min-height:42px;padding:7px 10px;border:1px solid #cad8e7;border-radius:8px;background:#fff;color:#245276}
.mcs-tabs button[aria-pressed=true]{background:#173f70;color:white;border-color:#173f70}
.mcs-status{display:inline-block;padding:4px 8px;margin-top:7px;background:#eaf3fc;border-radius:6px}
.mcs-status.canceled{background:#f4e5e4;color:#8c282a}
.mcs-details p{white-space:pre-wrap}
</style>
