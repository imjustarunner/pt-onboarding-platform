<template>
  <Teleport to="body">
    <dialog ref="dialog" class="pom-dialog" aria-labelledby="pom-title" @cancel.prevent="close">
      <header class="pom-head">
        <h3 id="pom-title">Submit planned out</h3>
        <button type="button" class="pom-x" aria-label="Close" :disabled="saving" @click="close">×</button>
      </header>

      <form v-if="!savedCancellation && !preflight" class="pom-form" @submit.prevent="submit">
        <p class="pom-info" role="note">
          This is a notification to let the admin team know when you will not be available.
          It does not submit vacation, PTO, or sick time.
        </p>
        <fieldset v-if="agencyOptions.length" class="pom-span">
          <legend>Organizations</legend>
          <label v-for="agency in agencyOptions" :key="agency.id">
            <input v-model="selectedAgencyIds" type="checkbox" :value="agency.id" /> {{ agency.label }}
          </label>
        </fieldset>

        <fieldset class="pom-span">
          <legend>Duration</legend>
          <label><input v-model="spanType" type="radio" value="hours" /> Hours</label>
          <label><input v-model="spanType" type="radio" value="half_day" /> Half day</label>
          <label><input v-model="spanType" type="radio" value="all_day" /> All day</label>
        </fieldset>

        <div v-if="spanType === 'hours'" class="pom-row-2">
          <label class="field">
            <span>Start</span>
            <input v-model="startLocal" type="datetime-local" required />
          </label>
          <label class="field">
            <span>End</span>
            <input v-model="endLocal" type="datetime-local" required />
          </label>
        </div>
        <div v-else-if="spanType === 'half_day'" class="pom-row-2">
          <label class="field">
            <span>Date</span>
            <input v-model="dayDate" type="date" required />
          </label>
          <label class="field">
            <span>Half</span>
            <select v-model="halfDayPart">
              <option value="am">Morning (8:00 AM–12:00 PM)</option>
              <option value="pm">Afternoon (12:00 PM–5:00 PM)</option>
            </select>
          </label>
        </div>

        <div v-else class="pom-row-2">
          <label class="field">
            <span>Start date</span>
            <input v-model="startDate" type="date" required />
          </label>
          <label class="field">
            <span>End date (inclusive)</span>
            <input v-model="endDateInclusive" type="date" required />
          </label>
        </div>

        <p v-if="spanType !== 'all_day'" class="pom-tz-note">
          Times are in <strong>{{ myTimezoneLabel }}</strong>.
        </p>
        <p v-if="selectedWhen" class="pom-info" role="status">Planned out: <strong>{{ selectedWhen }}</strong></p>

        <div class="pom-row-3">
          <label class="field">
            <span>Availability</span>
            <select v-model="availability">
              <option value="unavailable">Unavailable</option>
              <option value="available">Available</option>
            </select>
          </label>
          <label class="field">
            <span>Emergencies</span>
            <select v-model="emergencies">
              <option value="none">--</option>
              <option value="okay">Emergencies Okay</option>
              <option value="redirect">Emergencies to someone</option>
            </select>
          </label>
          <label class="field">
            <span>Contact</span>
            <select v-model="contactPreference">
              <option value="none">--</option>
              <option value="call_only">Call Only</option>
              <option value="email_only">Email Only</option>
              <option value="text_only">Text Only</option>
              <option value="call_text">Call & Text</option>
              <option value="call_email">Call & Email</option>
              <option value="text_email">Text & Email</option>
              <option value="call_text_email">Call, Text & Email</option>
            </select>
          </label>
        </div>

        <label v-if="emergencies === 'redirect'" class="field">
          <span>Emergencies to (name)</span>
          <input v-model="emergenciesRedirectName" type="text" maxlength="160" placeholder="e.g. Michael Mendez" required />
        </label>

        <label class="field">
          <span>Details (optional)</span>
          <textarea v-model="details" rows="2" maxlength="2000" placeholder="Notes for the team / schedule block" />
        </label>

        <p v-if="error" class="pom-err">{{ error }}</p>

        <fieldset v-if="availability === 'unavailable'" class="pom-span">
          <legend>What to cancel</legend>
          <label><input v-model="cancelAll" type="checkbox"> Cancel all</label>
          <label><input v-model="cancelSchool" type="checkbox"> Cancel school sessions</label>
          <label><input v-model="cancelOffice" type="checkbox"> Cancel office sessions</label>
          <label><input v-model="cancelVirtual" type="checkbox"> Cancel virtual sessions</label>
          <label><input v-model="cancelOther" type="checkbox"> Cancel all other scheduled events</label>
        </fieldset>
        <p class="pom-info pom-info--foot" role="note">
          <strong>Important:</strong>
          Choose any combination. Cancel all selects every category. A school-session choice emails the school group when you are assigned to that school that day. That letter says you will be away. It does not say the school is closed. Office, virtual, and other choices leave the school email unsent. Families for the selected sessions receive a nonurgent email. No texts or receipt confirmations are sent.
        </p>

        <footer class="pom-foot">
          <button type="button" class="btn ghost" :disabled="saving" @click="close">Cancel</button>
          <button type="submit" class="btn primary" :disabled="saving">
            {{ saving ? 'Saving…' : availability === 'unavailable' && cancelScopes.length ? 'Review affected items' : 'Submit planned out' }}
          </button>
        </footer>
      </form>
      <section v-else-if="preflight" class="pom-form pom-review">
        <h4>{{ reviewFinal ? 'Final Planned Out review' : 'Review affected items' }}</h4>
        <p>Nothing has been canceled or sent yet. Selected sessions use nonurgent family emails. A school-session choice also emails the assigned school. That letter does not say the school is closed.</p>
        <p>{{ selectedWhen }} · {{ preflight.items.length }} items</p>
        <ul><li v-for="item in preflight.items" :key="item.key" :class="{ 'pom-err': item.clients?.some(c => !c.recipients?.some(r => r.email)) }">
          <strong>{{ item.date }}<template v-if="selectedAgencyIds.length > 1"> · {{ agencyName(item.agencyId) }}</template> · {{ item.title }}</strong>
          <p>{{ item.kind === 'participation' ? 'Set RSVP to not attending; keep the event' : item.kind === 'school_roster' ? 'Notify assigned school family; no EHR session is created' : 'Cancel this scheduled item; preserve its content' }}</p>
          <p v-for="client in item.clients || []" :key="client.clientId">{{ client.clientName }}: <span v-for="r in client.recipients" :key="r.key">{{ r.name }} — {{ r.email || 'No email on file; follow-up required' }}; </span><strong v-if="!client.recipients?.length">No selected recipient; follow-up required</strong></p>
          <details v-if="item.message"><summary>Family email</summary><strong>{{ item.message.subject }}</strong><p style="white-space:pre-wrap">{{ item.message.text }}</p></details>
          <details v-if="item.note"><summary>Preserved cancellation note</summary><p>{{ item.note }}</p></details>
        </li></ul>
        <section v-if="preflight.unchanged?.length"><h4>Not included</h4><div v-for="item in preflight.unchanged" :key="item.key"><p>{{ item.date }} · {{ item.title }} — {{ item.detail }}</p><label v-if="item.needsTimeReview && !reviewFinal"><input v-model="includeUntimedKeys" type="checkbox" :value="item.key"> I checked that this absence affects this untimed school family; include them.</label></div></section>
        <p v-if="error" class="pom-err" role="alert">{{ error }}</p>
        <label v-if="reviewFinal"><input v-model="confirmedReview" type="checkbox"> I reviewed the affected items, recipients, messages, and missing-contact warnings and approve these cancellations and notifications.</label>
        <footer class="pom-foot"><button type="button" class="btn ghost" :disabled="saving" @click="preflight=null;reviewFinal=false">Back</button><button type="button" class="btn primary" :disabled="saving || (reviewFinal && !confirmedReview)" @click="reviewFinal ? confirmPlannedOut() : reviewPlannedOut()">{{ saving ? 'Saving…' : reviewFinal ? 'Confirm Planned Out and cancel items' : 'Review final Planned Out' }}</button></footer>
      </section>
      <section v-else class="pom-form"><p role="alert">{{ error }}</p><button type="button" class="btn primary" @click="showResume=true">Continue saved cancellations</button><button type="button" @click="emit('created');emit('close')">Close and follow up later</button></section>
      <DayCancellationDialog v-if="showResume" :provider-id="savedCancellation.providerId" :agency-id="Number(selectedAgencyIds[0] || agencyId)" :date="savedCancellation.date" :review-token="savedCancellation.token" @close="showResume=false" @saved="emit('created');emit('close')" />
    </dialog>
  </Teleport>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref } from 'vue';
