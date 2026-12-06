<template>
  <details v-show="total > 0 || unavailable" ref="menu" class="chart-todos" @keydown.esc="close">
    <summary><span class="chart-todos__dot" aria-hidden="true" />To do <span class="chart-todos__count">{{ total || '!' }}</span></summary>
    <div class="chart-todos__panel">
      <div class="chart-todos__heading"><strong>Client to do</strong><button type="button" aria-label="Close client to do" @click="close">Close</button></div>
      <ul v-if="actions.length" class="chart-todos__actions"><li v-for="alert in actions" :key="alert.id"><button type="button" @click="close(); $emit('alert-click', alert)">{{ alert.label }} →</button></li></ul>
      <ClientPendingTasks v-bind="$attrs" @summary-change="summary = $event" @open-note="close(); $emit('open-note', $event)" />
    </div>
  </details>
</template>
<script setup>
import { computed, ref } from 'vue';
import ClientPendingTasks from '../../billing/ClientPendingTasks.vue';
defineOptions({ inheritAttrs: false });
const props = defineProps({ alerts: { type: Array, default: () => [] } });
defineEmits(['alert-click', 'open-note']);
const menu = ref(null), summary = ref({ count: 0, unavailable: false });
const actions = computed(() => props.alerts.filter(alert => alert.id !== 'unsigned-notes'));
const total = computed(() => actions.value.length + summary.value.count);
const unavailable = computed(() => summary.value.unavailable);
function close() { if (menu.value) menu.value.open = false; }
function open() { if (menu.value) { menu.value.open = true; menu.value.scrollIntoView?.({ block: 'nearest' }); } }
defineExpose({ open, close });
</script>
<style scoped>
.chart-todos{position:relative;flex:0 0 auto;margin-left:10px;color:var(--text-primary,#193354)}
summary{display:flex;align-items:center;gap:8px;cursor:pointer;min-height:44px;padding:10px 14px;border:1px solid #d8be73;border-radius:10px;background:#fff9e8;font-weight:700;list-style:none}
summary::-webkit-details-marker{display:none}.chart-todos__count{min-width:23px;text-align:center;border-radius:20px;background:#8b6925;color:white;padding:2px 5px}
.chart-todos__dot{width:8px;height:8px;border-radius:50%;background:#a47a22;animation:todo-pulse 2.8s ease-in-out infinite}
.chart-todos__panel{position:absolute;right:0;top:calc(100% + 8px);width:min(640px,85vw);max-height:70vh;overflow:auto;z-index:30;background:var(--bg,#fff);border:1px solid var(--border,#d9e4f1);border-radius:14px;box-shadow:0 10px 35px #17334a26}
.chart-todos__heading{display:flex;align-items:center;justify-content:space-between;padding:16px}.chart-todos__actions{list-style:none;margin:0;padding:0 16px 16px}.chart-todos__actions button{width:100%;text-align:left;padding:12px;color:inherit;background:#fff9e8;border:1px solid #ead9ab;border-radius:8px;cursor:pointer}
.chart-todos__actions li+li{margin-top:8px}.chart-todos__heading button{border:0;background:transparent;color:inherit;cursor:pointer}
@keyframes todo-pulse{50%{opacity:.4}}@media(prefers-reduced-motion:reduce){.chart-todos__dot{animation:none}}
</style>
