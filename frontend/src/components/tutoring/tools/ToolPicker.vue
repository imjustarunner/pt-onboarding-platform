<template>
  <section class="picker" :class="{ compact }" aria-label="Teaching tools">
    <nav class="library-sections" aria-label="Tool collections"><button v-for="tab in ['Recommended','Favorites','Recent','Org-approved','All tools']" :key="tab" :aria-pressed="collection===tab" @click="collection=tab">{{tab}}</button></nav>
    <details class="subject-navigation">
      <summary>Browse subjects and skills</summary>
      <nav aria-label="Subjects and skills">
        <details v-for="(topics, family) in subjectGroups" :key="family">
          <summary>{{family}}</summary>
          <button v-for="(ids, topic) in topics" :key="topic" :aria-pressed="selectedTopic===topic" @click="selectTopic(topic, ids)">{{topic}}</button>
        </details>
      </nav>
      <button v-if="selectedTopic" @click="selectedTopic='';topicIds=null">Clear {{selectedTopic}} filter</button>
    </details>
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
      <details class="more-filters"><summary>Course, skill &amp; more filters</summary><div class="advanced-filters">      <label
        >Category<select v-model="category">
          <option value="">All categories</option>
          <option v-for="c in categories" :key="c">{{ c }}</option>
        </select></label
      >
      <label>Course<select v-model="course"><option value="">All courses</option><option v-for="c in Object.keys(courses)" :key="c">{{c}}</option></select></label>
      <label>Skill<select v-model="skillFilter"><option value="">All skills</option><option v-for="k in skillOptions" :key="k">{{k}}</option></select></label>
      <label
        >Sort<select v-model="sort">
          <option value="recommended">Recommended</option>
          <option value="az">A–Z</option>
          <option value="za">Z–A</option>
          <option value="recent">Recent</option>
        </select></label
      >
      <label v-if="preferenceKey"><input type="checkbox" v-model="favoritesOnly" /> Favorites</label>
</div></details>
    </div>
    <p v-if="collection==='Org-approved'" class="collection-note">No organization approval catalog is connected. These built-in tools are available under All tools.</p><p v-else-if="!shown.length" role="status">No tools match these filters.</p><div class="results">
      <article v-for="tool in shown" :key="tool.id">
        <div class="card-title">
          <ToolIllustration :id="tool.id" />
          <div class="tool-name"><strong>{{ tool.title }}</strong
          ><small
            >{{ tool.category }} · Grades {{ tool.min || 'K' }}–{{ tool.max }}
            <span v-if="tool.reason">· {{ tool.reason }}</span></small
          ></div>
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
  </section>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import ToolIllustration from './ToolIllustration.vue';
