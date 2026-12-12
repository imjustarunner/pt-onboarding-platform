<template>
  <section v-if="visible" class="documentation-panel" :aria-label="panelTitle" :aria-busy="loading || busy">
    <h3>{{ panelTitle }}</h3>
    <p>{{ panelDescription }}</p>
    <p v-if="error" role="alert" class="error">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="loading">Loading documentation settings…</p>
    <template v-else-if="policy">
      <template v-if="showSettings">
      <p><strong>Responsible note signer:</strong> {{ signerName }}. A separate clinical supervisor can review cases and plans without cosigning notes.</p>
      <p>Supervisor assignments do not grant access to claims, payments, or financial reports.</p>
      <form @submit.prevent="savePolicy">
        <fieldset :disabled="busy || !canManage">
          <label>Billable note cosign timing<select v-model="policy.cosignTiming"><option value="before_submission">Cosign before claim submission</option><option value="after_submission">Cosign may follow submission where permitted</option><option value="clinical_optional">Provider signature completes the original clinical note</option></select></label>
          <p v-if="policy.cosignTiming==='clinical_optional'">Payer submission requirements, service-specific supervision and signed amendments keep their own approval rules.</p>
          <p>Payer and credential requirements still apply. Deferred cosign leaves an outstanding task; it does not remove supervision.</p>
          <label>Cosign follow-up within <input v-model.number="policy.cosignDueDays" type="number" min="1" max="30" required /> days</label>
          <label>Review non-billable documents<select v-model="policy.nonBillableReview"><option value="all">All types</option><option value="selected">Selected types</option><option value="none">No discretionary review</option></select></label>
          <div class="types" aria-label="Review by non-service note type"><label v-for="type in noteTypes" :key="type"><input :checked="reviewsType(type)" :value="type" type="checkbox" @change="toggleType(type, $event.target.checked)" /> {{ label(type) }}</label></div>
          <p>Turn review on or off for each non-service note type. Payer-required review still applies. Reviewing a document does not make it billable.</p>
          <p><strong>Amendments and addenda always require supervisor sign-off.</strong> These switches and deferred cosign never waive that requirement.</p>
          <label v-if="canManage">Reason for policy change<textarea v-model="policyReason" required maxlength="1000" /></label>
          <button v-if="canManage" :disabled="!policyReason.trim()">Save supervision policy</button>
        </fieldset>
      </form>
      </template>
      <SupervisionCaseOverview v-if="showCases" :agency-id="agencyId" :provider-id="providerId" :can-review="canReview" :expanded="mode === 'cases'" @view-notes="viewCaseNotes" @open-document="openFromCase" />
      <component :is="mode === 'all' ? 'details' : 'section'" v-if="showQueue" :open="queueOpen" class="review-queue" @toggle="onQueueToggle">
        <summary v-if="mode === 'all'">Clinical documentation review</summary>
        <button :disabled="busy" @click="loadDocuments">Refresh documents</button>
        <p>Review this supervisee’s signed notes and treatment plans. This is the clinical review list; their task list and My Work are separate views. Provider-signed treatment plans awaiting approval appear with the practice’s existing documents. Clinical review and cosign are recorded separately.</p>
        <div class="table-scroll"><table><thead><tr><th>Document</th><th>Review</th><th>Latest outcome</th><th></th></tr></thead><tbody>
          <tr v-for="doc in documents" :key="`${doc.type}-${doc.id}`"><td>{{ doc.title }}<small>{{ label(doc.noteType) }} · #{{ doc.id }}</small><small>Client #{{ doc.clientId }} · Author #{{ doc.authorUserId || providerId }}</small></td><td>{{ doc.changesNeeded ? 'Changes needed' : doc.awaitingPlanReview ? 'Treatment plan awaiting approval' : doc.amendmentSignoffRequired ? 'Amendment · supervisor sign-off required' : doc.mandatoryReview ? 'Mandatory' : doc.reviewRequested ? 'Requested' : 'Discretionary review off' }}</td><td>{{ doc.changesNeeded ? 'Returned to the note author' : doc.latestReview ? label(doc.latestReview.outcome) : doc.cosignedAt ? 'Cosigned; separate clinical review not recorded' : 'Not reviewed' }}<small v-if="doc.latestReview?.stale">Document changed since review</small><small v-if="doc.reviewRequested && doc.signedAt && !doc.cosignedAt && !doc.changesNeeded">Cosign due {{ date(doc.cosignDueAt) }}</small><small v-if="doc.cosignedAt">Cosigned {{ date(doc.cosignedAt) }}</small></td><td><button :disabled="busy" @click="openDocument(doc)">Open</button></td></tr>
        </tbody></table></div>
        <p v-if="documentClientId">Showing client #{{ documentClientId }} <button :disabled="busy" @click="viewCaseNotes(null)">All clients</button></p>
        <button :disabled="busy || documentPage === 1" @click="changeDocumentPage(-1)">Previous documents</button><span>Page {{ documentPage }}</span><button :disabled="busy || !hasMoreDocuments" @click="changeDocumentPage(1)">More documents</button>
        <p v-if="documentsLoaded && !documents.length && !busy">No clinical documents in this view.</p>
        <section v-if="opened" class="document-review">
          <h4>{{ opened.title }}</h4><CosignReviewTimer v-if="opened.type === 'note' && opened.canTrackCosignTime" :key="`${opened.id}-${opened.contentHash}`" :agency-id="agencyId" :provider-id="providerId" :note-id="opened.id" :content-hash="opened.contentHash" /><ClinicalReviewContent :content="opened.content" />
          <p v-if="opened.latestReview?.feedback">Last review: {{ opened.latestReview.feedback }}</p>
          <TreatmentPlanDocumentationReview v-if="opened.planApproval?.providerApproved" :review="opened.documentationReview" />
          <p v-if="opened.planApproval?.providerApproved && opened.planApproval.supervisorUserId === null">No clinical supervisor is assigned to the plan author.</p>
          <form v-if="canReview && (opened.type !== 'treatment_plan' || opened.canReviewPlan)" @submit.prevent="recordReview">
            <label>Outcome<select v-model="outcome"><option value="approved">Reviewed and approved</option><option value="changes_requested">Changes requested</option></select></label>
            <label>Feedback<textarea v-model="feedback" maxlength="4000" :required="outcome === 'changes_requested'" /></label>
            <label><input v-model="reviewAttested" type="checkbox" required /> I reviewed this version of the document and its addenda.</label>
            <button :disabled="busy || !reviewAttested">{{ opened.type === 'treatment_plan' && outcome === 'approved' ? 'Approve and sign treatment plan' : 'Record clinical review' }}</button>
            <button v-if="(opened.canCosign ?? canAttest) && opened.type === 'note' && !opened.cosignedAt" type="button" :disabled="busy || !reviewAttested || outcome !== 'approved'" @click="cosign">{{ opened.amendmentSignoffRequired ? 'Sign off on note and all amendments' : 'Cosign this note' }}</button>
          </form><button @click="opened = null">Close document</button>
        </section>
      </component>
      <component :is="mode === 'all' ? 'details' : 'section'" v-if="showTime" class="review-time" @toggle="onTimeToggle">
        <summary v-if="mode === 'all'">Documentation review time</summary>
        <p>Review time is separate from supervision meetings and licensure hours. Scheduled time counts only after you attest that the work occurred. Overlapping time is rejected.</p>
        <p v-if="canAttest">Rendering provider oversight means time spent overseeing another provider’s clinical documentation. Choose that activity only when it describes the work you performed.</p>
        <div v-if="canAttest"><h4>Automatically tracked co-sign review</h4><p>Confirm that the recorded time reflects work on another provider’s notes and does not duplicate a manual time claim. Confirmed time awaits payroll review before it is applied.</p><div v-for="entry in trackedTimes" :key="entry.id"><span>Note #{{ entry.note_id }} · {{ date(entry.started_at) }} · {{ (Number(entry.active_seconds)/60).toFixed(2) }} minutes · {{ employeeTimeStatusLabel(entry) }}</span><button v-if="!entry.payroll_time_claim_id && Number(entry.active_seconds)>0" :disabled="busy" @click="submitTrackedTime(entry)">Confirm recorded time</button></div><p v-if="!trackedTimes.length">No automatically tracked co-sign review time yet.</p></div>
        <form v-if="canReview" @submit.prevent="saveTime">
          <label>Activity<select v-model="time.activityType"><option value="documentation_review">Documentation review</option><option v-if="canAttest" value="rendering_provider_oversight">Rendering provider oversight</option></select></label>
          <div class="time-fields"><label>Start<input v-model="time.start" type="datetime-local" required /></label><label>End<input v-model="time.end" type="datetime-local" required /></label></div>
          <p>Timezone: {{ timezone }}</p>
          <label><input v-model="time.attested" type="checkbox" /> I completed this work during the recorded interval and attest that it does not duplicate other counted time.</label>
          <button :disabled="busy">{{ time.attested ? 'Record and attest completed work' : 'Schedule review block' }}</button>
        </form>
        <div class="table-scroll"><table><thead><tr><th>Activity</th><th>When</th><th>Minutes</th><th>Status</th><th></th></tr></thead><tbody><tr v-for="entry in times" :key="entry.id"><td>{{ label(entry.activity_type) }}</td><td>{{ date(entry.start_at) }} – {{ date(entry.end_at) }}</td><td>{{ minutes(entry) }}</td><td>{{ entry.status }}</td><td v-if="canReview && entry.status !== 'void'"><button v-if="entry.status === 'planned'" :disabled="busy" @click="attest(entry)">Attest completed work</button><button :disabled="busy" @click="voidEntry = entry; voidReason = ''">Void / correct</button></td></tr></tbody></table></div>
        <form v-if="voidEntry" @submit.prevent="voidTime"><label>Reason for voiding #{{ voidEntry.id }}<textarea v-model="voidReason" required maxlength="1000" /></label><button :disabled="busy">Void entry</button><button type="button" @click="voidEntry = null">Cancel</button></form>
      </component>
    </template>
  </section>
