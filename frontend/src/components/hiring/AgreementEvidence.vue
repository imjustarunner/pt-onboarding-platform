<template>
  <section class="agreement-evidence">
    <h3>Already have a signed agreement?</h3>
    <p>Attach the signed copy or select the agreement already in Plotline. The original signature stays intact. Other pre-hire requirements remain on the checklist.</p>
    <div v-if="recorded" class="recorded-summary" role="status">
      <IssuedAgreementPreview v-if="recorded.documentId" :user-id="userId" :agency-id="agencyId" :evidence-id="recorded.documentId" title="Recorded employment agreement" />
      <strong>Recorded agreement evidence (v{{ recorded.version || 1 }})</strong>
      <span> · {{ recorded.source === 'signed_in_app' ? 'Signed in Plotline' : 'Externally signed PDF' }}</span>
      <span v-if="recorded.signedDate"> · Signed {{ recorded.signedDate }}</span>
      <span v-if="recorded.countersigned"> · Countersigned</span>
      <span v-if="recorded.sha256"> · SHA-256 {{ recorded.sha256.slice(0, 12) }}…</span>
      <span v-if="recorded.uploaderName"> · Uploaded by {{ recorded.uploaderName }}</span>
      <span v-if="recorded.uploadedAt"> · {{ new Date(recorded.uploadedAt).toLocaleString() }}</span>
    </div>
    <button v-if="!open" type="button" @click="openForm(false)">{{ recorded ? 'Attach newer agreement version' : 'Record signed agreement' }}</button>
    <form v-else @submit.prevent="save">
      <label>Where is the agreement?
        <select v-model="mode">
          <option value="upload">Signed outside Plotline · upload PDF</option>
          <option value="app">Already signed in Plotline</option>
        </select>
      </label>
      <template v-if="mode === 'upload'">
        <label>Signed agreement PDF<input type="file" accept="application/pdf" required @change="file = $event.target.files[0]" /></label>
        <a v-if="fileUrl" :href="fileUrl" target="_blank" rel="noopener">Review the attached signed PDF ↗</a>
        <label>Actual signing date<input v-model="signedDate" type="date" required :max="today" /></label>
      </template>
      <label v-else>Signed agreement
        <select v-model="signedDocumentId" required>
          <option value="">Select a saved signed agreement</option>
          <option v-for="doc in choices" :key="doc.id" :value="doc.id">{{ doc.title }} · #{{ doc.id }}</option>
        </select>
        <small v-if="!choices.length">No signed employment agreement was found for this person in this company. Upload the externally signed copy instead.</small>
      </label>
      <label>Source or review notes
        <textarea v-model="note" required minlength="8" maxlength="2000" rows="3" placeholder="For example: signed through our previous system; reviewed the complete signed PDF." />
      </label>
      <label class="review">
        <input v-model="reviewed" type="checkbox" required />
        I reviewed this signed agreement and confirmed it belongs to this applicant and company.
      </label>
      <label v-if="mode === 'upload'" class="review">
        <input v-model="countersigned" type="checkbox" />
        This signed PDF already includes employer countersignature.
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="message" role="status">{{ message }}</p>
      <div class="actions">
        <button type="submit" :disabled="busy || !reviewed">{{ busy ? 'Recording…' : 'Save agreement evidence' }}</button>
        <button type="button" :disabled="busy" @click="open = false">Close</button>
      </div>
    </form>
  </section>
</template>
<script setup>
import IssuedAgreementPreview from './IssuedAgreementPreview.vue';
import { ref, watch, onBeforeUnmount } from 'vue';
import api from '../../services/api';

const props = defineProps({
  userId: Number,
  agencyId: [Number, String],
  stepKey: { type: String, default: '' },
  issuedTaskId: { type: [Number, String], default: null },
  templateId: { type: [Number, String], default: null },
  templateVersion: { type: [Number, String], default: null },
  preSend: { type: Boolean, default: false },
  existingEvidence: { type: Object, default: null }
});
const emit = defineEmits(['saved']);

