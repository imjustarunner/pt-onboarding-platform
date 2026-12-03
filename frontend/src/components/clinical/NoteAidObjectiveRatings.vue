<template>
  <section v-if="goals.length" class="na-obj-ratings" :class="{ 'na-obj-ratings--collapsed': sectionCollapsed, 'na-obj-ratings--interactive-collapse':collapsibleObjectives }">
    <header class="na-obj-ratings-head">
      <div>
        <h3>Treatment goals / objectives</h3>
        <p v-if="!sectionCollapsed">
          <span class="na-swatch na-swatch--start" /> Start
          <span class="na-swatch na-swatch--prev" /> Previous session
          <span class="na-swatch na-swatch--now" /> This session
          <span class="na-swatch na-swatch--goal" /> Goal
        </p>
        <ul v-else-if="compactLines.length" class="na-obj-compact-list">
          <li v-for="(line, idx) in compactLines" :key="idx" :class="{ 'na-obj-achieved': line.achieved }">
            <span class="na-obj-compact-prefix">{{ line.prefix }}</span>
            <span class="na-obj-compact-text">{{ line.text }}</span>
            <span v-if="line.rating" class="na-obj-compact-rating">{{ line.rating }}</span>
            <span v-if="line.progress" class="na-obj-compact-progress" :class="line.progressClass">{{ line.progress }}</span>
          </li>
        </ul>
      </div>
      <button type="button" class="na-obj-toggle" @click="toggleSection">
        {{ sectionCollapsed ? 'Edit / expand ratings' : 'Collapse' }}
      </button>
      <span v-if="suggestUpdatePlan && !sectionCollapsed" class="na-obj-suggest">Update treatment plan suggested</span>
    </header>

    <div v-show="!sectionCollapsed">
    <div class="na-obj-raters" role="tablist">
      <button type="button" class="na-obj-rater" :class="{ on: raterKind === 'clinician' }" @click="raterKind = 'clinician'">
        Clinician
      </button>
      <button type="button" class="na-obj-rater" :class="{ on: raterKind === 'client' }" @click="raterKind = 'client'">
        Client
      </button>
      <button type="button" class="na-obj-rater" :class="{ on: raterKind === 'other' }" @click="raterKind = 'other'">
        Other
      </button>
    </div>
    <label v-if="raterKind === 'other'" class="na-obj-other">
      Who is rating?
      <input v-model="otherLabel" class="na-obj-other-input" placeholder="Guardian, teacher, …" :readonly="readOnlyText" @focus="readOnlyText && $emit('text-entry-attempt')" @click="readOnlyText && $emit('text-entry-attempt')" />
    </label>

    <div v-for="goal in goals" :key="goal.id" class="na-obj-goal" :class="{ 'na-obj-goal--achieved': goalAchieved(goal) }">
      <div class="na-obj-goal-title">
        <span class="na-obj-badge">G{{ goal.goal_index || '' }}</span>
        <strong>{{ displayGoalText(goal) }}</strong>
        <span v-if="goalAchieved(goal)" class="na-achieved-label">Goal achieved</span>
      </div>
      <slot name="goal-context" :goal="goal" />

      <div
        v-for="obj in goal.objectives || []"
        :key="obj.id"
        class="na-obj-card"
        :data-objective-id="obj.id"
        :class="{ 'na-obj-card--collapsed': isObjectiveCollapsed(obj.id), 'na-obj-card--achieved': objectiveAchieved(obj) }"
      >
        <div v-if="isObjectiveCollapsed(obj.id)" class="na-obj-collapsed-line">
          <span v-if="objectiveAchieved(obj)" class="na-achieved-label">Objective achieved</span>
          <span>
            <span class="na-obj-compact-prefix">{{ collapsedParts(obj, goal).prefix }}</span>
            <span class="na-obj-compact-text">{{ collapsedParts(obj, goal).text }}</span>
            <span v-if="collapsedParts(obj, goal).rating" class="na-obj-compact-rating">{{ collapsedParts(obj, goal).rating }}</span>
            <span
              v-if="collapsedParts(obj, goal).progress"
              class="na-obj-compact-progress"
              :class="collapsedParts(obj, goal).progressClass"
            >{{ collapsedParts(obj, goal).progress }}</span>
          </span>
          <button type="button" class="na-obj-edit-btn" :disabled="disabled" :aria-expanded="collapsibleObjectives?false:undefined" @click="expandObjective(obj.id)">Edit rating</button>
        </div>
        <template v-else>
        <div class="na-obj-text">
          <span class="na-obj-badge na-obj-badge--obj">O{{ obj.objective_index || '' }}</span>
          <span>{{ displayObjectiveText(obj) }}</span>
          <button v-if="collapsibleObjectives" type="button" class="na-obj-edit-btn" aria-expanded="true" @click="collapseObjective(obj.id)">Collapse objective</button>
        </div>

        <p
          v-if="canRateObjectiveScale(obj) && displayQuestion(obj)"
          class="na-obj-kiosk-q"
          :class="{ faded: !kioskShareEnabled && (raterKind === 'client' || raterKind === 'other') }"
        >
          {{ displayQuestion(obj) }}
        </p>

        <p v-if="!usesAlternateObjectiveMeasure(obj)" class="na-obj-scale-key">
          <span class="na-obj-marker na-obj-marker--start">Start {{ startValue(obj) ?? 'not recorded' }}</span>
          <span class="na-obj-marker na-obj-marker--prev">Previous {{ previousRated(obj) ?? 'none' }}</span>
          <span class="na-obj-marker na-obj-marker--goal">Goal {{ targetScaleValue(obj) ?? 'not recorded' }}</span>
        </p>
        <div v-else class="na-alternate-measure">
          <p class="na-field-hint">{{ obj.measurement_method || obj.measurementMethod || 'Use the measure defined in this objective.' }}</p>
          <label :for="`objective-observation-${obj.id}`">Observation using this measure</label>
          <textarea :id="`objective-observation-${obj.id}`" :value="alternateObservations[entryKey(obj.id)] ?? entry(obj.id)?.notes ?? ''" :disabled="disabled" :readonly="readOnlyText" @focus="readOnlyText && $emit('text-entry-attempt')" maxlength="1000" rows="3" @input="alternateObservations[entryKey(obj.id)] = $event.target.value" />
          <button type="button" class="na-disp-btn" :disabled="disabled || !String(alternateObservations[entryKey(obj.id)] ?? entry(obj.id)?.notes ?? '').trim()" @click="recordObservation(obj, goal)">Record observation</button>
        </div>
        <p v-if="!usesAlternateObjectiveMeasure(obj) && !hasObjectiveScale(obj)" role="status" class="na-field-hint">{{ canRateObjectiveScale(obj) ? 'This imported objective has a 1–10 scale in its text. Its baseline or target was not recorded separately; you can record today’s rating.' : 'This objective has no recorded numeric scale. Review its measurement in the treatment plan, or record a disposition for this session.' }}</p>
        <div v-if="canRateObjectiveScale(obj)" class="na-scale-row" role="group" :aria-label="`Scale for objective ${obj.id}`">
          <button
            v-for="n in 10"
            :key="n"
            type="button"
            class="na-scale-btn"
            :class="{
              start: startValue(obj) === n,
              goal: targetScaleValue(obj) === n,
              prev: previousRated(obj) === n,
              selected: entry(obj.id)?.disposition === 'rated' && Number(entry(obj.id)?.scaleValue) === n
            }"
            :disabled="disabled"
            :aria-pressed="entry(obj.id)?.disposition === 'rated' && Number(entry(obj.id)?.scaleValue) === n"
            :title="scaleTitle(obj, n)"
            @click="rate(obj, goal, n)"
          >
            {{ n }}
            <span v-if="targetScaleValue(obj) === n" class="na-scale-goal-label">Goal</span>
          </button>
        </div>

        <div class="na-obj-dispositions">
          <button type="button" class="na-disp-btn" :class="{ on: entry(obj.id)?.disposition === 'deferred' }" :disabled="disabled" @click="setDisposition(obj, goal, 'deferred')">Deferred</button>
          <button type="button" class="na-disp-btn" :class="{ on: entry(obj.id)?.disposition === 'on_hold' }" :disabled="disabled" @click="setDisposition(obj, goal, 'on_hold')">On hold</button>
          <button type="button" class="na-disp-btn" :class="{ on: entry(obj.id)?.disposition === 'not_addressed' }" :disabled="disabled" @click="setDisposition(obj, goal, 'not_addressed')">Not addressed</button>
        </div>

        <p v-if="entry(obj.id)?.progressLabel" class="na-obj-progress" :class="entry(obj.id).progressLabel">
          {{ comparisonCopy(obj) }}
        </p>
        <p v-else-if="isNonNumeric(obj.id)" class="na-obj-progress muted">
          {{ dispositionCopy(entry(obj.id)?.disposition) }}
        </p>
        </template>
      </div>
    </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { objectiveTargetReached } from '../../utils/treatmentGoalAchievement.js';
