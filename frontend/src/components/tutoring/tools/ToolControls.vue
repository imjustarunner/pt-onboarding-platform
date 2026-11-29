<template>
  <Teleport v-if="!canvas || (active && destination)" :to="destination || 'body'" :disabled="!canvas">
    <div class="tool-control-group"><slot /></div>
  </Teleport>
</template>
<script setup>
import { computed, inject } from 'vue';
const props = defineProps({ tray: Boolean });
const context = inject('teaching-tool-controls', null);
const canvas = computed(() => context?.canvas.value);
const active = computed(() => context?.selected.value);
const destination = computed(() => props.tray || !context?.host.value ? context?.tray.value : context?.inspector.value);
</script>
<style scoped>
.tool-control-group { display: contents; }
</style>
