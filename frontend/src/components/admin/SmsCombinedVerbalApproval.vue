<template>
  <details @toggle="onToggle">
    <summary>Carrier approval for combined verbal opt-in</summary>
    <p>Record the approved script once for this agency’s appointment reminder and provider texting numbers.</p>
    <p v-if="loading" role="status">Checking the agency’s texting numbers…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="error && !loading" type="button" :disabled="saving" @click="load">Reload campaign details</button>
    <template v-if="review">
      <p><strong>Notifyre campaign</strong> {{ review.campaignId }} · Script version {{ review.version }}</p>
      <ul>
        <li v-for="line in review.numbers" :key="line.numberId">
          {{ line.purpose === 'reminders' ? 'Appointment reminders' : 'Provider texting' }} · {{ line.phoneNumber }}
        </li>
      </ul>
      <blockquote>{{ review.disclosure }}</blockquote>
      <p v-if="review.approved" role="status">
        Approval is recorded for both numbers. Providers can activate eligible saved consent from the client chart.
      </p>
      <form v-else @submit.prevent="save">
        <label>
          <input v-model="verified" type="checkbox" :disabled="saving" />
          I verified that Notifyre approved this disclosure for the campaign covering both numbers.
        </label>
        <button type="submit" :disabled="!verified || saving">{{ saving ? 'Saving…' : 'Record approval for both numbers' }}</button>
      </form>
    </template>
  </details>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import api from '../../services/api';

const props = defineProps({ agencyId: { type: [String, Number], required: true } });
const emit = defineEmits(['saved']);
const endpoint = computed(() => `/sms-numbers/agency/${props.agencyId}/combined-verbal-approval`);
const review = ref(null);
const error = ref('');
const verified = ref(false);
const loading = ref(false);
const saving = ref(false);
let mounted = true;
onBeforeUnmount(() => { mounted = false; });

function onToggle(event) {
  if (event.target.open && !loading.value && !saving.value) load();
}

async function load() {
  loading.value = true;
  error.value = '';
  verified.value = false;
  review.value = null;
  try {
    const { data } = await api.get(endpoint.value, { skipGlobalLoading: true });
    review.value = data;
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not load the campaign for review.';
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!verified.value || saving.value || !review.value || review.value.approved) return;
  saving.value = true;
  error.value = '';
  try {
    const { data } = await api.put(endpoint.value, { verified: true, revision: review.value.revision });
    review.value = data;
    if (mounted) emit('saved', data);
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not record campaign approval.';
    verified.value = false;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
details { padding: 12px; border: 1px solid var(--border, #cbd5e1); border-radius: 8px; margin: 14px 0; }
summary { cursor: pointer; font-weight: 650; }
blockquote { margin: 12px 0; padding: 10px 12px; border-inline-start: 3px solid var(--border, #cbd5e1); overflow-wrap: anywhere; }
form { display: grid; justify-items: start; gap: 8px; }
</style>
