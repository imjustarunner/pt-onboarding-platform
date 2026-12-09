<template>
  <section class="plan-review" aria-label="Treatment plan review and signatures">
    <h3>Treatment plan review</h3>
    <p>Review the plan before signing. After clinical approval, it can be shared with the client or guardian.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="approval">
      <section v-if="approval.changesRequested" role="status" aria-label="Treatment plan changes requested">
        <strong>Supervisor requested changes</strong>
        <p>{{ approval.changeRequest?.feedback || 'Open the plan revision to address the requested changes before signing again.' }}</p>
      </section>
      <p v-if="!approval.legacyRecordOnFile"><strong>Provider:</strong> {{ approval.providerApproved ? 'Signed and reviewed' : 'Review required' }}<template v-if="approval.supervisorRequired !== false"> · <strong>Supervisor:</strong> {{ approval.supervisorApproved ? 'Approved' : 'Review required' }}</template></p>
      <p v-if="approval.legacyRecordOnFile">This historical finalized plan remains on file. Review and sign this version before sharing it.</p>
      <template v-if="canProviderSign && !readOnly && (!approval.providerApproved || needsFinalization)">
        <div v-if="!approval.providerApproved && undated.length" class="month-review">
          <div v-for="row in undated" :key="row.code"><strong>{{ row.code }} · {{ row.description }}</strong>
            <p>Missing the month and year of the event that precipitated this adjustment disorder.</p>
            <label v-if="showDates && planStatus === 'draft'">Precipitating event month and year for {{ row.code }}
              <input v-model="entered[row.code]" type="month" :disabled="busy || disabled" />
            </label>
          </div>
          <button v-if="planStatus === 'draft' && !showDates" type="button" @click="openDates">Enter month and year</button>
        </div>
        <label v-if="!needsFinalization"><input v-model="confirmed" type="checkbox" :disabled="busy || disabled" /> I reviewed the full plan and confirm its clinical content is accurate and supported.</label>
        <button type="button" :disabled="(!confirmed && !needsFinalization) || busy || disabled" @click="sign">{{ busy ? 'Saving…' : missing.length && !approval.providerApproved ? 'Acknowledge and sign' : needsFinalization ? 'Complete plan approval' : approval.supervisorRequired === false ? 'Sign and approve plan' : 'Sign plan and send for supervisor review' }}</button>
      </template>
      <p v-if="approval.supervisorRequired !== false && approval.providerApproved && !approval.supervisorApproved && approval.supervisorUserId === null">No clinical supervisor is assigned to the plan author. Supervisor review will be available once the practice assigns one.</p>
      <p v-else-if="approval.supervisorRequired !== false && !approval.ready && !approval.legacyRecordOnFile">The assigned supervisor can open this plan under the author’s Clinical documentation review.</p>
      <p v-if="needsFinalization" role="status"><strong>Next: {{ canProviderSign ? 'you, as the plan author,' : 'the plan author' }} must complete plan approval.</strong> {{ canProviderSign ? 'Select Complete plan approval below to activate this reviewed version.' : 'Ask the author to open this plan and select Complete plan approval. An administrator cannot sign on the author’s behalf.' }}</p>
      <p v-else-if="approval.providerApproved && !approval.supervisorApproved && approval.supervisorRequired !== false && approval.supervisorUserId" role="status"><strong>Next: {{ approval.supervisorName || `assigned clinical supervisor (staff #${approval.supervisorUserId})` }} must review this plan.</strong> Open the author’s Clinical documentation review to approve it or request changes.</p>
      <p v-if="approval.providerApproved && undated.length && approval.providerSignoff?.statement">{{ approval.providerSignoff.statement }} · Provider #{{ approval.providerSignoff.providerUserId }} · {{ new Date(approval.providerSignoff.signedAt).toLocaleString() }}</p>
      <TreatmentPlanDocumentationReview v-if="approval.providerApproved" :review="documentationReview" />
      <p v-if="approval.ready && !needsFinalization">Clinical approval is complete. Use Share in the client chart to request acknowledgment.</p>
    </template>
    <button type="button" :disabled="busy" @click="load()">{{ busy ? 'Checking…' : 'Refresh review status' }}</button>
    <small v-if="checkedAt" role="status">Checked {{ checkedAt }}</small>
  </section>
