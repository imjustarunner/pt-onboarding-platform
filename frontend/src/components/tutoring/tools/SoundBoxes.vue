<template>
  <div ref="activity" class="sound-boxes" :class="{ 'sound-boxes--listening': listening, 'sound-boxes--many': s.slots.length > 6 }">
    <header class="sound-prompt">
      <span class="sound-eyebrow">{{ listening ? 'Listen & map' : 'Sound mapping' }}</span>
      <strong v-if="s.showWord && !listening" class="prompt">{{ s.word }}</strong>
      <strong v-else class="prompt prompt--listen">Listen to the word</strong>
      <p>{{ listening ? 'Say it slowly. Move one counter for each sound.' : 'Say each sound. Move its spelling into a box.' }}</p>
    </header>

    <div class="sound-map" :class="{ 'is-blending': blending }" :style="{ '--sound-count': s.slots.length }" role="group" aria-label="Sound boxes">
      <div v-for="(tile, i) in s.slots" :key="i" class="sound-position">
        <button
          type="button"
          class="sound-slot"
          :class="{ 'is-filled': tile !== null, 'is-target': drag?.over === i, 'is-source': drag?.from === i && drag?.moved, 'has-counter': isCounter(tile) }"
          :data-slot="i"
          :aria-label="slotLabel(tile, i)"
          :aria-pressed="selectedSlot === i"
          :disabled="!enabled"
          @pointerdown.stop="startSlotDrag($event, i)"
          @pointermove.stop="moveDrag"
          @pointerup.stop="finishDrag"
          @pointercancel.stop="cancelDrag"
          @lostpointercapture="cancelDrag"
          @click.stop="slotClick(i)"
          @keydown.stop="slotKey($event, i)"
        ><span v-if="isCounter(tile)" class="sound-counter" aria-hidden="true"></span><span v-else-if="tile !== null" class="sound-grapheme">{{ s.segments[tile] }}</span><span v-else class="sound-empty" aria-hidden="true">·</span></button>
        <span class="sound-position-number" aria-hidden="true">{{ i + 1 }}</span>
      </div>
    </div>

    <div class="sound-bank" :class="{ 'is-return-target': drag?.returning }" data-sound-return>
      <span class="sound-bank-label">{{ listening ? 'Sound counters' : 'Spelling tiles' }}</span>
      <div class="sound-tiles" role="group" aria-label="Sound tiles">
        <button
          v-for="tile in tray"
          :key="tile.id"
          class="sound-tile"
          :class="{ 'is-counter': tile.id === 'counter', 'is-placed': tile.id !== 'counter' && s.slots.includes(tile.id), 'is-selected': selected === tile.id }"
          type="button"
          :aria-label="tile.id === 'counter' ? 'Choose a sound counter' : `Choose spelling ${tile.text}`"
          :aria-pressed="selected === tile.id"
          :disabled="!enabled"
          :data-sound-tile="tile.id"
          @pointerdown.stop="startTrayDrag($event, tile.id)"
          @pointermove.stop="moveDrag"
          @pointerup.stop="finishDrag"
          @pointercancel.stop="cancelDrag"
          @lostpointercapture="cancelDrag"
          @keydown.esc.stop.prevent="cancelDrag"
          @click.stop="chooseTile(tile.id)"
        ><span v-if="tile.id === 'counter'" class="sound-counter" aria-hidden="true"></span><span v-else>{{ tile.text }}</span></button>
        <span v-if="!listening" class="sound-bank-divider" aria-hidden="true"></span>
        <button type="button" class="sound-return" :class="{ 'is-selected': selected === null }" :disabled="!enabled" :aria-pressed="selected === null" aria-label="Return a sound to the tray" title="Return a sound: choose this, then choose a box" @click.stop="selected = null; selectedSlot = null">
          <span class="sound-sr-only">Erase sound</span>
        </button>
      </div>
    </div>

    <footer class="sound-footer">
      <span class="sound-step">1 <span>Say</span></span><span class="sound-step-line" aria-hidden="true"></span>
      <span class="sound-step">2 <span>Map</span></span><span class="sound-step-line" aria-hidden="true"></span>
      <button class="sound-blend" type="button" :disabled="!enabled || s.slots.every(tile => tile === null)" :class="{ 'is-blending': blending }" @click.stop="blend">3 <span>Blend</span></button>
    </footer>
    <p class="sound-help">{{ help }}</p>
    <span class="sound-sr-only" role="status" aria-live="polite">{{ announcement }}</span>

    <ToolControls>
      <section v-if="host" class="sound-inspector" aria-label="Sound mapping settings">
        <div class="sound-setting">
          <span class="sound-setting-label">Representation</span>
          <div class="sound-segmented" role="group" aria-label="Sound representation">
            <button type="button" :aria-pressed="!listening" @click="send('soundRepresentation', { representation: 'graphemes' })">Spellings</button>
            <button type="button" :aria-pressed="listening" @click="send('soundRepresentation', { representation: 'counters' })">Counters</button>
          </div>
          <small>{{ listening ? 'Listening practice. Written spellings stay out of view.' : 'A multi-letter spelling, such as sh, moves as one tile.' }}</small>
        </div>
        <section class="word-list" aria-label="Practice word list">
          <header><span class="sound-setting-label">Practice word list</span><small>{{ wordCountLabel }} offline suggestions</small></header>
          <textarea v-model="listText" rows="3" aria-label="Practice words" placeholder="ship, fish, rain, light…" maxlength="6500" />
          <div class="word-list-actions"><button type="button" @click="loadList()">Prepare list</button><select aria-label="Add word group" :value="''" @change="addGroup($event.target.value)"><option value="">Word groups…</option><option v-for="(_, group) in wordGroups" :key="group" :value="group">{{ group }}</option></select></div>
          <details class="phonics-collections" open><summary>Browse by sound &amp; spelling</summary>
            <div class="phonics-select"><label>Family<select v-model="collectionFamily" @change="collectionSound='';collectionKind=''" aria-label="Sound family"><option value="">All families</option><option v-for="family in phonicsFamilies" :key="family">{{family}}</option></select></label><label>Target sound<select v-model="collectionSound" @change="collectionKind=''" aria-label="Target sound"><option value="">All sounds</option><option v-for="sound in collectionSounds" :key="sound">{{sound}}</option></select></label></div>
            <label>Spelling type<select v-model="collectionKind" aria-label="Spelling type"><option value="">All spelling types</option><option v-for="kind in collectionKinds" :key="kind">{{kind}}</option></select></label>
            <input v-model="collectionQuery" type="search" placeholder="Search spelling patterns or words" aria-label="Search word collections" />
            <div class="phonics-sets"><article v-for="set in collectionMatches" :key="set.id"><div><strong>{{set.sound}} · {{set.pattern}}</strong><small>{{set.words.slice(0,5).join(', ')}} · {{set.words.length}} words</small></div><button type="button" @click="appendCollection(set.words)" :aria-label="'Add '+set.sound+' '+set.pattern">+ Add</button></article><small v-if="!collectionMatches.length">No matching collections.</small></div>
            <button v-if="collectionMatches.length>1" type="button" @click="appendCollection(collectionMatches.flatMap(c=>c.words))">Add all matching words</button>
            <small>Suggestions use common English pronunciations. Review before sharing.</small>
          </details>
          <p v-if="listError" class="sound-form-error" role="alert">{{ listError }}</p>
          <template v-if="wordList.length">
            <div class="word-list-progress"><strong>{{ reviewedCount }} / {{ wordList.length }} reviewed</strong><span>{{ activeIndex >= 0 ? activeIndex + 1 : 0 }} of {{ wordList.length }}</span></div>
            <div class="word-list-items"><button v-for="(entry,i) in wordList" :key="entry.word" type="button" :aria-current="i===activeIndex?'true':undefined" @click="selectWord(i)"><span>{{ entry.word }}</span><small>{{ entry.reviewed ? 'Ready' : entry.segments ? 'Review' : 'Needs mapping' }}</small></button></div>
            <div class="word-list-actions"><button type="button" :disabled="activeIndex<=0" @click="selectWord(activeIndex-1)">Previous</button><button type="button" :disabled="activeIndex>=wordList.length-1" @click="selectWord(activeIndex+1)">Next word</button></div>
          </template>
          <small>Only the current reviewed word is sent to the shared activity. This list stays in the tutor's open activity; keep a copy for later.</small>
        </section>
        <form class="sound-word-form" @submit.prevent="changeWord">
          <label>Word<input v-model.trim="word" maxlength="60" required autocomplete="off" aria-label="Word to map" @input="wordEdited" /></label>
          <button type="button" class="sound-suggest" @click="suggestWord">Suggest sound mapping</button>
          <p v-if="suggestionStatus" class="sound-suggestion" role="status">{{ suggestionStatus }}</p>
          <label>Spellings, one per sound<input v-model="segmentation" required autocomplete="off" placeholder="sh | i | p" :aria-describedby="segmentationHelpId" /></label>
          <div class="word-mapping-preview" aria-label="Mapping preview"><span v-for="(part,i) in draftParts" :key="i">{{ part }}</span></div>
          <small :id="segmentationHelpId">Use | between sounds. For split spellings, e.g. cake: c | a_e | k. Review pronunciation and spelling before use.</small>
          <p v-if="formError" class="sound-form-error" role="alert">{{ formError }}</p>
          <button class="sound-apply" type="submit">Review &amp; use word</button>
        </form>
        <label class="sound-visibility"><input type="checkbox" :checked="s.showWord" :disabled="listening" @change="send('showWord', { visible: $event.target.checked })" />Show word prompt</label>
      </section>
    </ToolControls>

    <Teleport to="body">
      <div v-if="drag?.moved" class="sound-drag-ghost" :class="{ 'sound-drag-ghost--counter': drag.tile === 'counter' || listening }" :style="{ left: `${drag.x}px`, top: `${drag.y}px` }" aria-hidden="true">
        <span v-if="drag.tile === 'counter' || listening" class="sound-counter"></span><span v-else>{{ s.segments[drag.tile] }}</span>
      </div>
    </Teleport>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { ref, computed, watch, onBeforeUnmount, useId } from 'vue';
