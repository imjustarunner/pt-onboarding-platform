<template>
  <section class="onboarding-step-actions">
    <header class="osa-header">
      <div>
        <h3>Onboarding step evidence and staff decisions</h3>
        <p>Attach supporting PDF evidence, mark a step complete by staff review, or record an override/waiver with a reason. Staff actions never create an employee signature or acknowledgment.</p>
      </div>
    </header>
    <p v-if="error" class="osa-error" role="alert">{{ error }}</p>
    <p v-if="statusMessage" class="osa-status" role="status">{{ statusMessage }}</p>
    <p v-if="loading" role="status">Loading onboarding steps…</p>
    <ul v-else class="osa-list">
      <li v-for="step in state.steps" :key="step.key" class="osa-item">
        <div class="osa-item-head">
          <div>
            <strong>{{ step.title }}</strong>
            <span class="osa-badge">{{ statusLabel(step) }}</span>
          </div>
          <div v-if="state.editable && step.canAct" class="osa-controls">
            <button type="button" :disabled="saving" @click="openAction(step, 'attach_evidence')">Attach evidence</button>
            <button type="button" :disabled="saving" @click="openAction(step, 'mark_complete')">Mark complete</button>
            <button type="button" :disabled="saving" @click="openAction(step, 'override_waive')">
              {{ step.staffDecision?.action === 'override_waive' ? 'Revoke waiver' : 'Override / waive' }}
            </button>
          </div>
        </div>

        <p v-if="step.staffDecision" class="osa-decision">
          {{ step.staffDecision.action === 'override_waive' ? 'Staff waiver' : 'Staff completion' }}:
          {{ step.staffDecision.reason }}
          <small>Recorded by {{ step.staffDecision.actorName }} · {{ formatDate(step.staffDecision.at) }}</small>
        </p>

        <div v-if="step.staffEvidence?.length" class="osa-evidence">
          <div v-for="doc in step.staffEvidence" :key="doc.documentId" class="osa-evidence-row">
            <span>Evidence: {{ doc.originalName }} (SHA-256 {{ String(doc.sha256 || '').slice(0, 12) }}…) · {{ doc.actorName }} · {{ formatDate(doc.at) }}</span>
            <button type="button" @click="downloadEvidence(doc)">Open PDF</button>
          </div>
        </div>

        <details v-if="step.staffAction?.history?.length" class="osa-history">
          <summary>Action history ({{ step.staffAction.history.length }})</summary>
          <ul>
            <li v-for="(entry, idx) in step.staffAction.history" :key="idx">
              <strong>{{ historyLabel(entry.type) }}</strong> · {{ entry.actorName }} · {{ formatDate(entry.at) }} — {{ entry.reason }}
            </li>
          </ul>
        </details>
      </li>
    </ul>

    <form v-if="activeStep && activeAction" class="osa-form" @submit.prevent="submitAction">
      <h4>{{ actionHeading }} · {{ activeStep.title }}</h4>
      <label v-if="activeAction === 'attach_evidence'">
        Supporting PDF
        <input type="file" accept="application/pdf" required @change="file = $event.target.files[0]" />
      </label>
      <label :for="`osa-reason-${userId}`">
        Reason (8–2,000 characters)
        <textarea :id="`osa-reason-${userId}`" v-model="reason" required minlength="8" maxlength="2000" rows="3" />
      </label>
      <div class="osa-form-buttons">
        <button type="submit" class="osa-primary" :disabled="saving || reason.trim().length < 8 || (activeAction === 'attach_evidence' && !file)">
          {{ saving ? 'Saving…' : submitLabel }}
        </button>
        <button type="button" :disabled="saving" @click="cancelAction">Cancel</button>
      </div>
    </form>
  </section>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import api from '../../services/api';

const props = defineProps({
  userId: { type: [Number, String], required: true },
  agencyId: { type: [Number, String], required: true }
});
const emit = defineEmits(['changed']);

const state = ref({ editable: false, steps: [] });
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const statusMessage = ref('');
const activeStep = ref(null);
const activeAction = ref('');
const reason = ref('');
const file = ref(null);
let generation = 0;

const isRevoking = computed(
  () => activeAction.value === 'override_waive' && activeStep.value?.staffDecision?.action === 'override_waive'
);

const actionHeading = computed(() => {
  if (activeAction.value === 'attach_evidence') return 'Attach evidence';
  if (activeAction.value === 'mark_complete') return 'Mark complete';
  if (isRevoking.value) return 'Revoke waiver';
  return 'Override / waive';
});

const submitLabel = computed(() => {
  if (activeAction.value === 'attach_evidence') return 'Save evidence';
  if (activeAction.value === 'mark_complete') return 'Confirm mark complete';
  if (isRevoking.value) return 'Confirm revoke waiver';
  return 'Save override / waive';
});

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : '';
}

function statusLabel(step) {
  if (step.staffDecision?.action === 'override_waive') return 'Staff waived';
  if (step.staffDecision?.action === 'mark_complete') return 'Staff completed';
  if (step.complete) return 'Complete';
  return step.required ? 'Required' : 'Optional';
}

function historyLabel(type) {
  const labels = {
    staff_onboarding_evidence: 'Evidence attached',
    staff_onboarding_complete: 'Marked complete',
    staff_onboarding_waiver: 'Overridden / waived',
    staff_onboarding_waiver_revoked: 'Waiver revoked'
  };
  return labels[type] || type;
}

