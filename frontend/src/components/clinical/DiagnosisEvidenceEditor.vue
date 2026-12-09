<template>
  <section aria-label="Diagnosis evidence">
    <p v-if="error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="busy" role="status">Updating supporting records…</p>
    <template v-if="review">
      <ul v-if="linked.length"><li v-for="id in linked" :key="id">{{ documents.find(doc => doc.id === id)?.original_name || `Medical Record document #${id}` }}</li></ul>
      <p v-if="review.evaluation_note">{{ review.evaluation_note }}</p>
      <template v-if="editable">
        <label>Link existing Medical Record document
          <select v-model="chosen" :disabled="busy"><option value="">Choose a filed document</option>
            <option v-for="doc in documents.filter(item => !linked.includes(item.id))" :key="doc.id" :value="doc.id">{{ doc.original_name }}</option>
          </select>
        </label>
        <button type="button" :disabled="busy || !chosen" @click="link(chosen)">Link document</button>
        <label>Upload and link<input type="file" :disabled="busy" @change="upload" /></label>
        <details><summary>Add clinician evaluation</summary>
          <label>Evaluation<textarea v-model="evaluation" rows="3" /></label>
          <button type="button" :disabled="busy || !evaluation.trim()" @click="saveEvaluation">Save evaluation</button>
        </details>
      </template>
    </template>
  </section>
</template>
<script setup>
import { computed, ref, onMounted } from 'vue';
import api from '../../services/api';
const props = defineProps({ agencyId:[Number,String], clientId:[Number,String], diagnosisId:[Number,String], diagnosisSetId:[Number,String], editable:Boolean });
const scope = { agencyId:Number(props.agencyId), clientId:Number(props.clientId) };
const documents = ref([]), review = ref(null), busy = ref(false), notice = ref(''), error = ref('');
const chosen = ref(''), evaluation = ref('');
const linked = computed(() => review.value?.evidenceDocumentIds || []);
async function load() {
  const { data } = await api.get('/medical-billing/diagnoses/review', { params:scope, skipGlobalLoading:true });
  documents.value = data.documents;
  const row = data.diagnoses.find(item => Number(item.id) === Number(props.diagnosisId));
  if (!row) throw new Error('This diagnosis changed. Reopen its current entry.');
  review.value = row.review || {};
}
async function update(callback) {
  if (busy.value) return;
  busy.value=true; error.value=''; notice.value='';
  try { await callback(); }
  catch (e) { error.value=e.response?.data?.error?.message || e.message; }
  finally { busy.value=false; }
}
async function write(fields) {
  await api.post(`/medical-billing/diagnoses/${props.diagnosisId}/review`, { ...scope, ...(props.diagnosisSetId ? {diagnosisSetId:props.diagnosisSetId} : {}), ...fields }, {skipGlobalLoading:true});
  await load();
}
const link = id => update(async () => {
  await write({ linkDocumentId:Number(id), reason:'Linked supporting Medical Record document.' });
  chosen.value=''; notice.value='Document linked.';
});
async function upload(event) {
  const file = event.target.files?.[0];
  event.target.value='';
  if (!file) return;
  await update(async () => {
    const form = new FormData();
    form.append('file',file);
    const {data} = await api.post(`/phi-documents/clients/${scope.clientId}/upload`, form, {headers:{'X-Agency-Id':String(scope.agencyId)},skipGlobalLoading:true});
    const doc = data.document;
    if (!doc?.id) throw new Error('Check the Medical Record before retrying this upload.');
    documents.value = [doc,...documents.value]; chosen.value=doc.id;
    notice.value='File saved in the Medical Record. Use Link document if the link needs retrying.';
    await write({linkDocumentId:doc.id,reason:'Filed and linked supporting Medical Record document.'});
    chosen.value=''; notice.value='Document filed and linked.';
  });
}
const saveEvaluation = () => update(async () => {
  await write({evaluationNote:evaluation.value.trim(),reason:'Clinician recorded a supporting evaluation.'});
  evaluation.value=''; notice.value='Evaluation saved.';
});
onMounted(() => update(load));
</script>
<style scoped>
label{display:grid;gap:4px;margin:.5rem 0}section{padding:.5rem 0}button,input,select,textarea{max-width:100%;font:inherit}
</style>
