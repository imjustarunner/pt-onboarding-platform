<template>
  <section v-if="availableOnly || courses.length || history.length || error" class="staff-guide-learning">
    <h3>{{ availableOnly ? (learnerName ? `Training record for ${learnerName}` : 'Training record') : `Guide training · ${agencyName || 'This company'}` }}</h3>
    <p v-if="loading" role="status">Loading training…</p>
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="load">Retry</button></p>

    <label v-if="state.courses.some(course => course.key === 'school-practice-guide')">
      <input v-model="expectedSchoolWork" type="checkbox" :disabled="busy || readonly || !state.canAssign" />
      Expected to work in schools
    </label>
    <button v-if="state.courses.some(course => course.key === 'school-practice-guide') && canManage && expectedSchoolWork !== state.expectedSchoolWork" type="button" :disabled="!!busy" @click="savePreference">Save school-work setting</button>

    <section v-if="availableOnly || assigned.length">
      <h4>Assigned training <span class="count">{{ assigned.length }}</span></h4>
      <p v-if="!loading && !assigned.length">No current training assignments.</p>
      <ul v-else class="records">
        <li v-for="record in assigned" :key="record.id">
          <div>
            <strong>{{ titleFor(record) }}</strong>
            <p>{{ record.learningStatus === 'not_started' ? 'Assigned · Not started' : 'In progress' }} · {{ record.purpose === 'onboarding' ? 'Onboarding' : 'Supervisor or admin assignment' }}</p>
            <p v-if="record.started_at">{{ record.purpose === 'onboarding' ? 'Started' : 'Assigned' }} {{ formatAuditTimestamp(record.started_at, { dateOnly: true }) }}</p>
            <p>{{ timing(record) }}<template v-if="record.readingsTotal"> · {{ record.readingsDone }} of {{ record.readingsTotal }} readings</template></p>
            <p v-if="record.unsubmittedSeconds > 0">Recorded time awaiting submission</p>
            <p v-if="record.emailStatus">{{ emailStatusLabel(record.emailStatus) }}</p>
            <p v-if="recordFeedback.id === record.id" :role="recordFeedback.error ? 'alert' : 'status'">{{ recordFeedback.message }}</p>
          </div>
          <div v-if="canManage && record.purpose === 'assigned'" class="record-actions">
            <template v-if="confirmId === record.id">
              <button type="button" :disabled="!!busy" @click="unassign(record)">Confirm unassign</button>
              <button type="button" :disabled="!!busy" @click="confirmId = null">Keep assignment</button>
            </template>
            <button v-else type="button" :disabled="!!busy" @click="confirmId = record.id">Unassign</button>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="availableOnly || historical.length">
      <h4>Training history <span class="count">{{ historical.length }}</span></h4>
      <p v-if="!loading && !historical.length">No completed or withdrawn courses yet.</p>
      <ul v-else class="records">
        <li v-for="record in historical" :key="record.id">
          <div>
            <strong>{{ titleFor(record) }}</strong>
            <p>{{ record.unassigned_at ? 'Unassigned' : 'Completed' }} · {{ record.purpose === 'practice' ? 'On-Demand' : record.purpose === 'onboarding' ? 'Onboarding' : 'Assigned training' }}</p>
            <p v-if="record.unassigned_at || record.completed_at">{{ formatAuditTimestamp(record.unassigned_at || record.completed_at, { dateOnly: true }) }}</p>
            <p>{{ timing(record) }}</p>
          </div>
        </li>
      </ul>
    </section>

    <section>
      <h4>Assign a course</h4>
      <p>Assigned courses appear under My Training. The app tracks active training time for pay.</p>
      <input v-if="availableOnly" v-model="search" type="search" aria-label="Find a course to assign" placeholder="Find a course to assign…" />
      <p v-if="!loading && !error && !courses.length">No courses are available to assign.</p>
      <p v-else-if="!visibleCourses.length">No courses match your search.</p>
      <article v-for="course in visibleCourses" :key="course.key">
        <strong>{{ course.title }}</strong>
        <p v-if="assignedKeys.has(course.key)">Already assigned</p>
        <p v-else-if="!isReady(course)">{{ course.status === 'unpublished' ? 'Publish the company guide first.' : 'Review the current edition before assigning.' }}</p>
        <button v-if="canManage && ['ONBOARDING', 'ACTIVE_EMPLOYEE'].includes(state.learnerStatus) && !assignedKeys.has(course.key)"
          type="button" :disabled="!!busy || !isReady(course)" @click="assign(course)">
          {{ busy === course.key ? 'Assigning…' : availableOnly ? 'Assign course' : 'Assign paid refresher' }}
        </button>
        <p v-if="courseFeedback.key === course.key" :role="courseFeedback.error ? 'alert' : 'status'">{{ courseFeedback.message }}</p>
      </article>
    </section>
  </section>
