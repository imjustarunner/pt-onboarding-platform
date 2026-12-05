<template>
  <section v-if="items.length" class="incoming-contact-referrals" aria-label="Accepted referrals">
    <h3>Incoming referrals</h3>
    <article v-for="item in items" :key="item.id">
      <p><strong>{{ item.service }}</strong></p>
      <p v-if="item.status === 'revoked'" role="status">Contact permission revoked.</p>
      <template v-else>
        <p>{{ item.contactName }} · {{ item.email }}<template v-if="item.phone"> · {{ item.phone }}</template></p>
        <p v-if="item.packetChannel" role="status">{{ labels[item.packetChannel] }} packet available in the family portal.</p>
        <form v-else @submit.prevent="send(item)">
          <label>Enrollment packet
            <select v-model="selections[item.id]" required :disabled="busy">
              <option value="">Choose the correct packet</option>
              <option v-for="(label, channel) in labels" :key="channel" :value="channel">{{ label }}</option>
            </select>
          </label>
          <button class="btn btn-primary btn-sm" type="submit" :disabled="busy || !selections[item.id]">{{ busy ? 'Sending…' : 'Send enrollment packet' }}</button>
        </form>
      </template>
    </article>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import api from '../../services/api';
const props = defineProps({ clientId: {type: [String,Number], required:true} });
const items = ref([]), busy = ref(false), message = ref(''), error = ref('');
const selections = reactive({});
const labels = { counseling:'Counseling', tutoring:'Tutoring only', bridge:'Therapy + Tutoring', evaluation:'Testing / evaluation' };
watch(() => props.clientId, async (clientId, _, onCleanup) => {
  let cancelled = false;
  onCleanup(() => { cancelled = true; });
  items.value = [];
  try {
    const { data } = await api.get(`/contact-referrals/clients/${clientId}/incoming`, { skipGlobalLoading:true });
    if (!cancelled) items.value = data.items || [];
  } catch { /* Only authorized intake staff receive incoming referral data. */ }
}, { immediate:true });
async function send(item) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    const {data} = await api.post(`/contact-referrals/clients/${props.clientId}/incoming/${item.id}/packet`, { channel: selections[item.id] }, { skipGlobalLoading:true });
    item.packetChannel = data.channel;
    message.value = data.deliveryState === 'sent' ? 'The family was emailed a link to the portal.' : 'The packet is available in the family portal. Check the email delivery receipt in Communications.';
  } catch (err) { error.value = err.response?.data?.error?.message || 'The packet could not be sent.'; }
  finally { busy.value = false; }
}
</script>

<style scoped>
.incoming-contact-referrals { margin: 16px 0; }
.incoming-contact-referrals form { display: flex; align-items: end; flex-wrap: wrap; gap: 12px; }
.incoming-contact-referrals label { display: grid; gap: 5px; }
</style>
