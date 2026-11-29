<template>
  <section class="ov-card" data-tour="dash-overview-activity">
    <header class="ov-card-head">
      <h3 class="ov-card-title">Recent Activity</h3>
      <div class="dashboard-card-actions">
        <button type="button" class="ov-link" @click="$emit('navigate', 'notifications')">View All</button>
        <slot name="header-actions" />
      </div>
    </header>

    <DashboardCardStatus v-if="loading || error" :loading="loading" :error="error" label="Loading recent activity…" @retry="$emit('retry')" />
    <div v-else-if="!items.length" class="ov-empty">No recent notifications or open items.</div>
    <ul v-else class="ov-list">
      <li
        v-for="item in items"
        :key="item.id"
        class="ov-row"
        role="button"
        tabindex="0"
        @click="onClick(item)"
        @keydown.enter="onClick(item)"
      >
        <span class="ov-icon" :class="iconClass(item)" aria-hidden="true">{{ iconFor(item.kind, item.status) }}</span>
        <div class="ov-body">
          <div class="ov-title" :class="{ unread: item.unread }">{{ activityLabel(item.title) }}</div>
          <div v-if="item.subtitle" class="ov-sub">{{ activityLabel(item.subtitle) }}</div>
        </div>
        <span v-if="item.at" class="ov-when">{{ formatWhen(item.at) }}</span>
      </li>
    </ul>
  </section>
</template>

<script setup>
import DashboardCardStatus from './DashboardCardStatus.vue';
const props = defineProps({
  learning: Boolean,
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  items: { type: Array, default: () => [] }
});

const activityLabel = value => props.learning ? String(value || '').replace(/\bclients\b/gi,'students').replace(/\bclient\b/gi,'student') : value;
const emit = defineEmits(['retry', 'navigate']);

const iconFor = (kind, status) => {
  if (kind === 'submission_update') {
    const st = String(status || '').toLowerCase();
    if (st === 'rejected') return '✕';
    if (st === 'deferred') return '↩';
    if (st === 'approved' || st === 'paid' || st === 'applied') return '✓';
    return '📋';
  }
  if (kind === 'tasks') return '✓';
  if (kind === 'tickets') return '🎫';
  if (kind === 'notes_to_sign') return '✍';
  return '🔔';
};

const formatWhen = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const now = Date.now();
  const diff = now - d.getTime();
  if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.round(diff / 60000))}m`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.round(diff / 3600000)}h`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

const iconClass = (item) => {
  if (item.kind === 'submission_update') {
    const st = String(item.status || '').toLowerCase();
    if (st === 'rejected') return 'ov-icon ov-icon--submission-rejected';
    if (st === 'deferred') return 'ov-icon ov-icon--submission-deferred';
    if (st === 'approved' || st === 'paid' || st === 'applied') return 'ov-icon ov-icon--submission-approved';
    return 'ov-icon ov-icon--submission';
  }
  return `ov-icon ov-icon--${item.kind}`;
};

const onClick = (item) => {
  if (item.navTarget) {
    emit('navigate', item.navTarget);
    return;
  }
  if (item.kind === 'notification') emit('navigate', 'notifications');
  else emit('navigate', 'checklist');
};
</script>

<style scoped>
.ov-card {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  padding: 16px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}
.ov-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.ov-card-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: #111827;
}
.ov-link {
  background: none;
  border: none;
  color: #7c3aed;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}
.ov-link:hover { text-decoration: underline; }
.ov-empty { font-size: 13px; color: #6b7280; padding: 8px 0; }
.ov-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ov-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 4px;
  border-radius: 8px;
  cursor: pointer;
}
.ov-row:hover { background: #f9fafb; }
.ov-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  flex-shrink: 0;
  background: #f3f4f6;
}
.ov-icon--notification { background: #dbeafe; }
.ov-icon--tasks { background: #dcfce7; }
.ov-icon--tickets { background: #fef3c7; }
.ov-icon--notes_to_sign { background: #f3e8ff; }
.ov-icon--submission { background: #e0f2fe; }
.ov-icon--submission-approved { background: #dcfce7; color: #166534; }
.ov-icon--submission-rejected { background: #fee2e2; color: #b91c1c; }
.ov-icon--submission-deferred { background: #fef3c7; color: #b45309; }
.ov-body { flex: 1; min-width: 0; }
.ov-title {
  font-size: 13px;
  color: #374151;
  line-height: 1.3;
}
.ov-title.unread { font-weight: 700; color: #111827; }
.ov-sub { font-size: 11px; color: #9ca3af; margin-top: 1px; }
.ov-when { font-size: 11px; color: #9ca3af; white-space: nowrap; }

[data-theme="dark"] .ov-card {
  background: #1e2126;
  border-color: #3a3f48;
}
[data-theme="dark"] .ov-card-title { color: var(--text-primary, #cbd5e1); }
[data-theme="dark"] .ov-empty { color: var(--text-secondary, #94a3b8); }
[data-theme="dark"] .ov-row:hover { background: #252930; }
[data-theme="dark"] .ov-icon { background: #2a2f38; }
[data-theme="dark"] .ov-title { color: var(--text-primary, #cbd5e1); }
[data-theme="dark"] .ov-title.unread { color: #e2e8f0; }
[data-theme="dark"] .ov-sub { color: var(--text-secondary, #94a3b8); }
[data-theme="dark"] .ov-when { color: #64748b; }
</style>
