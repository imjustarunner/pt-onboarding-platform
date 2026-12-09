<template>
  <div class="cnd-panel">
    <div class="cnd-header">
      <div>
        <h2 class="cnd-title">{{ manualGroup ? 'Merge selected accounts' : 'Possible duplicates' }}</h2>
        <p class="cnd-sub">
          {{ manualGroup ? 'Compare the selected charts and choose which chart to keep.' : 'Compare charts flagged by name or by initials and birth date.' }}
        </p>
      </div>
      <button v-if="manualGroup" type="button" class="btn btn-secondary btn-sm" :disabled="merging" @click="$emit('close')">Close</button>
      <div v-else class="cnd-merge-controls">
        <label v-if="directoryAgency === undefined">Agency
          <select v-model="agencyFilter" :disabled="merging">
            <option :value="null">All agencies</option>
            <option v-for="agency in agencies" :key="agency.id" :value="agency.id">{{ agency.name }}</option>
          </select>
        </label>
        <label class="cnd-include"><input v-model="includeArchived" type="checkbox" :disabled="merging" /> Include inactive / archived clients</label>
        <DirectorySortControls v-model:field="groupSort" v-model:order="groupOrder" :fields="groupSortFields" label="Sort duplicate groups" />
      </div>
    </div>

    <div v-if="mergeError" ref="mergeAlert" class="cnd-merge-alert" role="alert" tabindex="-1">
      <strong>{{ mergeError }}</strong>
      <span v-if="mergeRequestId">Request reference: {{ mergeRequestId }}</span>
      <button v-if="activeMergeGroup && mergePreview" type="button" class="btn btn-secondary btn-sm" :disabled="merging" @click="reviewMerge(activeMergeGroup)">Refresh comparison</button>
    </div>
    <div v-if="linkedAgencyCharts.length" class="cnd-merge-review" role="status">
      <p>Linked as the same client. Original chart histories, appointments, and documents are retained. Open either chart to use the chart switcher in the client profile.</p>
      <div class="cnd-merge-controls">
        <button v-for="chart in linkedAgencyCharts" :key="chart.id" type="button" class="cnd-open" @click="$emit('open-client', chart)">Open {{ chart.agency_name || 'agency' }} chart</button>
      </div>
    </div>
    <div v-if="combinedChart" class="cnd-merge-review" role="status">
      <p>The client records were merged into chart #{{ combinedChart.id }}.</p>
      <button type="button" class="cnd-open" @click="$emit('open-client', combinedChart)">Open combined chart</button>
    </div>
    <details v-if="retainedSources.length" class="cnd-merge-controls">
      <summary>Original archived charts and audit history</summary>
      <button v-for="chart in retainedSources" :key="chart.id" type="button" class="cnd-open" @click="$emit('open-client',chart)">View retained chart #{{ chart.id }}</button>
    </details>
    <p v-if="loading" class="cnd-empty">Scanning client records…</p>
    <p v-else-if="error" class="cnd-error">{{ error }}</p>
    <p v-else-if="!visibleGroups.length && !linkedAgencyCharts.length && !combinedChart" class="cnd-empty">No unresolved duplicate candidates found.</p>

    <div v-else class="cnd-groups">
      <article v-for="group in visibleGroups" :key="group.key" class="cnd-group">
        <header class="cnd-group-head">
          <div>
            <strong class="cnd-name">{{ displayName(group) }}</strong>
            <span class="cnd-count">{{ group.memberCount }} records</span>
          </div>
          <span class="cnd-confidence" :class="`cnd-confidence--${group.confidence}`">
            {{ confidenceLabel(group) }}
          </span>
        </header>
        <table class="cnd-table">
          <thead>
            <tr>
              <th>Compare</th><th>Name</th>
              <th>Initials</th>
              <th>Agency</th>
              <th>School / program</th>
              <th>DOB</th>
              <th>Status</th>
              <th>Provider</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="member in group.members" :key="member.id">
              <td>
                <input
                  v-if="!manualGroup && canCompareChart(member)"
                  type="checkbox"
                  :aria-label="`Compare chart ${member.id}`"
                  :checked="selectedCharts(group).includes(member)"
                  :disabled="merging || mergeBusy"
                  @change="chooseChart(group, member, $event.target.checked)"
                />
              </td>
              <td>{{ member.full_name || '—' }}</td>
              <td>{{ member.initials || '—' }}</td>
              <td>{{ member.agency_name || '—' }}</td>
              <td>{{ member.organization_name || '—' }}</td>
              <td>{{ formatDob(member.date_of_birth) }}</td>
              <td>{{ member.client_status_label || member.status || '—' }}</td>
              <td>{{ member.provider_name || '—' }}</td>
              <td>
                <button type="button" class="cnd-open" :disabled="merging" @click="$emit('open-client', member)">Open</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="mergeGroupKey !== group.key" class="cnd-merge-controls">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="merging || mergeBusy || selectedCharts(group).length < 2" @click="reviewMerge(group)">{{ isCrossAgency(group) ? 'Review chart link' : 'Review merge' }}</button>
        </div>
        <section v-if="mergeGroupKey === group.key" class="cnd-merge-review" aria-label="Review client merge">
          <p v-if="mergeBusy" role="status">Loading comparison…</p>
          <template v-if="mergePreview?.crossAgency">
            <div v-if="mergePreview.schoolLink" class="cnd-school-plan"><p>Both school charts contain protected appointment or clinical evidence. Link them as the same person while retaining both original histories.</p><p>Verify birth date: {{ mergePreview.schoolLink.identity.birthDate || 'Missing — save a verified birth date before linking' }}.</p><p v-if="mergePreview.schoolLink.identity.missingBirthDate">A chart is missing its birth date. Verify it against the original school/enrollment records before confirming.</p></div>
            <p v-if="mergePreview.preserveClinicalCharts && !mergePreview.schoolLink">Signed clinical records stay on their original charts. These charts will appear as one person with each affiliation and provider available through the chart switcher. Existing guardian accounts are retained on both charts when their permissions agree.</p>
            <h3>{{ mergePreview.schoolLink ? 'Link original school charts' : mergePreview.preserveClinicalCharts ? 'Link these clinical charts' : 'Link these agency charts' }}</h3>
            <p v-if="mergePreview.schoolLink">Each original chart keeps its care status and paperwork history. Open either chart to switch between the linked histories. Existing guardian access is retained when its permissions agree.</p>
            <p v-else>Open either chart to switch between agencies you have access to. Each agency keeps its own records, assignments, and portal permissions.</p>
            <ul><li v-for="record in mergePreview.records" :key="record.id">{{ record.agency_name }} · Chart #{{ record.id }}</li></ul>
            <label class="cnd-include"><input v-model="identityConfirmed" type="checkbox" /> {{ mergePreview.schoolLink ? 'I verified the identity and birth date against the original school/enrollment records and confirmed these are the same person.' : 'I compared the records and confirmed they are the same person.' }}</label>
            <div class="cnd-merge-controls"><button type="button" class="btn btn-secondary btn-sm" :disabled="merging" @click="cancelMerge">Cancel</button><button type="button" class="btn btn-primary btn-sm" :disabled="!identityConfirmed || merging || (!!mergePreview.schoolLink && !mergePreview.schoolLink.identity.birthDate)" @click="applyMerge(group)">{{ merging ? 'Linking…' : mergePreview.schoolLink ? 'Link original school charts' : 'Link agency charts' }}</button></div>
          </template>
          <template v-else-if="mergePreview">
            <h3>Review the combined client record</h3>
            <div v-if="mergePreview.schoolReconciliation" class="cnd-school-plan" role="status">
              <p>Choose the value to keep for each field below. The suggested status comes from the older school chart when it is still active.</p>
              <p v-if="mergePreview.schoolReconciliation.keeper?.requiredKeepId">Keeping chart #{{ mergePreview.schoolReconciliation.keeper.requiredKeepId }} to preserve its existing appointment or finalized clinical evidence. Older school care status and newer update work are retained together.</p>
              <p v-if="mergePreview.schoolReconciliation.keeper?.blocked" role="alert">Both charts have protected appointment or clinical evidence. Retain both original charts and review their chart links before combining them.</p>
              <p v-if="mergePreview.schoolReconciliation.serviceSourceId">Overlapping service enrollments use the older school care settings from chart #{{ mergePreview.schoolReconciliation.serviceSourceId }}. Additional services and providers are retained.</p>
              <section v-if="mergePreview.schoolReconciliation.staffAccess?.overlaps" aria-label="School staff access after merge">
                <p>Overlapping school staff access retains the narrower permission level and any revocation. Merging does not grant additional consent.</p>
                <ul><li v-for="staff in mergePreview.schoolReconciliation.staffAccess.items" :key="`${staff.schoolId}:${staff.staffId}`">Staff #{{ staff.staffId }} · {{ staff.active ? staff.level : 'Access revoked / inactive' }}</li></ul>
              </section>
              <p>School: {{ mergePreview.schoolReconciliation.careSource.school || 'Retain school links' }} · Provider: {{ mergePreview.schoolReconciliation.careSource.provider || 'Not assigned' }}. School/provider assignments and service days are preserved.</p>
              <p>Bring up to date: retain work from chart #{{ mergePreview.schoolReconciliation.updateSource.id }}{{ mergePreview.schoolReconciliation.updateSource.complete ? ' · Completed' : '' }}. Imported records, private files and guardian links are retained.</p>
              <details v-if="mergePreview.schoolReconciliation.yearDispositions?.length">
                <summary>School-year records retained</summary>
                <ul><li v-for="year in mergePreview.schoolReconciliation.yearDispositions" :key="year.schoolYear">{{ year.schoolYear }} · Spring from chart #{{ year.springSourceId }} · Fall from chart #{{ year.fallSourceId }}</li></ul>
              </details>
              <section v-if="mergePreview.schoolReconciliation.paperwork?.items?.length" aria-label="Combined paperwork checklist">
                <h4>Combined paperwork checklist</h4>
                <p>Overlapping categories use chart #{{ mergePreview.schoolReconciliation.paperwork.updateSourceId }}, the selected update chart. Categories found on only one chart are retained. Original source checklists and paperwork history are retained.</p>
                <ul><li v-for="item in mergePreview.schoolReconciliation.paperwork.items" :key="item.paperworkStatusId">{{ item.label }}: {{ item.isNeeded ? 'Needed' : 'Received' }} · Chart #{{ item.sourceClientId }}</li></ul>
              </section>
              <label v-if="mergePreview.schoolReconciliation.updateOptions?.length">Update work to use when sections overlap<select :value="String(mergePreview.schoolReconciliation.updateSource.id)" :disabled="merging||mergeBusy" @change="chooseUpdateSource(group,$event.target.value)"><option v-for="option in mergePreview.schoolReconciliation.updateOptions" :key="option.id" :value="String(option.id)">Chart #{{ option.id }}{{ option.complete ? ' · Completed update' : '' }}</option></select></label>
              <p v-if="mergePreview.schoolReconciliation.identity.missingBirthDate">A birth date is missing on a chart. Verify the shown birth date against the original school and enrollment records before confirming this pair.</p>
              <p v-if="!mergePreview.schoolReconciliation.identity.birthDate" role="alert">Save a verified birth date on one chart before merging this pair.</p>
            </div>
            <p v-else>Current school, office, and provider assignments stay with the record you keep. Prior program affiliations remain in its history. Uploaded enrollment documents and guardian links are retained.</p>

            <p>All retained affiliations and provider assignments appear on the combined client record. Existing guardian accounts stay linked with their reviewed permissions. Signed clinical versions, signatures, submitted claim payloads, and enrollment files retain their original evidence. The reviewed merge consolidates their chart associations into the chart you keep.</p>
            <section v-if="mergePreview.retention?.length" aria-label="Records retained in merge">
              <h4>Records retained from each chart</h4>
              <table class="cnd-table"><thead><tr><th>Records</th><th v-for="chart in [mergePreview.keep,...mergePreview.others]" :key="chart.id">Chart #{{ chart.id }}</th></tr></thead>
              <tbody><tr v-for="row in mergePreview.retention" :key="row.label"><th>{{ row.label }}</th><td v-for="count in row.counts" :key="count.clientId">{{ count.count }}</td></tr></tbody></table>
              <template v-if="mergePreview.currentTreatmentPlans?.length">
                <p>Each author's newest approved plan remains current. Other plans remain in history; provider documentation defaults are retained.</p>
                <ul><li v-for="plan in mergePreview.currentTreatmentPlans" :key="plan.id">{{ plan.title || `Treatment plan #${plan.id}` }} from chart #{{ plan.client_id }}</li></ul>
              </template>
              <p v-else-if="mergePreview.currentTreatmentPlan">Current treatment plan: #{{ mergePreview.currentTreatmentPlan.id }} from chart #{{ mergePreview.currentTreatmentPlan.client_id }}.</p>
              <p v-else>No active treatment plan was found. Existing drafts remain available for clinical review.</p>
            </section>
            <RecordFieldComparison :sources="comparisonSources(group)" :rows="comparisonRows" :disabled="merging || mergeBusy"
              @choose="(field, id) => fieldChoices[field] = Number(id)">
              <template #source="{ source }">
                <button type="button" class="cnd-open" :disabled="merging || mergeBusy || Number(keepByGroup[group.key]) === Number(source.id) || (!!mergePreview.schoolReconciliation?.keeper?.requiredKeepId && Number(source.id)!==Number(mergePreview.schoolReconciliation.keeper.requiredKeepId))" @click="retainChart(group, source.id)">
                  {{ Number(keepByGroup[group.key]) === Number(source.id) ? 'Chart to keep' : 'Keep this chart' }}
                </button>
              </template>
            </RecordFieldComparison>
            <fieldset v-if="mergePreview.guardianAccessDifferences?.length"><legend>Guardian access differs</legend><p v-for="row in mergePreview.guardianAccessDifferences" :key="`${row.sourceClientId}-${row.guardianUserId}`">{{ row.name }} · Current record: {{ row.currentAccessEnabled ? 'enabled' : 'pending / off' }} · Prior record: {{ row.priorAccessEnabled ? 'enabled' : 'off' }}</p><label><input v-model="keepCurrentGuardianAccess" type="checkbox" /> Retain the current record’s exact guardian access and keep prior permissions in audit history.</label></fieldset>
            <fieldset v-if="priorPrograms.length"><legend>Completed programs</legend><label v-for="program in priorPrograms" :key="program.organization_id"><input v-model="completedOrganizationIds" type="checkbox" :value="Number(program.organization_id)" /> {{ program.organization_name }} — retain as completed</label></fieldset>
            <label class="cnd-include"><input v-model="identityConfirmed" type="checkbox" /> {{ mergePreview.schoolReconciliation?.identity.requiresSourceVerification ? 'I verified the identity and birth date against the original school/enrollment records and confirmed these are the same person.' : 'I compared the records and confirmed they are the same person.' }}</label>
            <div class="cnd-merge-controls"><button type="button" class="btn btn-secondary btn-sm" :disabled="merging" @click="cancelMerge">Cancel</button><button type="button" class="btn btn-primary btn-sm" :disabled="!identityConfirmed || (mergePreview.guardianAccessDifferences?.length && !keepCurrentGuardianAccess) || merging || mergeBusy || mergePreview.schoolReconciliation?.keeper?.blocked || (!!mergePreview.schoolReconciliation && !mergePreview.schoolReconciliation.identity.birthDate)" @click="applyMerge(group)">{{ merging ? 'Merging…' : 'Merge client records' }}</button></div>
          </template>
          <div v-if="mergeError && !mergePreview" class="cnd-merge-controls">
            <button v-for="chart in selectedCharts(group)" :key="chart.id" type="button" class="btn btn-secondary btn-sm"
              @click="retainChart(group, chart.id)">{{ Number(keepByGroup[group.key]) === Number(chart.id) ? 'Retry comparison' : `Keep chart #${chart.id}` }}</button>
            <button v-if="!manualGroup" type="button" class="btn btn-secondary btn-sm" @click="cancelMerge">Cancel</button>
          </div>
        </section>
      </article>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import api from '../../services/api';
