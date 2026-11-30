<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import PlanTools from './tools/PlanTools.vue';
import { keepDialogFocus } from '../../utils/keepDialogFocus.js';
import { activitiesForGoal, evidenceForGoal, filterPlanGoals, formatPlanDate, goalEditorPayload, goalEditorValues, planMetrics, stateForGoal } from '../../config/learningPlanWorkspace.js';

const props = defineProps({
  bundle: { type: Object, default: null }, subject: { type: Object, required: true },
  plans: { type: Array, default: () => [] }, evidence: { type: Array, default: () => [] },
  busy: Boolean, persistPlan: { type: Function, required: true }, persistTools: Function,
  persistFamily: Function, approvePlan: Function
});
const emit = defineEmits(['select-plan', 'reload', 'evaluate', 'evidence', 'reports', 'dirty-change']);
const plan = computed(() => props.bundle?.plan || null);
const goals = computed(() => props.bundle?.goals || []);
const metrics = computed(() => planMetrics(goals.value, props.evidence));
const selectedId = ref(null), query = ref(''), filter = ref(''), sort = ref('plan'), section = ref('teach');
const visibleGoals = computed(() => filterPlanGoals(goals.value, { query: query.value, status: filter.value, sort: sort.value }));
const selected = computed(() => goals.value.find(goal => String(goal.id) === String(selectedId.value)) || null);
const selectedEvidence = computed(() => evidenceForGoal(props.evidence, selectedId.value));
const objectives = computed(() => (props.bundle?.objectives || []).filter(row => String(row.plan_goal_id) === String(selectedId.value)));
const ratings = computed(() => (props.bundle?.guardianFeedback?.ratings || []).filter(row => String(row.plan_goal_id) === String(selectedId.value)));
const dirtyTools = reactive({}), toolRefs = reactive({});
const saving = ref(false), notice = ref(''), error = ref('');
const drawer = ref(null), drawerKind = ref(''), editGoalId = ref(null), formError = ref('');
const goalDraft = reactive(goalEditorValues());
const planDraft = reactive({ title: '', parentSummary: '', strengths: '', priorityNeeds: '', instructionalStrategies: '' });
const planDetailFields = [['strengths', 'strengths_json'], ['priorityNeeds', 'priority_needs_json'], ['instructionalStrategies', 'instructional_strategies_json']];
const planDetailText = field => (plan.value?.[field] || []).join('\n');
const familyDraft = reactive({ question: '', verified: false });
const initialDraft = ref('');
let editorTrigger;
const approved = computed(() => plan.value?.status === 'active' && !!plan.value?.approved_at);
const familyUpdateText = computed(() => approved.value ? 'Saving updates this approved plan and its family view.' : 'Saving keeps this plan in its current review state. Use Approve & share when it is ready.');
const activeDraft = computed(() => drawerKind.value === 'goal' ? goalDraft : drawerKind.value === 'plan' ? planDraft : drawerKind.value === 'family' ? familyDraft : null);
const editorDirty = computed(() => !!activeDraft.value && JSON.stringify(activeDraft.value) !== initialDraft.value);
const dirty = computed(() => editorDirty.value || Object.values(dirtyTools).some(Boolean));
const anySaving = computed(() => saving.value || props.busy || Object.values(toolRefs).some(tool => tool?.busy));
watch(dirty, value => emit('dirty-change', value), { immediate: true });
watch(goals, value => {
  if (!value.some(goal => String(goal.id) === String(selectedId.value))) selectedId.value = filterPlanGoals(value)[0]?.id ?? null;
  for (const key of Object.keys(dirtyTools)) if (!value.some(goal => String(goal.id) === key)) delete dirtyTools[key];
}, { immediate: true });
watch(() => plan.value?.id, () => { query.value = ''; filter.value = ''; section.value = 'teach'; notice.value = ''; error.value = ''; });
const human = value => String(value || '').replaceAll('_', ' ');
const planTitle = record => record?.approved_at ? record.title?.replace(/\s*\(AI draft\)/gi, '').trim() : record?.title;
const planVersion = record => record.status === 'active'
  ? record.approved_at ? `Approved ${formatPlanDate(record.approved_at)}` : 'Pending tutor review'
  : record.approved_at ? `Earlier approved version · ${formatPlanDate(record.approved_at)}` : human(record.status || 'draft');
