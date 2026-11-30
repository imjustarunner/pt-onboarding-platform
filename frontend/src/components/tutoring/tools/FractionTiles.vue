<template>
  <div class="tile-workbench" :class="{ detached: freeBoard }">
    <ToolControls tray>
      <aside v-if="host" class="fraction-tray" aria-label="Fraction palette">
        <div class="tray-label"><span class="tray-eyebrow">FRACTIONS</span><span>Drag a piece</span></div>
        <label class="shape-select"><span class="sr-only">Fraction shape</span>
          <select v-model="shape" aria-label="Fraction shape" :disabled="!enabled">
            <option value="bar">Bars</option><option value="circle">Circle wedges</option>
            <option value="square">Squares</option><option value="partitioned-circle">Divided circle</option>
          </select>
        </label>
        <div v-if="shape !== 'partitioned-circle'" class="fraction-supply" role="group" aria-label="Fraction pieces to add">
          <button v-for="d in 12" :key="d" type="button" class="supply-piece" :class="{ 'supply-active': denominator === d }"
            :disabled="!enabled" :style="{ '--piece-color': s.colors[d - 1] }" :aria-label="'Add ' + (d === 1 ? 'one whole' : 'one ' + fractionName(d)) + ' ' + shape"
            :title="'Drag onto the board · ' + (d === 1 ? '1 whole' : '1/' + d)"
            @pointerdown="take($event, d)" @pointermove="previewTake" @pointerup="drop" @pointercancel="cancelTake" @click="addFromClick(d)">
            <svg viewBox="0 0 44 30" aria-hidden="true" class="supply-preview">
              <template v-if="shape === 'bar'">
                <rect x="2" y="7" width="40" height="16" rx="2" fill="none" stroke="currentColor" stroke-opacity=".16" stroke-dasharray="2 2" />
                <rect x="2" y="7" :width="40 / d" height="16" rx="1" :fill="s.colors[d - 1]" />
              </template>
              <template v-else-if="shape === 'square'">
                <rect x="11" y="4" width="22" height="22" rx="1" fill="none" stroke="currentColor" stroke-opacity=".16" />
                <rect x="11" y="4" :width="22 / d" height="22" :fill="s.colors[d - 1]" />
              </template>
              <template v-else>
                <circle cx="22" cy="15" r="12" fill="none" stroke="currentColor" stroke-opacity=".16" />
                <circle v-if="d === 1" cx="22" cy="15" r="12" :fill="s.colors[d - 1]" />
                <path v-else :d="previewSector(d)" :fill="s.colors[d - 1]" />
              </template>
            </svg>
            <span>{{ d === 1 ? '1' : '1/' + d }}</span>
          </button>
        </div>
        <div v-else class="circle-controls">
          <label>Parts<input v-model.number="circleParts" type="number" min="2" max="30" required :disabled="!enabled" /></label>
          <button type="button" :disabled="!enabled" @click="addCircle">Add divided circle</button>
          <span class="tray-note">Tap a section to shade · drag the rim to move</span>
        </div>
      </aside>
      <span v-else-if="enabled && s.pieces.length" class="student-hint"><Move :size="15" aria-hidden="true" /> Drag the pieces. Arrow keys move; R rotates.</span>
    </ToolControls>

    <div class="mat">
      <Teleport :to="boardSurface || 'body'" :disabled="!freeBoard">
        <svg ref="canvas" :class="['fraction-surface', { 'board-fractions': freeBoard, 'drag-active': drag }]"
          :style="freeBoard ? { zIndex: layer || 1 } : {}" :viewBox="freeBoard ? '0 0 500 350' : '-6 -6 412 265'"
          aria-label="Fraction pieces" @pointermove="move" @pointerup="finish" @pointercancel="cancelDrag">
          <g v-if="!s.pieces.length && !freeBoard" class="empty-guide" aria-hidden="true">
            <rect x="70" y="70" width="250" height="44" rx="3" />
            <line x1="195" x2="195" y1="70" y2="114" /><text x="195" y="143" text-anchor="middle">Build a whole. Compare the parts.</text>
          </g>
          <g v-for="p in orderedPieces" :key="p.id" :data-piece="p.id" class="fraction-piece"
            :class="{ chosen: isSelected(p), moving: drag?.id === p.id, 'piece-locked': p.locked && !host }"
            :role="p.shape === 'partitioned-circle' ? 'group' : 'button'" :tabindex="enabled ? 0 : -1"
            :aria-label="accessiblePiece(p)" :aria-disabled="!canMove(p)" :aria-pressed="isSelected(p)"
            @focus="focusPiece($event, p)" @keydown.self="keyPiece($event, p)" :transform="transform(p)" @pointerdown="grab($event, p)">
            <title>{{ accessiblePiece(p) }}</title>
            <rect v-if="isSelected(p)" class="selection-outline" x="-2" y="-2" :width="dimensions(p).width + 4" :height="dimensions(p).height + 4" rx="3" />
            <template v-if="p.shape === 'partitioned-circle'">
              <g v-for="index in p.d" :key="index" :transform="'rotate(' + (index - 1) * 360 / p.d + ' 46 46)'">
                <path class="circle-sector" :d="sector(p.d)" :fill="p.shaded?.includes(index - 1) ? colorFor(p.d) : '#fafcfd'"
                  :data-sector="index - 1" role="button" :tabindex="canMove(p) ? 0 : -1" :aria-label="'Circle sector ' + index + ' of ' + p.d"
                  :aria-pressed="p.shaded?.includes(index - 1) || false" :aria-disabled="!canMove(p)"
                  @pointerdown.stop @keydown.enter.prevent.stop="shade(p, index - 1)" @keydown.space.prevent.stop="shade(p, index - 1)" @click.stop="shade(p, index - 1)" />
                <text v-if="s.circleLabels" text-anchor="middle" dominant-baseline="central" :transform="circleLabelTransform(p.d)" :style="{ fontSize: p.d > 16 ? '5.5px' : '7.5px' }">{{ pieceLabel(p.d) }}</text>
              </g>
              <circle class="circle-rim" cx="46" cy="46" :r="radius+1.8" fill="none" aria-hidden="true"><title>Drag the rim to move the divided circle</title></circle>
            </template>
            <circle v-else-if="p.shape === 'circle' && p.d === 1" cx="46" cy="46" :r="radius" :fill="colorFor(p.d)" />
            <path v-else-if="p.shape === 'circle'" :d="sector(p.d)" :fill="colorFor(p.d)" />
            <rect v-else :width="dimensions(p).width" :height="dimensions(p).height" rx="1.5" :fill="colorFor(p.d)" />
            <line v-if="p.shape === 'bar'" class="tile-highlight" x1="2" y1="2" :x2="Math.max(2, dimensions(p).width - 2)" y2="2" />
            <text v-if="p.shape !== 'partitioned-circle'" :transform="labelTransform(p)" text-anchor="middle" dominant-baseline="central"
              :style="{ fontSize: labelSize(p) + 'px' }">{{ pieceLabel(p.d) }}</text>
          </g>
          <g v-if="drag && snapPreview.guides.length" class="snap-guides" aria-hidden="true">
            <line v-for="guide in snapPreview.guides" :key="guide.axis" :x1="guide.axis === 'x' ? guide.value : drag.x - 10"
              :x2="guide.axis === 'x' ? guide.value : drag.x + dimensions(drag).width + 10"
              :y1="guide.axis === 'y' ? guide.value : drag.y - 10" :y2="guide.axis === 'y' ? guide.value : drag.y + dimensions(drag).height + 10" />
          </g>
        </svg>
      </Teleport>

      <Teleport v-if="freeBoard && host && piece && controlContext?.selected.value" :to="boardSurface">
        <div class="piece-actions" :style="pieceActionsStyle" @pointerdown.stop role="toolbar" aria-label="Selected fraction">
          <span class="selected-value">{{ piece.shape === 'partitioned-circle' ? piece.d + ' parts' : fractionLabel(piece.d) }}</span>
          <button title="Fraction settings" aria-label="Fraction settings" @click="controlContext?.settings?.()"><Settings2 :size="16" /></button>
          <button title="Rotate fraction (R)" aria-label="Rotate fraction" :disabled="!enabled" @click="rotate"><RotateCw :size="16" /></button>
          <button title="Duplicate fraction" aria-label="Duplicate fraction" :disabled="!enabled" @click="send('duplicatePiece', { piece: piece.id })"><Copy :size="16" /></button>
          <button :title="piece.locked ? 'Unlock fraction' : 'Lock fraction'" :aria-label="piece.locked ? 'Unlock fraction' : 'Lock fraction'" :disabled="!enabled" @click="send('lockPiece', { piece: piece.id, locked: !piece.locked })"><component :is="piece.locked ? LockKeyhole : LockKeyholeOpen" :size="16" /></button>
          <button class="remove-piece" title="Remove fraction" aria-label="Remove fraction" :disabled="!enabled" @click="send('removePiece', { piece: piece.id })"><Trash2 :size="16" /></button>
        </div>
      </Teleport>

      <ToolControls>
        <section v-if="host" class="fraction-inspector" aria-label="Fraction properties">
          <h4>Representation</h4>
          <label class="property-row">Labels<select :value="s.labelMode || 'fraction'" :disabled="!enabled" @change="settings($event.target.value, s.snap !== false)"><option value="fraction">Fractions</option><option value="decimal">Decimals</option><option value="percent">Percentages</option></select></label>
          <label class="property-toggle"><input type="checkbox" :checked="s.snap !== false" :disabled="!enabled" @change="settings(s.labelMode || 'fraction', $event.target.checked)" /><span>Align matching edges<small>Snap nearby bars and square strips</small></span></label>
          <label class="property-toggle"><input type="checkbox" :checked="s.circleLabels === true" :disabled="!enabled" @change="settings(s.labelMode || 'fraction', s.snap !== false, $event.target.checked)" /><span>Circle labels</span></label>
          <label class="property-row">Color for {{ fractionLabel(denominator) }}<input type="color" :value="colorFor(denominator)" :disabled="!enabled" @change="send('palette', { d: denominator, color: $event.target.value })" /></label>
          <p class="inspector-note">Each shape uses a consistent whole. Approximate decimals and percentages are marked ≈.</p>
        </section>
        <details v-if="s.pieces.length && enabled" class="fraction-position">
          <summary>Position &amp; keyboard controls</summary>
          <label class="property-row">Piece<select aria-label="Select fraction piece" v-model.number="chosen"><option v-for="p in s.pieces" :value="p.id" :key="p.id">{{ p.id }} · {{ p.shape === 'partitioned-circle' ? p.d + ' equal circle pieces' : fractionLabel(p.d) + ' ' + p.shape }}</option></select></label>
          <div class="position-buttons"><button v-for="[label, dx, dy, direction] in arrows" :key="label" :aria-label="'Move piece ' + direction" :disabled="!piece || !canMove(piece)" @click="nudge(dx, dy)">{{ label }}</button><button :disabled="!piece || !canMove(piece)" @click="rotate">Rotate</button></div>
          <p class="inspector-note">Arrow keys move 1 unit. Shift + arrow moves 10. R rotates 15°; Shift + R rotates 90°.</p>
        </details>
        <details v-if="s.pieces.length && s.mode !== 'assess'" class="fraction-total"><summary>Sum of pieces</summary><strong>{{ total }}</strong><p class="inspector-note">Adds piece values, including shaded sectors. Overlapping pieces still count individually.</p></details>
      </ToolControls>
    </div>
    <Teleport to="body"><div v-if="held?.moved" class="fraction-drag-ghost" :style="{ left: held.clientX + 16 + 'px', top: held.clientY + 16 + 'px', '--piece-color': colorFor(held.d) }" aria-hidden="true">{{ fractionLabel(held.d) }}<span>{{ shape === 'bar' ? 'fraction bar' : shape === 'circle' ? 'circle wedge' : 'square strip' }}</span></div></Teleport>
    <span class="sr-only" aria-live="polite">{{ announcement }}</span>
  </div>
