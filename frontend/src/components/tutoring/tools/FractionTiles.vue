<template>
  <div class="tile-workbench" :class="{ detached: freeBoard }">
    <ToolControls tray><aside aria-label="Fraction palette">
      <select v-if="host" v-model="shape" aria-label="Fraction shape">
        <option value="bar">Bars</option>
        <option value="circle">Circle wedges</option>
        <option value="square">Squares</option>
        <option value="partitioned-circle">Divided circle</option>
      </select>
      <div v-if="host && shape !== 'partitioned-circle'" class="denominators">
        <button
          v-for="d in 12"
          :key="d"
          type="button"
          :style="{ '--piece-color': s.colors[d - 1] }"
          @pointerdown="take($event, d)"
          @pointerup="drop"
          @pointercancel="held = null"
          @click="addFromClick(d)"
        >
          1/{{ d }}
        </button>
      </div>
      <template v-if="host && shape === 'partitioned-circle'">
        <form class="circle-controls" @submit.prevent="addCircle">
          <label>Circle pieces <input v-model.number="circleParts" type="number" min="2" max="30" required /></label>
          <button type="submit" :disabled="!enabled">Add divided circle</button>
        </form>
        <label><input type="checkbox" :checked="s.circleLabels === true" @change="settings(s.labelMode || 'fraction', s.snap !== false, $event.target.checked)" />Circle labels</label>
      </template>
      <label v-if="host && shape !== 'partitioned-circle'"
        >Piece color
        <input
          type="color"
          :value="s.colors[denominator - 1]"
          @change="send('palette', { d: denominator, color: $event.target.value })"
      /></label>
    </aside></ToolControls>
    <div class="mat">
      <Teleport :to="boardSurface || 'body'" :disabled="!freeBoard"
        ><svg
          ref="canvas"
          :class="{ 'board-fractions': freeBoard }" :style="freeBoard ? {zIndex:layer||1} : {}"
          :viewBox="freeBoard ? '0 0 500 350' : '-6 -6 412 265'"
          aria-label="Fraction pieces"
          @pointermove="move"
          @pointerup="finish"
          @pointercancel="drag = null"
        >
          <g
            v-for="piece in orderedPieces"
            :key="piece.id"
            :data-piece="piece.id"
            :class="{chosen:controlContext?.selected.value && chosen===piece.id}"
            :role="piece.shape === 'partitioned-circle' ? 'group' : 'button'"
            tabindex="0"
            :aria-label="piece.shape === 'partitioned-circle' ? piece.d + ' equal circle pieces' : 'Fraction ' + pieceLabel(piece.d) + ' piece ' + piece.id"
            @keydown.self="keyPiece($event,piece)"
            :transform="transform(piece)"
            @pointerdown="grab($event, piece)"
          >
            <title>{{ piece.shape }} · 1/{{ piece.d }} · piece {{ piece.id }}</title>
            <template v-if="piece.shape === 'partitioned-circle'">
              <g v-for="index in piece.d" :key="index" :transform="'rotate(' + (index - 1) * 360 / piece.d + ' 46 46)'">
                <path
                  class="circle-sector" :d="sector(piece.d)"
                  :fill="piece.shaded?.includes(index-1) ? s.colors[(piece.d-1) % s.colors.length] : '#f9fcfd'"
                  :data-sector="index-1" role="button"
                  :tabindex="enabled && (!piece.locked || host) ? 0 : -1"
                  :aria-label="'Circle sector ' + index + ' of ' + piece.d"
                  :aria-pressed="piece.shaded?.includes(index-1) || false"
                  :aria-disabled="!enabled || (piece.locked && !host)"
                  @keydown.enter.prevent.stop="shade(piece, index - 1)" @keydown.space.prevent.stop="shade(piece, index - 1)"
                  @click="activateSector($event, piece, index - 1)"
                />
                <text v-if="s.circleLabels" text-anchor="middle" dominant-baseline="central" :transform="circleLabelTransform(piece.d)" :style="{fontSize: piece.d > 16 ? '6px' : '8px'}">{{pieceLabel(piece.d)}}</text>
              </g>
            </template>
            <circle
              v-else-if="piece.shape === 'circle' && piece.d === 1"
              cx="46"
              cy="46"
              :r="radius"
              :fill="s.colors[piece.d - 1]"
            />
            <path v-else-if="piece.shape === 'circle'" :d="sector(piece.d)" :fill="s.colors[piece.d - 1]" />
            <rect
              v-else
              :width="wholeWidth(piece) / piece.d"
              :height="piece.shape === 'bar' ? 24 : 80" rx="2"
              :fill="s.colors[piece.d - 1]"
            />
            <text
              v-if="piece.shape !== 'partitioned-circle'"
              :transform="labelTransform(piece)"
              text-anchor="middle"
              dominant-baseline="central"
              :style="{fontSize: labelSize(piece) + 'px'}"
            >{{ pieceLabel(piece.d) }}</text>
          </g>
        </svg></Teleport
      >
      <Teleport v-if="freeBoard && host && piece && controlContext?.selected.value" :to="boardSurface">
        <div class="piece-actions" :style="pieceActionsStyle" @pointerdown.stop role="toolbar" aria-label="Selected fraction">
          <button title="Fraction settings" aria-label="Fraction settings" @click="controlContext?.settings?.()"><Settings2 :size="17"/></button>
          <button title="Switch instruction mode" aria-label="Switch instruction mode" :disabled="!enabled" @click="controlContext?.cycleMode?.()"><Users :size="17"/></button>
          <button title="Rotate fraction" aria-label="Rotate fraction" :disabled="!enabled" @click="rotate"><RotateCw :size="17"/></button>
          <button title="Duplicate fraction" aria-label="Duplicate fraction" :disabled="!enabled" @click="send('duplicatePiece',{piece:piece.id})"><Copy :size="17"/></button>
          <button :title="piece.locked?'Unlock fraction':'Lock fraction'" :aria-label="piece.locked?'Unlock fraction':'Lock fraction'" :disabled="!enabled" @click="send('lockPiece',{piece:piece.id,locked:!piece.locked})"><component :is="piece.locked?LockKeyhole:LockKeyholeOpen" :size="17"/></button>
          <button title="Remove fraction" aria-label="Remove fraction" :disabled="!enabled" @click="send('removePiece',{piece:piece.id})"><Trash2 :size="17"/></button>
        </div>
      </Teleport>
      <ToolControls><div v-if="s.pieces.length && enabled" class="tool-controls">
        <select aria-label="Select fraction piece" v-model.number="chosen">
          <option v-for="p in s.pieces" :value="p.id" :key="p.id">
            {{ p.id }} · {{ p.shape === 'partitioned-circle' ? p.d + ' equal circle pieces' : '1/' + p.d + ' ' + p.shape }}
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
        <template v-if="host && piece"
          ><button @click="send('lockPiece', { piece: piece.id, locked: !piece.locked })">
            {{ piece.locked ? 'Unlock piece' : 'Lock piece' }}</button
          ><button @click="send('duplicatePiece', { piece: piece.id })">Duplicate</button
          ><button @click="send('removePiece', { piece: piece.id })">Remove</button></template
        >
      </div></ToolControls>
      <ToolControls><details v-if="host">
        <summary>Tile settings</summary>
        <label
          >Labels<select
            :value="s.labelMode || 'fraction'"
            @change="settings($event.target.value, s.snap !== false)"
          >
            <option>fraction</option>
            <option>decimal</option>
            <option>percent</option>
          </select></label
        >
        <label
          ><input
            type="checkbox"
            :checked="s.snap !== false"
            @change="settings(s.labelMode || 'fraction', $event.target.checked)"
          />Snap matching edges</label
        >
      </details></ToolControls>
      <ToolControls><details v-if="s.pieces.length && s.mode !== 'assess'">
        <summary>Sum of pieces</summary>
        {{ total }}
      </details></ToolControls>
    </div>
  </div>