</template>
<script setup>
import { computed, ref, watch, nextTick } from 'vue';
import api from '../../services/api';
import TreatmentPlanDocumentationReview from './TreatmentPlanDocumentationReview.vue';
const props = defineProps({ agencyId: [Number, String], clientId: [Number, String], planId: [Number, String], disabled: Boolean, readOnly: Boolean });
const emit = defineEmits(['updated']);
let requestSequence = 0;
const documentationReview = ref(null);
const approval = ref(null), canProviderSign = ref(false), confirmed = ref(false), busy = ref(false), error = ref('');
const planStatus = ref('');
const checkedAt = ref('');
const entered = ref({}), showDates = ref(false);
const undated = computed(() => (approval.value?.eventMonths || []).filter(row => !row.month));
const missing = computed(() => undated.value.filter(row => !entered.value[row.code]));
async function openDates(event) {
  const review = event.currentTarget.parentElement;
  showDates.value = true;
  await nextTick();
  review.querySelector('input')?.focus();
}
const needsFinalization = computed(() => planStatus.value === 'draft' && approval.value?.ready === true && approval.value.supervisorRequired === false);
async function load(reset = false) {
  const request = ++requestSequence;
  if (reset) { approval.value = null; documentationReview.value = null; checkedAt.value = ''; }
  entered.value = {}; showDates.value = false;
  confirmed.value = false; canProviderSign.value = false; busy.value = false;
  if (!props.agencyId || !props.clientId || !props.planId) return;
  busy.value = true; error.value = '';
  try { const { data } = await api.get(`/medical-billing/treatment-plans/${props.planId}/approval`, { params: { agencyId: props.agencyId, clientId: props.clientId }, skipGlobalLoading: true }); if (request !== requestSequence) return; checkedAt.value = new Date().toLocaleTimeString(); approval.value = data.approval; planStatus.value = data.planStatus; documentationReview.value = data.documentationReview; canProviderSign.value = data.canProviderSign; }
  catch (e) { if (request === requestSequence) error.value = e.response?.data?.error?.message || 'Could not load treatment plan review status.'; }
  finally { if (request === requestSequence) busy.value = false; }
}
async function sign() {
  if (busy.value || props.disabled || props.readOnly || (!confirmed.value && !needsFinalization.value) || !approval.value?.contentHash) return;
  const request = ++requestSequence;
  busy.value = true; error.value = '';
  const edits = undated.value.filter(row => entered.value[row.code]).map(row => ({ code: row.code, month: entered.value[row.code] }));
  const dates = edits.length ? { eventMonths: edits } : {};
  if (missing.value.length) dates.acknowledgedEventMonths = missing.value.map(row => row.code);
  try { const { data } = await api.post(`/medical-billing/treatment-plans/${props.planId}/provider-review`, { agencyId: props.agencyId, clientId: props.clientId, contentHash: approval.value.contentHash, reviewedAndAccurate: true, ...dates }); if (request !== requestSequence) return; approval.value = data.approval; planStatus.value = data.planStatus; documentationReview.value = data.documentationReview; emit('updated', data.approval); }
  catch (e) { if (request === requestSequence) error.value = e.response?.data?.error?.message || 'Could not sign this treatment plan.'; }
  finally { if (request === requestSequence) busy.value = false; }
}
watch(() => [props.agencyId, props.clientId, props.planId], () => load(true), { immediate: true });
</script>
<style scoped>
.plan-review{padding:16px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc}.plan-review h3{margin:0 0 8px}.plan-review p{line-height:1.5}.plan-review label{display:flex;align-items:flex-start;gap:8px}.plan-review button{margin:12px 8px 0 0;padding:9px 12px;border:1px solid #2563eb;border-radius:8px;background:white;color:#1e40af}.plan-review button:disabled{opacity:.5}.plan-review [role=alert]{color:#b91c1c}
</style>
