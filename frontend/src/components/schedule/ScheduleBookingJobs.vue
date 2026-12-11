<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { AURICWELL_MARK_URL } from '../../constants/auricwellBrand';
import { parseScheduleUtcInstant } from '../../utils/scheduleEventInstants';
import api from '../../services/api';
import { officeBookingProgressText } from '../../utils/ownedOfficeBooking.js';
const props = defineProps({ actorUserId: { type: Number, default: 0 } });
const emit = defineEmits(['completed', 'appointments-saved', 'write-note']);
const jobs = ref([]), error = ref(''), reviewing = ref(new Set()), reviewErrors = ref({});
const active = computed(() => jobs.value.filter(job => ['queued','processing'].includes(job.status)));
const currentJobs = computed(() => jobs.value.filter(job => !job.recoveredFailure));
const previousFailures = computed(() => jobs.value.filter(job => job.recoveredFailure));
let generation = 0, timer, busy = false;
const completed = new Set(), dismissed = new Set(), receiptTimers = new Set(), projected = new Set(), labels = new Map();
function canWriteNote(job) {
  const appointment = job.result?.appointment;
  const end = parseScheduleUtcInstant(appointment?.endAt);
  return job.status === 'completed' && job.result?.appointmentIds?.length === 1
    && !!appointment && Number(appointment.providerUserId) === props.actorUserId
    && !['learning','tutoring'].includes(appointment.businessType) && end && +end <= Date.now();
}
function dismiss(id) {
  dismissed.add(id); jobs.value = jobs.value.filter(job => job.id !== id);
  try { localStorage.setItem(`schedule.booking-jobs.dismissed:${props.actorUserId}`, JSON.stringify([...dismissed].slice(-100))); } catch { /* optional persistence */ }
}
function track(job, { notify = true, restore = false, recovered = false, clientLabel } = {}) {
  if (restore) { dismissed.delete(job?.id); completed.delete(job?.id); }
  if (!job?.id || dismissed.has(job.id)) return;
  if (clientLabel) labels.set(job.id, clientLabel);
  const appointments = job.result?.appointments?.length ? job.result.appointments
    : job.result?.appointment ? [job.result.appointment] : [];
  const newAppointments = appointments.filter(appointment => !projected.has(`${job.id}:${appointment.id}`));
  for (const appointment of newAppointments) projected.add(`${job.id}:${appointment.id}`);
  if (newAppointments.length) emit('appointments-saved', newAppointments, labels.get(job.id));
  jobs.value = [...jobs.value.filter(item => item.id !== job.id), { ...job, recoveredFailure: recovered && job.status === 'failed' }];
  if (job.status === 'completed' && !completed.has(job.id)) {
    completed.add(job.id); if (notify) emit('completed', job);
    if (!canWriteNote(job) && !job.result?.skippedDates?.length && !job.result?.officeRequestPending) {
      const receiptTimer = setTimeout(() => { receiptTimers.delete(receiptTimer); dismiss(job.id); }, 10000);
      receiptTimers.add(receiptTimer);
    }
  }
}
async function reviewBooking(job, choice) {
  if (reviewing.value.has(job.id)) return;
  const current = generation;
  reviewing.value = new Set([...reviewing.value, job.id]);
  reviewErrors.value[job.id] = '';
  try {
    const { data } = await api.post(`/appointments/booking-jobs/${encodeURIComponent(job.id)}/review`,
      { token: job.result.review.token, choice }, { skipGlobalLoading: true });
    if (current !== generation) return;
    track(data.job);
    if (choice === 'cancel') dismiss(job.id);
  } catch (e) {
    if (current === generation) reviewErrors.value[job.id] = e.response?.data?.error?.message || 'Could not save this choice. Check progress before retrying.';
  } finally {
    if (current === generation) reviewing.value = new Set([...reviewing.value].filter(id => id !== job.id));
  }
}
async function resumeBooking(job) {
  if (!job.canRetry || reviewing.value.has(job.id)) return;
  const current = generation;
  reviewing.value = new Set([...reviewing.value, job.id]);
  reviewErrors.value[job.id] = '';
  try {
    const { data } = await api.post(`/office-schedule/booking-jobs/${encodeURIComponent(job.id)}/retry`, {}, { skipGlobalLoading: true });
    if (current === generation) track(data.job);
  } catch (e) {
    if (current === generation) reviewErrors.value[job.id] = e.response?.data?.error?.message || 'Could not resume this booking. Check progress before trying again.';
  } finally {
    if (current === generation) reviewing.value = new Set([...reviewing.value].filter(id => id !== job.id));
  }
}
async function check() {
  if (busy || !props.actorUserId || !active.value.length) return;
  const current = generation; busy = true;
  try {
    const results = await Promise.all(active.value.map(job => api.get(`${job.kind==='appointment_booking'?'/appointments':'/office-schedule'}/booking-jobs/${encodeURIComponent(job.id)}`, { skipGlobalLoading: true, timeout: 15000 })));
    if (current !== generation) return;
    for (const response of results) track(response.data.job);
    error.value = '';
  } catch { if (current === generation) error.value = 'Progress is temporarily unavailable. Your booking continues in the background; it has not been submitted again.'; }
  finally { if (current === generation) busy = false; }
}
watch(() => props.actorUserId, async id => {
  const current = ++generation; clearInterval(timer); for (const receipt of receiptTimers) clearTimeout(receipt); receiptTimers.clear();
  jobs.value = []; error.value = ''; reviewing.value = new Set(); reviewErrors.value = {}; busy = false; completed.clear(); dismissed.clear(); projected.clear(); labels.clear();
  if (!id) return;
  try { for (const key of JSON.parse(localStorage.getItem(`schedule.booking-jobs.dismissed:${id}`) || '[]')) dismissed.add(key); } catch { /* optional persistence */ }
  try {
    const responses=await Promise.allSettled(['/office-schedule/booking-jobs','/appointments/booking-jobs'].map(path=>api.get(path,{skipGlobalLoading:true,timeout:15000})));
    if(current!==generation)return;
    for(const result of responses)if(result.status==='fulfilled')for(const job of result.value.data.jobs||[])track(job,{notify:false,recovered:true});
  } catch { /* A newly accepted booking is still tracked immediately. */ }
  if (current === generation) timer = setInterval(check, 1500);
}, { immediate: true });
onBeforeUnmount(() => { generation++; clearInterval(timer); for (const receipt of receiptTimers) clearTimeout(receipt); });
defineExpose({ track });
</script>
<template>
 <section v-if="jobs.length" class="schedule-booking-jobs" aria-label="Session booking progress">
  <article v-for="job in currentJobs" :key="job.id" :class="['booking-job',`booking-job--${job.status}`]">
   <div role="status" aria-live="polite">
    <strong>{{ job.status === 'completed' ? (job.result?.officeRequestPending ? 'Office request awaiting approval' : `${job.completed || job.total} sessions scheduled`) : job.status === 'needs_review' ? 'Review dates to continue booking' : job.status === 'failed' ? 'Session booking needs attention' : `Scheduling ${job.total} session${job.total === 1 ? '' : 's'}` }}</strong>
    <p v-if="job.status === 'failed'">{{ job.error || (job.kind==='appointment_booking'?'Scheduling paused. Review saved sessions before submitting the remaining dates.':'Scheduling paused. Refresh the schedule and retry the same booking to continue safely.') }}</p>
    <p v-else-if="job.status === 'needs_review'">{{ job.result.review.message }} No sessions have been saved yet.</p>
    <p v-else-if="job.status !== 'completed'">{{ officeBookingProgressText(job) }} You can keep using your schedule.</p>
   </div>
   <div v-if="job.canRetry" class="booking-review">
    <button type="button" :disabled="reviewing.has(job.id)" @click="resumeBooking(job)">Resume booking</button>
    <p v-if="reviewErrors[job.id]" role="alert">{{ reviewErrors[job.id] }}</p>
   </div>
   <div v-if="job.status === 'needs_review'" class="booking-review">
    <ul><li v-for="item in job.result.review.conflicts" :key="item.date">{{ item.date }} · {{ item.reasons.join(', ') }}</li>
      <li v-for="date in job.result.review.dates" :key="date">{{ date }}</li>
      <li v-for="(item,index) in job.result.review.warnings" :key="index">{{ item.date }} · {{ item.serviceCode || 'Another service' }}</li></ul>
    <button v-if="job.result.review.canBookAvailable" type="button" :disabled="reviewing.has(job.id)" @click="reviewBooking(job,'available')">Book available dates</button>
    <button v-if="job.result.review.canOverlap" type="button" :disabled="reviewing.has(job.id)" @click="reviewBooking(job,'overlap')">Confirm overlaps &amp; book</button>
    <button v-if="['SAME_DAY_SERVICE_WARNING','REVIEW_GROUP_SUPERVISION_OVERLAP'].includes(job.result.review.code)" type="button" :disabled="reviewing.has(job.id)" @click="reviewBooking(job,'acknowledge')">Acknowledge &amp; continue</button>
    <button type="button" :disabled="reviewing.has(job.id)" @click="reviewBooking(job,'cancel')">Cancel booking</button>
    <p v-if="reviewErrors[job.id]" role="alert">{{ reviewErrors[job.id] }}</p>
   </div>
   <details v-if="job.result?.skippedDates?.length"><summary>{{ job.result.skippedDates.length }} dates skipped</summary>
    <ul><li v-for="item in job.result.skippedDates" :key="item.date">{{ item.date }} · {{ item.reasons.join(', ') }}</li></ul>
   </details>
   <p v-if="job.result?.incompleteAppointmentIds?.length" class="booking-job-error">Partially saved appointments need review: {{job.result.incompleteAppointmentIds.map(id=>`#${id}`).join(', ')}}. Do not rebook those visits.</p>
   <p v-if="job.result?.officeBookingRequestId">Office request #{{job.result.officeBookingRequestId}}{{job.result.officeRequestPending ? ' · Sessions will appear after office approval.' : ''}}</p>
   <p v-if="job.result?.officeRequestError" class="booking-job-error">{{job.result.officeRequestError}}</p>
   <progress v-if="['queued','processing'].includes(job.status)" :value="job.completed" :max="job.total || 1" :aria-label="officeBookingProgressText(job)" />
   <button v-if="canWriteNote(job)" class="booking-job-note" type="button" @click="emit('write-note', job.result.appointment)"><img :src="AURICWELL_MARK_URL" alt="" /> Write note</button>
   <button v-if="!['queued','processing','needs_review'].includes(job.status)" type="button" @click="dismiss(job.id)" aria-label="Dismiss booking result">×</button>
  </article>
  <details v-if="previousFailures.length" class="booking-job booking-job--failed">
    <summary>{{ previousFailures.length }} earlier booking {{ previousFailures.length === 1 ? 'request needs' : 'requests need' }} review</summary>
    <div v-for="job in previousFailures" :key="job.id">
      <p><strong>{{ labels.get(job.id) || job.result?.appointment?.clientName || 'Earlier booking request' }}</strong> · {{ job.id }}</p>
      <p>{{ job.error }}</p>
      <div class="booking-review">
        <button v-if="job.canRetry" type="button" :disabled="reviewing.has(job.id)" @click="resumeBooking(job)">Resume booking</button>
        <button type="button" @click="dismiss(job.id)" aria-label="Dismiss earlier booking result">Dismiss</button>
        <p v-if="reviewErrors[job.id]" role="alert">{{ reviewErrors[job.id] }}</p>
      </div>
    </div>
  </details>
  <p v-if="error" role="status" class="booking-job-error">{{ error }} <button type="button" @click="check">Check progress</button></p>
 </section>