</template>
<script setup>
import {RotateCw,Copy,LockKeyhole,LockKeyholeOpen,Trash2,Settings2,Users} from '@lucide/vue';
import ToolControls from './ToolControls.vue';
import { computed, ref, watch, inject } from 'vue';
const controlContext=inject('teaching-tool-controls',null);
const props = defineProps({
  s: Object,
  boardSurface: Object,
  objectOrigin: Object,
  layer: Number,
  host: Boolean,
  enabled: Boolean,
  send: Function,
});
const canvas = ref(null),
  drag = ref(null),
  held = ref(null),
  chosen = ref(0),
  shape = ref('bar'),
  denominator = ref(2),
  circleParts = ref(10);
const freeBoard = computed(() => Boolean(props.boardSurface && props.s.template === 'free-board'));
const maxX = computed(() => (freeBoard.value ? 400 : 300)),
  maxY = computed(() => (freeBoard.value ? 258 : 180));
const settings = (labelMode, snap, circleLabels = props.s.circleLabels === true) => props.send('tileSettings', { labelMode, snap, circleLabels });
const pieceLabel = (d) =>
  props.s.labelMode === 'percent'
    ? Number((100 / d).toFixed(1)) + '%'
    : props.s.labelMode === 'decimal'
      ? String(Number((1 / d).toFixed(3)))
      : '1/' + d;