const open = ref(false);
const mode = ref('upload');
const file = ref(null);
const signedDate = ref('');
const signedDocumentId = ref('');
const note = ref('');
const reviewed = ref(false);
const countersigned = ref(false);
const choices = ref([]);
const busy = ref(false);
const error = ref('');
const message = ref('');
const recorded = ref(props.existingEvidence || null);
const fileUrl = ref('');

watch(() => props.existingEvidence, (v) => { if (v) recorded.value = v; });
watch(file, (value) => {
  if (fileUrl.value) URL.revokeObjectURL(fileUrl.value);
  fileUrl.value = value ? URL.createObjectURL(value) : '';
});
onBeforeUnmount(() => { if (fileUrl.value) URL.revokeObjectURL(fileUrl.value); });

const today = new Date().toLocaleDateString('en-CA');
let generation = 0;

watch(() => [props.userId, props.agencyId], () => {
  generation++;
  open.value = false;
  choices.value = [];
  file.value = null;
  mode.value = 'upload';
  signedDate.value = '';
  signedDocumentId.value = '';
  reviewed.value = false;
  countersigned.value = false;
  note.value = '';
  error.value = '';
  message.value = '';
  recorded.value = props.existingEvidence || null;
});

function openForm() {
  open.value = true;
  load();
}

async function load() {
  const run = generation;
  try {
    const { data } = await api.get(`/hiring/candidates/${props.userId}/agreement-evidence-options`, {
      params: { agencyId: props.agencyId }
    });
    if (run === generation) choices.value = Array.isArray(data) ? data : data?.choices || [];
  } catch {
    if (run === generation) error.value = 'Could not load saved agreements. Retry before selecting one.';
  }
}

async function save() {
  if (busy.value || !reviewed.value) return;
  const run = generation;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    const body = new FormData();
    body.append('reviewed', 'true');
    body.append('note', note.value);
    if (props.stepKey) body.append('stepKey', props.stepKey);
    if (props.issuedTaskId) body.append('issuedTaskId', String(props.issuedTaskId));
    if (props.templateId) body.append('templateId', String(props.templateId));
    if (props.templateVersion != null && props.templateVersion !== '') body.append('templateVersion', String(props.templateVersion));
    if (props.preSend) body.append('preSend', 'true');
    if (recorded.value) body.append('supersedeVersion', 'true');
    if (mode.value === 'upload') {
      body.append('file', file.value);
      body.append('signedDate', signedDate.value);
      if (countersigned.value) body.append('countersigned', 'true');
    } else {
      body.append('signedDocumentId', signedDocumentId.value);
    }
    const { data } = await api.post(`/hiring/candidates/${props.userId}/agreement-evidence`, body, {
      params: { agencyId: props.agencyId }
    });
    if (run !== generation) return;
    message.value = data.message;
    if (data.evidence) recorded.value = data.evidence;
    emit('saved', data);
  } catch (e) {
    if (run === generation) error.value = e.response?.data?.error?.message || 'Could not save agreement evidence.';
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.agreement-evidence { padding: 20px; border: 1px solid #d4e2da; border-radius: 14px; background: #f4f8f5; margin: 20px 0; color: #173e34; max-width: 100%; box-sizing: border-box; }
.agreement-evidence h3 { margin: 0 0 10px; color: inherit; }
.agreement-evidence p { max-width: 850px; line-height: 1.6; overflow-wrap: anywhere; }
.recorded-summary { padding: 10px 12px; border-radius: 8px; background: #e6f2ea; margin: 12px 0; font-size: 0.9rem; overflow-wrap: anywhere; }
form { display: grid; gap: 16px; max-width: 850px; }
label { display: grid; gap: 8px; }
input, select, textarea, button { font: inherit; max-width: 100%; box-sizing: border-box; }
input:not([type=checkbox]), select, textarea { padding: 11px; border: 1px solid #a9bfb1; border-radius: 7px; background: white; width: 100%; }
.review { display: flex; align-items: flex-start; gap: 8px; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
button { justify-self: start; padding: 11px 16px; border: 1px solid #173e34; border-radius: 8px; background: #173e34; color: white; cursor: pointer; }
button:disabled { opacity: 0.5; }
[role=alert] { color: #9a3427; }
</style>
