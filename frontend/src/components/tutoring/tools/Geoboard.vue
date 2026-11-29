<template>
  <div>
    <svg
      ref="grid"
      viewBox="-0.5 -0.5 7 7"
      aria-label="Geoboard pegs and bands"
      :style="{ '--board-color': s.boardColor }"
      @pointermove="preview"
      @pointerup="finish"
      @pointercancel="drag = null"
    >
      <g :transform="'scale(' + scale + ')'">
        <circle
          v-for="n in s.size * s.size"
          :key="n"
          :cx="x(n - 1)"
          :cy="y(n - 1)"
          r=".12"
          :fill="s.pegColor"
          stroke="#fff"
          stroke-opacity=".8"
          stroke-width=".035"
        />
        <g v-for="band in s.bands" :key="band.id">
          <polygon
            :points="points(band)"
            :fill="band.color"
            fill-opacity=".20"
            :stroke="band.color"
            stroke-width=".12"
            stroke-linejoin="round"
          />
          <line
            v-for="(p, i) in shownPegs(band)"
            :key="'edge' + i"
            :x1="x(p)"
            :y1="y(p)"
            :x2="x(shownPegs(band)[(i + 1) % shownPegs(band).length])"
            :y2="y(shownPegs(band)[(i + 1) % shownPegs(band).length])"
            stroke="transparent"
            stroke-width=".4"
            @pointerdown="start($event, band, i, 'addVertex')"
          />
          <circle
            v-for="(p, i) in shownPegs(band)"
            :key="i"
            :cx="x(p)"
            :cy="y(p)"
            r=".23"
            :fill="band.color"
            stroke="white"
            stroke-width=".04"
            @pointerdown="start($event, band, i, 'vertex')"
          />
        </g>
      </g>
    </svg>
    <ToolControls><p class="band-help">
      {{
        host
          ? 'Drag a corner to a peg, or pull an edge to add a corner.'
          : !enabled
            ? 'Watch the shape change.'
            : 'Drag a corner of a shared band to another peg.'
      }}
    </p></ToolControls>
    <ToolControls><div v-if="host" class="tool-controls">
      <button
        type="button"
        @pointerdown="startBand"
        @pointerup="dropBand"
        @pointercancel="holding = false"
        @click="addFromButton"
      >
        Add band</button
      ><button
        v-if="s.mode !== 'demonstrate'"
        @click="send('addBand', { color: color, peg: s.size + 1, shape: 'triangle', shared: true })"
      >
        Give student a band</button
      ><input type="color" aria-label="New band color" v-model="color" />
    </div></ToolControls>

    <ToolControls><div v-if="s.bands.length" class="tool-controls">
      <label
        >Band<select v-model.number="chosen">
          <option v-for="b in s.bands" :key="b.id" :value="b.id">
            {{ b.id }} · {{ shared(b) ? 'Shared' : 'Tutor only' }}
          </option>
        </select></label
      >
      <template v-if="band && host"
        ><button @click="send('grantBand', { band: band.id, shared: !shared(band) })">
          {{ shared(band) ? 'Lock band' : 'Share band' }}</button
        ><label
          >Band color<input
            type="color"
            :value="band.color"
            @change="send('bandColor', { band: band.id, color: $event.target.value })" /></label
        ><button v-if="band.previousPegs" @click="send('restoreBand', { band: band.id })">
          Restore previous shape</button
        ><button @click="send('removeBand', { band: band.id })">Remove band</button></template
      >
      <details v-if="band && allowed(band)">
        <summary>Position by coordinates</summary>
        <label
          >Vertex<select v-model.number="index">
            <option v-for="(_, i) in band.pegs" :value="i" :key="i">{{ i + 1 }}</option>
          </select></label
        >
        <label
          >Destination peg<select v-model.number="dest">
            <option v-for="n in s.size * s.size" :key="n" :value="n - 1">
              ({{ x(n - 1) + 1 }}, {{ y(n - 1) + 1 }})
            </option>
          </select></label
        >
        <button @click="adjust('vertex')">Move vertex</button
        ><button @click="adjust('addVertex')">Add vertex</button>
      </details>
    </div></ToolControls>
    <p v-if="band && s.measure && s.mode !== 'assess'">
      {{ band.pegs.length === 2 ? 'Length' : 'Boundary length' }}
      {{ measure.length.toLocaleString(undefined, { maximumFractionDigits: 2 }) }} units ·
      {{ measure.area === null ? 'Area undefined' : measure.area + ' square units' }}
    </p>
    <ToolControls><details v-if="host">
      <summary>Grid settings</summary>
      <div class="tool-controls">
        <label
          >Grid<select
            :value="s.size"
            :disabled="s.bands.length > 0"
            @change="style({ size: Number($event.target.value) })"
          >
            <option :value="5">5 × 5</option>
            <option :value="7">7 × 7</option>
          </select></label
        ><label
          >Board color<input
            type="color"
            :value="s.boardColor"
            @change="style({ boardColor: $event.target.value })" /></label
        ><label
          >Peg color<input
            type="color"
            :value="s.pegColor"
            @change="style({ pegColor: $event.target.value })" /></label
        ><label
          ><input
            type="checkbox"
            :checked="s.measure"
            @change="style({ measure: $event.target.checked })"
          />Show measurements</label
        >
      </div>
    </details></ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { sharedGeoboardBand } from '../../../config/teachingTools/instances.js';
