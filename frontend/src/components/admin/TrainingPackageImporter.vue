<template>
  <OrganizationLearningScope :palette="draftPalette || agencyPalette" class="package-importer" aria-label="Import a training package">
    <header><div><p class="pl-kicker">REUSABLE TRAINING PACKAGES</p><h2>Bring your next training into PlotLine.</h2><p>Validate the content, review the staged course, then publish an edition.</p></div><span class="pl-pill">Guide Learning · Package v1</span></header>
    <p v-if="!agencyId" class="import-notice">Select an organization before importing a training.</p>
    <div class="upload-row"><label class="file-label"><Icon name="document"/><strong>Choose a training JSON package</strong><input type="file" accept="application/json,.json" :disabled="busy || !agencyId" @change="readFile"/></label><button class="pl-btn" :disabled="busy || !packageData" @click="validate">{{ busy && action==='validate' ? 'Validating…' : 'Validate package' }}</button></div>
    <TrainingBundleImporter :http="http" :review-busy="busy" @review="openBundleEdition" @staged="editions = null" />
    <div v-if="agencyId" class="package-editions">
      <button type="button" class="pl-btn" :disabled="busy" @click="loadEditions">
        {{ editions ? 'Refresh saved editions' : 'View saved editions' }}
      </button>
      <template v-if="editions">
        <p v-if="!editions.length" role="status">This organization has no saved training editions.</p>
        <ul v-else aria-label="Saved training editions">
          <li v-for="edition in editions" :key="edition.id">
            <span>{{ edition.title || edition.document_key }} · v{{ edition.package_version }} · {{ edition.status === 'published' ? 'Published' : 'Draft' }}</span>
            <button type="button" class="pl-btn pl-btn-text" :disabled="busy" @click="openEdition(edition)">
              {{ edition.status === 'published' ? 'Preview edition' : 'Review draft' }}
              <span class="pl-sr-only">{{ edition.title || edition.document_key }} v{{ edition.package_version }}</span>
            </button>
          </li>
        </ul>
      </template>
    </div>
    <div v-if="error" class="pl-alert" role="alert"><Icon name="help"/><div><strong>Package needs attention</strong><p>{{ error }}</p><ul v-if="issues.length"><li v-for="(issue,i) in issues" :key="i">{{ typeof issue==='string'?issue:issue.message || JSON.stringify(issue) }}</li></ul></div></div>
    <template v-if="validation"><section class="validation-result"><div class="validated-heading"><Icon name="circlecheck"/><strong>Structure validated</strong><span class="pl-pill">{{ packageData.release.kind==='new_training'?'New training':'New version' }}</span></div><h3>{{ packageData.metadata.title }}</h3><p>{{ packageData.release.changeSummary }}</p><dl><div><dt>Package version</dt><dd>{{ packageData.packageVersion }}</dd></div><div><dt>Required sections</dt><dd>{{ packageData.definition.requiredSections.length }}</dd></div><div><dt>Reflection scenarios</dt><dd>{{ packageData.definition.questions.length }}</dd></div><div><dt>Existing learners</dt><dd>Keep their saved edition</dd></div></dl><p class="import-notice">This package uses reflection completion. Existing enrollments, responses, and completion history remain unchanged.</p><ul v-if="validation.warnings?.length" class="validation-warnings"><li v-for="(warning,i) in validation.warnings" :key="i">{{ typeof warning==='string'?warning:warning.message || JSON.stringify(warning) }}</li></ul><button v-if="!draft" class="pl-btn pl-btn-primary" :disabled="busy || validation.canStage === false" @click="stage">{{ busy && action==='stage' ? 'Staging draft…' : 'Stage for review' }}<Icon name="arrow"/></button></section></template>
    <section v-if="draft" ref="stagedReview" class="staged-review"><header><div><p class="pl-kicker">{{ published ? "EDITION" : "DRAFT" }} {{ draft.id }}<template v-if="draftCompanyName"> · {{ draftCompanyName }}</template></p><h3>{{ published ? 'Published edition' : 'Your staged course is ready to review.' }}</h3></div><button v-if="!previewVisible" class="pl-btn" @click="openPreview">Open staged preview<Icon name="external"/></button></header><p v-if="!published" class="import-notice">Preview interactions are temporary. They do not create employee progress, paid time, or completion records.</p><GuideLessonDeck v-if="previewVisible && previewLesson" :lesson="previewLesson" :save-reading="previewRead" :reveal-reflection="previewReflect" @source="showSource" @finish="finishPreview"/><p v-if="draft.conflict" class="pl-alert" role="alert">{{ (typeof draft.conflict === 'string' ? draft.conflict : draft.conflict.message) || 'The source changed after this draft was staged. Validate and stage it again before publishing.' }}</p><div v-if="!published" class="publish-review"><label><input v-model="reviewAccepted" type="checkbox" :disabled="busy || !previewVisible"/>I reviewed the staged course, its sources, and the effect of this release.</label><label v-if="requiresPolicyReview"><input v-model="policyReviewAccepted" type="checkbox" :disabled="busy || !previewVisible"/>I am authorized to approve the proposed content and have completed the required policy review.</label><button class="pl-btn pl-btn-primary" :disabled="busy || !reviewAccepted || !previewVisible || (requiresPolicyReview && !policyReviewAccepted) || !!draft.conflict" @click="publish">{{ busy && action==='publish' ? 'Publishing…' : 'Publish reviewed edition' }}<Icon name="check"/></button></div><p v-else class="publication-success" role="status"><Icon name="circlecheck"/>Published. New enrollments use this edition. Existing learners retain their saved edition.</p></section>
    <LearningSourceDialog
      :open="sourceOpen"
      :section="sourceSection"
      :source-label="proposedSource ? 'Proposed course text' : undefined"
      @close="sourceOpen = false"
      @source="showSource"
    />
  </OrganizationLearningScope>