import api from '../../../services/api';
import { detectLocalTimezone, timezoneLabelFor, zonedDatetimeLocalToIso } from '../../../utils/timezones.js';
const DayCancellationDialog = defineAsyncComponent(() => import('../../schedule/DayCancellationDialog.vue'));
import { formatPlannedOutWhen } from '../../../utils/plannedOuts.js';

const props = defineProps({
  agencyId: { type: [Number, String], required: true },
  userId: { type: [Number,String], default:null }, initialDate: String, timeZone: String,
  agencyOptions: { type: Array, default: () => [] }, initialAgencyIds: Array
});

const emit = defineEmits(['close', 'created']);
const dialog = ref(null);
onMounted(() => {
  if (typeof dialog.value?.showModal === 'function') dialog.value.showModal();
  else dialog.value?.setAttribute('open', '');
});

function close() {
  if (saving.value) return;
  if (savedCancellation.value) emit('created');
  emit('close');
}

const myTimezone = props.timeZone || detectLocalTimezone();
const selectedAgencyIds = ref([...(props.initialAgencyIds ?? props.agencyOptions.map(agency => agency.id))]);
const myTimezoneLabel = timezoneLabelFor(myTimezone);
const agencyName = id => props.agencyOptions.find(agency => agency.id === Number(id))?.label;