const radius = Math.sqrt(6400 / Math.PI),
  arrows = [
    ['←', -5, 0, 'left'],
    ['→', 5, 0, 'right'],
    ['↑', 0, -5, 'up'],
    ['↓', 0, 5, 'down'],
  ];
const orderedPieces=computed(()=>[...props.s.pieces].sort((a,b)=>(a.id===chosen.value?1:0)-(b.id===chosen.value?1:0)));
const pieceActionsStyle=computed(()=>({left:Math.max(4,Math.min(840,(piece.value?.x||0)*2))+'px',top:Math.max(4,(piece.value?.y||0)*2-42)+'px',zIndex:10002}));
function keyPiece(e,p){if(!props.enabled || (p.locked&&!props.host))return;controlContext?.activate?.();chosen.value=p.id;const delta={ArrowLeft:[-5,0],ArrowRight:[5,0],ArrowUp:[0,-5],ArrowDown:[0,5]}[e.key];if(delta){e.preventDefault();e.stopPropagation();nudge(...delta);}}
const piece = computed(() => props.s.pieces.find((p) => p.id === chosen.value));
watch(
  () => props.s.pieces,
  (arr) => {
    if (!piece.value && arr.length) chosen.value = arr[0].id;
  },
  { immediate: true },
);
const wholeWidth = (p) => (p.shape === 'square' ? 80 : 100);
const isCircle = p => p.shape === 'circle' || p.shape === 'partitioned-circle';
const narrowPiece = p => p.d > (p.shape === 'square' ? 4 : 5);
function labelSize(piece) {
  if (piece.shape === 'circle') return piece.d <= 4 ? 13 : 11;
  return narrowPiece(piece) ? Math.min(11, wholeWidth(piece) / piece.d - 1) : 13;
}
function labelTransform(piece) {
  if (piece.shape === 'circle') {
    if (piece.d === 1) return 'translate(46 46)';
    return circleLabelTransform(piece.d);
  }
  const x = wholeWidth(piece) / piece.d / 2, y = piece.shape === 'bar' ? 12 : 40;
  return 'translate(' + x + ' ' + y + ')' + (narrowPiece(piece) ? ' rotate(-90)' : '');
}
function circleLabelTransform(d) {
  const angle = 180 / d, distance = radius * .67;
  return 'rotate(' + angle + ' 46 46) translate(46 ' + (46 - distance) + ')' + (d > 5 ? ' rotate(-90)' : '');
}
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
    isCircle(p) ? '46 46' : wholeWidth(p) / p.d / 2 + ' ' + (p.shape === 'square' ? 40 : 12);
  return 'translate(' + position.x + ' ' + position.y + ') rotate(' + p.rotation + ' ' + center + ')';
}
function add(d, x, y) {
  if (!props.enabled) return;
  denominator.value = d;
  props.send('addPiece', { shape: shape.value, d, x: limit(x, maxX.value), y: limit(y, maxY.value) });
}
function addCircle() {
  const d = circleParts.value;
  if (!props.enabled || !Number.isInteger(d) || d < 2 || d > 30) return;
  const origin = props.objectOrigin || { x: 12, y: 8 };
  const offset = props.s.pieces.filter(p => p.shape === 'partitioned-circle').length * 16;
  props.send('addPiece', {
    shape: 'partitioned-circle', d,
    x: limit(origin.x + offset, maxX.value),
    y: limit(origin.y + offset, freeBoard.value ? maxY.value : 160)
  });
}
function shade(piece, sector) {
  if (!props.enabled || (piece.locked && !props.host)) return;
  controlContext?.activate?.();
  chosen.value = piece.id;
  return props.send('shadeSector', { piece: piece.id, sector });
}
function activateSector(event, piece, sector) {
  if (!event.detail) shade(piece, sector);
}
let suppressClick = false;
function take(e, d) {
  held.value = d;
  suppressClick = false;
  e.currentTarget.setPointerCapture?.(e.pointerId);
}
const inside = (e, rect) =>
  e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