</template>
<script setup>
import {computed,nextTick,ref,watch,onBeforeUnmount} from 'vue';
import api from '../../services/api';
import { resolveTenantPalette } from '../../utils/tenantPalette';
import Icon from '../training/LearningIcon.vue';
import GuideLessonDeck from '../training/GuideLessonDeck.vue';
import LearningSourceDialog from '../training/LearningSourceDialog.vue';
import OrganizationLearningScope from '../training/OrganizationLearningScope.vue';
import TrainingBundleImporter from './TrainingBundleImporter.vue';
const props=defineProps({agencyId:[Number,String],agencyPalette:Object,http:{type:Object,default:()=>api}});
const emit=defineEmits(['published']);
const packageData=ref(null),validation=ref(null),draft=ref(null),previewLesson=ref(null),previewVisible=ref(false),reviewAccepted=ref(false),policyReviewAccepted=ref(false),published=ref(false),busy=ref(false),action=ref(''),error=ref(''),issues=ref([]),sourceOpen=ref(false),sourceSection=ref(null);
const base='/provider-update/document-learning/packages';
const editions = ref(null);
const draftAgencyId = ref(null);
const draftCompanyName = ref('');
const draftPalette = ref(null);
const stagedReview = ref(null);
const proposedSource = computed(() => previewLesson.value?.definition.packageSource?.approvalStatus === 'proposed');
const requiresPolicyReview=computed(()=>!!(draft.value?.impact?.requiresPolicyReview || validation.value?.impact?.requiresPolicyReview || packageData.value?.source?.approvalStatus==='proposed' || packageData.value?.release?.kind==='new_training'));
let sequence=0;
function reset(){sequence++;sourceOpen.value=false;sourceSection.value=null;packageData.value=null;validation.value=null;draft.value=null;draftAgencyId.value=null;draftCompanyName.value='';draftPalette.value=null;previewLesson.value=null;previewVisible.value=false;reviewAccepted.value=false;policyReviewAccepted.value=false;published.value=false;error.value='';issues.value=[];}
function report(e){error.value=e.response?.data?.error?.message || e.message || 'The operation could not be completed. Please retry.';issues.value=e.response?.data?.error?.details || e.response?.data?.issues || [];if(!Array.isArray(issues.value))issues.value=[issues.value];}
async function readFile(event){const input=event.target,file=input.files?.[0];reset();const current=sequence;if(!file)return;try{if(file.size>2*1024*1024)throw Error('Choose a JSON package smaller than 2 MB. Upload video and image files through the existing media library.');const text=await file.text();if(current!==sequence)return;packageData.value=JSON.parse(text);await validate();}catch(e){if(current===sequence)report(e);}finally{input.value='';}}

