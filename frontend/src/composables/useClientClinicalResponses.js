import { ref, computed, unref, watch } from 'vue';
import api from '../services/api';
import { hasRecordedClinicalValue, recordedClinicalCounts } from '../utils/clinicalSummaryProjection.js';
import { parsePsc17Score, psc17ItemNumber, psc17FieldDomain, summarizePsc17 } from '../utils/psc17Summary.js';

const PSC17_SUBSCALE_LABEL = { internalizing: 'Internalizing', attention: 'Attention', externalizing: 'Externalizing' };
const PSC_SCORE_LABEL = ['Never (0)', 'Sometimes (1)', 'Often (2)'];
const CLINICAL_SECTION_CARD_VARIANT = new Map([
  ['PSC-17 Behavioral Assessment', 'ov-card--clinical-psc'],
  ['Clinical Questions', 'ov-card--clinical-questions'],
  ['Clinical Intake Fields', 'ov-card--clinical-questions'], // Historical API title.
  ['Clinical Enrollment Fields', 'ov-card--clinical-questions'],
  ['Trauma / Abuse History', 'ov-card--clinical-trauma'],
  ['Counseling Goals', 'ov-card--clinical-goals'],
  ['Additional Notes & Medical', 'ov-card--clinical-notes'],
  ['Additional Intake Responses', 'ov-card--clinical-other'], // Historical API title.
  ['Additional Enrollment Responses', 'ov-card--clinical-other']
]);

const insuranceSlotFromFieldKey = (key) => {
  const m = String(key || '').match(/^insurance__(primary|secondary)_(front|back)_url$/i);
  return m ? `${m[1].toLowerCase()}_${m[2].toLowerCase()}` : null;
};

const isInsuranceCardField = (field) => {
  const slot = insuranceSlotFromFieldKey(field?.key);
  return !!slot && String(field?.value || '').trim().toLowerCase().startsWith('gs://');
};

/**
 * Clinical enrollment responses + PSC-17 scoring for the client chart Clinical tab.
 */
