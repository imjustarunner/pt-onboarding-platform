<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
import { zonedDatetimeLocalToIso } from '../../utils/timezones.js';

const props = defineProps({
  appointmentId: { type: Number, required: true },
  immediate: Boolean,
  canBookReplacement: Boolean,
  defaultScope: { type: String, default: 'single' }
});
const emit = defineEmits(['reinstated', 'busy', 'book-replacement']);
const review = ref(null);
const scope = ref('single');
const selected = ref([]);
const reason = ref('');
const alternateTime = ref('');
const checkedAlternate = ref(null);
const sendCorrection = ref(false);
const visible = ref(false);
const busy = ref(false);
const error = ref('');
let generation = 0;
const endpoint = computed(() => `/appointments/${props.appointmentId}/reinstatement`);
const chosen = computed(() => (review.value?.appointments || []).filter(row => selected.value.includes(row.id)));
const showCorrection = computed(() => chosen.value.some(row => row.cancellationSent || row.cancellationUncertain));
const choiceChanged = computed(() => !!alternateTime.value && alternateTime.value !== checkedAlternate.value);
const alternateAvailable = computed(() => scope.value === 'single' && review.value?.appointments[0]?.canChooseTime);
const label = computed(() => props.immediate ? 'Undo cancellation' : 'Reinstate appointment');

function dateTime(value, timeZone) {
  if (!value) return '';
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: timeZone || 'America/Denver'
  }).format(date);
}

function setBusy(value) {
  busy.value = value;
  emit('busy', value);
}

async function open() {
  visible.value = true;
  await check('single');
  if (visible.value && review.value?.seriesAvailable && props.defaultScope === 'series') await check('series');
}

async function check(nextScope = scope.value, localTime = '') {
  const run = ++generation;
  const url = endpoint.value;
  let alternateStartAt = null;
  if (localTime) {
    alternateStartAt = zonedDatetimeLocalToIso(localTime, review.value?.appointments[0]?.timeZone);
    if (!alternateStartAt) {
      error.value = 'Choose a valid time in the appointment’s time zone.';
      return;
    }
  }
  scope.value = nextScope;
  alternateTime.value = localTime;
  checkedAlternate.value = null;
  review.value = null;
  selected.value = [];
  sendCorrection.value = false;
  error.value = '';
  setBusy(true);
  try {
    const { data } = await api.post(`${url}/preview`, {
      scope: nextScope, ...(alternateStartAt ? { alternateStartAt } : {})
    }, { skipGlobalLoading: true });
    if (run !== generation) return;
    review.value = { ...data, alternateStartAt };
    checkedAlternate.value = localTime;
    selected.value = data.appointments.filter(row => row.available).map(row => row.id);
  } catch (e) {
    if (run === generation) error.value = e.response?.data?.error?.message || 'Could not check the original appointment. Try again.';
  } finally {
    if (run === generation) setBusy(false);
  }
}

async function restore() {
  if (!review.value || !selected.value.length || busy.value || choiceChanged.value || !reason.value.trim()) return;
  const run = ++generation;
  setBusy(true);
  error.value = '';
  try {
    const { data } = await api.post(endpoint.value, {
      scope: scope.value, appointmentIds: selected.value, reason: reason.value.trim(),
      reviewToken: review.value.reviewToken, sendCorrection: showCorrection.value && sendCorrection.value,
      ...(review.value.alternateStartAt ? { alternateStartAt: review.value.alternateStartAt } : {})
    }, { skipGlobalLoading: true });
    if (run !== generation) return;
    visible.value = false;
    emit('reinstated', data);
  } catch (e) {
    if (run === generation) error.value = e.response?.data?.error?.message || 'Could not reinstate the appointment. Review the current details and try again.';
  } finally {
    if (run === generation) setBusy(false);
  }
}

watch(() => props.appointmentId, () => {
  generation++;
  visible.value = false;
  review.value = null;
  reason.value = '';
  setBusy(false);
});
</script>

<template>
  <div class="reinstatement">
    <button v-if="!visible" type="button" class="btn btn-secondary btn-sm" @click="open">{{ label }}</button>
    <form v-else class="restore-form" aria-label="Review appointment reinstatement" @submit.prevent="restore">
      <strong>{{ label }}</strong>
      <div v-if="review?.seriesAvailable" class="restore-options">
        <label><input type="radio" :checked="scope === 'single'" :disabled="busy" @change="check('single')"> This appointment</label>
        <label><input type="radio" :checked="scope === 'series'" :disabled="busy" @change="check('series')"> Upcoming visits from this cancellation</label>
      </div>
      <p v-if="busy && !review" role="status">Checking appointments and availability…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <ul v-if="review" class="restore-dates">
        <li v-for="row in review.appointments" :key="row.id">
          <label>
            <input v-model="selected" type="checkbox" :value="row.id" :disabled="busy || !row.available">
            {{ dateTime(row.startAt, row.timeZone) }}{{ row.endAt ? ' to ' + dateTime(row.endAt, row.timeZone) : '' }}
            <template v-if="row.roomName"> · {{ row.roomName }}</template>
          </label>
          <span v-if="row.reason" class="restore-reason">{{ row.reason }}</span>
          <button v-if="canBookReplacement && row.canBookReplacement" type="button" class="btn btn-secondary btn-sm"
            :disabled="busy" @click="emit('book-replacement', row.id)">Book a replacement</button>
        </li>
      </ul>
      <div v-if="alternateAvailable" class="restore-options">
        <label>Check a different time ({{ review.appointments[0].timeZone }})
          <input v-model="alternateTime" type="datetime-local" :disabled="busy">
        </label>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="busy || !alternateTime" @click="check('single', alternateTime)">Check time</button>
        <button v-if="alternateTime" type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="check('single')">Use original time</button>
      </div>
      <template v-if="chosen.length">
        <p>The restored visits go back on the schedule. The cancellation remains in history.</p>
        <p v-if="chosen.some(row => row.cancellationUncertain)">A cancellation notice has an uncertain delivery result. Check communications before sending a correction.</p>
        <label v-if="showCorrection"><input v-model="sendCorrection" type="checkbox" :disabled="busy"> Send a reinstatement update for selected visits with a sent or uncertain cancellation notice</label>
        <label>Reason for reinstating<textarea v-model="reason" rows="2" required maxlength="2000" :disabled="busy" /></label>
      </template>
      <div class="restore-options">
        <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="visible = false">Close review</button>
        <button v-if="error" type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="check(scope, alternateTime)">Refresh review</button>
        <button type="submit" class="btn btn-primary btn-sm" :disabled="busy || !chosen.length || !reason.trim() || choiceChanged">
          {{ busy && review ? 'Reinstating…' : chosen.length === 1 ? 'Reinstate appointment' : `Reinstate ${chosen.length} appointments` }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.reinstatement { margin: 12px 0; }
.restore-form { display: grid; gap: 10px; padding: 12px; background: var(--bg-alt, #f8fafc); border: 1px solid #ccd8e5; border-radius: 10px; }
.restore-form p { margin: 0; }
.restore-form textarea { display: block; width: 100%; }
.restore-options { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; }
.restore-dates { display: grid; gap: 8px; list-style: none; padding: 0; margin: 0; max-height: 240px; overflow-y: auto; }
.restore-reason { display: block; margin-left: 20px; }
</style>
