<template>
  <OrganizationLearningScope v-slot="{ dark }" as="main" class="my-learning">
    <LearningLibraryHeader :dark="dark" />
    <div v-show="!guideActive" class="learning-toolbar">
      <nav ref="learningNavigation" class="learning-tabs" aria-label="Your learning sections"><button v-for="item in tabs.filter(t=>t.id!=='onboarding')" :key="item.id" :aria-pressed="activeTab===item.id" @click="activeTab=item.id">{{ item.label }}<span v-if="item.id === 'on-demand' && !loading && !guideLoading" class="learning-tab-count" :aria-label="`${onDemandCount} courses`">{{ onDemandCount }}</span></button></nav>
      <button class="onboarding-link" :aria-pressed="activeTab==='onboarding'" @click="activeTab='onboarding'">My onboarding package <span aria-hidden="true">↗</span></button>
    </div>
    <p v-if="error" class="pl-alert" role="alert">{{ error }} <button @click="load">Retry</button></p>
    <TrainingLearningHome v-if="activeTab !== 'onboarding' && !guideActive" :key="activeTab" :courses="dashboardCourses" :mode="activeTab" :loading="loading || guideLoading" @open="openLearningCourse" @resources="openResources" @browse="browseOnDemand" />
    <OnboardingChecklistView v-if="activeTab === 'onboarding'" />
    <ProviderTransitionLearning v-if="activeTab === 'on-demand' && !guideActive" :initially-open="route.query.guide === 'provider-transition'" />
    <DocumentLearningCatalog ref="guideCatalog" :key="agencyId" :agency-id="agencyId" :player-only="activeTab !== 'onboarding'" :mode="activeTab" @active="guideActive = $event" @loading="guideLoading = $event" @progress="guideProgress = $event" @catalog="guideCourses = $event" />
    <details v-if="activeTab === 'assigned' && !guideActive && assignedFocuses.some(focusHasLessons)" ref="focusDetails" class="focus-detail-panel" :open="focusDetailsOpen" @toggle="focusDetailsOpen = $event.target.open"><summary>Assigned learning paths &amp; step details</summary><TrainingFocusTab v-if="focusDetailsOpen" :key="agencyId" :lesson-focuses="assignedFocuses.filter(focusHasLessons)" /></details>
    <section v-if="activeTab === 'completed' && certificates.length && !guideActive" class="learning-certificates"><h3>Certificates earned</h3><p v-for="certificate in certificates" :key="certificate.id">{{ certificate.module_title || certificate.moduleTitle || certificate.title || certificate.training_focus_name || 'Training certificate' }} · {{ formatDate(certificate.issued_at || certificate.created_at) }}</p></section>
  </OrganizationLearningScope>
