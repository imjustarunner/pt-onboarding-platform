<template>
  <section v-if="items.length || showEmpty" class="family-referrals" aria-labelledby="family-referrals-title">
    <h2 id="family-referrals-title">Referrals</h2>
    <p v-if="loading" role="status">Opening your referrals…</p>
    <p v-else-if="!items.length && !error">You have no referral requests.</p>
    <article v-for="item in items" :key="item.id">
      <h3>{{ item.destinationName }} · {{ item.service }}</h3>
      <p>{{ item.providerName }} · {{ item.sourceName }} · {{ item.clientName }}</p>
      <p>{{ item.reason }}</p>
      <details :open="item.status === 'pending'">
        <summary>Referral permission terms</summary>
        <p>{{ item.terms }}</p>
        <p>{{ item.contactName }} · {{ item.email }}<template v-if="item.phone"> · {{ item.phone }}</template></p>
        <p v-if="item.status === 'pending'">Review by {{ item.expiresOn }}.</p>
        <p v-else> {{ statuses[item.status] || item.status }}<template v-if="item.acceptedAt"> · accepted {{ day(item.acceptedAt) }}</template><template v-if="item.revokedAt"> · revoked {{ day(item.revokedAt) }}</template></p>
      </details>
      <template v-if="item.status === 'pending'">
        <label class="referral-authority"><input v-model="confirmed[item.id]" type="checkbox" :disabled="busy"> I am the client or their authorized guardian and accept these terms.</label>
        <button type="button" class="btn btn-primary" :disabled="busy || !confirmed[item.id]" @click="respond(item, 'accept')">Accept referral</button>
        <button type="button" class="btn btn-secondary" :disabled="busy" @click="respond(item, 'decline')">Decline</button>
      </template>
      <template v-if="item.status === 'accepted'">
        <RouterLink v-if="item.packetPath" :to="item.packetPath" class="btn btn-primary">Open {{ labels[item.packetChannel] || 'enrollment' }} forms</RouterLink>
        <button type="button" class="btn btn-secondary" :disabled="busy" @click="respond(item, 'revoke')">Revoke referral permission</button>
      </template>
    </article>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import api from '../../services/api';
defineProps({ showEmpty: Boolean });
const emit = defineEmits(['changed']);
const items = ref([]), busy = ref(false), loading = ref(false), error = ref('');
const confirmed = reactive({});
const labels = { counseling:'counseling', tutoring:'tutoring', bridge:'therapy + tutoring', evaluation:'testing' };
const statuses = { accepted:'Permission active', revoked:'Permission revoked', expired:'Request expired', declined:'Request declined' };
const day = value => new Date(value).toLocaleDateString();
async function load() {
  loading.value = true;
  try {
    const { data } = await api.get('/contact-referrals/mine', {skipGlobalLoading:true});
    items.value = Array.isArray(data.items) ? data.items : [];
  } catch (err) { error.value = err.response?.data?.error?.message || 'Referrals could not be loaded.'; }
  finally { loading.value = false; }
}
async function respond(item, decision) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await api.post(`/contact-referrals/mine/${item.id}/decision`, {
      decision, reviewHash:item.reviewHash, authorityConfirmed: confirmed[item.id] === true
    }, {skipGlobalLoading:true});
    await load();
    emit('changed');
  } catch (err) { error.value = err.response?.data?.error?.message || 'The decision could not be saved.'; }
  finally { busy.value = false; }
}
onMounted(load);
</script>

<style scoped>
.family-referrals { margin: 0 0 18px; }
.family-referrals article { border: 1px solid #cad9e1; border-radius: 12px; padding: 16px; margin: 12px 0; }
.family-referrals summary { cursor: pointer; }
.family-referrals .referral-authority { display: flex; align-items: start; gap: 8px; margin: 12px 0; }
.family-referrals .btn { margin: 8px 8px 0 0; }
</style>