const goalState = goal => stateForGoal(goal?.status);
function selectGoal(id) { selectedId.value = id; notice.value = ''; }
function guardLeave() {
  if (anySaving.value) { notice.value = 'Please wait for the current save to finish.'; return false; }
  return !dirty.value || window.confirm('You have unsaved edits. Discard them and leave this plan?');
}
function beforeUnload(event) { if (dirty.value || anySaving.value) { event.preventDefault(); event.returnValue = ''; } }
if (typeof window !== 'undefined') window.addEventListener('beforeunload', beforeUnload);
onBeforeUnmount(() => { window.removeEventListener('beforeunload', beforeUnload); emit('dirty-change', false); });
async function openEditor(kind, goal, trigger) {
  editorTrigger = trigger;
  formError.value = ''; drawerKind.value = kind; editGoalId.value = kind === 'goal' ? goal?.id ?? null : null;
  if (kind === 'goal') Object.assign(goalDraft, goalEditorValues(goal || {}), { objectives: (props.bundle?.objectives || []).filter(row => String(row.plan_goal_id) === String(goal?.id)).map(row => ({ id: row.id, title: row.title, description: row.description || '' })) });
  if (kind === 'plan') {
    Object.assign(planDraft, { title: plan.value?.title || `${props.subject.subject_label} learning plan`, parentSummary: plan.value?.parent_summary || '' });
    for (const [key, field] of planDetailFields) planDraft[key] = planDetailText(field);
  }
  if (kind === 'family') Object.assign(familyDraft, { question: goal?.metadata_json?.guardianRatingQuestion || '', verified: !!(goal?.metadata_json?.guardianRatingQuestionVerifiedAt && goal?.metadata_json?.guardianRatingQuestionVerifiedBy) });
  initialDraft.value = JSON.stringify(activeDraft.value);
  await nextTick();
  drawer.value?.showModal();
  const firstField = drawer.value?.querySelector('[autofocus]') || drawer.value?.querySelector('header button');
  firstField?.focus();
}
function closeEditor(event) {
  if (saving.value) { event?.preventDefault(); return; }
  if (editorDirty.value && !window.confirm('Discard these unsaved edits?')) { event?.preventDefault(); return; }
  drawer.value?.close();
  onEditorClosed();
}
function onEditorClosed() {
  if (drawer.value?.open) return;
  drawerKind.value = '';
  initialDraft.value = '';
  const trigger = editorTrigger;
  editorTrigger = null;
  if (trigger) void nextTick(() => trigger.focus());
}
async function saveEditor() {
  saving.value = true; formError.value = ''; notice.value = '';
  try {
    if (drawerKind.value === 'goal') {
      const before = new Set(goals.value.map(goal => goal.id));
      const payload = goalEditorPayload(goalDraft, editGoalId.value);
      const originalObjectives = (props.bundle?.objectives || []).filter(row => String(row.plan_goal_id) === String(editGoalId.value)).map(row => ({ id: row.id, title: row.title, description: row.description || '' }));
      if (JSON.stringify(goalDraft.objectives) !== JSON.stringify(originalObjectives)) payload.objectives = goalDraft.objectives.map(objective => {
        if (!objective.title.trim()) throw new Error('Give each learning objective a title.');
        return { ...(objective.id != null ? { id: objective.id } : {}), title: objective.title.trim(), description: objective.description.trim() || null };
      });
      if (editGoalId.value == null) payload.sortOrder = goals.value.reduce((max, goal) => Math.max(max, Number(goal.sort_order || 0)), -1) + 1;
      const saved = await props.persistPlan({ goals: [payload] });
      if (editGoalId.value == null) selectedId.value = saved?.goals?.find(goal => !before.has(goal.id))?.id ?? selectedId.value;
      notice.value = 'Goal saved.';
    } else if (drawerKind.value === 'plan') {
      if (!planDraft.title.trim()) throw new Error('Give the learning plan a title.');
      const payload = { title: planDraft.title.trim(), parentSummary: planDraft.parentSummary.trim() || null };
      for (const [key, field] of planDetailFields) if (planDraft[key] !== planDetailText(field)) payload[key] = planDraft[key].split('\n').map(line => line.trim()).filter(Boolean);
      await props.persistPlan(payload);
      notice.value = 'Plan details saved.';
    } else if (drawerKind.value === 'family') {
      if (familyDraft.question.trim() && !familyDraft.verified) throw new Error('Review the question and its 1–10 anchors before saving.');
      await props.persistFamily(selected.value, familyDraft.question.trim(), familyDraft.verified);
      notice.value = 'Family question saved.';
    } else if (drawerKind.value === 'approve') {
      if (dirty.value) throw new Error('Save or discard activity edits before sharing the plan.');
      const saved = await props.approvePlan(plan.value.id);
      notice.value = saved?.guardianSharing?.needsRetry ? saved.guardianSharing.message : 'Plan review saved. Family sharing has been requested.';
    }
    drawer.value?.close();
    onEditorClosed();
  } catch (failure) { formError.value = failure.response?.data?.error?.message || failure.message || 'Could not save. Your edits are still here.'; }
  finally { saving.value = false; }
}
function changePlan(event) {
  if (guardLeave()) emit('select-plan', Number(event.target.value));
  else event.target.value = String(plan.value?.id || '');
}
function reload() { emit('reload'); }
defineExpose({ dirty, guardLeave });
</script>

