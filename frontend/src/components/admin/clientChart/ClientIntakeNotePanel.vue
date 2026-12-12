<template>
  <div class="cin">
    <!-- Header -->
    <header class="cin-header">
      <div class="cin-header__title-row">
        <h3 class="cin-title">Intake Note</h3>
      </div>
      <div class="cin-header__actions">
        <button v-if="canRemoveImported" type="button" class="cdp-btn-soft" :disabled="busy" @click="removeImported">Remove imported copy</button>
        <button
          v-if="draft?.id"
          type="button"
          class="cdp-btn-primary"
          :disabled="busy"
          @click="openNoteAidIntake"
        >
          {{ draft.status === 'final' ? 'Amend intake sections' : 'Edit Note' }}
        </button>
        <div v-if="assignedProvider" class="cin-more-wrap">
          <button
            type="button"
            class="cdp-btn-soft"
            :disabled="busy"
            aria-haspopup="menu"
            :aria-expanded="showMoreMenu"
            @click="showMoreMenu = !showMoreMenu"
          >
            More ▾
          </button>
          <div v-if="showMoreMenu" class="cin-more-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              :disabled="busy || isHistoricalView || draft?.status === 'final'"
              @click="runMoreAction('generate')"
            >
              {{ busy && busyAction === 'generate' ? 'Generating…' : (draft ? 'Regenerate draft' : 'Generate draft') }}
            </button>
            <button
              type="button"
              role="menuitem"
              :disabled="busy || isHistoricalView"
              @click="runMoreAction('import')"
            >
              {{ draft?.status === 'final' ? 'Import a separate intake' : 'Import pasted intake' }}
            </button>
          </div>
        </div>
      </div>
    </header>

    <IntakeSectionAmendments v-if="draft?.status === 'final'" ref="sectionAmendments" :date-of-service="draft.dateOfService" :client-id="clientId" :intake-draft-id="draft.id" :agency-id="client?.agency_id || agencyStore.currentAgency?.id" :confirmed-diagnoses="activeDiagnosis?.diagnoses?.length ? activeDiagnosis.diagnoses : activeDiagnosis ? [activeDiagnosis] : []" @updated="load({draftId:draft.id})" />
    <ClientClinicalContextEditor v-if="draft?.status === 'final' && client?.agency_id" :agency-id="client.agency_id" :client-id="clientId" :presenting-problem="draft.sections?.find(section=>/presenting[ _]problem/i.test(section.key))?.body" />
    <div v-if="phiBanner" class="phi-warning cin-phi">
      <strong>PHI access</strong>
      <span class="muted"> Chart demographics stay on this page.</span>
    </div>

    <div v-if="isHistoricalView" class="cin-history-banner">
      <span>Viewing a previous intake note.</span>
      <button type="button" class="cdp-text-link" @click="backToCurrent">Back to current</button>
    </div>

    <!-- Client info bar -->
    <div class="cin-client-bar">
      <ClientChartAvatar
        :initials="clientInitials"
        :full-name="clientName"
        :photo-path="clientPhotoPath"
        size="md"
      />
      <div class="cin-client-bar__info">
        <strong class="cin-client-bar__name">{{ clientName || 'Client' }}</strong>
        <div v-if="clientDemoLine" class="cin-client-bar__demo muted">{{ clientDemoLine }}</div>
        <div class="cin-client-bar__meta muted">
          <span v-if="clinicianLabel"><span class="cin-meta-label">Clinician</span> {{ clinicianLabel }}</span>
          <span v-if="intakeDateLabel"><span class="cin-meta-label">Intake date</span> {{ intakeDateLabel }}</span>
          <span v-if="draft?.createdAt"><span class="cin-meta-label">Added</span> {{ new Date(draft.createdAt).toLocaleDateString() }}</span>
          <span v-if="draft?.id"><span class="cin-meta-label">Record</span> #{{ draft.id }}</span>
          <span v-if="draft?.serviceCode || suggestedCode">
            <span class="cin-meta-label">Service code</span>
            <code class="mono">{{ draft?.serviceCode || suggestedCode }}</code>
          </span>
        </div>
      </div>
      <div class="cin-client-bar__status">
        <span class="cin-status-chip" :class="statusChipClass">{{ statusLabel }}</span>
      </div>
    </div>

    <p v-if="draft?.recordsImport" class="hint">Imported intake record · nonbillable · no appointment link. The original source is retained here; use a separate note for a new service.</p>
    <div v-if="loading && !draft" class="muted cin-loading">Loading intake note…</div>
    <div v-if="error" class="error" role="alert">{{ error }}</div>

    <template v-if="!loading || draft">
      <p v-if="draft && assignedProvider === false" class="cin-callout">No clinician is assigned. An authorized clinician must review this record before using it for current care.</p>
      <div v-if="assignedProvider === false && !draft" class="cin-callout">
        Assign a clinician to generate an intake note (credential selects 90791 vs H0031).
      </div>

      <div v-else-if="!draft && !error && assignedProvider === true" class="cin-empty">
        <p class="muted">No intake note on file yet.</p>
        <button
          type="button"
          class="cdp-btn-primary"
          :disabled="busy"
          @click="generateDraft"
        >
          {{ busy && busyAction === 'generate' ? 'Generating…' : 'Generate draft' }}
        </button>
      </div>

      <div v-else-if="draft" class="cin-body">
        <!-- Main column -->
        <main class="cin-main">
          <!-- Diagnosis -->
          <section v-if="activeDiagnosis || draft.recordsImport || diagnosisDisplay.excluded.length" ref="diagnosisAnchor" class="cin-panel cin-dx">
            <div class="cin-panel__head">
              <h4>Diagnosis</h4>
              <button v-if="draft.status === 'final'" type="button" class="cdp-btn-soft" @click="sectionAmendments?.open('diagnoses')">Amend diagnoses on this intake</button>
              <span v-if="diagnosisConfirmed" class="cin-chip cin-chip--ok" role="status">Diagnosis confirmed on this intake</span>
              <span v-else-if="diagnosisPending && draft.status !== 'final'" class="cin-chip cin-chip--warn">Review diagnosis</span>
            </div>
            <aside v-if="guidedReview && reviewStep === 'diagnosis' && activeDiagnosis?.code" class="cin-review-guide" aria-label="Review imported diagnosis">
              <p>Please accept this diagnosis if accurate. It was copied directly from your most recent intake note.</p>
              <button type="button" class="cdp-btn-primary" :disabled="busy" @click="acceptGuidedDiagnosis">Accept {{ activeDiagnosis.code }}</button>
              <button type="button" class="cdp-btn-soft" @click="reviewStep = ''">Review or edit</button>
            </aside>
            <IntakeEventWarning v-if="draft.status!=='final' && !isHistoricalView" v-model="unknownAcknowledged" :codes="unknownCodes" />
            <p v-if="diagnosisDisplay.excluded.length" role="status">Administrative payer or invalid entries were excluded from this diagnosis display. The original source is retained. Use the diagnosis amendment to correct the record.</p>
            <p v-if="!activeDiagnosis?.code">No diagnosis is documented in this intake.</p>
            <ul v-else class="cin-diagnoses">
              <li v-for="dx in activeDiagnosis.diagnoses?.length ? activeDiagnosis.diagnoses : [activeDiagnosis]" :key="dx.code">
                <code>{{ dx.code }}</code> {{ dx.description }}
                <span v-if="isAdjustmentCode(dx.code) && (draft.status==='final' || isHistoricalView)"> · Precipitating event month and year: {{ dx.stressorEventMonth || dx.review?.stressor_event_month || 'Not recorded in this intake' }}</span>
              </li>
            </ul>
            <label v-for="dx in (showDxEdit ? [] : intakeAdjustmentDiagnoses)" :key="dx.code" class="cin-review-check">
              {{ dx.code }} · Precipitating event month and year
              <ClinicalEventMonth v-model="eventMonths[dx.code]" :max="eventMonthLimit" :disabled="busy" required />
            </label>
            <p v-if="diagnosisUnsupported" class="cin-dx-rationale">Check this code against the source before confirming it.</p>
            <button v-if="activeDiagnosis?.justification" type="button" class="cin-rationale-toggle cdp-text-link" @click="showRationale = !showRationale">
              {{ showRationale ? 'Hide' : 'Show' }} diagnostic rationale
            </button>
            <p v-if="showRationale && activeDiagnosis?.justification" class="cin-dx-rationale muted">{{ activeDiagnosis.justification }}</p>
            <div v-if="draft.status !== 'final' && !isHistoricalView" class="cin-dx-actions">
              <button v-if="activeDiagnosis?.code && (!diagnosisConfirmed || diagnosisTimingNeedsSave)" type="button" class="cdp-btn-primary" :disabled="busy" @click="confirmDx('confirmed')">
                {{ busyAction === 'dx' ? 'Saving…' : 'Confirm diagnosis' }}
              </button>
              <button type="button" class="cdp-btn-soft" :disabled="busy" @click="showDxEdit = !showDxEdit">
                {{ activeDiagnosis?.code ? 'Edit diagnosis' : 'Add diagnosis' }}
              </button>
              <p v-if="diagnosisConfirmed" class="muted">Review the note below and select Finalize intake to complete the record.</p>
            </div>
            <div v-if="showDxEdit && !isHistoricalView" class="cin-dx-edit">
              <input v-model="dxEdit.code" class="filters-input" placeholder="ICD-10 code" />
              <input v-model="dxEdit.description" class="filters-input" placeholder="Description" />
              <label v-if="isAdjustmentCode(dxEdit.code)">Precipitating event month and year
                <ClinicalEventMonth v-model="eventMonths[normalizedDxCode(dxEdit.code)]" :max="eventMonthLimit" required />
              </label>
              <textarea
                v-model="dxEdit.justification"
                class="filters-input"
                rows="3"
                placeholder="Diagnostic justification"
              />
              <textarea v-model="dxEdit.comment" class="filters-input" rows="2" placeholder="Reason for change (audit)" />
              <button type="button" class="cdp-btn-primary" :disabled="busy" @click="confirmDx('updated')">
                Save updated diagnosis
              </button>
            </div>
          </section>

          <section v-if="draft.status !== 'final'" class="cin-panel cin-source-review">
            <details>
              <summary>{{ draft.recordsImport ? 'Original imported intake' : 'Source used to prepare this draft' }}</summary>
              <p v-if="!draft.recordsImport">Check the draft against the source and correct unsupported observations, risk findings and diagnoses.</p>
              <p v-if="draft.sourceReview?.importedDocument">Document #{{ draft.sourceReview.importedDocument.documentId }} · extraction #{{ draft.sourceReview.importedDocument.requestId }}</p>
              <p v-if="draft.sourceReview?.unresolvedSourceLines?.length">Source lines marked for review · {{ draft.sourceReview.unresolvedSourceLines.map(row => row.line).join(', ') }}</p>
              <pre class="cin-section__body">{{ draft.sourceReview?.sourceText || 'The original source could not be loaded.' }}</pre>
            </details>
          </section>

          <section v-for="sec in draft.sections" :key="sec.key" :ref="el => setSectionRef(sec.key, el)" class="cin-panel cin-note-section">
            <div class="cin-panel__head">
              <h4>{{ sec.label }}</h4>
            </div>
            <pre class="cin-section__body">{{ sec.body || '—' }}</pre>
          </section>

          <aside v-if="guidedReview && !isHistoricalView" ref="intakeApprovalAnchor" class="cin-review-guide" aria-label="Intake approval">
            <template v-if="reviewStep === 'intake'">
              <p>Do you approve this intake? Review the imported note and the diagnosis copied from it before continuing.</p>
              <button type="button" class="cdp-btn-soft" @click="reviewStep = ''">No, review or edit</button>
            </template>
            <button v-if="draft.status === 'final'" type="button" class="cdp-btn-primary" @click="openGuidedPlan">Approve intake and continue to treatment plan</button>
          </aside>
          <section v-if="draft.status !== 'final' && !isHistoricalView" class="cin-panel cin-finalize">
            <h4>Finalize intake</h4>
            <template v-if="!draft.recordsImport">
              <label v-if="appointmentOptions.length" class="cin-review-check">Intake appointment
                <select v-model="selectedClinicalSessionId" class="filters-input" :disabled="busy">
                  <option value="">Choose the matching appointment</option>
                  <option v-for="option in appointmentOptions" :key="option.clinicalSessionId" :value="String(option.clinicalSessionId)">{{ appointmentLabel(option) }}</option>
                </select>
              </label>
              <p v-else-if="appointmentOptionsUnavailable" class="error">Appointment information could not be loaded. Refresh before finalizing.</p>
              <p v-else>No matching appointment is available. The intake will be saved in the chart.</p>
              <label class="cin-review-check"><input v-model="appointmentReviewed" type="checkbox" :disabled="busy" /> I checked the appointment information.</label>
            </template>
            <label class="cin-review-check"><input v-model="sourceCompared" type="checkbox" :disabled="busy" /> Confirm all sections. I reviewed the complete note against the source and corrected unsupported claims.</label>
            <p v-if="diagnosisPending && draft.recordsImport" class="muted">Confirm or update the documented diagnosis above before finalizing.</p>
            <button type="button" class="cdp-btn-primary" :disabled="busy || !canFinalize" @click="finalize">
              {{ busyAction === 'finalize' ? 'Finalizing…' : guidedReview ? 'Approve intake and continue to treatment plan' : draft.recordsImport ? 'Finalize intake' : 'Finalize intake only' }}
            </button>
            <button v-if="!draft.recordsImport" type="button" class="cdp-btn-soft" :disabled="busy || !canFinalize" @click="finalizeAndEditPlan">Finalize &amp; edit treatment plan</button>
          </section>
          <p v-else-if="draft.recordsImport && draft.status === 'final'" class="cin-panel" role="status">Imported intake finalized{{ draft.finalizedAt ? ' · ' + formatWhen(draft.finalizedAt) : '' }}.</p>

          <!-- Treatment plan preview (when present) -->
          <section v-if="treatmentPlan && (treatmentPlan.goals || []).length" class="cin-panel cin-tp">
            <div class="cin-panel__head">
              <h4>Draft treatment plan</h4>
              <span class="cin-chip cin-chip--sm">{{ (treatmentPlan.goals || []).length }} goal{{ (treatmentPlan.goals || []).length === 1 ? '' : 's' }}</span>
            </div>
            <div v-for="(goal, idx) in (treatmentPlan.goals || [])" :key="idx" class="cin-section cin-section--static">
              <div class="cin-section__head">
                <strong>Goal {{ idx + 1 }}</strong>
              </div>
              <pre class="cin-section__body">{{ formatGoal(goal) }}</pre>
            </div>
          </section>
        </main>

        <!-- Right sidebar -->
        <aside class="cin-sidebar">
          <!-- Quick nav -->
          <nav v-if="draft.sections?.length" class="cin-nav" aria-label="Section navigation">
            <h5 class="cin-sidebar__heading">Sections</h5>
            <button
              v-for="sec in draft.sections"
              :key="'nav-' + sec.key"
              type="button"
              class="cin-nav__item"
              @click="scrollToSection(sec.key)"
            >
              {{ sec.label }}
            </button>
          </nav>

          <!-- Clinical summary -->
          <div v-if="summaryBullets.length" class="cin-summary">
            <h5 class="cin-sidebar__heading">Clinical summary</h5>
            <ul>
              <li v-for="(bullet, bi) in summaryBullets" :key="bi">{{ bullet }}</li>
            </ul>
          </div>

          <!-- Note details -->
          <div class="cin-details">
            <h5 class="cin-sidebar__heading">Note details</h5>
            <dl class="cin-details__list">
              <div><dt>Status</dt><dd>{{ statusLabel }}</dd></div>
              <div v-if="draft.createdAt"><dt>Created</dt><dd>{{ formatWhen(draft.createdAt) }}</dd></div>
              <div v-if="draft.updatedAt"><dt>Updated</dt><dd>{{ formatWhen(draft.updatedAt) }}</dd></div>
              <div v-if="draft.finalizedAt"><dt>Finalized</dt><dd>{{ formatWhen(draft.finalizedAt) }}</dd></div>
              <div v-if="draft.serviceCode"><dt>Service code</dt><dd><code class="mono">{{ draft.serviceCode }}</code></dd></div>
            </dl>
          </div>

          <!-- Sidebar actions -->
          <div class="cin-sidebar__actions">

            <button
              v-if="treatmentPlan || draft.status === 'final'"
              type="button"
              class="cdp-btn-soft cin-sidebar__btn"
              @click="openNoteAidPlan"
            >
              Open treatment plan
            </button>
            <button
              v-if="treatmentPlan"
              type="button"
              class="cdp-btn-soft cin-sidebar__btn"
              @click="$emit('navigate', 'treatment-plans')"
            >
              View on chart
            </button>
          </div>
        </aside>
      </div>

      <!-- Previous intake notes -->
      <section v-if="history.length > 1" class="cin-history">
        <h4 class="cin-history__title">Previous Intake Notes</h4>
        <div class="cin-history__list">
          <div
            v-for="item in history"
            :key="item.id"
            class="cin-history__row"
            :class="{ 'cin-history__row--active': Number(draft?.id) === Number(item.id) }"
          >
            <div class="cin-history__date">{{ formatHistoryDate(item) }}</div>
            <span class="cin-status-chip cin-status-chip--sm" :class="historyStatusClass(item.status)">
              {{ historyStatusLabel(item.status) }}
            </span>
            <span v-if="item.serviceCode" class="mono tiny muted">{{ item.serviceCode }}</span>
            <button
              type="button"
              class="cdp-text-link"
              :disabled="Number(draft?.id) === Number(item.id)"
              @click="viewHistory(item.id)"
            >
              View
            </button>
          </div>
        </div>
      </section>
    </template>

    <NoteAidIntakeImportReview
      v-if="Number(clientId || 0)"
      :open="showImport"
      :client-id="Number(clientId)"
      @close="showImport = false"
      @imported="onIntakeImported"
    />
  </div>
