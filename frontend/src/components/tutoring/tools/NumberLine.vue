<template>
  <div class="number-line" :class="{ 'number-line--vertical': vertical }" :style="{ '--line-color': s.tint }">
    <svg ref="chart" class="number-line-graphic" :viewBox="vertical ? '0 0 190 640' : '0 0 640 166'"
      aria-label="Number line with marker and jumps" @pointerdown="start" @pointermove="move"
      @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel" @keydown.esc.stop.prevent="cancel">
      <g ref="axis" :transform="vertical ? 'translate(-12 640) rotate(-90)' : 'translate(0 0)'">
        <path d="M22 102H618 M29 97L22 102L29 107 M611 97L618 102L611 107" fill="none" stroke="#526a7a" stroke-width="1.6" stroke-linecap="round" />
        <g v-for="n in ticks" :key="n" :transform="`translate(${x(n)} 102)`" class="number-line-tick">
          <path :d="Number.isInteger(n) ? 'M0 -7V8' : 'M0 -4V5'" :stroke="n === shownValue ? s.tint : '#8193a0'" :stroke-width="n === shownValue ? 2.4 : 1.3" />
          <text v-if="s.labels" :transform="vertical ? 'rotate(90) translate(25 5)' : 'translate(0 29)'" text-anchor="middle"
            :class="{ 'current-label': n === shownValue }">{{ label(n) }}</text>
        </g>
        <g v-for="(jump, i) in displayedJumps" :key="i" class="number-line-jump">
          <path :d="arc(jump)" fill="none" :stroke="s.tint" :stroke-opacity="selectedJump === i ? 1 : .7" :stroke-width="selectedJump === i ? 3 : 2" stroke-linecap="round" />
          <path :d="arrow(jump)" :fill="s.tint" />
          <text v-if="s.jumpLabels !== false" :x="(x(jump[0]) + x(jump[1])) / 2" :y="96 - arcHeight(jump)/2 - 9" text-anchor="middle"
            :transform="vertical ? `rotate(90 ${(x(jump[0])+x(jump[1]))/2} ${96-arcHeight(jump)/2-9})` : undefined" class="jump-label">{{ deltaLabel(jump) }}</text>
          <path :d="arc(jump)" fill="none" stroke="transparent" stroke-width="16" class="jump-hit" @pointerdown.stop="selectJump(i)" />
          <template v-if="enabled && selectedJump === i">
            <circle v-for="end in [0, 1]" :key="end" :cx="x(jump[end])" cy="96" r="5" fill="white" :stroke="s.tint" stroke-width="2" />
            <circle v-for="end in [0, 1]" :key="'handle-' + end" :cx="x(jump[end])" cy="96" r="14" fill="transparent" class="jump-handle"
              role="slider" tabindex="0" :aria-label="`Jump ${i+1} ${end === 0 ? 'start' : 'end'}`" :aria-valuemin="s.min" :aria-valuemax="s.max" :aria-valuenow="jump[end]"
              @pointerdown.stop="startEndpoint($event, i, end)" @keydown.stop="keyEndpoint($event, i, end)" />
          </template>
        </g>
        <g v-if="drag?.kind === 'jump' && drag.value !== drag.from" class="jump-preview" pointer-events="none">
          <path :d="arc([drag.from, drag.value])" fill="none" :stroke="s.tint" stroke-width="2.5" stroke-dasharray="5 4" />
          <text :x="(x(drag.from)+x(drag.value))/2" :y="96-arcHeight([drag.from,drag.value])/2-9" text-anchor="middle" class="jump-label">{{ deltaLabel([drag.from, drag.value]) }}</text>
          <circle :cx="x(drag.from)" cy="102" r="4" :fill="s.tint" />
        </g>
        <circle :cx="x(shownValue)" cy="102" r="15" :fill="s.tint" fill-opacity=".09" pointer-events="none" />
        <circle :cx="x(shownValue)" cy="102" r="7" :fill="s.endpoint === 'open' ? '#fff' : s.tint" :stroke="s.tint" stroke-width="2.7" pointer-events="none" />
        <circle class="marker-hit" :cx="x(shownValue)" cy="102" r="22" fill="transparent" role="slider" :tabindex="enabled ? 0 : -1"
          aria-label="Number line marker" :aria-disabled="!enabled" :aria-valuemin="s.min" :aria-valuemax="s.max" :aria-valuenow="shownValue" :aria-valuetext="label(shownValue)"
          @keydown.stop="keyMarker" />
      </g>
    </svg>
    <ToolControls tray>
      <div class="line-tray" aria-label="Number line actions">
        <div class="line-segmented" role="group" aria-label="Number line gesture">
          <button type="button" :disabled="!enabled" :aria-pressed="gesture === 'marker'" @click="gesture='marker'">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 14h14M10 5v9"/><circle cx="10" cy="9" r="3"/></svg>Move marker
          </button>
          <button type="button" :disabled="!enabled" :aria-pressed="gesture === 'jump'" @click="gesture='jump'">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 15Q10 -2 18 15m-5-2 5 2-1-5"/></svg>Draw jump
          </button>
        </div>
        <span class="line-divider" />
        <button class="line-step" type="button" aria-label="Move marker back one step" title="Move back one step" :disabled="!enabled || s.marker <= s.min" @click="stepMarker(-1)">−</button>
        <output class="line-current" aria-live="polite">{{ label(shownValue) }}</output>
        <button class="line-step" type="button" aria-label="Move marker forward one step" title="Move forward one step" :disabled="!enabled || s.marker >= s.max" @click="stepMarker(1)">+</button>
        <span class="line-hint">{{ gesture === 'jump' ? 'Drag between two ticks' : 'Drag the marker · arrow keys move one step' }}</span>
      </div>
    </ToolControls>
    <ToolControls>
      <div v-if="host" class="line-settings">
        <div class="line-setting-heading">Range & intervals</div>
        <div class="line-presets" role="group" aria-label="Number line presets">
          <button type="button" @click="preset(0, 10, 1)">0–10</button><button type="button" @click="preset(-5, 5, 1)">−5–5</button><button type="button" @click="preset(0, 1, .25)">Quarters</button>
        </div>
        <form @submit.prevent="applyRange" class="line-range-form">
          <label>From<input type="number" step="any" v-model.number="min" required /></label>
          <label>To<input type="number" step="any" v-model.number="max" required /></label>
          <label>Step<input type="number" step="any" v-model.number="step" required /></label>
          <button type="submit">Apply range</button>
        </form>
        <div class="line-setting-heading">Appearance</div>
        <label>Orientation<select aria-label="Orientation" :value="s.orientation" @change="style({orientation: $event.target.value})"><option value="horizontal">Horizontal</option><option value="vertical">Vertical</option></select></label>
        <label>Number labels<select aria-label="Number labels" :value="s.notation || 'decimal'" @change="displayStyle({notation: $event.target.value})"><option value="decimal">Whole numbers & decimals</option><option value="fraction">Whole numbers & fractions</option></select></label>
        <label>Marker<select aria-label="Marker style" :value="s.endpoint" @change="style({endpoint: $event.target.value})"><option value="closed">Filled point</option><option value="open">Open point</option></select></label>
        <label class="line-check"><input type="checkbox" :checked="s.labels" @change="style({labels: $event.target.checked})" />Show tick labels</label>
        <label class="line-check"><input type="checkbox" :checked="s.jumpLabels !== false" @change="displayStyle({jumpLabels: $event.target.checked})" />Show jump amounts</label>
        <label class="line-check">Accent color<input type="color" aria-label="Axis color" :value="s.tint" @change="style({tint: $event.target.value})" /></label>
        <p class="line-setting-note">Select an arc to adjust either end. The range supports up to 40 equal intervals.</p>
      </div>
      <details v-if="enabled" class="line-keyboard">
        <summary>Position by value</summary>
        <label>Mark at<select v-model.number="chosen"><option v-for="n in ticks" :key="n" :value="n">{{ label(n) }}</option></select></label>
        <button type="button" @click="send('marker', {value: chosen})">Place marker</button>
        <button type="button" :disabled="chosen === s.marker" @click="send('jump', {value: chosen})">Jump here</button>
      </details>
    </ToolControls>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import ToolControls from './ToolControls.vue';