async function validate(){if(!packageData.value||!props.agencyId||busy.value)return;const current=++sequence;busy.value=true;action.value='validate';error.value='';issues.value=[];validation.value=null;draft.value=null;previewVisible.value=false;reviewAccepted.value=false;policyReviewAccepted.value=false;published.value=false;try{const {data}=await props.http.post(`${base}/validate`,{agencyId:props.agencyId,package:packageData.value});if(current===sequence)validation.value=data;}catch(e){if(current===sequence)report(e);}finally{if(current===sequence)busy.value=false;}}
async function stage(){if(busy.value||!validation.value)return;const current=sequence;busy.value=true;action.value='stage';error.value='';try{const {data}=await props.http.post(`${base}/drafts`,{agencyId:props.agencyId,package:packageData.value});if(current!==sequence)return;const detail=await props.http.get(`${base}/drafts/${data.id}`,{params:{agencyId:props.agencyId}});if(current!==sequence)return;draft.value={...data,...detail.data};draftAgencyId.value=props.agencyId;if(draft.value.packageHash!==validation.value.packageHash)throw Error('The staged package changed. Validate and review it again.');packageData.value=draft.value.package || packageData.value;editions.value=null;}catch(e){if(current===sequence){draft.value=null;report(e);}}finally{if(current===sequence)busy.value=false;}}
async function loadEditions() {
  if (busy.value || !props.agencyId) return;
  const current = ++sequence;
  busy.value = true;
  action.value = 'list';
  error.value = '';
  issues.value = [];
  try {
    const { data } = await props.http.get(base, { params: { agencyId: props.agencyId } });
    if (current === sequence) editions.value = data.packages;
  } catch (err) {
    if (current === sequence) report(err);
  } finally {
    if (current === sequence) busy.value = false;
  }
}

async function openEdition(edition, agencyId = props.agencyId, company = null) {
  if (busy.value || !agencyId) return;
  reset();
  const current = sequence;
  busy.value = true;
  action.value = 'open';
  try {
    const { data } = await props.http.get(`${base}/drafts/${edition.id}`, {
      params: { agencyId }
    });
    if (current !== sequence) return;
    packageData.value = data.package;
    draft.value = data;
    draftAgencyId.value = agencyId;
    draftCompanyName.value = company?.name || '';
    draftPalette.value = company ? resolveTenantPalette(company.slug, company.palette) : null;
    published.value = data.status === 'published';
    openPreview();
    await nextTick();
    if (current === sequence) stagedReview.value?.scrollIntoView?.({ block: 'start' });
  } catch (err) {
    if (current === sequence) report(err);
  } finally {
    if (current === sequence) busy.value = false;
  }
}