</template>

<script setup>
import IntakeEventWarning from '../../clinical/IntakeEventWarning.vue';
import ClinicalEventMonth from '../../clinical/ClinicalEventMonth.vue';
import {reviewedDiagnosisRows} from '../../../utils/diagnosisContent.js';
import IntakeSectionAmendments from '../../clinical/IntakeSectionAmendments.vue';
import ClientClinicalContextEditor from '../../clinical/ClientClinicalContextEditor.vue';
import { getActivePinia } from 'pinia';
import { useAuthStore } from '../../../store/auth';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import api from '../../../services/api';
import { useAgencyStore } from '../../../store/agency';
import { treatmentPlanUpdaterQuery, intakeDraftEditorQuery, noteAidPath, planReviewResumeQuery } from '../../../utils/noteAidLaunch.js';
import NoteAidIntakeImportReview from '../../clinical/NoteAidIntakeImportReview.vue';
import ClientChartAvatar from './ClientChartAvatar.vue';

const props = defineProps({
  initialDraftId: {type:[Number,String],default:null},
  clientId: { type: [Number, String], required: true },
  assignedProvider: { type: Boolean, default: null },
  suggestedCode: { type: String, default: '' },
  phiBanner: { type: Boolean, default: false },
  client: { type: Object, default: null }
});
const guidedReview = computed(() => chartQuery.value.planReview === 'intake' && Number(chartQuery.value.reviewPlanId) > 0
  && !!planReviewResumeQuery(chartQuery.value, { clientId: props.clientId, agencyId: chartQuery.value.agencyId }));