import {
  computeProgressLabel,
  hasObjectiveScale,
  canRateObjectiveScale,
  targetScaleValue,
  usesAlternateObjectiveMeasure,
  kioskPromptForObjective,
  kioskPromptOtherForObjective,
  objectiveComparisonCopy,
  priorObjectiveRating,
  startScaleValue,
  stripPlanHeadingPrefix
} from '../../utils/noteAidTreatmentHelpers.js';

const props = defineProps({
  goals: { type: Array, default: () => [] },
  sessionRatings: { type: Array, default: () => [] },
  previousRatings: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  dateOfService: { type: String, default: '' },
  kioskShareEnabled: { type: Boolean, default: false },
  clientName: { type: String, default: 'the client' },
  collapsibleObjectives: Boolean,
  readOnlyText: Boolean
});

const emit = defineEmits(['update:ratings', 'improved', 'all-rated', 'text-entry-attempt']);

const raterKind = ref('clinician');
const otherLabel = ref('');
const sectionCollapsed = ref(false);
const collapsedObjectives = reactive(new Set());
const editingObjectives = new Set();
function toggleSection() {
  sectionCollapsed.value = !sectionCollapsed.value;
  if (!sectionCollapsed.value) for (const id of flatObjectiveIds()) {
    collapsedObjectives.delete(String(id));
    editingObjectives.add(String(id));
  }
}