import DirectorySortControls from './DirectorySortControls.vue';
import { sortDirectoryRows } from '../../utils/directorySort.js';
import RecordFieldComparison from './clientChart/RecordFieldComparison.vue';

const emit = defineEmits(['open-client', 'merged', 'close', 'busy']);

const groups = ref([]);
const linkedAgencyCharts = ref([]);
const agencies = ref([]);
const props = defineProps({ directoryAgency: String, selectedRecords: Array });
const manualGroup = computed(() => props.selectedRecords?.length >= 2 && props.selectedRecords.length <= 20
  ? { key: 'selected-records', memberCount: props.selectedRecords.length, members: props.selectedRecords }
  : null);
const combinedChart = ref(null);
const retainedSources=ref([]);
const groupSort = ref('confidence');
const groupOrder = ref('asc');
const groupSortFields = {
  confidence: { label: 'Match strength', value: group => ({ high: 0, medium: 1, low: 2 })[group.confidence] },
  name: { label: 'Name / initials', value: group => displayName(group) },
  agency: { label: 'Agency', value: group => group.members[0]?.agency_name },
  organization: { label: 'Affiliation', value: group => group.members[0]?.organization_name },
  dob: { label: 'Birth date', value: group => group.members[0]?.date_of_birth },
  status: { label: 'Client status', value: group => group.members[0]?.client_status_label || group.members[0]?.status },
  provider: { label: 'Provider', value: group => group.members[0]?.provider_name },
  updated: { label: 'Last updated', value: group => Math.max(...group.members.map(row => Date.parse(row.updated_at || row.created_at || '') || 0)) },
  records: { label: 'Number of charts', value: group => group.memberCount }
};
const visibleGroups = computed(() => {
  if (manualGroup.value) return combinedChart.value || linkedAgencyCharts.value.length ? [] : [manualGroup.value];
  return sortDirectoryRows(groups.value, groupSortFields[groupSort.value].value, groupOrder.value);
});
const scopedAgency = computed(() => props.directoryAgency === 'all' ? null : (props.directoryAgency || agencyFilter.value));
const agencyFilter = ref(null);
const keepByGroup = reactive({}), fieldChoices = reactive({});
const keepCurrentGuardianAccess=ref(false);
const updateChoiceId=ref(null);
let reviewGeneration=0;
const mergeGroupKey = ref(null), mergePreview = ref(null), mergeError = ref(''), mergeBusy = ref(false), merging = ref(false), identityConfirmed = ref(false), completedOrganizationIds = ref([]);
const mergeAlert=ref(null),mergeRequestId=ref('');
const activeMergeGroup=computed(()=>visibleGroups.value.find(group=>group.key===mergeGroupKey.value));
async function showMergeError(error,fallback){
  mergeError.value=error?.response?.data?.error?.message || error?.message || fallback;
  const reference=error?.response?.headers?.['x-request-id'];
  mergeRequestId.value=typeof reference==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(reference)?reference:'';
  await nextTick();
  mergeAlert.value?.focus({preventScroll:true});
  mergeAlert.value?.scrollIntoView?.({block:'nearest'});
}
const priorPrograms = computed(() => [...new Map((mergePreview.value?.affiliations || []).filter(row => ['program','clinical'].includes(String(row.organization_type).toLowerCase()) && !(Number(row.client_id) === Number(mergePreview.value?.keep.id) && Number(row.is_primary) === 1)).map(row => [Number(row.organization_id),row])).values()]);
const comparisonRows = computed(() => (mergePreview.value?.fields || []).map(field => {
  const keepId = mergePreview.value.keep.id;
  return {
    key: field.key,
    label: field.label || field.key,
    values: field.displayValues || Object.fromEntries([[keepId, field.keepValue], ...field.otherValues.map(other => [other.id, other.value])]),
    selected: fieldChoices[field.key] ?? field.chosenSourceId ?? keepId,
    locked: field.locked === true,
    unavailable: field.unavailable
  };
}));
function comparisonSources(group) {
  return [mergePreview.value.keep, ...mergePreview.value.others].map(chart => {
    const member = group.members.find(row => Number(row.id) === Number(chart.id)) || chart;
    const updated = new Date(member.updated_at || member.created_at || '');
    return { id: chart.id, label: `Chart #${chart.id}`,
      detail: [member.organization_name, Number.isFinite(+updated) ? `Updated ${updated.toLocaleDateString()}` : ''].filter(Boolean).join(' · ') };
  });
}
const isSchoolReviewChart = row => row.client_type === 'school' || row.organization_type === 'school'
  || row.has_school_assignment;
