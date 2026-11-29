<template>
  <section class="activity" :class="{ 'canvas-activity': canvas }" :aria-label="title">
    <ToolControls><div v-if="s.toolId !== ids.timer" class="mode">
      <label v-if="host"
        >Instruction mode
        <select
          aria-label="Instruction mode"
          :value="s.mode"
          :disabled="busy"
          @change="command('mode', { mode: $event.target.value })"
        >
          <option v-for="(label, key) in modes" :key="key" :value="key">{{ label }}</option>
        </select></label
      ><strong v-else>{{ modes[s.mode] }}</strong>
      <small v-if="!host">{{
        s.submitted
          ? 'Work submitted'
          : enabled
            ? 'Your turn'
            : s.mode === 'demonstrate'
              ? 'Watch your tutor'
              : 'Student editing is paused'
      }}</small>
    </div></ToolControls>
    <fieldset :disabled="busy">
      <component :is="renderer" v-bind="s.toolId === ids.fractions ? {boardSurface,objectOrigin,layer} : {}" :s="s" :host="host" :enabled="enabled" :send="command" />
    </fieldset>
    <ToolControls tray><button
      v-if="!host && s.toolId !== ids.timer && ['practice', 'assess'].includes(s.mode)"
      :disabled="!enabled"
      @click="command('submit', {})"
    >
      {{ s.submitted ? 'Submitted' : 'Submit my work' }}
    </button></ToolControls>
  </section>
</template>
<script setup>
import { computed, provide, toRef } from 'vue';
import ToolControls from './ToolControls.vue';
import { ids, modes, tools } from '../../../config/teachingTools/catalog.js';
import SoundBoxes from './SoundBoxes.vue';
import BaseTenBlocks from './BaseTenBlocks.vue';
import NumberLine from './NumberLine.vue';
import FractionTiles from './FractionTiles.vue';
import Geoboard from './Geoboard.vue';
import Counters from './Counters.vue';
import DataTable from './DataTable.vue';
import DragLabels from './DragLabels.vue';
import SandTimer from './SandTimer.vue';
const props = defineProps({ s: Object, boardSurface: Object, objectOrigin: Object, layer: Number, host: Boolean, editable: Boolean, busy: Boolean, send: Function, canvas: Boolean, selected: Boolean, inspector: Object, tray: Object });
const emit=defineEmits(['activate']);
provide('teaching-tool-controls', {...Object.fromEntries(['canvas','selected','inspector','tray','host'].map(key=>[key,toRef(props,key)])),activate:()=>emit('activate')});
const renderer = computed(
  () =>
    ({
      [ids.table]: DataTable,
      [ids.labels]: DragLabels,
      [ids.line]: NumberLine,
      [ids.sounds]: SoundBoxes,
      [ids.blocks]: BaseTenBlocks,
      [ids.fractions]: FractionTiles,
      [ids.pegs]: Geoboard,
      [ids.counters]: Counters,
      [ids.timer]: SandTimer,
    })[props.s.toolId],
);
const title = computed(() => tools.find((t) => t.id === props.s.toolId)?.title);
const enabled = computed(
  () =>
    !props.busy && props.editable && (props.host || (!props.s.submitted && props.s.mode !== 'demonstrate')),
);
function command(action, payload) {
  if (!props.busy) return props.send({ revision: props.s.revision, action, ...payload });
}
</script>
<style scoped>
.activity fieldset {
  padding: 0;
  margin: 0;
  min-width: 0;
  border: 0;
}
.mode,
.activity :deep(.tool-controls) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
  margin: 0.4rem 0;
}
.activity :deep(.tool-controls label) {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.8rem;
}
.activity :deep(input[type='number']) {
  width: 5em;
}
.activity :deep(button),
.activity select {
  min-height: 34px;
}
.mode small {
  color: #345665;
}
.canvas-activity { height: 100%; }
.canvas-activity fieldset { height: 100%; }
.canvas-activity :deep(fieldset > div) { height: 100%; }
.canvas-activity :deep(svg:not(.board-fractions)) { width: 100%; height: 100%; max-height: 100%; margin: 0; }
.canvas-activity :deep(.tile-workbench.detached) { pointer-events: none; }
.activity :deep(summary) {
  cursor: pointer;
  margin: 0.4rem 0;
}
.mode{height:40px;box-sizing:border-box;flex-wrap:nowrap}.activity :deep(button),.activity :deep(select),.activity :deep(input:not([type=color]):not([type=checkbox])){font:inherit;color:#153b4f;border:1px solid #a9c4c7;background:#fff;border-radius:8px;padding:.32rem .56rem}.activity :deep(button:not(:disabled):hover){background:#e3f5ef}.activity :deep(button:disabled){opacity:.6}.activity :deep(summary){color:#15665e;font-weight:600}.activity :deep(:focus-visible){outline:3px solid #138982;outline-offset:2px}
</style>
