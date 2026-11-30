<template>
  <div class="geoboard-tool">
    <svg
      ref="grid"
      class="geoboard-surface"
      viewBox="0 0 360 360"
      role="group"
      aria-label="Geoboard pegs and bands"
      :aria-describedby="helpId"
      :class="{ stretching: !!drag, 'receiving-band': holding }"
      @pointermove="preview"
      @pointerup="finish"
      @pointercancel="cancelDrag"
      @lostpointercapture="captureLost"
      @keydown.esc.stop.prevent="cancelDrag"
    >
      <rect x="2" y="2" width="356" height="356" rx="19" :fill="s.boardColor" class="board-surface" />
      <rect x="9" y="9" width="342" height="342" rx="13" fill="none" stroke="#ffffff" stroke-opacity=".8" />
      <path d="M22 20H338" stroke="#ffffff" stroke-opacity=".65" stroke-width="2" stroke-linecap="round" />
      <g aria-hidden="true" class="coordinate-labels">
        <text v-for="n in s.size" :key="'x'+n" :x="position(n - 1, 0).x" y="21">{{ n }}</text>
        <text v-for="n in s.size" :key="'y'+n" x="19" :y="position(0, n - 1).y + 3">{{ n }}</text>
      </g>
      <g aria-hidden="true" class="pegs">
        <g v-for="n in s.size * s.size" :key="n" :transform="'translate(' + point(n - 1).x + ',' + point(n - 1).y + ')'">
          <ellipse cy="3" rx="6.4" ry="5.1" fill="#153b4f" fill-opacity=".13" />
          <circle r="4.8" :fill="s.pegColor" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.4" />
          <circle cx="-1.3" cy="-1.4" r="1.5" fill="#ffffff" fill-opacity=".47" />
        </g>
      </g>
      <g v-for="b in orderedBands" :key="b.id" :data-band="b.id" :class="{ 'active-band': chosen === b.id, 'read-only-band': !allowed(b) }">
        <polygon v-if="b.pegs.length > 2 || (drag?.band === b.id && drag.action === 'addVertex')" :points="points(b)" :fill="b.color" :fill-opacity="chosen === b.id ? .13 : .07" stroke="none" pointer-events="none" />
        <polyline :points="outlinePoints(b)" :stroke="b.color" stroke-opacity=".20" stroke-width="8" stroke-linejoin="round" stroke-linecap="round" fill="none" pointer-events="none" transform="translate(0 1)" />
        <polyline :points="outlinePoints(b)" :stroke="b.color" :stroke-width="chosen === b.id ? 4.8 : 3.8" stroke-linejoin="round" stroke-linecap="round" fill="none" pointer-events="none" />
        <polyline :points="outlinePoints(b)" stroke="#ffffff" stroke-opacity=".23" stroke-width="1" stroke-linejoin="round" stroke-linecap="round" fill="none" pointer-events="none" transform="translate(-.65 -.65)" />
        <line
          v-for="(edge, i) in edges(b)" :key="'edge'+i"
          :x1="edge[0].x" :y1="edge[0].y" :x2="edge[1].x" :y2="edge[1].y"
          class="band-edge" :class="{ movable: allowed(b) }"
          :data-edge="i" stroke="transparent" stroke-width="20"
          @pointerdown.stop.prevent="start($event, b, i, 'addVertex')"
          @click.stop="chosen = b.id"
        />
        <g v-for="(p, i) in shownPoints(b)" :key="'vertex'+i" :transform="'translate('+p.x+','+p.y+')'" class="band-handle">
          <circle v-if="chosen === b.id" r="8.3" fill="#ffffff" fill-opacity=".95" pointer-events="none" />
          <circle :r="chosen === b.id ? 5.3 : 4.3" :fill="b.color" stroke="#ffffff" stroke-width="1.2" pointer-events="none" />
          <circle
            r="16" fill="transparent" class="vertex-hit" :class="{ movable: allowed(b) }"
            :data-vertex="i" :tabindex="allowed(b) ? 0 : -1"
            :role="allowed(b) ? 'button' : undefined"
            :aria-label="vertexLabel(b, i)" :aria-disabled="!allowed(b)"
            @focus="chosen = b.id"
            @pointerdown.stop.prevent="start($event, b, i, 'vertex')"
            @keydown.stop="moveByKey($event, b, i)"
          />
        </g>
      </g>
      <g v-if="drag" aria-hidden="true" pointer-events="none" class="snap-target" :transform="'translate('+point(drag.peg).x+','+point(drag.peg).y+')'">
        <circle r="12" fill="#ffffff" fill-opacity=".6" :stroke="band?.color || '#176e78'" stroke-width="1.5" stroke-dasharray="3 3" />
        <circle r="3" :fill="band?.color || '#176e78'" />
      </g>
      <g v-if="!s.bands.length" aria-hidden="true" pointer-events="none" class="empty-guide">
        <rect x="79" y="151" width="202" height="58" rx="10" fill="#ffffff" fill-opacity=".94" stroke="#cadcd6" />
        <text x="180" y="175" class="empty-title">{{ host ? 'Start with a rubber band' : 'Watch your tutor build a shape' }}</text>
        <text x="180" y="193">{{ host ? 'Drag one from the tray below' : 'Your work will appear here' }}</text>
      </g>
      <text x="24" y="345" class="board-footer">{{ s.size }} × {{ s.size }}</text>
      <text x="336" y="345" class="board-footer" text-anchor="end">1 space = 1 unit</text>
    </svg>

    <div v-if="band && s.measure && s.mode !== 'assess'" class="measurement-strip" aria-live="polite">
      <span><small>{{ band.pegs.length === 2 ? 'Length' : 'Perimeter' }}</small><strong>{{ formattedLength }} <i>units</i></strong></span>
      <span><small>Area</small><strong v-if="measure.area !== null">{{ measure.area.toLocaleString() }} <i>units²</i></strong><strong v-else class="undefined-area">{{ band.pegs.length < 3 ? 'Open shape' : 'Not a simple polygon' }}</strong></span>
    </div>
    <Teleport to="body"><div v-if="holding && supplyPreview?.moved" class="band-drag-ghost" :style="{ left: supplyPreview.x + 10 + 'px', top: supplyPreview.y + 12 + 'px', color: supplyPreview.color }" aria-hidden="true"><svg viewBox="0 0 64 44"><ellipse cx="32" cy="23" rx="24" ry="14" fill="none" stroke="currentColor" stroke-width="5" opacity=".16" /><ellipse cx="32" cy="20" rx="24" ry="14" fill="none" stroke="currentColor" stroke-width="3.5" /></svg></div></Teleport>
    <span :id="helpId" class="sr-only">Drag a band corner, then release to snap to a peg. Pull an edge to make another corner. Focus a corner and use arrow keys to move it one peg. Escape cancels a drag.</span>
    <span class="sr-only" role="status" aria-live="polite">{{ announcement }}</span>
    <p v-if="error" class="geoboard-error" role="alert">{{ error }}</p>

    <ToolControls tray>
      <div class="band-tray" :class="{ 'student-tray': !host }">
        <div class="tray-caption"><strong>{{ host ? 'Rubber bands' : 'Your bands' }}</strong><span>{{ host ? 'Drag onto a peg · click to add' : 'Choose a band, then move its corners' }}</span></div>
        <div v-if="host" class="band-supply" role="group" aria-label="Rubber band colors">
          <button v-for="swatch in swatches" :key="swatch.color" type="button" class="rubber-band-supply" :style="{ '--band-color': swatch.color }" :title="'Drag or add a '+swatch.name+' rubber band'" :aria-label="'Add '+swatch.name+' rubber band'" :disabled="!enabled || s.bands.length >= 24" @pointerdown="startBand($event, swatch.color)" @pointermove="previewBand" @pointerup="dropBand" @pointercancel="cancelBand" @lostpointercapture="holding = false" @click="addFromButton(swatch.color)">
            <svg viewBox="0 0 44 32" aria-hidden="true"><ellipse cx="22" cy="17" rx="14" ry="9" fill="none" stroke="currentColor" stroke-width="5" opacity=".13" /><ellipse cx="22" cy="15" rx="14" ry="9" fill="none" stroke="currentColor" stroke-width="3" /><path d="M13 10Q22 5 31 10" fill="none" stroke="#fff" stroke-width="1" opacity=".5" /></svg>
          </button>
        </div>
        <div v-if="host" class="band-shape" role="group" aria-label="New rubber band shape"><button type="button" :aria-pressed="starter === 'triangle'" title="Start with a triangle" @click="starter = 'triangle'">△</button><button type="button" :aria-pressed="starter === 'line'" title="Start with a line" @click="starter = 'line'">—</button></div>
        <div v-if="!host && s.bands.length" class="band-choices" role="group" aria-label="Select a rubber band"><button v-for="b in s.bands.filter(shared)" :key="b.id" type="button" :aria-pressed="chosen === b.id" :style="{ '--band-color': b.color }" @click="chosen = b.id"><i />Band {{ b.id }}</button></div>
        <span v-if="!host && !s.bands.some(shared)" class="no-shared-band">Your tutor can give you a band.</span>
      </div>
    </ToolControls>

    <ToolControls>
      <div v-if="host" class="geo-inspector">
        <section class="inspector-section"><h4>Board</h4><div class="grid-choice" role="group" aria-label="Geoboard grid size"><button v-for="size in [5, 7]" :key="size" type="button" :disabled="s.bands.length > 0 || !enabled" :aria-pressed="s.size === size" @click="style({ size })">{{ size }} × {{ size }}</button></div><small v-if="s.bands.length" class="setting-help">Start a new board to change its grid.</small><div class="color-row"><label>Board<input type="color" :value="s.boardColor" aria-label="Board color" @change="style({ boardColor: $event.target.value })" /></label><label>Pegs<input type="color" :value="s.pegColor" aria-label="Peg color" @change="style({ pegColor: $event.target.value })" /></label></div><label class="toggle-setting"><input type="checkbox" :checked="s.measure" @change="style({ measure: $event.target.checked })" /><span>Show measurements<small>Hidden during assessment</small></span></label></section>
        <section v-if="s.bands.length" class="inspector-section"><h4>Bands <span>{{ s.bands.length }}</span></h4><div class="band-list" role="group" aria-label="Select a band"><button v-for="b in s.bands" :key="b.id" type="button" :aria-pressed="chosen === b.id" @click="chosen = b.id"><i :style="{ background: b.color }" /><span>Band {{ b.id }}</span><small>{{ shared(b) ? 'Student can move' : 'Tutor only' }}</small></button></div><template v-if="band"><label class="toggle-setting"><input type="checkbox" :checked="shared(band)" @change="commit('grantBand', { band: band.id, shared: $event.target.checked })" /><span>Student can move this band<small>Other bands keep their permissions</small></span></label><label class="band-color">Band color<input type="color" :value="band.color" @change="commit('bandColor', { band: band.id, color: $event.target.value })" /></label><div class="band-actions"><button v-if="band.previousPegs" type="button" @click="commit('restoreBand', { band: band.id })">Restore shape</button><button class="remove-band" type="button" @click="commit('removeBand', { band: band.id })">Remove band</button></div></template></section>
        <p class="interaction-tip">Drag a corner to move it. Pull the middle of an edge to add a corner. The dashed ring shows where it will land.</p>
      </div>
      <details v-if="band && allowed(band)" class="coordinate-controls"><summary>Position by coordinates</summary><div class="coordinate-fields"><label>Corner<select v-model.number="index"><option v-for="(_, i) in band.pegs" :value="i" :key="i">{{ i + 1 }}</option></select></label><label>Destination peg<select v-model.number="dest"><option v-for="n in s.size * s.size" :key="n" :value="n - 1">Column {{ (n - 1) % s.size + 1 }}, row {{ Math.floor((n - 1) / s.size) + 1 }}</option></select></label></div><div class="band-actions"><button type="button" @click="adjust('vertex')">Move corner</button><button type="button" :disabled="band.pegs.length >= 32" @click="adjust('addVertex')">Add corner</button></div></details>
    </ToolControls>
  </div>