export function useClientClinicalResponses(client, options = {}) {
  const isClinicalLike = options.isClinicalLikeClientType || (() => true);
  const isBackoffice = options.isBackofficeRole || (() => false);
  const hasAgencyAccess = options.hasAgencyAccess || (() => true);

  const clinicalSections = ref([]);
  const clinicalCapturedAt = ref(null);
  const clinicalLoading = ref(false);
  const clinicalError = ref('');
  const clinicalDebug = ref('');
  const clinicalDebugLoading = ref(false);
  const clinicalTemplateMode = ref(false);
  const clinicalEditable = ref(false);
  const clinicalEditing = ref(false);
  const clinicalEditForm = ref({});
  const clinicalSaving = ref(false);
  const clinicalEncryptionKeyMissing = ref(false);
  const pscExpanded = ref(false);

  const clinicalRecordedCounts = computed(() => recordedClinicalCounts(clinicalSections.value));
  const clinicalTotalFieldCount = computed(() => clinicalRecordedCounts.value.responses);
  let clinicalRequestSequence = 0;
  let loadedScope = '';
  const scopeKey = () => `${unref(client)?.agency_id || ''}:${unref(client)?.id || ''}:${!!unref(isClinicalLike)}`;

  const canEditClinicalResponses = computed(
    () => clinicalEditable.value && unref(isClinicalLike) && unref(isBackoffice) && unref(hasAgencyAccess)
  );

  const canEditClinicalField = (field) => {
    if (isInsuranceCardField(field)) return false;
    return !!field?.key;
  };

  const hydrateClinicalEditForm = () => {
    const next = {};
    for (const section of clinicalSections.value || []) {
      for (const field of section?.fields || []) {
        if (!field?.key || isInsuranceCardField(field)) continue;
        next[field.key] = field.value ?? '';
      }
    }
    clinicalEditForm.value = next;
  };

  const startClinicalEdit = () => {
    hydrateClinicalEditForm();
    clinicalEditing.value = true;
  };

  const cancelClinicalEdit = () => {
    clinicalEditing.value = false;
    hydrateClinicalEditForm();
  };

  const isPscSection = (section) =>
    String(section?.title || '').toLowerCase().includes('psc');

  const clinicalSectionCardClass = (section) =>
    CLINICAL_SECTION_CARD_VARIANT.get(section?.title) || 'ov-card--clinical-other';

  const psc17ItemsOrdered = (section) => {
    const items = (section?.fields || []).map((f) => {
      const score = parsePsc17Score(f.value, f);
      const sub = psc17FieldDomain(f);
      const itemNumber = psc17ItemNumber(f.key);
      const rawLabel = String(f.label || '').trim();
      const label = rawLabel || (itemNumber ? `PSC item ${itemNumber}` : f.key);
      return {
        key: f.key,
        label,
        itemNumber,
        score,
        scoreLabel: score === null ? String(f.value ?? '').trim() || 'Unanswered' : PSC_SCORE_LABEL[score],
        subscaleLabel: sub ? PSC17_SUBSCALE_LABEL[sub] : null,
        scoreClass:
          score === 2 ? 'is-often' : score === 1 ? 'is-sometimes' : score === 0 ? 'is-never' : 'is-unscored'
      };
    });
    items.sort((a, b) => (a.itemNumber || 99) - (b.itemNumber || 99));
    return items;
  };

  const psc17Summary = computed(() => summarizePsc17((clinicalSections.value || []).find(isPscSection)));

  const psc17InterpretationParagraphs = computed(() => {
    const text = psc17Summary.value?.interpretation || '';
    return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  });

  const findSection = (matcher) =>
    (clinicalSections.value || []).find((s) => matcher(String(s?.title || '').toLowerCase()));

  const goalsSection = computed(() => findSection((t) => t.includes('goal')));
  const traumaSection = computed(() => findSection((t) => t.includes('trauma') || t.includes('abuse')));
  const medicalSection = computed(() => findSection((t) => t.includes('medical') || t.includes('notes & medical')));
  const pscSection = computed(() => (clinicalSections.value || []).find(isPscSection) || null);

  const detailSections = computed(() =>
    (clinicalSections.value || []).filter((s) => {
      const title = String(s?.title || '').toLowerCase();
      if (isPscSection(s)) return true;
      return !title.includes('goal') && !title.includes('trauma') && !title.includes('abuse');
    })
  );

  const findFieldByLabel = (patterns) => {
    for (const section of clinicalSections.value || []) {
      for (const field of section?.fields || []) {
        const label = String(field?.label || '').toLowerCase();
        const key = String(field?.key || '').toLowerCase();
        if (patterns.some((re) => re.test(label) || re.test(key))) return field;
      }
    }
    return null;
  };

  const keyInfoItems = computed(() => {
    const items = [];
    const allergy = findFieldByLabel([/allerg/i]);
    const meds = findFieldByLabel([/medication/i, /medicine/i, /current med/i]);
    const pharmacy = findFieldByLabel([/pharmacy/i]);
    if (hasRecordedClinicalValue(allergy?.value)) items.push({ label: 'Allergies reported at enrollment', value: allergy.value });
    if (hasRecordedClinicalValue(meds?.value)) items.push({ label: 'Medications reported at enrollment', value: meds.value });
    if (hasRecordedClinicalValue(pharmacy?.value)) items.push({ label: 'Pharmacy', value: pharmacy.value });
    if (!items.length && medicalSection.value) {
      const preview = (medicalSection.value.fields || [])
        .filter((f) => hasRecordedClinicalValue(f?.value))
        .slice(0, 3);
      for (const f of preview) {
        items.push({ label: f.label, value: f.value });
      }
    }
    return items;
  });

  const goalsPreview = computed(() => {
    const fields = goalsSection.value?.fields || [];
    return fields
      .filter((f) => hasRecordedClinicalValue(f?.value))
      .slice(0, 3)
      .map((f) => ({ label: f.label, value: f.value }));
  });

  const clinicalSummaryText = computed(() => {
    const parts = [];
    const questions = findSection((t) => t.includes('clinical question') || t.includes('clinical enrollment') || t.includes('clinical intake'));
    if (questions?.fields?.length) {
      const narrative = questions.fields
        .filter((f) => String(f?.value || '').trim().length > 40)
        .slice(0, 2);
      for (const f of narrative) {
        parts.push(`${f.label}: ${f.value}`);
      }
    }
    if (!parts.length && medicalSection.value) {
      const f = (medicalSection.value.fields || []).find((x) => String(x?.value || '').trim().length > 20);
      if (f) parts.push(String(f.value).trim());
    }
    return parts.join('\n\n');
  });

  const riskLevelLabel = computed(() => psc17Summary.value?.statusLabel || '—');

  async function fetchClinicalResponses(force = false) {
    const c = unref(client);
    const requestScope = scopeKey();
    if (!force && loadedScope === requestScope && clinicalSections.value.length > 0) return;
    const requestSequence = ++clinicalRequestSequence;
    if (loadedScope !== requestScope || !c?.id || !unref(isClinicalLike)) {
      clinicalSections.value = [];
      clinicalCapturedAt.value = null;
      clinicalTemplateMode.value = false;
      clinicalEditable.value = false;
      clinicalEditing.value = false;
      clinicalEditForm.value = {};
      clinicalEncryptionKeyMissing.value = false;
      clinicalDebug.value = '';
      clinicalDebugLoading.value = false;
      clinicalSaving.value = false;
      clinicalError.value = '';
      clinicalLoading.value = false;
      pscExpanded.value = false;
    }
    loadedScope = requestScope;
    if (!c?.id || !unref(isClinicalLike)) return;
    try {
      clinicalLoading.value = true;
      clinicalError.value = '';
      clinicalDebug.value = '';
      const r = await api.get(`/clients/${c.id}/clinical-responses`);
      if (requestSequence !== clinicalRequestSequence || requestScope !== scopeKey()) return;
      clinicalSections.value = r.data?.sections || [];
      clinicalCapturedAt.value = r.data?.capturedAt || null;
      clinicalEncryptionKeyMissing.value = !!r.data?.encryptionKeyMissing;
      clinicalTemplateMode.value = !!r.data?.templateMode;
      clinicalEditable.value = !!r.data?.editable;
      if (clinicalEditing.value) hydrateClinicalEditForm();
    } catch (e) {
      if (requestSequence !== clinicalRequestSequence || requestScope !== scopeKey()) return;
      clinicalError.value = e.response?.data?.error?.message || 'Failed to load clinical responses';
    } finally {
      if (requestSequence === clinicalRequestSequence && requestScope === scopeKey()) clinicalLoading.value = false;
    }
  }

  async function saveClinicalResponses() {
    const c = unref(client);
    const requestScope = scopeKey();
    if (!canEditClinicalResponses.value || !c?.id) return;
    try {
      clinicalSaving.value = true;
      clinicalError.value = '';
      await api.put(`/clients/${c.id}/clinical-responses`, {
        responses: clinicalEditForm.value,
        reason: 'Admin updated clinical profile fields from client profile'
      });
      if (requestScope !== scopeKey()) return;
      await fetchClinicalResponses(true);
      if (requestScope !== scopeKey()) return;
      clinicalEditing.value = false;
    } catch (e) {
      if (requestScope !== scopeKey()) return;
      clinicalError.value = e.response?.data?.error?.message || 'Failed to save clinical responses';
    } finally {
      if (requestScope === scopeKey()) clinicalSaving.value = false;
    }
  }

  async function loadClinicalDebug() {
    const c = unref(client);
    const requestScope = scopeKey();
    if (!c?.id) return;
    try {
      clinicalDebugLoading.value = true;
      const r = await api.get(`/clients/${c.id}/clinical-responses`, { params: { debug: 1 } });
      if (requestScope !== scopeKey()) return;
      clinicalDebug.value = JSON.stringify(r.data?._debug || r.data || {}, null, 2);
    } catch (e) {
      if (requestScope !== scopeKey()) return;
      clinicalDebug.value = `Debug fetch failed: ${e.response?.data?.error?.message || e.message}`;
    } finally {
      if (requestScope === scopeKey()) clinicalDebugLoading.value = false;
    }
  }

  async function viewInsuranceCard(clientId, slot) {
    const cid = Number(clientId || 0);
    if (!cid || !slot) return;
    try {
      const r = await api.get(`/clients/${cid}/insurance-card`, {
        params: { slot },
        responseType: 'blob'
      });
      const contentType = r?.headers?.['content-type'] || 'application/octet-stream';
      const blob = new Blob([r.data], { type: contentType });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      console.error('[client insurance] view failed', e?.response?.data?.error?.message || e?.message || e);
    }
  }

  watch(
    () => [unref(client)?.id, unref(client)?.agency_id, unref(isClinicalLike)],
    () => { void fetchClinicalResponses(true); },
    { immediate: true, flush: 'sync' }
  );

  return {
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
    fetchClinicalResponses,
    loadClinicalDebug,
    isPscSection,
    clinicalSectionCardClass,
    psc17ItemsOrdered,
    psc17Summary,
    psc17InterpretationParagraphs,
    goalsSection,
    traumaSection,
    medicalSection,
    pscSection,
    detailSections,
    keyInfoItems,
    goalsPreview,
    clinicalSummaryText,
    riskLevelLabel,
    viewInsuranceCard,
    insuranceSlotFromFieldKey,
    isInsuranceCardField
  };
}
