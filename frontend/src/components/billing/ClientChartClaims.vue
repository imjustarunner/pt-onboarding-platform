<template>
  <section aria-label="AuricWell claims">
    <h4>AuricWell claims</h4>
    <p v-if="loading" role="status">Loading claims…</p>
    <p v-else-if="error" role="status">{{ error }} <button type="button" @click="load">Retry</button></p>
    <p v-else-if="!claims.length">No AuricWell claim has been created for this client.</p>
    <ul v-else><li v-for="claim in claims" :key="claim.id">
      {{ claim.dateOfService?.slice(0,10) || 'Service date unavailable' }} · {{ claim.number || 'Claim #' + claim.id }} · {{ claim.status?.replaceAll('_',' ') || 'Status unavailable' }}
    </li></ul>
  </section>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api.js';
const props = defineProps({ agencyId:[Number,String], clientId:[Number,String] });
const loading = ref(false), error = ref(''), claims = ref([]);
let sequence = 0;
async function load() {
  const own = ++sequence;
  claims.value = []; error.value = ''; loading.value = false;
  if (!Number(props.clientId) || !Number(props.agencyId)) return;
  loading.value = true;
  try {
    const {data} = await api.get('/medical-billing/claims', {params:{view:'chart', agencyId:props.agencyId, clientId:props.clientId}, skipGlobalLoading:true});
    if (own !== sequence) return;
    if (!Array.isArray(data?.claims)) throw Error('Missing claim list');
    claims.value = data.claims;
  } catch (e) {
    if (own === sequence) error.value = e.response?.status === 403 ? 'Claims require financial access.' : 'Claims could not be loaded.';
  } finally {
    if (own === sequence) loading.value = false;
  }
}
watch(() => [props.agencyId,props.clientId], load, {immediate:true});
onBeforeUnmount(() => sequence++);
</script>