</template>

<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import api from '../../services/api';
import { formatAuditTimestamp } from '../../utils/formatDate';

const props = defineProps({
  agencyId: { type: [Number, String], required: true },
  userId: { type: [Number, String], required: true },
  agencyName: String,
  learnerName: String,
  readonly: Boolean,
  availableOnly: Boolean
});
const emit = defineEmits(['assigned']);
const state = ref({ courses: [] });
const loading = ref(false);
const error = ref('');
const busy = ref('');
const search = ref('');
const expectedSchoolWork = ref(false);
const confirmId = ref(null);
const courseFeedback = ref({});
const recordFeedback = ref({});
const requestKeys = new Map();
let sequence = 0;

const staffPath = computed(() => `/provider-update/document-learning/staff/${props.userId}`);
const canManage = computed(() => !props.readonly && state.value.canAssign);
const isReady = course => ['ready', 'beta'].includes(course.status) && course.assignableToLearner !== false;
const courses = computed(() => state.value.courses.filter(course =>
  course.assignableToLearner !== false && (!props.availableOnly || isReady(course))));
const visibleCourses = computed(() => courses.value.filter(course =>
  course.title.toLowerCase().includes(search.value.trim().toLowerCase())));
const history = computed(() => state.value.history ?? state.value.courses.flatMap(course =>
  (course.enrollments || []).map(record => ({ ...record, document_key: course.key, title: course.title }))));
const assigned = computed(() => history.value.filter(record =>
  !record.unassigned_at && record.status !== 'completed' && record.purpose !== 'practice'));
const assignedKeys = computed(() => new Set(assigned.value.filter(record => record.purpose === 'assigned').map(record => record.document_key)));
const historical = computed(() => history.value.filter(record => record.unassigned_at || record.status === 'completed'));

