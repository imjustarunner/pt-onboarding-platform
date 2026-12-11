<template>
  <div class="session-reschedule" :aria-busy="busy">
    <p v-if="loading" role="status">Loading session…</p>
    <template v-if="info">
      <p>Choose the new time in <strong>{{ info.timeZone }}</strong>.</p>
      <label>New start<input v-model="start" type="datetime-local" :disabled="busy || saved" /></label>
      <label>New end<input v-model="end" type="datetime-local" :disabled="busy || saved" /></label>
      <label v-if="info.hasSeries">Apply this move to
        <select v-model="scope" :disabled="busy || saved">
          <option value="" disabled>Choose which sessions to move</option>
          <option value="single">Just this session — make it one time</option>
          <option v-if="info.canMoveSeries" value="future">This and all future sessions</option>
        </select>
      </label>
      <p v-if="scope === 'single' && info.hasSeries">The other recurring sessions keep their usual times.</p>
      <p v-if="scope === 'future' && roomRequired">The selected room must be assigned to the provider and cover every occurrence you move.</p>
      <p v-if="checking" role="status">{{ roomRequired ? 'Checking the new time and rooms…' : 'Checking the new time…' }}</p>
      <template v-if="checked && roomRequired">
        <p v-if="roomWindowLabel">Offices are reserved on the hour. Your room will be held {{ roomWindowLabel }}, including time around the session.</p>
        <template v-if="checked.rooms.length">
          <label>Office room
            <select v-model.number="roomId" :disabled="busy || saved">
              <option v-for="room in checked.rooms" :key="room.id" :value="room.id">{{ room.label }}{{ room.extensionWindow ? ' · add one hour' : '' }}</option>
            </select>
          </label>
          <p v-if="extensionLabel">This room is assigned at the start of the session. Moving will also reserve {{ extensionLabel }} in the same room.</p>
          <p v-else>The selected room is assigned to the provider for this time.<template v-if="scope === 'future'"> We’ll check the assignment for each following date when you save.</template></p>
        </template>
        <div v-else role="status">
          <strong>No assigned room covers the full room window.</strong>
          <p>An assigned room can be used if it covers the window, or if its next hour is open and can be added for this session. Choose another time or arrange the remaining room time.</p>
          <button type="button" :disabled="busy || checking || saved" @click="check">Check assigned rooms again</button>
        </div>
      </template>
      <fieldset v-if="!saved && !checked?.isPast" :disabled="busy" class="move-notice">
        <legend>Notify the family</legend>
        <label>When<select v-model="noticeTiming">
          <option value="default">Use the practice’s notification delay</option>
          <option value="now">Queue immediately</option><option value="none">Do not send a move notice</option>
        </select></label>
        <label v-if="noticeTiming !== 'none'">Delivery<select v-model="noticeChannel">
          <option value="default">Practice and recipient preferences</option>
          <option value="email">Email</option><option value="sms">Text</option><option value="both">Email and text</option>
        </select></label>
        <small v-if="noticeTiming !== 'none'">Each channel requires an eligible recipient and enabled delivery.</small>
      </fieldset>
      <div v-if="checked?.conflicts?.length" class="move-overlap" role="alert">
        <strong>This time overlaps {{ checked.conflicts.some(c => c.reason === 'a client appointment') ? 'another appointment on this calendar' : 'an existing commitment' }}.</strong>
        <ul><li v-for="conflict in checked.conflicts" :key="conflict.key">{{ conflict.date }} · {{ conflict.reason }}</li></ul>
        <p>Resolve the overlap on your calendar after moving this session.</p>
        <label v-if="checked.conflicts.every(c => c.allowOverlap)"><input v-model="overlapConfirmed" type="checkbox" /> I reviewed the overlap. Move this session anyway.</label>
        <p v-else>This commitment must be resolved before moving.</p>
      </div>
      <p v-if="checked?.isPast" role="status">Past session correction. No room reservation or family notification is needed.</p>
      <p v-if="result" role="status">{{ result.pendingApproval ? 'Room request submitted. The original session stays in place until approval.' : scope === 'future' ? 'Sessions moved.' : 'Session moved.' }}</p>
      <button v-else type="button" :disabled="busy || checking || !checked || !scope || (roomRequired && !roomId) || uncertain || overlapBlocked" @click="save">
        {{ busy ? 'Saving…' : extensionLabel ? 'Reserve extra hour and move' : 'Move session' }}
      </button>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="error && !busy && !uncertain && !saved" type="button" @click="info ? check() : load()">Retry check</button>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import api from '../../services/api.js';
import { toZonedDatetimeLocalValue, wallDatetimeLocalToSummaryIso } from '../../utils/scheduleEventInstants.js';

