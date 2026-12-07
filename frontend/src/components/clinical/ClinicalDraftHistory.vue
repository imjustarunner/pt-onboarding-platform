<template>
  <section class="clinical-draft-history" aria-label="Saved draft versions" data-testid="draft-history">
    <button type="button" class="clinical-draft-history__toggle" :aria-expanded="open" @click="toggle">{{ open ? 'Close saved versions' : 'View saved versions' }}</button>
    <div v-if="open">
      <p>These are acknowledged draft saves. Signing and amendment history remain in the signed clinical record.</p>
      <p v-if="loading" role="status">Loading saved versions…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="enabled === false" role="status">Saved draft history is not enabled for this environment yet.</p>
      <p v-else-if="!loading && !error && !items.length">No saved versions are available yet. History begins when draft-history capture is enabled.</p>
      <ol v-if="items.length" class="clinical-draft-history__versions">
        <li v-for="entry in items" :key="entry.id">
          <button type="button" :disabled="detailLoading" :aria-current="selected?.entry?.id === entry.id ? 'true' : undefined" @click="select(entry)">
            {{ formatTime(entry.capturedAt) }} · {{ eventLabel(entry.eventType) }}
          </button>
        </li>
      </ol>
      <button v-if="nextCursor && !loading" type="button" @click="loadPage(true)">Load earlier versions</button>
      <button v-if="error && !loading" type="button" @click="loadPage(false)">Try again</button>
      <p v-if="detailLoading" role="status">Loading selected text…</p>
      <DraftTextComparison v-if="selected" :current-text="currentText" :selected-text="selected.text"
        :selected-label="`Saved ${formatTime(selected.entry.capturedAt)}`" :disabled="disabled"
        :blocked-reason="restoreBlockedReason" @choose="choose" @cancel="selected = null" />
    </div>
  </section>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';
import DraftTextComparison from './DraftTextComparison.vue';

const props = defineProps({
  draftId: { type: [String, Number], required: true },
  agencyId: { type: [String, Number], required: true },
  scopeKey: { type: String, required: true },
  currentText: { type: Object, required: true },
  restoreBlockedReason: { type: String, default: '' },
  disabled: Boolean
});
const emit = defineEmits(['restore']);
const open = ref(false), items = ref([]), nextCursor = ref(null), selected = ref(null);
const loading = ref(false), detailLoading = ref(false), error = ref(''), enabled = ref(null);
let generation = 0;
const formatTime = value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Recorded version';
};
const eventLabel = value => ({ created: 'First save', observed_baseline: 'First observed draft', updated: 'Saved edit',
  save: 'Saved edit', saved: 'Saved edit', restore: 'Restored text', restored: 'Restored text', restored_text: 'Restored text',
  device_text_restored: 'Recovered device text', generation: 'Generated text', generated: 'Generated text',
  appointment_link: 'Appointment updated', appointment_linked: 'Appointment updated', service_change: 'Service updated', service_changed: 'Service updated' }[value] || 'Saved version');
watch(() => props.scopeKey, () => {
  generation++; open.value = false; items.value = []; nextCursor.value = null; selected.value = null;
  loading.value = false; detailLoading.value = false; error.value = ''; enabled.value = null;
}, { flush: 'sync' });
onBeforeUnmount(() => { generation++; });
async function toggle() {
  open.value = !open.value;
  if (!open.value) { generation++; selected.value = null; loading.value = false; detailLoading.value = false; return; }
  await loadPage(false);
}
async function loadPage(append) {
  const request = ++generation, scope = props.scopeKey, draft = props.draftId;
  const cursor = append ? nextCursor.value : null;
  loading.value = true; error.value = ''; selected.value = null;
  try {
    const { data } = await api.get(`/clinical-notes/drafts/${draft}/history`, {
      params: { agencyId: props.agencyId, limit: 20, ...(cursor ? { cursor } : {}) }, skipGlobalLoading: true
    });
    if (request !== generation || scope !== props.scopeKey || !open.value) return;
    enabled.value = data?.enabled !== false;
    if (!data || (data.enabled !== false && !Array.isArray(data.items))) throw new Error('Saved versions could not be verified. Try again.');
    items.value = append ? [...items.value, ...(data.items || [])] : (data.items || []);
    nextCursor.value = data.nextCursor || null;
  } catch (failure) {
    if (request === generation && scope === props.scopeKey) error.value = failure?.response?.data?.error?.message || failure.message || 'Saved versions are unavailable. Your draft is still here.';
  } finally { if (request === generation) loading.value = false; }
}
async function select(entry) {
  const request = ++generation, scope = props.scopeKey, draft = props.draftId;
  detailLoading.value = true; error.value = ''; selected.value = null;
  try {
    const { data } = await api.get(`/clinical-notes/drafts/${draft}/history/${entry.id}`, {
      params: { agencyId: props.agencyId }, skipGlobalLoading: true
    });
    if (request !== generation || scope !== props.scopeKey || !open.value) return;
    if (data?.enabled === false) { enabled.value = false; return; }
    if (String(data?.entry?.id) !== String(entry.id) || typeof data?.text?.inputText !== 'string'
      || !data.text.sections || Array.isArray(data.text.sections) || typeof data.text.sections !== 'object'
      || Object.values(data.text.sections).some(value => typeof value !== 'string')) throw new Error('This saved version could not be verified. Your current text is unchanged.');
    selected.value = { entry: data.entry, text: { inputText: data.text.inputText, sections: { ...data.text.sections } }, scope };
  } catch (failure) {
    if (request === generation && scope === props.scopeKey) error.value = failure?.response?.data?.error?.message || failure.message || 'The selected version could not be loaded.';
  } finally { if (request === generation) detailLoading.value = false; }
}
function choose({ comparisonFingerprint }) {
  if (!selected.value || props.disabled || props.restoreBlockedReason || selected.value.scope !== props.scopeKey
    || comparisonFingerprint !== JSON.stringify(props.currentText)) return;
  emit('restore', { historyId: selected.value.entry.id, text: selected.value.text, scopeKey: selected.value.scope, comparisonFingerprint });
  selected.value = null;
}
</script>

<style scoped>
.clinical-draft-history { margin: .5rem 0; border-top: 1px solid #d8e1e9; padding: .5rem 0; color: #243746; }
.clinical-draft-history p { font-size: .875rem; line-height: 1.5; }
.clinical-draft-history__toggle { background: transparent; border: 0; color: #194e78; padding: .3rem 0; font-weight: 600; }
button { font: inherit; font-size: .875rem; cursor: pointer; }
button:disabled { cursor: default; opacity: .55; }
.clinical-draft-history__versions { padding-left: 1.5rem; max-height: 13rem; overflow: auto; }
.clinical-draft-history__versions li { margin-block: .35rem; }
.clinical-draft-history__versions button { border: 0; background: transparent; text-align: left; color: #194e78; text-decoration: underline; }
</style>
