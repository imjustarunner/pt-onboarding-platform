<template>
  <section class="clinical-context" :aria-label="heading">
    <h2><Pill v-if="mode === 'medications'" :size="20" aria-hidden="true" />{{ heading }}</h2>
    <p v-if="error" role="alert">{{ error }}</p>
    <form @submit.prevent="save">
      <template v-if="mode === 'presentingProblem'">
        <label><span class="sr-only">Presenting problem</span>
          <textarea :value="problem" rows="4" maxlength="16000" :disabled="disabled || busy"
            placeholder="Describe the current concern and its impact" @input="editProblem($event.target.value)" />
        </label>
      </template>
      <p v-else-if="!loaded && !error" role="status">Loading from the client file…</p>
      <template v-else-if="loaded && mode === 'medications'">
        <ClientChartMedicationFields v-model="medications" :disabled="disabled || busy || !loaded" />
      </template>
      <template v-else-if="loaded">
        <ClinicalDiagnosisSearch v-model="query" :agency-id="agencyId" :date-of-service="dateOfService" :filter-results="filterDiagnoses" show-common @select="addDiagnosis" />
        <p v-if="loaded && !diagnoses.length">No diagnoses recorded.</p>
        <article v-for="(diagnosis, index) in diagnoses" :key="diagnosis.icd10Code" :data-diagnosis-code="diagnosis.icd10Code">
          <strong>{{ diagnosis.icd10Code }} · {{ diagnosis.description }}</strong>
          <button v-if="index" type="button" :disabled="disabled || busy" @click="diagnoses.unshift(...diagnoses.splice(index,1))">Make primary</button>
          <span v-else>Primary</span>
          <button type="button" :disabled="disabled || busy" @click="removeDiagnosis(index)">Remove</button>
          <label v-if="/^F43\.2/.test(diagnosis.icd10Code)">Precipitating event month and year
            <ClinicalEventMonth :max="dateOfService?.slice(0,7)" v-model="diagnosis.stressorEventMonth" :disabled="disabled || busy" /></label>
          <label>Clinical justification<textarea v-model="diagnosis.justification" required rows="3" maxlength="16000" :disabled="disabled || busy" /></label>
        </article>
        <div v-for="item in removals" :key="item.row.icd10Code">
          <label>{{ item.row.icd10Code }} · Reason for removal
            <select v-model="item.reason" required><option disabled value="">Choose reason</option><option>Resolved</option><option>Entered in error</option></select>
          </label><button type="button" @click="undo(item)">Undo removal</button>
        </div>
        <label v-if="noteScoped && (dirty || staged || rebasePending)"><span><input v-model="publish" type="checkbox" /> Update diagnoses on file when I sign this note</span></label>
      </template>
      <section v-if="newerSet" aria-label="Compare updated chart diagnoses">
        <strong>Current chart set</strong><p v-for="row in newerSet.diagnoses" :key="row.id || row.icd10_code">{{row.icd10_code}} · {{row.justification}}</p>
        <button type="button" @click="useReviewedBaseline">Keep my proposed set after comparing</button>
      </section>
      <button v-if="(chartSet || noteScoped) && (conflict || staged)" type="button" @click="compareCurrent">Compare with current chart</button>
      <div class="context-actions">
        <button v-if="canSave" type="submit" :disabled="disabled || busy || !loaded">{{ busy ? 'Saving…' : noteScoped ? 'Use this set in the note' : chartSet ? 'Save as current' : 'Save to client file' }}</button>
        <button v-if="dirty" type="button" :disabled="busy" @click="reset">Cancel changes</button>
        <button v-if="(error && !loaded) || conflict" type="button" :disabled="busy" @click="reloadCurrent">Reload from client file</button>
      </div>
    </form>
    <p v-if="notice" role="status">{{ notice }}</p>
  </section>
</template>

<script setup>
import ClinicalEventMonth from './ClinicalEventMonth.vue';
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { Pill } from '@lucide/vue';
import api from '../../services/api';
import ClinicalDiagnosisSearch from './ClinicalDiagnosisSearch.vue';
import ClientChartMedicationFields from './ClientChartMedicationFields.vue';

