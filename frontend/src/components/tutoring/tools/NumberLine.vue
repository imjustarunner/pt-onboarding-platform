<template>
  <div>
    <svg
      ref="chart"
      :class="{ vertical }"
      :viewBox="vertical ? '0 0 125 350' : '0 0 420 98'"
      role="img"
      aria-label="Number line with marker and jumps"
      @pointerdown="start"
      @pointermove="move"
      @pointerup="finish"
      @pointercancel="drag = null"
    >
      <g :transform="vertical ? 'translate(57 342) rotate(-90) scale(.82 1)' : 'translate(0 53)'">
        <path
          d="M16 0H404 M21 -4L16 0L21 4 M399 -4L404 0L399 4"
          fill="none"
          :stroke="s.tint"
          stroke-width="2"
        />
        <g v-for="n in ticks" :key="n" :transform="'translate(' + x(n) + ' 0)'">
          <path d="M0 -5V6" :stroke="s.tint" />
          <text
            v-if="s.labels"
            :transform="vertical ? 'rotate(90) translate(15 3)' : 'translate(0 21)'"
            text-anchor="middle"
          >
            {{ n }}
          </text>
        </g>
        <path
          v-for="(j, i) in s.jumps"
          :key="i"
          :d="
            'M' +
            x(j[0]) +
            ' -7 Q' +
            (x(j[0]) + x(j[1])) / 2 +
            ' -50 ' +
            x(j[1]) +
            ' -7 l' +
            (j[1] > j[0] ? -5 : 5) +
            ' -3'
          "
          fill="none"
          :stroke="s.tint"
          stroke-width="2"
        />
        <circle
          :cx="x(drag ?? s.marker)"
          cy="0"
          r="7"
          :fill="s.endpoint === 'open' ? 'white' : s.tint"
          :stroke="s.tint"
          stroke-width="3"
        />
      </g>
    </svg>
    <ToolControls tray><div class="tool-controls" v-if="enabled">
      <label>Drag to<select v-model="gesture"><option value="marker">Move marker</option><option value="jump">Draw jump</option></select></label>
      <label
        >Mark at<select v-model.number="chosen">
          <option v-for="n in ticks" :key="n" :value="n">{{ n }}</option>
        </select></label
      >
      <button @click="send('marker', { value: chosen })">Move marker</button
      ><button :disabled="chosen === s.marker" @click="send('jump', { value: chosen })">Jump here</button>
    </div></ToolControls>
    <ToolControls><details v-if="host">
      <summary>Axis settings</summary>
      <form class="tool-controls" @submit.prevent="send('range', { min, max, step })">
        <label>From<input type="number" step="any" v-model.number="min" required /></label
        ><label>To<input type="number" step="any" v-model.number="max" required /></label
        ><label>Step<input type="number" step="any" v-model.number="step" required /></label
        ><button>Apply range</button>
      </form>
      <div class="tool-controls">
        <label
          >Axis<select :value="s.orientation" @change="style({ orientation: $event.target.value })">
            <option>horizontal</option>
            <option>vertical</option>
          </select></label
        ><label
          >Marker<select :value="s.endpoint" @change="style({ endpoint: $event.target.value })">
            <option>closed</option>
            <option>open</option>
          </select></label
        ><label
          ><input
            type="checkbox"
            :checked="s.labels"
            @change="style({ labels: $event.target.checked })"
          />Labels</label
        ><input
          aria-label="Axis color"
          type="color"
          :value="s.tint"
          @change="style({ tint: $event.target.value })"
        />
      </div>
    </details></ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { computed, ref, watch } from 'vue';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const chart = ref(null),
  drag = ref(null),
  chosen = ref(0),
  min = ref(0),
  max = ref(10),
  step = ref(1);
watch(
  () => [props.s.min, props.s.max, props.s.step, props.s.marker],
  ([a, b, c, m]) => {
    min.value = a;
    max.value = b;
    step.value = c;
    chosen.value = m;
  },
  { immediate: true },
);
const gesture = ref("marker");
let origin;
const vertical = computed(() => props.s.orientation === 'vertical');
const ticks = computed(() =>
  Array.from({ length: 1 + Math.round((props.s.max - props.s.min) / props.s.step) }, (_, i) =>
    Number((props.s.min + i * props.s.step).toFixed(3)),
  ),
);
const x = (v) => 26 + ((v - props.s.min) / (props.s.max - props.s.min)) * 368;
function style(p) {
  props.send('axis', {
    orientation: props.s.orientation,
    labels: props.s.labels,
    endpoint: props.s.endpoint,
    tint: props.s.tint,
    ...p,
  });
}
function valueAt(e) {
  const group = chart.value.firstElementChild;
  const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(group.getScreenCTM().inverse());
  const index = Math.max(
    0,
    Math.min(ticks.value.length - 1, Math.round(((local.x - 26) / 368) * (ticks.value.length - 1))),
  );
  return ticks.value[index];
}
function start(e) {
  if (!props.enabled) return;
  chart.value.setPointerCapture(e.pointerId);
  origin = valueAt(e);
  drag.value = valueAt(e);
}
function move(e) {
  if (drag.value !== null) drag.value = valueAt(e);
}
function finish(e) {
  if (drag.value === null) return;
  drag.value = null;
  const value=valueAt(e);
  if (!props.enabled) return;
  if (gesture.value==='jump' && value!==origin) props.send('jump',{from:origin,value});
  if (gesture.value==='marker') props.send('marker',{value});
}
</script>
<style scoped>
svg {
  width: 100%;
  display: block;
  touch-action: none;
}
svg.vertical {
  height: 220px;
}
text {
  font-size: 12px;
  fill: #20384c;
}
</style>
