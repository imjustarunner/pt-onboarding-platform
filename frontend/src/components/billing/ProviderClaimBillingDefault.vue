<template>
  <section aria-label="Provider claim billing default">
    <h3>Claim billing default (all payers)</h3>
    <p>{{ providerName || 'Selected provider' }} · Applies in this practice when claims are prepared. Service-specific and payer rules still apply.</p>
    <p v-if="loading" role="status">Loading provider billing settings…</p>
    <p v-if="error" role="alert">{{ error }} <button v-if="!ready" type="button" @click="load">Retry</button></p>
    <form v-if="ready" @submit.prevent="save">
      <fieldset :disabled="viewOnly || saving">
        <label>Bill claims under
          <select v-model="mode">
            <option value="self">Treating provider</option>
            <option value="billing_supervisor">Assigned billing or clinical supervisor</option>
          </select>
        </label>
        <label v-if="mode === 'billing_supervisor'">Preferred supervisor
          <select v-model.number="supervisorId" required :disabled="!!designatedSupervisor">
            <option :value="0" disabled>Choose supervisor</option>
            <option v-for="candidate in supervisors" :key="candidate.id" :value="Number(candidate.id)">{{ candidate.name }}</option>
          </select>
        </label>
        <p v-if="mode === 'billing_supervisor' && !supervisors.length">Add a clinical or billing supervisor to this provider’s supervision record.</p>
        <p v-if="mode === 'billing_supervisor' && designatedSupervisor">The designated billing supervisor, {{ designatedSupervisor.name }}, takes priority. To change that assignment, open the provider’s profile → Assignments → Manage Supervisors.</p>
        <button v-if="!viewOnly" type="submit" :disabled="!changed || (mode === 'billing_supervisor' && !supervisorId)">{{ saving ? 'Saving…' : 'Save provider default' }}</button>
      </fieldset>
      <p v-if="notice" role="status">{{ notice }}</p>
    </form>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';

const props = defineProps({
  agencyId: [Number, String], userId: [Number, String], providerName: String, viewOnly: Boolean
});
const loading = ref(false);
const saving = ref(false);
const ready = ref(false);
const error = ref('');
const notice = ref('');
const mode = ref('self');
const supervisorId = ref(0);
const supervisors = ref([]);
const savedSelection = ref('');
const scope = computed(() => ({ agencyId: Number(props.agencyId), userId: Number(props.userId) }));
const designatedSupervisor = computed(() => supervisors.value.find(person => person.supervisorType === 'billing'));
const selection = computed(() => mode.value + ':' + (mode.value === 'billing_supervisor' ? supervisorId.value : 0));
const changed = computed(() => selection.value !== savedSelection.value);
let generation = 0;

function show(data) {
  if (!['self', 'billing_supervisor'].includes(data?.mode)) {
    throw new Error('The server did not return a provider billing default.');
  }
  supervisors.value = data.supervisors || [];
  mode.value = data.mode;
  supervisorId.value = Number(designatedSupervisor.value?.id || data.billingSupervisorUserId || data.preferredSupervisorUserId || 0);
  savedSelection.value = selection.value;
}

async function load() {
  const request = ++generation;
  ready.value = false;
  loading.value = false;
  saving.value = false;
  error.value = '';
  notice.value = '';
  if (!scope.value.agencyId || !scope.value.userId) {
    error.value = 'Select the provider and practice to see billing settings.';
    return;
  }
  loading.value = true;
  try {
    const { data } = await api.get('/medical-billing/claim-billing-mode', {
      params: scope.value, skipGlobalLoading: true
    });
    if (generation !== request) return;
    show(data);
    ready.value = true;
  } catch (cause) {
    if (generation === request) error.value = cause.response?.data?.error?.message || 'Could not load this provider’s billing default.';
  } finally {
    if (generation === request) loading.value = false;
  }
}

async function save() {
  if (!ready.value || props.viewOnly || saving.value || !changed.value) return;
  if (mode.value === 'billing_supervisor' && !supervisorId.value) return;
  const request = generation;
  const payload = {
    ...scope.value, mode: mode.value,
    billingSupervisorUserId: mode.value === 'billing_supervisor' ? supervisorId.value : null
  };
  saving.value = true;
  error.value = '';
  notice.value = '';
  try {
    const { data } = await api.patch('/medical-billing/claim-billing-mode', payload, { skipGlobalLoading: true });
    if (generation !== request) return;
    show(data);
    if (data.mode !== payload.mode || (payload.billingSupervisorUserId && Number(data.billingSupervisorUserId) !== payload.billingSupervisorUserId)) {
      error.value = 'The saved default differs from your selection. The current setting is shown above.';
      return;
    }
    notice.value = 'Provider billing default saved. Existing claims require a separate review.';
  } catch (cause) {
    if (generation === request) error.value = cause.response?.data?.error?.message || 'Could not save this provider’s billing default.';
  } finally {
    if (generation === request) saving.value = false;
  }
}
watch(() => [props.agencyId, props.userId], load, { immediate: true, flush: 'sync' });
</script>
<style scoped>
fieldset{display:grid;gap:.65rem;border:0;padding:0}label{display:grid;gap:.3rem}select,button{font:inherit}button{justify-self:start}
</style>
