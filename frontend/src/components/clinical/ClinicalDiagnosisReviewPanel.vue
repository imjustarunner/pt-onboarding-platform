<template>
  <section class="diagnosis-review" aria-label="Diagnosis documentation and review">
    <div v-for="alert in alerts" :key="`${alert.code}:${alert.diagnosisId}`" class="diagnosis-alert" role="status">{{ alert.message }}</div>
    <p v-if="policyOnly && importWarnings.length" role="status">Imported diagnoses need review.</p>
    <details v-if="!policyOnly || canManagePermission" :open="!embedded && !policyOnly">
      <summary>{{ policyOnly ? 'Supervisor diagnosis policy' : embedded ? 'Supporting records and chart diagnosis history' : 'Current diagnoses and justifications' }}</summary>
      <p v-if="loading">Loading diagnosis documentation…</p><p v-if="error" role="alert" class="error">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
      <template v-if="!policyOnly">
      <p v-if="diagnosisSource">Current source: {{ sourceLabel }} · {{ diagnosisHistoryDates(diagnosisSource) }}</p>
      <p v-if="importWarnings.length" role="status">Administrative or invalid entries were excluded from imported diagnoses. The original documents are retained. Review the diagnosis editor if a correction is needed.</p>
      <p v-if="!embedded">Each diagnosis includes its clinical justification. Open supporting records to document the evidence for that diagnosis.</p>
      <article v-for="diagnosis in diagnoses" :key="diagnosis.id || diagnosis.icd10_code">
        <strong>{{ diagnosis.icd10_code }} {{ diagnosis.description }} <span v-if="diagnosis.is_primary">· Primary</span></strong>
        <p v-if="!embedded">{{ diagnosis.justification || 'Clinical justification is missing.' }}</p>
        <details v-if="!readOnly && diagnosis.id" class="diagnosis-support">
          <summary>Supporting records and clinician evaluation</summary>
          <form @submit.prevent="save(diagnosis)">
          <label v-if="/^F43\.2/.test(diagnosis.icd10_code)">Precipitating event month<ClinicalEventMonth v-model="drafts[diagnosis.id].stressorEventMonth" required /></label>
          <label>Supporting medical records<select v-model="drafts[diagnosis.id].evidenceDocumentIds" multiple><option v-for="document in documents" :key="document.id" :value="document.id">{{ document.original_name || `Document ${document.id}` }}</option></select></label>
          <p v-if="!documents.length">Upload outside medical records to the client's supporting documents, then refresh this review.</p>
          <details v-if="diagnosis.review?.evaluation_note"><summary>Recorded clinician evaluation</summary><p>{{ diagnosis.review.evaluation_note }}</p><small>Clinician #{{ diagnosis.review.qualified_evaluator_user_id }} · {{ new Date(diagnosis.review.evaluation_authored_at || diagnosis.review.reviewed_at).toLocaleDateString() }}</small></details>
          <label>New qualified clinician evaluation<textarea v-model="drafts[diagnosis.id].evaluationNote" rows="3" placeholder="Licensed clinicians may document their own evaluation and the findings supporting this diagnosis." /></label>
          <label>Review reason<textarea v-model="drafts[diagnosis.id].reason" rows="2" required /></label>
          <button type="submit" :disabled="busy">Save supporting evidence</button>
          </form>
        </details>
        <details v-if="diagnosis.reviewHistory?.length > 1"><summary>Diagnosis review history ({{ diagnosis.reviewHistory.length }})</summary><p v-for="review in diagnosis.reviewHistory" :key="review.id">{{ new Date(review.reviewed_at).toLocaleString() }} · Reviewer #{{ review.reviewed_by_user_id }} · {{ review.review_reason }}</p></details>
        <p v-if="diagnosis.review?.reviewed_at">Last reviewed: {{ new Date(diagnosis.review.reviewed_at).toLocaleDateString() }}</p>
      </article>
      <details v-if="history.length">
        <summary>Previous diagnoses and justifications</summary>
        <ul><li v-for="diagnosis in history" :key="diagnosis.id || diagnosis.icd10_code">
          <strong>{{ diagnosis.icd10_code }} {{ diagnosis.description }}</strong>
          <small v-if="diagnosis.documentation_date"> · {{ String(diagnosis.documentation_date).slice(0, 10) }}</small>
          <p>{{ diagnosis.justification }}</p>
        </li></ul>
      </details>
      <section v-if="pendingDiagnoses.length" aria-label="Diagnoses in the current draft">
        <h4>Diagnoses in this draft</h4>
        <p>Signing adds these reviewed diagnoses and their justifications to the chart.</p>
        <ul><li v-for="diagnosis in pendingDiagnoses" :key="diagnosis.icd10_code">
          <strong>{{ diagnosis.icd10_code }} {{ diagnosis.description }}</strong>
          <p v-if="!embedded">{{ diagnosis.justification || 'Clinical justification is required.' }}</p>
        </li></ul>
      </section>
      <p v-else-if="!loading && !diagnoses.length && !error">No active chart diagnoses.</p>
      <button type="button" :disabled="loading || busy" @click="load">Reload chart diagnoses</button>
      </template>
      <form v-if="canManagePermission && !readOnly" data-note-field="supervisorPermission" class="supervisor-policy" @submit.prevent="savePermission">
        <strong>Supervisor permission for this provider</strong>
        <p>This preference covers the primary clinical diagnosis for this supervisee. Insurance claims require an F primary, except Medicaid H0002 screening with R69. Valid secondary diagnoses are reviewed separately.</p>
        <label>Primary clinical diagnosis preference
          <select v-model="primaryPreference" required><option disabled value="">No decision recorded</option><option value="restrict">Require an F primary</option><option value="allow">Allow otherwise eligible primary codes</option></select></label>
        <label>Reason<textarea v-model="permissionReason" rows="2" required /></label>
        <button :disabled="busy" type="submit">Record supervisor permission</button>
      </form>
    </details>
  </section>
