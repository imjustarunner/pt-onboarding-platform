<template>
  <section class="overview-section" :data-tour="`dash-section-${sectionId}`" :aria-label="label">
    <slot :collapse-control="CollapseControl" />
  </section>
</template>

<script setup>
import { h } from 'vue';
import { ChevronUp } from '@lucide/vue';

const props = defineProps({ label: String, sectionId: String });
const emit = defineEmits(['collapse']);

const CollapseControl = () => h('button', {
  type: 'button',
  class: 'section-collapse',
  'aria-label': `Collapse ${props.label} to a summary card`,
  onClick: () => emit('collapse')
}, [h(ChevronUp, { size: 16, 'aria-hidden': 'true' }), 'Collapse']);
</script>

<style scoped>
.overview-section { min-width: 0; }
.overview-section > :deep(*) { max-width: 100%; min-width: 0; box-sizing: border-box; }
.overview-section :deep(.dashboard-card-actions) {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
}
.overview-section :deep(button.section-collapse) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--border, #ccddef);
  border-radius: 7px;
  background: var(--bg-card, #fff);
  color: var(--text-primary, #142c49);
  padding: 6px 9px;
  min-height: 34px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.overview-section :deep(.section-collapse:hover) { background: var(--bg-secondary, #edf4fc); }
</style>
