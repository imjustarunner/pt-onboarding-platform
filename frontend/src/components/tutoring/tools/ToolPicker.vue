<template>
  <section class="picker" aria-label="Teaching tools">
    <div class="filters">
      <label
        >Find a tool<input v-model.trim="query" type="search" placeholder="Name, skill or subject"
      /></label>
      <label
        >Instructional grade<select v-model="level" @change="emit('grade', level)">
          <option value="">All grades</option>
          <option v-for="n in 13" :key="n" :value="String(n - 1)">{{ n === 1 ? 'K' : n - 1 }}</option>
        </select></label
      >
      <label
        >Subject<select v-model="subject">
          <option value="">All subjects</option>
          <option>Mathematics</option>
          <option>Reading</option>
          <option>Study skills</option>
          <option>Universal activities</option>
        </select></label
      >
      <label
        >Category<select v-model="category">
          <option value="">All categories</option>
          <option v-for="c in categories" :key="c">{{ c }}</option>
        </select></label
      >
      <label
        >Sort<select v-model="sort">
          <option value="recommended">Recommended</option>
          <option value="az">A–Z</option>
          <option value="za">Z–A</option>
          <option value="recent">Recent</option>
        </select></label
      >
      <label v-if="preferenceKey"><input type="checkbox" v-model="favoritesOnly" /> Favorites</label>
    </div>
    <div class="results">
      <article v-for="tool in shown" :key="tool.id">
        <div class="card-title">
          <ToolIllustration :id="tool.id" />
          <strong>{{ tool.title }}</strong
          ><small
            >{{ tool.category }} · Grades {{ tool.min || 'K' }}–{{ tool.max }}
            <span v-if="tool.reason">· {{ tool.reason }}</span></small
          >
        </div>
        <button
          type="button"
          v-if="preferenceKey"
          :aria-pressed="prefs.favorites.includes(tool.id)"
          :aria-label="'Favorite ' + tool.title"
          @click="favorite(tool.id)"
        >
          {{ prefs.favorites.includes(tool.id) ? '★' : '☆' }}
        </button>
        <button
          type="button"
          :disabled="disabled"
          :class="{ placeable }"
          @pointerdown="beginPlacement($event, tool.id)"
          @pointerup="finishPlacement($event)"
          @pointercancel="drag = null"
          @click="choose(tool.id)"
          :aria-label="actionLabel + ' ' + tool.title"
        >
          {{ actionLabel }}
        </button>
        <span>{{ tool.description }}</span>
        <button
          type="button"
          :aria-expanded="preview?.toolId === tool.id"
          :aria-label="'Preview ' + tool.title"
          @click="togglePreview(tool.id)"
        >
          Preview
        </button>
      </article>
    </div>
    <dialog ref="dialog" class="preview-dialog" aria-labelledby="tool-preview-title" @close="preview = null">
      <template v-if="preview">
        <header>
          <div>
            <small>{{ selectedTool.category }}</small>
            <h2 id="tool-preview-title">{{ selectedTool.title }}</h2>
          </div>
          <button @click="dialog.close()">Close preview</button>
        </header>
        <p>{{ selectedTool.description }}</p>
        <TeachingToolActivity :s="preview" host editable :send="previewAction" />
        <p v-if="previewError" role="alert">{{ previewError }}</p>
        <footer>
          <button
            :disabled="disabled"
            @click="
              choose(preview.toolId);
              dialog.close();
            "
          >
            {{ actionLabel }} {{ selectedTool.title }}
          </button>
        </footer>
      </template>
    </dialog>
    <button v-if="extras" type="button" @click="all = !all">
      {{ all ? 'Recommended grades' : 'Show additional grades' }}
    </button>
    <p v-if="!shown.length" role="status">No tools match these filters.</p>
  </section>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import ToolIllustration from './ToolIllustration.vue';
import TeachingToolActivity from './TeachingToolActivity.vue';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { gradeNumber, searchTools, tools } from '../../../config/teachingTools/catalog.js';
const props = defineProps({
  grade: [Number, String],
  skill: String,
  preferenceKey: String,
  disabled: Boolean,
  placeable: Boolean,
  actionLabel: { type: String, default: 'Add' },
});
const emit = defineEmits(['choose', 'place', 'grade']);
const query = ref(''),
  subject = ref(''),
  category = ref(''),
  sort = ref('recommended'),
  level = ref(''),
  all = ref(false),
  favoritesOnly = ref(false);
const preview = ref(null),
  previewError = ref('');