</template>
<script setup>
import {diagnosisHistoryDates} from '../../utils/diagnosisHistoryDates.js';
import ClinicalEventMonth from './ClinicalEventMonth.vue';
import {computed,ref,watch} from 'vue';
const props=defineProps({agencyId:{type:[String,Number],required:true},clientId:{type:[String,Number],required:true},providerUserId:{type:[String,Number],default:null},pendingDiagnoses:{type:Array,default:()=>[]},transport:Object,readOnly:Boolean,embedded:Boolean,policyOnly:Boolean});
const emit=defineEmits(['changed']);
const diagnoses=ref([]),history=ref([]),documents=ref([]),alerts=ref([]),drafts=ref({}),loading=ref(false),busy=ref(false),error=ref(''),notice=ref(''),primaryPreference=ref(''),permissionReason=ref('');
const canManagePermission=ref(false),diagnosisSource=ref(null),importWarnings=ref([]);
const sourceLabel=computed(()=>({chart:'Reviewed chart diagnosis',treatment_plan:'Approved treatment plan',intake:'Approved intake'}[diagnosisSource.value?.kind] || 'Clinical record'));
let generation=0,permissionRequest=0;
const clientApi=async()=>props.transport || (await import('../../services/api')).default;
async function load(){if(!props.agencyId||!props.clientId)return;const g=++generation;loading.value=true;error.value='';try{const {data}=await (await clientApi()).get(props.transport ? `/clients/${props.clientId}/diagnosis-evidence` : '/medical-billing/diagnoses/review',{params:{agencyId:props.agencyId,clientId:props.clientId},skipGlobalLoading:true});if(g!==generation)return;diagnosisSource.value=data.diagnosisSource || null;importWarnings.value=data.diagnosisImportWarnings || [];diagnoses.value=data.diagnoses||[];history.value=data.history||[];documents.value=data.documents||[];alerts.value=data.alerts||[];drafts.value=Object.fromEntries(diagnoses.value.map(d=>[d.id,{evidenceDocumentIds:d.review?.evidenceDocumentIds||[],evaluationNote:'',stressorEventMonth:d.review?.stressor_event_month||'',reason:''}]));}catch(e){if(g===generation)error.value=e.response?.data?.error?.message||e.message;}finally{if(g===generation)loading.value=false;}}
async function save(diagnosis){busy.value=true;error.value='';notice.value='';try{await (await clientApi()).post(props.transport ? `/clients/${props.clientId}/diagnosis-evidence/${diagnosis.id}` : `/medical-billing/diagnoses/${diagnosis.id}/review`,{agencyId:Number(props.agencyId),clientId:Number(props.clientId),...drafts.value[diagnosis.id],evaluationNote:drafts.value[diagnosis.id].evaluationNote.trim() || undefined},{skipGlobalLoading:true});notice.value='Diagnosis review recorded with your identity and timestamp.';await load();emit('changed');}catch(e){error.value=e.response?.data?.error?.message||e.message;}finally{busy.value=false;}}
async function loadPermission(){
  const request=++permissionRequest;
  canManagePermission.value=false;
  if(!props.agencyId||!props.providerUserId||props.readOnly)return;
  try{
    const {data}=await (await clientApi()).get(`/medical-billing/providers/${props.providerUserId}/diagnosis-policy`,{params:{agencyId:props.agencyId},skipGlobalLoading:true});
    if(request!==permissionRequest)return;
    canManagePermission.value=data.canManage===true;
    primaryPreference.value=data.current ? (Number(data.current.allow_non_f_primary)===0 ? 'restrict' : 'allow') : '';
  }catch{/* The note author can still review chart diagnoses. */}
}
async function savePermission(){if(!['allow','restrict'].includes(primaryPreference.value))return;busy.value=true;error.value='';try{await (await clientApi()).put(`/medical-billing/providers/${props.providerUserId}/diagnosis-policy`,{agencyId:Number(props.agencyId),allowNonFPrimary:primaryPreference.value==='allow',reason:permissionReason.value},{skipGlobalLoading:true});notice.value='Supervisor diagnosis permission recorded.';permissionReason.value='';emit('changed');}catch(e){error.value=e.response?.data?.error?.message||e.message;}finally{busy.value=false;}}
watch(()=>[props.agencyId,props.providerUserId,props.readOnly],loadPermission,{immediate:true});
watch(()=>[props.agencyId,props.clientId],()=>{generation++;diagnoses.value=[];history.value=[];alerts.value=[];drafts.value={};load();},{immediate:true});
</script>
<style scoped>
.diagnosis-review{margin:12px 0}.diagnosis-review details{padding:12px;border:1px solid #cbd5e1;border-radius:9px}.diagnosis-review summary{cursor:pointer;font-weight:650}.diagnosis-review .diagnosis-support{padding:8px 10px;margin-top:8px}.diagnosis-support form{margin-top:10px}.diagnosis-alert{padding:12px;margin:7px 0;background:#fff4df;border-left:4px solid #b9771b}.diagnosis-review article,.supervisor-policy{padding:12px 0;border-top:1px solid #d9e2e8;margin-top:12px}.diagnosis-review label{display:grid;gap:4px;margin:8px 0}.diagnosis-review input,.diagnosis-review textarea,.diagnosis-review select{font:inherit;padding:8px;border:1px solid #b8cad5;border-radius:6px;max-width:100%;box-sizing:border-box}.diagnosis-review button{padding:8px 12px;background:white;border:1px solid #8aa8bc;border-radius:6px;color:#20536b}.error{color:#a3261b}
</style>
