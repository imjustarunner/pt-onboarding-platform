<template>
  <section ref="panel" aria-label="Diagnoses on file" class="diagnosis-history">
    <header><h3>Diagnoses on file</h3><div class="actions">
      <button v-if="chart?.canSetCurrent" type="button" @click="addDiagnosis">Add diagnosis</button>
      <button v-if="chart?.canSetCurrent" type="button" :aria-expanded="editOpen" @click="toggleEditor">Edit current set</button>
      <button type="button" :aria-expanded="showHistory" @click="showHistory=!showHistory">History</button>
    </div></header>
    <p v-if="error" role="alert">{{ error }} <button :disabled="busy" @click="load">Reload</button></p>
    <p v-if="busy" role="status">Updating diagnoses…</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <template v-if="chart">
      <p v-if="chart.diagnosisSource"><small>{{ sourceLabel(currentReference) }} · {{ diagnosisHistoryDates({...chart.diagnosisSource,...currentVersion}) }} <template v-if="currentAuthorId">· {{ author(currentAuthorId) }}</template> <a v-if="sourceHref(currentReference)" :href="sourceHref(currentReference)">Open source document</a></small></p>
      <p v-if="!chart.diagnoses.length">No confirmed current diagnoses.</p>
      <ClientClinicalContextEditor v-if="editOpen && chart.canSetCurrent" :key="editorVersion" :client-id="clientId" :agency-id="agencyId" mode="diagnoses" chart-set @loaded="focusSearch" @saved="afterEdit" @dirty="editing=$event" />
      <template v-else>
        <details v-for="(row,index) in chart.diagnoses" :key="row.id || index">
          <summary>{{ row.icd10_code }} · {{ row.description }} <small>{{ row.is_primary ? 'Primary' : 'Secondary' }}{{ row.justification ? '' : ' · Needs justification' }} · {{ currentLineage(row)?.added ? describe(currentLineage(row).added) : 'Date added unknown' }}</small></summary>
          <p>{{ row.justification || 'No justification on file' }}</p>
          <div v-for="field in ['added','changed']" :key="field"><small>{{ field === 'added' ? 'First added' : 'Last changed' }} ·
            <template v-if="currentLineage(row)?.[field]">{{ describe(currentLineage(row)[field]) }}
              <a v-if="sourceHref(currentLineage(row)[field].source)" :href="sourceHref(currentLineage(row)[field].source)">Open document</a></template>
            <template v-else>Source unavailable · Date unknown</template>
          </small></div>
          <button v-if="!row.id && chart.canSetCurrent" type="button" @click="toggleEditor">Review and save as current to link records</button>
          <button v-if="row.id" type="button" :aria-expanded="evidenceId===row.id" @click="evidenceId=evidenceId===row.id ? null : row.id">Supporting records and evaluation</button>
          <DiagnosisEvidenceEditor v-if="row.id && evidenceId===row.id" :key="clientId+'-'+row.id" :client-id="clientId" :agency-id="agencyId" :diagnosis-id="row.id" :diagnosis-set-id="currentVersion?.id" :editable="chart.canSetCurrent" />
        </details>
      </template>
      <section v-if="showHistory" aria-label="Diagnosis set history">
        <h4>Last 10 dated diagnosis sets</h4>
        <p v-if="!chart.diagnosisSets.length">No dated diagnosis sets on file.</p>
        <details v-for="set in chart.diagnosisSets" :key="set.key">
          <summary>{{ diagnosisHistoryDates(set) }} · {{ sourceLabel(set.changes?.event?.source || set.source) }} · {{ set.diagnoses.length }} diagnoses</summary>
          <p v-if="set.actorUserId">Recorded by {{ author(set.actorUserId) }}</p>
          <a v-if="sourceHref(set.changes?.event?.source || set.source+':'+set.id)" :href="sourceHref(set.changes?.event?.source || set.source+':'+set.id)">Open source document</a>
          <dl><template v-for="(row,i) in set.diagnoses" :key="i"><dt>{{ row.icd10Code }} · {{ row.description }} <small>{{ row.isPrimary ? 'Primary' : 'Secondary' }}</small></dt>
            <dd>{{ row.justification || 'No justification on file' }}</dd></template></dl>
          <p v-for="row in set.changes?.removed" :key="row.entryId || row.icd10Code">Removed {{ row.icd10Code }} · {{ formatAuditTimestamp(set.recordedAt) }} · {{ row.reason || 'Reason unavailable' }}</p>
          <p v-if="!set.diagnoses.length">Recorded with no diagnoses.</p>
          <button v-if="chart.canSetCurrent && set.selectable" :disabled="busy || editing" @click="select(set)">Set as current</button>
        </details>
      </section>
    </template>
  </section>
