<template>
  <section v-if="destination" class="contact-referral">
    <h4>{{ destination.name }}</h4>
    <p>Send the family a private request to share their name, contact information and requested service with this practice.</p>
    <p v-if="!recipients.length" role="status">An authorized client or guardian account with an email address is needed.</p>
    <form v-else-if="!result" @submit.prevent="submit">
      <label>Send to
        <select v-model="recipientId" required :disabled="busy">
          <option value="">Choose the family contact</option>
          <option v-for="recipient in recipients" :key="recipient.id" :value="recipient.id">{{ recipient.name }} · {{ recipient.email }}</option>
        </select>
      </label>
      <label>Services requested <input v-model.trim="service" maxlength="160" required :disabled="busy" placeholder="For example, tutoring" /></label>
      <label>Reason for the family <textarea v-model.trim="reason" maxlength="600" rows="3" required :disabled="busy" /></label>
      <button type="submit" class="btn btn-primary" :disabled="busy">{{ busy ? 'Sending…' : 'Ask the family to accept' }}</button>
    </form>
    <p v-if="result" role="status">{{ receipt }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import api from '../../services/api';

const props = defineProps({ clientId: { type: [Number,String], required: true }, destination: Object, recipients: { type: Array, default: () => [] } });
const recipientId = ref(props.recipients.length === 1 ? props.recipients[0].id : '');
const service = ref(''), reason = ref(''), result = ref(null), error = ref(''), busy = ref(false);
const requestId = crypto.randomUUID();
const receipt = computed(() => ({
  sent: 'Permission request emailed. The referral will go to the practice when the family accepts.',
  queued: 'Permission request saved. The email is queued for delivery.',
  failed: 'Permission request saved in the family portal. Email delivery failed.',
  unknown: 'Permission request saved in the family portal. Email delivery has not been confirmed.'
}[result.value?.deliveryState] || 'Permission request saved in the family portal.'));

async function submit() {
  if (busy.value || result.value) return;
  busy.value = true;
  error.value = '';
  try {
    const { data } = await api.post(`/contact-referrals/clients/${props.clientId}/request`, {
      requestId, destinationId: props.destination.id, recipientId: recipientId.value, service: service.value, reason: reason.value
    }, { skipGlobalLoading: true });
    result.value = data;
  } catch (err) { error.value = err.response?.data?.error?.message || 'The referral could not be sent.'; }
  finally { busy.value = false; }
}
</script>

<style scoped>
.contact-referral form, .contact-referral label { display: grid; gap: 8px; }
.contact-referral form { gap: 14px; }
.contact-referral :is(input, select, textarea) { font: inherit; padding: 8px; min-width: 0; }
.contact-referral [role=alert] { color: #a02525; }
</style>
