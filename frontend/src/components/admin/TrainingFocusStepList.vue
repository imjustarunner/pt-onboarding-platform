<template>
  <div class="focus-step-list">
    <div v-if="loading" class="loading-steps">Loading steps…</div>
    <div v-else-if="!steps.length" class="no-steps">
      <p>No lessons in this course yet.</p>
    </div>
    <div v-else class="steps-list">
      <div
        v-for="(step, index) in steps"
        :key="step.id"
        class="step-item"
        @dragover="canEdit && $event.preventDefault()"
        @drop.prevent="dropOn(step.id)"
      >
        <span v-if="canEdit" draggable="true" class="drag-handle" aria-hidden="true" title="Drag to reorder" @dragstart="startDrag(step.id, $event)" @dragend="dragged = null">⠿</span>
        <div class="step-order">{{ index + 1 }}</div>
        <div class="step-type-badge">{{ stepTypeLabel(step.stepType) }}</div>
        <div class="step-info">
          <strong>{{ step.title }}</strong>
          <span v-if="step.documentActionType" class="step-meta">{{ step.documentActionType }}</span>
          <label v-if="canEdit" class="due-days">
            Due in
            <input
              type="number"
              min="0"
              :value="step.dueDateDays ?? ''"
              placeholder="—"
              @change="onDueDaysChange(step, $event)"
            />
            days
          </label>
          <span v-else-if="step.dueDateDays != null" class="step-meta">
            Due in {{ step.dueDateDays }} days
          </span>
        </div>
        <div v-if="canEdit" class="step-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="index === 0"
            @click="$emit('move', step.id, 'up')"
          >
            ↑
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="index === steps.length - 1"
            @click="$emit('move', step.id, 'down')"
          >
            ↓
          </button>
          <button
            v-if="step.stepType === 'module'"
            type="button"
            class="btn btn-primary btn-sm"
            @click="$emit('edit-module', step.referenceId)"
          >
            Open Builder
          </button>
          <button
            type="button"
            class="btn btn-warning btn-sm"
            @click="$emit('remove', step.id)"
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
const props = defineProps({
  steps: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: false }
});

const emit = defineEmits(['move', 'remove', 'edit-module', 'update-due-days', 'reorder']);
const dragged = ref(null);

function startDrag(id, event) {
  dragged.value = id;
  event.dataTransfer.setData('text/plain', String(id));
  event.dataTransfer.effectAllowed = 'move';
}

function dropOn(target) {
  const ids = props.steps.map(step => step.id);
  const source = ids.indexOf(dragged.value), destination = ids.indexOf(target);
  dragged.value = null;
  if (!props.canEdit || source < 0 || destination < 0 || source === destination) return;
  const [id] = ids.splice(source, 1);
  ids.splice(destination, 0, id);
  emit('reorder', ids);
}

const stepTypeLabel = (type) => {
  if (type === 'module') return 'Lesson';
  if (type === 'checklist_item') return 'Checklist';
  if (type === 'document') return 'Document';
  return type;
};

const onDueDaysChange = (step, event) => {
  const raw = event.target.value;
  const dueDateDays = raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0);
  emit('update-due-days', step.id, dueDateDays);
};
</script>

<style scoped>
.drag-handle { cursor: grab; padding: 6px; }
.steps-list {
  padding: 0;
}

.step-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid #e9ecef;
}

.step-order {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--primary, #2d6a4f);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

.step-type-badge {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 4px;
  background: #e9ecef;
  color: #495057;
  flex-shrink: 0;
}

.step-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.step-meta {
  margin-left: 8px;
  font-size: 12px;
  color: var(--text-secondary);
  text-transform: capitalize;
}

.due-days {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}

.due-days input {
  width: 64px;
  padding: 4px 6px;
  border: 1px solid var(--border, #dee2e6);
  border-radius: 4px;
}

.step-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
</style>