import TeachingToolActivity from './TeachingToolActivity.vue';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { gradeNumber, searchTools, tools } from '../../../config/teachingTools/catalog.js';
const props = defineProps({
  compact: Boolean,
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
const collection=ref('Recommended'),course=ref(''),skillFilter=ref('');
const selectedTopic=ref(''),topicIds=ref(null);
// Navigation describes applications of existing tools. Empty topics never imply
// that an unimplemented curriculum or organization approval exists.
const subjectGroups={
 'Mathematics':{
  'Number sense':['math.number.number-line','math.number.base-ten','math.number.two-sided-counters'],
  'Fractions and decimals':['math.fractions.tiles','math.number.number-line'],
  'Measurement':['math.geometry.geoboard','math.number.number-line'],
  'Algebra':['math.number.number-line','math.stats.data-table'],
  'Geometry':['math.geometry.geoboard','universal.activity.labels'],
  'Statistics':['math.stats.data-table']
 },
 'Reading and literacy':{
  'Phonemic awareness':['reading.phonics.sound-boxes'],
  'Phonics':['reading.phonics.sound-boxes'],
  'Word construction':['reading.phonics.sound-boxes','universal.activity.labels'],
  'Reading comprehension':[], 'Writing and grammar':[]
 },
 'Science':{'Observation tools':['math.stats.data-table','universal.activity.labels']},
 'Social studies':{'Diagram tools':['universal.activity.labels']},
 'World languages':{'Word and label tools':['universal.activity.labels']},
 'Executive functioning':{'Time management':['study.core.timer']},
 'Universal tools':{'Labels and diagrams':['universal.activity.labels'],'Timers':['study.core.timer']}
};
function selectTopic(topic,ids){selectedTopic.value=topic;topicIds.value=ids;subject.value='';category.value='';course.value='';skillFilter.value='';collection.value='All tools';}
// Course labels describe tool applications, not approved curricula or assessments.
const courses={ 'Algebra': ['math.number.number-line','math.stats.data-table','universal.activity.labels'], 'Geometry': ['math.geometry.geoboard','math.number.number-line','universal.activity.labels'], 'Statistics': ['math.stats.data-table'], 'Reading & literacy': ['reading.phonics.sound-boxes','universal.activity.labels'] };
const skillOptions=computed(()=>[...new Set(tools.flatMap(t=>t.aliases.split(',').map(k=>k.trim())))].sort());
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
    sort: collection.value==='Recent'?'recent':sort.value,
    ...prefs.value,
  }).filter((t) => !favoritesOnly.value || prefs.value.favorites.includes(t.id)),
);
const extras = computed(
  () => !query.value && level.value !== '' && ranked.value.some((t) => !t.gradeMatch && !t.reason),
);
const shown = computed(() =>
  ranked.value.filter(t=>collection.value!=='Org-approved' && (!topicIds.value||topicIds.value.includes(t.id)) && (collection.value!=='Favorites'||prefs.value.favorites.includes(t.id)) && (collection.value!=='Recent'||prefs.value.recent.includes(t.id)) && (!course.value||courses[course.value].includes(t.id)) && (!skillFilter.value||t.aliases.includes(skillFilter.value)) && (collection.value!=='Recommended'||!extras.value||all.value||t.gradeMatch||t.reason)),
);
</script>
<style scoped>
.subject-navigation{margin:10px 0;font-size:12px}.subject-navigation summary{cursor:pointer;padding:7px 0;color:#245469;font-weight:650}.subject-navigation nav{border-left:2px solid #d5e6e5;padding-left:12px}.subject-navigation nav button{display:block;width:100%;text-align:left;margin:4px 0}.subject-navigation button[aria-pressed=true]{background:#c8eee2}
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
.library-sections{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:12px}.library-sections button{border:1px solid #bfd5df;border-radius:16px;background:white;font:inherit;font-size:12px;padding:6px 9px}.library-sections button[aria-pressed=true]{background:#d4f2e8;border-color:#258d7c}.collection-note{font-size:13px;line-height:1.6}

.more-filters{width:100%;font-size:12px}.more-filters summary{cursor:pointer;padding:8px 0;color:#246d68}.advanced-filters{display:flex;flex-wrap:wrap;gap:8px;padding:8px 0}.compact{background:transparent;border:0;padding:0}.compact .filters{display:grid;grid-template-columns:1fr 1fr;gap:8px}.compact .filters>label:first-child,.compact .more-filters{grid-column:1/-1}.compact .filters input,.compact .filters select{min-width:0;width:100%;font-size:12px;padding:8px}.compact .advanced-filters{display:grid;grid-template-columns:1fr 1fr}.compact .library-sections{gap:4px}.compact .library-sections button{padding:6px 8px;font-size:11px}.compact .results{display:block}.compact .results article{margin-bottom:9px;padding:10px;gap:6px}.compact .card-title{display:flex;align-items:center;gap:10px}.compact .card-title svg{width:76px;min-width:76px;height:58px;margin:0}.compact .tool-name strong{font-size:13px;line-height:1.35}.compact .tool-name small{font-size:10px;line-height:1.4;color:#56717f;margin-top:3px}.compact .tool-name small span{display:none}.compact .results article>span{display:none}.compact .results article>button{font-size:11px;padding:5px 9px;min-height:30px}.compact .results article>button:first-of-type{margin-left:auto}.compact .results article>button:last-of-type{order:0}
</style>