const compactLines = computed(() => {
  const lines = [];
  for (const goal of props.goals || []) {
    for (const obj of goal.objectives || []) {
      const e = entry(obj.id);
      if (!e) continue;
      lines.push(collapsedParts(obj, goal));
    }
  }
  return lines;
});

function isObjectiveCollapsed(objectiveId) {
  return collapsedObjectives.has(String(objectiveId));
}

function collapseObjective(objectiveId) {
  collapsedObjectives.add(String(objectiveId));
  if (!editingObjectives.size) maybeCollapseSection();
}

function expandObjective(objectiveId) {
  editingObjectives.add(String(objectiveId));
  collapsedObjectives.delete(String(objectiveId));
  sectionCollapsed.value = false;
}

function maybeCollapseSection() {
  let total = 0;
  let done = 0;
  for (const goal of props.goals || []) {
    for (const obj of goal.objectives || []) {
      total += 1;
      if (entry(obj.id)) done += 1;
    }
  }
  if (total > 0 && done >= total) {
    const wasCollapsed = sectionCollapsed.value;
    sectionCollapsed.value = true;
    if (!wasCollapsed) emit('all-rated');
  }
}

function collapsedParts(obj, goal) {
  const e = entry(obj.id);
  const goalIdx = goal.goal_index != null ? `G${goal.goal_index}` : '';
  const objIdx = obj.objective_index != null ? `O${obj.objective_index}` : '';
  const prefix = [goalIdx, objIdx].filter(Boolean).join(' · ');
  const text = displayObjectiveText(obj);
  if (!e) {
    return { prefix: prefix ? `${prefix} ` : '', text, rating: '', progress: '', progressClass: '', achieved: objectiveAchieved(obj) };
  }
  if (e.disposition && e.disposition !== 'rated') {
    return {
      prefix: prefix ? `${prefix} ` : '',
      text: `${text}: `,
      rating: e.disposition === 'measured' ? `Observation: ${e.notes || ''}` : String(e.disposition).replace(/_/g, ' '),
      progress: '',
      progressClass: ''
    };
  }
  const val = e.scaleValue != null ? `${e.scaleValue}/10` : '—';
  const baseline = startValue(obj);
  const target = targetScaleValue(obj);
  const scaleRange = [baseline != null ? `start ${baseline}` : '', target != null ? `goal ${target}` : ''].filter(Boolean).join(' · ');
  const progressRaw = e.progressLabel ? String(e.progressLabel) : '';
  const progressShort = comparisonCopy(obj);
  return {
    prefix: prefix ? `${prefix} ` : '',
    text: `${text}: `,
    rating: scaleRange ? `${val} (${scaleRange})` : val,
    progress: progressShort ? ` · ${progressShort}` : '',
    progressClass: progressRaw || '',
    achieved: objectiveAchieved(obj)
  };
}