<template>
  <section class="lp-workspace" aria-label="Learning plan workspace">
    <div v-if="notice" class="lp-notice" role="status"><span>{{ notice }}</span><button type="button" aria-label="Dismiss message" @click="notice = ''">×</button></div>
    <div v-if="error" class="lp-error" role="alert">{{ error }}</div>
    <header class="lp-hero">
      <div class="lp-hero-copy">
        <div class="lp-eyebrow"><span class="lp-subject-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v14c-3-1-5-1-8 1-3-2-5-2-8-1V5Z M12 6v14"/></svg></span>{{ subject.subject_label }} <span class="lp-small-dot">·</span> {{ subject.school_grade === 'K' || subject.school_grade === '0' ? 'Kindergarten' : subject.school_grade ? `Grade ${subject.school_grade}` : 'Instructional plan' }}</div>
        <h2>{{ planTitle(plan) || 'Build a path for learning' }}</h2>
        <p>{{ plan?.parent_summary || 'Bring goals, teaching activities, and evidence together in one place.' }}</p>
        <div v-if="plan" class="lp-plan-meta"><span class="lp-status" :class="approved ? 'tone-green' : 'tone-warm'"><i />{{ approved ? 'Approved plan' : plan.status === 'active' ? 'Pending tutor review' : human(plan.status || 'draft') }}</span><span v-if="plan.approved_at">{{ planVersion(plan) }}</span><span v-else>Tutor review required</span></div>
      </div>
      <div class="lp-hero-actions">
        <label v-if="plans.length > 1" class="lp-switch-label">Plan version<select :value="plan?.id || ''" aria-label="Plan version" :disabled="busy || saving" @change="changePlan"><option v-for="item in plans" :value="item.id" :key="item.id">{{ planTitle(item) }} · {{ planVersion(item) }}</option></select></label>
        <button type="button" class="lp-button lp-primary" :disabled="busy || saving || !plan" @click="openEditor('goal', null, $event.currentTarget)"><span aria-hidden="true">＋</span> Add goal</button>
        <button type="button" class="lp-button" :disabled="busy || saving" @click="openEditor('plan', selected, $event.currentTarget)">{{ plan ? 'Edit plan details' : 'Create plan' }}</button>
      </div>
    </header>

    <template v-if="plan">
      <div class="lp-metrics" aria-label="Plan at a glance">
        <div><span class="lp-metric-value">{{ metrics.total }}<small>learning goals</small></span><span>One connected plan</span></div>
        <div><span class="lp-metric-value">{{ metrics.secure }}<small>secure or beyond</small></span><span>Based on saved goal ratings</span></div>
        <div><span class="lp-metric-value">{{ metrics.activityCount }}<small>planned activities</small></span><span>{{ metrics.next ? `Next lesson · ${formatPlanDate(metrics.next.day)}` : 'Choose a tool for each goal' }}</span></div>
        <div><span class="lp-metric-value">{{ metrics.evidenceCount }}<small>evidence records</small></span><span>Available for this plan</span></div>
      </div>

      <div class="lp-layout">
        <aside class="lp-goal-nav" aria-label="Learning goals">
          <div class="lp-nav-title"><h3>Learning goals <span>{{ visibleGoals.length }}</span></h3><button type="button" class="lp-icon-button" aria-label="Refresh plan" :disabled="busy" @click="reload"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5 M4 17v-5h5 M6 8a7 7 0 0 1 12-2l2 6 M18 16a7 7 0 0 1-12 2l-2-6"/></svg></button></div>
          <label class="lp-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input v-model="query" type="search" aria-label="Search learning goals" placeholder="Find a goal or skill…" /></label>
          <div class="lp-goal-filters"><select v-model="filter" aria-label="Filter goals by status"><option value="">All statuses</option><option value="not_assessed">Not yet assessed</option><option value="needs_review">Needs review</option><option value="emerging">Emerging</option><option value="developing">Developing</option><option value="nearly_secure">Nearly secure</option><option value="secure">Secure or beyond</option></select><select v-model="sort" aria-label="Sort learning goals"><option value="plan">Plan order</option><option value="az">A–Z</option><option value="status">Status</option></select></div>
          <div class="lp-goal-list">
            <button v-for="goal in visibleGoals" :key="goal.id" type="button" class="lp-goal-item" :class="{ selected: String(selectedId) === String(goal.id) }" :aria-pressed="String(selectedId) === String(goal.id)" @click="selectGoal(goal.id)">
              <span class="lp-goal-item-top"><span class="lp-status" :class="`tone-${goalState(goal).tone}`"><i/>{{ goalState(goal).label }}</span><span v-if="dirtyTools[goal.id]" class="lp-unsaved-dot" title="Unsaved activity edits" aria-label="Unsaved activity edits" /></span>
              <strong>{{ goal.title }}</strong><span class="lp-goal-item-foot">{{ activitiesForGoal(goal).length }} activities <span>·</span> {{ evidenceForGoal(evidence, goal.id).length }} evidence records <b aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></b></span>
            </button>
            <div v-if="!visibleGoals.length" class="lp-empty-mini"><p>{{ goals.length ? 'No goals match your filters.' : 'Start with one meaningful goal.' }}</p><button v-if="goals.length" type="button" class="lp-text-button" @click="query = ''; filter = ''">Clear filters</button><button v-else type="button" class="lp-text-button" @click="openEditor('goal', null, $event.currentTarget)">Add the first goal</button></div>
          </div>
          <div class="lp-nav-footer"><span class="lp-eyebrow">Plan review</span><p>{{ approved ? 'Keep the family connected to the learning ahead.' : 'Review the goals and family summary before sharing.' }}</p><button type="button" class="lp-button" :disabled="!goals.length || busy || saving || dirty" @click="openEditor('approve', selected, $event.currentTarget)">{{ approved ? 'Review family sharing' : 'Review & share plan' }} <span aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></span></button><small v-if="dirty">Save activity edits before sharing.</small></div>
        </aside>

        <main class="lp-goal-detail">
          <template v-if="selected">
            <header class="lp-detail-header"><div><div class="lp-eyebrow">Goal {{ goals.findIndex(goal => goal.id === selected.id) + 1 }} of {{ goals.length }}</div><h3>{{ selected.title }}</h3><span class="lp-status" :class="`tone-${goalState(selected).tone}`"><i/>{{ goalState(selected).label }}</span></div><button type="button" class="lp-button lp-edit-button" @click="openEditor('goal', selected, $event.currentTarget)" :disabled="busy || saving"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 5 5-11 11H4v-5L15 4Z M12 7l5 5"/></svg>Edit goal</button></header>
            <nav class="lp-detail-tabs" aria-label="Goal workspace sections"><button type="button" :aria-pressed="section === 'teach'" @click="section = 'teach'">Goal & activities</button><button type="button" :aria-pressed="section === 'evidence'" @click="section = 'evidence'">Evidence <span>{{ selectedEvidence.length }}</span></button><button type="button" :aria-pressed="section === 'family'" @click="section = 'family'">Family connection</button></nav>
            <section v-show="section === 'teach'" class="lp-teach-panel" aria-label="Goal and teaching activities">
              <div class="lp-goal-summary"><article><span class="lp-section-kicker">Starting point</span><p>{{ selected.baseline_text || 'Add a baseline to describe what the learner can do today.' }}</p></article><article class="lp-success"><span class="lp-section-kicker"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>What success looks like</span><p>{{ selected.success_criteria || 'Define an observable success criterion for this goal.' }}</p></article></div>
              <div class="lp-measure"><span class="lp-section-kicker">How we’ll check</span><span>{{ human(selected.measurement_method) || 'Choose a measurement method when you edit the goal.' }}</span></div>
              <p v-if="selected.description" class="lp-description">{{ selected.description }}</p>
              <template v-if="bundle.teachingTools && persistTools"><PlanTools v-for="goal in goals" v-show="String(goal.id) === String(selectedId)" :key="goal.id" :ref="value => { if (value) toolRefs[goal.id] = value; else delete toolRefs[goal.id]; }" :goal="goal" :disabled="busy || saving" :grade="subject.school_grade" :evidence="evidence" :persist="persistTools" @dirty-change="dirtyTools[goal.id] = $event" @reload-request="reload"/></template>
              <div v-else class="lp-empty-mini">Teaching activities are not enabled for this learning record.</div>
              <details v-if="objectives.length" class="lp-objectives"><summary>Learning steps <span>{{ objectives.length }}</span></summary><ol><li v-for="objective in objectives" :key="objective.id"><div><strong>{{ objective.title }}</strong><p v-if="objective.description">{{ objective.description }}</p></div><span v-if="objective.status" class="lp-status" :class="`tone-${stateForGoal(objective.status).tone}`">{{ stateForGoal(objective.status).label }}</span></li></ol><small>Record observations for these objectives in the session checklist.</small></details>
              <div v-if="selected.standards_refs_json?.length" class="lp-standards"><span class="lp-section-kicker">Standards references</span><span v-for="(standard,index) in selected.standards_refs_json" :key="index">{{ typeof standard === 'string' ? standard : standard.code || standard.standard_code }}<span v-if="standard.title"> · {{ standard.title }}</span></span></div>
              <div class="lp-next-note"><span aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></span><p>Saved activities are available in the tutoring room under <strong>From the learning plan</strong>. Choose an activity there to place it on the board.</p></div>
            </section>

            <section v-show="section === 'evidence'" class="lp-evidence-panel" aria-label="Evidence for selected goal">
              <div class="lp-section-heading"><div><h4>See the learning behind the rating</h4><p>Observations and reviewed work linked to this goal.</p></div><button type="button" class="lp-text-button" @click="emit('evidence')">Full evidence history <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></button></div>
              <div v-if="!selectedEvidence.length" class="lp-empty-state"><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M17 10h30v44H17z M24 23h16 M24 32h16 M24 41h8"/></svg><h4>No evidence for this goal yet</h4><p>Use the session checklist or review a worksheet to capture the learner’s progress.</p><button type="button" class="lp-button" @click="emit('evaluate')">Open evaluations</button></div>
              <ol v-else class="lp-evidence-list"><li v-for="record in selectedEvidence" :key="record.id"><span class="lp-timeline-dot"/><div class="lp-evidence-top"><span class="lp-status" :class="`tone-${stateForGoal(record.rating).tone}`">{{ stateForGoal(record.rating).label }}</span><time>{{ formatPlanDate(record.observed_at || record.created_at, { year: 'numeric' }) }}</time></div><h4>{{ human(record.evidence_type) || 'Learning observation' }}</h4><p>{{ record.notes || record.evidence_text || 'No written observation was attached.' }}</p><small v-if="record.session_id">Session {{ record.session_id }}</small></li></ol>
              <div class="lp-note">A saved activity or a completed practice step does not change mastery by itself. Goal ratings follow the existing evidence review process.</div>
            </section>

            <section v-show="section === 'family'" class="lp-family-panel" aria-label="Family connection for selected goal">
              <div class="lp-section-heading"><div><h4>Keep the family part of the progress</h4><p>A clear summary and a question they can answer at home.</p></div></div>
              <article class="lp-family-summary"><span class="lp-section-kicker">Plan summary for the family</span><p>{{ plan.parent_summary || 'Add a short family summary in Edit plan details.' }}</p><button type="button" class="lp-text-button" @click="openEditor('plan', selected, $event.currentTarget)">Edit summary</button></article>
              <article class="lp-family-question"><div class="lp-section-heading"><h4>Confidence check-in</h4><button type="button" class="lp-button" @click="openEditor('family', selected, $event.currentTarget)">{{ selected.metadata_json?.guardianRatingQuestion ? 'Edit question' : 'Add question' }}</button></div><p>{{ selected.metadata_json?.guardianRatingQuestion || 'Create a tutor-reviewed 1–10 question about this goal for the family.' }}</p><div class="lp-rating-scale" aria-hidden="true"><span v-for="n in 10" :key="n">{{ n }}</span></div><small>Question preview · family responses appear below when submitted.</small><div v-if="ratings.length" class="lp-family-responses"><p v-for="rating in ratings" :key="rating.id"><strong>{{ rating.observer_name }}</strong><span>{{ rating.scale_value }}/10 · {{ formatPlanDate(rating.rated_at) }}</span></p></div></article>
              <article v-if="bundle.guardianFeedback?.acknowledgments?.length" class="lp-acknowledgments"><h4>Plan acknowledgments</h4><p v-for="review in bundle.guardianFeedback.acknowledgments" :key="review.id"><strong>{{ review.observer_name }}</strong><span>{{ review.retired_at ? 'Earlier version' : review.signed_at ? 'Acknowledged' : 'Awaiting acknowledgment' }}</span></p></article>
              <button type="button" class="lp-text-button" @click="emit('reports')">Open family progress reports <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></button>
            </section>
          </template>
          <div v-else class="lp-empty-state"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="22"/><path d="M32 20v24 M20 32h24"/></svg><h3>Start with a clear learning goal</h3><p>Describe the starting point, decide what success looks like, then choose a teaching activity.</p><button type="button" class="lp-button lp-primary" @click="openEditor('goal',null)">Add a learning goal</button></div>
        </main>
      </div>
    </template>
    <div v-else class="lp-empty-state"><h3>A thoughtful plan starts here</h3><p>Create a plan to add goals, or use an evaluation to prepare a draft for review.</p><div><button type="button" class="lp-button lp-primary" @click="openEditor('plan', selected, $event.currentTarget)">Create learning plan</button><button type="button" class="lp-button" @click="emit('evaluate')">Open evaluations</button></div></div>

    <dialog ref="drawer" class="lp-editor" aria-labelledby="lp-editor-title" @cancel.prevent="closeEditor" @close="onEditorClosed" @keydown.tab="keepDialogFocus">
      <form @submit.prevent="saveEditor">
        <header><div><span class="lp-eyebrow">{{ subject.subject_label }} · Learning plan</span><h2 id="lp-editor-title">{{ drawerKind === 'goal' ? editGoalId ? 'Edit learning goal' : 'Add learning goal' : drawerKind === 'family' ? 'Family confidence question' : drawerKind === 'approve' ? 'Review before sharing' : plan ? 'Edit plan details' : 'Create learning plan' }}</h2></div><button type="button" class="lp-icon-button" aria-label="Close editor" :disabled="saving" @click="closeEditor">×</button></header>
        <div class="lp-editor-body">
          <p v-if="formError" class="lp-error" role="alert">{{ formError }}</p>
          <template v-if="drawerKind === 'goal'">
            <label>Goal title <span>What will the learner be able to do?</span><input v-model="goalDraft.title" required maxlength="255" placeholder="Compare fractions using equal-size models" autofocus /></label>
            <label>Starting point <span>Describe the baseline, including support needed.</span><textarea v-model="goalDraft.baselineText" rows="3" maxlength="512" placeholder="Compares halves with a visual model and one tutor prompt." /></label>
            <label>Success criteria <span>Include what you will observe and how consistently.</span><textarea v-model="goalDraft.successCriteria" required rows="3" maxlength="16000" placeholder="Explain four of five comparisons independently across two sessions." /></label>
            <label>Measurement method<input v-model="goalDraft.measurementMethod" maxlength="128" list="lp-measurement-options" placeholder="Tutor observation, exit check, rubric…"/><datalist id="lp-measurement-options"><option value="Tutor observation"/><option value="Reviewed worksheet"/><option value="Independent exit check"/><option value="Oral reading probe"/><option value="Writing rubric"/></datalist></label>
            <label>Teaching notes <span>Optional context for this goal.</span><textarea v-model="goalDraft.description" rows="3" maxlength="16000" /></label>
            <fieldset v-for="(objective, index) in goalDraft.objectives" :key="objective.id || `new-${index}`">
              <legend>Learning objective {{ index + 1 }}</legend>
              <label>Objective title<input v-model="objective.title" required maxlength="255" aria-label="Objective title" /></label>
              <label>Objective details<textarea v-model="objective.description" rows="2" maxlength="16000" aria-label="Objective details" /></label>
            </fieldset>
            <button type="button" class="lp-button" @click="goalDraft.objectives.push({ title: '', description: '' })">Add objective</button>
            <p class="lp-note">{{ familyUpdateText }}</p>
          </template>
          <template v-else-if="drawerKind === 'plan'">
            <label>Plan title<input v-model="planDraft.title" required maxlength="255" autofocus /></label>
            <label>Family summary<span>Explain the focus and how practice will help.</span><textarea v-model="planDraft.parentSummary" rows="6" maxlength="16000" /></label>
            <label>Strengths<textarea v-model="planDraft.strengths" rows="3" aria-label="Strengths" /></label>
            <label>Learning needs<textarea v-model="planDraft.priorityNeeds" rows="3" aria-label="Learning needs" /></label>
            <label>Teaching strategies<textarea v-model="planDraft.instructionalStrategies" rows="3" aria-label="Teaching strategies" /></label>
            <p class="lp-note">{{ familyUpdateText }}</p>
          </template>
          <template v-else-if="drawerKind === 'family'"><p class="lp-note">For: <strong>{{ selected?.title }}</strong></p><label>Question for the family<textarea v-model="familyDraft.question" rows="5" maxlength="500" @input="familyDraft.verified = false" placeholder="On a scale of 1 (needs a lot of support) to 10 (very confident), how confident is your child explaining fraction comparisons?" autofocus /></label><label class="lp-checkbox"><input type="checkbox" v-model="familyDraft.verified"/><span>I reviewed the question and its 1–10 anchors.</span></label><p class="lp-note">{{ familyUpdateText }}</p></template>
          <template v-else-if="drawerKind === 'approve'"><div class="lp-review-heading"><span class="lp-status tone-green">{{ goals.length }} goals</span><h3>{{ plan.title }}</h3><p>{{ plan.parent_summary || 'No family summary added.' }}</p></div><ol class="lp-review-goals"><li v-for="goal in goals" :key="goal.id"><strong>{{ goal.title }}</strong><p>{{ goal.success_criteria || 'No success criteria recorded.' }}</p></li></ol><p class="lp-note">{{ approved ? 'The plan is already approved. This action retries family sharing and keeps the original approval record.' : 'Approving makes this the active plan and requests family sharing through the existing workflow. Other active plans for this subject are superseded.' }}</p></template>
        </div>
        <footer><span v-if="editorDirty" class="lp-unsaved-label">Unsaved edits</span><button type="button" class="lp-button" :disabled="saving" @click="closeEditor">Cancel</button><button type="submit" class="lp-button lp-primary" :disabled="saving || busy || (drawerKind === 'approve' && dirty)">{{ saving ? 'Saving…' : drawerKind === 'approve' ? approved ? 'Refresh family sharing' : 'Approve & share plan' : drawerKind === 'goal' ? 'Save goal' : drawerKind === 'family' ? 'Save family question' : 'Save plan' }}</button></footer>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.lp-workspace{--lp-ink:#183d36;--lp-muted:#65766e;--lp-green:#216952;--lp-line:#dce5dd;--lp-surface:#f5f7f1;--lp-warm:#fbf9f1;color:var(--lp-ink);font-family:inherit;text-align:left;min-width:0}
.lp-workspace *{box-sizing:border-box}.lp-workspace :is(button,input,textarea,select){font:inherit}.lp-workspace :is(button,select){cursor:pointer}.lp-workspace button{min-height:40px}.lp-workspace button:disabled{cursor:not-allowed;opacity:.55}.lp-workspace :is(button,a,input,textarea,select):focus-visible{outline:3px solid #709c86;outline-offset:3px}.lp-workspace svg{fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;width:20px;height:20px;flex:none}
.lp-hero{padding:28px 30px;background:var(--lp-warm);border:1px solid #e6e5d9;border-radius:18px 18px 0 0;display:flex;align-items:flex-start;justify-content:space-between;gap:28px}.lp-hero-copy{max-width:740px;min-width:0}.lp-eyebrow{font-size:11px;letter-spacing:.1em;text-transform:uppercase;font-weight:750;display:flex;align-items:center;gap:8px;color:#537567;line-height:1.4}.lp-small-dot{font-size:13px}.lp-subject-icon{width:27px;height:27px;background:#e6eee2;display:grid;place-items:center;border-radius:7px}.lp-subject-icon svg{width:18px;height:18px}.lp-hero h2{font-size:clamp(22px,2.25vw,30px);font-weight:650;line-height:1.22;letter-spacing:-.025em;margin:14px 0 10px;color:var(--lp-ink)}.lp-hero p{font-size:14px;line-height:1.7;color:#5a6c61;margin:0;max-width:660px;white-space:pre-wrap}.lp-hero-actions{display:flex;gap:8px;flex-direction:column;align-items:stretch;min-width:160px;padding-top:7px}.lp-switch-label{font-size:11px;display:grid;gap:5px}.lp-switch-label select{max-width:230px;width:100%;border:1px solid var(--lp-line);padding:8px;border-radius:8px;background:white}.lp-plan-meta{display:flex;align-items:center;gap:12px;font-size:11px;color:var(--lp-muted);margin-top:17px;flex-wrap:wrap}.lp-status{display:inline-flex;align-items:center;gap:6px;border-radius:5px;padding:4px 7px;font-size:10px;letter-spacing:.015em;line-height:1.2;font-weight:650;background:#eff1ee;color:#56645e;white-space:nowrap}.lp-status i{width:5px;height:5px;border-radius:50%;background:currentColor}.tone-green{background:#e7f1e8;color:#366c43}.tone-warm{background:#fbefcf;color:#8c6523}.tone-calm{background:#e5eeef;color:#426f78}.tone-review{background:#fae6df;color:#96543e}.tone-neutral{background:#edf0ed;color:#66726c}.lp-button{border:1px solid #cbd8cf;border-radius:8px;background:white;color:#315647;padding:9px 13px;font-size:12px!important;font-weight:650;display:inline-flex;align-items:center;justify-content:center;gap:8px;line-height:1.3;white-space:nowrap}.lp-button:hover{background:#f3f7f2;border-color:#91ad9d}.lp-button.lp-primary{background:var(--lp-green);border-color:var(--lp-green);color:white}.lp-button.lp-primary:hover{background:#174d3c}.lp-text-button{background:none;border:none;padding:0;color:#3b725b;font-size:12px!important;font-weight:650;text-align:left}.lp-text-button:hover{text-decoration:underline}.lp-icon-button{border:1px solid transparent;background:transparent;color:var(--lp-muted);border-radius:7px;display:inline-grid;place-items:center;padding:5px;min-width:34px;font-size:24px!important}.lp-icon-button:hover{background:#eaf0e8}
.lp-metrics{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid var(--lp-line);border-top:none;border-radius:0 0 14px 14px;background:white;margin-bottom:24px}.lp-metrics>div{padding:18px 24px;position:relative}.lp-metrics>div+div:before{content:'';position:absolute;left:0;top:20px;bottom:20px;width:1px;background:var(--lp-line)}.lp-metric-value{display:flex;align-items:baseline;gap:9px;font-size:25px;font-weight:600;letter-spacing:-.02em;color:#335f4a}.lp-metric-value small{font-size:11px;font-weight:550;letter-spacing:0}.lp-metrics>div>span:last-child{display:block;font-size:10px;color:var(--lp-muted);margin-top:4px}
.lp-layout{display:grid;grid-template-columns:265px minmax(0,1fr);gap:20px;align-items:start}.lp-goal-nav{border:1px solid var(--lp-line);border-radius:13px;background:#fafbf8;padding:16px 12px;min-width:0}.lp-nav-title{display:flex;align-items:center;justify-content:space-between;gap:5px;padding:0 4px 9px}.lp-nav-title h3{font-size:14px;font-weight:700;margin:0;display:flex;gap:8px;align-items:center}.lp-nav-title h3 span{background:#e7ede5;border-radius:5px;min-width:20px;text-align:center;padding:2px;font-size:11px}.lp-search{display:flex;align-items:center;gap:7px;border:1px solid #d6e1d7;border-radius:8px;background:white;padding:0 9px;height:40px;margin-bottom:8px}.lp-search svg{width:16px;color:#7a8a7e}.lp-search input{border:0;background:transparent;width:100%;min-width:0;font-size:11px;padding:8px 0;color:var(--lp-ink);outline-offset:0}.lp-goal-filters{display:flex;gap:6px;margin-bottom:14px}.lp-goal-filters select{min-width:0;border:1px solid #dce4da;background:#f6f8f3;border-radius:6px;flex:1;font-size:10px;color:#647567;padding:7px 5px;min-height:34px}.lp-goal-list{display:grid;gap:8px}.lp-goal-item{border:1px solid transparent;background:transparent;border-radius:9px;padding:14px 11px;text-align:left;min-width:0;width:100%;color:var(--lp-ink);transition:background .15s}.lp-goal-item:hover{background:#f0f4ec}.lp-goal-item.selected{border-color:#93b59b;background:#eef4e9;box-shadow:inset 3px 0 #568363}.lp-goal-item-top{display:flex;justify-content:space-between;align-items:center}.lp-goal-item strong{display:block;font-size:13px;line-height:1.55;font-weight:650;margin:9px 0}.lp-goal-item-foot{display:flex;align-items:center;gap:5px;font-size:10px;color:#68796c}.lp-goal-item-foot b svg{width:14px;height:14px}.lp-text-button svg{width:14px;height:14px;vertical-align:middle;margin-left:4px}.lp-goal-item-foot b{margin-left:auto;font-size:17px;color:#50795f}.lp-nav-footer{margin:18px 4px 0;padding-top:20px;border-top:1px solid var(--lp-line)}.lp-nav-footer p{font-size:12px;line-height:1.65;color:var(--lp-muted);margin:9px 0 13px}.lp-nav-footer .lp-button{width:100%;justify-content:space-between;font-size:11px!important}.lp-nav-footer small{display:block;margin-top:8px;font-size:10px;color:#8b6c31}.lp-unsaved-dot{background:#b6842e;width:7px;height:7px;border-radius:100%}
.lp-goal-detail{min-width:0;border:1px solid var(--lp-line);border-radius:13px;background:white;overflow:hidden}.lp-detail-header{padding:24px 26px 20px;display:flex;justify-content:space-between;gap:18px;align-items:flex-start}.lp-detail-header h3{font-size:22px;font-weight:620;line-height:1.3;letter-spacing:-.02em;margin:9px 0 12px}.lp-edit-button{font-size:11px!important;min-width:97px}.lp-edit-button svg{width:15px;height:15px}.lp-detail-tabs{display:flex;gap:23px;padding:0 26px;border-bottom:1px solid var(--lp-line);overflow:auto}.lp-detail-tabs button{flex-shrink:0;border:0;border-bottom:2px solid transparent;background:none;color:var(--lp-muted);font-size:12px;font-weight:550;padding:0 0 12px;min-height:38px!important;border-radius:0}.lp-detail-tabs button[aria-pressed=true]{color:#286341;border-bottom-color:#568363}.lp-detail-tabs span{font-size:10px;background:#eff2eb;padding:2px 5px;border-radius:5px;margin-left:4px}.lp-teach-panel,.lp-evidence-panel,.lp-family-panel{padding:24px 26px}.lp-goal-summary{display:grid;grid-template-columns:1fr 1.15fr;gap:14px}.lp-goal-summary article{background:#f7f8f4;border:1px solid #e8ece2;border-radius:10px;padding:17px}.lp-goal-summary article.lp-success{background:#f1f6ed;border-color:#e2ebda}.lp-section-kicker{font-size:10px;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:#6c7f6a;display:flex;gap:6px;align-items:center}.lp-section-kicker svg{width:14px;height:14px}.lp-goal-summary p{font-size:12px;line-height:1.75;margin:10px 0 0;white-space:pre-wrap}.lp-measure{display:flex;gap:12px;font-size:11px;color:#697a6d;padding:15px 0 18px}.lp-measure>span:last-child{flex:1}.lp-description{font-size:13px;white-space:pre-wrap;line-height:1.7;color:#5d7162}.lp-objectives{margin-top:20px!important;border:1px solid #e4eadd;border-radius:8px;padding:12px 15px;margin:0 0 20px}.lp-objectives summary{cursor:pointer;font-size:12px;font-weight:650;min-height:25px;align-content:center}.lp-objectives summary span{color:#88957e;margin-left:7px}.lp-objectives ol{padding-left:18px;font-size:12px}.lp-objectives li{padding:7px 0}.lp-objectives li div{display:inline}.lp-objectives p{margin:4px 0;color:var(--lp-muted);line-height:1.6}.lp-objectives small{font-size:10px;color:var(--lp-muted)}.lp-standards{display:grid;gap:6px;font-size:11px;line-height:1.6;margin-bottom:20px}.lp-next-note{display:flex;gap:11px;background:#f9faf6;border-radius:9px;border:1px dashed #dce4d6;padding:13px 15px;margin-top:19px;color:#6c7d64}.lp-next-note>span{font-size:22px}.lp-next-note p{font-size:11px;line-height:1.7;margin:0}.lp-next-note strong{font-weight:650}
.lp-section-heading{display:flex;align-items:center;justify-content:space-between;gap:15px;margin-bottom:20px}.lp-section-heading h4{margin:0;font-size:15px;font-weight:650;line-height:1.5}.lp-section-heading p{font-size:12px;color:var(--lp-muted);margin:5px 0 0;line-height:1.6}.lp-evidence-list{list-style:none;margin:5px 0 24px 4px;border-left:1px solid #dce4d6;padding-left:23px}.lp-evidence-list li{position:relative;padding:0 0 27px;margin:0}.lp-evidence-list li:last-child{padding-bottom:0}.lp-timeline-dot{position:absolute;left:-28px;top:8px;width:9px;height:9px;background:#7fa285;border:2px solid white;box-shadow:0 0 0 1px #b7cbb5;border-radius:100%}.lp-evidence-top{display:flex;justify-content:space-between;gap:12px;align-items:center}.lp-evidence-top time{font-size:10px;color:var(--lp-muted)}.lp-evidence-list h4{font-size:13px;margin:10px 0 7px;text-transform:capitalize}.lp-evidence-list p{font-size:12px;line-height:1.8;white-space:pre-wrap;margin:0;color:#586e5c}.lp-evidence-list small{display:block;font-size:10px;color:#87937f;margin-top:8px}.lp-note{font-size:11px;line-height:1.8;color:#6c765f;background:#f6f7ef;padding:14px 16px;border-radius:8px;margin:0}.lp-family-summary{background:#f7f6eb;padding:19px;border-radius:10px;margin-bottom:18px}.lp-family-summary p{font-size:13px;line-height:1.8;white-space:pre-wrap;margin:10px 0}.lp-family-question{border:1px solid var(--lp-line);border-radius:10px;padding:18px;margin-bottom:18px}.lp-family-question p{font-size:13px;line-height:1.75;white-space:pre-wrap}.lp-family-question small{font-size:10px;color:var(--lp-muted);line-height:1.6}.lp-family-question .lp-section-heading{margin-bottom:10px}.lp-family-question h4,.lp-acknowledgments h4{font-size:14px;margin:0}.lp-rating-scale{display:flex;gap:5px;margin:14px 0 10px}.lp-rating-scale span{width:100%;max-width:38px;aspect-ratio:1;display:grid;place-items:center;border:1px solid #d9e2d4;border-radius:7px;background:#f9faf6;font-size:12px;color:#7c8c73}.lp-family-responses{border-top:1px solid var(--lp-line);margin-top:16px}.lp-family-responses p,.lp-acknowledgments p{display:flex;justify-content:space-between;gap:10px;font-size:12px}.lp-acknowledgments{padding:4px 0 18px}.lp-acknowledgments span{color:var(--lp-muted)}
.lp-empty-state{text-align:center;padding:50px 28px;color:var(--lp-muted);line-height:1.7;background:white;border-radius:13px}.lp-empty-state h3,.lp-empty-state h4{font-size:18px;color:#456b4d;margin:8px 0}.lp-empty-state p{font-size:13px;max-width:420px;margin:8px auto 22px}.lp-empty-state svg{width:58px;height:58px;stroke:#9aaf8d;stroke-width:1.2;margin-bottom:10px}.lp-empty-state .lp-button{margin:4px}.lp-empty-mini{padding:18px 12px;text-align:center;font-size:12px;color:var(--lp-muted);line-height:1.7}.lp-notice{display:flex;justify-content:space-between;align-items:center;gap:15px;background:#eef5e8;border:1px solid #cbdec0;color:#3d683b;padding:10px 16px;border-radius:9px;font-size:12px;margin-bottom:12px}.lp-notice button{border:0;background:none;font-size:22px}.lp-error{background:#fcf0e9;border:1px solid #ecc6b6;color:#924a34;border-radius:8px;padding:12px;font-size:12px;line-height:1.6}
.lp-editor{position:fixed;inset:0 0 0 auto;margin:0;width:min(550px,100vw);max-width:100vw;height:100dvh;max-height:100dvh;border:0;border-left:1px solid var(--lp-line);padding:0;color:var(--lp-ink);background:white;box-shadow:-14px 0 80px #213d3020}.lp-editor::backdrop{background:#17362655;backdrop-filter:blur(3px)}.lp-editor form{height:100%;display:flex;flex-direction:column}.lp-editor header{padding:27px 26px 22px;display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:1px solid var(--lp-line);background:#fafaf5}.lp-editor h2{font-size:23px;font-weight:650;letter-spacing:-.025em;margin:10px 0 0}.lp-editor-body{padding:25px 26px;display:flex;flex-direction:column;gap:21px;overflow:auto;flex:1;min-height:0}.lp-editor-body label{display:flex;flex-direction:column;gap:7px;font-size:13px;font-weight:650}.lp-editor-body label>span{font-size:11px;color:var(--lp-muted);font-weight:400;line-height:1.6}.lp-editor :is(input:not([type=checkbox]),textarea){border:1px solid #ccd9c8;background:#fff;border-radius:8px;padding:11px 12px;width:100%;font:inherit;font-size:13px;color:var(--lp-ink);line-height:1.6}.lp-editor textarea{resize:vertical;min-height:90px}.lp-editor-body label.lp-checkbox{display:flex;flex-direction:row;align-items:flex-start;gap:10px}.lp-checkbox input{width:18px;height:18px;accent-color:var(--lp-green);flex:none}.lp-editor footer{display:flex;justify-content:flex-end;align-items:center;gap:8px;padding:18px 26px;border-top:1px solid var(--lp-line);background:#fafbf7}.lp-unsaved-label{font-size:11px;color:#99742e;margin-right:auto}.lp-review-heading h3{font-size:21px;font-weight:650;margin:14px 0 10px}.lp-review-heading p{font-size:13px;line-height:1.7;white-space:pre-wrap}.lp-review-goals{padding-left:22px;font-size:13px;line-height:1.7}.lp-review-goals li{margin-bottom:16px}.lp-review-goals p{font-size:12px;color:var(--lp-muted);margin:5px 0}
@media(min-width:1400px){.lp-layout{grid-template-columns:290px minmax(0,1fr)}.lp-goal-item{padding:17px 13px}}
@media(max-width:900px){.lp-hero{padding:22px}.lp-metrics>div{padding:16px}.lp-metric-value{flex-wrap:wrap;gap:3px}.lp-metric-value small{width:100%}.lp-layout{grid-template-columns:220px minmax(0,1fr);gap:12px}.lp-detail-header{padding:20px}.lp-detail-header h3{font-size:20px}.lp-detail-tabs{padding:0 20px;gap:15px}.lp-teach-panel,.lp-evidence-panel,.lp-family-panel{padding:20px}.lp-goal-summary{grid-template-columns:1fr}.lp-detail-header{flex-wrap:wrap}.lp-edit-button{min-width:0}.lp-goal-filters{flex-direction:column}}
@media(max-width:640px){.lp-hero{flex-direction:column;gap:16px;padding:21px 18px}.lp-hero-actions{flex-direction:row;flex-wrap:wrap;width:100%;padding:0}.lp-hero-actions .lp-button{flex:1}.lp-hero h2{font-size:25px}.lp-metrics{grid-template-columns:1fr 1fr;margin-bottom:16px}.lp-metrics>div{padding:13px 17px}.lp-metrics>div:nth-child(3):before{display:none}.lp-metrics>div:nth-child(n+3){border-top:1px solid var(--lp-line)}.lp-layout{grid-template-columns:1fr}.lp-goal-nav{padding:12px}.lp-goal-filters{flex-direction:row}.lp-goal-list{grid-template-columns:repeat(auto-fit,minmax(175px,1fr));max-height:310px;overflow:auto}.lp-nav-footer{display:none}.lp-goal-item{padding:12px}.lp-detail-header{padding:21px 18px}.lp-teach-panel,.lp-evidence-panel,.lp-family-panel{padding:18px}.lp-detail-tabs{gap:18px;padding:0 18px}.lp-detail-tabs button{font-size:11px}.lp-section-heading{align-items:flex-start;flex-direction:column}.lp-family-question .lp-section-heading{flex-direction:row}.lp-measure{flex-direction:column;gap:5px}.lp-editor header,.lp-editor-body{padding:22px 18px}.lp-editor footer{padding:16px 18px;flex-wrap:wrap}.lp-family-question .lp-button{font-size:10px!important;padding:8px}.lp-metric-value{font-size:22px}.lp-metric-value small{font-size:10px}.lp-evidence-top{gap:8px}}
@media(prefers-reduced-motion:reduce){.lp-workspace *{transition:none!important}}
</style>