</template>

<script setup>
import { computed, getCurrentInstance, ref, watch } from 'vue';
import ToolControls from './ToolControls.vue';
import { sharedGeoboardBand } from '../../../config/teachingTools/instances.js';
import { bandMeasurements } from '../../../config/teachingTools/geometry.js';

const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, collaborateTools: Boolean, send: Function });
const helpId = 'geoboard-help-' + getCurrentInstance().uid;
const supplyPreview = ref(null);
const grid = ref(null), drag = ref(null), holding = ref(false), chosen = ref(null), starter = ref('triangle'), index = ref(0), dest = ref(0), error = ref(''), announcement = ref('');
const swatches = [{ color: '#287eb4', name: 'blue' }, { color: '#c65b5b', name: 'coral' }, { color: '#d69b32', name: 'gold' }, { color: '#2f927a', name: 'green' }, { color: '#8d68bd', name: 'violet' }];
const PADDING = 38, EXTENT = 284;
const position = (x, y) => ({ x: PADDING + x * EXTENT / (props.s.size - 1), y: PADDING + y * EXTENT / (props.s.size - 1) });
const point = peg => position(peg % props.s.size, Math.floor(peg / props.s.size));
const band = computed(() => props.s.bands.find(b => b.id === chosen.value));
const orderedBands = computed(() => [...props.s.bands].sort((a, b) => Number(a.id === chosen.value) - Number(b.id === chosen.value)));
const measure = computed(() => bandMeasurements(band.value?.pegs || [], props.s.size));
const formattedLength = computed(() => measure.value.length.toLocaleString(undefined, { maximumFractionDigits: 2 }));
const shared = b => sharedGeoboardBand(b, props.collaborateTools && props.s.mode === 'collaborate');
const allowed = b => props.enabled && (props.host || shared(b));
watch(() => props.s.bands, (list, previous) => {
  if (!band.value || (previous && list.length > previous.length)) chosen.value = list.at(-1)?.id ?? null;
}, { immediate: true });
watch(chosen, () => { index.value = 0; dest.value = band.value?.pegs[0] ?? 0; });
watch(() => [props.s.revision, props.enabled], () => {
  const active = props.s.bands.find(b => b.id === drag.value?.band);
  if (drag.value && (!active || !allowed(active) || (props.s.revision !== drag.value.revision && !drag.value.committing))) cancelDrag();
});

