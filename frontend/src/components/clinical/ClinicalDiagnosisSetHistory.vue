<template>
  <section aria-label="Diagnoses on file" class="diagnosis-history">
    <h3>Current diagnoses</h3>
    <p v-if="error" role="alert">{{ error }} <button :disabled="busy" @click="load">Reload</button></p>
    <p v-if="busy" role="status">Updating diagnoses…</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="chart">
      <p v-if="!chart.diagnoses.length">No confirmed current diagnoses.</p>
      <dl v-else><template v-for="row in chart.diagnoses" :key="row.icd10_code">
        <dt>{{ row.icd10_code }} · {{ row.description }} <small v-if="row.is_primary">Primary</small></dt>
        <dd>{{ row.justification || 'No justification on file' }}</dd>
      </template></dl>
      <details v-if="chart.canSetCurrent"><summary>Edit current diagnoses and justifications</summary>
        <ClientClinicalContextEditor :key="editorVersion" :client-id="clientId" :agency-id="agencyId" mode="diagnoses" @saved="load" @dirty="editing=$event" />
      </details>
      <h3>Last 10 dated diagnosis sets</h3>
      <p v-if="!chart.diagnosisSets.length">No dated diagnosis sets on file.</p>
      <article v-for="set in chart.diagnosisSets" :key="set.key">
        <header><strong>{{ set.recordedAt.slice(0,10) }} · {{ sourceNames[set.source] }}</strong>
          <button v-if="chart.canSetCurrent && set.selectable" :disabled="busy || editing" @click="select(set)">Set as current</button>
        </header>
        <dl><template v-for="row in set.diagnoses" :key="row.icd10Code">
          <dt>{{ row.icd10Code }} · {{ row.description }} <small v-if="row.isPrimary">Primary</small></dt>
          <dd>{{ row.justification || 'No justification on file' }}</dd>
        </template></dl>
        <p v-if="!set.diagnoses.length">Recorded with no diagnoses.</p>
        <p v-if="!set.selectable">Review the codes and complete each justification before using this set.</p>
      </article>
    </template>
  </section>
</template>
<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import api from '../../services/api';
import ClientClinicalContextEditor from './ClientClinicalContextEditor.vue';
const props = defineProps({agencyId:[Number,String], clientId:[Number,String]});
const sourceNames = {chart:'Chart update', reviewed_chart:'Reviewed chart', plan:'Treatment plan', signed_intake:'Signed clinical intake', approved_import:'Reviewed clinical intake import'};
const chart = ref(null), busy = ref(false), notice = ref(''), error = ref('');
const editing=ref(false), editorVersion=ref(0);
let version = 0;
const path = () => '/medical-billing/clients/' + props.clientId + '/clinical-context';
async function load() {
  const own = ++version;
  busy.value = true;
  error.value = '';
  try {
    const {data} = await api.get(path(), {params:{agencyId:props.agencyId, diagnosisHistory:'1'},skipGlobalLoading:true});
    if (version === own) chart.value = data;
  } catch (e) {
    if (version === own) { chart.value = null; error.value = e.response?.data?.error?.message || 'Could not load diagnosis history.'; }
  } finally { if (version === own) busy.value = false; }
}
async function select(set) {
  if (busy.value || editing.value || !chart.value?.canSetCurrent || !window.confirm('Use this diagnosis set for the current chart and new notes? Previously signed notes retain their diagnoses.')) return;
  const own = version;
  busy.value = true;
  error.value = notice.value = '';
  try {
    await api.patch(path(), {agencyId:Number(props.agencyId), revision:chart.value.revision, diagnosisSetKey:set.key});
    if (version !== own) return;
    editorVersion.value++;
    notice.value = 'Diagnosis set saved to the current chart.';
    await load();
  } catch (e) {
    if (version === own) error.value = e.response?.data?.error?.message || 'Could not confirm the change. Reload the chart.';
  } finally { if (version === own) busy.value = false; }
}
watch(() => [props.agencyId, props.clientId], () => { chart.value = null; notice.value = ''; void load(); }, {immediate:true});
onBeforeUnmount(() => version++);
</script>
<style scoped>
.diagnosis-history {max-width:64rem;margin:1rem 0;color:var(--text-primary, #1d3745)}
h3 {font-size:1.05rem;margin:.8rem 0 .4rem}
article {border-top:1px solid #cbd6da;padding:.55rem 0}
header {display:flex;align-items:center;justify-content:space-between;gap:.5rem}
dl {margin:.3rem 0} dt {font-weight:600} dd {margin:.1rem 0 .5rem;white-space:pre-wrap}
button {font:inherit;cursor:pointer} small {font-weight:normal}
</style>