function openBundleEdition(edition) {
  return openEdition(edition, edition.company.id, edition.company);
}
function openPreview() {
  const p = draft.value?.package || packageData.value;
  if (!p) return;
  const serverPreview = draft.value.previewLesson;
  const definition = serverPreview?.definition || {
    ...p.definition,
    presentation: p.presentation,
    packageSource: p.source,
    title: p.metadata.title,
    questions: p.definition.questions.map(({ correctAnswer, ...question }) => question)
  };
  previewLesson.value = {
    ...serverPreview,
    id: serverPreview?.id || `draft-${draft.value.id}`,
    key: p.target.documentKey,
    status: 'in_progress',
    purpose: 'practice',
    readSections: [],
    reflections: [],
    attempts: [],
    definition,
    book: serverPreview?.book || p.book
  };
  previewVisible.value = true;
}
async function previewRead(slug){previewLesson.value.readSections=[...new Set([...previewLesson.value.readSections,slug])];}
async function previewReflect(id,answer){const q=packageData.value.definition.questions.find(x=>x.id===id);previewLesson.value.reflections=[...previewLesson.value.reflections.filter(x=>x.id!==id),{id,selectedAnswer:answer,answer:q.options[q.correctAnswer],explanation:q.explanation,choiceExplanation:q.choiceExplanations?.[answer]||'',sourceSlug:q.sourceSlug}];}
function finishPreview(){if(previewLesson.value.definition.requiredSections.every(s=>previewLesson.value.readSections.includes(s))&&previewLesson.value.reflections.length===previewLesson.value.definition.questions.length)previewLesson.value.status='completed';}
function showSource(slug){sourceSection.value=previewLesson.value?.book.sections.find(s=>s.slug===slug);if(sourceSection.value)sourceOpen.value=true;}
async function publish(){if(busy.value||!reviewAccepted.value||!previewVisible.value||!draft.value||draft.value.conflict||(requiresPolicyReview.value&&!policyReviewAccepted.value))return;const current=sequence;busy.value=true;action.value='publish';error.value='';try{const {data}=await props.http.post(`${base}/drafts/${draft.value.id}/publish`,{agencyId:draftAgencyId.value,expectedPackageHash:draft.value.packageHash,reviewAccepted:true,policyReviewAccepted:policyReviewAccepted.value});if(current===sequence){published.value=data.status==='published';if(published.value){editions.value=null;emit('published',data);}else throw Error('Publication was not confirmed. Reload the draft before retrying.');}}catch(e){if(current===sequence)report(e);}finally{if(current===sequence)busy.value=false;}}
watch(() => props.agencyId, () => {
  reset();
  editions.value = null;
  busy.value = false;
});
onBeforeUnmount(()=>{sequence++;});
</script>
<style scoped>
.package-importer{padding:25px;border:1px solid var(--pl-line);border-radius:11px;background:var(--pl-card);margin:20px 0}.package-importer>header,.staged-review>header{display:flex;align-items:start;justify-content:space-between;gap:20px}.package-importer h2{font-size:24px;font-weight:500;margin:0 0 9px}.package-importer header p:not(.pl-kicker){font-size:12px;color:var(--pl-muted);margin:0}.upload-row{display:flex;align-items:center;gap:20px;margin:25px 0;flex-wrap:wrap}.file-label{flex:1;min-width:250px;display:flex;align-items:center;gap:12px;padding:20px;border:1px dashed var(--pl-line);border-radius:9px;flex-wrap:wrap}.file-label strong{font-size:13px}.file-label input{font-size:12px;max-width:100%}.package-importer .pl-alert>div{flex:1}.package-importer .pl-alert p{margin-top:7px}.validation-result{padding:24px;background:var(--pl-soft);border-radius:10px;margin:20px 0}.validated-heading{display:flex;align-items:center;gap:10px;font-size:13px}.validated-heading>.pl-pill{margin-left:auto}.validation-result h3{font-size:21px;font-weight:500;margin:18px 0 6px}.validation-result>p{font-size:12px;line-height:1.8}.validation-result dl{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding:19px 0;border-top:1px solid var(--pl-line);border-bottom:1px solid var(--pl-line);margin:20px 0}.validation-result dt{font-size:10px;color:var(--pl-muted)}.validation-result dd{margin:5px 0 0;font-size:13px;font-weight:600}.validation-warnings{font-size:12px;line-height:1.8;padding-left:20px}.import-notice{font-size:12px;color:var(--pl-muted);line-height:1.8}.staged-review{margin-top:28px}.staged-review>header{margin-bottom:12px}.staged-review h3{font-size:20px;margin:0 0 6px;font-weight:500}.publish-review{border-top:1px solid var(--pl-line);padding-top:21px;margin-top:24px}.publish-review label{display:flex;gap:11px;align-items:start;font-size:13px;margin:14px 0;line-height:1.8}.publish-review input{width:18px;height:18px;margin-top:3px;accent-color:var(--pl-pine)}.publish-review button{margin-top:12px}.publication-success{display:flex;gap:10px;align-items:center;font-size:13px;padding:20px;background:var(--pl-soft);border-radius:8px}.publication-success .pl-icon{flex-shrink:0}@media(max-width:700px){.package-importer{padding:20px}.package-importer>header,.staged-review>header{flex-direction:column}.package-importer h2{font-size:22px}.validation-result{padding:18px}.validation-result dl{grid-template-columns:1fr 1fr}.validation-result h3{font-size:18px}.validated-heading{flex-wrap:wrap}.validated-heading>.pl-pill{margin-left:0}}
.package-editions { margin: 16px 0; }
.package-editions ul { margin: 8px 0; padding: 0; list-style: none; }
.package-editions li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; padding: 4px 0; border-bottom: 1px solid var(--pl-line); }
</style>
