<template>
  <section class="outlign-focus" aria-labelledby="outlign-focus-title">
    <header><div><h2 id="outlign-focus-title"><img src="/assets/outlign/icon.svg" alt="Outlign" width="24" height="24" /> Today’s Focus</h2><p>Choose the work that deserves your attention.</p></div><button type="button" @click="showPicker = !showPicker">{{ showPicker ? 'Close picker' : 'Add tasks to focus' }}</button></header>
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="load">Retry</button></p><p v-if="loading" role="status">Loading your focus…</p>
    <div v-if="showPicker" class="focus-picker"><label>Find your tasks<input v-model="search" type="search" placeholder="Search tasks to add" /></label><div class="focus-picker-results"><button v-for="task in candidates" :key="task.id" type="button" :disabled="busy" @click="add(task)"><span>{{ task.title }}</span><span>Add to focus</span></button><p v-if="!candidates.length">No matching open tasks in this agency.</p></div></div>
    <button v-if="items.some(t => !isDone(t))" type="button" :disabled="busy || loading" @click="startFocus">{{ busy ? 'Preparing…' : 'Start 25-minute focus session' }}</button>
    <ul v-if="items.length"><li v-for="task in items" :key="task.id"><button class="focus-item" type="button" @click="$emit('open', task)"><span :class="{ done: isDone(task) }">{{ task.title }}</span><small>{{ isDone(task) ? 'Completed' : 'Open task' }}</small></button><button type="button" :disabled="busy" :aria-label="`Remove ${task.title} from focus`" @click="remove(task)">Remove</button></li></ul>
    <p v-else-if="!loading && !error" class="focus-empty">Your focus starts with you. Add an existing task to build today’s list.</p>
    <p class="focus-hint">Focus references your original tasks. Open an item to work on it; removing it here only changes your focus list.</p>
  </section>
