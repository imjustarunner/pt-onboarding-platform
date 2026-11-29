<template>
  <section class="ov-actions-card" data-tour="dash-overview-actions">
    <header class="ov-actions-header">
      <div class="ov-actions-heading">
        <span class="ov-actions-heading-icon"><Zap :size="18" aria-hidden="true" /></span>
        <h3>Quick Actions</h3>
      </div>
      <div class="dashboard-card-actions"><slot name="header-actions" /></div>
    </header>

    <div v-for="group in groups" :key="group.label" class="ov-action-group">
      <h4>{{ group.label }}</h4>
      <ul class="ov-actions">
        <li v-for="action in group.actions" :key="action.id">
          <button type="button" class="ov-action" @click="$emit('action', action)">
            <span class="ov-action-icon" aria-hidden="true">
              <img v-if="productIcons[action.id]" :src="productIcons[action.id]" alt="" />
              <component :is="actionIcons[action.id]" v-else :size="18" />
            </span>
            <span class="ov-action-body">
              <strong>{{ action.title }}</strong>
              <small>{{ action.description }}</small>
            </span>
            <ChevronRight class="ov-action-arrow" :size="16" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup>
import { Bell, CalendarDays, CalendarPlus, ChevronRight, FileSignature, Presentation, Timer, UsersRound, Zap } from '@lucide/vue';
import { FUNDTHRED } from '../../config/fundthredProduct.js';
import { CONVERSA_ICON_URL } from '../../constants/conversa.js';

defineProps({ groups: { type: Array, default: () => [] } });
defineEmits(['action']);

const productIcons = { chats: CONVERSA_ICON_URL, submit_claim: FUNDTHRED.icon };
const actionIcons = {
  notes_to_sign: FileSignature,
  supervision: UsersRound,
  log_time: Timer,
  open_schedule: CalendarDays,
  add_availability: CalendarPlus,
  admin_meetings: Presentation,
  notifications: Bell
};
</script>

<style scoped>
.ov-actions-card {
  --action-ink: var(--text-primary, #142c49);
  --action-muted: var(--text-secondary, #4a6079);
  --action-line: var(--border-color, #d6e2ef);
  --action-wash: var(--bg-secondary, #edf4fc);
  border: 1px solid var(--action-line);
  border-radius: 12px;
  padding: 14px;
  background: var(--bg-card, #fff);
  color: var(--action-ink);
}
.ov-actions-header, .ov-actions-heading { display: flex; align-items: center; gap: 8px; }
.ov-actions-header { flex-wrap: wrap; margin-bottom: 12px; }
.ov-actions-heading h3 { margin: 0; font-size: 1rem; }
.ov-actions-heading-icon, .ov-action-icon {
  display: grid;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  place-items: center;
  border-radius: 8px;
  background: var(--action-wash);
  color: var(--action-ink);
}
.ov-action-icon img { width: 22px; height: 22px; object-fit: contain; }
.ov-action-group + .ov-action-group { margin-top: 12px; }
.ov-action-group h4 { margin: 0 0 5px; font-size: .76rem; font-weight: 650; color: var(--action-muted); }
.ov-actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 6px;
  padding: 0;
  margin: 0;
  list-style: none;
}
.ov-action {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 52px;
  height: 100%;
  padding: 6px 8px;
  border: 1px solid var(--action-line);
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.ov-action:hover { background: var(--action-wash); }
.ov-action:focus-visible { outline: 2px solid #346fa5; outline-offset: 2px; }
.ov-action-body { display: grid; flex: 1; gap: 2px; min-width: 0; }
.ov-action-body strong { font-size: .86rem; }
.ov-action-body small { font-size: .75rem; color: var(--action-muted); }
.ov-action-arrow { flex-shrink: 0; color: var(--action-muted); }
</style>
