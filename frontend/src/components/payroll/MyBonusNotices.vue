<template>
  <section v-if="notices.length || error" class="bonus-notices" aria-label="Your bonuses">
    <h3>Your bonuses</h3>
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="load">Retry</button></p>
    <article v-for="notice in notices" :key="notice.id" :id="`bonus-${notice.id}`" :class="{ selected: Number(route.query.bonusId) === Number(notice.id) }">
      <strong>{{ Number(notice.amount) < 0 ? 'Updated bonus total' : 'Appreciation bonus' }} · {{ currency(Number(notice.amount) < 0 ? notice.total_amount : notice.amount) }}</strong>
      <div>From {{ notice.awarded_by }}</div>
      <p>{{ notice.reason }}</p>
      <small>Applied to {{ date(notice.period_start) }} – {{ date(notice.period_end) }}</small>
    </article>
  </section>
</template>
<script setup>
import { ref, watch, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import api from '../../services/api';
const props = defineProps({ agencyId: [Number, String], refreshKey: [Number, String] });
const route = useRoute();
const notices = ref([]);
const error = ref('');
let requestVersion = 0;
const currency = value => Number(value || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const date = value => new Date(`${String(value || '').slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC' });
async function load() {
  const version = ++requestVersion;
  notices.value = [];
  error.value = '';
  if (!props.agencyId) return;
  try {
    const response = await api.get('/payroll/me/bonus-notices', { params: { agencyId: props.agencyId } });
    if (version !== requestVersion) return;
    notices.value = response.data || [];
    await nextTick();
    if (route.query.bonusId) document.getElementById(`bonus-${Number(route.query.bonusId)}`)?.scrollIntoView({ block: 'center' });
  } catch {
    if (version === requestVersion) error.value = 'Your bonus notices could not be loaded.';
  }
}
watch(() => [props.agencyId, props.refreshKey], load, { immediate: true });
</script>
<style scoped>
.bonus-notices { margin:16px 0; }
.bonus-notices article { padding:16px; margin:10px 0; border:1px solid var(--border,#d5ddd7); border-radius:8px; }
.bonus-notices article.selected { border-color:var(--primary,#214d36); }
.bonus-notices p { white-space:pre-line; margin:10px 0; }
</style>