function collapsedLine(obj, goal) {
  const p = collapsedParts(obj, goal);
  return `${p.prefix}${p.text}${p.rating}${p.progress}`.trim();
}

/** @type {Record<string, object>} keyed objectiveId:raterKind */
const byObjective = reactive({});
watch(() => props.sessionRatings, rows => {
  const entries = new Map(rows.map(row => [entryKey(row.objectiveId, row.raterKind || 'clinician'), row]));
  for (const key of Object.keys(byObjective)) if (!entries.has(key)) delete byObjective[key];
  for (const [key, row] of entries) byObjective[key] = { ...row };
}, { immediate: true });
function objectiveAchieved(objective) {
  const observed = byObjective[entryKey(objective.id, 'clinician')];
  return objectiveTargetReached({ status: observed ? null : objective.status, value: observed?.disposition === 'rated' ? observed.scaleValue : null,
    target: objective.scale_target ?? objective.scaleTarget, direction: objective.scale_direction || objective.scaleDirection, baseline: startValue(objective) });
}
function goalAchieved(goal) {
  return goal.objectives?.some(obj => byObjective[entryKey(obj.id, 'clinician')])
    ? goal.objectives.every(objectiveAchieved)
    : ['achieved', 'completed', 'met'].includes(String(goal.status || '').toLowerCase());
}

const suggestUpdatePlan = computed(() =>
  Object.values(byObjective).some((e) => e?.progressLabel === 'improved')
);

function displayGoalText(goal) {
  return stripPlanHeadingPrefix(goal?.goal_text || goal?.goalText) || 'Goal';
}

function displayObjectiveText(obj) {
  return stripPlanHeadingPrefix(obj?.objective_text || obj?.objectiveText) || 'Objective';
}

function entryKey(objectiveId, kind = raterKind.value) {
  return `${objectiveId}:${kind}`;
}

function entry(objectiveId) {
  return byObjective[entryKey(objectiveId)] || null;
}

function priorRating(obj, kind = raterKind.value, label = otherLabel.value) {
  return priorObjectiveRating(props.previousRatings, { objectiveId: obj.id, raterKind: kind, raterLabel: label, dateOfService: props.dateOfService });
}
function previousRated(obj) {
  const prior = priorRating(obj);
  return prior ? Number(prior.scale_value ?? prior.scaleValue) : raterKind.value === 'clinician' ? (obj.previousScore ?? null) : null;
}
function comparisonCopy(obj) {
  const e = entry(obj.id);
  return e ? objectiveComparisonCopy({ previousValue: e.previousScaleValue, newValue: e.scaleValue,
    target: e.scaleTarget, startValue: startValue(obj), previousDate: e.previousDateOfService }) : '';
}

function startValue(obj) {
  return startScaleValue(obj);
}

function displayQuestion(obj) {
  if (raterKind.value === 'other') {
    return kioskPromptOtherForObjective(obj, props.clientName);
  }
  if (raterKind.value === 'client') {
    return kioskPromptForObjective(obj);
  }
  return '';
}

function scaleTitle(obj, n) {
  const bits = [String(n)];
  if (startValue(obj) === n) bits.push('start');
  if (targetScaleValue(obj) === n) bits.push('goal');
  if (previousRated(obj) === n) bits.push('previous session');
  if (entry(obj.id)?.disposition === 'rated' && Number(entry(obj.id)?.scaleValue) === n) {
    bits.push('this session');
  }
  return bits.join(' · ');
}

function isNonNumeric(objectiveId) {
  const d = entry(objectiveId)?.disposition;
  return d && d !== 'rated';
}

function dispositionCopy(d) {
  if (d === 'measured') return 'Observation recorded using the objective’s measure.';
  if (d === 'deferred') return 'Deferred — scale not used this session.';
  if (d === 'on_hold') return 'On hold — scale not used this session.';
  if (d === 'not_addressed') return 'Not addressed — logged without a scale.';
  return '';
}

