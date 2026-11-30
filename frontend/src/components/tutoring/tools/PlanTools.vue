<template>
  <section class="plan-activities" aria-label="Goal teaching activities">
    <header class="pa-heading">
      <div><p class="pa-eyebrow">PREPARE TO TEACH</p><h4>Teaching activities <span>{{ draft.length }}</span></h4><p class="pa-intro">Choose the tools and teaching approach for each lesson.</p></div>
      <button ref="addButton" class="pa-button pa-add" type="button" :disabled="busy || disabled || conflict" @click="openPicker"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>Add activity</button>
    </header>
    <div v-if="!draft.length" class="pa-empty">
      <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="7" y="11" width="34" height="29" rx="7" /><path d="M7 20h34M16 7v8M32 7v8M18 29h12M24 24v10" /></svg>
      <div><strong>A clear next step starts here.</strong><p>Add a tool to support this goal, then choose when and how to use it.</p></div>
    </div>
    <div v-else class="pa-schedule">
      <section v-for="group in groups" :key="group.day" class="pa-day" :aria-label="activityDayLabel(group.day)">
        <h5><span class="pa-date-dot" />{{ activityDayLabel(group.day) }}<small>{{ group.entries.length }} {{ group.entries.length === 1 ? 'activity' : 'activities' }}</small></h5>
        <ol>
          <li v-for="(row, position) in group.entries" :key="[row.activity.day, row.activity.toolId, row.activity.mode].join('/')" class="pa-activity">
            <div class="pa-activity-main">
              <div class="pa-thumbnail"><ToolIllustration :id="row.activity.toolId" /></div>
              <div class="pa-activity-copy"><strong>{{ toolName(row.activity.toolId) }}</strong><div class="pa-meta"><span class="pa-mode" :class="'mode-' + row.activity.mode">{{ modes[row.activity.mode] }}</span><span>{{ activityGradeLabel(row.activity.instructionalGrade) }}</span></div></div>
              <div class="pa-row-actions">
                <button class="pa-icon-button" type="button" :disabled="busy || disabled || conflict || position === 0" :aria-label="'Move ' + toolName(row.activity.toolId) + ' earlier in this lesson'" title="Move earlier in this lesson" @click="move(row.index, -1)">↑</button>
                <button class="pa-icon-button" type="button" :disabled="busy || disabled || conflict || position === group.entries.length - 1" :aria-label="'Move ' + toolName(row.activity.toolId) + ' later in this lesson'" title="Move later in this lesson" @click="move(row.index, 1)">↓</button>
                <button class="pa-text-button" type="button" :disabled="busy || disabled || conflict" :aria-expanded="editingIndex === row.index" :aria-label="'Edit ' + toolName(row.activity.toolId) + ' activity'" @click="edit(row.index)">Edit</button>
                <button class="pa-icon-button pa-remove" type="button" :disabled="busy || disabled || conflict" :aria-label="'Remove ' + toolName(row.activity.toolId) + ' activity'" title="Remove this activity" @click="remove(row.index)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg></button>
              </div>
            </div>
            <form v-if="editingIndex === row.index" class="pa-inline-edit" @submit.prevent="applyEdit">
              <label>Lesson date<input v-model="editing.day" type="date" required :disabled="busy" /></label>
              <label>Teaching approach<select v-model="editing.mode" :disabled="busy"><option v-for="(label, key) in modes" :key="key" :value="key">{{ label }}</option></select></label>
              <label>Instructional grade<select v-model="editing.instructionalGrade" :disabled="busy"><option value="">All grades</option><option v-for="n in 13" :key="n" :value="n - 1">{{ n === 1 ? 'Kindergarten' : `Grade ${n - 1}` }}</option></select></label>
              <div class="pa-edit-actions"><button class="pa-button" type="submit" :disabled="busy || conflict">Apply changes</button><button class="pa-text-button" type="button" @click="editingIndex = null">Cancel</button></div>
            </form>
          </li>
        </ol>
      </section>
    </div>
    <div v-if="conflict" class="pa-conflict" role="alert">
      <strong>These activities changed elsewhere.</strong><p>Your edits are still here. Review the latest saved activities before making another change.</p>
      <button v-if="needsReload" class="pa-button" type="button" :disabled="busy" @click="emit('reload-request')">Refresh plan</button>
      <button v-else class="pa-button" type="button" :disabled="busy" @click="discard">Discard my edits and reload</button>
    </div>
    <p v-if="error" class="pa-error" role="alert">{{ error }}</p>
    <footer class="pa-footer">
      <div class="pa-save-state" aria-live="polite"><span class="pa-state-dot" :class="{ unsaved: dirty }" /><span>{{ busy ? 'Saving activities…' : dirty ? 'Unsaved activity changes' : savedMessage || (draft.length ? 'Activities saved to this goal' : 'No activities planned yet') }}</span></div>
      <div class="pa-footer-actions"><button v-if="dirty && !conflict" class="pa-text-button" type="button" :disabled="busy" @click="discard">Discard edits</button><button class="pa-button pa-primary" type="button" :disabled="busy || disabled || !dirty || conflict" @click="save">{{ busy ? 'Saving…' : 'Save activities' }}</button></div>
    </footer>
    <p class="pa-note">Saved activities appear in the session’s learning-plan tools. The tutor chooses when to add each one to the whiteboard.</p>
    <Teleport to="body">
      <dialog ref="pickerDialog" class="pa-picker-dialog" aria-label="Plan a teaching activity" @close="onPickerClosed" @cancel.prevent="closePicker" @keydown.tab="keepDialogFocus">
        <template v-if="pickerOpen">
          <header class="pa-drawer-header"><div><p class="pa-eyebrow">TEACHING TOOL LIBRARY</p><h3 ref="pickerHeading" tabindex="-1">Plan an activity</h3><p>{{ goal.title }}</p></div><button class="pa-icon-button" type="button" aria-label="Close activity library" @click="closePicker"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg></button></header>
          <div class="pa-drawer-body">
            <div class="pa-activity-setup"><label>Lesson date<input v-model="day" type="date" :disabled="busy" required /></label><label>Teaching approach<select v-model="mode" :disabled="busy" @change="modeTouched = true"><option v-for="(label, key) in modes" :key="key" :value="key">{{ label }}</option></select></label></div>
            <p v-if="lastRating" class="pa-mode-hint">Suggested from the latest tutor rating: <strong>{{ lastRating.replaceAll('_', ' ') }}</strong>. Choose the approach that fits this lesson.</p>
            <p v-if="addedMessage" class="pa-added-message" role="status">{{ addedMessage }}</p><p v-if="error" class="pa-error" role="alert">{{ error }}</p>
            <ToolPicker preference-key="learning-plan-tools" :grade="instructionalGrade" :skill="goal.skill_label || goal.title" action-label="Plan tool" :disabled="!day || busy || disabled || conflict" @grade="instructionalGrade = $event" @choose="append" />
          </div>
          <footer class="pa-drawer-footer"><p>{{ draft.length }} {{ draft.length === 1 ? 'activity' : 'activities' }} in this goal’s plan</p><button class="pa-button pa-primary" type="button" @click="closePicker">Done choosing</button></footer>
        </template>
      </dialog>
    </Teleport>
  </section>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import ToolPicker from './ToolPicker.vue';