const canCompareChart = row => !row.merged_into_client_id;
function mostRecentChart(members) {
  const school=members.filter(row=>isSchoolReviewChart(row));
  if(school.length&&new Set(members.map(row=>Number(row.agency_id))).size===1){
    const stamp=row=>Date.parse(row.submission_date||row.created_at||'')||Infinity;
    return [...school].sort((a,b)=>stamp(a)-stamp(b)||Number(a.id)-Number(b.id))[0].id;
  }
  const timestamp = row => Date.parse(row.updated_at || row.created_at || '') || 0;
  return [...members].sort((a, b) => Number(String(a.status).toUpperCase()==='ARCHIVED')-Number(String(b.status).toUpperCase()==='ARCHIVED') || timestamp(b) - timestamp(a) || Number(Boolean(b.provider_name)) - Number(Boolean(a.provider_name)) || Number(a.id) - Number(b.id))[0]?.id ?? null;
}
const checkedCharts = reactive({});
const selectedCharts = group => group.members.filter(member => canCompareChart(member)
  && (checkedCharts[group.key] || []).includes(Number(member.id)));
function isCrossAgency(group) {
  return new Set(selectedCharts(group).map(member => Number(member.agency_id))).size > 1;
}
function chooseChart(group, member, checked) {
  const ids = selectedCharts(group).map(row => Number(row.id)).filter(id => id !== Number(member.id));
  if (checked) ids.push(Number(member.id));
  checkedCharts[group.key] = ids;
  keepByGroup[group.key] = mostRecentChart(group.members.filter(row => ids.includes(Number(row.id))));
  cancelMerge();
}
function cancelMerge() { Object.keys(fieldChoices).forEach(key => delete fieldChoices[key]); reviewGeneration++;mergeGroupKey.value=null;mergePreview.value=null;mergeError.value='';mergeRequestId.value='';identityConfirmed.value=false;mergeBusy.value=false;updateChoiceId.value=null; }
async function reviewMerge(group) {
  const generation=++reviewGeneration;
  if (mergeGroupKey.value !== group.key) Object.keys(fieldChoices).forEach(key => delete fieldChoices[key]);
  mergeGroupKey.value=group.key;mergeBusy.value=true;mergeError.value='';mergeRequestId.value='';
  keepCurrentGuardianAccess.value = false;
  mergePreview.value = null;
  identityConfirmed.value = false;
  completedOrganizationIds.value = [];
  const selected=selectedCharts(group);
  const schoolReconciliation=!isCrossAgency(group)&&selected.some(row=>isSchoolReviewChart(row));
  try {
    const compare=keepId=>api.post('/clients/merge/preview',{keepId,sourceIds:selected.map(row=>Number(row.id)).filter(id=>id!==keepId),fieldChoices:{...fieldChoices},...(schoolReconciliation?{schoolReconciliation:true}:{}),...(updateChoiceId.value?{schoolUpdateSourceId:Number(updateChoiceId.value)}:{})},{skipGlobalLoading:true});
    let {data}=await compare(Number(keepByGroup[group.key]));
    if(generation!==reviewGeneration)return;
    const required=Number(data.schoolReconciliation?.keeper?.requiredKeepId);
    if(required && required!==Number(keepByGroup[group.key]) && selected.some(row=>Number(row.id)===required)){
      keepByGroup[group.key]=required;
      ({data}=await compare(required));
    }
    if(generation===reviewGeneration)mergePreview.value=data;
  }
  catch(e){if(generation===reviewGeneration)await showMergeError(e,'Unable to load the merge comparison.');}
  finally{if(generation===reviewGeneration)mergeBusy.value=false;}
}
async function retainChart(group, id) {
  keepByGroup[group.key] = Number(id);
  await reviewMerge(group);
}
async function chooseUpdateSource(group,id){updateChoiceId.value=Number(id);await reviewMerge(group);}
async function applyMerge(group) {
  if(!identityConfirmed.value || merging.value)return;
  merging.value=true;mergeError.value='';mergeRequestId.value='';
  emit('busy', true);
  try {
    const keepId = Number(keepByGroup[group.key]);
    const crossAgency = mergePreview.value.crossAgency;
    const chartsToLink = crossAgency ? selectedCharts(group) : [];
    const payload = crossAgency
      ? { keepId, sourceIds: mergePreview.value.records.map(row => Number(row.id)).filter(id => id !== keepId), confirmIdentity: true,
        ...(mergePreview.value.schoolLink?{confirmSchoolIdentity:true,schoolLinkReviewToken:mergePreview.value.schoolLink.previewToken}:{}) }
      : { keepId, sourceIds: mergePreview.value.others.map(row => row.id), fieldChoices: { ...fieldChoices }, completedOrganizationIds: completedOrganizationIds.value, ...(mergePreview.value.retentionReviewToken ? {retentionReviewToken:mergePreview.value.retentionReviewToken} : {}), guardianAccessResolution: keepCurrentGuardianAccess.value ? 'keep_current' : null,
        ...(mergePreview.value.schoolReconciliation?{schoolReconciliation:true,confirmSchoolIdentity:true,schoolPreviewToken:mergePreview.value.schoolReconciliation.previewToken,...(updateChoiceId.value?{schoolUpdateSourceId:Number(updateChoiceId.value)}:{})}:{}) };
    const { data } = await api.post('/clients/merge', payload, { skipGlobalLoading: true });
    if(!crossAgency && (data?.ok!==true || data?.result?.linked===true || (data?.result?.keepId!=null && Number(data.result.keepId)!==keepId)))throw Error('The combined chart could not be verified. Refresh the comparison before continuing.');
    if (crossAgency) {
      if (data?.result?.linked !== true) throw Error('The agency chart link could not be confirmed.');
      linkedAgencyCharts.value = chartsToLink;
    }
    if (!crossAgency) combinedChart.value = {...group.members.find(row => Number(row.id) === keepId),
      ...Object.fromEntries((mergePreview.value.fields||[]).map(field=>[field.key,field.chosenValue])),
      ...(mergePreview.value.schoolReconciliation?{client_status_label:(mergePreview.value.schoolReconciliation.lifecycleSource || mergePreview.value.schoolReconciliation.careSource).status,provider_name:mergePreview.value.schoolReconciliation.careSource.provider}:{})};
    if(!crossAgency)retainedSources.value=group.members.filter(row=>Number(row.id)!==keepId).map(row=>({...row,status:'ARCHIVED'}));
    cancelMerge();
    if (!manualGroup.value) await loadGroups();
    emit('merged');
  }
  catch(e){await showMergeError(e,'The merge could not finish. Your review is still here.');}
  finally{merging.value=false;emit('busy', false);}
}
const loading = ref(false);
const error = ref('');
const includeArchived = ref(true);
let scan = 0;

