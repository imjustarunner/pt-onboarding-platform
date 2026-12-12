<template>
  <section aria-label="AuricWell claims">
    <h4>AuricWell claims</h4>
    <p v-if="loading" role="status">Loading claims…</p>
    <p v-else-if="error" role="status">{{ error }} <button type="button" @click="load">Retry</button></p>
    <p v-else-if="!claims.length">No AuricWell claim has been created for this client.</p>
    <div v-else><section v-for="group in claimGroups" :key="group.label" :aria-label="group.label">
      <h5>{{ group.label }}</h5>
      <ul><li v-for="claim in group.rows" :key="claim.id">
      {{ claim.dateOfService?.slice(0,10) || 'Service date unavailable' }} · {{ claim.number || 'Claim #' + claim.id }} · {{ claim.status?.replaceAll('_',' ') || 'Status unavailable' }}
    </li></ul></section></div>
    <section v-if="!loading && !error" aria-label="Visits without a claim">
      <h4>Visits without a claim</h4>
      <p v-if="!visits.length">No unmatched completed visits.</p>
      <ul v-else><li v-for="visit in visits" :key="visit.sessionId">
        {{ visit.dateOfService || 'Date unavailable' }} · {{ visit.serviceCode || 'Code unrecorded' }} · Visit #{{ visit.sessionId }}
        <button type="button" :disabled="checks[visit.sessionId]?.loading" @click="checkVisit(visit.sessionId)">Check billing readiness</button>
        <span role="status">{{ checks[visit.sessionId]?.message }}</span>
      </li></ul>
    </section>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api.js';
const props = defineProps({ agencyId:[Number,String], clientId:[Number,String] });
const loading = ref(false), error = ref(''), claims = ref([]), visits = ref([]), checks = ref({});
const claimGroups = computed(() => {
  const groups = new Map();
  for (const claim of claims.value) {
    const label = claim.status === 'draft' ? 'Draft claims' : ['ready','ready_to_submit'].includes(claim.status) ? 'Ready claims' : 'Other claims';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(claim);
  }
  return [...groups].map(([label, rows]) => ({label, rows}));
});
let sequence = 0;
async function load() {
  const own = ++sequence;
  claims.value = []; visits.value = []; checks.value = {}; error.value = ''; loading.value = false;
  if (!Number(props.clientId) || !Number(props.agencyId)) return;
  loading.value = true;
  try {
    const {data} = await api.get('/medical-billing/claims', {params:{view:'chart', agencyId:props.agencyId, clientId:props.clientId}, skipGlobalLoading:true});
    if (own !== sequence) return;
    if (!Array.isArray(data?.claims)) throw Error('Missing claim list');
    claims.value = data.claims;
    visits.value = data.visitsWithoutClaim || [];
  } catch (e) {
    if (own === sequence) error.value = e.response?.status === 403 ? 'Claims require financial access.' : 'Claims could not be loaded.';
  } finally {
    if (own === sequence) loading.value = false;
  }
}
async function checkVisit(sessionId) {
  const own = sequence;
  checks.value[sessionId] = {loading:true,message:'Checking…'};
  try {
    const {data} = await api.get(`/medical-billing/sessions/${sessionId}/claim-readiness`,{params:{agencyId:props.agencyId,clientId:props.clientId},skipGlobalLoading:true});
    if (own === sequence) checks.value[sessionId] = {message:data.readiness?.ready ? 'Ready for billing review.' : data.readiness?.blockers?.join(' · ') || 'Requires billing review.'};
  } catch (error) {
    if (own === sequence) checks.value[sessionId] = {message:error.response?.data?.error?.message || 'Readiness unavailable. Try again.'};
  }
}
watch(() => [props.agencyId,props.clientId], load, {immediate:true});
onBeforeUnmount(() => sequence++);
</script>