</template>
<script setup>
import { RotateCw, Copy, LockKeyhole, LockKeyholeOpen, Trash2, Settings2, Move } from '@lucide/vue';
import ToolControls from './ToolControls.vue';
import { computed, ref, watch, inject, nextTick } from 'vue';
import { FRACTION_GEOMETRY, fractionLabel, sumFractionPieces, fractionDimensions, boundedFractionCoordinate, snapFractionPiece } from '../../../config/teachingTools/fractionMath.js';

const controlContext = inject('teaching-tool-controls', null);
const props = defineProps({ s: Object, boardSurface: Object, objectOrigin: Object, layer: Number, host: Boolean, enabled: Boolean, send: Function });
const canvas = ref(null), drag = ref(null), held = ref(null), chosen = ref(0), shape = ref('bar'), denominator = ref(2), circleParts = ref(10), announcement = ref('');
const freeBoard = computed(() => Boolean(props.boardSurface && props.s.template === 'free-board'));
const maxX = computed(() => freeBoard.value ? 400 : 300), maxY = computed(() => freeBoard.value ? 258 : 180);
const radius = FRACTION_GEOMETRY.circleRadius;
const dimensions = fractionDimensions;
const colorFor = d => props.s.colors[(d - 1) % props.s.colors.length];
const pieceLabel = d => fractionLabel(d, props.s.labelMode || 'fraction');
const fractionName = d => ['', '', 'half', 'third', 'quarter', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'][d];
const canMove = p => props.enabled && (props.host || !p.locked);
const isSelected = p => chosen.value === p.id && (!controlContext?.canvas.value || controlContext?.selected.value);
const settings = (labelMode, snap, circleLabels = props.s.circleLabels === true) => { if (props.host && props.enabled) props.send('tileSettings', { labelMode, snap, circleLabels }); };
const arrows = [['←', -1, 0, 'left'], ['→', 1, 0, 'right'], ['↑', 0, -1, 'up'], ['↓', 0, 1, 'down']];
const piece = computed(() => props.s.pieces.find(p => p.id === chosen.value));
const orderedPieces = computed(() => [...props.s.pieces].sort((a, b) => Number(a.id === chosen.value) - Number(b.id === chosen.value)));
const total = computed(() => sumFractionPieces(props.s.pieces));
const snapPreview = computed(() => drag.value && props.s.snap !== false ? snapFractionPiece(drag.value, props.s.pieces, snapTolerance()) : { x: drag.value?.x, y: drag.value?.y, guides: [] });
const pieceActionsStyle = computed(() => ({ left: Math.max(1, Math.min(72, (piece.value?.x || 0) / 5)) + '%', top: Math.max(1, (piece.value?.y || 0) / 3.5 - 6) + '%', zIndex: 10002 }));
watch(() => props.s.pieces, arr => { if (!piece.value) chosen.value = arr.at(-1)?.id || 0; }, { immediate: true });
watch(() => props.enabled, enabled => { if (!enabled) { drag.value = null; held.value = null; } });
function focusPiece(event, p) {
  const element = event.currentTarget;
  choose(p);
  // Raising a keyed SVG child can temporarily blur it in Chromium. Restore focus
  // after the move so the first arrow key works for a newly selected piece.
  nextTick(() => { if (element.isConnected && document.activeElement !== element) element.focus({ preventScroll: true }); });
}
function choose(p) { controlContext?.activate?.(); chosen.value = p.id; if (p.d <= 12) denominator.value = p.d; }
function accessiblePiece(p) { return (p.shape === 'partitioned-circle' ? `${p.d} equal circle pieces, ${p.shaded?.length || 0} shaded` : `Fraction ${fractionLabel(p.d)}, ${p.shape}, piece ${p.id}`) + (p.locked ? ', locked for students' : ''); }
function keyPiece(event, p) {
  if (!canMove(p)) return;
  choose(p);
  const step = event.shiftKey ? 10 : 1;
  const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
  if (delta) { event.preventDefault(); event.stopPropagation(); nudge(...delta); }
  else if (event.key.toLowerCase() === 'r') { event.preventDefault(); event.stopPropagation(); rotate(event.shiftKey ? 90 : 15); }
}
const isCircle = p => p.shape === 'circle' || p.shape === 'partitioned-circle';
const narrowPiece = p => p.d > (p.shape === 'square' ? 4 : 5);
function labelSize(p) {
  const length = pieceLabel(p.d).length;
  const base = p.shape === 'circle' ? (p.d <= 4 ? 12 : 9) : narrowPiece(p) ? Math.min(10, dimensions(p).width - 1) : 12;
  return Math.max(4, base * Math.min(1, 4 / length));
}
function labelTransform(p) {
  if (p.shape === 'circle') return p.d === 1 ? 'translate(46 46)' : circleLabelTransform(p.d);
  return `translate(${dimensions(p).width / 2} ${dimensions(p).height / 2})${narrowPiece(p) ? ' rotate(-90)' : ''}`;
}
function circleLabelTransform(d) {
  const angle = Math.PI / d, distance = radius * .65;
  return `translate(${46 + Math.sin(angle) * distance} ${46 - Math.cos(angle) * distance})${d > 5 ? ` rotate(${180 / d - 90})` : ''}`;
}
function sector(d) { const angle = 2 * Math.PI / d; return `M46 46 L46 ${46 - radius} A${radius} ${radius} 0 ${angle > Math.PI ? 1 : 0} 1 ${46 + radius * Math.sin(angle)} ${46 - radius * Math.cos(angle)} Z`; }
function previewSector(d) { const angle = 2 * Math.PI / d; return `M22 15 L22 3 A12 12 0 ${angle > Math.PI ? 1 : 0} 1 ${22 + 12 * Math.sin(angle)} ${15 - 12 * Math.cos(angle)} Z`; }
function point(event) {
  const svg = canvas.value, matrix = svg?.getScreenCTM?.();
  if (!svg || !matrix) return null;
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
}
function snapTolerance() { const matrix = canvas.value?.getScreenCTM?.(); return matrix ? 7 / Math.max(.1, Math.hypot(matrix.a, matrix.b)) : 4; }
function transform(p) {
  const position = drag.value?.id === p.id ? drag.value : p;
  const size = dimensions(p), center = isCircle(p) ? '46 46' : `${size.width / 2} ${size.height / 2}`;
  return `translate(${position.x} ${position.y}) rotate(${p.rotation} ${center})`;
}
const limit = boundedFractionCoordinate;
async function add(d, x, y) {
  if (!props.host || !props.enabled) return;
  denominator.value = d;
  await props.send('addPiece', { shape: shape.value, d, x: limit(x, maxX.value), y: limit(y, maxY.value) });
  announcement.value = `Added ${fractionLabel(d)} ${shape.value}`;
}
function addCircle() {
  if (!props.host || !props.enabled || !Number.isInteger(circleParts.value) || circleParts.value < 2 || circleParts.value > 30) return;
  const origin = props.objectOrigin || { x: 12, y: 8 }, offset = props.s.pieces.filter(p => p.shape === 'partitioned-circle').length * 16;
  props.send('addPiece', { shape: 'partitioned-circle', d: circleParts.value, x: limit(origin.x + offset, maxX.value), y: limit(origin.y + offset, freeBoard.value ? maxY.value : 160) });
}
function shade(p, sectorIndex) { if (!canMove(p)) return; choose(p); return props.send('shadeSector', { piece: p.id, sector: sectorIndex }); }
let suppressClick = false;
function take(event, d) {
  if (!props.host || !props.enabled || event.button !== 0) return;
  suppressClick = false;
  held.value = { d, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, clientX: event.clientX, clientY: event.clientY, moved: false };
  event.currentTarget.setPointerCapture?.(event.pointerId);
}
function previewTake(event) {
  if (!held.value || held.value.pointerId !== event.pointerId) return;
  held.value.clientX = event.clientX; held.value.clientY = event.clientY;
  held.value.moved ||= Math.hypot(event.clientX - held.value.startX, event.clientY - held.value.startY) > 4;
}
function cancelTake() { suppressClick = Boolean(held.value?.moved); held.value = null; }
function drop(event) {
  const h = held.value;
  if (!h || h.pointerId !== event.pointerId) return;
  previewTake(event);
  const p = point(event);
  suppressClick = h.moved;
  if (h.moved && p && p.x >= 0 && p.x <= (freeBoard.value ? 500 : 400) && p.y >= 0 && p.y <= (freeBoard.value ? 350 : 252)) add(h.d, p.x, p.y);
  held.value = null;
}
function addFromClick(d) {
  if (!suppressClick) add(d, (freeBoard.value ? props.objectOrigin?.x ?? 12 : 12) + (Math.floor(props.s.pieces.length / 6) % 3) * 105, (freeBoard.value ? props.objectOrigin?.y ?? 8 : 8) + (props.s.pieces.length % 6) * 29);
  suppressClick = false;
}
function grab(event, p) {
  choose(p);
  if (!canMove(p) || event.button !== 0) return;
  const value = point(event); if (!value) return;
  event.stopPropagation(); event.preventDefault();
  const sectorIndex = event.target.closest('[data-sector]')?.dataset.sector;
  drag.value = { ...p, offsetX: value.x - p.x, offsetY: value.y - p.y, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, sector: sectorIndex === undefined ? null : Number(sectorIndex), moved: false };
  canvas.value.setPointerCapture?.(event.pointerId);
}
function move(event) {
  const d = drag.value; if (!d || d.pointerId !== event.pointerId) return;
  d.moved ||= Math.hypot(event.clientX - d.clientX, event.clientY - d.clientY) > 4;
  if (!d.moved) return;
  const value = point(event); if (!value) return;
  d.x = Math.max(0, Math.min(maxX.value, value.x - d.offsetX));
  d.y = Math.max(0, Math.min(!freeBoard.value && isCircle(d) ? 160 : maxY.value, value.y - d.offsetY));
}
async function place(p, x, y, rotation) {
  if (!canMove(p)) return;
  await props.send('movePiece', { piece: p.id, x: limit(x, maxX.value), y: limit(y, !freeBoard.value && isCircle(p) ? 160 : maxY.value), rotation });
  announcement.value = `Moved piece ${p.id}`;
}
async function finish(event) {
  if (!drag.value || drag.value.pointerId !== event.pointerId) return;
  move(event);
  const d = drag.value;
  if (!canMove(d)) { drag.value = null; return; }
  if (!d.moved) { drag.value = null; if (d.sector !== null) shade(d, d.sector); return; }
  const snapped = props.s.snap !== false ? snapFractionPiece(d, props.s.pieces, snapTolerance()) : d;
  d.x = snapped.x; d.y = snapped.y;
  try { await place(d, d.x, d.y, d.rotation); } finally { if (drag.value?.pointerId === event.pointerId) drag.value = null; }
}
function cancelDrag() { drag.value = null; }
function nudge(dx, dy) { if (piece.value && canMove(piece.value)) return place(piece.value, piece.value.x + dx, piece.value.y + dy, piece.value.rotation); }
function rotate(degrees = 15) { if (typeof degrees !== 'number') degrees = 15; if (piece.value && canMove(piece.value)) return place(piece.value, piece.value.x, piece.value.y, (piece.value.rotation + degrees) % 360); }
</script>
<style scoped>
.tile-workbench { color: #193747; display: flex; flex-direction: column; gap: 12px; font-family: inherit; }
.mat { flex: 1; min-width: 0; }
.fraction-surface { display: block; width: 100%; min-height: 160px; touch-action: none; overflow: visible; }
.board-fractions { position: absolute; inset: 0; width: 100%; height: 100%; min-height: 0; pointer-events: none; z-index: 1; }
.fraction-piece { pointer-events: visiblePainted; cursor: grab; touch-action: none; stroke: #1f3b4838; stroke-width: .6; filter: drop-shadow(0 .7px .6px #1c36471a); }
.fraction-piece.moving { cursor: grabbing; filter: drop-shadow(0 2px 2px #1c364733); }
.fraction-piece.piece-locked { cursor: default; }
.fraction-piece text { stroke: none; pointer-events: none; font-family: inherit; font-weight: 600; fill: #142c38; }
.fraction-piece:focus-visible { outline: none; stroke: #287bcc; stroke-width: 1.3; }
.selection-outline { fill: none; stroke: #2686cf; stroke-width: .75; stroke-dasharray: 2 1.2; pointer-events: none; }
.tile-highlight { stroke: #fff; stroke-opacity: .4; stroke-width: .7; pointer-events: none; }
.circle-sector { cursor: pointer; stroke: #56717d; stroke-width: .6; pointer-events: visiblePainted; touch-action: manipulation; }
.circle-rim { stroke: #56717d; stroke-width: 3.6; stroke-opacity: .3; pointer-events: stroke; cursor: grab; touch-action: none; }
.fraction-piece.chosen .circle-rim,.circle-rim:hover{stroke:#237f9f;stroke-opacity:.7}
.circle-sector:focus-visible { outline: none; stroke: #146db4; stroke-width: 2; }
.snap-guides { stroke: #21988d; stroke-width: .6; stroke-dasharray: 2 2; pointer-events: none; }
.empty-guide { fill: none; stroke: #bdd0d4; stroke-width: .8; stroke-dasharray: 3 3; }
.empty-guide text { fill: #779098; stroke: none; font-size: 10px; font-family: inherit; }
.fraction-tray { display: flex; align-items: center; gap: 14px; padding: 2px 3px; flex-wrap: nowrap; }
.tray-label { display: flex; flex-direction: column; gap: 3px; white-space: nowrap; padding-right: 2px; color: #6c828b; font-size: 10px; }
.tray-eyebrow { font-size: 9px; letter-spacing: .13em; font-weight: 750; color: #1c5f65; }
.shape-select select { border: 1px solid #ccdadf; border-radius: 7px; background: #fff; color: #2b4857; padding: 8px 24px 8px 9px; font-size: 12px; min-height: 34px; width: 122px; }
.fraction-supply { display: flex; align-items: center; gap: 5px; }
.fraction-tray .supply-piece { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; width: 48px; min-width: 48px; height: 55px; padding: 1px 2px 5px; border: 1px solid #d5e0e4; border-radius: 7px; background: #fff; color: #264654; font-size: 11px; font-weight: 650; font-variant-numeric: tabular-nums; touch-action: none; cursor: grab; transition: border-color .12s, box-shadow .12s; }
.fraction-tray .supply-piece:hover { border-color: #6ba99d; box-shadow: 0 2px 5px #184b4a14; background: #fbfefd; }
.fraction-tray .supply-piece.supply-active { border-color: #208779; box-shadow: 0 0 0 1px #20877925; }
.fraction-tray .supply-piece:disabled { cursor: default; opacity: .5; }
.supply-preview { display: block; width: 40px; height: 28px; pointer-events: none; flex: none; }
.circle-controls { display: flex; align-items: center; gap: 10px; white-space: nowrap; }
.circle-controls label { display: flex; gap: 6px; align-items: center; font-size: 12px; }
.circle-controls input { width: 56px; }
.tray-note, .student-hint { color: #607e87; font-size: 12px; }
.student-hint { display: flex; align-items: center; gap: 7px; }
.fraction-inspector { display: flex; flex-direction: column; gap: 12px; padding: 6px 0 12px; }
.fraction-inspector h4 { color: #1c4554; font-size: 11px; text-transform: uppercase; letter-spacing: .08em; margin: 3px 0 0; }
.fraction-inspector .property-row, .fraction-position .property-row { display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 10px; font-size: 12px; }
.property-row select { max-width: 160px; }
.property-row input[type=color] { border: 1px solid #c8dadf; background: white; border-radius: 6px; padding: 3px; width: 36px; height: 28px; cursor: pointer; }
.fraction-inspector .property-toggle { display: flex; flex-direction: row; align-items: flex-start; gap: 8px; font-size: 12px; line-height: 1.5; }
.property-toggle input { margin: 3px 0 0; accent-color: #1a877c; }
.property-toggle small { display: block; font-size: 10px; color: #6a808a; margin-top: 1px; }
.inspector-note { color: #6a808a; font-size: 11px; line-height: 1.55; margin: 0; }
.fraction-position, .fraction-total { border-top: 1px solid #deE7eb; padding: 10px 0; font-size: 12px; }
.fraction-position summary, .fraction-total summary { font-weight: 600; cursor: pointer; margin-bottom: 8px; }
.position-buttons { display: flex; gap: 4px; margin: 10px 0; }
.fraction-total strong { display: block; font-size: 23px; font-weight: 650; margin: 8px 0; font-variant-numeric: tabular-nums; }
.piece-actions { position: absolute; display: flex; align-items: center; gap: 2px; background: #fff; border: 1px solid #c8d9e0; border-radius: 9px; padding: 4px; box-shadow: 0 5px 18px #173c501c; white-space: nowrap; pointer-events: auto; }
.selected-value { padding: 0 8px; font: 650 12px system-ui; color: #264e61; border-right: 1px solid #e0e8eb; margin-right: 2px; }
.piece-actions button { display: grid; place-items: center; border: 0; background: white; color: #335669; border-radius: 5px; width: 30px; height: 30px; min-height: 30px; cursor: pointer; padding: 0; }
.piece-actions button:hover { background: #e9f5f2; color: #146c62; }
.piece-actions .remove-piece:hover { color: #a64245; background: #fceeee; }
.piece-actions button:disabled { opacity: .45; cursor: default; }
.fraction-drag-ghost { position: fixed; z-index: 100000; pointer-events: none; display: flex; align-items: center; gap: 8px; padding: 10px 14px; border: 1px solid #59727f40; border-radius: 7px; background: var(--piece-color); color: #183442; font: 650 16px system-ui; box-shadow: 0 6px 20px #18344233; }
.fraction-drag-ghost span { font-size: 11px; font-weight: 500; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; clip: rect(0, 0, 0, 0); overflow: hidden; border: 0; white-space: nowrap; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid #288eaa; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .supply-piece { transition: none; } }
</style>
