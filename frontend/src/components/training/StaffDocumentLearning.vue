<template>
  <section v-if="visibleCourses.length || error || availableOnly" class="staff-guide-learning">
    <h3>{{ availableOnly ? 'Assign a training course' : `Guide training · ${agencyName || 'This company'}` }}</h3>
    <p v-if="loading && availableOnly" role="status">Loading courses…</p>
    <p v-else-if="availableOnly && !error && !visibleCourses.length">No published courses are available to assign.</p>
    <p v-if="error" role="alert">{{ error }} <button @click="load">Retry</button></p>
    <template v-if="visibleCourses.length">
      <label v-if="state.courses.some(c => c.key === 'school-practice-guide')"><input v-model="expectedSchoolWork" type="checkbox" :disabled="busy || readonly || !state.canAssign" /> Expected to work in schools</label>
      <p v-if="!availableOnly">Required guide modules appear in the employee’s onboarding. Assign paid refreshers below; optional on-demand review is on the employee’s own time.</p>
      <button v-if="state.courses.some(c => c.key === 'school-practice-guide') && !readonly && state.canAssign && expectedSchoolWork !== state.expectedSchoolWork" :disabled="busy" @click="savePreference">Save school-work setting</button>
      <article v-for="course in visibleCourses" :key="course.key"><strong>{{ course.title }}</strong><p>{{ ['ready', 'beta'].includes(course.status) ? 'Ready to assign · Paid active training time' : course.status === 'unpublished' ? 'Publish the company guide first.' : 'Review the quiz for the current edition before assigning.' }}</p><p v-for="record in course.enrollments.filter(r => r.purpose !== 'practice')" :key="record.id">{{ record.purpose === 'onboarding' ? 'Onboarding' : 'Assigned refresher' }} · {{ record.status === 'completed' ? 'Completed' : 'In progress' }}</p><button v-if="!readonly && state.canAssign && ['ONBOARDING', 'ACTIVE_EMPLOYEE'].includes(state.learnerStatus)" :disabled="busy || !['ready', 'beta'].includes(course.status) || course.enrollments.some(r => r.purpose === 'assigned' && r.status === 'in_progress')" @click="assign(course)">{{ availableOnly ? 'Assign course' : 'Assign paid refresher' }}</button></article>
      <p v-if="notice" role="status">{{ notice }}</p>
    </template>
  </section>
</template>
<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import api from '../../services/api';
const props = defineProps({ agencyId: { type: [Number, String], required: true }, userId: { type: [Number, String], required: true }, agencyName: String, readonly: Boolean, availableOnly: Boolean });
const emit = defineEmits(['assigned']);
const loading = ref(false);
const state = ref({ courses: [] }), error = ref(''), busy = ref(false), expectedSchoolWork = ref(false), notice = ref('');
const visibleCourses = computed(() => props.availableOnly
  ? state.value.courses.filter(course => ['ready', 'beta'].includes(course.status))
  : state.value.courses);
let sequence = 0; const keys = new Map();
async function load() { const current = ++sequence; error.value = ''; loading.value = true; try { const { data } = await api.get(`/provider-update/document-learning/staff/${props.userId}`, { params: { agencyId: props.agencyId }, skipGlobalLoading: true }); if (current === sequence) { state.value = data; expectedSchoolWork.value = data.expectedSchoolWork; } } catch(e) { if (current === sequence && (props.availableOnly || e.response?.status !== 403)) error.value = e.response?.data?.error?.message || 'Guide training could not be loaded.'; } finally { if (current === sequence) loading.value = false; } }
async function savePreference() { busy.value = true; error.value = ''; try { await api.put(`/provider-update/document-learning/staff/${props.userId}/preference`, { agencyId: props.agencyId, expectedSchoolWork: expectedSchoolWork.value }); await load(); notice.value = 'School-work setting saved.'; } catch(e) { error.value = e.response?.data?.error?.message || 'The setting could not be saved.'; } finally { busy.value = false; } }
async function assign(course) { busy.value = true; error.value = ''; if (!keys.has(course.key)) keys.set(course.key, crypto.randomUUID()); try { await api.post(`/provider-update/document-learning/staff/${props.userId}/${course.key}/assign`, { agencyId: props.agencyId, expectedVersionId: course.version.id, expectedBetaRevision: course.betaRevision, expectedCourseRevision: course.courseRevision, requestKey: keys.get(course.key) }); keys.delete(course.key); emit('assigned'); await load(); notice.value = 'Paid training assigned. It is now available in the employee’s training area.'; } catch(e) { error.value = e.response?.data?.error?.message || 'Training could not be assigned.'; } finally { busy.value = false; } }
watch(() => [props.agencyId, props.userId], () => { state.value = { courses: [] }; keys.clear(); load(); }, { immediate: true });
onBeforeUnmount(() => { sequence++; });
</script>
<style scoped>
.staff-guide-learning{background:#f2f6ec;border:1px solid #d7e2cf;border-radius:12px;padding:24px;margin:20px 0;color:#294432}.staff-guide-learning p{font-size:13px;line-height:1.8}.staff-guide-learning article{padding:18px 0;border-top:1px solid #d5dfcd;margin-top:18px}.staff-guide-learning button{padding:10px 14px;border:1px solid #b9cdb3;border-radius:6px;background:white;color:#285133;cursor:pointer}.staff-guide-learning button:disabled{opacity:.5}.staff-guide-learning label{display:flex;gap:10px;align-items:center;font-size:14px}.staff-guide-learning [role=alert]{color:#943a2c}
</style>
