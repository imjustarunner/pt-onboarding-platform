<template>
  <Teleport to="body">
    <div class="pto-overlay" @click.self="close">
      <div ref="dialog" class="pto-modal" role="dialog" aria-modal="true" aria-labelledby="onboarding-setup-title" @keydown.esc.stop="close" @keydown.tab="trapTab">
        <!-- Header -->
        <div class="pto-header">
          <div class="pto-header-left">
            <div class="pto-avatar" :style="avatarStyle">{{ initials }}</div>
            <div>
              <PlotlineSignature context="People Operations" product="PO" />
              <h2 id="onboarding-setup-title" class="pto-title">Prepare onboarding</h2>
              <p class="pto-subtitle">{{ fullName }} — {{ candidate.personal_email || candidate.email }}</p>
            </div>
          </div>
          <button class="pto-close" type="button" aria-label="Close onboarding setup" :disabled="promoting" @click="close">✕</button>
        </div>

        <nav class="pto-wizard" aria-label="Onboarding setup">
          <button v-for="(label, index) in wizardSteps" :key="label" type="button" :aria-current="wizardStep === index ? 'step' : undefined"
            :disabled="promoting || savingAccess || index >= wizardStep" @click="goTo(index)">{{ label }}</button>
        </nav>
        <div ref="body" class="pto-body">
          <h3 ref="stepHeading" class="step-heading" tabindex="-1">{{ stepTitles[wizardStep] }}</h3>
          <p v-if="packagesLoading" role="status" class="pto-loading">Loading onboarding setup…</p>
          <template v-else-if="setupReady">
          <aside v-if="contractDefaults" class="pto-review-notice"><strong>From their signed employment agreement</strong><p v-if="contractDefaults.supervisionRequired">Clinical supervision is required<span v-if="contractDefaults.supervisorName"> · {{contractDefaults.supervisorName}}</span>. The supervision agreement requires both individual signatures.</p><p v-if="contractDefaults.serviceProfiles?.length">Suggested profile sections: {{contractDefaults.serviceProfiles.join(', ')}}. Profile setup collects experience and does not grant practice authority.</p></aside>
          <section v-show="wizardStep === 0" class="pto-required" aria-label="Required standard documents">
            <header><h4>Required standard documents</h4><span>{{ standardDocuments.length }} {{ standardDocuments.length === 1 ? 'template' : 'templates' }}</span></header>
            <p v-if="standardDocumentsError" role="alert">{{ standardDocumentsError }}</p>
            <p v-else-if="!standardDocuments.length">No standard documents are configured for this organization.</p>
            <ul v-else class="pto-document-list"><li v-for="doc in standardDocuments" :key="doc.id">
              <div><strong>{{ doc.name }}</strong><span>{{ doc.action === 'review' ? 'Read and acknowledge' : 'Fill and sign' }}</span>
                <HireSetupDocumentPreview :agency-id="agencyId" :template-id="doc.id" :title="doc.name" />
              </div>
              <a :href="documentEditUrl.replace('?', '/' + doc.id + '/edit?')" target="_blank" rel="noopener">Edit template ↗</a>
            </li></ul>
            <p><a :href="handbookPath" target="_blank" rel="noopener">Preview the workplace handbook ↗</a> · Signed acknowledgment</p>
            <a :href="onboardingSettingsUrl" target="_blank" rel="noopener">Manage forms, packets & reviewed learning ↗</a>
          </section>
          <!-- Applied role read-only -->
          <div class="pto-field-row" v-if="candidate.applied_role && wizardStep === 0">
            <label class="pto-label">Job Applied For</label>
            <span class="pto-value">{{ candidate.applied_role }}</span>
          </div>

          <!-- Onboarding package selector -->
          <div v-show="wizardStep === 0" class="pto-section">
            <label class="pto-section-label">Role collection</label>
            <p class="pto-section-hint">
              Add a saved collection of documents, training, and checklist items for this role.
            </p>

            <div v-if="packagesLoading" class="pto-loading">Loading collections…</div>
            <div v-else>
              <div class="packet-cards" role="group" aria-label="Choose a role packet"><button v-for="pkg in packages" :key="pkg.id" type="button" :aria-pressed="String(selectedPackageId)===String(pkg.id)" @click="selectedPackageId=pkg.id"><strong>{{ pkg.name }}</strong><span>{{ pkg.description || 'Preview this packet’s included items below.' }}</span></button></div>
              <select v-model="selectedPackageId" class="pto-select" aria-label="Role packet">
                <option value="">— Select an onboarding collection —</option>
                <option v-for="pkg in packages" :key="pkg.id" :value="pkg.id">
                  {{ pkg.name }}
                  <template v-if="roleMatchedPackageId === pkg.id"> (suggested for {{ candidate.applied_role }})</template>
                  <template v-else-if="String(pkg.id) === String(agencyDefaultPackageId)"> (agency default)</template>
                </option>
              </select>

              <p v-if="!packages.length" class="pto-section-hint">No active onboarding collections are available. Create one or manage your collections in Settings.</p>
              <p v-else-if="!selectedPackageId" class="pto-section-hint">Choose the collection appropriate for this employee. No matching default has been selected.</p>
              <div class="pto-collection-actions">
                <a :href="onboardingSettingsUrl" target="_blank" rel="noopener">Build or edit a reusable packet ↗</a>
                <button type="button" class="pto-btn pto-btn-secondary" @click="refreshCollections">Refresh collections</button>
                <a :href="packageEditUrl" target="_blank" rel="noopener">Manage collections ↗</a>
              </div>
              <div v-if="selectedPackage" class="pto-package-preview">
                <div class="pto-pkg-type-badge">{{ selectedPackage.package_type || 'onboarding' }}</div>
                <div v-if="selectedPackage.description" class="pto-pkg-desc">{{ selectedPackage.description }}</div>
              </div>

              <div class="pto-role-hint" v-if="roleMatchedPackageId && selectedPackageId !== roleMatchedPackageId">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.95"/></svg>
                <button class="pto-link-btn" @click="selectedPackageId = roleMatchedPackageId">
                  Reset to suggested ({{ roleMatchedPackageName }})
                </button>
              </div>
            </div>
          </div>

          <div v-show="wizardStep === 0">
            <HirePackageContents :package-id="selectedPackageId" :edit-url="packageEditUrl" :standard-document-ids="standardIds" :preview-agency-id="agencyId" :preview-slug="route.params.organizationSlug" workbench @loaded="onPackageLoaded" />
            <details class="pto-customize" :open="portalWorkflow.resources?.length ? true : undefined">
              <summary>Review or customize {{ portalWorkflow.resources?.length || 0 }} additional steps</summary>
              <HireWorkflowEditor v-model="portalWorkflow" phase="onboarding" :templates="documentTemplates" :editor-url="documentEditUrl" heading="Additional onboarding steps" description="Add documents or resources specific to this hire." />
            </details>
          </div>
          <div v-show="wizardStep === 1" class="pto-section">
            <section v-if="serviceProfilesAvailable" class="pto-required">
              <h4>Service profiles to complete</h4>
              <p>Choose the sections this hire should fill out. Their answers will appear in the hire package for staff review.</p>
              <label v-for="profile in serviceProfileChoices" :key="profile.key" class="pto-check">
                <input v-model="selectedServiceProfiles" type="checkbox" :value="profile.key" />
                <span><strong>{{ profile.label }}</strong><small>{{ profile.help }}</small></span>
              </label>
            </section>
            <p v-if="pendingTrainingCount" class="pto-review-notice">{{ pendingTrainingCount }} imported or unfinished learning items are waiting for review. They won’t be assigned to this new hire. <a :href="onboardingSettingsUrl" target="_blank" rel="noopener">Review learning in the onboarding library ↗</a></p>
            <TrainingEditor v-model="training" :modules="availableModules" :tracks="availableTracks" :guides="availableGuides" selection-label="This hire">
              <template #preview="{ group, item }">
                <TrainingReviewPreview :agency-id="agencyId" :content-key="(group === 'moduleIds' ? 'module:' : 'track:') + item.id" :title="item.title || item.name" />
              </template>
              <template #guide-preview="{ guide }"><TrainingReviewPreview :agency-id="agencyId" :content-key="'guide:'+guide.key" :title="guide.title"/></template>
            </TrainingEditor>
            <details v-if="guideSetup?.courses?.length">
              <summary>View automatic guide assignments</summary>

              <ul><li v-for="course in guideSetup.courses" :key="course.key">{{ course.title }} · {{ guideStatus(course) }}</li></ul>
              <label v-if="guideSetup.courses.some(c => c.key === 'school-practice-guide')"><input v-model="expectedSchoolWork" type="checkbox" /> Expected to work in schools · Include the School Practice Guide</label>
              <p v-if="guideSetup.courses.some(c => !['ready', 'beta'].includes(c.status))">Some guides do not have a matching source edition yet. Add their content before assigning them. Supplied guide editions are ready for reading and reflection.</p>
            </details>
          </div>
          <!-- Credential delivery -->
          <div v-show="wizardStep === 2" class="pto-section"><OnboardingAccessSetup ref="accessSetup" :user-id="Number(candidate.id)" :agency-id="agencyId" />
            <label class="pto-section-label">How to deliver access</label>
            <div class="pto-radio-group">
              <label class="pto-radio-card" :class="{ active: sendMethod === 'token' }">
                <input type="radio" v-model="sendMethod" value="token" />
                <div class="pto-radio-body">
                  <div class="pto-radio-title">
                    <span>Continue with their personal link</span>
                    <span class="pto-radio-badge pto-badge-blue">Passwordless</span>
                  </div>
                  <p class="pto-radio-desc">Email the candidate their existing personal portal link (extended for 14 days) to their personal email. They can set a password later.</p>
                  <p class="pto-radio-email">→ {{ candidate.personal_email || candidate.email }}</p>
                </div>
              </label>



              <label class="pto-radio-card" :class="{ active: sendMethod === 'none' }">
                <input type="radio" v-model="sendMethod" value="none" />
                <div class="pto-radio-body">
                  <div class="pto-radio-title">
                    <span>No email — promote only</span>
                    <span class="pto-radio-badge pto-badge-gray">Manual</span>
                  </div>
                  <p class="pto-radio-desc">Promote the candidate to Onboarding without sending any automated email. You can send credentials manually later.</p>
                </div>
              </label>
            </div>
          </div>

          <!-- Summary -->
          <div class="pto-summary" v-if="selectedPackage && wizardStep === 3">
            <h4>Required documents</h4>
            <ul class="pto-document-list"><li v-for="doc in standardDocuments" :key="doc.id"><div>
              <strong>{{ doc.name }}</strong><span>{{ doc.action === 'review' ? 'Read and acknowledge' : 'Fill and sign' }}</span>
              <HireSetupDocumentPreview :agency-id="agencyId" :template-id="doc.id" :title="doc.name" />
            </div></li>
              <li><a :href="handbookPath" target="_blank" rel="noopener">Workplace handbook ↗</a><span>Sign acknowledgment</span></li></ul>
            <HirePackageContents :package-id="selectedPackageId" :edit-url="packageEditUrl" :standard-document-ids="standardIds" :preview-agency-id="agencyId" :preview-slug="route.params.organizationSlug" workbench />
            <h4 v-if="extraResources.length">Additional steps</h4>
            <ul><li v-for="resource in extraResources" :key="resource.id">{{ resource.title }} · {{ resource.required === false ? 'Optional' : 'Required' }}
              <HireSetupDocumentPreview v-if="resource.kind === 'document' && resource.templateId" :agency-id="agencyId" :template-id="resource.templateId" :title="resource.title" />
              <a v-else-if="previewResourceUrl(resource.url)" :href="previewResourceUrl(resource.url)" target="_blank" rel="noopener noreferrer">Preview resource ↗</a>
            </li></ul>
            <h4 v-if="reviewTraining.length">Additional training</h4>
            <ul><li v-for="item in reviewTraining" :key="item.key">{{ item.title }}
              <TrainingReviewPreview :agency-id="agencyId" :content-key="item.preview.moduleId ? 'module:'+item.preview.moduleId : item.preview.trackId ? 'track:'+item.preview.trackId : 'guide:'+item.preview.guideKey" :title="item.title" />
            </li></ul>
            <h4 v-if="reviewProfiles.length">Service profiles</h4>
            <ul><li v-for="profile in reviewProfiles" :key="profile.key">{{ profile.label }}</li></ul>
            <h4>Invitation and status</h4>
            <ul class="pto-summary-list">
              <li>Status changes to <strong>Onboarding</strong> and removed from Pre-Hire view</li>
              <li v-if="selectedPackage">
                Collection <strong>{{ selectedPackage.name }}</strong> is assigned
                (training, documents, and checklist items)
              </li>
              <li v-if="sendMethod === 'token'">A magic link is emailed to <strong>{{ candidate.personal_email || candidate.email }}</strong></li>
              <li v-else-if="sendMethod === 'login'">Workspace login instructions are emailed to <strong>{{ candidate.work_email }}</strong></li>
              <li v-else>No email sent — you'll deliver credentials manually</li>
            </ul>
          </div>
          </template>
        </div>
        <p v-if="errorMsg" class="pto-error" role="alert">{{ errorMsg }}</p>

        <!-- Footer -->
        <div class="pto-footer">
          <button class="pto-btn pto-btn-secondary" :disabled="promoting || savingAccess" @click="close">Cancel</button>
          <button v-if="wizardStep" class="pto-btn pto-btn-secondary" :disabled="promoting || savingAccess" @click="goTo(wizardStep - 1)">Back</button>
          <button v-if="wizardStep < 3" class="pto-btn pto-btn-primary" :disabled="!canContinue || savingAccess" @click="continueSetup">Continue →</button>
          <button v-if="wizardStep === 3"
            class="pto-btn pto-btn-primary"
            :disabled="promoting || !canContinue"
            @click="confirm"
          >
            <svg v-if="promoting" class="pto-spinner" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/></svg>
            {{ promoting ? 'Promoting…' : 'Confirm & Move to Onboarding' }}
          </button>
        </div>

      </div>
    </div>
  </Teleport>