const props = defineProps({ appointmentId: { type: Number, required: true }, initialStart: { type: String, default: '' }, initialEnd: { type: String, default: '' }, initialTimeZone: { type: String, default: '' } });
const emit = defineEmits(['saved', 'busy']);
const info = ref(null), start = ref(''), end = ref(''), scope = ref(''), roomId = ref(null);
const loading = ref(false), checking = ref(false), busy = ref(false), error = ref(''), checked = ref(null), result = ref(null), uncertain = ref(false);
const noticeTiming = ref('default'), noticeChannel = ref('default');
const overlapConfirmed = ref(false);
const roomRequired = computed(() => checked.value?.requiresOfficeRoom ?? info.value?.requiresOfficeRoom);
const overlapBlocked = computed(() => checked.value?.conflicts?.length && (!overlapConfirmed.value || checked.value.conflicts.some(c => !c.allowOverlap)));
const saved = computed(() => !!result.value);
const selectedRoom = computed(() => checked.value?.rooms?.find(room => room.id === roomId.value));
function formatRoomWindow(window) {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: info.value.timeZone, hour: 'numeric', minute: '2-digit' });
  return `${format.format(new Date(window.startAt))} to ${format.format(new Date(window.endAt))}`;
}
const extensionLabel = computed(() => selectedRoom.value?.extensionWindow ? formatRoomWindow(selectedRoom.value.extensionWindow) : '');
const roomWindowLabel = computed(() => {
  const window = selectedRoom.value?.roomWindow || checked.value?.roomWindow;
  if (!window || !checked.value || window.startAt.slice(0,19).replace('T',' ') === checked.value.startAt
    && window.endAt.slice(0,19).replace('T',' ') === checked.value.endAt) return '';
  return formatRoomWindow(window);
});
let version = 0;
const initialValue = (wall, instant, zone) => wall
  ? props.initialTimeZone ? toZonedDatetimeLocalValue(wallDatetimeLocalToSummaryIso(wall, props.initialTimeZone), zone) : wall.slice(0, 16)
  : toZonedDatetimeLocalValue(instant, zone);
const payload = () => ({ startAt: `${start.value}:00`, endAt: `${end.value}:00`, ...(scope.value === 'future' ? {scope:'future'} : {}) });

async function load() {
  const request = ++version;
  info.value = null; checked.value = null; result.value = null; uncertain.value = false; error.value = ''; loading.value = true;
  try {
    const { data } = await api.get(`/appointments/${props.appointmentId}/reschedule`, { skipGlobalLoading: true });
    if (request !== version) return;
    start.value = initialValue(props.initialStart, data.startAt, data.timeZone);
    end.value = initialValue(props.initialEnd, data.endAt, data.timeZone);
    noticeTiming.value = 'default'; noticeChannel.value = 'default';
    scope.value = data.hasSeries ? '' : 'single';
    await nextTick();
    if (request !== version) return;
    info.value = data;
    await check();
  } catch (e) { if (request === version) error.value = e.response?.data?.error?.message || 'Could not load this session.'; }
  finally { if (request === version) loading.value = false; }
}

async function check() {
  const request = ++version;
  checked.value = null; roomId.value = null; error.value = ''; overlapConfirmed.value = false;
  if (!info.value || !start.value || !end.value || saved.value) { checking.value = false; return; }
  checking.value = true;
  try {
    const { data } = await api.post(`/appointments/${props.appointmentId}/reschedule/options`, payload(), { skipGlobalLoading: true });
    if (request !== version) return;
    checked.value = data; roomId.value = data.selectedRoomId;
  } catch (e) { if (request === version) error.value = e.response?.data?.error?.message || 'Could not check the new time.'; }
  finally { if (request === version) { checking.value = false; loading.value = false; } }
}

watch(start, (value, old) => {
  if (!info.value || !old || !value || saved.value) return;
  const duration = new Date(`${end.value}Z`) - new Date(`${old}Z`);
  if (duration > 0) end.value = new Date(+new Date(`${value}Z`) + duration).toISOString().slice(0, 16);
});
watch([start, end, scope], () => { if (info.value && !busy.value && !saved.value) void check(); }, { flush: 'post' });
watch(() => props.appointmentId, load, { immediate: true });

async function save() {
  if (busy.value || checking.value || !checked.value || !scope.value || (roomRequired.value && !roomId.value)
      || uncertain.value || saved.value || overlapBlocked.value) return;
  busy.value = true; emit('busy', true); error.value = '';
  try {
    const { data } = await api.post(`/appointments/${props.appointmentId}/reschedule`, { ...payload(), scope: scope.value, roomId: roomId.value,
      ...(selectedRoom.value?.extensionWindow && { allowRoomExtension: true }),
      acknowledgedTimeConflicts: overlapConfirmed.value ? checked.value.conflicts.map(c => c.key) : [],
      noticeChoice: { timing: checked.value.isPast ? 'none' : noticeTiming.value, channel: noticeChannel.value },
      expectedStartAt: info.value.startAt, expectedEndAt: info.value.endAt }, { skipGlobalLoading: true });
    result.value = data; emit('saved', { ...data, rescheduled: true });
  } catch (e) {
    if (e.response?.data?.error?.code === 'REVIEW_MOVE_OVERLAP') { checked.value = { ...checked.value, conflicts:e.response.data.error.conflicts }; overlapConfirmed.value = false; }
    uncertain.value = !e.response || Number(e.response.status) >= 500 || !!e.response?.data?.movedEventIds?.length;
    error.value = e.response?.data?.movedEventIds?.length ? e.response.data.error.message : uncertain.value ? 'The move may have saved. Refresh the schedule before trying again.' : e.response?.data?.error?.message || 'Could not move this session.';
  } finally { busy.value = false; emit('busy', false); }
}
</script>

<style scoped>
.session-reschedule { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.session-reschedule p { margin: 0; }
.move-overlap { border:2px solid #b45309; padding:12px; border-radius:8px; background:#fffbeb; color:#78350f; }
.move-overlap input { width:auto; }
.move-notice { display:grid;gap:8px;min-width:0;border:1px solid #cbd8e5;border-radius:10px;padding:12px; }
label { display: grid; gap: 6px; font-weight: 600; }
input, select { box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; padding: 10px; border: 1px solid #aebdce; border-radius: 8px; font: inherit; background: white; color: #172b45; }
button { box-sizing: border-box; max-width: 100%; min-width: 0; padding: 10px 16px; border: 0; border-radius: 8px; background: #0e766e; color: white; font: inherit; cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
[role="alert"] { color: #b42318; }
</style>