const props = defineProps({
  agencyId: [Number, String], clientId: [Number, String], presentingProblem: String, presentingProblemOverride: String, disabled: Boolean,
  mode: { type: String, default: 'presentingProblem' },
  noteScoped:Boolean, chartSet:Boolean, staged:Object, encounterRows:Array, dateOfService: String, filterDiagnoses: Function, peerSave: Object, medicationFallback: Object, diagnosisFallback: Array
});
const emit = defineEmits(['saved', 'dirty', 'loaded', 'edit-problem','staged']);
const heading = computed(() => ({ presentingProblem: 'Presenting problem', diagnoses: 'Diagnoses', medications: 'Medications' })[props.mode]);
const emptyMedications = () => ({ items: [], commentsHtml: '' });
const busy = ref(false), loaded = ref(false), conflict = ref(false), problem = ref(''), diagnoses = ref([]), medications = ref(emptyMedications());
const query = ref(''), revision = ref(0), error = ref(''), notice = ref('');
const baseline = ref(null);
const savedPresentingProblem = ref('');
const sourceOnly=ref(false), newerSet=ref(null), rebasePending=ref(false);
const removals=ref([]), publish=ref(false), baseFingerprint=ref('');
function removeDiagnosis(index) {
  const [row]=diagnoses.value.splice(index,1);
  if ((props.chartSet || props.noteScoped) && JSON.parse(baseline.value).some(item=>item.icd10Code===row.icd10Code)) removals.value.push({row,index,reason:''});
}
function undo(item) {
  diagnoses.value.splice(item.index,0,item.row);
  removals.value=removals.value.filter(removed=>removed!==item);
}
let sequence = 0;
const path = computed(() => `/medical-billing/clients/${props.clientId}/clinical-context`);
const current = computed(() => {
  if (props.mode === 'medications') return medications.value;
  if (props.mode === 'diagnoses') return diagnoses.value.map((diagnosis, index) => ({ ...diagnosis, isPrimary: index === 0 }));
  return problem.value;
});
const dirty = computed(() => baseline.value !== null && JSON.stringify(current.value) !== baseline.value);
const canSave=computed(() => !newerSet.value && (dirty.value || sourceOnly.value || rebasePending.value || (props.noteScoped && props.staged && publish.value !== !!props.staged.publish)));
function useReviewedBaseline() {
  if (!newerSet.value) return;
  revision.value=newerSet.value.revision;
  baseFingerprint.value=newerSet.value.baseFingerprint;
  const omitted=newerSet.value.diagnoses.filter(row=>!diagnoses.value.some(proposed=>proposed.icd10Code===row.icd10_code));
  for (const row of omitted) if (!removals.value.some(item=>item.row.icd10Code===row.icd10_code)) {
    removals.value.push({row:{icd10Code:row.icd10_code,description:row.description,justification:row.justification},index:diagnoses.value.length,reason:props.staged?.removalReasons?.[row.icd10_code] || ''});
  }
  newerSet.value=null; rebasePending.value=true;
}
async function compareCurrent() {
  const own=sequence;
  try {
    const {data}=await api.get(path.value,{params:{agencyId:props.agencyId},skipGlobalLoading:true});
    if (own===sequence) { newerSet.value=data; error.value=''; conflict.value=false; }
  } catch { if (own===sequence) error.value='Could not load the newer chart set.'; }
}
watch(dirty, value => emit('dirty', value));
watch(() => props.peerSave, value => {
  if (loaded.value && !dirty.value && value?.field !== props.mode && Number(value?.revision) > revision.value) revision.value = Number(value.revision);
});
watch(() => [props.presentingProblem, props.presentingProblemOverride], ([value, override]) => {
  if (props.mode !== 'presentingProblem' || dirty.value) return;
  problem.value = override ?? (savedPresentingProblem.value || value || '');
  baseline.value = JSON.stringify(problem.value);
});

function apply(data) {
  sourceOnly.value=props.chartSet && data.diagnoses?.some(row => !row.id);
  newerSet.value=null; rebasePending.value=false;
  revision.value = Number(data.revision) || 0;
  savedPresentingProblem.value = data.presentingProblem || '';
  problem.value = props.presentingProblemOverride ?? (savedPresentingProblem.value || props.presentingProblem || '');
  const staged = props.noteScoped && props.staged?.clientId===Number(props.clientId) ? props.staged : null;
  baseFingerprint.value = staged?.baseFingerprint || data.baseFingerprint || '';
  if (staged) {
    if (staged.revision !== revision.value || staged.baseFingerprint !== data.baseFingerprint) newerSet.value=data;
    revision.value=staged.revision;
  }
  removals.value=[]; publish.value=staged?.publish===true;
  const currentDiagnoses = staged?.rows || props.encounterRows || (data.diagnoses?.length || data.diagnosesExplicitlySet ? data.diagnoses : props.diagnosisFallback);
  diagnoses.value = (currentDiagnoses || []).map(diagnosis => ({
    ...(diagnosis.id ? {id:diagnosis.id} : {}), icd10Code: diagnosis.icd10_code || diagnosis.icd10Code, ...(/^F43\.2/.test(diagnosis.icd10_code) ? {stressorEventMonth:diagnosis.stressorEventMonth || diagnosis.stressor_event_month || diagnosis.review?.stressor_event_month || ''} : {}), description: diagnosis.description || '', justification: diagnosis.justification || ''
  }));
  const list = data.medications || props.medicationFallback;
  medications.value = {
    items: (list?.items || []).map(medication => ({ ...medication })),
    commentsHtml: list?.commentsHtml || ''
  };
  baseline.value = JSON.stringify(current.value);
  loaded.value = true;
}