</template>

<script setup>
import OnboardingAccessSetup from './OnboardingAccessReadiness.vue';
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import api from '../../services/api';
import { useRoute } from 'vue-router';
import HireSetupDocumentPreview from './HireSetupDocumentPreview.vue';
import TrainingReviewPreview from './TrainingReviewPreview.vue';
import HirePackageContents from './HirePackageContents.vue';
import PlotlineSignature from '../plotline/PlotlineSignature.vue';
import TrainingEditor from '../careers/JobTrainingDefaultsEditor.vue';
import HireWorkflowEditor from '../admin/HireWorkflowEditor.vue';

const props = defineProps({
  candidate: { type: Object, required: true },
  agencyId: { type: [String, Number], default: null }
});

const emit = defineEmits(['close', 'promoted']);

// ── State ─────────────────────────────────────────────────────────────────────
const route = useRoute();
const contractDefaults=ref(null);
const wizardStep = ref(0), wizardSteps = ['Documents', 'Training & profiles', 'Access', 'Review'];
const stepTitles = ['Build the onboarding packet', 'Choose training and profiles', 'Prepare account access', 'Review the complete packet'];
const dialog = ref(null), body = ref(null), stepHeading = ref(null);
let previousFocus;
function close() { if (!promoting.value && !savingAccess.value) emit('close'); }
function goTo(index) {
  wizardStep.value = index;
  if (body.value) body.value.scrollTop = 0;
  nextTick(() => stepHeading.value?.focus());
}
function trapTab(event) {
  const items = [...(dialog.value?.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary') || [])]
    .filter(item => item.getClientRects().length);
  const first = items[0], last = items.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
}
onMounted(() => { previousFocus = document.activeElement; stepHeading.value?.focus(); });
onBeforeUnmount(() => previousFocus?.focus());
const setupReady = ref(false), standardDocuments = ref([]), standardDocumentsError = ref('');
const standardIds = computed(() => standardDocuments.value.map(document => Number(document.id)));
const serviceProfilesAvailable = ref(false), selectedServiceProfiles = ref([]);
const training = ref({}), availableModules = ref([]), availableTracks = ref([]), availableGuides = ref([]);
const serviceProfileChoices = [
  { key: 'tutoring', label: 'Tutoring', help: 'Subjects, grade levels, formats, and experience' },
  { key: 'clinical', label: 'Clinical services', help: 'Practice settings, populations, and supervision needs' },
  { key: 'testing', label: 'Testing and assessment', help: 'Instruments and experience with administration, scoring, and interpretation' }
];
const reviewProfiles = computed(() => serviceProfileChoices.filter(profile => selectedServiceProfiles.value.includes(profile.key)));
const reviewTraining = computed(() => [
  ...availableModules.value.filter(item => training.value.moduleIds?.includes(Number(item.id)) && !packageContents.value?.modules?.some(module => Number(module.module_id) === Number(item.id))).map(item => ({ key: `module-${item.id}`, title: item.title, preview: { moduleId: item.id } })),
  ...availableTracks.value.filter(item => training.value.trackIds?.includes(Number(item.id)) && !packageContents.value?.trainingFocuses?.some(track => Number(track.track_id) === Number(item.id))).map(item => ({ key: `track-${item.id}`, title: item.name, preview: { trackId: item.id } })),
  ...(guideSetup.value?.courses || []).filter(course => guideStatus(course) === 'Included in onboarding').map(course => ({ key: course.key, title: course.title, preview: { guideKey: course.key } }))
]);
const extraResources = computed(() => (portalWorkflow.value.resources || []).filter(resource => !standardIds.value.includes(Number(resource.templateId))));
const canContinue = computed(() => setupReady.value && !standardDocumentsError.value && selectedPackageId.value &&
  Number(packageContents.value?.id) === Number(selectedPackageId.value) && !packageContents.value?.trainingNeedsReview);
const savingAccess = ref(false);
function guideStatus(course) {
  const required = training.value.guideRequirements?.[course.key] ?? (course.key === 'school-practice-guide' && expectedSchoolWork.value || course.onboardingDefault);
  return required ? 'Included in onboarding' : 'Available for assignment';
}
const packageContents = ref(null), portalWorkflow = ref({ resources: [] }), documentTemplates = ref([]);
const documentEditUrl = computed(() => `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/documents?agencyId=${props.agencyId}`);
const packageEditUrl = computed(() => `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/settings?agencyId=${props.agencyId}&category=workflow&item=packages`);
const onboardingSettingsUrl = computed(() => `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/hiring/onboarding-library?agencyId=${props.agencyId}`);
const handbookPath = computed(() => `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/workplace-handbook?agencyId=${props.agencyId}`);
const previewResourceUrl = value => { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; } };
function onPackageLoaded(value) { if (JSON.stringify(value) !== JSON.stringify(packageContents.value)) packageContents.value = value; }
const guideSetup = ref(null), expectedSchoolWork = ref(false), pendingTrainingCount=ref(0);
const packages = ref([]);
const accessSetup = ref(null);
const eligibleCollections = list => (Array.isArray(list) ? list : []).filter(p => p.package_type === 'onboarding' && !p.trainingNeedsReview && p.is_active !== false && p.is_active !== 0 && p.is_active !== '0' && (!p.agency_id || Number(p.agency_id) === Number(props.agencyId)));
async function refreshCollections() {
  errorMsg.value = '';
  try {
    const { data } = await api.get('/hiring/onboarding-workbench', { params: { agencyId: props.agencyId } });
    packages.value = eligibleCollections(data.packages);
    if (!packages.value.some(p => String(p.id) === String(selectedPackageId.value))) selectedPackageId.value = null;
  } catch (e) { errorMsg.value = e.response?.data?.error?.message || 'Could not refresh collections.'; }
}
async function continueSetup() {
  if (!canContinue.value || savingAccess.value) return;
  if (wizardStep.value === 2) {
    savingAccess.value = true;
    try { if (!(await accessSetup.value?.save())) return; }
    finally { savingAccess.value = false; }
  }
  goTo(wizardStep.value + 1);
}
const packagesLoading = ref(true);
const selectedPackageId = ref(null);
const sendMethod = ref('token');
const promoting = ref(false);
const errorMsg = ref('');

// Role-based defaults
const roleMatchedPackageId = ref(null);
const roleMatchedPackageName = ref('');
const agencyDefaultPackageId = ref(null);

// ── Computed ──────────────────────────────────────────────────────────────────
const fullName = computed(() => `${props.candidate.first_name || ''} ${props.candidate.last_name || ''}`.trim() || props.candidate.email);
const initials = computed(() => ((props.candidate.first_name || '').charAt(0) + (props.candidate.last_name || '').charAt(0)).toUpperCase() || '?');
const COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#3b82f6','#8b5cf6'];
const avatarStyle = computed(() => ({ background: COLORS[(props.candidate.id || 0) % COLORS.length], color: 'white' }));

const selectedPackage = computed(() =>
  selectedPackageId.value ? packages.value.find((p) => p.id === selectedPackageId.value || String(p.id) === String(selectedPackageId.value)) : null
);

// ── Load packages + settings ──────────────────────────────────────────────────
onMounted(async () => {
  try {
    const params = props.agencyId ? { agencyId: props.agencyId } : {};

    const [libraryRes, settingsRes, guidesRes, workspaceRes] = await Promise.all([
      api.get('/hiring/onboarding-workbench', { params }),
      api.get('/hiring/settings', { params }),
      api.get(`/hiring/onboarding-workbench/access/${props.candidate.id}`, { params }),
      api.get(`/hiring/candidates/${props.candidate.id}/hire-packages`, { params })
    ]);

    const phase = workspaceRes.data?.phases?.onboarding || {};
    contractDefaults.value = phase.contractDefaults || null;
    standardDocuments.value = libraryRes.data.standardDocuments || phase.standardDocuments || [];
    standardDocumentsError.value = phase.standardDocumentsError || '';
    serviceProfilesAvailable.value = phase.serviceProfiles === true;
    selectedServiceProfiles.value = phase.selectedServiceProfiles || [];
    training.value = phase.training || {};
    const catalog=libraryRes.data.training||{items:[],reviewRequired:false},allowed=item=>!catalog.reviewRequired||item.ready;
    pendingTrainingCount.value=catalog.items.filter(item=>!item.ready).length;
    availableModules.value=catalog.items.filter(item=>item.kind==='module'&&allowed(item));
    availableTracks.value=catalog.items.filter(item=>item.kind==='track'&&allowed(item));
    availableGuides.value=(guidesRes.data?.guideSetup?.courses||[]).filter(course=>['ready','beta'].includes(course.status)&&catalog.items.some(item=>item.kind==='guide'&&item.id===course.key&&allowed(item)));
    if(catalog.reviewRequired){
      const permitted=new Set(catalog.items.filter(item=>item.ready).map(item=>item.key));
      training.value={...training.value,moduleIds:(training.value.moduleIds||[]).filter(id=>permitted.has('module:'+id)),trackIds:(training.value.trackIds||[]).filter(id=>permitted.has('track:'+id)),guideRequirements:{...training.value.guideRequirements}};
      for(const item of catalog.items.filter(item=>item.kind==='guide'&&!item.ready))training.value.guideRequirements[item.id]=false;
    }
    guideSetup.value = {...guidesRes.data.guideSetup,courses:availableGuides.value}; expectedSchoolWork.value = guidesRes.data.guideSetup?.expectedSchoolWork;
    packages.value = eligibleCollections(libraryRes.data.packages);
    const settings = settingsRes.data?.settings || settingsRes.data || {};
    documentTemplates.value = libraryRes.data.templates || [];
    portalWorkflow.value = workspaceRes.data?.phases?.onboarding?.workflow || { ...settings.portal_workflow, resources: (settings.portal_workflow?.resources || []).filter(r => r.phase === 'onboarding') };

    agencyDefaultPackageId.value = settings.default_onboarding_package_id || null;

    // Match candidate's applied role to role_package_mappings
    const role = props.candidate.applied_role;
    if (role && Array.isArray(settings.role_package_mappings)) {
      const match = settings.role_package_mappings.find(
        (m) => m.role && m.role.toLowerCase() === role.toLowerCase()
      );
      if (match?.packageId) {
        const matched = packages.value.find((p) => String(p.id) === String(match.packageId));
        roleMatchedPackageId.value = matched?.id || null;
        roleMatchedPackageName.value = matched?.name || '';
      }
    }

    // A facilitator collection must never become a provider's default merely
    // because it is the only collection available.
    selectedPackageId.value = [workspaceRes.data?.phases?.onboarding?.packageId, workspaceRes.data?.phases?.onboarding?.suggestedPackageId, roleMatchedPackageId.value, agencyDefaultPackageId.value]
      .find(id => id && packages.value.some(p => String(p.id) === String(id))) || null;
    setupReady.value = true;

  } catch (e) {
    errorMsg.value = e.response?.data?.error?.message || 'Could not load onboarding setup.';
  } finally {
    packagesLoading.value = false;
  }
});

// ── Confirm ───────────────────────────────────────────────────────────────────
const confirm = async () => {
  if (!canContinue.value || wizardStep.value !== 3 || promoting.value) return;
  promoting.value = true;
  errorMsg.value = '';
  try {
    if (!(await accessSetup.value?.save())) { goTo(2); return; }
    const params = props.agencyId ? { agencyId: props.agencyId } : {};
    await api.post(
      `/users/${props.candidate.id}/promote-to-onboarding`,
      {
        packageId: selectedPackageId.value || null,
        portalWorkflow: portalWorkflow.value,
        reviewedStandardDocuments: standardDocuments.value,
        onboardingTraining: training.value,
        ...(serviceProfilesAvailable.value ? { onboardingServiceProfiles: selectedServiceProfiles.value } : {}),
        ...(guideSetup.value?.courses?.some(c => c.key === 'school-practice-guide') ? { expectedSchoolWork: expectedSchoolWork.value } : {}),
        sendMethod: sendMethod.value
      },
      { params }
    );
    emit('promoted', { candidateId: props.candidate.id });
  } catch (e) {
    errorMsg.value = e.response?.data?.error?.message || 'Failed to promote. Please try again.';
  } finally {
    promoting.value = false;
  }
};
</script>

<style scoped>
.packet-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px}.packet-cards button{padding:20px;text-align:left;background:white;border:1px solid #c4d7cd;border-radius:12px;color:#214a3b;font:inherit;cursor:pointer}.packet-cards button[aria-pressed=true]{border:2px solid #21563f;background:#f0f6f1}.packet-cards span{display:block;font-size:14px;line-height:1.6;color:#5b7367;margin-top:6px}.pto-select{max-width:520px}.pto-review-notice{padding:18px;background:#fff7e9;border:1px solid #eed8b7;border-radius:12px}.pto-body>.pto-required .pto-document-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;list-style:none;padding:0}.pto-body>.pto-required .pto-document-list li{padding:20px;border:1px solid #cdded2;background:white;border-radius:12px}.pto-body>.pto-required .pto-document-list li strong{font-size:17px}.pto-body>.pto-required .pto-document-list li span{display:block;margin:8px 0;color:#537363}.pto-body>.pto-required .pto-document-list li>div{width:100%}@media(max-width:700px){.pto-body>.pto-required .pto-document-list{grid-template-columns:1fr}}

.pto-collection-actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0}.pto-new-collection{display:grid;gap:12px;padding:16px;background:#f4f8f7;border-radius:8px}.pto-new-collection label{display:grid;gap:6px}.pto-new-collection input,.pto-new-collection textarea{padding:10px;font:inherit;border:1px solid #bdccc6;border-radius:5px}
.pto-overlay {
  position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 9999;
  display: flex;
}
.pto-modal {
  background: #fff; width: 100%; height: 100dvh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 80px rgba(0,0,0,0.25);
}

/* Header */
.pto-header { display: flex; align-items: center; justify-content: space-between; padding: 20px 26px; background: #f3f7f4; border-bottom: 1px solid #f3f4f6; }
.pto-header-left { display: flex; align-items: center; gap: 12px; }
.pto-avatar { width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: 700; color: white; flex-shrink: 0; }
.pto-title { font-size: clamp(1.35rem, 3vw, 1.85rem); font-weight: 750; color: #111827; margin: 0; }
.pto-subtitle { font-size: 12px; color: #6b7280; margin: 2px 0 0; }
.pto-close { background: transparent; border: none; font-size: 18px; color: #9ca3af; cursor: pointer; padding: 4px 8px; border-radius: 6px; }
.pto-close:hover { color: #111827; background: #f3f4f6; }

/* Gate */
.pto-gate-banner { display: flex; align-items: center; gap: 10px; background: #fef2f2; border-bottom: 1px solid #fecaca; padding: 12px 24px; font-size: 13px; color: #991b1b; }

/* Body */
.pto-body { padding: 20px 26px; display: flex; flex-direction: column; gap: 20px; overflow-y: auto; overscroll-behavior: contain; min-height: 0; flex:1; }
.pto-body-disabled { opacity: 0.45; pointer-events: none; }

.pto-field-row { display: flex; align-items: center; gap: 12px; }
.pto-label { font-size: 12px; font-weight: 600; color: #6b7280; width: 120px; flex-shrink: 0; }
.pto-value { font-size: 13px; color: #111827; font-weight: 500; }

/* Sections */
.pto-section { display: flex; flex-direction: column; gap: 8px; }
.pto-section-label { font-size: 13px; font-weight: 700; color: #111827; }
.pto-section-hint { font-size: 12px; color: #6b7280; margin: 0; line-height: 1.5; }
.pto-loading { font-size: 13px; color: #9ca3af; }

.pto-select { width: 100%; border: 1px solid #e5e7eb; border-radius: 8px; padding: 9px 12px; font-size: 13px; background: white; color: #111827; }

.pto-package-preview { margin-top: 8px; background: #f9fafb; border-radius: 8px; padding: 10px 12px; display: flex; gap: 8px; align-items: flex-start; }
.pto-pkg-type-badge { font-size: 10px; font-weight: 700; background: #e0e7ff; color: #3730a3; padding: 2px 8px; border-radius: 20px; white-space: nowrap; flex-shrink: 0; margin-top: 1px; }
.pto-pkg-desc { font-size: 12px; color: #6b7280; line-height: 1.5; }

.pto-role-hint { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #6b7280; margin-top: 4px; }
.pto-link-btn { background: transparent; border: none; color: #2563eb; font-size: 12px; cursor: pointer; padding: 0; text-decoration: underline; }

/* Radio cards */
.pto-radio-group { display: flex; flex-direction: column; gap: 8px; }
.pto-radio-card { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; border: 1.5px solid #e5e7eb; border-radius: 10px; cursor: pointer; transition: border-color 0.15s; }
.pto-radio-card.active { border-color: #2563eb; background: #eff6ff; }
.pto-radio-card.disabled { opacity: 0.5; cursor: not-allowed; }
.pto-radio-card input[type="radio"] { margin-top: 2px; flex-shrink: 0; cursor: pointer; }
.pto-radio-body { flex: 1; }
.pto-radio-title { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #111827; margin-bottom: 4px; }
.pto-radio-desc { font-size: 12px; color: #6b7280; margin: 0 0 4px; line-height: 1.5; }
.pto-radio-email { font-size: 12px; color: #2563eb; margin: 0; font-family: monospace; }
.pto-radio-email-warn { color: #dc2626; font-family: inherit; }
.pto-radio-badge { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 20px; }
.pto-badge-blue { background: #dbeafe; color: #1e40af; }
.pto-badge-green { background: #dcfce7; color: #166534; }
.pto-badge-gray { background: #f3f4f6; color: #6b7280; }

/* Summary */
.pto-summary { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 10px; padding: 12px 14px; }
.pto-summary-title { font-size: 12px; font-weight: 700; color: #166534; margin-bottom: 6px; }
.pto-summary-list { margin: 0; padding-left: 16px; font-size: 12px; color: #374151; line-height: 2; }

/* Footer */
.pto-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 16px 24px; border-top: 1px solid #f3f4f6; }
.pto-btn { padding: 9px 18px; border-radius: 8px; font-size: 13px; font-weight: 600; border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; }
.pto-btn-secondary { background: white; color: #374151; border: 1px solid #e5e7eb; }
.pto-btn-secondary:hover { background: #f9fafb; }
.pto-btn-primary { background: #111827; color: white; }
.pto-btn-primary:hover:not(:disabled) { background: #1f2937; }
.pto-btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

/* Error */
.pto-error { background: #fef2f2; color: #991b1b; font-size: 13px; padding: 10px 24px; border-top: 1px solid #fecaca; }

/* Spinner */
@keyframes spin { to { transform: rotate(360deg); } }
.pto-spinner { animation: spin 0.8s linear infinite; }
.pto-wizard{display:flex;gap:8px;padding:16px 24px}.pto-wizard button{flex:1;padding:10px;border:1px solid #d8e2dd;border-radius:7px;background:#fff;color:#234e3f}.pto-wizard button[aria-current=step]{background:#165c46;color:white}
.step-heading{margin:0;color:#183e32;font-size:1.25rem}.pto-required,.pto-customize{padding:18px 20px;border:1px solid #d9e6df;border-radius:12px;background:#f5f9f6}.pto-required header,.pto-document-list li{display:flex;justify-content:space-between;align-items:baseline;gap:14px}.pto-required h4,.pto-summary h4{margin:0;color:#203e34}.pto-required p,.pto-required header span,.pto-document-list span{font-size:.875rem;color:#4c665c}.pto-document-list{padding:0;list-style:none}.pto-document-list li{padding:9px 0;border-bottom:1px solid #dce7e0}.pto-required a{color:#185a45}.pto-check{display:flex;align-items:flex-start;gap:10px;padding:10px 0}.pto-check small{display:block;color:#4c665c;margin-top:4px}.pto-customize summary{cursor:pointer;color:#185a45;font-weight:650}.pto-customize :deep(.workflow-editor){margin-top:20px}.pto-error{margin:0}.pto-wizard button:disabled{opacity:.65}.pto-wizard button[aria-current=step]{opacity:1}.pto-footer{flex-wrap:wrap;flex-shrink:0}.pto-summary h4{margin:12px 0 6px}
@media(max-width:650px){.pto-overlay{padding:0}.pto-modal{height:100dvh;max-height:100dvh;border-radius:0}.pto-header,.pto-body,.pto-footer,.pto-wizard{padding:12px 15px}.pto-wizard{gap:4px}.pto-wizard button{font-size:.75rem;padding:8px 3px}.pto-document-list li{flex-direction:column;gap:3px}.pto-body{flex:1}.pto-avatar{display:none}}
.pto-body>*{width:100%;max-width:1160px;margin-inline:auto;box-sizing:border-box}.pto-wizard{width:min(1160px,100%);margin-inline:auto;box-sizing:border-box;flex-shrink:0}.pto-header-left :deep(.plotline-signature){justify-content:flex-start;padding:0 0 6px}.pto-document-list li>div{min-width:0;flex:1}.pto-document-list li>div>span{display:block}.pto-document-list :deep(.setup-document-preview){margin:7px 0}.pto-footer{background:#fff}
</style>