function drop(e) {
  if (!held.value) return;
  const p = point(e);
  if (
    p.x >= 0 &&
    p.x <= (freeBoard.value ? 500 : 400) &&
    p.y >= 0 &&
    p.y <= (freeBoard.value ? 350 : 252) &&
    (!freeBoard.value || !inside(e, e.currentTarget.getBoundingClientRect()))
  ) {
    suppressClick = true;
    add(held.value, p.x, p.y);
  }
  held.value = null;
}
function addFromClick(d) {
  if (!suppressClick)
    add(
      d,
      (freeBoard.value ? (props.objectOrigin?.x ?? 12) : 12) + (Math.floor(props.s.pieces.length / 6) % 3) * 105,
      (freeBoard.value ? (props.objectOrigin?.y ?? 8) : 8) + (props.s.pieces.length % 6) * 29,
    );
  suppressClick = false;
}
function grab(e, p) {
  controlContext?.activate?.();
  chosen.value=p.id;
  if (!props.enabled || (p.locked && !props.host) || e.button !== 0) return;
  if (p.shape !== 'partitioned-circle') denominator.value = p.d;
  const v = point(e);
  const sector = e.target.closest('[data-sector]')?.dataset.sector;
  drag.value = {
    ...p, offsetX: v.x - p.x, offsetY: v.y - p.y,
    pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY,
    sector: sector === undefined ? null : Number(sector), moved: false
  };
  canvas.value.setPointerCapture?.(e.pointerId);
}
function move(e) {
  const d = drag.value;
  if (!d || d.pointerId !== e.pointerId) return;
  d.moved ||= Math.hypot(e.clientX - d.clientX, e.clientY - d.clientY) > 4;
  if (!d.moved) return;
  const v = point(e);
  d.x = limit(v.x - d.offsetX, maxX.value);
  d.y = limit(v.y - d.offsetY, !freeBoard.value && isCircle(d) ? 160 : maxY.value);
}
function place(p, x, y, rotation) {
  return props.send('movePiece', { piece: p.id, x: limit(x, maxX.value), y: limit(y, !freeBoard.value && isCircle(p) ? 160 : maxY.value), rotation });
}
async function finish(e) {
  if (!drag.value || drag.value.pointerId !== e.pointerId) return;
  move(e);
  const d = drag.value;
  if (!props.enabled || !d.moved) {
    drag.value = null;
    if (d.sector !== null) shade(d, d.sector);
    return;
  }
  for (const other of props.s.pieces) {
    if (
      props.s.snap !== false &&
      other.id !== d.id &&
      other.shape === d.shape &&
      !isCircle(d) &&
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
  await place(d, d.x, d.y, d.rotation);
  drag.value = null;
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
    const partitioned = p.shape === 'partitioned-circle';
    n = n * p.d + d * (partitioned ? p.shaded?.length || 0 : 1);
    d *= p.d;
    const f = gcd(n, d);
    n /= f;
    d /= f;
  }
  return d === 1 ? String(n) : n + '/' + d;
});
</script>
<style scoped>
.circle-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.circle-controls input {
  width: 4em;
}
.circle-sector {
  cursor: pointer;
}
.circle-sector:focus-visible {
  outline: none;
  stroke: #1367ab;
  stroke-width: 2;
}

.board-fractions {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 1;
}
.board-fractions g {
  pointer-events: visiblePainted;
  cursor: grab;
  touch-action: none;
  stroke: #304b54;
  stroke-width: 0.7;
}
.board-fractions text {
  stroke: none;
  pointer-events: none;
  font: 10px system-ui;
  fill: #122f3c;
}
.tile-workbench.detached {
  display: block;
}
.tile-workbench.detached aside {
  width: auto;
}
.detached .denominators {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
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
.tile-workbench .denominators button {
  border: 1px solid #b3c8ce;
  border-bottom: 4px solid var(--piece-color);
  background: color-mix(in srgb, var(--piece-color) 12%, white);
  padding: 0.3rem 0.12rem;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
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
  background: repeating-linear-gradient(0deg, #e6f0f1 0px, #e6f0f1 1px, transparent 1px, transparent 22px);
  border-radius: 8px;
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

.board-fractions g.chosen{filter:drop-shadow(0 0 2px #1679d9);stroke:#157ada;stroke-width:1.4}.piece-actions{position:absolute;display:flex;gap:3px;background:#fff;border:1px solid #bed1df;border-radius:10px;padding:4px;box-shadow:0 3px 14px #153c5120}.piece-actions button{display:grid;place-items:center;border:0;background:white;color:#16465c;border-radius:6px;width:32px;height:32px;cursor:pointer}.piece-actions button:hover{background:#dff5ed}
</style>