</template>
<script setup>
import TrainingLearningHome from '../components/training/TrainingLearningHome.vue';
import OrganizationLearningScope from '../components/training/OrganizationLearningScope.vue';
import LearningLibraryHeader from '../components/library/LearningLibraryHeader.vue';
import OnboardingChecklistView from './OnboardingChecklistView.vue';
import TrainingFocusTab from '../components/dashboard/TrainingFocusTab.vue';
import DocumentLearningCatalog from '../components/training/DocumentLearningCatalog.vue';
import ProviderTransitionLearning from '../components/training/ProviderTransitionLearning.vue';
import { computed, onMounted, ref, watch, onBeforeUnmount, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../services/api';
import { useAgencyStore } from '../store/agency';
import { useAuthStore } from '../store/auth';

const learningNavigation = ref(null);
const guideCatalog = ref(null), guideActive = ref(false), focusDetailsOpen = ref(false), focusDetails = ref(null);
const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const agencyStore = useAgencyStore();
const agencyId = computed(() => {
  const slug = route.params.organizationSlug;
  return [agencyStore.currentAgency, ...(agencyStore.userAgencies || [])].find(a => a && (!slug || [a.slug, a.portal_url].includes(slug)))?.id;
});
const scoped = item => !agencyId.value || !(item.agencyId || item.agency_id) || Number(item.agencyId || item.agency_id) === Number(agencyId.value);
const focusHasLessons = focus => focus.hasLessons ?? Number(focus.modules?.length ?? focus.module_count ?? 0) > 0;

const guideProgress = ref({ total: 0, completed: 0 });
const guideCourses = ref([]), suggestionOffset = ref(0);
const suggestions = computed(() => [
  ...guideCourses.value.filter(c => ['ready', 'beta'].includes(c.status)).map(c => ({ ...c, beta: c.status === 'beta', guide: true })),
  ...allCourses.value.filter(c => c.source !== 'assigned')
].filter(c => `${c.title} ${c.description || ''}`.toLowerCase().includes(searchQuery.value.trim().toLowerCase())));
const featuredSuggestions = computed(() => Array.from({ length: Math.min(3, suggestions.value.length) }, (_, i) => suggestions.value[(suggestionOffset.value + i) % suggestions.value.length]));
function rotateSuggestions(direction) { if (suggestions.value.length) suggestionOffset.value = (suggestionOffset.value + direction * 3 + suggestions.value.length) % suggestions.value.length; }
function previewSuggestion(item) { if (item.guide) { searchQuery.value = item.title; activeTab.value = 'on-demand'; } else openCourse(item); }
const recentCompletions = computed(() => [
  ...guideCourses.value.flatMap(c => (c.enrollments || []).filter(e => e.status === 'completed').map(e => ({ key: `guide-${e.id}`, title: c.title, completedAt: e.completed_at }))),
  ...completedCourses.value
].sort((a, b) => (Date.parse(b.completedAt) || 0) - (Date.parse(a.completedAt) || 0)).slice(0, 3));
const loading = ref(true);
const guideLoading = ref(false);
const error = ref('');
const searchQuery = ref('');
const sectionIds = ['assigned', 'onboarding', 'on-demand', 'completed'];
const activeTab = computed({ get: () => sectionIds.includes(route.query.learning) ? route.query.learning : 'assigned', set: value => router.replace({ query: { ...route.query, learning: value } }) });
const sortBy = ref('recent');
const categoryFilter = ref('');
const typeFilter = ref('');
const modules = ref([]);
const agencyFocuses = ref([]);
const assignedFocuses = ref([]);
const progressRows = ref([]);
const certificates = ref([]);
const trainingTasks = ref([]);

const tabs = [
  { id: 'assigned', label: 'My Training' },
  { id: 'onboarding', label: 'My Onboarding Package' },
  { id: 'on-demand', label: 'On-Demand' },
  { id: 'completed', label: 'Completed' }
];
const sectionTitles = { assigned: 'Your learning, all together.', onboarding: 'My Onboarding Package', 'on-demand': 'Discover your next skill', completed: 'Your learning history' };
const sectionDescriptions = {
  assigned: 'Continue your training or find something new to learn.',
  onboarding: 'Your onboarding checklist, documents and required learning.',
  'on-demand': 'Explore available courses and practice with your company guides.',
  completed: 'Review your completed courses, guide training and certificates.'
};
const visibleCourses = computed(() => filteredSorted(allCourses.value.filter(c => activeTab.value === 'completed' ? c.status === 'completed' : activeTab.value === 'on-demand' && c.source !== 'assigned')));
const rows = (value, key) => Array.isArray(value) ? value : Array.isArray(value?.[key]) ? value[key] : [];
const progressMap = computed(() => {
  const map = new Map();
  for (const p of progressRows.value) {
    map.set(Number(p.module_id), p);
  }
  return map;
});

const dueByModule = computed(() => {
  const map = new Map();
  const now = Date.now();
  for (const t of trainingTasks.value) {
    if (!t.due_date || ['completed', 'overridden'].includes(t.status)) continue;
    const mid = Number(t.reference_id);
    if (!mid) continue;
    const due = new Date(t.due_date).getTime();
    map.set(mid, {
      dueDate: t.due_date,
      isOverdue: due < now,
      taskId: t.id
    });
  }
  return map;
});

function moduleProgress(moduleId) {
  const p = progressMap.value.get(Number(moduleId));
  if (!p) return 0;
  if (p.status === 'completed') return 100;
  const measured = Number(p.progress_percentage ?? p.completion_percentage ?? p.completionPercent);
  return Number.isFinite(measured) ? Math.max(0, Math.min(100, measured)) : 0;
}

function normalizeModule(m, source = 'on_demand') {
  const id = m.module_id || m.id;
  const progress = m.taskStatus === 'completed' ? 100 : moduleProgress(id);
  const due = dueByModule.value.get(Number(id));
  return {
    key: `${source}-m-${id}`,
    type: 'module',
    id,
    title: m.module_title || m.title,
    description: m.module_description || m.description,
    estimatedMinutes: m.estimated_time_minutes,
    progress,
    lessonsTotal: m.contentCount || m.content_count || null,
    lessonsDone: progress === 100 ? (m.contentCount || 1) : progress > 0 ? 1 : 0,
    minutesLeft: m.estimated_time_minutes && progress < 100
      ? Math.max(1, Math.round(m.estimated_time_minutes * (1 - progress / 100)))
      : null,
    source,
    dueDate: due?.dueDate || null,
    isOverdue: !!(due?.isOverdue && progress < 100),
    status: progress >= 100 ? 'completed' : progress > 0 || progressMap.value.get(Number(id))?.status === 'in_progress' ? 'in_progress' : 'not_started',
    completedAt: progressMap.value.get(Number(id))?.completed_at || null
  };
}

function normalizeFocus(f, source = 'agency_focus') {
  const id = f.training_focus_id || f.id || f.track_id;
  const modulesIn = f.modules || [];
  const done = modulesIn.filter((mod) => moduleProgress(mod.id || mod.module_id) >= 100).length;
  const total = modulesIn.length || f.module_count || 0;
  const progress = (f.progress_percentage ?? f.completionPercent) != null
    ? Number(f.progress_percentage ?? f.completionPercent)
    : (total ? Math.round((done / total) * 100) : 0);
  const dueDates = modulesIn
    .map((mod) => dueByModule.value.get(Number(mod.id || mod.module_id)))
    .filter((d) => d?.isOverdue);
  return {
    key: `${source}-f-${id}`,
    type: 'focus',
    id,
    title: f.training_focus_name || f.name || f.title,
    description: f.training_focus_description || f.description,
    progress,
    lessonsTotal: total,
    lessonsDone: done,
    modules: modulesIn,
    source,
    dueDate: dueDates[0]?.dueDate || null,
    isOverdue: dueDates.length > 0 && progress < 100,
    status: progress >= 100 ? 'completed' : progress > 0 ? 'in_progress' : 'not_started',
    completedAt: f.completed_at || f.completedAt || null,
    estimatedMinutes: modulesIn.reduce((s, m) => s + (Number(m.estimated_time_minutes) || 0), 0) || null
  };
}

const allCourses = computed(() => {
  const list = [];
  for (const focus of assignedFocuses.value) {
    const course = normalizeFocus(focus, 'assigned');
    if (focusHasLessons(focus)) list.push(course);
    else if (course.status === 'completed') list.push({ ...course, historyOnly: true });
  }
  const pathModuleIds = new Set(assignedFocuses.value.flatMap(f => (f.modules || []).map(m => Number(m.id || m.module_id))));
  for (const t of trainingTasks.value.filter(t => t.reference_id && !pathModuleIds.has(Number(t.reference_id)) && (!t.reference_type || t.reference_type === 'module'))) list.push(normalizeModule({ id: t.reference_id, title: t.title, description: t.description, taskStatus: t.status }, 'assigned'));
  for (const f of agencyFocuses.value.filter(focusHasLessons)) list.push(normalizeFocus(f, 'agency_focus'));
  for (const m of modules.value.filter(module => (module.contentCount ?? module.content_count) !== 0)) list.push(normalizeModule(m));
  const seen = new Set();
  return list.filter((c) => {
    const k = `${c.type}-${c.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
});

const completedCourses = computed(() => allCourses.value.filter((c) => c.status === 'completed'));
const completedCount = computed(() => completedCourses.value.length + guideProgress.value.completed);
const guideRecords = computed(() => guideCourses.value.flatMap(course => course.enrollments || []));
const outstandingCount = computed(() => allCourses.value.filter(course => course.source === 'assigned' && course.status !== 'completed').length + guideRecords.value.filter(record => ['onboarding', 'assigned'].includes(record.purpose) && record.status !== 'completed').length);
const inProgressCount = computed(() => allCourses.value.filter(course => course.status === 'in_progress').length + guideRecords.value.filter(record => record.status === 'in_progress').length);
const statusLabel = status => ({ completed: 'Completed', in_progress: 'In progress', not_started: 'Ready to start' }[status] || status);
function matchesFilters(course) {
  const q = searchQuery.value.trim().toLowerCase();
  if (q && !`${course.title} ${course.description || ''}`.toLowerCase().includes(q)) return false;
  if (activeTab.value === 'on-demand' && course.source === 'assigned') return false;
  if (categoryFilter.value && course.source !== categoryFilter.value) return false;
  if (typeFilter.value && course.type !== typeFilter.value) return false;
  return true;
}

function filteredSorted(list) {
  let rows = list.filter(matchesFilters);
  if (sortBy.value === 'title') {
    rows = [...rows].sort((a, b) => String(a.title).localeCompare(String(b.title)));
  } else if (sortBy.value === 'progress') {
    rows = [...rows].sort((a, b) => (b.progress || 0) - (a.progress || 0));
  }
  return rows;
}

function formatDate(value) {
  if (!value) return '';
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return String(value);
  }
}

async function openCourse(course) {
  const org = route.params.organizationSlug;
  if (course.type === 'module') {
    if (course.source === 'assigned') {
      router.push(org ? `/${org}/module/${course.id}` : `/module/${course.id}`);
      return;
    }
    router.push(
      org
        ? `/${org}/on-demand-training/modules/${course.id}`
        : `/on-demand-training/modules/${course.id}`
    );
    return;
  }
  let modulesIn = course.modules || [];
  if (!modulesIn.length && course.id) {
    try {
      const stepsRes = await api.get(`/training-focuses/${course.id}/steps`);
      modulesIn = (stepsRes.data?.steps || [])
        .filter((s) => (s.stepType || s.step_type) === 'module')
        .map((s) => ({
          id: s.referenceId || s.reference_id,
          title: s.title
        }));
    } catch {
      modulesIn = [];
    }
  }
  const target =
    modulesIn.find((m) => moduleProgress(m.id || m.module_id) < 100)
    || modulesIn[0];
  const mid = target?.id || target?.module_id;
  if (!mid) {
    error.value = 'This course has no available lessons yet.';
    return;
  }
  if (course.source === 'assigned') {
    router.push({
      path: org ? `/${org}/module/${mid}` : `/module/${mid}`,
      query: { focusId: course.id }
    });
    return;
  }
  router.push(org ? `/${org}/on-demand-training/modules/${mid}` : `/on-demand-training/modules/${mid}`);
}

let loadSequence = 0;
async function load() {
  const request = ++loadSequence;
  loading.value = true;
  error.value = '';
  const company = agencyId.value;
  const userId = authStore.user?.id;
  const get = async (path, apply, params) => {
    try {
      const { data } = await api.get(path, { ...(params ? { params } : {}), skipGlobalLoading: true });
      if (request === loadSequence) apply(data);
    } catch {
      if (request === loadSequence) error.value = 'Some training records could not be loaded.';
    }
  };
  await Promise.all([
    get('/on-demand-training/modules', data => { modules.value = rows(data, 'modules').filter(scoped); }, { agencyId: company }),
    get('/on-demand-training/training-focuses', data => { agencyFocuses.value = rows(data, 'focuses').filter(scoped); }, { agencyId: company }),
    get('/progress', data => { progressRows.value = rows(data, 'progress'); }),
    get('/certificates', data => { certificates.value = rows(data, 'certificates'); }),
    userId && get(`/users/${userId}/training-focuses`, data => {
      assignedFocuses.value = rows(data, 'focuses').filter(scoped);
      trainingTasks.value = rows(data?.lessonTasks, 'tasks').filter(scoped);
    }, { agencyId: company, includeLessonTasks: true })
  ]);
  if (request === loadSequence) loading.value = false;
}

// Presentation adapters only. Existing IDs and API ownership remain authoritative.
const guideDashboardCourses = computed(() => guideCourses.value.flatMap(course => {
  const common = {type:'guide', courseKey:course.key, title:course.title, description:course.description,
    estimatedMinutes:course.estimatedMinutes, meta:`${course.readingCount} sections · ${course.questionCount} scenarios`,
    assessmentLabel:'Reflection · No score', category:'COMPANY GUIDE'};
  const records = course.enrollments || [];
  const entries = records.filter(r=>r.purpose!=='practice').map(r=>({...common,key:`guide-${course.key}-${r.id}`,enrollmentId:r.id,required:true,purpose:r.purpose,status:r.learningStatus || r.status,progress:r.status==='completed'?100:null}));
  if(course.onboardingRequired && !records.some(r=>r.purpose==='onboarding') && ['ready','beta'].includes(course.status)) entries.push({...common,key:`guide-${course.key}-required`,required:true,purpose:'onboarding',status:'not_started',progress:0});
  const practices = records.filter(record => record.purpose === 'practice');
  for (const record of practices) entries.push({
    ...common, key: `guide-${course.key}-${record.id}`, enrollmentId: record.id, required: false, purpose: record.purpose,
    status: record.status, progress: record.status === 'completed' ? 100 : null, completedPractice: record.status === 'completed'
  });
  if (!practices.some(record => record.status === 'in_progress') && ['ready', 'beta'].includes(course.status)) {
    entries.push({ ...common, key: `guide-${course.key}-optional`, required: false, purpose: 'practice', status: 'not_started', progress: 0 });
  }
  return entries;
}));
const dashboardCourses = computed(()=>[
  ...allCourses.value.map(c=>({...c, required:c.source==='assigned', assessmentLabel:c.type==='focus'?'Learning path':'Course requirements apply'})),
  ...guideDashboardCourses.value
]);
const onDemandCount = computed(() => new Set(dashboardCourses.value
  .filter(course => !course.required && !course.completedPractice)
  .map(course => course.courseKey ? `guide:${course.courseKey}` : `${course.type}:${course.id}`)).size);
async function openLearningCourse(course){
  if(course.type==='guide') { await guideCatalog.value?.openLearning(course); return; }
  if(course.type==='focus' && course.required) {focusDetailsOpen.value=true;await nextTick();focusDetails.value?.scrollIntoView({block:'start'});return;}
  await openCourse(course);
}
function openResources(){ const prefix=route.params.organizationSlug?`/${route.params.organizationSlug}`:'';router.push(`${prefix}/library`); }
async function browseOnDemand() {
  await router.replace({ query: { ...route.query, learning: 'on-demand' } });
  await nextTick();
  learningNavigation.value?.querySelector('[aria-pressed="true"]')?.focus();
}
watch(activeTab, () => {
  if (guideActive.value) guideCatalog.value?.closeSelection();
  guideActive.value = false;
  focusDetailsOpen.value = false;
});

function refreshAfterReturn() {
  if (document.visibilityState === 'visible' && !guideActive.value) {
    void load();
    void guideCatalog.value?.reload();
  }
}
onMounted(() => {
  load();
  document.addEventListener('visibilitychange', refreshAfterReturn);
});
watch([() => route.params.organizationSlug, agencyId], () => { loadSequence++; modules.value = []; assignedFocuses.value = []; agencyFocuses.value = []; trainingTasks.value = []; guideCourses.value = []; progressRows.value = []; certificates.value = []; guideActive.value = false; load(); });
onBeforeUnmount(() => {
  loadSequence++;
  document.removeEventListener('visibilitychange', refreshAfterReturn);
});
</script>
<style scoped>
.learning-tab-count { display:inline-flex; align-items:center; justify-content:center; min-width:22px; padding:1px 5px; margin-inline-start:6px; border:1px solid var(--pl-line); border-radius:999px; color:var(--pl-ink); font-size:11px; font-variant-numeric:tabular-nums; }

.my-learning{width:100%;min-width:0;box-sizing:border-box;padding:12px clamp(18px,3vw,44px) 35px;background:var(--pl-paper);--learning-font:'Plotline Inter',system-ui,sans-serif}.learning-toolbar{display:flex;justify-content:space-between;align-items:center;gap:20px;border-bottom:1px solid var(--pl-line);min-height:61px;max-width:1280px;margin:auto}.learning-tabs{display:flex;gap:28px;align-self:stretch}.learning-tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;padding:17px 0;background:transparent;color:var(--pl-muted);font-size:12px;font-weight:500;min-height:50px}.learning-tabs [aria-pressed=true]{border-bottom-color:var(--pl-pine);color:var(--pl-ink);font-weight:600}.onboarding-link{display:flex;align-items:center;gap:12px;min-height:40px;font-size:11px;border:0;background:transparent;color:var(--pl-muted)}.onboarding-link[aria-pressed=true]{color:var(--pl-ink);font-weight:600}.focus-detail-panel{max-width:1280px;margin:0 auto;border-top:1px solid var(--pl-line);padding:20px 0}.focus-detail-panel>summary{font-size:12px;font-weight:500;cursor:pointer;min-height:44px}.focus-detail-panel :deep(.training-focus-tab){margin-top:18px}.learning-certificates{max-width:1280px;margin:20px auto}.learning-certificates h3{font-size:17px}.learning-certificates p{font-size:12px;color:var(--pl-muted)}.my-learning :deep(.guide-catalog){padding:0;margin:0;border:0;background:transparent;font-family:'Plotline Inter',sans-serif}.my-learning :deep(.training-masthead){max-width:1280px;margin:auto}.my-learning :deep(.container){max-width:none;width:100%;padding:0}.pl-alert{margin:15px auto;max-width:1280px}@media(max-width:600px){.my-learning{padding:8px 16px 24px}.learning-toolbar{gap:5px;align-items:flex-start;flex-direction:column}.learning-tabs{gap:24px}.learning-tabs button{font-size:12px}.onboarding-link{align-self:flex-end;font-size:10px;min-height:34px;padding:0 0 7px}}
</style>
