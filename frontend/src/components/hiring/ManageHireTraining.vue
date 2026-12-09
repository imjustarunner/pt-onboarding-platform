<template>
  <details @toggle="openCatalog">
    <summary>Manage this person’s onboarding training</summary>
    <p v-if="error" role="alert">{{ error }}</p><p v-if="feedback" role="status">{{ feedback }}</p>
    <p v-if="loading">Loading available courses…</p>
    <button v-if="catalogFailed" type="button" @click="loadCatalog">Retry loading courses</button>
    <form @submit.prevent="update('add')">
      <label>Course to add <select v-model="moduleId" :disabled="busy || loading">
        <option value="">Choose a course</option>
        <option v-for="course in available" :key="course.id" :value="course.id">{{ course.title }}</option>
      </select></label>
      <button :disabled="!moduleId || busy">Add course</button>
    </form>
    <form v-if="assigned.length" @submit.prevent="update('remove')">
      <label>Assigned course to remove <select v-model="taskId" :disabled="busy">
        <option value="">Choose an assignment</option>
        <option v-for="task in assigned" :key="task.id" :value="task.id">{{ task.title }} · {{ task.status }}</option>
      </select></label>
      <label>Reason <input v-model.trim="reason" maxlength="1000" required /></label>
      <button :disabled="!taskId || reason.length < 3 || busy">Remove from checklist</button>
    </form>
  </details>
</template>
<script setup>
import { computed, ref } from 'vue';
import api from '../../services/api';
const props = defineProps({ userId: Number, agencyId: Number, tasks: Array });
const emit = defineEmits(['changed']);
const courses = ref(null), moduleId = ref(''), taskId = ref(''), reason = ref('');
const loading = ref(false), busy = ref(false), error = ref(''), feedback = ref(''), catalogFailed = ref(false);
const assigned = computed(() => (props.tasks || []).filter(t => t.moduleId));
const available = computed(() => (courses.value || []).filter(course => !assigned.value.some(t => Number(t.moduleId) === Number(course.id))));
function openCatalog(event) { if (event.target.open && !courses.value && !loading.value) loadCatalog(); }
async function loadCatalog() {
  loading.value = true; catalogFailed.value = false; error.value = '';
  try {
    const { data } = await api.get('/hiring/onboarding-workbench', { params: { agencyId: props.agencyId }, skipGlobalLoading: true });
    const { items, reviewRequired } = data.training;
    courses.value = items.filter(c => c.kind === 'module' && c.publish_status === 'published' && (!reviewRequired || c.ready));
  } catch { catalogFailed.value = true; error.value = 'Available courses could not be loaded.'; }
  finally { loading.value = false; }
}
async function update(action) {
  if (busy.value) return;
  busy.value = true; error.value = ''; feedback.value = '';
  const url = '/hiring/candidates/' + props.userId + '/onboarding-training';
  const options = { params: { agencyId: props.agencyId }, skipGlobalLoading: true };
  try {
    if (action === 'add') await api.post(url, { moduleId: moduleId.value }, options);
    else await api.delete(url + '/' + taskId.value, { ...options, data: { reason: reason.value } });
    emit('changed');
    feedback.value = action === 'add' ? 'Course assigned.' : 'Course removed. Its history is retained.';
    moduleId.value = ''; taskId.value = ''; reason.value = '';
  } catch (e) { error.value = e.response?.data?.error?.message || 'The assignment could not be updated.'; }
  finally { busy.value = false; }
}
</script>
<style scoped>
details { margin: 1rem 0; } summary { cursor: pointer; } form { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin: 1rem 0; } label { display: grid; gap: .25rem; } select { max-width: 100%; }
</style>