async function commit(action, details) {
  if (!props.enabled) return false;
  error.value = '';
  try { await props.send(action, details); return true; }
  catch (e) { error.value = e?.message || 'The board changed. Try the action again.'; return false; }
}
function style(details) {
  if (!props.host) return;
  return commit('boardStyle', { size: props.s.size, boardColor: props.s.boardColor, pegColor: props.s.pegColor, measure: props.s.measure, ...details });
}
function localPoint(e) {
  const matrix = grid.value?.getScreenCTM?.()?.inverse();
  if (matrix) return { x: matrix.a * e.clientX + matrix.c * e.clientY + matrix.e, y: matrix.b * e.clientX + matrix.d * e.clientY + matrix.f };
  const box = grid.value?.getBoundingClientRect();
  if (!box || !box.width || !box.height) return { x: PADDING, y: PADDING };
  const scale = Math.min(box.width, box.height) / 360;
  return { x: (e.clientX - box.left - (box.width - 360 * scale) / 2) / scale, y: (e.clientY - box.top - (box.height - 360 * scale) / 2) / scale };
}
function boundedPoint(e) {
  const p = localPoint(e), bound = n => Math.min(PADDING + EXTENT, Math.max(PADDING, n));
  return { x: bound(p.x), y: bound(p.y) };
}
function nearest(p) {
  const bound = n => Math.max(0, Math.min(props.s.size - 1, Math.round((n - PADDING) / EXTENT * (props.s.size - 1))));
  return bound(p.y) * props.s.size + bound(p.x);
}
function start(e, b, i, action) {
  if (drag.value || (e.button !== undefined && e.button !== 0)) return;
  chosen.value = b.id;
  error.value = '';
  if (!allowed(b) || (action === 'addVertex' && b.pegs.length >= 32)) return;
  const p = boundedPoint(e);
  drag.value = { band: b.id, index: i, action, p, peg: nearest(p), startX: e.clientX, startY: e.clientY, moved: false, pointerId: e.pointerId, revision: props.s.revision };
  grid.value?.setPointerCapture?.(e.pointerId);
}
function preview(e) {
  const d = drag.value;
  if (!d || d.committing || (e.pointerId !== undefined && d.pointerId !== e.pointerId)) return;
  d.p = boundedPoint(e); d.peg = nearest(d.p);
  if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 3) d.moved = true;
}
async function finish(e) {
  const d = drag.value;
  if (!d || d.committing || (e.pointerId !== undefined && d.pointerId !== e.pointerId)) return;
  const b = props.s.bands.find(b => b.id === d.band), peg = nearest(boundedPoint(e));
  if (!b || !allowed(b) || !d.moved || (d.action === 'vertex' && b.pegs[d.index] === peg) || (d.action === 'addVertex' && [b.pegs[d.index], b.pegs[(d.index + 1) % b.pegs.length]].includes(peg))) { cancelDrag(); return; }
  d.committing = true; d.p = point(peg); d.peg = peg;
  const done = await commit(d.action, { band: d.band, index: d.index, peg });
  if (done) announcement.value = 'Band ' + d.band + ', corner at column ' + (peg % props.s.size + 1) + ', row ' + (Math.floor(peg / props.s.size) + 1) + '.';
  if (drag.value === d) drag.value = null;
}
function cancelDrag() { drag.value = null; }
function captureLost() { if (!drag.value?.committing) cancelDrag(); }
function shownPoints(b) {
  const pts = b.pegs.map(point), d = drag.value;
  if (d?.band === b.id && d.moved) { if (d.action === 'vertex') pts[d.index] = d.p; else pts.splice(d.index + 1, 0, d.p); }
  return pts;
}
const points = b => shownPoints(b).map(p => p.x + ',' + p.y).join(' ');
const outlinePoints = b => { const pts = shownPoints(b); return [...pts, ...(pts.length > 2 ? [pts[0]] : [])].map(p => p.x + ',' + p.y).join(' '); };
function edges(b) { const pts = shownPoints(b); return pts.slice(0, pts.length === 2 ? 1 : pts.length).map((p, i) => [p, pts[(i + 1) % pts.length]]); }
function vertexLabel(b, i) { const peg = b.pegs[i]; return 'Band ' + b.id + ', corner ' + (i + 1) + (peg === undefined ? '' : ', column ' + (peg % props.s.size + 1) + ', row ' + (Math.floor(peg / props.s.size) + 1)) + '. Arrow keys move one peg.'; }
function moveByKey(e, b, i) {
  if (e.key === 'Escape') { e.preventDefault(); cancelDrag(); return; }
  const deltas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (!deltas[e.key]) return;
  e.preventDefault();
  if (!allowed(b) || b.pegs[i] === undefined) return;
  const [dx, dy] = deltas[e.key], x = b.pegs[i] % props.s.size, y = Math.floor(b.pegs[i] / props.s.size), nx = Math.min(props.s.size - 1, Math.max(0, x + dx)), ny = Math.min(props.s.size - 1, Math.max(0, y + dy));
  if (nx === x && ny === y) return;
  return commit('vertex', { band: b.id, index: i, peg: ny * props.s.size + nx });
}
function adjust(action) { if (band.value && allowed(band.value)) return commit(action, { band: chosen.value, index: index.value, peg: dest.value }); }
let supplyColor = swatches[0].color, supplyStart = null, suppressClick = false;
function startBand(e, color) {
  if (!props.host || !props.enabled || (e.button !== undefined && e.button !== 0)) return;
  supplyColor = color; supplyStart = { x: e.clientX, y: e.clientY }; suppressClick = false; holding.value = true;
  supplyPreview.value = { x: e.clientX, y: e.clientY, color, moved: false };
  e.currentTarget?.setPointerCapture?.(e.pointerId);
}
function previewBand(e) {
  if (!holding.value || !supplyPreview.value) return;
  supplyPreview.value.x = e.clientX; supplyPreview.value.y = e.clientY;
  supplyPreview.value.moved = Math.hypot(e.clientX - supplyStart.x, e.clientY - supplyStart.y) > 5;
}
function dropBand(e) {
  if (!holding.value) return;
  holding.value = false;
  const moved = Math.hypot(e.clientX - supplyStart.x, e.clientY - supplyStart.y) > 5;
  suppressClick = moved;
  if (!moved || !props.host || !props.enabled) return;
  const p = localPoint(e);
  if (p.x >= 0 && p.x <= 360 && p.y >= 0 && p.y <= 360) return add(supplyColor, nearest(boundedPoint(e)));
}
function cancelBand() { holding.value = false; suppressClick = true; }
function add(color, peg = props.s.size + 1) {
  if (!props.host || !props.enabled) return;
  // Publishing a band does not grant student manipulation; sharing is an explicit per-band action.
  return commit('addBand', { color, peg, shape: starter.value, shared: false });
}
function addFromButton(color) { if (!suppressClick) add(color); suppressClick = false; }
</script>

