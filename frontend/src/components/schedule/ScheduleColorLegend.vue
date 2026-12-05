<template>
  <details class="schedule-color-legend" aria-label="Schedule color key">
    <summary data-tour="my-schedule-color-key">Color key</summary>
    <div class="legend-content">
    <div class="legend-items">
      <span v-for="option in primary" :key="option.key" class="legend-item">
        <span class="legend-swatch" :style="swatch(option)" aria-hidden="true"></span>{{ option.label }}
      </span>
    </div>
    <details v-if="remaining.length">
      <summary>{{tutoring?'Counseling and other event colors':'Other event colors'}}</summary>
      <div class="legend-items">
        <span v-for="option in remaining" :key="option.key" class="legend-item">
          <span class="legend-swatch" :style="swatch(option)" aria-hidden="true"></span>{{ option.label }}
        </span>
      </div>
    </details>
    <span class="legend-hint">Req means an office request is pending. Stripes mark a pending request or a provisional item. Unconfirmed means the client hasn’t confirmed the appointment.</span>
    <span class="legend-hint">Change colors in Settings → Display → Calendar colors.</span>
    </div>
  </details>
</template>
<script setup>
import {computed} from 'vue';
import { SCHEDULE_COLOR_OPTIONS, scheduleColorFill } from '../../utils/scheduleAppearance.js';
const props = defineProps({ colors: { type: Object, default: () => ({}) }, dark: Boolean,learningOnly:Boolean,tutoring:Boolean });
const primaryKeys = ['client_session', 'supervision', 'supervision_group', 'interview', 'office_assigned', 'office_booked', 'schedule_hold', 'availability', 'intake_in_person', 'intake_virtual', 'supervision_open', 'training'];
const primary = computed(()=>SCHEDULE_COLOR_OPTIONS.filter(option => props.learningOnly ? ['client_session','intake_virtual','intake_in_person','availability','schedule_hold'].includes(option.key) : primaryKeys.includes(option.key)).map(option=>({...option,label:props.learningOnly?({client_session:'Tutoring session',intake_virtual:'Virtual tutoring opening',intake_in_person:'In-person tutoring opening',availability:'Reachable hours',schedule_hold:'Schedule block'}[option.key]||option.label):option.label.replace(/intake/gi,'enrollment')})));
const remaining = computed(()=>props.learningOnly?[]:SCHEDULE_COLOR_OPTIONS.filter(option=>!primaryKeys.includes(option.key)).map(option=>({...option,label:option.label.replace(/intake/gi,'enrollment')})));
const swatch = option => {
  const color = /^#[\da-f]{6}$/i.test(props.colors[option.key]) ? props.colors[option.key] : option.color;
  return { backgroundColor: scheduleColorFill(color, props.dark), borderColor: `${color}a6` };
};
</script>
<style scoped>
.schedule-color-legend { font-size:12px; color:var(--text-primary,#334155); }
.schedule-color-legend > summary { display:inline-block; padding:7px 10px; border:1px solid var(--border,#cbd5e1); border-radius:8px; background:var(--bg-card,#fff); font-weight:600; }
.legend-content { display:flex; flex-wrap:wrap; gap:10px 14px; padding:10px 0; }
.legend-items { display:flex; flex-wrap:wrap; gap:6px 14px; }
.legend-item { display:inline-flex; align-items:center; gap:6px; }
.legend-swatch { width:14px; height:14px; flex:0 0 14px; border:1px solid; border-radius:4px; }
summary { cursor:pointer; }
details[open] { flex-basis:100%; }
details[open] summary { margin-bottom:8px; }
.legend-hint { color:var(--text-secondary,#64748b); }
</style>
