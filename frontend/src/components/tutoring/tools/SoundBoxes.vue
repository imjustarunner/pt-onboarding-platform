<template>
  <div ref="activity" class="sound-boxes">
    <strong v-if="s.showWord" class="prompt">{{ s.word }}</strong>
    <p>Say each sound. Move one counter or spelling into each box.</p>
    <div class="slots">
      <button
        v-for="(tile, i) in s.slots"
        :key="i"
        :data-slot="i"
        :aria-label="'Sound box ' + (i + 1)"
        :disabled="!enabled"
        @click="place(i)"
      >
        {{ tile === 'counter' ? '●' : s.segments[tile] || '·' }}
      </button>
    </div>
    <div class="tool-controls sound-tiles" role="group" aria-label="Sound tiles">
      <button
        v-for="tile in tray"
        :key="tile.id"
        :disabled="!enabled"
        :aria-pressed="selected === tile.id"
        @pointerdown="pick($event, tile.id)"
        @pointerup="drop"
        @click="selected = tile.id"
        type="button"
      >
        {{ tile.text }}
      </button>
      <button type="button" :disabled="!enabled" :aria-pressed="selected === null" @click="selected = null">Erase sound</button>
    </div>
    <ToolControls><details v-if="host" open>
      <summary>Word and sounds</summary>
      <div class="tool-controls">
        <button
          v-for="(parts, word) in soundWords"
          :key="word"
          @click="send('setWord', { word, segments: parts })"
        >
          {{ word }}
        </button>
      </div>
      <form class="tool-controls" @submit.prevent="changeWord">
        <label>Word<input v-model.trim="word" maxlength="60" required /></label
        ><label
          >Spellings, one per sound<input v-model="segmentation" required placeholder="sh | i | p" /></label
        ><button type="submit">Use word</button>
      </form>
      <label
        ><input
          type="checkbox"
          :checked="s.showWord"
          @change="send('showWord', { visible: $event.target.checked })"
        />Show word prompt</label
      >
    </details></ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { ref, computed, watch } from 'vue';
import { soundWords } from '../../../config/teachingTools/manipulatives.js';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const activity = ref(null),
  selected = ref('counter'),
  word = ref(''),
  segmentation = ref('');
const tray = computed(() => [
  { id: 'counter', text: '● Sound counter' },
  ...props.s.segments.map((text, id) => ({ id, text })).reverse(),
]);
watch(
  [() => props.s.word, () => props.s.segments.join(' | ')],
  ([savedWord, savedSegments]) => {
    word.value = savedWord;
    segmentation.value = savedSegments;
    selected.value = 'counter';
  },
  { immediate: true },
);
function changeWord() {
  props.send('setWord', { word: word.value, segments: segmentation.value.split('|').map((v) => v.trim()) });
}
function place(i) {
  if (props.enabled) props.send('placeSound', { slot: i, tile: selected.value });
}
function pick(e, id) {
  selected.value = id;
  e.currentTarget.setPointerCapture?.(e.pointerId);
}
function drop(e) {
  const target = document.elementFromPoint?.(e.clientX, e.clientY)?.closest('[data-slot]');
  if (target && activity.value?.contains(target)) place(Number(target.dataset.slot));
}
</script>
<style scoped>
.sound-boxes {
  text-align: center;
  color: #173b48;
}
.prompt {
  font-size: 2rem;
}
.slots {
  display: flex;
  justify-content: center;
  gap: 4px;
  flex-wrap: wrap;
}
.slots button {
  width: 3.5rem;
  height: 3.5rem;
  background: #e5f5ec;
  border: 2px solid #79ada1;
  font-weight: bold;
  font-size: 1.4rem;
}
.tool-controls {
  justify-content: center;
}
.tool-controls button {
  touch-action: none;
}
.sound-boxes .sound-tiles [aria-pressed='true'] {
  background: #b7e5d7;
}
.sound-tiles {
  gap: 6px;
  padding: 0 8px;
}
.sound-tiles button {
  touch-action: none;
}
.sound-boxes details {
  text-align: left;
}
</style>