import { phonicsFamilies, findPhonicsCollections, mergePracticeWords } from '../../../config/teachingTools/phonicsCollections.js';
import { suggestSounds, parseWordList, wordGroups, soundWordCount } from '../../../config/teachingTools/soundWordList.js';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const segmentationHelpId = `sound-segmentation-${useId()}`;
const activity = ref(null), selected = ref('counter'), selectedSlot = ref(null), word = ref(''), segmentation = ref('');
const drag = ref(null), announcement = ref(''), formError = ref(''), blending = ref(false);
const listText=ref(''), wordList=ref([]), activeIndex=ref(-1), listError=ref(''), suggestionStatus=ref('');
const collectionFamily=ref('Long vowels'), collectionSound=ref('Long A /eɪ/'), collectionKind=ref('Vowel teams'), collectionQuery=ref('');
const collectionSounds=computed(()=>[...new Set(findPhonicsCollections({family:collectionFamily.value}).map(c=>c.sound))]);
const collectionKinds=computed(()=>[...new Set(findPhonicsCollections({family:collectionFamily.value,sound:collectionSound.value}).map(c=>c.kind))]);
const collectionMatches=computed(()=>findPhonicsCollections({family:collectionFamily.value,sound:collectionSound.value,kind:collectionKind.value,query:collectionQuery.value}));
function appendCollection(words){try{listText.value=mergePracticeWords(listText.value,words);loadList();}catch(e){listError.value=e.message;}}
const wordCountLabel=new Intl.NumberFormat('en-US').format(soundWordCount);
const reviewedCount=computed(()=>wordList.value.filter(entry=>entry.reviewed).length);
const draftParts=computed(()=>segmentation.value.split('|').map(part=>part.trim()).filter(Boolean));
function suggestWord() {
  const parts=suggestSounds(word.value);
  segmentation.value=parts?.join(' | ') || '';
  suggestionStatus.value=parts ? 'Suggested spelling-to-sound mapping. Review before sharing.' : 'No reliable offline suggestion. Enter the sound spellings manually.';
}
function wordEdited() { activeIndex.value=wordList.value.findIndex(entry=>entry.word===word.value.toLowerCase()); suggestWord(); }
function loadList() {
  try { const entries=parseWordList(listText.value); if (!entries.length) throw new Error('Enter at least one word.'); const saved=new Map(wordList.value.map(row=>[row.word,row])); const previous=wordList.value[activeIndex.value]?.word; wordList.value=entries.map(row=>saved.get(row.word)?.reviewed?saved.get(row.word):row); listError.value=''; selectWord(Math.max(0,wordList.value.findIndex(row=>row.word===previous))); }
  catch(e) { listError.value=e.message; }
}
function addGroup(group) { if (!wordGroups[group]) return; appendCollection(wordGroups[group].split(' ')); }
function selectWord(index) { const entry=wordList.value[index]; if(!entry)return; activeIndex.value=index; word.value=entry.word; segmentation.value=entry.segments?.join(' | ') || ''; suggestionStatus.value=entry.reviewed?'Previously reviewed; edit if needed.':entry.segments?'Suggested mapping. Review before sharing.':'Enter spellings manually.'; formError.value=''; }
let ignoreClick = false, blendTimer, clickTimer;
const listening = computed(() => props.s.representation === 'counters');
const isCounter = tile => tile !== null && (tile === 'counter' || listening.value);
const tray = computed(() => listening.value
  ? [{ id: 'counter', text: 'Sound counter' }]
  : [...props.s.segments.map((text, id) => ({ id, text })).reverse(), { id: 'counter', text: 'Sound counter' }]);