</template>
<script setup>
import TreatmentPlanDocumentationReview from '../clinical/TreatmentPlanDocumentationReview.vue';
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import api from '../../services/api';
import { employeeTimeStatusLabel } from '../../utils/employeeTimeStatus';
import CosignReviewTimer from '../clinical/CosignReviewTimer.vue';
import ClinicalReviewContent from '../clinical/ClinicalReviewContent.vue';
const trackedTimes=ref([]);
import SupervisionCaseOverview from './SupervisionCaseOverview.vue';
const emit=defineEmits(['plan-reviewed']);
const props=defineProps({initialPlanId:Number,agencyId:{type:Number,required:true},providerId:{type:Number,required:true},mode:{type:String,default:'all',validator:value=>['all','settings','cases','queue','time'].includes(value)}});
const showSettings=computed(()=>['all','settings'].includes(props.mode));
const showCases=computed(()=>['all','cases'].includes(props.mode));
const showQueue=computed(()=>['all','queue'].includes(props.mode)||(props.mode==='cases'&&queueOpen.value));
const showTime=computed(()=>['all','time'].includes(props.mode));
const panelTitle=computed(()=>({all:'Documentation oversight',settings:'Documentation settings',cases:'Client charts and treatment plans',queue:'Clinical documentation review',time:'Documentation review time'}[props.mode]));
const panelDescription=computed(()=>({all:'Review clinical documents, manage oversight settings, and record the time you spend reviewing documentation.',settings:'Choose which documents need review and when cosign follow-up is due.',cases:'Read shared clinical notes and treatment plans for this supervisee’s clients.',queue:'Review notes and treatment plans attributable to this supervisee, with review outcomes and cosign status.',time:'Record time spent reviewing this supervisee’s documentation and confirm automatically tracked co-sign review time.'}[props.mode]));
const policy=ref(null),canManage=ref(false),canAttest=ref(false),canReview=ref(false),noteTypes=ref([]),visible=ref(true),loading=ref(false),busy=ref(false),error=ref(''),notice=ref(''),policyReason=ref('');
const signerName=computed(()=>policy.value?.supervisors?.find(s=>s.id===policy.value.supervisorUserId)?.name || (policy.value?.supervisorUserId?`Supervisor #${policy.value.supervisorUserId}`:'No supervisor assigned'));
const documentPage=ref(1),hasMoreDocuments=ref(false),documentClientId=ref(null),queueOpen=ref(false);
const documentsLoaded=ref(false),timesLoaded=ref(false);
const documents=ref([]),opened=ref(null),outcome=ref('approved'),feedback=ref(''),reviewAttested=ref(false),times=ref([]),voidEntry=ref(null),voidReason=ref('');
const time=ref({activityType:'documentation_review',start:'',end:'',attested:false});
const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
const label=v=>String(v||'').replaceAll('_',' ').toLowerCase();
const instant=v=>new Date(typeof v==='string'&&!v.includes('T')?`${v.replace(' ','T')}Z`:v);
const date=v=>v?instant(v).toLocaleString():'—';
const minutes=e=>Math.round((instant(e.end_at)-instant(e.start_at))/60000);
let generation=0,active=true,requestId='',requestPayload='';
onBeforeUnmount(()=>{active=false;generation++;});
const base=()=>`/supervision/supervisee/${props.providerId}`;
const params=()=>({agencyId:props.agencyId});
async function run(fn){if(busy.value)return;const g=generation,mode=props.mode;busy.value=true;error.value='';notice.value='';try{await fn(g);}catch(e){if(active&&g===generation)error.value=e.response?.data?.error?.message||e.message||'Unable to save';}finally{if(active&&g===generation){busy.value=false;if(mode!==props.mode)void loadModeResources();}}}
async function load(){const g=++generation;policy.value=null;opened.value=null;documents.value=[];documentPage.value=1;documentClientId.value=null;hasMoreDocuments.value=false;queueOpen.value=false;documentsLoaded.value=false;timesLoaded.value=false;times.value=[];trackedTimes.value=[];busy.value=false;loading.value=true;error.value='';visible.value=true;try{const {data}=await api.get(`${base()}/documentation-policy`,{params:params(),skipGlobalLoading:true});if(active&&g===generation){policy.value=data.policy;canManage.value=data.canManage;canAttest.value=data.canAttest;canReview.value=data.canReview ?? data.canAttest;noteTypes.value=data.noteTypes;policyReason.value='';}}catch(e){if(active&&g===generation){if(e.response?.status===403)visible.value=false;else error.value=e.response?.data?.error?.message||'Documentation settings are awaiting setup.';}}finally{if(active&&g===generation){loading.value=false;if(policy.value)void loadModeResources();}}}
const reviewsType=type=>policy.value.nonBillableReview==='all'||(policy.value.nonBillableReview==='selected'&&policy.value.noteTypes.includes(type));
function toggleType(type,checked){const selected=new Set(noteTypes.value.filter(reviewsType));if(checked)selected.add(type);else selected.delete(type);policy.value.noteTypes=[...selected];policy.value.nonBillableReview='selected';}
const savePolicy=()=>run(async g=>{await api.put(`${base()}/documentation-policy`,{...params(),policy:policy.value,version:policy.value.version,reason:policyReason.value});if(active&&g===generation){await load();notice.value='Supervision policy saved.';}});
async function fetchDocuments(g=generation){const {data}=await api.get(`${base()}/document-reviews`,{params:{...params(),page:documentPage.value,clientId:documentClientId.value || undefined},skipGlobalLoading:true});if(active&&g===generation){documents.value=data.documents||[];documentsLoaded.value=true;hasMoreDocuments.value=data.hasMore===true;}}
const loadDocuments=()=>run(fetchDocuments);
const onQueueToggle=e=>{if(e.target.open&&!documentsLoaded.value)loadDocuments();};
const viewCaseNotes=clientId=>{documentClientId.value=clientId;documentPage.value=1;queueOpen.value=true;loadDocuments();};
const changeDocumentPage=delta=>{documentPage.value+=delta;loadDocuments();};
const openFromCase=doc=>{queueOpen.value=true;openDocument(doc);};
const openDocument=doc=>run(async g=>{opened.value=null;reviewAttested.value=false;feedback.value='';outcome.value='approved';const {data}=await api.get(`${base()}/document-reviews/${doc.type}/${doc.id}`,{params:params(),skipGlobalLoading:true});if(active&&g===generation)opened.value={...doc,...data};});
const recordReview=()=>run(async g=>{await api.post(`${base()}/document-reviews`,{...params(),documentType:opened.value.type,documentId:opened.value.id,contentHash:opened.value.contentHash,outcome:outcome.value,feedback:feedback.value,attested:reviewAttested.value});if(active&&g===generation){notice.value='Clinical review recorded.';if(opened.value?.type==='treatment_plan') {opened.value=null;emit('plan-reviewed');}if(active) await fetchDocuments(g);}});
const cosign=()=>run(async g=>{await api.post(`/medical-billing/notes/${opened.value.id}/cosign`,{...params(),contentHash:opened.value.contentHash,reviewedAndApproved:true});if(active&&g===generation){notice.value='Supervisor cosign recorded.';opened.value=null;await fetchDocuments(g);}});
const submitTrackedTime=entry=>run(async g=>{if(!window.confirm('I confirm this time reflects my review and co-signing work on another provider’s note and does not duplicate another time claim.'))return;await api.post(`${base()}/cosign-time/${entry.id}/submit`,{...params(),attested:true});if(active&&g===generation){notice.value='Review time recorded. Awaiting payroll review before it is applied.';await fetchTimes(g);}});
async function fetchTimes(g=generation){if(canAttest.value){const {data}=await api.get(`${base()}/cosign-time`,{params:params(),skipGlobalLoading:true});if(active&&g===generation)trackedTimes.value=data.items||[];}const {data}=await api.get(`${base()}/review-time`,{params:params(),skipGlobalLoading:true});if(active&&g===generation){times.value=data.items||[];timesLoaded.value=true;}}
const onTimeToggle=e=>{if(e.target.open&&!timesLoaded.value)run(fetchTimes);};
async function loadModeResources(){if(!policy.value||loading.value)return;if(props.mode==='queue'&&!documentsLoaded.value){queueOpen.value=true;if(props.initialPlanId) await openDocument({type:'treatment_plan',id:props.initialPlanId,title:'Treatment plan'});else await loadDocuments();}else if(props.mode==='time'&&!timesLoaded.value)await run(fetchTimes);}
watch(()=>props.mode,()=>{void loadModeResources();});
const saveTime=()=>run(async g=>{const payload={...params(),startAt:new Date(time.value.start).toISOString(),endAt:new Date(time.value.end).toISOString(),timezone,activityType:time.value.activityType,attested:time.value.attested,documents:opened.value?[{type:opened.value.type,id:opened.value.id}]:[]};const key=JSON.stringify(payload);if(key!==requestPayload){requestPayload=key;requestId=crypto.randomUUID();}await api.post(`${base()}/review-time`,{...payload,requestId});if(active&&g===generation){notice.value=time.value.attested?'Completed review work recorded.':'Review block scheduled.';requestId='';requestPayload='';time.value={activityType:'documentation_review',start:'',end:'',attested:false};await fetchTimes(g);}});
const attest=entry=>run(async g=>{if(!window.confirm('I completed this work during the recorded interval and attest it does not duplicate another time entry.'))return;await api.patch(`${base()}/review-time/${entry.id}`,{...params(),action:'attest',attested:true});if(active&&g===generation)await fetchTimes(g);});
const voidTime=()=>run(async g=>{await api.patch(`${base()}/review-time/${voidEntry.value.id}`,{...params(),action:'void',reason:voidReason.value});if(active&&g===generation){voidEntry.value=null;await fetchTimes(g);notice.value='Entry voided. Record a replacement if needed.';}});
watch(()=>[props.agencyId,props.providerId],load,{immediate:true});
</script>
<style scoped>
.documentation-panel{border:1px solid #d3dce6;border-radius:14px;padding:1.25rem;background:#fff;margin:1rem 0;color:#172d45}.documentation-panel h3{font-size:1.15rem;margin:0 0 .5rem;color:#172d45}.documentation-panel :deep(p),.documentation-panel :deep(label),.documentation-panel :deep(summary),.documentation-panel :deep(h4),.documentation-panel :deep(h5){color:#172d45}fieldset{min-width:0;width:100%;border:0;padding:0}label{display:block;margin:.8rem 0}select,input:not([type=checkbox]),textarea{display:block;max-width:100%;padding:.65rem;border:1px solid #aab9ca;border-radius:8px;background:#fff;color:#172d45}select,textarea{width:100%;box-sizing:border-box}button{padding:.6rem .9rem;min-height:40px;margin:.25rem;border:1px solid #aab9ca;border-radius:8px;cursor:pointer;background:#fff;color:#172d45;font:inherit;font-weight:600}button:hover:not(:disabled){background:#edf3fa;border-color:#55769a}button:focus-visible,select:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid #4b83bc;outline-offset:2px}button:disabled{opacity:.5;cursor:default}details{border-top:1px solid #dce3eb;padding:1rem 0;margin-top:1rem}summary{font-weight:600;cursor:pointer}.types,.time-fields{display:flex;gap:1rem;flex-wrap:wrap}.table-scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:.9rem;color:#172d45}td,th{padding:.7rem;border-bottom:1px solid #dce3eb;text-align:left}th{background:#eef3f8}small{display:block;color:#485e75}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.6;color:#172d45}.error{color:#a32121}p{line-height:1.5;font-size:.94rem}.document-review{margin-top:1rem;padding:1rem;border:1px solid #c5d2e1;border-radius:10px;background:#f7f9fc}.review-queue,.review-time{min-width:0}@media(max-width:600px){.documentation-panel{padding:.85rem}.time-fields{display:block}.time-fields input{width:100%;box-sizing:border-box}}
</style>