const diagnosisAnchor = ref(null);
const intakeApprovalAnchor = ref(null);
const reviewStep = ref('');
const guidedReviewStarted = ref(false);
const emit=defineEmits(['navigate','removed','review-updated']);

const router = useRouter();
const chartQuery = computed(() => router.currentRoute?.value?.query || {});
const agencyStore = useAgencyStore();
const auth=getActivePinia()?useAuthStore():null;
const canRemoveImported=computed(()=>draft.value?.removableImported && ['admin','super_admin'].includes(auth?.user?.role));

const loading = ref(false);
const busy = ref(false);
const busyAction = ref('');
const error = ref('');
const draft = ref(null);
const treatmentPlan = ref(null);
const history = ref([]);
const latestDraftId = ref(null);
const viewingHistoryId = ref(null);
const showDxEdit = ref(false);
const showImport = ref(false);
const showMoreMenu = ref(false);
const showRationale = ref(false);
const sourceCompared = ref(false), appointmentReviewed = ref(false);
const appointmentOptions = ref([]), selectedClinicalSessionId = ref(''), appointmentOptionsUnavailable = ref(false);
const dxEdit = ref({ code: '', description: '', justification: '', comment: '' });
const sectionRefs = ref({});

const statusLabel = computed(() => {
  if (draft.value?.recordsImport) return draft.value.status === 'final' ? 'Finalized imported intake' : 'Imported intake needs review';
  const s = String(draft.value?.status || 'none');
  const map = {
    none: 'Not started',
    draft: 'Draft',
    diagnosis_pending: 'Awaiting diagnosis confirm',
    ready: canFinalize.value ? 'Ready to finalize' : 'Needs source review',
    final: 'Finalized'
  };
  return map[s] || s;
});