const spanType = ref(props.initialDate ? 'all_day' : 'hours');
const startLocal = ref('');
const endLocal = ref('');
const dayDate = ref(props.initialDate || '');
const halfDayPart = ref('am');
const startDate = ref(props.initialDate || '');
const endDateInclusive = ref(props.initialDate || '');
const availability = ref('unavailable');
const emergencies = ref('none');
const emergenciesRedirectName = ref('');
const contactPreference = ref('none');
const details = ref('');
const saving = ref(false), savedCancellation = ref(null), showResume = ref(false);
const error = ref('');
const cancelSchool = ref(true), cancelOffice = ref(true), cancelVirtual = ref(true), cancelOther = ref(true);
const cancelAll = computed({
  get: () => cancelSchool.value && cancelOffice.value && cancelVirtual.value && cancelOther.value,
  set: value => { cancelSchool.value = cancelOffice.value = cancelVirtual.value = cancelOther.value = value; }
});
const cancelScopes = computed(() => ['school', 'office', 'virtual', 'other'].filter(scope => ({ school: cancelSchool.value, office: cancelOffice.value, virtual: cancelVirtual.value, other: cancelOther.value })[scope]));
const preflight = ref(null), pendingBody = ref(null), includeUntimedKeys = ref([]), reviewFinal = ref(false), confirmedReview = ref(false);

const selectedWhen = computed(() => {
  if (spanType.value === 'all_day') {
    return startDate.value ? formatPlannedOutWhen({ all_day: true, start_date: startDate.value, end_date: addOneDay(endDateInclusive.value || startDate.value) }) : '';
  }
  let start = startLocal.value, end = endLocal.value;
  if (spanType.value === 'half_day') {
    if (!dayDate.value) return '';
    start = `${dayDate.value}T${halfDayPart.value === 'am' ? '08:00' : '12:00'}`;
    end = `${dayDate.value}T${halfDayPart.value === 'am' ? '12:00' : '17:00'}`;
  }
  if (!start || !end) return '';
  return formatPlannedOutWhen({ start_at: zonedDatetimeLocalToIso(start, myTimezone), end_at: zonedDatetimeLocalToIso(end, myTimezone) });
});

