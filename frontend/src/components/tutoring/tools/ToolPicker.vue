<template>
  <section class="picker" :class="{ compact }" aria-label="Teaching tools">
    <header class="picker-heading"><div><strong>Teaching Tools</strong><small>Find, preview and insert a tool.</small></div><span class="picker-count">{{ tools.length }} tools</span></header>
    <nav class="library-sections" aria-label="Tool collections"><button v-for="tab in ['Recommended','Favorites','Recent','Org-approved','All tools']" :key="tab" :aria-pressed="collection===tab" @click="collection=tab">{{tab}}</button></nav>
    <details class="subject-navigation" open>
      <summary>Browse subjects and skills</summary>
      <nav aria-label="Subjects and skills">
        <details v-for="(topics, family) in subjectGroups" :key="family">
          <summary>{{family}}</summary>
          <button v-for="(ids, topic) in topics" v-show="ids.length" :key="topic" :aria-pressed="selectedTopic===topic" @click="selectTopic(topic, ids)">{{topic}} <small>{{ids.length}}</small></button>
        </details>
      </nav>
      <button v-if="selectedTopic" @click="selectedTopic='';topicIds=null">Clear {{selectedTopic}} filter</button>
    </details>
    <div class="filters">
      <label
        >Find a tool<input v-model.trim="query" type="search" placeholder="Search tools, skills or subjects…" aria-label="Search tools"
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
    <div class="picker-result-heading"><span>{{shown.length}} {{shown.length===1?'tool':'tools'}}{{selectedTopic?' · '+selectedTopic:''}}</span><button v-if="hasFilters" type="button" class="clear-filter" @click="resetFilters">Reset filters</button></div>
    <p v-if="collection==='Org-approved'" class="collection-note">No organization approval catalog is connected. These built-in tools are available under All tools.</p><p v-else-if="!shown.length" role="status">No tools match these filters. <button type="button" @click="resetFilters();collection='All tools'">Browse all tools</button></p><div class="results">
      <article v-for="tool in shown" :key="tool.id">
        <div class="card-title">
          <ToolIllustration :id="tool.id" />
          <div class="tool-name"><strong>{{ tool.title }}</strong
          ><small
            >{{ tool.category }} · Grades {{ tool.min || 'K' }}–{{ tool.max }}
            <span v-if="tool.reason">{{ tool.reason }}</span><span v-else-if="level!=='' && !tool.gradeMatch" class="outside-grade">Outside suggested grade</span></small
          ></div>
        </div>
        <button
          type="button"
          v-if="preferenceKey"
          :aria-pressed="prefs.favorites.includes(tool.id)"
          class="favorite-action" :aria-label="'Favorite ' + tool.title"
          @click="favorite(tool.id)"
        >
          {{ prefs.favorites.includes(tool.id) ? '★' : '☆' }}
        </button>
        <button
          type="button"
          :disabled="disabled"
          :class="{ placeable }" class="insert-action"
          @pointerdown="beginPlacement($event, tool.id)"
          @pointerup="finishPlacement($event)"
          @pointercancel="drag = null"
          @click="choose(tool.id)"
          :aria-label="actionLabel + ' ' + tool.title"
        >
          <span aria-hidden="true">＋</span> {{ actionLabel }}
        </button>
        <span class="tool-description">{{ tool.description }}</span>
        <button
          type="button"
          class="preview-action" :aria-expanded="preview?.toolId === tool.id"
          :aria-label="'Preview ' + tool.title"
          @click="togglePreview(tool.id, $event.currentTarget)"
        >
          Preview
        </button>
      </article>
    </div>
    <dialog ref="dialog" class="preview-dialog" aria-labelledby="tool-preview-title" @close="closePreview" @keydown.tab="keepDialogFocus">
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
import { keepDialogFocus } from '../../../utils/keepDialogFocus.js';
import TeachingToolActivity from './TeachingToolActivity.vue';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { gradeNumber, ids, searchTools, tools } from '../../../config/teachingTools/catalog.js';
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
const subjectGroups=Object.fromEntries(['Mathematics','Reading','Study skills','Universal activities'].map(subject=>[subject,Object.fromEntries([...new Set(tools.filter(t=>t.subject===subject).map(t=>t.category))].sort().map(category=>[category,tools.filter(t=>t.subject===subject&&t.category===category).map(t=>t.id)]))]));
subjectGroups.Science={'Observation & labeling':['math.stats.data-table','universal.activity.labels']};
subjectGroups['Social studies']={'Maps & diagrams':['universal.activity.labels']};
subjectGroups['World languages']={'Word building & labeling':['reading.phonics.word-builder','reading.writing.sentence-builder','universal.activity.labels']};
function selectTopic(topic,ids){selectedTopic.value=topic;topicIds.value=ids;subject.value='';category.value='';course.value='';skillFilter.value='';collection.value='All tools';}
// Course labels describe tool applications, not approved curricula or assessments.
const courses={
 'Algebra I':['math.algebra.tiles','math.algebra.equation-balance','math.geometry.coordinate-plane','math.number.number-line','math.stats.data-table'],
 'Algebra II':['math.algebra.tiles','math.algebra.equation-balance','math.geometry.coordinate-plane','math.stats.data-table'],
 'Geometry':['math.geometry.geoboard','math.geometry.coordinate-plane','universal.activity.labels'],
 'Statistics':['math.stats.data-table','math.geometry.coordinate-plane'],
 'Reading & literacy':tools.filter(t=>t.subject==='Reading').map(t=>t.id)
};
const skillOptions=computed(()=>[...new Set(tools.flatMap(t=>t.aliases.split(',').map(k=>k.trim())))].sort());
const preview = ref(null),
  previewError = ref('');