const statusChipClass = computed(() => {
  const s = String(draft.value?.status || '');
  if (s === 'final') return 'cin-status-chip--final';
  if (s === 'ready' && canFinalize.value) return 'cin-status-chip--ready';
  if (s === 'diagnosis_pending') return 'cin-status-chip--pending';
  return 'cin-status-chip--draft';
});

const originalDiagnosis = computed(() => {
  const saved = draft.value?.confirmedDiagnosis;
  return saved?.code ? saved : draft.value?.suggestedDiagnosis;
});
const diagnosisDisplay = computed(()=>reviewedDiagnosisRows(originalDiagnosis.value?.diagnoses?.length ? originalDiagnosis.value.diagnoses : originalDiagnosis.value ? [originalDiagnosis.value] : []));
const activeDiagnosis = computed(()=>{const rows=diagnosisDisplay.value.diagnoses.map(row=>({...row,code:row.icd10_code,isPrimary:row.is_primary===1}));return rows.length?{...rows[0],diagnoses:rows}:null;});
const diagnosisConfirmed = computed(() => draft.value?.diagnosisReviewStatus === 'confirmed'
  || (draft.value?.confirmedDiagnosis?.code && ['confirmed','updated'].includes(draft.value?.diagnosisAction)));
const eventMonths = ref({});
const unknownAcknowledged = ref(false);
const unknownCodes = computed(() => (showDxEdit.value ? [normalizedDxCode(dxEdit.value.code)].filter(isAdjustmentCode) : intakeAdjustmentDiagnoses.value.map(row=>row.code))
  .filter(code=>!eventMonths.value[code]).sort());
const normalizedDxCode = code => String(code || '').trim().toUpperCase();
const isAdjustmentCode = code => /^F43\.2/.test(normalizedDxCode(code));
const eventMonthLimit = computed(() => (draft.value?.dateOfService || new Date().toISOString()).slice(0, 7));
const intakeAdjustmentDiagnoses = computed(() => {
  if (draft.value?.status === 'final' || isHistoricalView.value) return [];
  const dx = activeDiagnosis.value;
  return (dx?.diagnoses?.length ? dx.diagnoses : dx ? [dx] : [])
    .filter(row => isAdjustmentCode(row.code)).map(row => ({...row, code: normalizedDxCode(row.code)}));
});
const validEventMonth = month => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month || '') && month <= eventMonthLimit.value;
const diagnosisTimingNeedsSave = computed(() => intakeAdjustmentDiagnoses.value.some(row =>
  !diagnosisConfirmed.value || (!validEventMonth(row.stressorEventMonth) && !(unknownAcknowledged.value && !row.stressorEventMonth)) || (eventMonths.value[row.code] || '') !== (row.stressorEventMonth || '')
));
const diagnosisPending = computed(() => !!activeDiagnosis.value?.code && !diagnosisConfirmed.value);
const canFinalize = computed(() => {
  const note = draft.value;
  if (!note?.sourceReview?.sourceText || !note.sections?.length || !sourceCompared.value || isHistoricalView.value) return false;
  if (diagnosisTimingNeedsSave.value) return false;
  if (note.recordsImport) return ['draft','ready','diagnosis_pending'].includes(note.status) && !diagnosisPending.value;
  return note.status === 'ready' && !appointmentOptionsUnavailable.value && appointmentReviewed.value
    && (!appointmentOptions.value.length || !!selectedClinicalSessionId.value);
});

const isHistoricalView = computed(() => {
  if (!viewingHistoryId.value || !latestDraftId.value) return false;
  return Number(viewingHistoryId.value) !== Number(latestDraftId.value);
});

const clientName = computed(() => {
  const client = props.client;
  return String(client?.full_name || '').trim()
    || [client?.first_name, client?.last_name].filter(Boolean).join(' ').trim()
    || String(client?.initials || '').trim();
});
const clientInitials = computed(() => String(props.client?.initials || '').trim());
const clientPhotoPath = computed(() => (
  props.client?.chart_photo_path || props.client?.chartPhotoPath || null
));