</template>
<style scoped>
.schedule-booking-jobs{position:fixed;right:16px;bottom:16px;z-index:1800;width:min(460px,calc(100vw - 32px));max-height:38vh;overflow:auto;display:grid;gap:6px;box-shadow:0 8px 28px #17233a26;border-radius:10px}.booking-job{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid #c6dbea;background:#f2f8fc;border-radius:10px;color:#24445d;font-size:12px}.booking-job p{margin:3px 0 0;line-height:1.45}.booking-job progress{width:120px;flex-shrink:0;accent-color:#167b80}.booking-job--completed{background:#edf8f1;border-color:#a3d3b8;color:#17623e}.booking-job--failed{background:#fff6eb;border-color:#edc28d;color:#855017}.booking-job button{background:transparent;border:0;font:inherit;font-size:20px;cursor:pointer;color:inherit}.booking-job-error{font-size:12px;color:#855017}.booking-job-error button{font:inherit}@media(max-width:600px){.booking-job{flex-wrap:wrap}.booking-job progress{width:100%}}
.booking-job .booking-job-note{display:inline-flex;align-items:center;gap:6px;font:inherit;font-weight:650}.booking-job-note img{width:22px;height:22px}
</style>

<style scoped>
details.booking-job{display:block}details.booking-job>summary{cursor:pointer;min-height:32px;font-weight:700;padding:6px}details.booking-job>div{padding:10px 0;border-top:1px solid #edc28d}
.booking-job--needs_review{flex-wrap:wrap;background:#fff8e8;border-color:#dfc17c}
.booking-review{width:100%}.booking-review ul{max-height:140px;overflow:auto;padding-left:20px}
.booking-review button{font-size:12px;border:1px solid currentColor;border-radius:6px;margin:4px;padding:6px 8px}.booking-review button:disabled{opacity:.5;cursor:wait}
</style>