</template>
<script setup>
import { computed, onUnmounted, ref, watch } from 'vue';
import api from '../../services/api';
import { useAuthStore } from '../../store/auth';
import { buildScheduleWritePayload } from '../../utils/scheduleEventInstants.js';
import { isoToZonedDatetimeLocal } from '../../utils/timezones.js';
const props = defineProps({ agencyId: [Number,String] });
const emit = defineEmits(['open', 'start-focus']);
const auth = useAuthStore();
let pendingBlock = null;
const items = ref([]), available = ref([]), search = ref(''), showPicker = ref(false), loading = ref(false), busy = ref(false), error = ref('');
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const focusDay = ref(localDay());
const isDone = t => ['completed','overridden'].includes(t.status);
const candidates = computed(() => available.value.filter(t => !isDone(t) && !items.value.some(i => Number(i.id) === Number(t.id)) && String(t.title || '').toLowerCase().includes(search.value.toLowerCase())).slice(0,40));
let version = 0;
async function load() {
  const current = ++version, agencyId = props.agencyId;
  focusDay.value = localDay(); items.value = []; available.value = []; error.value = '';
  if (!agencyId) return;
  loading.value = true;
  try {
    const [focus, options] = await Promise.all([api.get('/me/task-focus', { params: { day: focusDay.value, agencyId }, skipGlobalLoading: true }), api.get('/task-projects/options', { params: { agencyId }, skipGlobalLoading: true })]);
    if (current !== version) return;
    items.value = Array.isArray(focus.data) ? focus.data : []; available.value = options.data.tasks || [];
  } catch (e) { if (current === version) error.value = e.response?.data?.error?.message || 'Could not load your focus.'; }
  finally { if (current === version) loading.value = false; }
}
async function add(task) {
  busy.value = true; error.value = ''; const current = version;
  try { await api.put(`/me/task-focus/${task.id}`, { day: focusDay.value, agencyId: props.agencyId }, { skipGlobalLoading: true }); if (current === version) items.value.push(task); }
  catch (e) { if (current === version) error.value = e.response?.data?.error?.message || 'Could not add this task.'; } finally { busy.value = false; }
}
async function remove(task) {
  busy.value = true; error.value = ''; const current = version;
  try { await api.delete(`/me/task-focus/${task.id}`, { params: { day: focusDay.value, agencyId: props.agencyId }, skipGlobalLoading: true }); if (current === version) items.value = items.value.filter(t => Number(t.id) !== Number(task.id)); }
  catch { if (current === version) error.value = 'Could not remove this focus item.'; } finally { busy.value = false; }
}
async function startFocus() {
  if (busy.value || !items.value.some(t => !isDone(t))) return;
  busy.value = true; error.value = '';
  const current = version, agencyId = Number(props.agencyId), focusTasks = items.value.filter(t => !isDone(t));
  let block = pendingBlock;
  try {
    if (!block) {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Denver';
      const now = new Date(), end = new Date(now.getTime() + 25 * 60000);
      const { data } = await api.post(`/users/${auth.user.id}/schedule-events`, {
        agencyId, kind: 'SCHEDULE_HOLD', title: 'Outlign Focus', allDay: false,
        ...buildScheduleWritePayload({ startAt: isoToZonedDatetimeLocal(now.toISOString(), timeZone), endAt: isoToZonedDatetimeLocal(end.toISOString(), timeZone), timeZone }),
        reasonCode: 'FOCUS_TIME', focusSessionEnabled: true, isPrivate: true, allowLocalOnly: true
      }, { skipGlobalLoading: true });
      block = data?.event || data;
      if (!block?.id) { pendingBlock = null; throw new Error('No schedule block returned.'); }
      if (current === version) pendingBlock = block;
    }
    // Existing block assignments are idempotent. Retain the block when a retry is needed.
    for (const task of focusTasks) await api.post(`/schedule-block-assignments/${block.id}`, { assignableType: 'task', assignableId: task.id }, { skipGlobalLoading: true });
    if (current === version) { emit('start-focus', { ...block, focus_session_enabled: true }); pendingBlock = null; }
  } catch (e) { if (current === version) error.value = e.response?.data?.error?.message || (pendingBlock ? 'Your focus block is saved on your schedule. Retry to finish adding tasks.' : 'Could not start your focus session.'); }
  finally { busy.value = false; }
}
function onWindowFocus() { if (!busy.value) load(); }
watch(() => props.agencyId, () => { pendingBlock = null; load(); }, { immediate: true });
window.addEventListener('focus', onWindowFocus);
onUnmounted(() => { ++version; window.removeEventListener('focus', onWindowFocus); });
defineExpose({ load });
</script>
<style scoped>
.outlign-focus{border:1px solid var(--app-line,var(--border-color,#d6ded8));border-radius:14px;padding:20px;margin-bottom:18px;background:color-mix(in srgb,#6fa389 9%,var(--app-surface,var(--bg-primary,#fff)));color:var(--app-ink,var(--text-primary,#203b37))}header{display:flex;align-items:center;justify-content:space-between;gap:12px}h2{margin:0;font-size:1.15rem}p{font-size:.9rem;line-height:1.5}header p{margin:5px 0 0;color:var(--app-muted,var(--text-secondary,#526a63))}button{font:inherit;font-size:.9rem;border:1px solid var(--app-line,var(--border-color,#d6ded8));border-radius:8px;padding:8px 12px;background:var(--app-surface,var(--bg-primary,#fff));color:inherit;cursor:pointer}.focus-empty{padding:12px 0}.focus-hint{font-size:.8rem;color:var(--app-muted,var(--text-secondary,#526a63));margin-bottom:0}ul{padding:0;list-style:none}li{display:flex;gap:12px;align-items:center;border-bottom:1px solid var(--app-line,var(--border-color,#d6ded8));padding:8px 0}.focus-item{flex:1;text-align:left;border:0;background:transparent;overflow-wrap:anywhere}.focus-item small{display:block;font-size:.8rem;margin-top:4px}.done{text-decoration:line-through}.focus-picker{padding:16px 0}.focus-picker label{font-size:.9rem;display:block}.focus-picker input{display:block;box-sizing:border-box;width:100%;padding:10px;border:1px solid var(--app-line,var(--border-color,#d6ded8));border-radius:8px;margin:8px 0;font:inherit;background:var(--app-surface,var(--bg-primary,#fff));color:inherit}.focus-picker-results{max-height:260px;overflow:auto}.focus-picker-results button{display:flex;justify-content:space-between;gap:20px;width:100%;text-align:left;margin:5px 0}.focus-picker-results button span:first-child{flex:1}.outlign-focus :focus-visible{outline:3px solid #1f6b5a;outline-offset:2px}@media(max-width:600px){header{align-items:flex-start;flex-direction:column}}
h2 img { vertical-align: middle; margin-inline-end: 4px; }
</style>