<style scoped>
.geoboard-tool { position: relative; color: #173b4c; min-width: 0; }
.geoboard-surface { display: block; width: 100%; max-width: 420px; height: auto; aspect-ratio: 1; margin: 0 auto; overflow: visible; touch-action: none; user-select: none; filter: drop-shadow(0 5px 7px #173b4c0d); }
.board-surface { stroke: #a4bdb6; stroke-width: 1.3; }
.coordinate-labels { font: 9px system-ui, sans-serif; text-anchor: middle; fill: #506f68; opacity: .8; }
.board-footer { font: 9px system-ui, sans-serif; fill: #506f68; letter-spacing: .25px; }
.band-edge { cursor: pointer; }
.band-edge.movable, .vertex-hit.movable { cursor: grab; }
.stretching, .stretching .vertex-hit, .stretching .band-edge { cursor: grabbing; }
.vertex-hit:focus-visible { outline: none; stroke: #173b4c; stroke-width: 2; stroke-dasharray: 3 2; }
.read-only-band .vertex-hit { cursor: pointer; }
.receiving-band .board-surface { stroke: #178578; stroke-width: 2; }
.empty-guide { font: 10px system-ui, sans-serif; text-anchor: middle; fill: #5c756f; }
.empty-guide .empty-title { font-size: 12px; font-weight: 650; fill: #244c46; }
.measurement-strip { display: flex; justify-content: center; gap: 0; background: #ffffffef; border: 1px solid #d8e4e6; border-radius: 9px; width: fit-content; max-width: 100%; margin: 8px auto 0; padding: 7px 0; }
.measurement-strip > span { display: grid; gap: 2px; padding: 0 15px; }
.measurement-strip > span + span { border-left: 1px solid #dbe5e6; }
.measurement-strip small { font-size: 9px; text-transform: uppercase; letter-spacing: .7px; color: #637b85; }
.measurement-strip strong { font-size: 14px; font-variant-numeric: tabular-nums; }
.measurement-strip i { font-size: 10px; font-style: normal; font-weight: 400; color: #637b85; }
.measurement-strip .undefined-area { font-size: 11px; line-height: 20px; font-weight: 500; }
.band-tray { display: flex; align-items: center; gap: 14px; width: max-content; max-width: 100%; padding: 4px 0; }
.tray-caption { display: grid; gap: 3px; flex: 0 0 auto; }
.tray-caption strong { font-size: 12px; }
.tray-caption span, .no-shared-band { font-size: 10px; color: #627c89; }
.band-supply { display: flex; align-items: center; gap: 5px; }
.band-tray .rubber-band-supply { display: grid; place-items: center; width: 44px; min-width: 44px; height: 39px; min-height: 39px; padding: 0; color: var(--band-color); border: 1px solid #d8e4e8; background: #fff; border-radius: 8px; touch-action: none; cursor: grab; }
.rubber-band-supply:active { cursor: grabbing; }
.rubber-band-supply svg { width: 42px; height: 32px; display: block; }
.band-tray .rubber-band-supply:hover:not(:disabled) { border-color: var(--band-color); background: #fff; transform: translateY(-1px); }
.band-shape, .band-choices { display: flex; gap: 3px; }
.band-shape { border-left: 1px solid #d8e4e8; padding-left: 12px; }
.band-shape button { width: 35px; padding: 3px; font-size: 22px; line-height: 1; }
.band-shape button[aria-pressed=true], .grid-choice button[aria-pressed=true] { background: #e2f1ed; border-color: #81b5a9; color: #176557; }
.band-choices button { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.band-choices i, .band-list i { width: 10px; height: 10px; border-radius: 50%; background: var(--band-color); flex: 0 0 auto; }
.band-choices [aria-pressed=true] { border-color: var(--band-color); background: #fff; }
.geo-inspector { display: grid; gap: 16px; }
.inspector-section { display: grid; gap: 10px; }
.inspector-section + .inspector-section { border-top: 1px solid #dbe5e8; padding-top: 14px; }
.inspector-section h4 { display: flex; justify-content: space-between; margin: 0; font-size: 11px; letter-spacing: .6px; text-transform: uppercase; }
.inspector-section h4 span { font-size: 10px; color: #657d89; }
.grid-choice { display: flex; gap: 5px; }
.grid-choice button { flex: 1; }
.setting-help { font-size: 10px; color: #637b85; }
.color-row { display: flex; gap: 12px; }
.color-row label, .band-color { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; }
.color-row label { flex: 1; }
.geo-inspector input[type=color] { width: 31px; height: 28px; padding: 2px; border: 1px solid #c4d6dc; border-radius: 6px; background: #fff; cursor: pointer; }
.toggle-setting { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; }
.toggle-setting input { accent-color: #177c70; margin: 2px 0 0; }
.toggle-setting span { display: grid; gap: 4px; }
.toggle-setting small { color: #6d8189; font-size: 10px; line-height: 1.4; }
.band-list { display: grid; gap: 4px; }
.band-list button { display: flex; align-items: center; gap: 8px; text-align: left; padding: 8px; font-size: 12px; }
.band-list button[aria-pressed=true] { border-color: #84b5aa; background: #edf6f2; }
.band-list button small { font-size: 9px; margin-left: auto; color: #617d7a; }
.band-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.band-actions button { font-size: 11px; }
.band-actions .remove-band { color: #9a4b51; background: #fff; }
.interaction-tip { font-size: 11px; color: #637b85; line-height: 1.65; margin: 0; }
.coordinate-controls { margin-top: 12px; font-size: 11px; }
.coordinate-controls summary { cursor: pointer; color: #456674; }
.coordinate-fields { display: grid; grid-template-columns: 1fr 2fr; gap: 7px; margin: 9px 0; }
.coordinate-fields label { display: grid; gap: 4px; font-size: 10px; }
.coordinate-fields select { width: 100%; min-width: 0; font-size: 11px; }
.geoboard-error { padding: 8px; border-radius: 6px; background: #fff3ed; color: #974936; font-size: 11px; }
.band-drag-ghost { position: fixed; z-index: 2147483000; width: 64px; height: 44px; pointer-events: none; filter: drop-shadow(0 4px 4px #173b4c20); }
.band-drag-ghost svg { display: block; width: 64px; height: 44px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
@media (prefers-reduced-motion: reduce) { .rubber-band-supply:hover { transform: none; } }
</style>