import { ref, computed, watch } from 'vue';
import { bandMeasurements } from '../../../config/teachingTools/geometry.js';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, collaborateTools: Boolean, send: Function });
const grid = ref(null),
  drag = ref(null),
  holding = ref(false),
  chosen = ref(null),
  color = ref('#b64148'),
  index = ref(0),
  dest = ref(0);
const scale = computed(() => 6 / (props.s.size - 1)),
  x = (p) => p % props.s.size,
  y = (p) => Math.floor(p / props.s.size);
const band = computed(() => props.s.bands.find((b) => b.id === chosen.value));
watch(
  () => props.s.bands,
  (list) => {
    if (!band.value) chosen.value = list.at(-1)?.id ?? null;
  },
  { immediate: true },
);
watch(chosen, () => {
  index.value = 0;
});
const measure = computed(() => bandMeasurements(band.value.pegs, props.s.size));
const shared = band => sharedGeoboardBand(band, props.collaborateTools && props.s.mode === 'collaborate');
const allowed = band => props.enabled && (props.host || shared(band));
function style(p) {
  props.send('boardStyle', {
    size: props.s.size,
    boardColor: props.s.boardColor,
    pegColor: props.s.pegColor,
    measure: props.s.measure,
    ...p,
  });
}
function nearest(e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    grid.value.firstElementChild.getScreenCTM().inverse(),
  );
  const bounded = (n) => Math.min(props.s.size - 1, Math.max(0, Math.round(n)));
  return bounded(p.y) * props.s.size + bounded(p.x);
}
function start(e, b, i, action) {
  chosen.value = b.id;
  if (!allowed(b)) return;
  drag.value = { band: b.id, index: i, action, peg: nearest(e) };
  grid.value.setPointerCapture(e.pointerId);
}
function preview(e) {
  if (drag.value) drag.value.peg = nearest(e);
}
async function finish(e) {
  const d = drag.value;
  if (!d) return;
  if (band.value && allowed(band.value))
    await props.send(d.action, { band: d.band, index: d.index, peg: nearest(e) });
  drag.value = null;
}
function shownPegs(b) {
  const pegs = [...b.pegs],
    d = drag.value;
  if (d?.band === b.id) {
    if (d.action === 'vertex') pegs[d.index] = d.peg;
    else pegs.splice(d.index + 1, 0, d.peg);
  }
  return pegs;
}
function points(b){return shownPegs(b).map(p=>x(p)+','+y(p)).join(' ');
}
function adjust(action) {
  props.send(action, { band: chosen.value, index: index.value, peg: dest.value });
}
let dropped = false;
function startBand(e) {
  dropped = false;
  holding.value = true;
  e.currentTarget.setPointerCapture(e.pointerId);
}
function dropBand(e) {
  if (!holding.value) return;
  holding.value = false;
  const box = grid.value.getBoundingClientRect();
  if (e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) {
    dropped = true;
    props.send('addBand', { color: color.value, peg: nearest(e), shape: 'triangle' });
  }
}
function addFromButton() {
  if (!dropped) props.send('addBand', { color: color.value, peg: props.s.size + 1, shape: 'triangle' });
  dropped = false;
}
</script>
<style scoped>
svg {
  display: block;
  max-width: 100%;
  width: min(100%, 340px);
  height: 285px;
  border-radius: 22px;
  background: linear-gradient(150deg, #fff9, transparent 65%), var(--board-color);
  box-shadow: inset 0 0 0 1px #9bc0ba99, inset 0 -4px 8px #264e5520, 0 4px 12px #173b4b20;
  touch-action: none;
  margin: 0.35rem auto;
}
svg circle,
svg line {
  cursor: grab;
}
.band-help {
  text-align: center;
  font-size: 0.83rem;
  color: #385566;
}
button {
  touch-action: none;
}
</style>