const dialog = ref(null);
const selectedTool = computed(() => tools.find((t) => t.id === preview.value?.toolId));
async function togglePreview(id) {
  previewError.value = '';
  preview.value = createInstance(id, 'demonstrate', 'geometry');
  await nextTick();
  dialog.value?.showModal?.();
}
function previewAction(cmd) {
  try {
    preview.value = applyToolAction(JSON.parse(JSON.stringify(preview.value)), cmd, { host: true });
    previewError.value = '';
  } catch (e) {
    previewError.value = e.message;
  }
}
const prefs = ref({ favorites: [], recent: [] });
watch(
  () => props.grade,
  (grade) => {
    const n = gradeNumber(grade);
    level.value = n === null ? '' : String(n);
  },
  { immediate: true },
);
watch(
  () => props.preferenceKey,
  (key) => {
    prefs.value = { favorites: [], recent: [] };
    if (!key) return;
    try {
      const saved = JSON.parse(localStorage.getItem('nlu.tools.' + key));
      if (Array.isArray(saved?.recent) && Array.isArray(saved?.favorites)) prefs.value = saved;
    } catch {}
  },
  { immediate: true },
);
function store() {
  if (props.preferenceKey)
    try {
      localStorage.setItem('nlu.tools.' + props.preferenceKey, JSON.stringify(prefs.value));
    } catch {}
}
function favorite(id) {
  prefs.value.favorites = prefs.value.favorites.includes(id)
    ? prefs.value.favorites.filter((v) => v !== id)
    : [...prefs.value.favorites, id];
  store();
}
let drag = null,
  dropped = false;
function beginPlacement(e, id) {
  dropped = false;
  if (!props.placeable || props.disabled || e.button !== 0) return;
  drag = { x: e.clientX, y: e.clientY, id };
  e.currentTarget.setPointerCapture?.(e.pointerId);
}
function finishPlacement(e) {
  if (!drag) return;
  const start = drag;
  drag = null;
  if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
  dropped = true;
  const sheet = document.elementFromPoint(e.clientX, e.clientY)?.closest('.teaching-board .sheet');
  if (!sheet || sheet.closest('.teaching-board') !== e.currentTarget.closest('.teaching-board')) return;
  remember(start.id);
  emit('place', start.id, { x: e.clientX, y: e.clientY });
}
function remember(id) {
  prefs.value.recent = [...prefs.value.recent.filter((v) => v !== id), id];
  store();
}
function choose(id) {
  if (dropped) {
    dropped = false;
    return;
  }
  remember(id);
  emit('choose', id);
}
const categories = computed(() =>
  [
    ...new Set(tools.filter((t) => !subject.value || t.subject === subject.value).map((t) => t.category)),
  ].sort(),
);
watch(subject, () => {
  category.value = '';
});
const ranked = computed(() =>
  searchTools({
    query: query.value,
    grade: level.value,
    skill: props.skill,
    subject: subject.value,
    category: category.value,
    sort: sort.value,
    ...prefs.value,
  }).filter((t) => !favoritesOnly.value || prefs.value.favorites.includes(t.id)),
);
const extras = computed(
  () => !query.value && level.value !== '' && ranked.value.some((t) => !t.gradeMatch && !t.reason),
);
const shown = computed(() =>
  ranked.value.filter((t) => !extras.value || all.value || t.gradeMatch || t.reason),
);
</script>
<style scoped>
.picker {
  background: #f2f7f8;
  border: 1px solid #b6ced3;
  border-radius: 10px;
  padding: 0.75rem;
  color: #173747;
}
.filters,
.results article {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.filters label {
  display: grid;
  font-size: 0.78rem;
  gap: 0.2rem;
}
.results {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
  gap: 0.45rem;
  margin: 0.55rem 0;
}
.results article {
  background: white;
  padding: 0.6rem;
  border-radius: 6px;
  border: 1px solid #d2e1e3;
}
.results article .tool-preview {
  flex-basis: 100%;
  min-width: 0;
}
.results article div {
  flex: 1;
}
.results small,
.results span {
  display: block;
  font-size: 0.75rem;
}
.results span {
  width: 100%;
}
.placeable {
  touch-action: none;
}
.picker button {
  padding: 0.38rem 0.6rem;
  color: #064d51;
  cursor: pointer;
}
.filters {
  align-items: end;
}
.filters input,
.filters select,
.picker button {
  font: inherit;
  border: 1px solid #acc8c9;
  border-radius: 0.55rem;
  padding: 0.5rem 0.7rem;
  background: white;
  color: #163e51;
}
.filters input:focus-visible,
.picker button:focus-visible {
  outline: 3px solid #138982;
}
.results article {
  position: relative;
  align-content: start;
  padding: 0.8rem;
  gap: 0.5rem;
  border-radius: 12px;
}
.results .card-title {
  flex-basis: 100%;
}
.card-title svg {
  width: 100%;
  height: 60px;
  display: block;
  margin-bottom: 0.4rem;
  border-radius: 8px;
  background: #f1f7f6;
}
.results article > span {
  order: 1;
}
.results article > button:last-of-type {
  order: 2;
}
.picker .placeable,
.preview-dialog footer button {
  background: #126b68;
  color: white;
  border-color: #126b68;
}
.preview-dialog {
  font: inherit;
  color: #183649;
  width: min(680px, 90vw);
  max-height: 84dvh;
  overflow: auto;
  box-sizing: border-box;
  border: 1px solid #a8c9cc;
  border-radius: 18px;
  padding: 20px 24px;
}
.preview-dialog::backdrop {
  background: #0d253bc2;
}
.preview-dialog header,
.preview-dialog footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.preview-dialog footer {
  justify-content: end;
  margin-top: 1rem;
}
.preview-dialog h2 {
  margin: 0;
}
.preview-dialog header small {
  color: #28675e;
}
.preview-dialog p {
  line-height: 1.5;
}
</style>