import { keepDialogFocus } from '../../../utils/keepDialogFocus.js';
import ToolIllustration from './ToolIllustration.vue';
import { tools, modes } from '../../../config/teachingTools/catalog.js';
import { plannedActivities, suggestedMode } from '../../../config/teachingTools/planning.js';
import { activityDayLabel, activityGradeLabel, groupPlanActivities, latestGoalTutorRating } from '../../../config/teachingTools/planActivityView.js';
const props = defineProps({ goal: { type: Object, required: true }, grade: [String, Number], evidence: Array, persist: { type: Function, required: true }, disabled: Boolean });
const emit = defineEmits(['dirty-change', 'reload-request']);
const clone = value => JSON.parse(JSON.stringify(value));
const serialize = value => JSON.stringify(value);
const draft = ref([]), savedBase = ref([]), baseRevision = ref(0), currentGoalId = ref(null);
const error = ref(''), busy = ref(false), conflict = ref(false), needsReload = ref(false), savedMessage = ref('');
const pickerDialog = ref(null), pickerHeading = ref(null), pickerOpen = ref(false), addButton = ref(null), addedMessage = ref('');
const editingIndex = ref(null), editing = ref({});
const instructionalGrade = ref(''), mode = ref('demonstrate'), modeTouched = ref(false);
const now = new Date();
const day = ref([now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-'));
const pendingEdit = computed(() => {
  if (editingIndex.value === null || !draft.value[editingIndex.value]) return false;
  const edited = { ...editing.value }; if (edited.instructionalGrade === '') delete edited.instructionalGrade;
  return serialize(edited) !== serialize(draft.value[editingIndex.value]);
});
const dirty = computed(() => serialize(savedBase.value) !== serialize(draft.value) || pendingEdit.value);
const groups = computed(() => groupPlanActivities(draft.value));
const lastRating = computed(() => latestGoalTutorRating(props.evidence, props.goal.id));
const incoming = computed(() => props.goal.metadata_json?.teachingActivities || []);
const incomingRevision = computed(() => props.goal.metadata_json?.teachingRevision || 0);
const toolName = id => tools.find(tool => tool.id === id)?.title || 'Unavailable teaching tool';
watch(() => props.grade, value => { instructionalGrade.value = value ?? ''; }, { immediate: true });
watch(lastRating, value => { if (!modeTouched.value) mode.value = suggestedMode(value); }, { immediate: true });
watch([() => props.goal.id, () => serialize(incoming.value), incomingRevision], ([id]) => {
  if (currentGoalId.value !== id) {
    currentGoalId.value = id;
    savedBase.value = clone(incoming.value); draft.value = clone(incoming.value); baseRevision.value = incomingRevision.value;
    conflict.value = false; needsReload.value = false; editingIndex.value = null; error.value = ''; savedMessage.value = ''; modeTouched.value = false;
    mode.value = suggestedMode(lastRating.value);
    return;
  }
  if (serialize(incoming.value) === serialize(savedBase.value) && incomingRevision.value === baseRevision.value) return;
  needsReload.value = false;
  if (busy.value && serialize(incoming.value) === serialize(draft.value)) {
    savedBase.value = clone(incoming.value); baseRevision.value = incomingRevision.value; conflict.value = false;
  } else if (dirty.value) {
    conflict.value = true;
  } else {
    savedBase.value = clone(incoming.value); draft.value = clone(incoming.value); baseRevision.value = incomingRevision.value; conflict.value = false;
  }
}, { immediate: true, flush: 'sync' });
watch(dirty, value => emit('dirty-change', value), { immediate: true });
async function openPicker() {
  addedMessage.value = ''; error.value = ''; pickerOpen.value = true; await nextTick();
  if (pickerDialog.value?.showModal) pickerDialog.value.showModal(); else pickerDialog.value?.setAttribute('open', '');
  pickerHeading.value?.focus();
}
function onPickerClosed() {
  if (pickerDialog.value?.open || !pickerOpen.value) return;
  pickerOpen.value = false;
  void nextTick(() => addButton.value?.focus());
}
function closePicker() {
  if (pickerDialog.value?.close) pickerDialog.value.close(); else pickerDialog.value?.removeAttribute('open');
  onPickerClosed();
}
function commitDraft(entries) {
  if (busy.value || props.disabled || conflict.value) return false;
  try { draft.value = plannedActivities(entries); error.value = ''; savedMessage.value = ''; return true; }
  catch (cause) { error.value = cause.message; return false; }
}
function append(toolId) {
  const entry = { day: day.value, mode: mode.value, toolId, ...(instructionalGrade.value !== '' ? { instructionalGrade: instructionalGrade.value } : {}) };
  if (commitDraft([...draft.value, entry])) { addedMessage.value = `${toolName(toolId)} added for ${activityDayLabel(day.value)}. Save activities when you are ready.`; editingIndex.value = null; }
}
function remove(index) { if (commitDraft(draft.value.filter((_, i) => i !== index))) editingIndex.value = null; }
function move(index, offset) {
  const sameDay = draft.value.map((entry, i) => ({ entry, i })).filter(row => row.entry.day === draft.value[index]?.day).map(row => row.i);
  const target = sameDay[sameDay.indexOf(index) + offset];
  if (target === undefined) return;
  const next = clone(draft.value); [next[index], next[target]] = [next[target], next[index]];
  if (commitDraft(next)) editingIndex.value = null;
}
function edit(index) { editingIndex.value = editingIndex.value === index ? null : index; editing.value = { ...draft.value[index], instructionalGrade: draft.value[index].instructionalGrade ?? '' }; error.value = ''; }
function applyEdit() {
  if (editingIndex.value === null) return;
  const entry = { ...editing.value }; if (entry.instructionalGrade === '') delete entry.instructionalGrade;
  if (commitDraft(draft.value.map((activity, index) => index === editingIndex.value ? entry : activity))) { editingIndex.value = null; return true; }
  return false;
}
function discard() {
  const source = conflict.value ? incoming.value : savedBase.value;
  draft.value = clone(source); savedBase.value = clone(source); baseRevision.value = incomingRevision.value;
  conflict.value = false; needsReload.value = false; editingIndex.value = null; error.value = ''; savedMessage.value = '';
}
async function save() {
  if (!dirty.value || busy.value || props.disabled || conflict.value) return;
  if (pendingEdit.value && !applyEdit()) return;
  if (!dirty.value) return;
  // Never let a newer live prop supply a newer revision for an old local draft.
  if (incomingRevision.value !== baseRevision.value) { conflict.value = true; return; }
  busy.value = true; error.value = ''; editingIndex.value = null;
  try {
    const submitted = plannedActivities(clone(draft.value));
    const result = await props.persist(props.goal, submitted);
    const canonical = Array.isArray(result?.activities) ? result.activities : submitted;
    if (conflict.value && serialize(incoming.value) !== serialize(canonical)) {
      savedMessage.value = 'Saved; newer activities are available';
      return;
    }
    savedBase.value = clone(canonical); draft.value = clone(canonical); baseRevision.value = incomingRevision.value;
    conflict.value = false; savedMessage.value = 'Activities saved';
  } catch (cause) {
    error.value = cause.response?.data?.error?.message || cause.message || 'Activities could not be saved. Try again.';
    if (cause.response?.status === 409) { conflict.value = true; needsReload.value = true; }
  } finally { busy.value = false; }
}
defineExpose({ dirty, busy, discard });
</script>
<style scoped>
.plan-activities,.pa-picker-dialog{--pa-ink:#203d35;--pa-muted:#64766d;--pa-line:#dce5dc;--pa-green:#2c6854;--pa-soft:#edf4eb;color:var(--pa-ink);font-family:inherit}
.plan-activities{padding:20px;border:1px solid var(--pa-line);border-radius:18px;background:#fbfcf8;min-width:0}
.pa-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;margin-bottom:18px}.pa-eyebrow{font-size:10px;letter-spacing:.13em;font-weight:800;color:#668066;margin:0 0 7px}.pa-heading h4{font-size:17px;line-height:1.3;margin:0;display:flex;gap:9px;align-items:center;font-weight:750}.pa-heading h4>span{display:inline-flex;min-width:23px;height:23px;border-radius:50%;align-items:center;justify-content:center;background:#e7eee2;color:#506547;font-size:12px;padding:2px}
.pa-intro,.pa-empty p,.pa-note{font-size:12px;line-height:1.6;color:var(--pa-muted);margin:7px 0 0}
.pa-button,.pa-text-button,.pa-icon-button{font:inherit;cursor:pointer;line-height:1.3;transition:background .15s,color .15s;border-radius:8px;box-shadow:none}.pa-button{border:1px solid #ccd9cc;background:white;padding:9px 13px;color:var(--pa-ink);font-size:12px;font-weight:700;white-space:nowrap}.pa-button:hover:not(:disabled){background:#edf4eb;border-color:#9aaf98}.pa-button.pa-primary{color:white;background:var(--pa-green);border-color:var(--pa-green)}.pa-button.pa-primary:hover:not(:disabled){background:#20513f}.pa-add{display:inline-flex;gap:6px;align-items:center;background:#f1f6ed}.pa-add svg,.pa-icon-button svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round}.pa-text-button{border:0;background:transparent;color:var(--pa-green);font-size:12px;font-weight:700;padding:7px}.pa-icon-button{width:29px;height:29px;display:inline-flex;align-items:center;justify-content:center;padding:4px;border:1px solid transparent;background:transparent;font-size:17px;color:#607567}.pa-text-button:hover:not(:disabled),.pa-icon-button:hover:not(:disabled){background:#e7eee4}.pa-remove:hover:not(:disabled){background:#f9e9e4;color:#a44630}.pa-button:disabled,.pa-icon-button:disabled,.pa-text-button:disabled{opacity:.4;cursor:default}
.plan-activities button:focus-visible,.pa-picker-dialog button:focus-visible,.plan-activities input:focus-visible,.plan-activities select:focus-visible,.pa-picker-dialog input:focus-visible,.pa-picker-dialog select:focus-visible{outline:3px solid #adc9ac;outline-offset:2px}
.pa-empty{display:flex;align-items:center;gap:16px;padding:22px;border:1px dashed #cbd9c5;border-radius:12px;background:#f5f8ef}.pa-empty>svg{width:45px;height:45px;flex:0 0 45px;stroke:#86a178;stroke-width:1.5;fill:none;stroke-linecap:round}.pa-empty strong{font-size:13px;font-weight:700}.pa-empty p{max-width:410px;margin:5px 0 0}
.pa-day+.pa-day{margin-top:20px}.pa-day h5{font-size:11px;text-transform:uppercase;letter-spacing:.06em;margin:0 0 9px;display:flex;align-items:center;gap:7px;font-weight:750;color:#526a57}.pa-day h5 small{margin-left:auto;text-transform:none;letter-spacing:0;font-weight:500;color:#7b887e;font-size:11px}.pa-date-dot{width:6px;height:6px;background:#9aaf81;border-radius:50%}.pa-day ol{padding:0;list-style:none;display:grid;gap:7px;margin:0}.pa-activity{border:1px solid var(--pa-line);border-radius:12px;background:#fff;min-width:0;overflow:hidden}.pa-activity-main{display:flex;align-items:center;gap:10px;padding:10px}.pa-thumbnail{width:70px;height:47px;flex:0 0 70px;display:flex;align-items:center;justify-content:center;background:#f2f6ef;border-radius:8px}.pa-thumbnail svg{width:100%;height:100%}.pa-activity-copy{min-width:0;flex:1}.pa-activity-copy>strong{font-size:13px;display:block;margin-bottom:5px;overflow-wrap:anywhere}.pa-meta{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;color:var(--pa-muted);font-size:10px}.pa-mode{border-radius:5px;background:#edf1f4;color:#516977;padding:3px 6px;font-size:10px;line-height:1.2}.mode-collaborate{background:#eaf1df;color:#647d3d}.mode-practice{background:#f6eee0;color:#9a713b}.mode-assess{background:#eee9f4;color:#7b6189}.pa-row-actions{display:flex;gap:1px;align-items:center;flex-shrink:0}
.pa-inline-edit{display:grid;grid-template-columns:1fr 1.5fr 1fr;gap:10px;padding:15px;border-top:1px solid var(--pa-line);background:#f5f8f2}.pa-inline-edit label,.pa-activity-setup label{display:flex;flex-direction:column;gap:6px;font-size:11px;font-weight:700;color:#4f6758;min-width:0}.pa-inline-edit input,.pa-inline-edit select,.pa-activity-setup input,.pa-activity-setup select{width:100%;min-width:0;border:1px solid #d4dfd3;border-radius:8px;background:white;color:var(--pa-ink);padding:9px;font:inherit;font-size:12px;box-sizing:border-box;height:38px}.pa-edit-actions{grid-column:1/-1;display:flex;align-items:center;gap:8px}.pa-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--pa-line);padding-top:15px;margin-top:18px}.pa-save-state{display:flex;gap:6px;align-items:center;font-size:11px;color:var(--pa-muted)}.pa-state-dot{background:#a6b59c;border-radius:50%;width:6px;height:6px;flex-shrink:0}.pa-state-dot.unsaved{background:#c39345}.pa-footer-actions{display:flex;gap:5px;align-items:center}.pa-note{font-size:10px;line-height:1.55;margin-top:12px;max-width:620px}
.pa-error{color:#9a3e2c;background:#fff1ed;border:1px solid #efd0c4;padding:10px;border-radius:8px;font-size:12px;line-height:1.5}.pa-conflict{padding:13px;border:1px solid #e5cfab;background:#fff6e7;border-radius:10px;margin-top:14px;font-size:12px}.pa-conflict p{margin:7px 0 12px;line-height:1.5}
.pa-picker-dialog{width:min(760px,calc(100vw - 28px));max-width:calc(100vw - 28px);height:100dvh;max-height:100dvh;margin:0 0 0 auto;border:0;border-left:1px solid #d1ddce;padding:0;background:#fcfdf9;box-shadow:-12px 0 60px #193d3026;overflow:hidden}.pa-picker-dialog[open]{display:flex;flex-direction:column}.pa-picker-dialog::backdrop{background:#102c254d;backdrop-filter:blur(2px)}.pa-drawer-header{padding:24px 25px 18px;border-bottom:1px solid var(--pa-line);display:flex;justify-content:space-between;gap:15px;flex:0 0 auto;background:#f4f7ed}.pa-drawer-header h3{margin:0 0 7px;font-size:23px;font-weight:750;letter-spacing:-.02em}.pa-drawer-header p:last-child{font-size:12px;color:var(--pa-muted);margin:0;line-height:1.5;max-width:580px}.pa-drawer-header .pa-icon-button{background:#e8efdf;flex-shrink:0}.pa-drawer-body{padding:20px 25px;overflow-y:auto;flex:1;min-height:0}.pa-activity-setup{display:grid;grid-template-columns:1fr 1.3fr;gap:14px;background:white;border:1px solid var(--pa-line);border-radius:12px;padding:14px}.pa-mode-hint{font-size:11px;line-height:1.6;color:var(--pa-muted);margin:10px 0 20px}.pa-added-message{font-size:12px;line-height:1.5;padding:12px;border-radius:8px;background:#e9f2e3;border:1px solid #c7dbc0;color:#3e6943}.pa-drawer-footer{padding:15px 25px;display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid var(--pa-line);flex:0 0 auto;background:#fff}.pa-drawer-footer p{font-size:12px;color:var(--pa-muted);margin:0}
@media(max-width:700px){.plan-activities{padding:15px}.pa-heading{gap:10px;flex-wrap:wrap}.pa-heading h4{font-size:16px}.pa-intro{font-size:11px}.pa-activity-main{flex-wrap:wrap}.pa-thumbnail{width:53px;flex-basis:53px;height:41px}.pa-row-actions{margin-left:auto}.pa-inline-edit{grid-template-columns:1fr}.pa-footer{align-items:flex-start;flex-direction:column}.pa-footer-actions{width:100%;justify-content:flex-end}.pa-drawer-header,.pa-drawer-body,.pa-drawer-footer{padding-left:16px;padding-right:16px}.pa-activity-setup{grid-template-columns:1fr}.pa-picker-dialog{width:100vw;max-width:100vw}.pa-day h5{font-size:10px}.pa-empty{padding:16px}.pa-empty>svg{display:none}}
</style>
