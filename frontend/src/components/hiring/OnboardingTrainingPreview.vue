<template>
  <a v-if="moduleId" :href="moduleUrl(moduleId)" target="_blank" rel="noopener">Preview lesson ↗</a>
  <details v-else-if="trackId" @toggle="$event.target.open && loadTrack()">
    <summary>Preview training collection</summary>
    <p v-if="loading" role="status">Loading lessons…</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="loadTrack">Retry</button></p>
    <ul v-else-if="lessons?.length">
      <li v-for="lesson in lessons" :key="lesson.id">
        <a :href="moduleUrl(lesson.id)" target="_blank" rel="noopener">{{ lesson.title }} ↗</a>
      </li>
    </ul>
    <p v-else-if="lessons">This training collection has no lessons.</p>
  </details>
  <details v-else-if="guideKey" @toggle="$event.target.open && loadGuide()">
    <summary>Read guide</summary>
    <p v-if="loading" role="status">Loading guide…</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="loadGuide">Retry</button></p>
    <Book v-else-if="book" neutral :handbook="book" :analytics="{ enabled: false }" />
  </details>
</template>

<script setup>
import { defineAsyncComponent, ref } from 'vue';
import api from '../../services/api';
const Book = defineAsyncComponent(() => import('../handbook/WorkplaceHandbookBook.vue'));
const props = defineProps({ agencyId: [Number, String], slug: String, moduleId: [Number, String], trackId: [Number, String], guideKey: String });
const lessons = ref(null), book = ref(null), loading = ref(false), error = ref('');
const moduleUrl = id => `${props.slug ? '/' + encodeURIComponent(props.slug) : ''}/module/${Number(id)}?preview=1`;
async function loadTrack() {
  if (loading.value || lessons.value) return;
  loading.value = true; error.value = '';
  try {
    const { data } = await api.get(`/tracks/${Number(props.trackId)}/modules`, { params: { agencyId: props.agencyId } });
    lessons.value = Array.isArray(data) ? data.filter(item => item.agency_id == null || Number(item.agency_id) === Number(props.agencyId)) : [];
  } catch { error.value = 'Could not open the training collection.'; }
  finally { loading.value = false; }
}
async function loadGuide() {
  if (loading.value || book.value) return;
  loading.value = true; error.value = '';
  try {
    const { data } = await api.get(`/provider-update/document-learning/courses/${encodeURIComponent(props.guideKey)}/read`, { params: { agencyId: props.agencyId } });
    book.value = data.book;
  } catch { error.value = 'Could not open this guide. Check that an edition is available in the company library.'; }
  finally { loading.value = false; }
}
</script>

<style scoped>
a,summary{color:#195443}summary{cursor:pointer}details{margin-top:6px}li{padding:5px 0}
</style>