const clientAge = computed(() => {
  if (props.client?.age != null && props.client.age !== '') {
    const n = Number(props.client.age);
    return Number.isFinite(n) && n >= 0 && n < 130 ? String(n) : '';
  }
  const raw = props.client?.date_of_birth;
  if (!raw) return '';
  const d = dateOnly(raw);
  if (!d || !Number.isFinite(d.getTime())) return '';
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 130 ? String(age) : '';
});

const sourceSex = computed(() => {
  const match = String(draft.value?.sourceReview?.sourceText || '').match(/\b(?:sex|gender)\s*[:\-]\s*(female|male|unknown|f|m)\b/i);
  return match ? match[1].toLowerCase() : '';
});
const SEX_LABELS = {m:'Male',f:'Female',male:'Male',female:'Female',x:'X',u:'Unknown',unknown:'Unknown',intersex:'Intersex',other:'Other'};
const recordedSex = computed(() => {
  const client = props.client;
  const values = [client?.recorded_sex, client?.sex, client?.gender, sourceSex.value];
  return values.map(value => SEX_LABELS[String(value || '').trim().toLowerCase()]).find(Boolean) || '';
});
const diagnosisUnsupported = computed(() => {
  const code = String(activeDiagnosis.value?.code || '').trim();
  const source = String(draft.value?.sourceReview?.sourceText || '');
  if (!code || !source || draft.value?.diagnosisAction === 'confirmed') return false;
  return !source.toUpperCase().includes(code.toUpperCase());
});

const clientDobLabel = computed(() => {
  const raw = props.client?.date_of_birth;
  if (!raw) return '';
  try {
    return dateOnly(raw)?.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) || '';
  } catch {
    return String(raw);
  }
});

const clientDemoLine = computed(() => {
  const parts = [];
  if (clientAge.value) parts.push(`${clientAge.value} yrs`);
  if (recordedSex.value) parts.push(`Sex ${recordedSex.value}`);
  if (clientDobLabel.value) parts.push(`DOB ${clientDobLabel.value}`);
  return parts.join(' · ');
});

const clinicianLabel = computed(() => {
  const fromDraft = String(draft.value?.providerName || '').trim();
  if (fromDraft) return fromDraft;
  return '';
});

const intakeDateLabel = computed(() => {
  const v = draft.value?.dateOfService;
  if (!v) return '';
  try {
    return dateOnly(v)?.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return String(v);
  }
});

const summaryBullets = computed(() => {
  const secs = draft.value?.sections || [];
  return secs.slice(0, 4).map((sec) => {
    const preview = sectionPreview(sec.body, 100);
    return preview ? `${sec.label}: ${preview}` : sec.label;
  }).filter(Boolean);
});

function sectionPreview(body, max = 140) {
  const text = String(body || '').replace(/\s+/g, ' ').trim();
  if (!text) return '—';
  if (text.length <= max) return text;
  return `${text.slice(0, max).trim()}…`;
}

function setSectionRef(key, el) {
  if (el) sectionRefs.value[key] = el;
  else delete sectionRefs.value[key];
}