function emitAll() {
  const list = Object.values(byObjective).filter(Boolean);
  emit('update:ratings', list);
  emit('improved', props.goals.some(goal => goal.objectives?.some(objectiveAchieved)));
}

const alternateObservations = reactive({});
function recordObservation(obj, goal) {
  const notes = String(alternateObservations[entryKey(obj.id)] ?? entry(obj.id)?.notes ?? '').trim();
  if (!notes || !usesAlternateObjectiveMeasure(obj)) return;
  byObjective[entryKey(obj.id)] = {
    objectiveId: Number(obj.id), goalId: Number(goal.id), goalText: goal.goal_text || '',
    objectiveText: obj.objective_text || '', disposition: 'measured', notes,
    scaleValue: null, scaleTarget: null, progressLabel: null,
    raterKind: raterKind.value, raterLabel: raterKind.value === 'clinician' ? 'clinical observation' : raterKind.value === 'other' ? otherLabel.value : 'client'
  };
  emitAll(); collapseObjective(obj.id); bounceToNextObjective(obj.id);
}

function rate(obj, goal, n) {
  const previous = previousRated(obj);
  const target = targetScaleValue(obj);
  const progressLabel = computeProgressLabel({
    previousValue: previous,
    newValue: n,
    target
  });
  byObjective[entryKey(obj.id)] = {
    objectiveId: Number(obj.id),
    goalId: Number(goal.id),
    goalText: goal.goal_text || '',
    objectiveText: obj.objective_text || '',
    scaleValue: n,
    scaleTarget: target,
    previousScaleValue: previous,
    previousDateOfService: priorRating(obj)?.date_of_service || priorRating(obj)?.dateOfService || null,
    scaleStart: startValue(obj),
    disposition: 'rated',
    progressLabel,
    targetAchieved: raterKind.value === 'clinician' && objectiveTargetReached({ value: n, target, direction: obj.scale_direction || obj.scaleDirection, baseline: startValue(obj) }),
    raterKind: raterKind.value,
    raterLabel: raterKind.value === 'clinician'
      ? 'clinical observation'
      : raterKind.value === 'client'
        ? 'client'
        : (otherLabel.value || 'other')
  };
  emitAll();
  if (!editingObjectives.has(String(obj.id))) { collapseObjective(obj.id); bounceToNextObjective(obj.id); }
}

function setDisposition(obj, goal, disposition) {
  const previous = previousRated(obj);
  byObjective[entryKey(obj.id)] = {
    objectiveId: Number(obj.id),
    goalId: Number(goal.id),
    goalText: goal.goal_text || '',
    objectiveText: obj.objective_text || '',
    scaleValue: null,
    scaleTarget: obj.scale_target != null ? targetScaleValue(obj) : null,
    previousScaleValue: previous,
    previousDateOfService: priorRating(obj)?.date_of_service || priorRating(obj)?.dateOfService || null,
    scaleStart: startValue(obj),
    disposition,
    progressLabel: null,
    raterKind: raterKind.value,
    raterLabel: raterKind.value === 'clinician' ? 'clinical observation' : raterKind.value
  };
  emitAll();
  if (!editingObjectives.has(String(obj.id))) { collapseObjective(obj.id); bounceToNextObjective(obj.id); }
}

function flatObjectiveIds() {
  const ids = [];
  for (const goal of props.goals || []) {
    for (const obj of goal.objectives || []) ids.push(obj.id);
  }
  return ids;
}

function nextUnratedObjectiveId(afterId) {
  const ids = flatObjectiveIds();
  const start = Math.max(0, ids.findIndex((id) => String(id) === String(afterId)) + 1);
  for (let i = start; i < ids.length; i += 1) {
    if (!entry(ids[i])) return ids[i];
  }
  return null;
}

function bounceToNextObjective(afterId) {
  const nextId = nextUnratedObjectiveId(afterId);
  if (nextId == null) return;
  nextTick(() => {
    const el = [...document.querySelectorAll('[data-objective-id]')].find(node => node.dataset.objectiveId === String(nextId));
    if (!el) return;
    el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    el.classList.add('na-obj-card--focus');
    window.setTimeout(() => el.classList.remove('na-obj-card--focus'), 900);
  });
}

