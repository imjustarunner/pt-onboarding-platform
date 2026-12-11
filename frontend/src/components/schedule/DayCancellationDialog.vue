<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import api from '../../services/api';
import CancellationLetterEditor from './CancellationLetterEditor.vue';
import { cancellationClientLabel, selectedCancellationLetters } from '../../utils/cancellationEmailReview';
import ReplacementOpeningBuilder from './ReplacementOpeningBuilder.vue';
import PlannedOutModal from '../admin/opsDashboard/PlannedOutModal.vue';
const props = defineProps({ transport: Object, basePath: String, appointmentId: Number, deferredToken: String, reviewToken: String, schoolId: Number, schoolName: String, providerId: { type: Number, required: true }, agencyId: Number, date: { type: String, required: true }, timeZone: { type: String, default: 'America/Denver' } });
const emit = defineEmits(['close', 'saved']);
const dialog = ref(null), busy = ref(false), error = ref(''), plan = ref(null), signed = ref(false), reviewed = ref(false);
const resumeChecked = ref(false), applyAttempted = ref(false);
const recoveryToken = ref('');
const emailReview = computed(()=>!!(props.deferredToken || recoveryToken.value || plan.value?.notificationsOnly));
const reasonCategory = ref('provider_unavailable'), followupOwner = ref('provider'), internalReason = ref(''), followUpAction = ref('none'), followUpMessage = ref('');
const reasons = [
  { key: 'unforeseen', label: 'Unforeseen circumstances', category: 'provider_unavailable' },
  { key: 'illness', label: 'Illness', category: 'illness' },
  { key: 'family_emergency', label: 'Family emergency', category: 'emergency' },
  { key: 'weather', label: 'Weather', category: 'weather' },
  { key: 'personal_emergency', label: 'Personal emergency', category: 'emergency' },
  { key: 'transportation', label: 'Transportation', category: 'provider_unavailable' }
];
const reasonKey = ref('unforeseen');
function chooseReason(reason) { reasonKey.value = reason.key; reasonCategory.value = reason.category; }
const notificationMode = ref('send'), suppressionReason = ref(''), urgent = ref(!props.appointmentId || props.date <= latestUrgentDay()), showPlannedOut = ref(false);
const dates = ref([props.date]), addDate = ref(''), scopeMode = ref(props.appointmentId ? 'sessions' : 'days'), selectedSessions = ref(props.appointmentId ? [props.appointmentId] : []);
const draftPlan = ref(null);
const forwardMode = ref(false);
const forwardCount = computed(() => plan.value?.items?.length || 0);
const forwardCanceled = computed(() => (plan.value?.items || []).filter(item => plan.value.results?.[item.key]?.status === 'completed').length);
const contactChoices = reactive({}), messages = reactive({}), schoolChoices = reactive({});
const offerDays = ref(2), offeredSlots = ref([]), slotOptions = ref([]), slotBusy = ref(false);
const pendingOfficeRequests = ref([]);
const agencies = ref([]);
const selected = ref([]);
const changed = computed(() => plan.value && plan.value.status !== 'preview');
const finished = computed(() => ['completed', 'partial'].includes(plan.value?.status));
const appointmentItems = computed(() => (plan.value?.items || []).filter(i => i.kind === 'appointment'));
const anchor = computed(() => appointmentItems.value.find(i => scopeMode.value === 'days' || selectedSessions.value.includes(i.id)));
const clients = computed(() => [...new Map((plan.value?.items || []).filter(i => (i.kind === 'appointment' && (scopeMode.value === 'days' || selectedSessions.value.includes(i.id))) || (i.kind === 'school_roster' && scopeMode.value === 'days')).flatMap(i => i.clients || []).map(c => [c.clientId, c])).values()]);
const queuedNotices = computed(() => Object.values(plan.value?.results || {}).reduce((sum, r) => sum + Number(r.notificationDelivery?.pending || 0), 0));
function unresolvedDeliveries(result) {
  return result?.followUpHandled ? 0 : ['failed','held','skipped'].reduce((sum, key) => sum + Number(result?.notificationDelivery?.[key] || 0), 0);
}
const deliveryWarnings = computed(() => Object.values(plan.value?.results || {}).reduce((sum, result) => sum + unresolvedDeliveries(result), 0));
const finalReviewIssue = computed(() => scopeMode.value === 'sessions' && !selectedSessions.value.length
  ? 'Select at least one session to continue.'
  : followUpAction.value === 'private_slots' && !offeredSlots.value.length
    ? 'Add at least one replacement time, or choose another rescheduling option.' : '');
