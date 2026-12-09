<template>
  <section class="issued-checklist">
    <button type="button" @click="openPreview">Preview employee portal checklist</button>
    <dialog ref="dialog" aria-label="Employee portal checklist preview" @close="close">
      <header><h2>{{ result?.name || name }} · Employee portal preview</h2><button type="button" @click="dialog.close()">Close</button></header>
      <p v-if="loading" role="status">Loading assigned steps…</p>
      <p v-if="error" role="alert">{{ error }} <button type="button" @click="openPreview">Retry</button></p>
      <template v-if="result">
        <p>{{ result.organization }} · {{ result.phase === 'pre_hire' ? 'Pre-Hire' : 'Onboarding' }} · Read-only staff view</p>
        <p>{{ result.progress.completed }} of {{ result.progress.total }} required steps complete</p>
        <dl>
          <dt>Last invitation sent</dt><dd>{{ date(result.invitation?.sentAt) || result.invitation?.status || 'No send recorded' }}</dd>
          <dt>Invitation expires</dt><dd>{{ date(result.expiresAt) || 'Not recorded' }}</dd>
          <dt>First employee portal interaction</dt><dd>{{ date(result.visits?.firstOpen) || 'No recorded open' }}</dd>
          <dt>Last employee portal interaction</dt><dd>{{ date(result.visits?.lastOpen) || 'No recorded open' }}</dd>
        </dl>
        <ul><li v-for="step in result.items" :key="step.key">
          <strong>{{ step.title }}</strong> · {{ step.required ? 'Required' : 'Optional' }} · {{ step.status }}
          <p v-if="step.instructions">{{ step.instructions }}</p>
          <p>Active time · {{ step.activeSeconds == null ? 'Not tracked' : Math.round(step.activeSeconds / 60) + ' min' }}<span v-if="step.completedAt"> · Completed {{ date(step.completedAt) }}</span></p>
          <IssuedAgreementPreview v-if="step.agreementTaskId" :agency-id="agencyId" :user-id="userId" :task-id="step.agreementTaskId" :title="step.title" />
          <HireSetupDocumentPreview v-else-if="step.documentTaskId" :agency-id="agencyId" :assigned-url="`/hiring/candidates/${userId}/hire-artifacts/assigned/${step.documentTaskId}`" :title="step.title" />
          <IssuedAgreementPreview v-if="step.agreementEvidenceId" :agency-id="agencyId" :user-id="userId" :evidence-id="step.agreementEvidenceId" :title="step.title" />
          <TrainingReviewPreview v-if="step.moduleId" :agency-id="agencyId" :content-key="'module:' + step.moduleId" :title="step.title" />
        </li></ul>
      </template>
    </dialog>
  </section>
</template>
<script setup>
import { ref, watch, onBeforeUnmount, defineAsyncComponent } from 'vue';
import api from '../../services/api';
const IssuedAgreementPreview = defineAsyncComponent(() => import('./IssuedAgreementPreview.vue'));
const HireSetupDocumentPreview = defineAsyncComponent(() => import('./HireSetupDocumentPreview.vue'));
const TrainingReviewPreview = defineAsyncComponent(() => import('./TrainingReviewPreview.vue'));
const props = defineProps({ userId: [String, Number], agencyId: [String, Number], name: String });
const dialog = ref(null), result = ref(null), error = ref(''), loading = ref(false);
const date = value => value ? new Date(value).toLocaleString() : '';
let version = 0;
function close() { version++; result.value = null; error.value = ''; loading.value = false; }
async function openPreview() {
  if (!dialog.value.open) dialog.value.showModal();
  const request = ++version;
  result.value = null; error.value = ''; loading.value = true;
  try {
    const { data } = await api.get(`/hiring/candidates/${props.userId}/issued-checklist`, { params: { agencyId: props.agencyId }, skipGlobalLoading: true });
    if (request === version) result.value = data;
  } catch (e) {
    if (request === version) error.value = e.response?.data?.error?.message || 'The assigned checklist could not be opened.';
  } finally { if (request === version) loading.value = false; }
}
watch(() => [props.userId, props.agencyId], () => { close(); if (dialog.value?.open) dialog.value.close(); });
onBeforeUnmount(close);
</script>
<style scoped>
dialog { width: min(900px, 94vw); max-height: 86dvh; box-sizing: border-box; overflow: auto; border: 1px solid #afc5b7; border-radius: 12px; padding: 20px; color: #19362a; }
header { display:flex; align-items:baseline; justify-content:space-between; flex-wrap:wrap; gap:12px; }
dialog::backdrop { background: #152a2377; }
dl { display:grid; grid-template-columns: auto 1fr; gap:6px 16px; }
dd { margin:0; } ul { list-style:none; padding:0; } li { padding:12px 0; border-top:1px solid #d5e2d9; } p { overflow-wrap:anywhere; }
</style>