function toMysqlLocal(local) {
  if (!local) return null;
  const m = String(local).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}:00`;
  const d = new Date(local);
  if (!Number.isFinite(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function addOneDay(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function submit() {
  error.value = '';
  if (props.agencyOptions.length && !selectedAgencyIds.value.length) {
    error.value = 'Choose at least one organization.';
    return;
  }
  saving.value = true;
  try {
    const body = {
      agencyId: Number(selectedAgencyIds.value[0] || props.agencyId),
      ...(props.agencyOptions.length ? { agencyIds: selectedAgencyIds.value } : {}),
      ...(props.userId ? {userId:Number(props.userId)} : {}),
      spanType: spanType.value,
      timeZone: myTimezone,
      availability: availability.value,
      cancelScheduledItems: cancelScopes.value.length > 0,
      cancelScopes: cancelScopes.value,
      emergencies: emergencies.value,
      emergenciesRedirectName: emergencies.value === 'redirect' ? emergenciesRedirectName.value.trim() : undefined,
      contactPreference: contactPreference.value,
      details: details.value.trim() || undefined
    };
    if (spanType.value === 'hours') {
      if (!startLocal.value || !endLocal.value || endLocal.value <= startLocal.value) {
        error.value = 'Choose an end date and time after the start.';
        return;
      }
      body.startAt = toMysqlLocal(startLocal.value);
      body.endAt = toMysqlLocal(endLocal.value);
    } else if (spanType.value === 'half_day') {
      body.startDate = dayDate.value;
      body.halfDayPart = halfDayPart.value;
    } else {
      if (endDateInclusive.value && endDateInclusive.value < startDate.value) {
        error.value = 'The end date must be on or after the start date.';
        return;
      }
      body.startDate = startDate.value;
      body.endDate = addOneDay(endDateInclusive.value || startDate.value);
      body.allDay = true;
    }
    if (body.availability === 'unavailable' && body.cancelScopes.length) {
      const { data } = await api.post('/planned-outs/preview', {...body,includeUntimedKeys:[],finalReview:false}, {skipGlobalLoading:true});
      preflight.value = data.review; pendingBody.value = body; reviewFinal.value = false; confirmedReview.value = false; includeUntimedKeys.value = []; return;
    }
    await savePlannedOut(body);
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to submit planned out';
  } finally {
    saving.value = false;
  }
}

async function savePlannedOut(body) {
  const res = await api.post('/planned-outs', body, { skipGlobalLoading:true });
  preflight.value = null;
  if (res.data?.cancellation && res.data.cancellation.status !== 'completed') { savedCancellation.value=res.data.cancellation;showResume.value=true;error.value=res.data.cancellation.error || 'Planned Out was saved. Open the saved review for cancellation progress.';return; }
  emit('created',res.data?.plannedOut || null); emit('close');
}
async function reviewPlannedOut() {
  saving.value=true;error.value='';
  try { const {data}=await api.post('/planned-outs/preview',{...pendingBody.value,includeUntimedKeys:includeUntimedKeys.value,finalReview:true},{skipGlobalLoading:true});preflight.value=data.review;reviewFinal.value=true;confirmedReview.value=false; }
  catch(e) { error.value=e.response?.data?.error?.message || 'Could not prepare the final review.'; }
  finally {saving.value=false;}
}
async function confirmPlannedOut() {
  if (!confirmedReview.value || !reviewFinal.value || saving.value) return;
  saving.value=true;error.value='';
  try { await savePlannedOut({...pendingBody.value,cancellationReviewToken:preflight.value.token}); }
  catch(e) {error.value=e.response?.data?.error?.message || 'Could not submit Planned Out. Review the saved status before trying again.';}
  finally {saving.value=false;}
}
</script>

<style scoped>
.pom-dialog {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  margin: auto;
  padding: 0;
  border: none;
  border-radius: 16px;
  background: #fff;
  color: inherit;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.25);
  overflow-y: auto;
}
.pom-dialog::backdrop {
  background: rgba(15, 23, 42, 0.45);
}
.pom-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 16px;
  border-bottom: 1px solid #e2e8f0;
}
.pom-head h3 {
  margin: 0;
  font-size: 1.05rem;
  color: var(--ops-primary, #1f6b4a);
}
.pom-x {
  border: none;
  background: transparent;
  font-size: 1.4rem;
  line-height: 1;
  cursor: pointer;
  color: #64748b;
}
.pom-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
}
.pom-span {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 8px 10px;
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 13px;
  font-weight: 600;
}
.pom-span legend {
  padding: 0 4px;
  font-size: 11px;
  font-weight: 800;
  color: #64748b;
}
.pom-row-2, .pom-row-3 {
  display: grid;
  gap: 10px;
}
.pom-row-2 { grid-template-columns: 1fr 1fr; }
.pom-row-3 { grid-template-columns: 1fr 1fr 1fr; }
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
  color: #475569;
}
.field input, .field select, .field textarea {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 8px 10px;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  color: #0f172a;
}
.pom-tz-note {
  margin: -4px 0 0;
  font-size: 11.5px;
  font-weight: 600;
  color: #64748b;
}
.pom-tz-note strong { color: #1f6b4a; }
.pom-err { margin: 0; color: #b91c1c; font-size: 13px; font-weight: 700; }
.pom-info {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1e3a8a;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.45;
}
.pom-info--sub { margin-top: -4px; font-weight: 500; }
.pom-info--foot { margin-top: 4px; font-size: 12px; font-weight: 500; }
.pom-info--foot strong { font-weight: 800; }
.pom-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
.btn {
  border-radius: 999px;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
  border: 1px solid #e2e8f0;
  background: #fff;
}
.btn.primary {
  background: var(--ops-primary, #1f6b4a);
  color: #fff;
  border-color: transparent;
}
.btn.ghost { color: #475569; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
@media (max-width: 640px) {
  .pom-row-2, .pom-row-3 { grid-template-columns: 1fr; }
}
.pom-review{max-height:75dvh;overflow:auto}.pom-review ul{padding-left:20px}.pom-review li{padding:12px 0;border-bottom:1px solid #dce2eb;overflow-wrap:anywhere}
</style>