function displayName(group) {
  const fullName = String(group?.members?.[0]?.full_name || group?.members?.[0]?.initials || '').trim();
  if (fullName) return fullName;
  const first = String(group?.firstName || '');
  const last = String(group?.lastName || '');
  return `${first} ${last}`.trim().replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function confidenceLabel(group) {
  if (group === manualGroup.value) return 'Selected charts';
  if (group.evidence === 'initials_and_birth_date') return 'Same initials and birth date';
  if (group.evidence === 'school_initials_missing_birth_date') return 'Same school and initials · birth date needs review';
  if (group.confidence === 'high') return 'Same name and birth date';
  if (group.confidence === 'medium') return 'Same name and affiliation';
  return 'Matching full name';
}

function formatDob(value) {
  const raw = String(value || '').trim();
  if (!raw) return '—';
  return raw.slice(0, 10);
}

async function loadGroups() {
  const currentScan = ++scan;
  loading.value = true;
  error.value = '';
  try {
    const res = await api.get('/clients/name-duplicates', {
      params: { ...(scopedAgency.value ? { agencyId: scopedAgency.value } : {}), includeArchived: includeArchived.value },
      skipGlobalLoading: true
    });
    if (currentScan !== scan) return;
    agencies.value = res.data?.agencies || [];
    groups.value = Array.isArray(res.data?.groups) ? res.data.groups : [];
    for (const group of groups.value) {
      const active = group.members.filter(canCompareChart);
      checkedCharts[group.key] = active.length >= 2 && active.length <= 20 ? active.map(row => Number(row.id)) : [];
      keepByGroup[group.key] = mostRecentChart(active);
    }
  } catch (e) {
    if (currentScan !== scan) return;
    groups.value = [];
    error.value = e?.response?.data?.error?.message || 'Could not scan for name duplicates.';
  } finally {
    if (currentScan === scan) loading.value = false;
  }
}

watch([scopedAgency, includeArchived], () => {
  if (manualGroup.value) return;
  linkedAgencyCharts.value = [];
  cancelMerge();
  return loadGroups();
}, { immediate: true });
watch(manualGroup, group => {
  if (!group) return;
  updateChoiceId.value=null;
  checkedCharts[group.key] = group.members.map(row => Number(row.id));
  keepByGroup[group.key] = mostRecentChart(group.members);
  reviewMerge(group);
}, { immediate: true });

defineExpose({ loadGroups, groups });
</script>

<style scoped>
.cnd-panel { display: grid; gap: 16px; }
.cnd-merge-alert { position: sticky; top: 0; z-index: 2; display: grid; gap: 8px; padding: 14px; border: 2px solid #b91c1c; border-radius: 8px; background: #fff1f2; color: #991b1b; overflow-wrap: anywhere; }
.cnd-merge-alert:focus { outline: 3px solid #991b1b; outline-offset: 2px; }
.cnd-merge-alert .btn { justify-self: start; }
.cnd-header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
.cnd-title { margin: 0 0 4px; font-size: 1.15rem; }
.cnd-sub { margin: 0; color: var(--text-secondary, #6b7280); font-size: 13px; max-width: 46rem; }
.cnd-include { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text-secondary, #4b5563); }
.cnd-empty, .cnd-error { margin: 0; color: var(--text-secondary, #6b7280); }
.cnd-error { color: #b91c1c; }
.cnd-groups { display: grid; gap: 14px; }
.cnd-group {
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 12px;
  background: #fff;
  overflow: hidden;
}
.cnd-group-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  background: #f8fafc;
  border-bottom: 1px solid var(--border, #e5e7eb);
}
.cnd-name { text-transform: capitalize; }
.cnd-count { margin-left: 8px; color: var(--text-secondary, #6b7280); font-size: 12px; font-weight: 600; }
.cnd-confidence {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.02em;
  border-radius: 999px;
  padding: 4px 8px;
}
.cnd-confidence--high { background: #fee2e2; color: #991b1b; }
.cnd-confidence--medium { background: #ffedd5; color: #9a3412; }
.cnd-confidence--low { background: #e5e7eb; color: #374151; }
.cnd-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.cnd-table th, .cnd-table td { text-align: left; padding: 8px 12px; border-top: 1px solid #f1f5f9; }
.cnd-table th { color: var(--text-secondary, #6b7280); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
.cnd-open {
  border: 0;
  background: transparent;
  color: var(--primary, #2d6a4f);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
  text-decoration: underline;
}
.cnd-merge-controls{display:flex;gap:10px;align-items:center;padding:10px 12px;flex-wrap:wrap}.cnd-merge-controls label{display:flex;align-items:center;gap:8px}.cnd-merge-review{padding:12px;border-top:1px solid #dbe5ef;display:grid;gap:10px}.cnd-merge-review h3,.cnd-merge-review p{margin:0}.cnd-merge-review p{font-size:13px;color:#52647d}.cnd-comparison{overflow:auto;max-height:320px}.cnd-merge-review fieldset{display:grid;gap:8px;border:1px solid #dbe5ef;border-radius:8px}.cnd-merge-review select,.cnd-merge-controls select{max-width:100%;padding:6px;border:1px solid #cdd9e6;border-radius:6px}
</style>
