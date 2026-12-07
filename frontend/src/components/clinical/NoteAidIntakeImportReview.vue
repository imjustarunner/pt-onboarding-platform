<template>
  <Teleport to="body">
    <div v-if="open" class="na-modal-backdrop">
      <section class="na-modal na-modal--wide" role="dialog" aria-modal="true" aria-labelledby="intake-source-heading">
        <header class="na-modal-head"><h3 id="intake-source-heading">Review intake source</h3>
          <button type="button" class="na-link-btn" :disabled="busy" @click="emit('close')">Close</button>
        </header>
        <label v-if="!ocrRequest" class="na-label">Intake source text
          <textarea v-model="text" class="na-textarea" rows="5" maxlength="200000" :disabled="busy" />
        </label>
        <label class="na-label">Service documented in the source
          <select v-model="service" class="na-input" :disabled="busy"><option value="">Choose service</option><option>90791</option><option>H0031</option></select>
        </label>
        <button v-if="!preview" class="na-btn-outline" type="button" :disabled="busy || !service || (!ocrRequest && !text.trim())" @click="inspect">Preview extracted fields</button>
        <div v-if="error" class="na-error" role="alert">{{ error }}</div>
        <template v-if="preview">
          <p>Source service date · {{ preview.sourceDate || 'Unresolved' }}</p>
          <h4>Diagnosis candidates</h4>
          <ul v-if="preview.diagnoses.length"><li v-for="row in preview.diagnoses" :key="row.code">{{ row.code }} {{ row.description }} · line {{ row.sourceLine }}</li></ul>
          <p v-else>No explicitly labeled diagnosis code was found.</p>
          <details v-if="preview.unresolved.length" open>
            <summary>Source lines needing review ({{ preview.unresolved.length }})</summary>
            <ul><li v-for="row in preview.unresolved" :key="row.line">Line {{ row.line }} · {{ sourceLines[row.line - 1] }}</li></ul>
          </details>
          <details open><summary>Full source text</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">{{ preview.text }}</pre></details>
          <label class="na-label"><span><input type="checkbox" v-model="compared" :disabled="busy" /> I compared this source with the record and verified the client and service.</span></label>
          <button class="na-btn-primary" type="button" :disabled="busy || !compared" @click="save">Save unsigned intake for clinical review</button>
        </template>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';
const props = defineProps({ open: Boolean, clientId: { type: [Number,String], required: true }, initialText: { type: String, default: '' }, ocrRequest: Object });
const emit = defineEmits(['close','imported']);
const text = ref(''), service = ref(''), preview = ref(null), compared = ref(false), error = ref(''), busy = ref(false);
const sourceLines = computed(() => (preview.value?.text || '').split(/\r\n?|\n/));
let generation = 0;
function invalidate() {
  generation++;
  busy.value = false;
  preview.value = null;
  compared.value = false;
  error.value = '';
}
watch(() => [props.open, props.clientId, props.ocrRequest?.id, props.ocrRequest?.phi_document_id], () => {
  invalidate(); text.value = props.initialText; service.value = '';
}, { immediate: true, flush: 'sync' });
watch([text,service], invalidate, { flush: 'sync' });
onBeforeUnmount(invalidate);
function payload() {
  return { serviceCode: service.value, ...(props.ocrRequest ? { requestId: props.ocrRequest.id, documentId: props.ocrRequest.phi_document_id } : { text: text.value }) };
}
async function request(apply) {
  if (!props.open || busy.value || !service.value || (apply && (!compared.value || !preview.value))) return;
  const run = ++generation;
  error.value = ''; busy.value = true;
  try {
    const body = payload();
    if (apply) Object.assign(body, { sourceReviewed: true, fingerprint: preview.value.fingerprint });
    const { data } = await api.post(`/clients/${props.clientId}/intake-note/import-${apply ? 'reviewed' : 'preview'}`, body, { skipGlobalLoading: true });
    if (run !== generation) return;
    if (apply) emit('imported', data);
    else preview.value = data;
  } catch (e) {
    if (run !== generation) return;
    error.value = e.response?.data?.error?.message || 'The source could not be processed. Try again.';
    if (apply && e.response?.status === 409) { preview.value = null; compared.value = false; }
  } finally { if (run === generation) busy.value = false; }
}
const inspect = () => request(false);
const save = () => request(true);
</script>
<style scoped>
.na-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.5);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  z-index: 5000;
  padding: 72px 16px 24px;
  overflow: auto;
}
.na-modal {
  background: #fff;
  border-radius: 14px;
  width: min(860px, 100%);
  max-height: calc(100vh - 96px);
  overflow: auto;
  padding: 18px;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
}
.na-modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  position: sticky;
  top: 0;
  background: #fff;
  z-index: 1;
  padding-bottom: 8px;
}
.na-modal-head h3 { margin: 0; }
.na-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.82rem;
  font-weight: 600;
  margin-bottom: 10px;
}
.na-input, .na-textarea {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 8px 10px;
  font: inherit;
}
.na-input--code { max-width: 110px; }
.na-import-card {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 10px;
  margin-bottom: 8px;
  background: #f8fafc;
}
.na-dx-card {
  border: 1px dashed #cbd5e1;
  border-radius: 8px;
  padding: 8px;
  margin-top: 8px;
  background: #fff;
}
.na-dx-card .na-import-row { margin-bottom: 0; }
.na-dx-justification {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid #e2e8f0;
}
.na-label--tight { margin-bottom: 0; }
.na-label--tight .hint { font-weight: 500; margin-bottom: 4px; }
.na-dx-primary {
  font-size: 0.72rem;
  font-weight: 800;
  color: #0f766e;
  text-transform: uppercase;
}
.na-import-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-bottom: 6px;
}
.na-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
.na-modal-actions--left { justify-content: flex-start; }
.na-btn-primary {
  border: none;
  background: #0f766e;
  color: #fff;
  border-radius: 10px;
  font-weight: 700;
  padding: 8px 14px;
  cursor: pointer;
}
.na-btn-outline {
  border: 1px solid #0f766e;
  background: #fff;
  color: #0d5f59;
  border-radius: 10px;
  font-weight: 700;
  padding: 8px 14px;
  cursor: pointer;
}
.na-btn-outline--sm { padding: 5px 10px; font-size: 0.78rem; }
.na-link-btn { border: none; background: transparent; color: #0f766e; cursor: pointer; font-weight: 600; }
.hint { color: #64748b; font-size: 0.78rem; font-weight: 500; }
.error { color: #b91c1c; font-size: 0.85rem; }
.na-eval-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 6px; }
.na-eval-score { font-size: 0.82rem; font-weight: 800; }
.na-eval-score.good { color: #15803d; }
.na-eval-score.mid { color: #b45309; }
.na-eval-score.low { color: #b91c1c; }
.na-eval-summary { font-size: 0.82rem; color: #334155; margin: 4px 0 0; }
.na-eval-gaps { font-size: 0.78rem; color: #b45309; margin: 2px 0 0; }
</style>