watch(
  () => props.goals,
  () => {
    // Keep ratings that still match objective ids; drop stale.
    const ids = new Set();
    for (const g of props.goals || []) {
      for (const o of g.objectives || []) ids.add(String(o.id));
    }
    for (const key of Object.keys(byObjective)) {
      const oid = String(key).split(':')[0];
      if (!ids.has(oid)) delete byObjective[key];
    }
  },
  { deep: true }
);

// Refresh comparison evidence when history or the note's service date changes.
watch([() => props.previousRatings, () => props.dateOfService], () => {
  for (const e of Object.values(byObjective)) {
    const prior = priorRating({ id: e.objectiveId }, e.raterKind, e.raterLabel);
    e.previousScaleValue = prior ? Number(prior.scale_value ?? prior.scaleValue) : null;
    e.previousDateOfService = prior?.date_of_service || prior?.dateOfService || null;
    e.progressLabel = e.disposition === 'rated' ? computeProgressLabel({ previousValue: e.previousScaleValue, newValue: e.scaleValue, target: e.scaleTarget }) : null;
  }
  emitAll();
}, { deep: true });

defineExpose({
  getRatings: () => Object.values(byObjective).filter(Boolean),
  reset: () => {
    for (const key of Object.keys(alternateObservations)) delete alternateObservations[key];
    for (const key of Object.keys(byObjective)) delete byObjective[key];
    emitAll();
  }
});
</script>