const help = computed(() => !props.enabled ? 'Follow along with your tutor.'
  : selected.value === null ? 'Choose a box to return its tile to the tray.'
  : 'Drag a tile into a box, or choose a tile and then a box.');
watch([() => props.s.word, () => props.s.segments.join(' | ')], ([savedWord, savedSegments]) => {
  word.value = savedWord;
  segmentation.value = savedSegments;
  selected.value = 'counter';
  selectedSlot.value = null;
  formError.value = '';
  cancelDrag();
}, { immediate: true });
watch(listening, () => { selected.value = 'counter'; cancelDrag(); });
watch(() => props.enabled, value => { if (!value) cancelDrag(); });
function slotLabel(tile, i) {
  const contents = tile === null ? 'empty' : isCounter(tile) ? 'sound counter' : props.s.segments[tile];
  return `Sound box ${i + 1}, ${contents}`;
}
async function changeWord() {
  const parts = segmentation.value.split('|').map(value => value.trim());
  if (!word.value || parts.length > 12 || parts.some(part => !part || part.length > 12)) {
    formError.value = 'Enter a word and 1–12 sound spellings, separated by |.';
    return;
  }
  formError.value = '';
  try {
    const approvedWord=word.value, approvedIndex=activeIndex.value;
    const result=await props.send('setWord', { word: approvedWord, segments: parts });
    if(result===false || result===null) { formError.value='The word was not saved. Try again.'; return; }
    const entry=wordList.value[approvedIndex];
    if(entry?.word===approvedWord.toLowerCase()) wordList.value[approvedIndex]={...entry,segments:parts,reviewed:true};
    suggestionStatus.value='Reviewed word is on the whiteboard.';
  }
  catch (failure) { formError.value = failure?.message || 'The word could not be saved. Try again.'; }
}
function chooseTile(tile) {
  if (ignoreClick || !props.enabled) return;
  selected.value = tile;
  selectedSlot.value = null;
  announcement.value = tile === 'counter' ? 'Sound counter selected. Choose a sound box.' : `${props.s.segments[tile]} selected. Choose a sound box.`;
}
async function place(i, tile = selected.value, from = null) {
  if (!props.enabled || (from === i && tile !== null)) return;
  const details = { slot: i, tile };
  if (tile === 'counter' && from !== null) details.sourceSlot = from;
  try {
    const result = await props.send('placeSound', details);
    if (result === false || result === null) return;
  } catch { announcement.value = 'This sound could not be moved. Try again.'; return; }
  announcement.value = tile === null ? `Sound box ${i + 1} returned to the tray.`
    : `${tile === 'counter' || listening.value ? 'Counter' : props.s.segments[tile]} placed in sound box ${i + 1}.`;
}
function slotClick(i) {
  if (ignoreClick || !props.enabled) return;
  selectedSlot.value = i;
  return place(i);
}
function startTrayDrag(event, tile) {
  if (!props.enabled || (event.button !== undefined && event.button !== 0)) return;
  selected.value = tile;
  selectedSlot.value = null;
  startDrag(event, tile, null);
}
function startSlotDrag(event, i) {
  if (!props.enabled || props.s.slots[i] === null || (event.button !== undefined && event.button !== 0)) return;
  selectedSlot.value = i;
  startDrag(event, props.s.slots[i], i);
}
function startDrag(event, tile, from) {
  drag.value = { tile, from, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, over: null, returning: false, moved: false, pointerId: event.pointerId };
  event.currentTarget.setPointerCapture?.(event.pointerId);
}
function targetAt(x, y) {
  const element = document.elementFromPoint?.(x, y);
  if (!element || !activity.value?.contains(element)) return { slot: null, returning: false };
  const target = element.closest('[data-slot]');
  return { slot: target ? Number(target.dataset.slot) : null, returning: !!element.closest('[data-sound-return]') };
}
function moveDrag(event) {
  const d = drag.value;
  if (!d || (d.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== d.pointerId)) return;
  if (!props.enabled) return cancelDrag();
  d.x = event.clientX;
  d.y = event.clientY;
  d.moved ||= Math.hypot(d.x - d.startX, d.y - d.startY) > 4;
  const target = targetAt(d.x, d.y);
  d.over = target.slot;
  d.returning = d.from !== null && target.returning;
  if (d.moved) event.preventDefault();
}
async function finishDrag(event) {
  const d = drag.value;
  if (!d || (d.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== d.pointerId)) return;
  drag.value = null;
  if (!d.moved || !props.enabled) return;
  ignoreClick = true;
  clearTimeout(clickTimer);
  clickTimer = setTimeout(() => { ignoreClick = false; }, 80);
  const target = targetAt(event.clientX, event.clientY);
  if (target.slot !== null) await place(target.slot, d.tile, d.from);
  else if (target.returning && d.from !== null) await place(d.from, null);
}
function cancelDrag() { drag.value = null; }
function slotKey(event, i) {
  if (!props.enabled) return;
  const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (direction) {
    event.preventDefault();
    const next = Math.max(0, Math.min(props.s.slots.length - 1, i + direction));
    if (event.shiftKey && props.s.slots[i] !== null) place(next, props.s.slots[i], i);
    activity.value?.querySelector(`[data-slot="${next}"]`)?.focus();
  } else if (['Backspace', 'Delete'].includes(event.key)) {
    event.preventDefault();
    place(i, null);
  } else if (event.key === 'Escape') {
    cancelDrag();
    selectedSlot.value = null;
  }
}
function blend() {
  if (!props.enabled) return;
  blending.value = true;
  clearTimeout(blendTimer);
  blendTimer = setTimeout(() => { blending.value = false; }, 1200);
  announcement.value = 'Blend the sounds together. Read the word to your tutor.';
}
onBeforeUnmount(() => { clearTimeout(blendTimer); clearTimeout(clickTimer); });
</script>
<style scoped>
.sound-boxes{--sound-ink:#193b4a;--sound-teal:#167d79;--sound-border:#c8d7d9;position:relative;container-type:inline-size;color:var(--sound-ink);text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-width:0;padding:4px 10px;box-sizing:border-box;font-family:inherit}
.sound-prompt{display:flex;flex-direction:column;align-items:center;gap:4px;margin:0}
.sound-eyebrow{line-height:1.2;font-size:10px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#5b7c80}
.prompt{font-size:clamp(24px,7.4cqw,36px);font-weight:650;letter-spacing:.015em;line-height:1.12;color:var(--sound-ink)}
.prompt--listen{font-size:clamp(20px,5cqw,30px)}
.sound-boxes .sound-prompt p{font-size:clamp(10px,2.6cqw,12px);line-height:1.4;margin:0;color:#668086}
.sound-map{position:relative;display:grid;grid-template-columns:repeat(var(--sound-count),minmax(0,1fr));gap:10px;width:min(100%,calc(var(--sound-count) * 68px));max-width:100%;align-items:start}
.sound-map.is-blending::after{content:"";position:absolute;bottom:-5px;left:2px;right:2px;height:2px;border-radius:3px;background:#5b9e8b;transform-origin:left;animation:sound-sweep 1.2s ease-out both}
.sound-position{min-width:0;display:flex;flex-direction:column;align-items:center;gap:7px}
.sound-boxes .sound-slot{width:100%;aspect-ratio:1;min-height:0;padding:0;border:1.5px solid var(--sound-border);border-bottom-width:3px;border-radius:12px;background:linear-gradient(180deg,#ffffff,#f5f9f9);box-shadow:0 2px 5px #133b4707;color:var(--sound-ink);display:flex;align-items:center;justify-content:center;touch-action:none;cursor:crosshair;transition:background .12s,border-color .12s,box-shadow .12s;outline-offset:3px}
.sound-boxes .sound-slot.is-filled{border-color:#88b6b1;background:#edf6f4;cursor:grab}
.sound-boxes .sound-slot.is-target{background:#d9f0eb;border-color:var(--sound-teal);box-shadow:0 0 0 3px #1c857727}
.sound-boxes .sound-slot.is-source{opacity:.4}
.sound-boxes .sound-slot:disabled{opacity:1;cursor:default}
.sound-grapheme{font-size:clamp(17px,7cqw,36px);line-height:1;font-weight:650;letter-spacing:.01em;pointer-events:none}
.sound-boxes--many .sound-grapheme{font-size:clamp(12px,3.4cqw,22px)}
.sound-empty{color:#b8cbcd;font-size:24px;font-weight:400;pointer-events:none}
.sound-position-number{font-size:10px;line-height:1;color:#91a5a8;font-weight:600}
.sound-counter{width:28px;aspect-ratio:1;display:block;border-radius:50%;background:radial-gradient(circle at 34% 27%,#76b7a7,#298f82 65%,#19695f);box-shadow:inset 0 0 0 1px #ffffff42,inset 0 -3px 2px #0c655525,0 2px 3px #173b4b19;pointer-events:none}
.sound-slot .sound-counter{width:min(54%,42px)}
.sound-bank{display:flex;flex-direction:column;align-items:center;gap:6px;max-width:100%;padding:7px 12px 9px;border:1px solid #e1e9e9;border-radius:14px;background:#f8fafab3;transition:background .12s,border-color .12s}
.sound-bank.is-return-target{background:#e3f2ee;border-color:#71b4a8}
.sound-bank-label{font-size:9px;letter-spacing:.1em;text-transform:uppercase;font-weight:700;color:#7b9296}
.sound-tiles{display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap}
.sound-boxes .sound-tile{min-width:40px;height:36px;min-height:0;display:flex;align-items:center;justify-content:center;padding:0 10px;border:1px solid #ccdadc;border-bottom-width:3px;border-radius:9px;background:#fff;font-size:21px;font-weight:650;line-height:1;box-shadow:0 2px 2px #153c4a08;color:var(--sound-ink);touch-action:none;cursor:grab;user-select:none}
.sound-boxes .sound-tile:hover:not(:disabled){background:#f0f8f6;border-color:#78aaa2}
.sound-boxes .sound-tile.is-selected{border-color:#288d81;background:#e6f3ef;box-shadow:0 0 0 2px #258d8014}
.sound-boxes .sound-tile.is-placed{color:#668981;border-style:dashed;border-bottom-width:1px;background:#f0f5f3;box-shadow:none}
.sound-boxes .sound-tile.is-counter{min-width:43px;padding:0 9px;background:transparent;border-color:transparent;box-shadow:none}
.sound-boxes .sound-tile.is-counter.is-selected{background:#e3f0ec;border-color:#7fb1a7;border-style:solid}
.sound-boxes .sound-tile:disabled{opacity:.72;cursor:default}
.sound-bank-divider{width:1px;height:24px;background:#dce5e5;margin:0 2px}
.sound-boxes .sound-return{border:0;min-width:30px;min-height:30px;padding:3px 5px;background:transparent;color:#8b9e9e;font-size:22px;line-height:1;cursor:pointer}
.sound-boxes .sound-return::before{content:"↶"}.sound-boxes .sound-return.is-selected{background:#e0eeea;color:#176e63}
.sound-footer{display:flex;gap:12px;align-items:center;font-size:10px;color:#7c9699}
.sound-step,.sound-blend{display:flex;gap:5px;align-items:center}
.sound-step{font-size:9px;font-weight:700}
.sound-step span{font-size:11px;font-weight:500}
.sound-step-line{width:20px;height:1px;background:#d4e1e2}
.sound-boxes .sound-blend{border:0;border-radius:20px;padding:4px 9px;background:#e8f2ef;line-height:1;min-height:0;color:#2c786c;font-size:10px;font-weight:700}
.sound-blend span{font-size:11px;font-weight:600}
.sound-boxes .sound-blend.is-blending{animation:sound-blend-pulse 1.2s ease-in-out}
.sound-boxes p.sound-help{font-size:10px;line-height:1.4;color:#8aa0a2;margin:0;max-width:320px}
.sound-inspector{display:flex;flex-direction:column;gap:18px;width:100%;padding:6px 0;text-align:left;color:#244954}
.sound-setting{display:flex;flex-direction:column;gap:8px}
.sound-setting-label{font-size:11px;font-weight:700;letter-spacing:.02em;color:#395e68}
.sound-inspector small{font-size:11px;line-height:1.5;color:#759097}
.sound-segmented{display:flex;gap:3px;padding:3px;background:#e9f0ef;border-radius:9px}
.sound-inspector .sound-segmented button{flex:1;border:0;background:transparent;color:#6c8488;border-radius:6px;font-size:12px;padding:7px 8px;min-height:0}
.sound-inspector .sound-segmented button[aria-pressed=true]{background:#fff;color:#216d65;box-shadow:0 1px 3px #254e4714}
.sound-presets{display:flex;flex-wrap:wrap;gap:6px}
.sound-inspector .sound-presets button{padding:6px 10px;min-height:30px;font-size:12px;background:#fff;border:1px solid #d4e2e1;border-radius:7px}
.sound-inspector .sound-presets button[aria-pressed=true]{background:#e7f4ef;color:#216e60;border-color:#8dbeb3}
.sound-word-form{display:flex;flex-direction:column;gap:10px}
.sound-word-form label{display:flex;flex-direction:column;gap:5px;font-size:11px;font-weight:600}
.sound-word-form input{box-sizing:border-box;width:100%;min-width:0;border:1px solid #c5d7d6;border-radius:7px;padding:8px 10px;font-size:13px;color:#284f58;background:#fff}
.sound-inspector .sound-apply{align-self:flex-start;padding:7px 13px;min-height:32px;background:#1b756b;color:white;border:1px solid #1b756b;border-radius:7px;font-size:12px;font-weight:600}
.sound-visibility{display:flex;gap:8px;align-items:center;font-size:12px}
.sound-visibility input{accent-color:#19786c}
.sound-form-error{font-size:11px;color:#a63f45;margin:0}
.sound-sr-only{position:absolute;top:0;left:0;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.sound-boxes button:focus-visible,.sound-inspector button:focus-visible,.sound-inspector input:focus-visible{outline:3px solid #2f9287;outline-offset:3px}
.sound-drag-ghost{position:fixed;z-index:2147480000;transform:translate(-50%,-60%) rotate(-4deg);display:flex;align-items:center;justify-content:center;min-width:54px;height:56px;padding:0 14px;border:1.5px solid #4f9b90;border-bottom-width:4px;border-radius:10px;background:#effaf5;box-shadow:0 9px 24px #153c4b2e;color:#214c4c;font:650 27px/1 system-ui,sans-serif;pointer-events:none;user-select:none}
.sound-drag-ghost--counter{min-width:0;width:44px;height:44px;padding:0;border:0;background:transparent;box-shadow:none}
.sound-drag-ghost--counter .sound-counter{width:42px}
@keyframes sound-sweep{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes sound-blend-pulse{0%,100%{box-shadow:0 0 0 0 #2d8c7c00}40%{box-shadow:0 0 0 7px #2d8c7c20}}
@container (max-width:330px){.sound-boxes{gap:10px}.sound-map{gap:6px}.sound-slot{border-radius:8px}.sound-bank{padding:8px 10px}.sound-tiles{gap:5px}.sound-boxes .sound-tile{min-width:35px;height:36px;padding:0 9px;font-size:20px}.sound-help{font-size:9px}.sound-boxes--many .sound-grapheme{font-size:14px}}
@media(prefers-reduced-motion:reduce){.sound-boxes *{transition:none!important;animation:none!important}}

.word-list{display:grid;gap:9px;border-bottom:1px solid #dce8e5;padding-bottom:14px}.word-list header,.word-list-progress{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}.word-list header small,.word-list-progress span,.word-list>small{font-size:10px;color:#627d84}.word-list textarea{width:100%;box-sizing:border-box;resize:vertical;min-height:64px;padding:10px;border:1px solid #c5d7d6;border-radius:8px;background:white;color:#284f58;font:inherit;font-size:12px}.word-list-actions{display:flex;gap:6px;flex-wrap:wrap}.word-list-actions>*{flex:1;min-width:0}.word-list-progress strong{font-size:11px;color:#215e54}.word-list-items{max-height:186px;overflow:auto;display:grid;gap:4px}.word-list-items button{display:flex;justify-content:space-between;gap:8px;text-align:left}.word-list-items button[aria-current=true]{border-color:#348c81;background:#e7f5ef}.word-list-items small{color:#657f85;font-size:10px}.sound-suggestion{margin:0;background:#f1f8f5;border:1px solid #d7e7e2;border-radius:7px;padding:8px;font-size:11px;color:#2d6a61}.word-mapping-preview{display:flex;gap:4px;flex-wrap:wrap}.word-mapping-preview span{background:#dceef6;border:1px solid #b0cfde;color:#204552;border-radius:5px;font-size:14px;padding:5px 8px;font-weight:600}.sound-suggest{align-self:flex-start;font-size:11px}
.phonics-collections{border:1px solid #d3e3e5;border-radius:9px;padding:10px;margin:8px 0;display:grid;gap:8px}.phonics-collections summary{font-weight:700;color:#1a655e}.phonics-select{display:grid;grid-template-columns:1fr 1fr;gap:6px}.phonics-select label{display:grid!important;gap:3px;min-width:0}.phonics-select select,.phonics-collections input{width:100%;min-width:0}.phonics-sets{display:grid;gap:4px;max-height:215px;overflow:auto}.phonics-sets article{display:flex;align-items:center;gap:8px;padding:6px;border:1px solid #e2e9eb;border-radius:6px;background:#fff}.phonics-sets article div{flex:1;min-width:0;display:grid;gap:3px}.phonics-sets article strong{font-size:12px}.phonics-sets article small{font-size:11px;color:#58737c}.phonics-sets button{white-space:nowrap}.phonics-collections>small{color:#58737c}
</style>