function titleFor(record) {
  return record.title || state.value.courses.find(course => course.key === record.document_key)?.title || 'Training course';
}
function timing(record) {
  if (record.recordedSeconds == null) {
    if (record.purpose === 'onboarding') return 'Course time is included in the onboarding total';
    if (record.purpose === 'practice') return 'On-Demand time is not tracked';
    return 'No active time recorded';
  }
  const seconds = Math.floor(record.recordedSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const duration = [hours && `${hours} hr`, minutes && `${minutes} min`, seconds % 60 && `${seconds % 60} sec`].filter(Boolean);
  return `${duration.join(' ') || '0 min'} recorded`;
}
function emailStatusLabel(status) {
  return ({ queued: 'Email queued', sending: 'Email processing', sent: 'Email sent', pending: 'Email awaiting delivery', failed: 'Email could not be sent', cancelled: 'Email cancelled' })[status] || '';
}

async function load() {
  const current = ++sequence;
  error.value = '';
  loading.value = true;
  try {
    const { data } = await api.get(staffPath.value, { params: { agencyId: props.agencyId }, skipGlobalLoading: true });
    if (current === sequence) {
      state.value = data;
      expectedSchoolWork.value = data.expectedSchoolWork;
    }
  } catch (failure) {
    if (current === sequence && (props.availableOnly || failure.response?.status !== 403)) {
      error.value = failure.response?.data?.error?.message || 'Training could not be loaded.';
    }
  } finally {
    if (current === sequence) loading.value = false;
  }
}

async function savePreference() {
  busy.value = 'school';
  try {
    await api.put(`${staffPath.value}/preference`, { agencyId: props.agencyId, expectedSchoolWork: expectedSchoolWork.value });
    await load();
  } catch (failure) {
    error.value = failure.response?.data?.error?.message || 'The school-work setting could not be saved.';
  } finally {
    busy.value = '';
  }
}

async function assign(course) {
  busy.value = course.key;
  courseFeedback.value = {};
  if (!requestKeys.has(course.key)) requestKeys.set(course.key, crypto.randomUUID());
  try {
    const { data } = await api.post(`${staffPath.value}/${encodeURIComponent(course.key)}/assign`, {
      agencyId: props.agencyId,
      expectedVersionId: course.version.id,
      expectedBetaRevision: course.betaRevision,
      expectedCourseRevision: course.courseRevision,
      requestKey: requestKeys.get(course.key)
    });
    requestKeys.delete(course.key);
    courseFeedback.value = {
      key: course.key,
      message: data.alreadyAssigned ? `${course.title} is already assigned.` : `${course.title} is assigned and available in My Training.`
    };
    emit('assigned');
    await load();
  } catch (failure) {
    courseFeedback.value = { key: course.key, error: true, message: failure.response?.data?.error?.message || 'Training could not be assigned.' };
  } finally {
    busy.value = '';
  }
}

async function unassign(record) {
  busy.value = `unassign-${record.id}`;
  recordFeedback.value = {};
  try {
    await api.delete(`${staffPath.value}/assignments/${record.id}`, { params: { agencyId: props.agencyId } });
    confirmId.value = null;
    courseFeedback.value = { key: record.document_key, message: `${titleFor(record)} was unassigned.` };
    await load();
  } catch (failure) {
    recordFeedback.value = { id: record.id, error: true, message: failure.response?.data?.error?.message || 'Training could not be unassigned.' };
  } finally {
    busy.value = '';
  }
}

watch(() => [props.agencyId, props.userId], () => {
  state.value = { courses: [] };
  requestKeys.clear();
  courseFeedback.value = {};
  recordFeedback.value = {};
  confirmId.value = null;
  load();
}, { immediate: true });
onBeforeUnmount(() => { sequence++; });
</script>

<style scoped>
.staff-guide-learning{background:var(--surface, #f2f6ec);border:1px solid #d7e2cf;border-radius:12px;padding:20px;margin:16px 0;color:var(--text-primary, #294432)}
.staff-guide-learning h4{display:flex;align-items:center;gap:8px;margin:18px 0 8px}.staff-guide-learning p{font-size:13px;margin:5px 0}.staff-guide-learning article{padding:12px 0;border-bottom:1px solid #d5dfcd}
.staff-guide-learning button,.staff-guide-learning input[type=search]{padding:9px 12px;border:1px solid #b9cdb3;border-radius:6px;background:white;color:#285133}.staff-guide-learning button{margin-top:6px;cursor:pointer}.staff-guide-learning button:disabled{opacity:.5}
.staff-guide-learning label{display:flex;gap:10px;align-items:center;font-size:14px}.staff-guide-learning [role=alert]{color:#943a2c}.count{border:1px solid #b9cdb3;border-radius:999px;padding:0 8px;font-size:12px}
.records{list-style:none;padding:0;margin:0}.records li{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 0;border-bottom:1px solid #d5dfcd}.record-actions{display:flex;flex-wrap:wrap;gap:8px}
</style>