<style scoped>
.na-alternate-measure { display: grid; gap: 8px; margin: 12px 0; }
.na-alternate-measure textarea { width: 100%; box-sizing: border-box; font: inherit; padding: 10px; border: 1px solid #cbd5e1; border-radius: 8px; }
.na-alternate-measure button { justify-self: start; }
.na-obj-scale-key{display:flex;gap:6px;flex-wrap:wrap;margin:5px 0;font-size:.78rem}
.na-obj-marker{padding:2px 6px;border-radius:4px}
.na-obj-marker--start{background:#596b82;color:#fff}
.na-obj-marker--prev{background:#ffe6ad;color:#694605}
.na-obj-marker--goal{background:#e5f5ea;color:#145630;box-shadow:inset 0 0 0 1px #168344}

.na-obj-goal--achieved,.na-obj-card--achieved,.na-obj-achieved{background:#ecfdf5!important;border-color:#22c55e!important;color:#14532d}.na-achieved-label{font-size:12px;font-weight:700;padding:3px 7px;border-radius:6px;background:#d1fae5;color:#166534;white-space:nowrap}
.na-obj-ratings--interactive-collapse .na-obj-compact-text{display:-webkit-inline-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;vertical-align:top}.na-obj-ratings--interactive-collapse .na-obj-text{align-items:flex-start}.na-obj-ratings--interactive-collapse .na-obj-text>span:nth-child(2){flex:1;min-width:0}.na-obj-ratings--interactive-collapse .na-obj-text>button{flex:none;font-size:11px}
.na-obj-ratings {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 14px;
  margin: 12px 0 16px;
}
.na-obj-toggle {
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 8px;
  padding: 4px 10px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}
.na-obj-compact-list {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
  display: grid;
  gap: 4px;
  font-size: 0.82rem;
  color: #334155;
}
.na-obj-card--collapsed {
  padding: 8px 10px;
  background: #f8fafc;
  border-radius: 10px;
}
.na-obj-collapsed-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 0.84rem;
}
.na-obj-edit-btn {
  border: none;
  background: transparent;
  color: #0d9488;
  font-weight: 600;
  font-size: 0.78rem;
  cursor: pointer;
}
.na-obj-ratings-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 12px;
}
.na-obj-ratings-head h3 {
  margin: 0 0 4px;
  font-size: 1rem;
}
.na-obj-ratings-head p {
  margin: 0;
  color: #64748b;
  font-size: 0.82rem;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}
.na-obj-rater-note {
  display: block !important;
  margin-top: 6px !important;
  font-size: 0.75rem !important;
}
.na-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 3px;
  margin-right: 4px;
  vertical-align: middle;
}
.na-swatch--now { background: #0f766e; }
.na-swatch--prev { background: #f59e0b; }
.na-swatch--start { background: #64748b; }
.na-swatch--goal { background: transparent; box-shadow: inset 0 0 0 2px #16a34a; }
.na-obj-raters { display: flex; gap: 6px; margin-bottom: 10px; }
.na-obj-rater {
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 999px;
  padding: 4px 12px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}
.na-obj-rater.on { background: #0f766e; border-color: #0f766e; color: #fff; }
.na-obj-other { display: flex; flex-direction: column; gap: 4px; font-size: 0.75rem; font-weight: 700; color: #64748b; margin-bottom: 10px; }
.na-obj-other-input {
  border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px 8px; font-size: 0.85rem;
}
.na-obj-kiosk-q {
  margin: 0 0 8px;
  font-size: 0.78rem;
  color: #334155;
  font-style: italic;
}
.na-obj-kiosk-q.faded {
  color: #94a3b8;
}
.na-obj-suggest {
  background: #fef3c7;
  color: #92400e;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.na-obj-goal {
  margin-bottom: 14px;
}
.na-obj-goal-title {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin-bottom: 8px;
}
.na-obj-badge {
  display: inline-grid;
  place-items: center;
  min-width: 28px;
  height: 22px;
  padding: 0 6px;
  border-radius: 6px;
  background: #0f766e;
  color: #fff;
  font-size: 0.72rem;
  font-weight: 800;
  flex-shrink: 0;
}
.na-obj-badge--obj {
  background: #0d9488;
}
.na-obj-card {
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 10px 12px;
  margin-bottom: 8px;
  background: #f8fafc;
  transition: box-shadow 0.25s ease, border-color 0.25s ease;
}
.na-obj-card--focus {
  border-color: #14b8a6;
  box-shadow: 0 0 0 3px rgba(20, 184, 166, 0.25);
}
.na-obj-text {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin-bottom: 8px;
  font-size: 0.9rem;
}
.na-scale-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.na-scale-btn {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1.5px solid #cbd5e1;
  background: #fff;
  color: #0f172a;
  font-weight: 700;
  cursor: pointer;
}
.na-scale-btn.start:not(.selected):not(.prev) {
  background: #64748b;
  border-color: #475569;
  color: #fff;
}
.na-scale-goal-label {
  position: absolute;
  top: calc(100% + 3px);
  left: 50%;
  transform: translateX(-50%);
  color: #15803d;
  font-size: 0.7rem;
  font-weight: 800;
}
.na-scale-btn.goal {
  position: relative;
  margin-bottom: 18px;
  border-color: #16a34a;
  box-shadow: inset 0 0 0 2px #16a34a;
}
.na-scale-btn.prev:not(.selected) {
  background: #f59e0b;
  border-color: #d97706;
  color: #fff;
}
.na-scale-btn.selected {
  background: #0f766e;
  border-color: #0f766e;
  color: #fff;
  outline: none;
  font-weight: 800;
  transform: scale(1.08);
  box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.35);
}
.na-scale-btn.selected.goal,
.na-scale-btn.prev.goal:not(.selected),
.na-scale-btn.start.goal:not(.selected):not(.prev) {
  box-shadow: inset 0 0 0 2px #16a34a;
}
.na-scale-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.na-obj-dispositions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.na-disp-btn {
  border: 1px solid #94a3b8;
  background: #fff;
  color: #334155;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
}
.na-disp-btn.on {
  background: #e2e8f0;
  border-color: #475569;
  color: #0f172a;
}
.na-obj-progress {
  margin: 8px 0 0;
  font-size: 0.82rem;
  font-weight: 700;
}
.na-obj-progress.improved { color: #15803d; }
.na-obj-progress.progressing { color: #0f766e; }
.na-obj-progress.regressed { color: #b91c1c; }
.na-obj-progress.unchanged { color: #64748b; }
.na-obj-progress.muted { color: #64748b; font-weight: 500; }
.na-obj-compact-prefix {
  font-weight: 700;
  color: #0f766e;
}
.na-obj-compact-rating {
  font-weight: 800;
  color: #0f172a;
  background: #ecfeff;
  border-radius: 6px;
  padding: 0 5px;
  margin-left: 2px;
}
.na-obj-compact-progress {
  font-weight: 700;
}
.na-obj-compact-progress.improved { color: #15803d; }
.na-obj-compact-progress.progressing { color: #0f766e; }
.na-obj-compact-progress.regressed { color: #b91c1c; }
.na-obj-compact-progress.unchanged { color: #64748b; }
.na-field-hint {
  margin: 6px 0 0;
  font-size: 0.75rem;
  color: #64748b;
}
</style>