const dialog = ref(null);
let previewTrigger;
const reviewedSoundWord = ref(null);
const selectedTool = computed(() => tools.find((t) => t.id === preview.value?.toolId));
async function togglePreview(id, trigger) {
  previewTrigger = trigger;
  previewError.value = '';
  preview.value = createInstance(id, 'demonstrate', id==='universal.activity.labels'?'universal-diagram':undefined);
  if (id === ids.sounds && reviewedSoundWord.value) {
    previewAction({revision: 0, action: 'setWord', ...reviewedSoundWord.value});
  }
  await nextTick();
  dialog.value?.showModal?.();
}
function closePreview() {
  if (dialog.value?.open) return;
  preview.value = null;
  const trigger = previewTrigger;
  previewTrigger = null;
  void nextTick(() => trigger?.focus());
}
function previewAction(cmd) {
  try {
    preview.value = applyToolAction(JSON.parse(JSON.stringify(preview.value)), cmd, { host: true });
    if (preview.value.toolId === ids.sounds && cmd.action === 'setWord') {
      reviewedSoundWord.value = {word: preview.value.word, segments: [...preview.value.segments]};
    }
    previewError.value = '';
  } catch (e) {
    previewError.value = e.message;
    return false;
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
  const point = { x: e.clientX, y: e.clientY };
  const soundWord = start.id === ids.sounds && reviewedSoundWord.value;
  if (soundWord) emit('place', start.id, point, soundWord);
  else emit('place', start.id, point);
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
  if (id === ids.sounds && reviewedSoundWord.value) emit('choose', id, reviewedSoundWord.value);
  else emit('choose', id);
}
const categories = computed(() =>
  [
    ...new Set(tools.filter((t) => !subject.value || t.subject === subject.value).map((t) => t.category)),
  ].sort(),
);
watch(subject, () => { category.value = ''; if(subject.value){selectedTopic.value='';topicIds.value=null;} });
watch(query, value=>{if(value){selectedTopic.value='';topicIds.value=null;}});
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
const hasFilters=computed(()=>Boolean(query.value||subject.value||category.value||course.value||skillFilter.value||selectedTopic.value||favoritesOnly.value));
function resetFilters(){query.value='';subject.value='';category.value='';course.value='';skillFilter.value='';selectedTopic.value='';topicIds.value=null;favoritesOnly.value=false;all.value=false;sort.value='recommended';collection.value='Recommended';}
const extras = computed(
  () => !query.value && level.value !== '' && ranked.value.some((t) => !t.gradeMatch && !t.reason),
);
const shown = computed(() =>
  ranked.value.filter(t=>collection.value!=='Org-approved' && (!topicIds.value||topicIds.value.includes(t.id)) && (collection.value!=='Favorites'||prefs.value.favorites.includes(t.id)) && (collection.value!=='Recent'||prefs.value.recent.includes(t.id)) && (!course.value||courses[course.value].includes(t.id)) && (!skillFilter.value||t.aliases.split(',').map(k=>k.trim()).includes(skillFilter.value)) && (collection.value!=='Recommended'||!extras.value||all.value||t.gradeMatch||t.reason)),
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

/* Compact, scan-friendly tool rows; the actual tool preview stays separate. */
.picker-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:12px}.picker-heading>div{display:grid;gap:4px}.picker-heading strong{font-size:16px;font-weight:650;letter-spacing:-.3px;color:#173f50}.picker-heading small,.picker-count{font-size:11px;color:#6f8a96}.picker-count{white-space:nowrap;border:1px solid #d7e4e6;background:#f4f8f8;padding:5px 7px;border-radius:6px}.picker-result-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:#66818c;margin-top:11px}.picker .clear-filter{border:0;background:transparent;padding:3px;color:#176e69;font-size:11px}.subject-navigation nav button{display:flex;justify-content:space-between;align-items:center;font-size:11px;gap:4px;border-color:transparent;background:#f4f8f8}.subject-navigation nav button small{color:#719098}.compact .library-sections{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px}.compact .library-sections button{border-radius:7px;background:#f6f9fa;border-color:#dce7ea;font-size:10px;font-weight:600}.compact .library-sections button[aria-pressed=true]{background:#e1f2ed;border-color:#8dbdb3;color:#1b6c5e}.compact .results article{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'title star' 'title insert' 'preview insert';align-items:center;gap:5px 7px;padding:9px;margin-bottom:6px;border-radius:9px;background:white;border-color:#d8e5e8;transition:border-color .15s}.compact .results article:hover{border-color:#91bdb9}.compact .card-title{grid-area:title;display:flex;gap:8px;min-width:0}.compact .card-title svg{width:64px;min-width:64px;height:46px;border:1px solid #e4eded;background:#f7fbfa}.compact .tool-name strong{display:block;font-size:12px;line-height:1.35}.compact .tool-name small{font-size:10px}.compact .tool-name small span{display:block;font-size:9px;color:#387f72}.compact .results article>button.favorite-action{grid-area:star;padding:2px 6px;min-height:22px;margin:0;justify-self:end;border:0;background:transparent;font-size:17px;color:#69878e}.compact .results article>button.favorite-action[aria-pressed=true]{color:#b07d24}.compact .results article>button.insert-action{grid-area:insert;font-size:10px;min-height:28px;padding:5px 8px;white-space:nowrap;background:#196d68;color:#fff;border:1px solid #196d68;justify-self:end}.compact .insert-action span{display:inline;width:auto;font-size:12px}.compact .results article>button.preview-action{grid-area:preview;justify-self:start;margin-left:72px;padding:2px 0;border:0;background:transparent;font-size:10px;min-height:20px;color:#497884}.compact .results article>span.tool-description{display:none}.compact .filters label{font-size:10px;color:#587783}.compact .filters select,.compact .filters input{border-color:#d2e0e3;border-radius:7px;background:#fbfdfd}.compact .filters input[type=search]{font-size:12px;background:#fff;padding:10px}
.compact .outside-grade{color:#708795!important}.subject-navigation>nav{max-height:205px;overflow:auto;scrollbar-width:thin}.subject-navigation>nav details{border-bottom:1px solid #e0eaeb}.compact .subject-navigation summary{font-size:11px}.compact .results article .tool-name{min-width:0}.picker .results article:focus-within{border-color:#8dbdb3}.picker .subject-navigation{margin:5px 0 10px}.picker .subject-navigation nav button[aria-pressed=true]{background:#dcefe9;border-color:#a0cabd}.compact .results article .card-title svg{width:66px;min-width:66px}.compact .results article .preview-action{margin-left:74px}
</style>
