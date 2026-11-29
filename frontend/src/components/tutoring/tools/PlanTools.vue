<template>
  <details>
    <summary>Plan teaching tools</summary>
    <ul>
      <li v-for="(a, i) in draft" :key="[a.day, a.toolId, a.mode].join('/')">
        {{ a.day }} · {{ name(a.toolId) }} · {{ modes[a.mode] }}
        <button type="button" @click="draft.splice(i, 1)">Remove</button>
      </li>
    </ul>
    <div class="controls">
      <label>Lesson date <input type="date" v-model="day" /></label
      ><label
        >Instruction mode
        <select v-model="mode">
          <option v-for="(label, key) in modes" :key="key" :value="key">{{ label }}</option>
        </select></label
      >
    </div>
    <p v-if="lastRating">
      Suggested mode uses the tutor’s latest rating ({{ lastRating.replaceAll('_', ' ') }}).
    </p>
    <ToolPicker
      :grade="instructionalGrade"
      @grade="instructionalGrade = $event"
      :skill="goal.skill_label || goal.title"
      @choose="append"
      :disabled="!day || busy"
    />
    <p v-if="error" role="alert">{{ error }}</p>
    <button type="button" :disabled="busy || !dirty" @click="save">Approve lesson activities</button>
  </details>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import ToolPicker from './ToolPicker.vue';
import { tools, modes } from '../../../config/teachingTools/catalog.js';
import { plannedActivities, suggestedMode } from '../../../config/teachingTools/planning.js';
const props = defineProps({ goal: Object, grade: [String, Number], evidence: Array, persist: Function });
const instructionalGrade = ref('');
watch(
  () => props.grade,
  (value) => {
    instructionalGrade.value = value ?? '';
  },
  { immediate: true },
);
const today = new Date();
const day = ref(
  [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-'),
);
const lastRating = computed(
  () =>
    props.evidence?.find(
      (e) =>
        Number(e.plan_goal_id) === Number(props.goal.id) && e.evidence_type === 'tutor_rating' && e.rating,
    )?.rating,
);
const mode = ref('demonstrate');
watch(lastRating, (r) => (mode.value = suggestedMode(r)), { immediate: true });
const base = computed(() => props.goal.metadata_json?.teachingActivities || []);
const draft = ref([]),
  error = ref(''),
  busy = ref(false);
watch(
  base,
  () => {
    draft.value = base.value.map((a) => ({ ...a }));
  },
  { immediate: true },
);
const name = (id) => tools.find((t) => t.id === id)?.title;
const dirty = computed(() => JSON.stringify(base.value) !== JSON.stringify(draft.value));
function append(id) {
  try {
    draft.value = plannedActivities([
      ...draft.value,
      {
        day: day.value,
        mode: mode.value,
        toolId: id,
        ...(instructionalGrade.value !== '' ? { instructionalGrade: instructionalGrade.value } : {}),
      },
    ]);
    error.value = '';
  } catch (e) {
    error.value = e.message;
  }
}
async function save() {
  busy.value = true;
  error.value = '';
  try {
    await props.persist(props.goal, draft.value);
  } catch (e) {
    error.value = e.response?.data?.error?.message || e.message;
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
details {
  margin: 0.6rem 0;
}
summary {
  cursor: pointer;
}
.controls {
  display: flex;
  gap: 0.6rem;
  flex-wrap: wrap;
  margin: 0.6rem 0;
}
li {
  margin: 0.35rem 0;
}
</style>
