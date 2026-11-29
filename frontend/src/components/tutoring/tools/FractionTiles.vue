<template>
  <div class="tile-workbench">
    <aside v-if="host" aria-label="Fraction palette">
      <select v-model="shape" aria-label="Fraction shape">
        <option v-for="family in ['bar', 'circle', 'square']" :key="family">{{ family }}</option>
      </select>
      <div class="denominators">
        <button
          v-for="d in 12"
          :key="d"
          type="button"
          :style="{ borderLeftColor: s.colors[d - 1] }"
          @pointerdown="take($event, d)"
          @pointerup="drop"
          @pointercancel="held = null"
          @click="addFromClick(d)"
        >
          1/{{ d }}
        </button>
      </div>
      <label
        >Piece color
        <input
          type="color"
          :value="s.colors[denominator - 1]"
          @change="send('palette', { d: denominator, color: $event.target.value })"
      /></label>
    </aside>
    <div class="mat">
      <svg
        ref="canvas"
        viewBox="-6 -6 412 265"
        aria-label="Fraction pieces"
        @pointermove="move"
        @pointerup="finish"
        @pointercancel="drag = null"
      >
        <g
          v-for="piece in s.pieces"
          :key="piece.id"
          :transform="transform(piece)"
          @pointerdown="grab($event, piece)"
        >
          <title>{{ piece.shape }} · 1/{{ piece.d }} · piece {{ piece.id }}</title>
          <circle
            v-if="piece.shape === 'circle' && piece.d === 1"
            cx="46"
            cy="46"
            :r="radius"
            :fill="s.colors[piece.d - 1]"
          />
          <path v-else-if="piece.shape === 'circle'" :d="sector(piece.d)" :fill="s.colors[piece.d - 1]" />
          <rect
            v-else
            :width="wholeWidth(piece) / piece.d"
            :height="piece.shape === 'bar' ? 64 : 80"
            :fill="s.colors[piece.d - 1]"
          />
          <text v-if="piece.shape !== 'circle' && piece.d <= 4" x="2" y="17">1/{{ piece.d }}</text>
        </g>
      </svg>
      <div v-if="s.pieces.length && enabled" class="tool-controls">
        <select aria-label="Select fraction piece" v-model.number="chosen">
          <option v-for="p in s.pieces" :value="p.id" :key="p.id">
            {{ p.id }} · 1/{{ p.d }} {{ p.shape }}
          </option>
        </select>
        <button
          v-for="[label, dx, dy, direction] in arrows"
          :key="label"
          :aria-label="'Move piece ' + direction"
          @click="nudge(dx, dy)"
        >
          {{ label }}
        </button>
        <button @click="rotate">Rotate</button>
      </div>
      <details v-if="s.pieces.length && s.mode !== 'assess'">
        <summary>Sum of pieces</summary>
        {{ total }}
      </details>
    </div>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const canvas = ref(null),
  drag = ref(null),
  held = ref(null),
  chosen = ref(0),
  shape = ref('bar'),
  denominator = ref(2);
const radius = Math.sqrt(6400 / Math.PI),
  arrows = [
    ['←', -5, 0, 'left'],
    ['→', 5, 0, 'right'],
    ['↑', 0, -5, 'up'],
    ['↓', 0, 5, 'down'],
  ];
const piece = computed(() => props.s.pieces.find((p) => p.id === chosen.value));
watch(
  () => props.s.pieces,
  (arr) => {
    if (!piece.value && arr.length) chosen.value = arr[0].id;
  },
  { immediate: true },
);
const wholeWidth = (p) => (p.shape === 'square' ? 80 : 100);
function sector(d) {
  const a = (2 * Math.PI) / d;
  return (
    'M46 46 v-' +
    radius +
    ' a' +
    radius +
    ' ' +
    radius +
    ' 0 0 1 ' +
    radius * Math.sin(a) +
    ' ' +
    radius * (1 - Math.cos(a)) +
    ' Z'
  );
}
const point = (e) =>
  new DOMPoint(e.clientX, e.clientY).matrixTransform(canvas.value.getScreenCTM().inverse());
