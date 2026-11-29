<template>
  <div>
    <table>
      <thead>
        <tr>
          <th>{{ s.headers[0] }}</th>
          <th>{{ s.headers[1] }} {{ s.unit }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in s.rows" :key="row.id">
          <td>
            <input
              :aria-label="'Observation ' + row.id"
              :disabled="!enabled"
              :value="row.label"
              maxlength="48"
              @change="cell(row, 'label', $event.target.value)"
            />
          </td>
          <td>
            <input
              type="number"
              step="any"
              :aria-label="'Value ' + row.id"
              :disabled="!enabled"
              :value="row.value"
              @change="cell(row, 'value', $event.target.value === '' ? null : $event.target.valueAsNumber)"
            />
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="s.chart" aria-label="Observation chart">
      <div v-for="r in s.rows.filter((r) => r.value !== null)" :key="r.id" class="bar-row">
        <span>{{ r.label }} · {{ r.value }} {{ s.unit }}</span
        ><meter :min="min" :max="max" :value="r.value" :aria-label="r.label || 'Value'" />
      </div>
    </div>
    <ToolControls><div v-if="host" class="tool-controls">
      <button type="button" @click="send('row', {})">Add row</button
      ><button type="button" @click="send('sortRows', {})">Sort by value</button>
      <label v-for="(h, i) in s.headers" :key="i"
        >Column {{ i + 1
        }}<input
          :value="h"
          maxlength="48"
          @change="style({ [i ? 'valueHeader' : 'labelHeader']: $event.target.value })"
      /></label>
      <label
        >Unit<input :value="s.unit" maxlength="20" @change="style({ unit: $event.target.value })"
      /></label>
      <label
        ><input type="checkbox" :checked="s.chart" @change="style({ chart: $event.target.checked })" />Show
        chart</label
      >
    </div></ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { computed } from 'vue';
const props = defineProps({ s: Object, enabled: Boolean, host: Boolean, send: Function });
const min = computed(() => Math.min(0, ...props.s.rows.map((r) => r.value ?? 0)));
const max = computed(() => Math.max(1, ...props.s.rows.map((r) => r.value ?? 0)));
function cell(row, column, value) {
  props.send('cell', { row: row.id, column, value });
}
function style(fields) {
  props.send('tableStyle', {
    labelHeader: props.s.headers[0],
    valueHeader: props.s.headers[1],
    unit: props.s.unit,
    chart: props.s.chart,
    ...fields,
  });
}
</script>
<style scoped>
table {
  width: 100%;
  text-align: left;
}
td input {
  width: 100%;
  max-width: 12em;
}
.bar-row {
  display: flex;
  align-items: center;
  gap: 0.5em;
}
.bar-row meter {
  flex: 1;
}
</style>