const http = computed(() => props.transport || api);
const base = computed(() => props.basePath || `/availability/providers/${props.providerId}/day-cancellation`);
function reviewError(error) {
  const server = error?.response?.data;
  const message = server?.error?.message || server?.message || (typeof server?.error === 'string' ? server.error : '');
  if (message) return message;
  if (error?.response?.status === 413) return 'This review is too large to send. Review fewer dates together; your current edits remain here.';
  return 'The review could not reach the server. Your edits remain here. Try Review final cancellation again.';
}
onMounted(async () => {
  dialog.value?.showModal(); busy.value = true;
  try {
    if (props.deferredToken) { resumeChecked.value = true; notificationMode.value = 'send'; await review(false); return; }
    const schoolOnly = props.schoolId && !props.reviewToken;
    const [allowed, previousResponse] = await Promise.all([
      http.value.get(`${base.value}/agencies`, { skipGlobalLoading: true }),
      schoolOnly || props.appointmentId ? null : http.value.get(base.value, { params: { date: props.date, ...(props.reviewToken ? { token: props.reviewToken } : {}) }, skipGlobalLoading: true })
    ]);
    agencies.value = (allowed.data?.agencies || []).map(agency => ({ id: Number(agency.id), label: agency.name }))
      .filter(agency => !(props.schoolId || props.appointmentId) || agency.id === props.agencyId);
    selected.value = agencies.value.map(agency => agency.id);
    const recovered = previousResponse?.data?.review;
    const previous = recovered?.scopeMode === 'forward' && !props.reviewToken ? null : recovered;
    if (previous?.scopeMode === 'forward') forwardMode.value = true;
    if (previous) { plan.value = previous; signed.value = previous.status !== 'preview'; reviewed.value = true; urgent.value = previous.urgent !== false; dates.value = previous.dates || [props.date]; followUpAction.value = previous.followUpAction; followUpMessage.value = previous.followUpMessage; notificationMode.value = previous.notificationMode || 'send'; scopeMode.value = previous.scopeMode || 'days'; }
    if (props.reviewToken && previous?.status === 'processing' && !forwardMode.value) await apply();
    resumeChecked.value = true;
  } catch (e) { error.value = e.response?.data?.error?.message || 'Could not load the organizations for this cancellation. Close and reopen the review to try again.'; }
  finally { busy.value = false; }
});
function close() { if (busy.value) return; if (changed.value || applyAttempted.value) emit('saved'); emit('close'); }
function itemNeedsAttention(item) { const r = plan.value?.results?.[item.key]; const d = r?.notificationDelivery; if (r?.followUpHandled || item.sendNotice === false) return false; return r?.status === 'failed' || ['failed','held','skipped'].some(k => d?.[k] > 0) || item.clients?.some(c => !c.recipients?.some(r => r.email)); }
async function markFollowUpHandled(item) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const {data} = await http.value.post(`${base.value}/${plan.value.token}/follow-up`, { itemKey: item.key });
    plan.value = data;
  } catch (e) { error.value = e.response?.data?.error?.message || 'Could not record follow-up. Try again.'; }
  finally { busy.value = false; }
}
function when(item) { if (['school','school_roster'].includes(item.kind)) return item.date || ''; return item.startAt ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: item.timeZone }).format(new Date(item.startAt)) : ''; }
watch(scopeMode, mode => { for (const item of Object.values(schoolChoices)) item.message.text = mode === 'sessions' ? item.message.text.replace('has canceled their sessions', 'has canceled selected sessions') : item.message.text.replace('has canceled selected sessions', 'has canceled their sessions'); });
function shiftDate(value, days) { const [year, month, day] = String(value).split('-').map(Number); return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10); }
function latestUrgentDay() {
  const today = new Intl.DateTimeFormat('en-CA', {timeZone:props.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  return shiftDate(today, 2);
}
const latestCancelDate = computed(latestUrgentDay);
const restrictDates = computed(() => urgent.value || (!props.appointmentId && !props.schoolId));
const dateTooFar = computed(() => restrictDates.value && dates.value.some(date => date > latestCancelDate.value));
const plannedOutDate = computed(() => addDate.value > latestCancelDate.value
  ? addDate.value
  : dates.value.find(day => day > latestCancelDate.value) || props.date);
function addDay() {
  if (restrictDates.value && addDate.value > latestCancelDate.value) { error.value = 'Please use Planned Out.'; return; }
  if (addDate.value && !dates.value.includes(addDate.value) && dates.value.length < 14) dates.value = [...dates.value, addDate.value].sort();
  addDate.value = '';
}
function initializeEditors() {
  for (const editors of [contactChoices,messages,schoolChoices]) for (const key of Object.keys(editors)) delete editors[key];
  selectedSessions.value = appointmentItems.value.map(i => i.id);
  for (const item of plan.value.items) {
    if (item.kind === 'school') schoolChoices[item.key] = { sendNotice: item.sendNotice !== false, recipients: [...item.recipients], message: { ...item.message } };
    else if (item.message) messages[item.key] = { ...item.message, ...(item.message.client ? { client: { ...item.message.client } } : {}), ...(item.message.guardian ? { guardian: { ...item.message.guardian } } : {}) };
    for (const c of item.clients || []) contactChoices[c.clientId] = { mode: c.mode, channels: [...c.channels], recipients: c.contacts.map(r => ({ ...r, enabled: true })) };
  }
}
async function review(finalReview = false) {
  busy.value = true; error.value = '';
  try {
    const body = { schoolId: props.schoolId, agencyIds: selected.value, date: props.date, dates: dates.value, scopeMode: finalReview || props.appointmentId ? scopeMode.value : 'days', appointmentIds: selectedSessions.value,
      deferredToken: props.deferredToken,unsentToken:recoveryToken.value || undefined,urgent: urgent.value, reasonCategory: reasonCategory.value, followupOwner: followupOwner.value, internalReason: internalReason.value, notificationMode: notificationMode.value, suppressionReason: suppressionReason.value,
      followUpAction: followUpAction.value, followUpMessage: followUpMessage.value, offerDays: offerDays.value, offeredSlots: offeredSlots.value,
      messagesReviewed: finalReview, ...(finalReview ? { contactChoices, messages: reviewedMessages(), schoolChoices } : {}) };
    plan.value = (await http.value.post(`${base.value}/preview`, body, { skipGlobalLoading: true })).data;
    if (props.deferredToken || recoveryToken.value) { dates.value = plan.value.dates || [props.date]; scopeMode.value = plan.value.scopeMode || 'days'; }
    reviewed.value = finalReview; signed.value = false;
    if (!finalReview) { initializeEditors(); draftPlan.value = plan.value; }
  } catch (e) { error.value = reviewError(e); }
  finally { busy.value = false; }
}
function startForward() {
  forwardMode.value = true;
  signed.value = false;
  plan.value = null;
  dates.value = [props.date];
  error.value = '';
}
async function reviewForward() {
  busy.value = true;
  error.value = '';
  try {
    const { data } = await http.value.post(`${base.value}/preview`, {
      agencyIds: selected.value, date: props.date, scopeMode: 'forward'
    }, { skipGlobalLoading: true });
    plan.value = data;
    signed.value = false;
  } catch (e) { error.value = reviewError(e); }
  finally { busy.value = false; }
}
async function reviewUnsent() {
  recoveryToken.value=plan.value.token;
  applyAttempted.value=false;
  notificationMode.value='send';
  await review(false);
}
function toggleSlot(slot) {
  const found = offeredSlots.value.some(s => s.key === slot.key);
  if (found) offeredSlots.value = offeredSlots.value.filter(s => s.key !== slot.key);
  else if (offeredSlots.value.length < 24) offeredSlots.value.push(slot);
}
async function loadSlots() {
  if (!anchor.value) return;
  slotBusy.value = true; error.value = '';
  try { const { data } = await http.value.get(`/appointments/${anchor.value.id}/change/replacement-options`, { params: { slots: true }, skipGlobalLoading: true }); slotOptions.value = [...new Map([...(data.alreadyOffered || []), ...(data.slots || [])].map(s => [s.key, s])).values()]; }
  catch (e) { error.value = e.response?.data?.error?.message || 'Could not load replacement times.'; } finally { slotBusy.value = false; }
}
function letters(item, reviewed = false) {
  return selectedCancellationLetters(item, reviewed ? item.message : messages[item.key], reviewed ? null : contactChoices);
}
function setLetterText(item, audience, text) {
  const message = messages[item.key];
  if (message[audience]) message[audience].text = text;
  else message.text = text;
}
function reviewedMessages() {
  return Object.fromEntries(Object.entries(messages).map(([key, message]) => {
    const item = plan.value.items.find(item => item.key === key);
    const selectedLetters = letters(item);
    return [key, { ...message, text: selectedLetters[0]?.message.text || message.text,
      ...Object.fromEntries(['client', 'guardian'].filter(audience => message[audience]).map(audience => [audience, { ...message[audience], subject: message.subject }])) }];
  }));
}
async function apply(retryFailed = false) {
  if (!plan.value?.token || !signed.value) return;
  busy.value = true; error.value = ''; applyAttempted.value = true;
  try {
    do {
      plan.value = (await http.value.post(`${base.value}/${plan.value.token}/apply`, { signatureConfirmed: signed.value, retryFailed }, { skipGlobalLoading: true })).data;
      retryFailed = false;
    } while (plan.value.status === 'processing');
  } catch (e) { error.value = e.response?.data?.error?.message || 'Processing was interrupted. Use Continue to resume this reviewed cancellation safely.'; }
  finally { busy.value = false; }
}
</script>

<template>
  <dialog ref="dialog" class="cancel-day-dialog" aria-labelledby="cancel-day-title" @cancel.prevent="close" @click="($event.target === dialog) && close()">
    <header><div><h2 id="cancel-day-title">{{ forwardMode ? 'Cancel everything forward' : emailReview ? 'Review cancellation emails' : appointmentId ? 'Cancel appointment' : 'Cancel day' }}</h2><p>{{ dates.join(', ') }}<template v-if="schoolId"> · {{ schoolName || 'Selected school' }} only</template></p></div><button type="button" :disabled="busy" aria-label="Close" @click="close">×</button></header>
    <div v-if="forwardMode" class="cancel-day-body">
      <p>Cancel this provider’s upcoming client sessions from {{ date }} forward and end any affected recurring sessions. Cancellation notices won’t be sent.</p>
      <fieldset v-if="!plan"><legend>Agencies</legend><label v-for="agency in agencies" :key="agency.id"><input v-model="selected" type="checkbox" :value="agency.id"> {{ agency.label }}</label></fieldset>
      <template v-else>
        <template v-if="plan.status === 'preview'">
          <h3>{{ forwardCount }} upcoming {{ forwardCount === 1 ? 'session' : 'sessions' }} to review</h3>
          <ul class="day-items"><li v-for="item in plan.items" :key="item.key">{{ when(item) }} · {{ item.title }}</li></ul>
          <label class="day-signature"><input v-model="signed" type="checkbox"> I reviewed these sessions and authorize cancellation from {{ date }} forward.</label>
        </template>
        <p v-else role="status">{{ forwardCanceled }} {{ forwardCanceled === 1 ? 'session' : 'sessions' }} canceled
          <template v-if="plan.items.some(item => plan.results?.[item.key]?.status === 'skipped')">
            · {{ plan.items.filter(item => plan.results?.[item.key]?.status === 'skipped').length }} already canceled
          </template>
        </p>
        <ul v-if="plan.status === 'partial'">
          <template v-for="(result, key) in plan.results" :key="key">
            <li v-if="result.status === 'failed'">{{ plan.items.find(item => item.key === key)?.date }} · {{ result.message }}</li>
          </template>
        </ul>
      </template>
    </div>
    <div v-else class="cancel-day-body">
      <p v-if="emailReview">These sessions are already canceled. Review the recipients and email messages, then approve sending them.</p><p v-else-if="!transport">Use this for an urgent absence. Planned Out is for vacations and scheduled time away.</p>
      <p v-if="!emailReview && schoolId" class="day-scope-note">Only sessions and assigned families at {{ schoolName || 'this school' }} are included. Other schools, meetings, and availability stay unchanged. Review the recipients and messages before sending.</p>
      <p v-else-if="!emailReview && !appointmentId" class="day-scope-note">Canceling whole days marks those days unavailable across the provider’s calendars. Canceling selected sessions leaves the rest of the day available. Other recurring dates remain scheduled. School assignments remain in place. Assigned-day clients are included even without booked appointments. Review the family emails and any urgent school notice below; missing contacts and delivery restrictions need separate follow-up.</p>
      <template v-if="!plan">
        <p v-if="!emailReview && !appointmentId" class="tone-choices">
          <button v-if="!transport" type="button" :disabled="busy || !resumeChecked || !selected.length" @click="showPlannedOut = true">Use Planned Out instead</button>
          <button v-if="!schoolId" type="button" :disabled="busy || !resumeChecked || !selected.length" @click="startForward">Cancel everything forward</button>
        </p>
        <label class="day-field">{{ appointmentId ? 'Cancellation type' : 'Absence type' }} <select v-model="urgent" @change="reasonCategory = urgent ? 'provider_unavailable' : 'facility'; followUpAction = 'none'"><option :value="true">Urgent — sickness, weather, unexpected absence</option><option :value="false">Nonurgent — planned cancellation</option></select></label>
        <p>Each selected recipient gets the email you review below. Parents who already opted into texts also get a short text with the portal link. Replies go to support, with support and any supervisor copied. The letter does not mention rescheduling unless you add that yourself.</p>
        <p v-if="dateTooFar" class="day-error" role="alert">Please use Planned Out. Cancel Day is only for today, tomorrow, and the next day.</p>
        <div class="reason-choices" role="group" aria-label="Reason for the absence"><button v-for="reason in reasons" :key="reason.key" type="button" :aria-pressed="reasonKey === reason.key" @click="chooseReason(reason)">{{ reason.label }}</button></div>
        <p class="reason-preview">The letters will say this is {{ reasonKey === 'illness' ? 'because of illness' : reasonKey === 'family_emergency' ? 'because of a family emergency' : reasonKey === 'weather' ? 'because of weather' : reasonKey === 'personal_emergency' ? 'because of a personal emergency' : reasonKey === 'transportation' ? 'because of a transportation issue' : 'because of unforeseen circumstances' }}.</p>
        <fieldset><legend>Agencies to review</legend><label v-for="a in agencies" :key="a.id"><input v-model="selected" type="checkbox" :value="a.id"> {{ a.label }}</label></fieldset>
        <label v-if="!appointmentId" class="day-field">Add another date <input v-model="addDate" type="date" :max="restrictDates ? latestCancelDate : undefined"></label><button v-if="!appointmentId" type="button" :disabled="!addDate || dates.length >= 14 || (restrictDates && addDate > latestCancelDate)" @click="addDay">Add date</button>
        <p v-for="date in dates" :key="date">{{ date }} <button v-if="dates.length > 1" type="button" @click="dates = dates.filter(d => d !== date)">Remove date</button></p>
        <label class="day-field">Notifications <select v-model="notificationMode"><option value="send">Review and send cancellation notifications</option><option value="none">Do not send now — create a to-do</option></select></label>
        <label v-if="notificationMode === 'none'" class="day-field">Follow-up note (internal record) <textarea v-model="suppressionReason" maxlength="500" rows="2" /></label>
        <label v-if="notificationMode === 'none'" class="day-field">Assign email review to <select v-model="followupOwner"><option value="provider">The provider</option><option value="support">Support</option></select></label>
        <label class="day-field">Internal note (not included in email or text) <textarea v-model="internalReason" maxlength="2000" rows="2" /></label>
        <label class="day-field">What would you like the email to say? We’ll use this to draft a natural message for you to review. <textarea v-model="followUpMessage" maxlength="1000" rows="2" placeholder="Example: I woke up with a fever and need to stay home." /></label>
        <details v-if="urgent"><summary>Add reschedule instructions</summary><label class="day-field">Follow-up <select v-model="followUpAction"><option value="none">Do not mention rescheduling</option><option value="keep_next_or_support">Keep the next appointment; contact support if none is scheduled</option><option value="client_contact_support">Ask the client to contact support to reschedule</option></select></label></details>
      </template>
      <template v-else>
        <div class="day-review"><strong>Shared cancellation category</strong><p>{{ plan.clientFacingReason }}</p><p v-if="plan.followUpMessage">{{ plan.followUpMessage }}</p><p v-if="plan.notificationMode === 'none'">No email or text will be sent now. A to-do will be created to review and approve the deferred emails.</p></div>
        <template v-if="!reviewed && !changed">
          <label v-if="!emailReview && !appointmentId" class="day-field">Cancel <select v-model="scopeMode"><option value="days">All impacted sessions and hosted meetings on these days</option><option value="sessions">Only the sessions I select</option></select></label>
          <fieldset v-if="!emailReview && !appointmentId && scopeMode === 'sessions'"><legend>Sessions to cancel</legend><label v-for="item in appointmentItems" :key="item.key"><input v-model="selectedSessions" type="checkbox" :value="item.id">{{ when(item) }} · {{ item.recipients.join(', ') }}</label></fieldset>
          <template v-if="notificationMode === 'send'">
            <h3>Family recipients</h3>
            <fieldset v-for="client in clients" :key="client.clientId" class="day-contact"><legend>{{ client.clientName }}</legend>
              <p v-if="client.emailOnly && !client.recipients.some(r => r.email)" class="day-error">{{ client.contactIssue || 'No email is available on the selected authorized contacts.' }} Cancellation can continue; this client will be marked as needing contact follow-up.</p>
              <label>Contact <select v-model="contactChoices[client.clientId].mode"><option value="client">Client</option><option v-if="client.contacts.some(contact => contact.role === 'guardian')" value="guardian">Parent / guardian</option><option v-if="client.contacts.some(contact => contact.role === 'guardian') && client.contacts.some(contact => contact.role === 'client')" value="both">Client and parent / guardian</option><option value="none">No contact</option></select></label>
              <span>Email</span>
              <div v-for="recipient in contactChoices[client.clientId].recipients.filter(r => contactChoices[client.clientId].mode === 'both' || r.role === contactChoices[client.clientId].mode)" :key="recipient.key" class="day-recipient">
                <label><input v-model="recipient.enabled" type="checkbox"> {{ recipient.name }} · {{ recipient.role }}</label>
                <label v-if="contactChoices[client.clientId].channels.includes('email')">Email <input v-model="recipient.email" type="email" :readonly="recipient.operationalOnly" :aria-label="`${recipient.name} email`"><small v-if="recipient.operationalOnly">{{ recipient.source === 'affiliated_guardian' ? 'From the affiliated guardian account.' : 'From verified enrollment.' }} Update the authorized contact record before using a different email.</small></label>
                <label v-if="contactChoices[client.clientId].channels.includes('sms')">Phone <input v-model="recipient.phone" type="tel" :aria-label="`${recipient.name} phone`"></label>
              </div>
            </fieldset>
            <p>Contact edits apply to this cancellation. Recipient permissions and email preferences are checked again before delivery. Missing contacts are flagged for separate follow-up.</p>
            <label v-if="!emailReview && urgent" class="day-field">Rescheduling <select v-model="followUpAction"><option v-if="!transport" value="private_slots">Offer shared private replacement times</option><option value="keep_next_or_support">Keep the next appointment; contact support if none is scheduled</option><option value="client_contact_support">Ask clients to contact support</option><option value="none">No rescheduling instruction</option></select></label>
            <section v-if="followUpAction === 'private_slots'">
              <p class="day-review"><strong>Offer only times you can commit to.</strong> When a client or guardian reserves a time, it becomes a scheduled appointment automatically. If you later need to adjust your schedule or close gaps, change the booked appointment and notify the family through My Schedule.</p><h3>Private replacement times</h3><p>Only the clients selected above can use these times. The first completed reservation schedules the appointment immediately; no additional approval is required. Lengths must be compatible with each selected session’s service or package. Times use {{ anchor?.timeZone }}.</p>
              <label class="day-field">Offer expires after <select v-model.number="offerDays"><option v-for="days in [1,2,3,7,14]" :key="days" :value="days">{{ days }} day(s)</option></select></label>
              <ReplacementOpeningBuilder v-model="offeredSlots" v-model:pending-requests="pendingOfficeRequests" :appointment-id="anchor?.id" :time-zone="anchor?.timeZone" @busy="slotBusy = $event" />
              <button type="button" :disabled="slotBusy || !anchor" @click="loadSlots">Find existing openings</button>
              <label v-for="slot in slotOptions" :key="slot.key" class="day-field"><span><input type="checkbox" :checked="offeredSlots.some(s => s.key === slot.key)" :disabled="slot.requested || (offeredSlots.length >= 24 && !offeredSlots.some(s => s.key === slot.key))" @change="toggleSlot(slot)"> {{ slot.label }}</span></label>
              <p v-for="slot in offeredSlots" :key="slot.key">{{ slot.label }} <button type="button" @click="toggleSlot(slot)">Remove time</button></p>
            </section>
            <h3>Review and edit emails</h3><p>Only emails for the selected recipients appear below. Replies go to support. Support is copied, and a supervisor is copied when one is assigned. Parents who opted into texts receive one short text. Internal notes stay private.</p>
            <template v-for="item in plan.items" :key="item.key">
              <p v-for="email in (item.emailPreviews || []).filter(e => e.redirected)" :key="`${email.clientId}:${email.intendedTo}`" class="day-review day-delivery-preview">Demo routing: intended for {{ email.intendedTo }}; delivery goes to {{ email.deliveryTo }}. Final review refreshes routing and subjects after your edits.</p>
              <fieldset v-if="item.kind === 'school'" class="day-contact"><legend>{{ item.title }}</legend>
                <label><input v-model="schoolChoices[item.key].sendNotice" type="checkbox"> Send this school a cancellation notice</label>
                <template v-if="schoolChoices[item.key].sendNotice">
                <div v-for="(_, i) in schoolChoices[item.key].recipients" :key="i" class="day-recipient"><label>School email <input v-model="schoolChoices[item.key].recipients[i]" type="email"></label><button type="button" @click="schoolChoices[item.key].recipients.splice(i, 1)">Remove recipient</button></div>
                <button type="button" @click="schoolChoices[item.key].recipients.push('')">Add school recipient</button>
                <label class="day-field">Subject <input v-model="schoolChoices[item.key].message.subject" maxlength="200"></label>
                <CancellationLetterEditor :message="schoolChoices[item.key].message" label="School email" :base-url="base" :transport="transport" :agency-id="item.agencyId" :review-context="{reviewToken:plan.token,date:plan.date,itemKey:item.key}" audience="school" :disabled="busy" @update:text="schoolChoices[item.key].message.text = $event" @busy="busy = $event" />
                </template>
              </fieldset>
              <fieldset v-else-if="item.message && (scopeMode === 'days' || selectedSessions.includes(item.id))" class="day-contact"><legend>{{ cancellationClientLabel(item) }} · {{ when(item) }}</legend>
                <template v-if="letters(item).length">
                  <label class="day-field">Subject <input v-model="messages[item.key].subject" maxlength="200"></label>
                  <CancellationLetterEditor v-for="letter in letters(item)" :key="letter.audience" :message="letter.message" :label="letter.label" :base-url="base" :transport="transport" :agency-id="item.agencyId" :review-context="{reviewToken:plan.token,date:plan.date,itemKey:item.key}" :audience="letter.audience" :disabled="busy" @update:text="setLetterText(item, letter.audience, $event)" @busy="busy = $event" />
                </template>
                <p v-else>No email recipient is selected for this client. Choose a contact above to review their email.</p>
              </fieldset>
            </template>
          </template>
        </template>
        <template v-else>
          <p v-for="scope in plan.scopes" :key="`${scope.agencyId}:${scope.date}`" class="day-zone">{{ agencies.find(a => a.id === scope.agencyId)?.label }} · {{ scope.date }} · {{ scope.timeZone }}</p>
          <p v-if="plan.followUpAction === 'private_slots'" class="day-review"><strong>These times are a commitment.</strong> A client’s reservation schedules the appointment immediately. Offer only times you can honor; make any later changes through My Schedule and notify the family.</p>
          <p v-if="plan.status === 'completed'" class="day-review" role="status">This day has already been processed. Previous results are shown below; reopening does not send any emails.</p><h3>{{ plan.items.length }} {{ emailReview ? 'email notices to review' : 'items to update' }}</h3>
          <p v-if="!plan.items.length && emailReview">No family or school notices remain for this review.</p>
          <p v-else-if="!plan.items.length">No cancelable appointments, hosted meetings, or published openings were found. Confirming will still mark these days unavailable.</p>
          <ul class="day-items"><li v-for="item in plan.items" :key="item.key" :class="{ 'day-attention': itemNeedsAttention(item) }"><div><strong>{{ when(item) }} · {{ item.title }}</strong><span v-if="item.recipients?.length">{{ item.recipients.join(', ') }}</span>
            <p v-for="client in item.clients || []" :key="client.clientId" :class="{ 'day-error': !client.recipients?.some(r => r.email) }">{{ client.clientName }}: {{ client.mode }} · {{ client.channels.join(' + ') }}<strong v-if="!client.recipients?.some(r => r.email)"> · {{ client.contactIssue || "No authorized email selected; contact follow-up required." }}</strong><span v-for="r in client.recipients" :key="r.key"> · {{ r.name }} {{ client.channels.includes('email') ? r.email : '' }} {{ client.channels.includes('sms') ? r.phone : '' }}</span></p>
            <span>{{ emailReview ? 'Cancellation email notice' : item.kind === 'appointment' ? 'Provider absence + signed nonbillable note' : item.kind === 'school_roster' ? 'Assigned-day family email (no booked appointment)' : item.kind === 'school' ? 'School email' : ['meeting','supervision'].includes(item.kind) ? plan.notificationMode === 'none' ? 'Cancel without a notice' : 'Cancel + notify participants' : item.kind === 'office_reservation' ? 'Release this office time for other bookings' : 'Remove this opening only' }}</span></div>
            <span v-if="plan.results[item.key]" :class="{ 'day-error': plan.results[item.key].status === 'failed' }">{{ plan.results[item.key].status === 'completed' ? 'Updated' : plan.results[item.key].message }}</span>
            <p v-if="plan.results[item.key]?.notificationDelivery">Sent: {{ plan.results[item.key].notificationDelivery.sent || 0 }} · Needs follow-up: {{ unresolvedDeliveries(plan.results[item.key]) }}</p>
            <p v-if="plan.results[item.key]?.followUpHandled" role="status">Follow-up handled</p>
            <button v-else-if="!transport && finished && plan.results[item.key]?.status === 'completed' && unresolvedDeliveries(plan.results[item.key])" type="button" :disabled="busy" @click="markFollowUpHandled(item)">Mark follow-up handled</button>
            <p v-if="item.sendNotice === false">School notification turned off for this cancellation.</p>
            <details v-else-if="item.message"><summary>Reviewed email</summary><div v-for="email in item.emailPreviews || []" :key="`${email.clientId}:${email.intendedTo}`" class="day-review day-delivery-preview"><span>Intended recipient: {{ email.intendedTo }}</span><strong v-if="email.redirected">Demo delivery to: {{ email.deliveryTo }}</strong><span v-else>Delivery to: {{ email.deliveryTo }}</span><strong>Subject at delivery: {{ email.subject }}</strong></div><strong v-if="!item.emailPreviews?.length">{{ item.message.subject }}</strong><CancellationLetterEditor v-for="letter in item.kind === 'school' ? [{audience:'school',label:'School email',message:item.message}] : letters(item, true)" :key="letter.audience" :message="letter.message" :label="letter.label" :base-url="base" :transport="transport" :agency-id="item.agencyId" :review-context="{reviewToken:plan.token,date:plan.date,itemKey:item.key}" :audience="letter.audience" :disabled="busy" read-only @busy="busy = $event" /><p v-if="item.followUpPreview">{{ item.followUpPreview }}</p><p v-if="item.kind === 'appointment'">A secure link to the latest appointment options will be included. Urgent family notices also include a tracked receipt button.</p></details>
            <details v-if="item.note"><summary>Review session note</summary><p>{{ item.note }}</p></details></li></ul>
          <p v-for="slot in plan.offeredSlots || []" :key="slot.key">Offered: {{ slot.label }}</p><p v-if="plan.followUpAction === 'private_slots'">Offers expire after {{ plan.offerDays }} day(s), or when their last offered time begins. Clients may decline; other scheduled sessions remain in place.</p>
          <section v-if="!changed && plan.contactFollowUpPreview?.length" class="day-review">
            <h3>Contact follow-up email</h3><p>Support and the provider will receive a separate list using client initials for these contact gaps:</p>
            <ul><li v-for="(client,index) in plan.contactFollowUpPreview" :key="index">{{ client.initials }} · {{ client.date }} · {{ client.reason }}</li></ul>
          </section>
          <template v-if="plan.unchanged.length"><h3>Not changed</h3><ul><li v-for="item in plan.unchanged" :key="item.key">{{ when(item) }} · {{ item.title }} — {{ item.detail }}</li></ul></template>
          <p>Provider-initiated cancellations do not add a client late-cancellation fee or attendance strike. Existing sessions and records remain in the history.</p>
          <label v-if="!changed" class="day-signature"><input v-model="signed" type="checkbox"> {{ emailReview ? 'I reviewed the recipients and messages and approve sending these cancellation emails.' : 'I reviewed the recipients, emails, category, session notes, and replacement times and authorize these cancellations and notifications.' }}</label>
        </template>
        <p v-if="busy" role="status">{{ applyAttempted ? `Updating ${Object.keys(plan.results || {}).length} of ${plan.items.length} items. Please keep this window open.` : 'Preparing review…' }}</p>
        <p v-if="finished" role="status">{{ plan.status === 'completed' ? (emailReview ? 'The approved emails have been queued for delivery.' : 'The reviewed cancellations are complete.') : 'Some items still need attention below.' }}</p>
        <p v-for="(followup,index) in plan.contactFollowUps || []" :key="`contact-followup-${index}`" :class="{'day-error':followup.status === 'held'}" :role="followup.status === 'held' ? 'alert' : 'status'">
          <template v-if="followup.status === 'sent'">Support and the provider were emailed an initials-only follow-up list for {{ followup.count }} client(s) who could not be notified.</template>
          <template v-else-if="followup.status === 'held'">{{ followup.message }}</template>
        </p>
        <p v-if="plan.notificationTaskId" role="status"><a :href="'/tasks?taskId=' + encodeURIComponent(plan.notificationTaskId)">Open follow-up task #{{ plan.notificationTaskId }}</a> to review the deferred emails.</p>
        <p v-if="queuedNotices" role="status">{{ queuedNotices }} schedule updates are queued. Check each session’s Communications tab for delivery status.</p>
        <p v-if="deliveryWarnings" class="day-error" role="alert">{{ deliveryWarnings }} {{ deliveryWarnings === 1 ? 'notification needs' : 'notifications need' }} attention. Open the affected session’s Communications tab to check its delivery history before contacting the family.</p>
      </template>
    </div>
    <footer>
      <div v-if="error" id="day-cancellation-action-error" role="alert" class="day-action-feedback day-error"><strong>Could not continue</strong><span>{{ error }}</span><span>Your edits are preserved. Correct the listed issue and try again.</span></div>
      <p v-else-if="plan && !reviewed && finalReviewIssue" class="day-action-feedback" role="status">{{ finalReviewIssue }}</p>
      <button type="button" :disabled="busy" @click="close">{{ changed ? 'Done' : 'Close' }}</button>
      <template v-if="forwardMode">
        <button v-if="!plan" type="button" :disabled="busy || !selected.length" class="day-primary" @click="reviewForward">Review upcoming sessions</button>
        <template v-else-if="plan.status === 'preview'">
          <button type="button" :disabled="busy" @click="startForward">Review again</button>
          <button type="button" :disabled="busy || !signed" class="day-danger" @click="apply()">Cancel {{ forwardCount }} {{ forwardCount === 1 ? 'session' : 'sessions' }}</button>
        </template>
        <button v-else-if="plan.status === 'processing'" type="button" :disabled="busy" @click="apply()">Continue cancellation</button>
        <button v-else-if="plan.status === 'partial'" type="button" :disabled="busy" @click="apply(true)">Retry failed sessions</button>
      </template>
      <button v-else-if="!plan" type="button" class="day-primary"  :disabled="busy || !resumeChecked || !selected.length || !reasonCategory || dateTooFar || (notificationMode === 'none' && !suppressionReason.trim())" @click="review(false)">{{ appointmentId ? 'Review appointment' : 'Review day' }}</button>
      <template v-else-if="!finished">
        <button v-if="!changed" type="button" :disabled="busy" @click="reviewed ? (reviewed = false, signed = false, plan = draftPlan) : emailReview ? close() : (plan = null, followUpAction = 'none')">Back</button>
        <button v-if="!reviewed && !changed" type="button" class="day-primary" :aria-describedby="error ? 'day-cancellation-action-error' : undefined" :disabled="busy || slotBusy || !!finalReviewIssue" @click="review(true)">{{ busy ? 'Preparing final review…' : 'Review final cancellation' }}</button>
        <button v-else type="button" class="day-danger" :disabled="busy || !signed" @click="apply()">{{ changed || error ? 'Continue' : emailReview ? 'Approve and send emails' : 'Confirm cancellation' }}</button>
      </template>
      <button v-else-if="plan.status === 'partial'" type="button" class="day-primary" :disabled="busy" @click="apply(true)">Retry failed items</button>
      <button v-if="!forwardMode && finished && plan.unsentFamilyNotices > 0" type="button" class="day-primary" :disabled="busy" @click="reviewUnsent">Review unsent family emails</button>
    </footer>
    <PlannedOutModal v-if="showPlannedOut" :agency-id="selected[0]" :agency-options="agencies" :initial-agency-ids="selected" :user-id="providerId" :initial-date="plannedOutDate" :time-zone="timeZone" @close="showPlannedOut = false" @created="emit('saved'); close()" />
  </dialog>
</template>
<style scoped>
.cancel-day-dialog{width:min(860px,calc(100vw - 24px));max-height:96dvh;border:1px solid #dce2eb;border-radius:16px;padding:0;color:#182438;background:#fff;box-shadow:0 20px 80px #17243c40}.cancel-day-dialog::backdrop{background:#18243880}.cancel-day-dialog header,.cancel-day-dialog footer{display:flex;align-items:center;gap:12px;padding:16px 20px;background:#f8fafc}.cancel-day-dialog header{justify-content:space-between;border-bottom:1px solid #dce2eb}.cancel-day-dialog h2,.cancel-day-dialog header p{margin:0}.cancel-day-dialog footer{justify-content:flex-end;border-top:1px solid #dce2eb;flex-wrap:wrap}.cancel-day-body{padding:0 20px 20px;max-height:calc(96dvh - 150px);overflow:auto}.cancel-day-dialog button{padding:9px 14px;border:1px solid #cbd5e1;border-radius:8px;background:white;color:inherit;cursor:pointer}.cancel-day-dialog button:disabled{opacity:.55;cursor:default}.reason-choices,.tone-choices{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 12px}.reason-choices button,.tone-choices button{border-radius:999px;background:#f8fafc}.reason-choices button[aria-pressed=true]{background:#166534;color:#fff;border-color:#166534}.reason-preview{margin:0 0 12px;color:#334155}.day-field{display:grid;gap:6px;margin:16px 0;width:100%}.day-field textarea,.day-field select,.day-field input,.day-recipient input{font:inherit;box-sizing:border-box;border:1px solid #b6c2d2;border-radius:8px;padding:9px;max-width:100%}.cancel-day-dialog fieldset{border:1px solid #dce2eb;border-radius:8px;display:flex;flex-wrap:wrap;gap:14px;margin-top:16px;min-width:0}.day-recipient{display:flex;gap:8px;flex-wrap:wrap;align-items:center;width:100%}.day-recipient label{display:grid;gap:4px}.day-recipient input[type=checkbox]{width:auto}.day-scope-note,.day-zone{font-size:13px;color:#526075}.day-review{padding:12px;background:#f0f7ff;border-radius:8px}.day-items{padding:0;list-style:none}.day-items li{padding:12px 0;border-bottom:1px solid #e2e8f0}.day-items li div{display:grid;gap:4px}.day-items li span{font-size:13px}.day-error{color:#a12828}.day-signature{display:flex;gap:8px;align-items:flex-start}.day-message{white-space:pre-wrap}.day-delivery-preview{overflow-wrap:anywhere}.cancel-day-dialog .day-danger{background:#a12828;color:white;border-color:#a12828}.cancel-day-dialog .day-primary{background:#185c3b;color:white;border-color:#185c3b}
.day-items li.day-attention{border:1px solid #a12828;border-left:6px solid #a12828;border-radius:8px;background:#fff3f3;padding:12px;margin:10px 0}.day-attention>p{color:#8c2020}@media(max-width:600px){.cancel-day-dialog{width:calc(100vw - 8px);max-height:98dvh}.cancel-day-dialog header,.cancel-day-dialog footer{padding:8px}.cancel-day-body{padding:0 10px 10px;max-height:calc(98dvh - 130px)}}
.cancel-day-dialog footer{flex-wrap:wrap}.day-action-feedback{flex-basis:100%;display:grid;gap:4px;margin:0;line-height:1.4;font-size:14px}.day-action-feedback.day-error{border-left:4px solid #a12828;padding:8px 12px;background:#fff3f3;border-radius:6px}
.cancel-day-dialog[open]{display:flex;flex-direction:column}.cancel-day-dialog header,.cancel-day-dialog footer{flex-shrink:0}.cancel-day-dialog .cancel-day-body{min-height:0;flex:1;max-height:none}
.cancel-day-dialog{border-radius:22px;background:color-mix(in srgb,var(--bg-card,#fff) 96%,transparent);border-color:rgba(139,162,184,.25);box-shadow:0 24px 80px rgba(18,42,64,.18)}
.cancel-day-dialog::backdrop{background:rgba(30,48,65,.3);backdrop-filter:blur(7px)}
.cancel-day-dialog button{border-radius:11px;background:color-mix(in srgb,var(--bg-card,#fff) 75%,transparent);border-color:rgba(119,148,173,.25);font-weight:600}
.cancel-day-dialog .day-danger{background:rgba(215,63,63,.08);border-color:rgba(215,63,63,.25);color:#aa2934}
.cancel-day-dialog .day-primary{background:#1b725e;border-color:transparent;color:#fff;box-shadow:0 3px 10px rgba(27,114,94,.1)}
.day-review{background:rgba(227,241,248,.5);border-radius:13px}
</style>