const limit = (n, max) => Math.max(0, Math.min(max, Math.round(n)));
function transform(p) {
  const position = drag.value?.id === p.id ? drag.value : p;
  const center =
    p.shape === 'circle' ? '46 46' : wholeWidth(p) / p.d / 2 + ' ' + (p.shape === 'square' ? 40 : 32);
  return 'translate(' + position.x + ' ' + position.y + ') rotate(' + p.rotation + ' ' + center + ')';
}
function add(d, x, y) {
  if (!props.enabled) return;
  denominator.value = d;
  props.send('addPiece', { shape: shape.value, d, x: limit(x, 300), y: limit(y, 180) });
}
let suppressClick = false;
function take(e, d) {
  held.value = d;
  suppressClick = false;
  e.currentTarget.setPointerCapture(e.pointerId);
}
function drop(e) {
  if (!held.value) return;
  const p = point(e);
  if (p.x >= 0 && p.x <= 400 && p.y >= 0 && p.y <= 252) {
    suppressClick = true;
    add(held.value, p.x, p.y);
  }
  held.value = null;
}
function addFromClick(d) {
  if (!suppressClick)
    add(d, 12 + (props.s.pieces.length % 6) * 18, 12 + (Math.floor(props.s.pieces.length / 6) % 4) * 30);
  suppressClick = false;
}
function grab(e, p) {
  if (!props.enabled) return;
  chosen.value = p.id;
  denominator.value = p.d;
  const v = point(e);
  drag.value = { ...p, offsetX: v.x - p.x, offsetY: v.y - p.y };
  canvas.value.setPointerCapture(e.pointerId);
}
function move(e) {
  const d = drag.value;
  if (!d) return;
  const v = point(e);
  d.x = limit(v.x - d.offsetX, 300);
  d.y = limit(v.y - d.offsetY, 180);
}
function place(p, x, y, rotation) {
  props.send('movePiece', { piece: p.id, x: limit(x, 300), y: limit(y, 180), rotation });
}
function finish(e) {
  if (!drag.value) return;
  move(e);
  const d = drag.value;
  drag.value = null;
  if (!props.enabled) return;
  for (const other of props.s.pieces) {
    if (
      other.id !== d.id &&
      other.shape === d.shape &&
      d.shape !== 'circle' &&
      !other.rotation &&
      !d.rotation &&
      Math.abs(other.y - d.y) < 6
    ) {
      const edge = other.x + wholeWidth(other) / other.d;
      if (Math.abs(edge - d.x) < 6) {
        d.x = edge;
        d.y = other.y;
        break;
      }
    }
  }
  place(d, d.x, d.y, d.rotation);
}
function nudge(dx, dy) {
  if (piece.value) place(piece.value, piece.value.x + dx, piece.value.y + dy, piece.value.rotation);
}
function rotate() {
  if (piece.value) place(piece.value, piece.value.x, piece.value.y, (piece.value.rotation + 15) % 360);
}
const total = computed(() => {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let n = 0,
    d = 1;
  for (const p of props.s.pieces) {
    n = n * p.d + d;
    d *= p.d;
    const f = gcd(n, d);
    n /= f;
    d /= f;
  }
  return d === 1 ? String(n) : n + '/' + d;
});
</script>
<style scoped>
.tile-workbench {
  display: flex;
  gap: 0.5rem;
}
.tile-workbench aside {
  width: 6.5rem;
  flex: none;
}
.denominators {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  margin: 0.4rem 0;
}
.denominators button {
  border: 1px solid #bbcbd2;
  border-left: 6px solid;
  padding: 0.3rem;
  touch-action: none;
}
.mat {
  flex: 1;
  min-width: 0;
}
.mat svg {
  display: block;
  width: 100%;
  touch-action: none;
  border: 1px dashed #b0c5c9;
}
.mat svg g {
  stroke: #263e4d;
  stroke-width: 0.8;
  cursor: grab;
}
.mat svg text {
  stroke: none;
  fill: #152535;
  font-size: 12px;
  pointer-events: none;
}
</style>