function cancelAction() {
  activeStep.value = null;
  activeAction.value = '';
  reason.value = '';
  file.value = null;
}

function openAction(step, action) {
  activeStep.value = step;
  activeAction.value = action;
  reason.value = '';
  file.value = null;
  error.value = '';
  statusMessage.value = '';
}

async function load() {
  const run = ++generation;
  cancelAction();
  loading.value = true;
  error.value = '';
  try {
    const { data } = await api.get(`/hiring/candidates/${props.userId}/onboarding-steps`, {
      params: { agencyId: props.agencyId },
      skipGlobalLoading: true
    });
    if (run === generation) state.value = data || { editable: false, steps: [] };
  } catch (e) {
    if (run === generation) error.value = e.response?.data?.error?.message || 'Could not load onboarding steps.';
  } finally {
    if (run === generation) loading.value = false;
  }
}

async function submitAction() {
  if (saving.value || !activeStep.value || !activeAction.value) return;
  const run = generation;
  saving.value = true;
  error.value = '';
  statusMessage.value = '';
  const stepKey = encodeURIComponent(activeStep.value.key);
  const params = { agencyId: props.agencyId };
  try {
    if (activeAction.value === 'attach_evidence') {
      const body = new FormData();
      body.append('reason', reason.value.trim());
      body.append('file', file.value);
      await api.post(`/hiring/candidates/${props.userId}/onboarding-steps/${stepKey}/evidence`, body, { params });
      statusMessage.value = `Evidence attached to ${activeStep.value.title}.`;
    } else if (activeAction.value === 'mark_complete') {
      await api.post(
        `/hiring/candidates/${props.userId}/onboarding-steps/${stepKey}/complete`,
        { reason: reason.value.trim() },
        { params }
      );
      statusMessage.value = `${activeStep.value.title} marked complete by staff.`;
    } else if (activeAction.value === 'override_waive') {
      const revoke = isRevoking.value;
      await api.post(
        `/hiring/candidates/${props.userId}/onboarding-steps/${stepKey}/override`,
        { reason: reason.value.trim(), revoke },
        { params }
      );
      statusMessage.value = revoke
        ? `Waiver revoked for ${activeStep.value.title}.`
        : `${activeStep.value.title} overridden / waived by staff.`;
    }
    if (run !== generation) return;
    await load();
    emit('changed');
  } catch (e) {
    if (run === generation) error.value = e.response?.data?.error?.message || 'Could not save the onboarding step action.';
  } finally {
    saving.value = false;
  }
}

async function downloadEvidence(doc) {
  error.value = '';
  try {
    const { data } = await api.get(
      `/hiring/candidates/${props.userId}/onboarding-steps/evidence/${doc.documentId}`,
      { params: { agencyId: props.agencyId }, responseType: 'blob' }
    );
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = doc.originalName || 'onboarding-evidence.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    error.value = 'Could not open the saved evidence PDF. Your evidence remains saved.';
  }
}

watch(() => [props.userId, props.agencyId], load, { immediate: true });
</script>

<style scoped>
.onboarding-step-actions { padding: 20px; background: white; border: 1px solid #dfe5ed; border-radius: 12px; margin: 20px 0; color: #243b53; max-width: 100%; box-sizing: border-box; }
.osa-header p { color: #5c6d82; margin: 6px 0 14px; overflow-wrap: anywhere; }
.osa-list { list-style: none; padding: 0; margin: 0; }
.osa-item { border-top: 1px solid #e5eaf0; padding: 14px 0; }
.osa-item-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; }
.osa-badge { display: inline-block; margin-left: 8px; padding: 2px 8px; border-radius: 999px; background: #eef3f8; font-size: 12px; color: #243b53; }
.osa-controls { display: flex; flex-wrap: wrap; gap: 8px; }
.osa-controls button, .osa-form-buttons button, .osa-evidence-row button { font: inherit; cursor: pointer; border: 1px solid #ccd6e1; background: white; color: #243b53; border-radius: 8px; padding: 8px 12px; }
.osa-primary { background: #243b53 !important; color: white !important; border-color: #243b53 !important; }
button:disabled { opacity: 0.55; cursor: default; }
.osa-decision, .osa-evidence, .osa-history { margin-top: 8px; font-size: 13px; overflow-wrap: anywhere; }
.osa-decision small { display: block; color: #5c6d82; }
.osa-evidence-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 0; }
.osa-form { margin-top: 16px; padding: 16px; border: 1px solid #ccd6e1; border-radius: 10px; background: #f8fafc; display: grid; gap: 12px; }
.osa-form label { display: grid; gap: 6px; font-weight: 600; }
.osa-form textarea, .osa-form input { width: 100%; max-width: 100%; box-sizing: border-box; font: inherit; padding: 10px; border: 1px solid #ccd6e1; border-radius: 7px; background: white; }
.osa-form-buttons { display: flex; flex-wrap: wrap; gap: 10px; }
.osa-error { padding: 12px; background: #fff1f0; color: #922d25; border-radius: 8px; }
.osa-status { padding: 12px; background: #edf5ef; color: #28543a; border-radius: 8px; }
</style>