</template>
<script setup>
import {diagnosisHistoryDates} from '../../utils/diagnosisHistoryDates.js';
import {formatAuditTimestamp} from '../../utils/formatDate.js';
import { computed, ref, watch, onBeforeUnmount, nextTick } from 'vue';
import DiagnosisEvidenceEditor from './DiagnosisEvidenceEditor.vue';
import { useRoute, useRouter } from 'vue-router';
import {noteAidPath,intakeDraftEditorQuery,treatmentPlanUpdaterQuery} from '../../utils/noteAidLaunch.js';
import api from '../../services/api';
import ClientClinicalContextEditor from './ClientClinicalContextEditor.vue';
const props = defineProps({agencyId:[Number,String], clientId:[Number,String]});
const sourceNames = {chart:'Chart update', reviewed_chart:'Reviewed chart', plan:'Treatment plan', signed_intake:'Signed clinical intake', approved_import:'Reviewed clinical intake import'};
const chart = ref(null), busy = ref(false), notice = ref(''), error = ref('');
const editing=ref(false), editorVersion=ref(0);
const route=useRoute(), router=useRouter();
const editOpen=ref(false), showHistory=ref(false), evidenceId=ref(null);
const emit=defineEmits(['changed']);
function sourceLabel(ref) {
  const [kind,id] = String(ref || '').split(':');
  const label = ({...sourceNames,intake:'Clinical intake',treatment_plan:'Treatment plan',progress_note:'Progress note'})[kind] || 'Chart review';
  return id ? label+' #'+id : label;
}
function sourceHref(ref) {
  const [kind,id] = String(ref || '').split(':');
  if (!router || !/^\d+$/.test(id) || !['signed_intake','progress_note','plan','treatment_plan','approved_import'].includes(kind)) return null;
  const prefix=route?.params?.organizationSlug || route?.params?.orgSlug;
  const query=kind==='approved_import' ? intakeDraftEditorQuery(props.clientId,{intakeDraftId:id}) : ['plan','treatment_plan'].includes(kind) ? treatmentPlanUpdaterQuery(props.clientId,{planId:id}) : {noteId:id};
  return router.resolve({path:noteAidPath({organizationSlug:prefix}),query:{...query,agencyId:props.agencyId,clientId:props.clientId}}).href;
}
const currentReference=computed(()=>{
  const source=chart.value?.diagnosisSource;
  return source?.reference || (source?.kind==='treatment_plan' ? 'plan:'+source.id : source?.kind);
});
const currentVersion=computed(()=>chart.value?.diagnosisSets.find(set=>set.source==='chart' && set.id===chart.value?.diagnosisSource?.setId));
const currentAuthorId = computed(() => currentVersion.value?.actorUserId || chart.value?.diagnosisSource?.actorUserId);
function currentLineage(row) {
  return currentVersion.value?.changes?.lineage?.[row.icd10_code];
}
const author = id => chart.value?.authors?.[id] || 'Name unavailable';
const describe = event => [sourceLabel(event.source),formatAuditTimestamp(event.at) || 'Date unknown',event.actorUserId ? author(event.actorUserId) : ''].filter(Boolean).join(' · ');
const panel = ref(null);
let searchRequested = false;
async function focusSearch() {
  await nextTick();
  const input = panel.value?.querySelector('input[role="combobox"]');
  if (searchRequested && input) { searchRequested = false; input.focus(); }
}
function addDiagnosis() {
  searchRequested = true;
  editOpen.value = true;
  void focusSearch();
}
function toggleEditor() {
  if (editOpen.value && editing.value && !window.confirm('Discard unsaved diagnosis edits?')) return;
  editOpen.value=!editOpen.value; editing.value=false; evidenceId.value=null;
}
async function afterEdit() {
  editing.value=false; editOpen.value=false; emit('changed'); await load();
}
let version = 0;
const path = () => '/medical-billing/clients/' + props.clientId + '/clinical-context';
async function load() {
  const own = ++version;
  busy.value = true;
  error.value = '';
  try {
    const {data} = await api.get(path(), {params:{agencyId:props.agencyId, diagnosisHistory:'1'},skipGlobalLoading:true});
    if (!Array.isArray(data?.diagnoses) || !Array.isArray(data.diagnosisSets)) {
      throw new Error('Incomplete diagnosis context');
    }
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
watch(() => [props.agencyId, props.clientId], () => { chart.value = null; editOpen.value=false; showHistory.value=false; evidenceId.value=null; editing.value=false; notice.value = ''; void load(); }, {immediate:true});
onBeforeUnmount(() => version++);
</script>
<style scoped>
.diagnosis-history {max-width:64rem;margin:1rem 0;color:var(--text-primary, #1d3745)}
h3 {font-size:1.05rem;margin:.8rem 0 .4rem}
article {border-top:1px solid #cbd6da;padding:.55rem 0}
header {display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem}
dl {margin:.3rem 0} dt {font-weight:600} dd {margin:.1rem 0 .5rem;white-space:pre-wrap}
details {border-top:1px solid #d3dfe5;padding:.45rem 0} summary{cursor:pointer;font-weight:600} .actions{display:flex;flex-wrap:wrap;gap:.4rem} button {font:inherit;cursor:pointer} small {font-weight:normal}
</style>