function scrollToSection(key) {
  const el = sectionRefs.value[key];
  if (el?.scrollIntoView) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function syncDxEditFromDraft() {
  const dx = draft.value?.confirmedDiagnosis || draft.value?.suggestedDiagnosis;
  eventMonths.value = Object.fromEntries((dx?.diagnoses?.length ? dx.diagnoses : dx ? [dx] : [])
    .filter(row => isAdjustmentCode(row.code)).map(row => [normalizedDxCode(row.code), row.stressorEventMonth || '']));
  if (!dx) return;
  dxEdit.value = {
    code: dx.code || '',
    description: dx.description || '',
    justification: dx.justification || '',
    comment: ''
  };
}

let intakeLoadSequence = 0;
async function load(opts = {}) {
  const sequence = ++intakeLoadSequence;
  const id = Number(props.clientId || 0);
  if (!id) return;
  loading.value = true;
  error.value = '';
  const draftId = opts.draftId ?? (opts.useViewingId ? viewingHistoryId.value : props.initialDraftId);
  try {
    const params = draftId ? { draftId } : {};
    const r = await api.get(`/clients/${id}/intake-note`, { params, skipGlobalLoading: true });
    if (sequence !== intakeLoadSequence) return;
    draft.value = r.data?.draft || null;
    treatmentPlan.value = r.data?.treatmentPlan || null;
    history.value = r.data?.history || [];
    appointmentOptions.value = r.data?.appointmentOptions || [];
    appointmentOptionsUnavailable.value = r.data?.appointmentOptionsUnavailable === true;
    const savedSession = draft.value?.sourceReview?.clinicalSessionId;
    const savedAppointment = draft.value?.sourceReview?.appointmentId;
    const options = appointmentOptions.value;
    const match = options.find(option => savedSession && String(option.clinicalSessionId) === String(savedSession))
      || options.find(option => savedAppointment && String(option.appointmentId) === String(savedAppointment));
    selectedClinicalSessionId.value = match ? String(match.clinicalSessionId) : '';
    syncDxEditFromDraft();
    if (guidedReview.value && !draftId && draft.value?.recordsImport && !reviewStep.value && !guidedReviewStarted.value) {
      guidedReviewStarted.value = true;
      reviewStep.value = activeDiagnosis.value?.code ? 'diagnosis' : 'intake';
    }

    if (draftId) {
      viewingHistoryId.value = Number(draftId);
    } else {
      viewingHistoryId.value = null;
      latestDraftId.value = draft.value?.id || history.value[0]?.id || null;
    }
    if (!latestDraftId.value && history.value.length) {
      latestDraftId.value = history.value[0]?.id || null;
    }
  } catch (e) {
    if (sequence !== intakeLoadSequence) return;
    if (e.response?.status === 404) {
      draft.value = null;
      history.value = e.response?.data?.history || history.value;
    } else {
      error.value = e.response?.data?.error?.message || 'Failed to load intake note';
    }
  } finally {
    if (sequence !== intakeLoadSequence) return;
    loading.value = false;
    if (guidedReview.value && reviewStep.value) {
      await nextTick();
      const anchor = reviewStep.value === 'diagnosis' ? diagnosisAnchor.value : intakeApprovalAnchor.value;
      anchor?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    }
  }
}

async function acceptGuidedDiagnosis() {
  if (draft.value.status !== 'final' && (!diagnosisConfirmed.value || diagnosisTimingNeedsSave.value)) {
    await confirmDx('confirmed');
    if (!diagnosisConfirmed.value || diagnosisTimingNeedsSave.value) return;
  }
  reviewStep.value = 'intake';
  await nextTick();
  intakeApprovalAnchor.value?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}

function openGuidedPlan() {
  if (!guidedReview.value || draft.value?.status !== 'final') return;
  return router.replace({ query: { ...chartQuery.value, tab: 'treatment-plans', planReview: 'plan' } });
}

async function removeImported(){
 const reason=window.prompt('Why are you removing this imported copy? Its source and audit history will be retained.');
 if(!reason?.trim())return;
 busy.value=true;error.value='';
 try{await api.delete(`/clients/${props.clientId}/intake-note/${draft.value.id}`,{data:{reason:reason.trim()}});emit('removed');draft.value=null;await load({draftId:0});}
 catch(e){error.value=e.response?.data?.error?.message||'The imported copy could not be removed.';}finally{busy.value=false;}
}
async function viewHistory(draftId) {
  showMoreMenu.value = false;
  await load({ draftId: Number(draftId) });
}

async function backToCurrent() {
  viewingHistoryId.value = null;
  await load();
}

async function generateDraft() {
  const id = Number(props.clientId || 0);
  if (!id) return;
  busy.value = true;
  busyAction.value = 'generate';
  error.value = '';
  try {
    const r = await api.post(`/clients/${id}/intake-note/generate`, {});
    draft.value = r.data?.draft || null;
    treatmentPlan.value = r.data?.treatmentPlan || null;
    latestDraftId.value = draft.value?.id || latestDraftId.value;
    viewingHistoryId.value = null;
    syncDxEditFromDraft();
    await load();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to generate intake note';
  } finally {
    busy.value = false;
    busyAction.value = '';
  }
}

async function confirmDx(action) {
  const id = Number(props.clientId || 0);
  const draftId = Number(draft.value?.id || 0);
  if (!id || !draftId) return;
  busy.value = true;
  busyAction.value = 'dx';
  error.value = '';
  try {
    const codes = action === 'updated'
      ? [normalizedDxCode(dxEdit.value.code)].filter(isAdjustmentCode)
      : intakeAdjustmentDiagnoses.value.map(row => row.code);
    if (codes.some(code => !validEventMonth(eventMonths.value[code]) && !(unknownAcknowledged.value && !eventMonths.value[code]))) {
      error.value = codes.some(code => eventMonths.value[code] > eventMonthLimit.value)
        ? 'The event month is after this intake. Check the event date and the date of service.'
        : 'Enter the documented precipitating event month and year before confirming the diagnosis.';
      await nextTick();
      diagnosisAnchor.value?.querySelector('select[aria-label="Event month"]')?.focus();
      return;
    }
    const body = { action, ...(unknownAcknowledged.value ? {acknowledgedEventMonths:unknownCodes.value} : {}), ...(codes.length ? {
      stressorEventMonths: Object.fromEntries(codes.map(code => [code, eventMonths.value[code]]))
    } : {}) };
    if (action === 'updated') {
      body.confirmedCode = dxEdit.value.code;
      body.confirmedDescription = dxEdit.value.description;
      body.confirmedJustification = dxEdit.value.justification;
      body.comment = dxEdit.value.comment;
    }
    const r = await api.post(`/clients/${id}/intake-note/${draftId}/diagnosis`, body);
    draft.value = r.data?.draft || draft.value;
    showDxEdit.value = false;
    syncDxEditFromDraft();
    emit('review-updated');
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to record diagnosis decision';
  } finally {
    busy.value = false;
    busyAction.value = '';
  }
}

async function finalize() {
  const id = Number(props.clientId || 0);
  const draftId = Number(draft.value?.id || 0);
  if (!id || !draftId || !canFinalize.value) return;
  busy.value = true;
  busyAction.value = 'finalize';
  error.value = '';
  try {
    const r = await api.post(`/clients/${id}/intake-note/${draftId}/finalize`, {
      ...(unknownAcknowledged.value ? {acknowledgedEventMonths:unknownCodes.value} : {}),
      sourceReview: { fingerprint: draft.value?.sourceReview?.fingerprint, allSectionsReviewed: sourceCompared.value,
        sourceCompared: sourceCompared.value, unsupportedClaimsRemoved: sourceCompared.value, appointmentReviewed: appointmentReviewed.value,
        clinicalSessionId: Number(selectedClinicalSessionId.value) || null }
    });
    draft.value = r.data?.draft || draft.value;
    treatmentPlan.value = r.data?.treatmentPlan || null;
    emit('review-updated');
    if (!isHistoricalView.value) {
      latestDraftId.value = draft.value?.id || latestDraftId.value;
    }
    if (guidedReview.value) await openGuidedPlan();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to finalize intake note';
  } finally {
    busy.value = false;
    busyAction.value = '';
  }
}

async function finalizeAndEditPlan() {
  await finalize();
  if (draft.value?.status === 'final') {
    openNoteAidPlan();
  }
}

const sectionAmendments = ref(null);
function openNoteAidIntake() {
  if (draft.value?.status === 'final') { void sectionAmendments.value?.open(); return; }
  showMoreMenu.value = false;
  const slug = agencyStore.currentAgency?.slug || agencyStore.currentAgency?.organization_slug;
  const query = intakeDraftEditorQuery(props.clientId, {
    intakeDraftId: draft.value?.id,
    serviceCode: draft.value?.serviceCode || props.suggestedCode || '90791'
  });
  if (guidedReview.value) {
    query.agencyId = chartQuery.value.agencyId;
    query.reviewPlanId = chartQuery.value.reviewPlanId;
    query.resumeSession = chartQuery.value.resumeSession;
  }
  router.push({ path: noteAidPath({ organizationSlug: slug }), query });
}

function openNoteAidPlan() {
  showMoreMenu.value = false;
  const slug = agencyStore.currentAgency?.slug || agencyStore.currentAgency?.organization_slug;
  const query = treatmentPlanUpdaterQuery(props.clientId, {
    planId: treatmentPlan.value?.id || draft.value?.treatmentPlanId
  });
  router.push({ path: noteAidPath({ organizationSlug: slug }), query });
}

function formatGoal(goal) {
  if (!goal) return '';
  if (typeof goal === 'string') return goal;
  const asList = value => Array.isArray(value) ? value : value ? [value] : [];
  const text = value => typeof value === 'string' ? value.trim() : '';
  const interventions = value => asList(value).map(item => text(item) || text(item?.label) || text(item?.name)).filter(Boolean).join(', ');
  const lines = [text(goal.goal_text || goal.goalText || goal.goal || goal.text || goal.title)];
  for (const objective of asList(goal.objectives)) {
    if (!objective) continue;
    const description = text(objective) || text(objective.objective_text || objective.objectiveText || objective.text);
    if (description) lines.push(description);
    const scale = [
      ['Start', objective.scale_start ?? objective.scaleStart],
      ['Current', objective.scale_current ?? objective.scaleCurrent],
      ['Target', objective.scale_target ?? objective.scaleTarget]
    ].filter(([, value]) => value != null && value !== '');
    if (scale.length) lines.push(scale.map(([label, value]) => label + ' ' + value).join(' · '));
    const measure = text(objective.measurement_method || objective.measurementMethod);
    if (measure) lines.push(measure);
    const linked = interventions(objective.interventions);
    if (linked) lines.push('Interventions: ' + linked);
  }
  const linked = interventions(goal.interventions);
  if (linked) lines.push('Interventions: ' + linked);
  return lines.filter(Boolean).join('\n');
}

async function onIntakeImported(result) {
  showImport.value = false;
  viewingHistoryId.value = result.draftId;
  await load({ draftId: result.draftId });
}

function runMoreAction(action) {
  showMoreMenu.value = false;
  if (action === 'generate') generateDraft();
  else if (action === 'import') showImport.value = true;
}

function dateOnly(raw) {
  const match = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
}
function appointmentLabel(option) {
  const raw = option.startsAt;
  const instant = typeof raw === 'string' && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}Z` : raw;
  const date = new Date(instant);
  const when = Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { timeZone: option.timeZone, timeZoneName: 'short' }) : 'Time unavailable';
  return `${when} · ${option.serviceCode} · ${option.appointmentId ? `Appointment #${option.appointmentId}` : `Event #${option.officeEventId}`}`;
}
watch(()=>JSON.stringify([draft.value?.id,unknownCodes.value,draft.value?.sourceReview?.fingerprint]),()=>{unknownAcknowledged.value=false;});
watch(() => draft.value?.sourceReview?.fingerprint, () => {
  sourceCompared.value = false; appointmentReviewed.value = false;
});

function formatWhen(v) {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleString(undefined, { timeZoneName: 'short' });
  } catch {
    return String(v);
  }
}

function formatHistoryDate(item) {
  const v = item.finalizedAt || item.updatedAt || item.createdAt;
  if (!v) return '—';
  try {
    return dateOnly(v)?.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return String(v);
  }
}

function historyStatusLabel(status) {
  const s = String(status || '');
  const map = {
    draft: 'Draft',
    diagnosis_pending: 'Dx pending',
    ready: 'Needs source review',
    final: 'Final'
  };
  return map[s] || s.replace(/_/g, ' ');
}

function historyStatusClass(status) {
  const s = String(status || '');
  if (s === 'final') return 'cin-status-chip--final';
  if (s === 'ready') return 'cin-status-chip--pending';
  if (s === 'diagnosis_pending') return 'cin-status-chip--pending';
  return 'cin-status-chip--draft';
}

function onDocumentClick(e) {
  if (!showMoreMenu.value) return;
  const wrap = e.target?.closest?.('.cin-more-wrap');
  if (!wrap) showMoreMenu.value = false;
}

onMounted(() => {
  load();
  document.addEventListener('click', onDocumentClick);
});
onBeforeUnmount(() => {
  intakeLoadSequence++;
  document.removeEventListener('click', onDocumentClick);
});
watch(() => [props.clientId,props.initialDraftId], () => {
  draft.value = null;
  history.value = [];
  treatmentPlan.value = null;
  viewingHistoryId.value = null;
  latestDraftId.value = null;
  load();
});
</script>

<style scoped>
.cin-review-guide { padding: 14px; margin: 10px 0; border: 1px solid #87a9c5; border-left-width: 4px; border-radius: 8px; background: #edf6ff; }
.cin-review-guide button { margin: 4px 8px 0 0; }
.cin {
  --cin-primary: var(--primary, #166534);
  color: var(--text-primary, #0f172a);
}

.cin-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}
.cin-header__title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.cin-title {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
}
.cin-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  background: color-mix(in srgb, var(--cin-primary) 14%, transparent);
  color: var(--cin-primary);
  border: 1px solid color-mix(in srgb, var(--cin-primary) 28%, transparent);
}
.cin-header__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.cin-more-wrap { position: relative; }
.cin-more-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 20;
  min-width: 200px;
  padding: 6px;
  border-radius: 10px;
  border: 1px solid var(--border, #e2e8f0);
  background: var(--bg, #fff);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.1);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cin-more-menu button {
  text-align: left;
  border: 0;
  background: transparent;
  padding: 8px 10px;
  border-radius: 8px;
  font-weight: 600;
  cursor: pointer;
  color: var(--text-primary, #0f172a);
}
.cin-more-menu button:hover:not(:disabled) {
  background: var(--bg-alt, #f8fafc);
}
.cin-more-menu button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.cin-phi { margin-bottom: 12px; }
.cin-history-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--cin-primary) 8%, var(--bg-alt, #f8fafc));
  border: 1px solid color-mix(in srgb, var(--cin-primary) 20%, var(--border, #e2e8f0));
  font-size: 13px;
  font-weight: 600;
}

.cin-client-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  margin-bottom: 16px;
  border-radius: 12px;
  border: 1px solid var(--border, #e2e8f0);
  background: var(--bg-alt, #f8fafc);
}
.cin-client-bar__info { flex: 1; min-width: 0; }
.cin-client-bar__name {
  display: block;
  font-size: 15px;
  margin-bottom: 2px;
}
.cin-client-bar__demo { font-size: 13px; }
.cin-client-bar__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 6px;
  font-size: 12px;
}
.cin-meta-label {
  font-weight: 650;
  color: var(--text-secondary, #64748b);
  margin-right: 4px;
}
.cin-client-bar__status { flex-shrink: 0; }

.cin-status-chip {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  border: 1px solid var(--border, #e2e8f0);
  background: var(--bg, #fff);
}
.cin-status-chip--sm { font-size: 11px; padding: 2px 8px; }
.cin-status-chip--final {
  color: var(--cin-primary);
  border-color: color-mix(in srgb, var(--cin-primary) 35%, var(--border, #e2e8f0));
  background: color-mix(in srgb, var(--cin-primary) 10%, #fff);
}
.cin-status-chip--ready {
  color: #1d4ed8;
  border-color: #bfdbfe;
  background: #eff6ff;
}
.cin-status-chip--pending {
  color: #b45309;
  border-color: #fde68a;
  background: #fffbeb;
}
.cin-status-chip--draft {
  color: #475569;
  background: var(--bg-alt, #f8fafc);
}

.cin-callout,
.cin-empty {
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--bg-alt, #f8fafc);
  border: 1px solid var(--border, #e2e8f0);
  margin-bottom: 16px;
}
.cin-loading { padding: 20px 0; }

.cin-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 20px;
  align-items: start;
}
@media (max-width: 900px) {
  .cin-body { grid-template-columns: 1fr; }
}

.cin-main { display: block; background: #fff; border: 1px solid #d8e2ef; border-radius: 14px; padding: clamp(16px, 3vw, 32px); min-width: 0; }
.cin-main .cin-panel { background: transparent; border: 0; border-radius: 0; border-bottom: 1px solid #e4ebf2; padding: 14px 0; margin: 0; }
.cin-main .cin-panel:last-child { border-bottom: 0; }
.cin-diagnoses { padding-left: 20px; }
.cin-finalize button { margin: 8px 8px 0 0; }
.cin-panel {
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  background: var(--bg, #fff);
  padding: 14px 16px;
  margin-bottom: 14px;
}
.cin-panel__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.cin-panel__head h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 750;
  flex: 1;
}

.cin-chip {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: var(--bg-alt, #f8fafc);
  border: 1px solid var(--border, #e2e8f0);
}
.cin-chip--sm { font-size: 10px; }
.cin-chip--ok {
  color: var(--cin-primary);
  border-color: color-mix(in srgb, var(--cin-primary) 30%, var(--border, #e2e8f0));
  background: color-mix(in srgb, var(--cin-primary) 8%, #fff);
}
.cin-chip--warn {
  color: #b45309;
  border-color: #fde68a;
  background: #fffbeb;
}

.cin-dx-code { margin: 0 0 8px; font-size: 14px; }
.cin-dx-rationale {
  margin: 8px 0 0;
  white-space: pre-wrap;
  font-size: 13px;
  line-height: 1.5;
}
.cin-rationale-toggle {
  padding: 0;
  font-size: 13px;
}
.cin-dx-actions,
.cin-dx-edit {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.cin-dx-edit { flex-direction: column; }

.cin-section {
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  margin-bottom: 8px;
  overflow: hidden;
  background: var(--bg-alt, #f8fafc);
}
.cin-section--static {
  padding: 10px 12px;
  background: var(--bg, #fff);
}
.cin-section--open {
  background: var(--bg, #fff);
  border-color: color-mix(in srgb, var(--cin-primary) 25%, var(--border, #e2e8f0));
}
.cin-section__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.cin-section__body {
  margin: 0;
  white-space: pre-wrap;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-primary, #0f172a);
}

.cin-sidebar {
  position: sticky;
  top: 12px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  background: var(--bg, #fff);
  padding: 14px;
}
.cin-sidebar__heading {
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 750;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-secondary, #64748b);
}
.cin-nav {
  margin-bottom: 14px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border, #e2e8f0);
}
.cin-nav__item {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  background: transparent;
  padding: 5px 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--cin-primary);
  cursor: pointer;
}
.cin-nav__item:hover { text-decoration: underline; }

.cin-summary {
  margin-bottom: 14px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border, #e2e8f0);
}
.cin-summary ul {
  margin: 0;
  padding-left: 16px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-secondary, #475569);
}
.cin-summary li { margin-bottom: 4px; }

.cin-details {
  margin-bottom: 14px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border, #e2e8f0);
}
.cin-details__list {
  margin: 0;
  font-size: 12px;
}
.cin-details__list div {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 3px 0;
}
.cin-details__list dt {
  margin: 0;
  color: var(--text-secondary, #64748b);
  font-weight: 600;
}
.cin-details__list dd {
  margin: 0;
  text-align: right;
  font-weight: 650;
}

.cin-sidebar__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cin-sidebar__btn { width: 100%; justify-content: center; }
.cin-sidebar__context-label { display: block; margin-top: 4px; }
.cin-sidebar__context { font-size: 12px; }
.cin-sidebar__hint { margin: 0; font-size: 12px; }

.cin-history {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--border, #e2e8f0);
}
.cin-history__title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 750;
}
.cin-history__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cin-history__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border, #e2e8f0);
  background: var(--bg-alt, #f8fafc);
}
.cin-history__row--active {
  border-color: color-mix(in srgb, var(--cin-primary) 35%, var(--border, #e2e8f0));
  background: color-mix(in srgb, var(--cin-primary) 6%, var(--bg-alt, #f8fafc));
}
.cin-history__date {
  font-weight: 650;
  font-size: 13px;
  min-width: 100px;
}

.cdp-btn-primary,
.cdp-btn-soft {
  border-radius: 8px;
  padding: 8px 12px;
  font-weight: 650;
  cursor: pointer;
  border: 1px solid var(--border, #e2e8f0);
  font-size: 13px;
}
.cdp-btn-primary {
  background: var(--cin-primary);
  color: #fff;
  border-color: transparent;
}
.cdp-btn-primary:disabled,
.cdp-btn-soft:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cdp-btn-soft {
  background: var(--bg-alt, #f8fafc);
  color: var(--text-primary, #0f172a);
}
.cdp-text-link {
  border: 0;
  background: transparent;
  color: var(--cin-primary);
  font-weight: 650;
  cursor: pointer;
  font-size: 13px;
}
.cdp-text-link:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.filters-input {
  width: 100%;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 8px;
  padding: 8px 10px;
  background: var(--bg, #fff);
  color: var(--text-primary, #0f172a);
  font: inherit;
}
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.muted { color: var(--text-secondary, #64748b); }
.tiny { font-size: 12px; }
.hint { font-size: 12px; color: var(--text-secondary, #64748b); margin: 0; }
.error { color: #b91c1c; font-weight: 650; margin-bottom: 12px; }
</style>

<style scoped>
.cin-review-check { display: flex; align-items: flex-start; gap: .5rem; margin: .75rem 0; font-size: .85rem; }
.cin-review-check input { flex: 0 0 auto; margin-top: .2rem; }
.cin-source-review pre { max-height: 28rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
