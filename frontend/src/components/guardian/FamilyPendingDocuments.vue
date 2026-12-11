<template>
  <section v-if="items.length || loading || failed" class="pending-docs">
    <h3>{{ ft('Documents waiting for you') }}</h3>
    <p v-if="loading" role="status">{{ ft('Loading documents…') }}</p>
    <p v-if="failed" role="alert">{{ ft('Your assigned documents could not be loaded.') }}
      <button type="button" @click="load">{{ ft('Retry') }}</button>
    </p>
    <ul v-if="items.length">
      <li v-for="item in items" :key="item.id">
        <span>{{ item.childName }} · {{ ft(item.label) }}</span>
        <router-link v-if="!readOnly" :to="item.sessionUrl">{{ ft('Open') }}</router-link>
      </li>
    </ul>
  </section>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { usePortalCareApi } from '../../composables/usePortalCareApi';
import { useFamilyLocale } from '../../composables/useFamilyLocale';

const props = defineProps({ clientIds: Array, readOnly: Boolean });
const api = usePortalCareApi();
const { ft } = useFamilyLocale();
const scope = computed(() => props.clientIds?.map(Number).filter(id => id > 0).sort((a,b) => a-b).join(','));
const items = ref([]), loading = ref(false), failed = ref(false);
let generation = 0;
async function load() {
  const request = ++generation;
  items.value = [];
  failed.value = false;
  loading.value = false;
  if (scope.value === '') return;
  loading.value = true;
  try {
    const { data } = await api.get('/guardian-portal/family-documents', {skipGlobalLoading:true});
    if (request !== generation) return;
    const all = (data.sessions || []).flatMap(session => session.items || []);
    if (props.clientIds && all.some(item => !item.clientId)) throw new Error('Document scope unavailable');
    const allowed = props.clientIds && new Set(props.clientIds.map(Number));
    items.value = allowed ? all.filter(item => allowed.has(Number(item.clientId))) : all;
  } catch {
    if (request === generation) failed.value = true;
  } finally {
    if (request === generation) loading.value = false;
  }
}
watch(scope, load, {immediate:true});
onBeforeUnmount(() => { generation++; });
</script>
<style scoped>
.pending-docs{margin:10px 0;padding:10px 14px;border-inline-start:3px solid #42856a;background:#f3f8f5}
h3,p{margin:4px 0}ul{list-style:none;padding:0;margin:0}li{display:flex;align-items:center;justify-content:space-between;gap:10px}
a,button{display:inline-flex;align-items:center;min-height:44px}
</style>
