<template>
  <div class="detail-section cc-clinical-tab">
    <ClinicalDiagnosisSetHistory v-if="client?.id && client?.agency_id && canViewMedicalRecord && !isLearningClient" :key="client.agency_id+':'+client.id" :agency-id="client.agency_id" :client-id="client.id" @changed="loadChartDiagnoses" />
    <ClinicalDiagnosisReviewPanel policy-only v-if="client?.id && client?.agency_id && canViewMedicalRecord && !isLearningClient" :agency-id="client.agency_id" :client-id="client.id" :provider-user-id="client.provider_id || client.provider_user_id || null" @changed="loadChartDiagnoses" />
    <ChartCurrentDiagnoses v-if="canViewMedicalRecord && !isLearningClient && (clinicalError || clinicalLoading || (!clinicalSections.length && clinicalEncryptionKeyMissing))" :diagnoses="displayConcerns" :loading="chartContextLoading" :unavailable="Boolean(chartContextError)" />
    <div v-if="clinicalLoading" class="loading">Loading clinical chart…</div>
    <div v-else-if="clinicalError" class="error">{{ clinicalError }}</div>

    <template v-else>
      <div class="cc-clinical-toolbar">
        <div class="cc-clinical-toolbar__meta muted">
          <span v-if="clinicalCapturedAt">
            Enrollment responses captured {{ formatDate(clinicalCapturedAt) }}.
          </span>
          <span v-else-if="clinicalTemplateMode">
            {{ isLearningClient ? 'Student profile template.' : 'Clinical profile template.' }}
          </span>
          <span v-if="clinicalTotalFieldCount">
            {{ clinicalTotalFieldCount }} responses across {{ clinicalRecordedCounts.populatedSections }} sections.
          </span>
        </div>
        <div v-if="canEditClinicalResponses" class="form-actions" style="margin: 0;">
          <button v-if="!clinicalEditing" type="button" class="cc-btn-soft" @click="startClinicalEdit">
            Edit clinical info
          </button>
          <template v-else>
            <button type="button" class="cc-btn-primary" :disabled="clinicalSaving" @click="saveClinicalResponses">
              {{ clinicalSaving ? 'Saving…' : 'Save' }}
            </button>
            <button type="button" class="cc-btn-soft" :disabled="clinicalSaving" @click="cancelClinicalEdit">
              Cancel
            </button>
          </template>
        </div>
      </div>

      <div
        v-if="!clinicalSections.length && clinicalEncryptionKeyMissing"
        class="empty-state cc-clinical-empty"
      >
        <p><strong>Clinical answers are stored but can't be displayed right now.</strong></p>
        <p class="muted small">
          Contact an administrator to restore access to the saved enrollment responses.
        </p>
        <button
          v-if="isSuperAdmin"
          type="button"
          class="cc-btn-soft"
          :disabled="clinicalDebugLoading"
          @click="loadClinicalDebug"
        >
          {{ clinicalDebugLoading ? 'Investigating…' : 'Show diagnostics' }}
        </button>
        <pre v-if="clinicalDebug" class="cc-clinical-debug">{{ clinicalDebug }}</pre>
      </div>

      <div
        v-else-if="!clinicalSections.length && !chartDiagnoses.length && !billingDiagnoses.length && !keyInfoItems.length && !chartContextLoading && !chartContextError"
        class="empty-state cc-clinical-empty"
      >
        <p>No clinical responses on file yet.</p>
        <p class="muted small">
          PSC-17, trauma indicators, goals, and enrollment clinical fields appear here when captured.
        </p>
        <button
          v-if="isSuperAdmin"
          type="button"
          class="cc-btn-soft"
          :disabled="clinicalDebugLoading"
          @click="loadClinicalDebug"
        >
          {{ clinicalDebugLoading ? 'Investigating…' : 'Why is this empty?' }}
        </button>
        <pre v-if="clinicalDebug" class="cc-clinical-debug">{{ clinicalDebug }}</pre>
      </div>

      <div v-else class="cc-clinical-layout">
        <aside class="cc-clinical-col cc-clinical-col--left">
          <section v-if="isLearningClient || !canViewMedicalRecord" class="cc-card cc-clinical-card">
            <h4 class="cc-clinical-card__title">
              {{ isLearningClient ? 'Areas of concern' : 'Current diagnoses and justifications' }}
            </h4>
            <div v-if="billingDiagnosesLoading && !isLearningClient" class="muted small">Loading…</div>
            <div v-else-if="billingDiagnosesError && !isLearningClient" class="error small">{{ billingDiagnosesError }}</div>
            <div v-else-if="displayConcerns.length" class="cc-clinical-dx-list">
              <div v-for="dx in displayConcerns" :key="dx.id || dx.icd10_code || dx.code" class="cc-clinical-dx">
                <div class="cc-clinical-dx-head">
                  <strong v-if="!isLearningClient || showConcernCode(dx)" class="mono">
                    {{ dx.icd10_code || dx.code }}
                  </strong>
                  <strong v-else>{{ dx.description || 'Area of concern' }}</strong>
                  <span v-if="dx.is_primary || dx.isPrimary" class="cc-dx-primary">
                    {{ isLearningClient ? 'Primary' : 'Primary' }}
                  </span>
                </div>
                <span v-if="isLearningClient && showConcernCode(dx)" class="small">{{ dx.description || '' }}</span>
                <span v-else-if="!isLearningClient" class="small">{{ dx.description || '' }}</span>
                <details v-if="dx.justification" class="cc-dx-just">
                  <summary>{{ isLearningClient ? 'Notes' : 'Justification' }}</summary>
                  <p>{{ dx.justification }}</p>
                </details>
              </div>
              <details v-if="sharedDxJustification && !isLearningClient && !displayConcerns.some(d => d.justification)" class="cc-dx-just">
                <summary>Justification</summary>
                <p>{{ sharedDxJustification }}</p>
              </details>
            </div>
            <div v-else-if="!isLearningClient && billingDiagnoses.length" class="cc-clinical-dx-list">
              <p>Historical billing codes · no current clinical diagnosis is confirmed.</p>
              <div v-for="dx in billingDiagnoses" :key="dx.code" class="cc-clinical-dx">
                <strong class="mono">{{ dx.code }}</strong>
                <span class="muted small">
                  {{ dx.sessionCount }} session{{ dx.sessionCount === 1 ? '' : 's' }}
                  <template v-if="dx.lastSeen"> · last {{ formatBillingDate(dx.lastSeen) }}</template>
                </span>
              </div>
            </div>
            <p v-else class="muted small">
              {{ isLearningClient ? 'No areas of concern on file yet.' : 'No diagnoses on file yet.' }}
            </p>

            <form
              v-if="isLearningClient"
              class="cc-concern-form"
              @submit.prevent="saveLearningConcern"
            >
              <label class="cc-concern-label" for="cc-concern-desc">Add area of concern</label>
              <input
                id="cc-concern-desc"
                v-model="concernDraft.description"
                type="text"
                class="cc-concern-input"
                placeholder="e.g. Reading fluency, executive function"
                maxlength="500"
                required
              />
              <label class="cc-concern-check">
                <input v-model="concernDraft.isPrimary" type="checkbox" />
                Mark as primary concern
              </label>
              <button type="submit" class="cc-btn-soft" :disabled="concernSaving || !concernDraft.description.trim()">
                {{ concernSaving ? 'Saving…' : 'Add concern' }}
              </button>
              <p v-if="concernError" class="error small">{{ concernError }}</p>
            </form>

            <button
              v-if="!isLearningClient"
              type="button"
              class="cc-clinical-link"
              @click="$emit('navigate', 'history')"
            >
              View diagnostic history →
            </button>
          </section>

          <section class="cc-card cc-clinical-card">
            <h4 class="cc-clinical-card__title">Key information</h4>
            <p v-if="chartContextLoading" class="muted small">{{ canViewMedicalRecord ? 'Loading chart medication information…' : 'Loading chart information…' }}</p>
            <p v-else-if="chartContextError" class="error small">{{ chartContextError }}</p>
            <div v-if="keyInfoItems.length" class="cc-clinical-kv-list">
              <div v-for="item in keyInfoItems" :key="item.label" class="cc-clinical-kv">
                <div class="cc-clinical-kv__label">{{ item.label }}</div>
                <div class="cc-clinical-kv__value" style="white-space: pre-wrap;">{{ item.value }}</div>
              </div>
            </div>
            <p v-else-if="!chartContextLoading && !chartContextError" class="muted small">No key clinical information recorded in this summary.</p>
            <button
              v-if="canViewMedicalRecord"
              type="button"
              class="cc-clinical-link"
              @click="$emit('navigate', 'medical-record')"
            >
              View medical record →
            </button>
          </section>

          <section v-if="goalsPreview.length" class="cc-card cc-clinical-card">
            <h4 class="cc-clinical-card__title">Active goals</h4>
            <ul class="cc-clinical-goals">
              <li v-for="g in goalsPreview" :key="g.label">{{ g.value }}</li>
            </ul>
          </section>
        </aside>

        <div class="cc-clinical-col cc-clinical-col--main">
          <section class="cc-card cc-clinical-card cc-clinical-summary">
            <h4 class="cc-clinical-card__title">{{ isLearningClient ? 'Student summary' : 'Clinical summary' }}</h4>
            <p v-if="recordedSex" class="cc-clinical-summary__text">Sex: {{ recordedSex }}</p>
            <p v-if="clinicalSummaryText" class="cc-clinical-summary__text">{{ clinicalSummaryText }}</p>
            <p v-else class="muted small">
              {{
                isLearningClient
                  ? 'No student summary narrative on file yet.'
                  : 'No narrative clinical summary on file yet.'
              }}
            </p>
            <ChartCurrentDiagnoses v-if="canViewMedicalRecord && !isLearningClient" :diagnoses="displayConcerns" :loading="chartContextLoading" :unavailable="Boolean(chartContextError)" />
            <div class="cc-clinical-status-grid">
              <div
                v-if="!isLearningClient || riskLevelLabel !== '—'"
                class="cc-clinical-status"
                :class="psc17Summary?.anyElevated === true ? 'is-elevated' : ''"
              >
                <span class="cc-clinical-status__label">PSC-17 result</span>
                <strong>{{ riskLevelLabel }}</strong>
              </div>
              <div v-if="!isLearningClient || psc17Summary" class="cc-clinical-status">
                <span class="cc-clinical-status__label">PSC-17 score</span>
                <strong>{{ psc17Summary?.scoreable ? `${psc17Summary.total} / ${psc17Summary.totalMax}` : '—' }}</strong>
              </div>
              <div class="cc-clinical-status">
                <span class="cc-clinical-status__label">{{ isLearningClient ? 'Goals on file' : 'Goals on file' }}</span>
                <strong>{{ clinicalRecordedCounts.goals }}</strong>
              </div>
              <div class="cc-clinical-status">
                <span class="cc-clinical-status__label">Sections with responses</span>
                <strong>{{ clinicalRecordedCounts.populatedSections }}</strong>
              </div>
            </div>
          </section>

          <section
            v-if="traumaSection && (!isLearningClient || traumaSectionHasValues)"
            class="ov-card cc-clinical-section"
            :class="clinicalSectionCardClass(traumaSection)"
          >
            <header class="ov-card-header">
              <h3>{{ traumaSection.title }}</h3>
            </header>
            <div class="ov-card-body">
              <div v-for="field in traumaSection.fields" :key="field.key" class="ov-row">
                <div class="ov-row-label">{{ field.label }}</div>
                <div class="ov-row-value">{{ field.value || '—' }}</div>
              </div>
            </div>
          </section>

          <div class="ov-sections cc-clinical-sections">
            <section
              v-for="section in detailSections"
              :key="section.title"
              class="ov-card cc-clinical-section"
              :class="clinicalSectionCardClass(section)"
            >
              <header class="ov-card-header">
                <h3>{{ section.title }}</h3>
                <span class="muted small">{{ section.fields.length }} items</span>
              </header>

              <div v-if="isPscSection(section)" class="ov-card-body">
                <div v-if="psc17Summary" class="psc-summary">
                  <div class="psc-total-row">
                    <div>
                      <div class="psc-total-label">{{ psc17Summary.scoreable ? 'Total score' : 'Score unavailable' }}</div>
                      <div class="psc-total-value">
                        <template v-if="psc17Summary.scoreable">{{ psc17Summary.total }}<span class="psc-out-of"> / {{ psc17Summary.totalMax }}</span></template>
                        <template v-else>—</template>
                      </div>
                    </div>
                    <span
                      class="psc-flag"
                      :class="psc17Summary.scoreable ? (psc17Summary.anyElevated ? 'psc-flag--elevated' : 'psc-flag--normal') : 'psc-flag--unavailable'"
                    >
                      {{ psc17Summary.statusLabel }}
                    </span>
                  </div>
                  <p class="muted small">{{ psc17Summary.completenessLabel }}</p>
                  <div class="psc-subscale-grid">
                    <div
                      v-for="sub in psc17Summary.subscales"
                      :key="sub.id"
                      class="psc-subscale"
                      :class="sub.scoreable ? (sub.elevated ? 'is-elevated' : 'is-normal') : 'is-unavailable'"
                    >
                      <div class="psc-subscale-header">
                        <span class="psc-subscale-name">{{ sub.label }}</span>
                        <span class="psc-subscale-flag">{{ sub.statusLabel }}</span>
                      </div>
                      <div class="psc-subscale-score">
                        <template v-if="sub.scoreable">{{ sub.score }}<span class="psc-out-of"> / {{ sub.max }}</span></template>
                        <template v-else>—</template>
                      </div>
                    </div>
                  </div>
                  <div class="psc-interpretation">
                    <div class="psc-interpretation-title">Clinical interpretation</div>
                    <p
                      v-for="(para, idx) in psc17InterpretationParagraphs"
                      :key="idx"
                      class="psc-interpretation-body"
                    >{{ para }}</p>
                  </div>
                </div>
                <button type="button" class="psc-expand-btn" @click="pscExpanded = !pscExpanded">
                  <span>{{ pscExpanded ? 'Hide' : 'Show' }} all {{ section.fields.length }} item responses</span>
                  <span class="psc-expand-caret" :class="{ 'is-open': pscExpanded }">▾</span>
                </button>
                <div v-if="pscExpanded" class="psc-items">
                  <div
                    v-for="item in psc17ItemsOrdered(section)"
                    :key="item.key"
                    class="ov-row psc-item-row"
                    :class="item.scoreClass"
                  >
                    <div class="ov-row-label">
                      <span class="psc-item-num">{{ item.itemNumber || '?' }}</span>
                      {{ item.label }}
                    </div>
                    <div class="ov-row-value">
                      <span class="psc-item-value">{{ item.scoreLabel }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div v-else class="ov-card-body">
                <div v-for="field in section.fields" :key="field.key" class="ov-row">
                  <div class="ov-row-label">{{ field.label }}</div>
                  <div class="ov-row-value" style="white-space: pre-wrap;">
                    <PrivateCardButton v-if="isInsuranceCardField(field) && !clinicalEditing" :key="`${agencyId}:${clientId}:${field.key}`" :client-id="clientId" :slot-name="insuranceSlotFromFieldKey(field.key)" />
                    <textarea
                      v-else-if="clinicalEditing && canEditClinicalField(field)"
                      v-model="clinicalEditForm[field.key]"
                      class="inline-input"
                      rows="3"
                      style="width: 100%;"
                      :placeholder="field.label"
                    />
                    <span v-else>{{ field.value || '—' }}</span>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        <aside class="cc-clinical-col cc-clinical-col--right">
          <section class="cc-card cc-clinical-card">
            <h4 class="cc-clinical-card__title">{{ isLearningClient ? 'Learning tools' : 'Clinical tools' }}</h4>
            <div class="cc-clinical-tools">
              <button
                v-if="canViewMedicalRecord"
                type="button"
                class="cc-clinical-tool"
                @click="$emit('navigate', 'medical-record')"
              >
                <span>Start / view clinical note</span>
                <span aria-hidden="true">›</span>
              </button>
              <button type="button" class="cc-clinical-tool" @click="$emit('navigate', 'assessments')">
                <span>Outcome measures</span>
                <span aria-hidden="true">›</span>
              </button>
              <button type="button" class="cc-clinical-tool" @click="$emit('navigate', 'phi')">
                <span>Clinical forms &amp; documents</span>
                <span aria-hidden="true">›</span>
              </button>
              <button
                v-if="traumaSection"
                type="button"
                class="cc-clinical-tool"
                @click="scrollToTrauma"
              >
                <span>Safety / trauma history</span>
                <span aria-hidden="true">›</span>
              </button>
              <button
                v-if="goalsSection"
                type="button"
                class="cc-clinical-tool"
                @click="$emit('navigate', 'clinical')"
              >
                <span>Treatment goals</span>
                <span aria-hidden="true">›</span>
              </button>
            </div>
          </section>

          <section class="cc-card cc-clinical-card">
            <h4 class="cc-clinical-card__title">Recent clinical activity</h4>
            <div v-if="encountersLoading" class="muted small">Loading sessions…</div>
            <div v-else-if="!recentEncounters.length" class="muted small">No imported sessions yet.</div>
            <div v-else class="cc-clinical-activity">
              <button
                v-for="row in recentEncounters"
                :key="row.id"
                type="button"
                class="cc-clinical-activity__item"
                @click="$emit('navigate', 'medical-record')"
              >
                <strong>{{ formatDate(row.service_date) }}</strong>
                <span>{{ row.service_code || 'Session' }} · {{ noteStatusLabel(row) }}</span>
              </button>
            </div>
          </section>
        </aside>
      </div>
    </template>
  </div>
</template>

<script setup>
import ChartCurrentDiagnoses from './ChartCurrentDiagnoses.vue';
import PrivateCardButton from '../../billing/PrivateCardButton.vue';
import { formatAuditTimestamp } from '../../../utils/formatDate.js';
import { computed, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import { useClientClinicalResponses } from '../../../composables/useClientClinicalResponses.js';
import { useClientEncounters } from '../../../composables/useClientEncounters.js';
import api from '../../../services/api.js';
import ClinicalDiagnosisSetHistory from '../../clinical/ClinicalDiagnosisSetHistory.vue';
import ClinicalDiagnosisReviewPanel from '../../clinical/ClinicalDiagnosisReviewPanel.vue';
import { clinicalSummaryKeyInformation } from '../../../utils/clinicalSummaryProjection.js';

const props = defineProps({
  client: { type: Object, required: true },
  billingDiagnoses: { type: Array, default: () => [] },
  billingDiagnosesLoading: { type: Boolean, default: false },
  billingDiagnosesError: { type: String, default: '' },
  chartDiagnoses: { type: Array, default: () => [] },
  isSuperAdmin: { type: Boolean, default: false },
  isClinicalLikeClientType: { type: Boolean, default: true },
  isBackofficeRole: { type: Boolean, default: false },
  hasAgencyAccess: { type: Boolean, default: true },
  canViewMedicalRecord: { type: Boolean, default: false },
  /** Force student/learning summary UI even for clinical client_type (tenant learning context). */
  forceLearningSurface: { type: Boolean, default: false }
});

defineEmits(['navigate']);

const isLearningClient = computed(
  () => props.forceLearningSurface
    || String(props.client?.client_type || '').toLowerCase() === 'learning'
);

const localChartDiagnoses = ref([]);
const chartDiagnosesLoaded = ref(false);
const chartMedications = ref(null);
const chartContextLoading = ref(false);
const chartContextError = ref('');
let chartRequestSequence = 0;
const chartDiagnoses = computed(() =>
  (chartDiagnosesLoaded.value ? localChartDiagnoses.value : props.chartDiagnoses) || []
);

const displayConcerns = computed(() => {
  const rows = (chartDiagnoses.value || []).filter((d) => d && (d.is_active == null || Number(d.is_active) === 1));
  if (!isLearningClient.value) return rows;
  return rows.filter((d) => {
    const kind = String(d.concern_kind || d.concernKind || '').toLowerCase();
    if (kind === 'learning_concern') return true;
    if (kind === 'clinical') return false;
    // Legacy rows without concern_kind: treat LC-* / free-text as concerns
    const code = String(d.icd10_code || d.code || '').toUpperCase();
    return code.startsWith('LC-') || !!String(d.description || '').trim();
  });
});

const sharedDxJustification = computed(() => {
  const rows = displayConcerns.value || [];
  const primary = rows.find((d) => d && (d.is_primary || d.isPrimary));
  return String(
    primary?.justification || rows.find((d) => d?.justification)?.justification || ''
  ).trim();
});

const concernDraft = ref({ description: '', isPrimary: false });
const concernSaving = ref(false);
const concernError = ref('');
let concernScopeSequence = 0;
let concernSaveSequence = 0;
let chartDisposed = false;
const concernFingerprint = () => JSON.stringify({
  description: String(concernDraft.value.description || ''),
  isPrimary: !!concernDraft.value.isPrimary
});

// A form belongs to this activation of one patient's chart. An A → B → A
// round trip must not let an earlier save clear the newly opened A editor.
watch(() => [props.client?.id, props.client?.agency_id, isLearningClient.value], () => {
  concernScopeSequence += 1;
  concernDraft.value = { description: '', isPrimary: false };
  concernSaving.value = false;
  concernError.value = '';
}, { flush: 'sync' });

onBeforeUnmount(() => {
  chartDisposed = true;
  chartRequestSequence += 1;
  concernScopeSequence += 1;
});

function showConcernCode(dx) {
  const code = String(dx?.icd10_code || dx?.code || '').trim().toUpperCase();
  if (!code) return false;
  if (code.startsWith('LC-')) return false;
  return true;
}

async function loadChartDiagnoses() {
  if (chartDisposed) return;
  const requestSequence = ++chartRequestSequence;
  const cid = Number(props.client?.id || 0);
  const aid = Number(props.client?.agency_id || 0);
  localChartDiagnoses.value = [];
  chartDiagnosesLoaded.value = true;
  chartMedications.value = null;
  chartContextError.value = '';
  chartContextLoading.value = false;
  if (!cid || !aid || (!props.canViewMedicalRecord && !isLearningClient.value)) {
    return;
  }
  chartContextLoading.value = true;
  try {
    const res = await api.get(`/medical-billing/clients/${cid}/chart`, {
      params: { agencyId: aid },
      skipGlobalLoading: true
    });
    if (requestSequence !== chartRequestSequence) return;
    localChartDiagnoses.value = Array.isArray(res?.data?.diagnoses) ? res.data.diagnoses : [];
    chartMedications.value = props.canViewMedicalRecord ? res?.data?.currentClinicalContext?.medications || null : null;
    chartDiagnosesLoaded.value = true;
  } catch {
    if (requestSequence !== chartRequestSequence) return;
    localChartDiagnoses.value = [];
    chartContextError.value = props.canViewMedicalRecord
      ? 'Chart medication information could not be loaded. Current diagnoses are also unavailable. Retry from the medical record.'
      : 'Chart information could not be loaded. Please retry.';
  } finally {
    if (requestSequence === chartRequestSequence) chartContextLoading.value = false;
  }
}

async function saveLearningConcern() {
  const cid = Number(props.client?.id || 0);
  const aid = Number(props.client?.agency_id || 0);
  const description = String(concernDraft.value.description || '').trim();
  if (chartDisposed || !isLearningClient.value || concernSaving.value || !cid || !aid || !description) return;
  const scopeSequence = concernScopeSequence;
  const saveSequence = ++concernSaveSequence;
  const fingerprint = concernFingerprint();
  const isCurrentSave = () => !chartDisposed && scopeSequence === concernScopeSequence
    && saveSequence === concernSaveSequence;
  concernSaving.value = true;
  concernError.value = '';
  try {
    await api.post('/medical-billing/diagnoses', {
      agencyId: aid,
      clientId: cid,
      description,
      concernKind: 'learning_concern',
      isPrimary: !!concernDraft.value.isPrimary
    }, { skipGlobalLoading: true });
    if (!isCurrentSave()) return;
    if (concernFingerprint() === fingerprint) concernDraft.value = { description: '', isPrimary: false };
    await loadChartDiagnoses();
  } catch (e) {
    if (!isCurrentSave()) return;
    concernError.value = e?.response?.data?.error?.message || 'Could not save area of concern.';
  } finally {
    if (isCurrentSave()) concernSaving.value = false;
  }
}

onMounted(loadChartDiagnoses);
watch(() => [props.client?.id, props.client?.agency_id, isLearningClient.value, props.canViewMedicalRecord], loadChartDiagnoses, { flush: 'sync' });

const clientRef = toRef(props, 'client');
const clientId = computed(() => Number(props.client?.id || 0) || null);
const agencyId = computed(() => Number(props.client?.agency_id || 0) || null);

const clinical = useClientClinicalResponses(clientRef, {
  isClinicalLikeClientType: computed(() => props.isClinicalLikeClientType),
  isBackofficeRole: computed(() => props.isBackofficeRole),
  hasAgencyAccess: computed(() => props.hasAgencyAccess)
});

const {
  clinicalSections,
  clinicalCapturedAt,
  clinicalLoading,
  clinicalError,
  clinicalDebug,
  clinicalDebugLoading,
  clinicalTemplateMode,
  clinicalEditing,
  clinicalEditForm,
  clinicalSaving,
  clinicalEncryptionKeyMissing,
  pscExpanded,
  clinicalTotalFieldCount,
  clinicalRecordedCounts,
  canEditClinicalResponses,
  canEditClinicalField,
  startClinicalEdit,
  cancelClinicalEdit,
  saveClinicalResponses,
  loadClinicalDebug,
  isPscSection,
  clinicalSectionCardClass,
  psc17ItemsOrdered,
  psc17Summary,
  psc17InterpretationParagraphs,
  goalsSection,
  traumaSection,
  detailSections,
  keyInfoItems: enrollmentKeyInfoItems,
  goalsPreview,
  clinicalSummaryText,
  riskLevelLabel,
  insuranceSlotFromFieldKey,
  isInsuranceCardField
} = clinical;

const keyInfoItems = computed(() => clinicalSummaryKeyInformation(enrollmentKeyInfoItems.value, chartMedications.value));

const recordedSex = computed(() => {
  const direct = String(props.client?.gender || props.client?.recorded_sex || '').trim();
  if (direct) return direct;
  for (const section of clinicalSections.value || []) {
    for (const field of section.fields || []) {
      if (/^(sex|gender|child_sex|child_gender|client_sex|client_gender)$/i.test(String(field?.key || '')) || /^(sex|gender)$/i.test(String(field?.label || '').trim())) {
        const value = String(field?.value || '').trim();
        if (value && value !== '—') return value;
      }
    }
  }
  return '';
});
const traumaSectionHasValues = computed(() => {
  const fields = traumaSection.value?.fields || [];
  return fields.some((f) => String(f?.value || '').trim() && String(f.value).trim() !== '—');
});

const { sortedEncounters, loading: encountersLoading } = useClientEncounters(agencyId, clientId, {
  medicalOnly: true,
  enabled: computed(() => props.canViewMedicalRecord && props.isClinicalLikeClientType)
});

const recentEncounters = computed(() => sortedEncounters.value.slice(0, 5));

const formatDate = (value) => {
  if (!value) return '—';
  return formatAuditTimestamp(value, { dateOnly: true }) || String(value);
};

const formatBillingDate = formatDate;

const noteStatusLabel = (row) => {
  const s = String(row?.note_status || 'none');
  if (s === 'signed') return 'Signed';
  if (s === 'draft') return 'Draft';
  return 'No note';
};

const scrollToTrauma = () => {
  const el = document.querySelector('.cc-clinical-section.ov-card--clinical-trauma');
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
</script>

<style scoped>
@import '../../../styles/client-clinical-tab.css';
</style>