import { numberLineTicks, numberLineValueAt, numberLineLabel } from '../../../config/teachingTools/numberLineModel.js';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const chart = ref(null), axis = ref(null), drag = ref(null), gesture = ref('marker'), selectedJump = ref(null);
const chosen = ref(0), min = ref(0), max = ref(10), step = ref(1);
watch(() => [props.s.min, props.s.max, props.s.step], ([a,b,c]) => { min.value=a; max.value=b; step.value=c; drag.value=null; selectedJump.value=null; }, {immediate:true});
watch(() => props.s.marker, v => { chosen.value=v; }, {immediate:true});
watch(() => props.enabled, v => { if (!v) cancel(); });
watch(() => props.s.revision, () => { cancel(); if (selectedJump.value >= props.s.jumps.length) selectedJump.value=null; });
const ticks = computed(() => numberLineTicks(props.s));
const vertical = computed(() => props.s.orientation === 'vertical');
const shownValue = computed(() => drag.value && drag.value.kind !== 'endpoint' ? drag.value.value : props.s.marker);
const displayedJumps = computed(() => props.s.jumps.map((j,i) => {
  if (drag.value?.kind !== 'endpoint' || drag.value.index !== i) return j;
  const copy=[...j]; copy[drag.value.end]=drag.value.value; return copy;
}));
const x = v => 44 + (v-props.s.min)/(props.s.max-props.s.min)*552;
const label = v => numberLineLabel(v, props.s.notation);
const arcHeight = j => Math.min(126, 48+Math.abs(x(j[1])-x(j[0]))*.17);
const arc = j => `M${x(j[0])} 96 Q${(x(j[0])+x(j[1]))/2} ${96-arcHeight(j)} ${x(j[1])} 96`;
const arrow = j => {
  // Follow the final tangent of the arc in either direction. The previous
  // leftward arrow collapsed to three collinear points.
  const dx=(x(j[1])-x(j[0]))/2, dy=arcHeight(j), length=Math.hypot(dx,dy);
  const ux=dx/length, uy=dy/length, tip=x(j[1]), bx=tip-ux*9, by=96-uy*9;
  return `M${tip} 96L${bx-uy*3.5} ${by+ux*3.5}L${bx+uy*3.5} ${by-ux*3.5}Z`;
};
const deltaLabel = j => { const n=Number((j[1]-j[0]).toFixed(3)); return (n>0?'+':'')+label(n); };
function valueAt(e) {
  const matrix=axis.value?.getScreenCTM?.();
  if (!matrix) return props.s.marker;
  const inverse=matrix.inverse();
  return numberLineValueAt(inverse.a*e.clientX+inverse.c*e.clientY+inverse.e,props.s);
}
function start(e) {
  if (!props.enabled || drag.value || (e.button !== undefined && e.button !== 0)) return;
  e.preventDefault();
  selectedJump.value=null;
  const value=valueAt(e);
  drag.value={kind:gesture.value,from:value,value,pointer:e.pointerId};
  chart.value.setPointerCapture?.(e.pointerId);
}
function startEndpoint(e,index,end) {
  if (!props.enabled || drag.value || (e.button !== undefined && e.button !== 0)) return;
  e.preventDefault();
  drag.value={kind:'endpoint',index,end,value:props.s.jumps[index][end],pointer:e.pointerId};
  chart.value.setPointerCapture?.(e.pointerId);
}
function selectJump(i) { if (props.enabled) selectedJump.value=i; }
function move(e) { if (drag.value && e.pointerId===drag.value.pointer) drag.value.value=valueAt(e); }
function cancel() { drag.value=null; }
function finish(e) {
  const d=drag.value;
  if (!d || e.pointerId!==d.pointer) return;
  const value=valueAt(e); drag.value=null;
  if (!props.enabled) return;
  if (d.kind==='marker' && value!==props.s.marker) props.send('marker',{value});
  else if (d.kind==='jump' && value!==d.from) props.send('jump',{from:d.from,value});
  else if (d.kind==='endpoint') { const j=[...props.s.jumps[d.index]]; j[d.end]=value; if(j[0]!==j[1]) props.send('updateJump',{index:d.index,from:j[0],value:j[1]}); }
}
function stepMarker(direction) {
  if (!props.enabled) return;
  const value=Number(Math.min(props.s.max,Math.max(props.s.min,props.s.marker+direction*props.s.step)).toFixed(3));
  if(value!==props.s.marker) props.send('marker',{value});
}
function keyMarker(e) {
  if(e.key==='Escape'){e.preventDefault();cancel();return;}
  if (!props.enabled) return;
  const direction={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[e.key];
  if(direction){e.preventDefault();stepMarker(direction);}
  else if(e.key==='Home'||e.key==='End'){ e.preventDefault(); props.send('marker',{value:e.key==='Home'?props.s.min:props.s.max}); }
}
function keyEndpoint(e,index,end) {
  if(e.key==='Escape'){e.preventDefault();cancel();return;}
  if(!props.enabled) return;
  const direction={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[e.key];
  if(!direction) return;
  e.preventDefault();const j=[...props.s.jumps[index]];j[end]=Number(Math.min(props.s.max,Math.max(props.s.min,j[end]+direction*props.s.step)).toFixed(3));
  if(j[0]!==j[1]&&j[end]!==props.s.jumps[index][end])props.send('updateJump',{index,from:j[0],value:j[1]});
}
function style(changes){ if(props.host)props.send('axis',{orientation:props.s.orientation,labels:props.s.labels,endpoint:props.s.endpoint,tint:props.s.tint,...changes}); }
function displayStyle(changes){ if(props.host)props.send('lineDisplay',{notation:props.s.notation||'decimal',jumpLabels:props.s.jumpLabels!==false,...changes}); }
function applyRange(){if(props.host)props.send('range',{min:min.value,max:max.value,step:step.value});}
function preset(a,b,c){ if(!props.host)return; min.value=a;max.value=b;step.value=c;applyRange(); }
</script>
<style scoped>
.number-line{width:100%;height:100%;color:#243f50;display:flex;flex-direction:column;justify-content:center;min-height:0}
.number-line-graphic{display:block;width:100%;height:100%;min-height:100px;overflow:visible;touch-action:none;user-select:none}
.number-line-tick text{font:500 15px/1 system-ui,sans-serif;fill:#536b79;font-variant-numeric:tabular-nums}
.number-line-tick .current-label{font-weight:750;fill:var(--line-color)}
.jump-label{font:650 13px/1 system-ui,sans-serif;fill:var(--line-color);paint-order:stroke;stroke:white;stroke-width:4px;stroke-linejoin:round}
.marker-hit,.jump-handle{cursor:grab}.marker-hit:active,.jump-handle:active{cursor:grabbing}.marker-hit:focus-visible,.jump-handle:focus-visible{stroke:#0c807a;stroke-dasharray:3 3;stroke-width:1.5;outline:none}.jump-hit{cursor:pointer}
.line-tray{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font:12px/1.4 system-ui,sans-serif;color:#506977}
.line-segmented{display:flex;padding:3px;background:#edf2f4;border:1px solid #dbe4e9;border-radius:11px;gap:3px}
.line-segmented button{display:flex;align-items:center;gap:7px;border:0!important;background:transparent!important;font-size:12px!important;padding:7px 11px!important;white-space:nowrap}
.line-segmented button[aria-pressed=true]{background:white!important;box-shadow:0 1px 4px #19394f16;color:#0d746e!important}
.line-segmented svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round}
.line-divider{height:24px;border-left:1px solid #d5e1e6;margin:0 5px}.line-tray .line-step{width:34px;height:34px;padding:0!important;font-size:19px!important}
.line-current{min-width:40px;text-align:center;font-size:16px;font-weight:700;color:#173b4c;font-variant-numeric:tabular-nums}.line-hint{margin-left:6px;font-size:11px}
.line-settings{display:grid;gap:12px;width:100%;font:12px/1.5 system-ui,sans-serif;color:#385565}.line-setting-heading{font-size:11px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;color:#6a818d;margin-top:5px}
.line-presets{display:flex;gap:5px}.line-presets button{flex:1;font-size:12px!important;padding:6px!important}
.line-range-form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.line-range-form label,.line-settings>label{display:grid;gap:5px;min-width:0;font-weight:550}.line-range-form input{width:100%!important;min-width:0}.line-range-form>button{grid-column:1/-1;background:#eff7f5!important;color:#12685f!important}
.line-settings select{width:100%;min-width:0;font-size:12px!important}.line-settings .line-check{display:flex;align-items:center;justify-content:space-between;gap:8px}.line-check input[type=checkbox]{accent-color:#147d76}.line-check input[type=color]{width:32px;height:28px;border:0;background:transparent}.line-setting-note{color:#6e8391;font-size:11px;margin:2px 0;line-height:1.6}
.line-keyboard{font-size:12px;margin-top:16px}.line-keyboard summary{cursor:pointer;color:#52717e}.line-keyboard label{display:flex;align-items:center;gap:7px;margin:8px 0}.line-keyboard button{margin:4px 4px 0 0}
@media(max-width:600px){.line-hint{display:none}.line-tray{gap:4px}.line-segmented button{padding:6px!important}.number-line-tick text{font-size:13px}}
</style>
