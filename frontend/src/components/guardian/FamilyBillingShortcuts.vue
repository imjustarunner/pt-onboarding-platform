<template>
  <section v-if="extraProfiles.length || eligibleAgencies.length || errors.length" class="billing-shortcuts" :aria-label="ft('Family billing')">
    <button v-for="profile in extraProfiles" :key="profile.agencyId + ':' + profile.clientId" type="button" @click="$emit('billing-profile', profile)">
      {{ profile.clientName }} · {{ ft('Billing & insurance') }} · {{ profile.agencyName }}
    </button>
    <button v-for="agency in eligibleAgencies" :key="agency.id" type="button" @click="$emit('card-setup', agency.id)">
      {{ ft('Add payment method') }}<template v-if="agencies.length > 1"> · {{ agency.name }}</template>
    </button>
    <p v-if="errors.length" role="status">{{ ft('Some billing profiles could not be loaded.') }}
      <button type="button" @click="load">{{ ft('Retry') }}</button>
    </p>
  </section>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';
import { useFamilyLocale } from '../../composables/useFamilyLocale';
const props = defineProps({ agencies:Array, profiles:Array, guardianUserId:[Number,String] });
defineEmits(['card-setup','billing-profile']);
const { ft } = useFamilyLocale();
const rows = ref([]), errors = ref([]);
const eligibleAgencies = computed(() => props.agencies.filter(agency =>
  rows.value.some(row => row.agencyId === agency.id && row.canSaveCard)));
const extraProfiles = computed(() => rows.value.filter(row => !props.profiles.some(profile =>
  Number(profile.client_id) === Number(row.clientId) && (profile.care_contexts?.length ? profile.care_contexts : [profile])
    .some(context => Number(context.agency_id) === Number(row.agencyId)))));
const scope = computed(() => JSON.stringify([props.guardianUserId, props.agencies.map(a => a.id),props.profiles]));
let generation = 0;
async function load() {
  const request = ++generation;
  rows.value = [];
  errors.value = [];
  if (!props.guardianUserId) return;
  await Promise.all(props.agencies.map(async agency => {
    try {
      const { data } = await api.get('/guardian-billing/profiles', {params:{agencyId:agency.id},skipGlobalLoading:true});
      if (request === generation) rows.value.push(...data.profiles.map(profile => ({...profile,agencyId:agency.id,agencyName:agency.name})));
    } catch (error) {
      if (request === generation && error.response?.status !== 403) errors.value.push(agency.id);
    }
  }));
}
watch(scope, load, {immediate:true});
onBeforeUnmount(() => { generation++; });
</script>
<style scoped>
.billing-shortcuts{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.billing-shortcuts button{min-height:44px;padding:6px 12px;background:white;color:#16457c;border:1px solid #b5c9dc;border-radius:7px;font:600 14px system-ui;cursor:pointer}
</style>