async function load() {
  const own = ++sequence;
  if (!Number(props.agencyId) || !Number(props.clientId)) return;
  const previousProblem = problem.value;
  busy.value = true;
  error.value = '';
  conflict.value = false;
  try {
    const { data } = await api.get(path.value, { params: { agencyId: props.agencyId }, skipGlobalLoading: true });
    if (own !== sequence) return;
    const pendingProblem = problem.value;
    apply(data);
    if (props.mode === 'presentingProblem' && pendingProblem !== previousProblem) problem.value = pendingProblem;
    emit('loaded', data);
  } catch (failure) {
    if (own === sequence) error.value = failure.response?.data?.error?.message || 'Could not load the chart section.';
  } finally {
    if (own === sequence) busy.value = false;
  }
}

watch(() => [props.agencyId, props.clientId, props.mode], () => {
  loaded.value = false;
  notice.value = '';
  query.value = '';
  savedPresentingProblem.value = '';
  problem.value = props.presentingProblemOverride ?? (props.presentingProblem || '');
  diagnoses.value = [];
  medications.value = emptyMedications();
  baseline.value = JSON.stringify(current.value);
  void load();
}, { immediate: true });
onBeforeUnmount(() => sequence++);

async function reloadCurrent() {
  if (dirty.value && !window.confirm('Discard your unsaved changes and reload this chart section?')) return;
  await load();
  if (loaded.value && !error.value && props.mode === 'presentingProblem') emit('edit-problem', problem.value);
}

function editProblem(value) {
  problem.value = value;
  emit('edit-problem', value);
}
function addDiagnosis(row) {
  if (!loaded.value || busy.value || props.disabled || diagnoses.value.some(diagnosis => diagnosis.icd10Code === row.code)) return;
  const removed=removals.value.find(item=>item.row.icd10Code===row.code);
  if(removed) { undo(removed); query.value=''; return; }
  diagnoses.value.push({ icd10Code: row.code, description: row.description, justification: '' });
  query.value = '';
}
function reset() {
  removals.value=[]; publish.value=props.staged?.publish===true;
  const original = JSON.parse(baseline.value);
  if (props.mode === 'medications') medications.value = original;
  else if (props.mode === 'diagnoses') diagnoses.value = original.map(({ isPrimary, ...diagnosis }) => diagnosis);
  else editProblem(original);
  error.value = '';
  notice.value = '';
}
async function save() {
  if (!canSave.value || !loaded.value || busy.value || props.disabled) return;
  const own = sequence;
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const removalReasons = Object.fromEntries(removals.value.map(({row,reason})=>[row.icd10Code,reason]));
    if (removals.value.some(item=>!item.reason)) { error.value='Choose a reason for each removed diagnosis.'; return; }
    if (props.chartSet || props.noteScoped) {
      const codes=current.value.map(row=>row.icd10Code).join(', ') || 'No diagnoses';
      const destination=props.noteScoped ? (publish.value ? 'Use this set in the note and update diagnoses on file at signature?' : 'Use this set only in this note?') : 'Save this set as current for the chart?';
      if (!window.confirm(destination+'\n'+codes)) return;
    }
    if (props.noteScoped) {
      const previousReasons=Object.fromEntries(Object.entries(props.staged?.removalReasons || {}).filter(([code])=>!current.value.some(row=>row.icd10Code===code)));
      const rows=current.value.map(row=>({...((row.id) ? {id:row.id} : {}),icd10_code:row.icd10Code,description:row.description,justification:row.justification,is_primary:row.isPrimary?1:0,stressorEventMonth:row.stressorEventMonth || null}));
      emit('staged',{rows,publish:publish.value,revision:revision.value,clientId:Number(props.clientId),baseFingerprint:baseFingerprint.value,removalReasons:{...previousReasons,...removalReasons}});
      baseline.value=JSON.stringify(current.value); rebasePending.value=false; removals.value=[]; notice.value='Diagnosis edits saved in this note draft.'; return;
    }
    const { data } = await api.patch(path.value, {
      ...(props.chartSet ? {baseFingerprint:baseFingerprint.value,removalReasons} : {}),
      agencyId: Number(props.agencyId), revision: revision.value, [props.mode]: current.value
    }, { skipGlobalLoading: true });
    if (own !== sequence) return;
    apply(data);
    emit('saved', data);
    notice.value = 'Saved to the client file.';
  } catch (failure) {
    if (own === sequence) {
      error.value = failure.response?.data?.error?.message || 'Could not save the chart section.';
      conflict.value = failure.response?.status === 409;
    }
  } finally {
    if (own === sequence) busy.value = false;
  }
}
</script>

<style scoped>
.clinical-context { border: 1px solid #cbdbe6; border-radius: 10px; padding: 14px; margin: 12px 0; background: #fff; color: #193a54; }
h2 { display: flex; gap: 8px; align-items: center; margin: 0 0 8px; font-size: 1.05rem; }
label { display: grid; gap: 6px; margin: 8px 0; }
textarea { font: inherit; width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #a9bdcf; border-radius: 7px; }
button { font: inherit; border: 1px solid #a9bdcf; border-radius: 7px; padding: 7px 10px; background: white; color: inherit; cursor: pointer; }
.context-actions { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
article { padding: 10px 0; border-top: 1px solid #cbdbe6; }
article span, article button { margin-left: 8px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
</style>
