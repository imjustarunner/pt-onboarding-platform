<template>
  <section class="activity" :aria-label="title">
    <div class="mode">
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
    </div>
    <fieldset :disabled="busy">
      <component :is="renderer" :s="s" :host="host" :enabled="enabled" :send="command" />
    </fieldset>
    <button
      v-if="!host && s.toolId !== ids.timer && ['practice', 'assess'].includes(s.mode)"
      :disabled="!enabled"
      @click="command('submit', {})"
    >
      {{ s.submitted ? 'Submitted' : 'Submit my work' }}
    </button>
  </section>
</template>
<script setup>
import { computed } from 'vue';
import { ids, modes, tools } from '../../../config/teachingTools/catalog.js';
import NumberLine from './NumberLine.vue';
import FractionTiles from './FractionTiles.vue';
import Geoboard from './Geoboard.vue';
import Counters from './Counters.vue';
import DataTable from './DataTable.vue';
import DragLabels from './DragLabels.vue';
import SandTimer from './SandTimer.vue';
const props = defineProps({ s: Object, host: Boolean, editable: Boolean, busy: Boolean, send: Function });
const renderer = computed(
  () =>
    ({
      [ids.table]: DataTable,
      [ids.labels]: DragLabels,
      [ids.line]: NumberLine,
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
  if (!props.busy) props.send({ revision: props.s.revision, action, ...payload });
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
.activity :deep(summary) {
  cursor: pointer;
  margin: 0.4rem 0;
}
</style>
