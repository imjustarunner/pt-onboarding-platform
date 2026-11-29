<template>
  <div class="blocks">
    <ToolControls tray><div class="tool-controls" aria-label="Block tray">
      <button
        v-for="(value, i) in blockValues"
        :key="value"
        :disabled="!enabled"
        @pointerdown="begin($event, { value })"
        @pointerup="drop"
        @click="add(value)"
      >
        {{ names[i] }}
      </button>
    </div></ToolControls>
    <svg
      ref="mat"
      viewBox="0 0 600 250"
      aria-label="Place value mat"
      @pointermove="move"
      @pointerup="drop"
      @pointercancel="holding = null"
    >
      <g v-for="(label, i) in ['Thousands', 'Hundreds', 'Tens', 'Ones']" :key="label">
        <path :d="'M' + i * 150 + ' 0v250'" stroke="#bdd7d8" />
        <text :x="i * 150 + 75" y="18" text-anchor="middle">{{ label }}</text>
      </g>
      <g
        v-for="block in s.blocks"
        :key="block.id"
        :transform="position(block)"
        role="button"
        tabindex="0"
        :aria-label="names[blockValues.indexOf(block.value)] + ' ' + block.id"
        :aria-pressed="selected.includes(block.id)"
        @pointerdown="begin($event, block)"
        @keydown.enter.prevent="toggle(block.id)"
        @keydown.space.prevent="toggle(block.id)"
        @keydown="nudge($event, block)"
      >
        <path v-if="block.value === 1000" d="M0 0l7 -7h40v40l-7 7V0Z" fill="#33847a" stroke="#22595d" />
        <rect
          :width="width(block)"
          :height="block.value >= 100 ? 40 : 4"
          :fill="colors[blockValues.indexOf(block.value)]"
          :stroke="selected.includes(block.id) ? '#162a51' : '#48676c'"
          :stroke-width="selected.includes(block.id) ? 2 : 1"
        />
        <path
          v-for="n in block.value >= 10 ? 9 : 0"
          :key="n"
          :d="
            'M' +
            4 * n +
            ' 0v' +
            (block.value >= 100 ? 40 : 4) +
            (block.value >= 100 ? ' M0 ' + 4 * n + 'h40' : '')
          "
          stroke="#ffffffb0"
          stroke-width=".7"
        />
        <rect
          x="-3"
          y="-4"
          :width="Math.max(15, width(block) + 6)"
          :height="block.value >= 100 ? 48 : 16"
          fill="transparent"
        />
      </g>
    </svg>
    <ToolControls><div class="tool-controls">
      <output>Total {{ s.blocks.reduce((sum, b) => sum + b.value, 0) }}</output
      ><button :disabled="!enabled || tradeIds.length !== 10" @click="trade">Trade ten</button
      ><button :disabled="!enabled || selected.length !== 1" @click="split">Break apart</button
      ><button
        v-if="host"
        :disabled="selected.length !== 1"
        @click="send('removeBlock', { id: selected[0] })"
      >
        Remove selected
      </button>
    </div></ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { ref, watch, computed } from 'vue';
import { blockValues } from '../../../config/teachingTools/manipulatives.js';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const names = ['Unit', 'Rod', 'Flat', 'Thousand cube'],
  colors = ['#e5ae53', '#53b3a5', '#6a9bd0', '#75ae8c'];
const mat = ref(null),
  holding = ref(null),
  selected = ref([]);
let suppress = false;
const width = (b) => (b.value === 1 ? 4 : 40);
const clamp = (v) => Math.min(96, Math.max(0, Math.round(v)));
function point(e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(mat.value.getScreenCTM().inverse());
  return { x: p.x / 5.8, y: (p.y - 26) / 2 };
}
function position(b) {
  const pos = (holding.value?.id === b.id && holding.value.point) || b;
  return 'translate(' + pos.x * 5.8 + ' ' + (26 + pos.y * 2) + ')';
}
function begin(e, b) {
  if (!props.enabled) return;
  suppress = false;
  holding.value = { ...b, startX: e.clientX, startY: e.clientY };
  e.currentTarget.setPointerCapture(e.pointerId);
}
function move(e) {
  if (holding.value?.id) holding.value.point = point(e);
}
function toggle(id) {
  if (!props.enabled) return;
  selected.value = selected.value.includes(id)
    ? selected.value.filter((v) => v !== id)
    : [...selected.value, id];
}
function drop(e) {
  const b = holding.value;
  holding.value = null;
  if (!b || !props.enabled) return;
  if (Math.hypot(b.startX - e.clientX, b.startY - e.clientY) < 4) {
    if (b.id) toggle(b.id);
    return;
  }
  suppress = true;
  const p = point(e);
  if (p.x < 0 || p.x > 104 || p.y < 0 || p.y > 110) return;
  props.send(b.id ? 'moveBlock' : 'placeBlock', { id: b.id, value: b.value, x: clamp(p.x), y: clamp(p.y) });
}
function add(value) {
  if (!suppress && props.enabled) {
    const i = props.s.blocks.length;
    props.send('placeBlock', {
      value,
      x: clamp(80 - blockValues.indexOf(value) * 25 + (i % 5) * 2),
      y: clamp(8 + (Math.floor(i / 5) % 5) * 12),
    });
  }
  suppress = false;
}
function nudge(e, b) {
  const delta = { ArrowUp: [0, -2], ArrowDown: [0, 2], ArrowRight: [2, 0], ArrowLeft: [-2, 0] }[e.key];
  if (delta && props.enabled) {
    e.preventDefault();
    props.send('moveBlock', { id: b.id, x: clamp(b.x + delta[0]), y: clamp(b.y + delta[1]) });
  }
}
const tradeIds = computed(() => {
  if (selected.value.length) {
    const blocks=props.s.blocks.filter(b=>selected.value.includes(b.id));
    return blocks.length===10 && blocks.every(b=>b.value===blocks[0].value && b.value<1000) ? blocks.map(b=>b.id) : [];
  }
  for(const value of [1,10,100]) { const matches=props.s.blocks.filter(b=>b.value===value);if(matches.length>=10)return matches.slice(0,10).map(b=>b.id); }
  return [];
});
function trade() {
  props.send('tradeBlocks', { ids: [...tradeIds.value] });
}
function split() {
  props.send('splitBlock', { id: selected.value[0] });
}
watch(
  () => props.s.blocks,
  (blocks) => {
    selected.value = selected.value.filter((id) => blocks.some((b) => b.id === id));
  },
);
</script>
<style scoped>
.blocks svg {
  display: block;
  width: 100%;
  background: #eff8f5;
  border-radius: 12px;
  touch-action: none;
}
.blocks svg text {
  fill: #2b6064;
  font: 600 12px sans-serif;
}
.blocks svg [role='button'] {
  cursor: grab;
}
.blocks button {
  touch-action: none;
}
.blocks output {
  font-weight: 700;
  margin-right: auto;
}
</style>
