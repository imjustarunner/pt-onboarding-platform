<template>
  <div class="editor" data-tour="school-soft-schedule">
    <div class="header">
      <div>
        <div class="title">Standing school places</div>
        <div class="subtitle">
          Reserve each client’s place with this provider and weekday. Actual appointment times appear in Booked school sessions. Canceling a visit keeps the client’s place reserved.
        </div>
      </div>
      <button class="btn btn-primary btn-sm" type="button" :disabled="saving" @click="save">
        {{ saving ? 'Saving…' : 'Save' }}
      </button>
    </div>

    <div v-if="error" class="error">{{ error }}</div>
    <p v-if="draftSlots.some(slot=>slot.appointment_linked)" class="subtitle">Linked slots are now shown as actual appointments in Booked school sessions. Their capacity and history are retained.</p>

    <div class="rows">
      <div
        v-for="(s, idx) in planningSlots"
        :key="slotKey(s, idx)"
        :class="['row', { 'row-highlight-client': isHighlightedSlot(s) }]"
      >
        <div class="client">
          <label class="label-inline" :for="`slot-client-${idx}`">
            <span class="k">Client</span>
            <select
              :id="`slot-client-${idx}`"
              v-model="s.client_id"
              :class="['input', { 'input-locked': isLockedClientId(s.client_id) }]"
            >
              <option value="">Open slot</option>
              <option v-for="c in caseloadClients" :key="c.id" :value="Number(c.id)" :style="optionStyle(c)">
                {{ displayClient(c) }}
              </option>
            </select>
          </label>
        </div>

        <div v-if="!dayOnly" class="time">
          <label class="label-inline" :for="`slot-start-${idx}`">
            <span class="k">Start</span>
            <input :id="`slot-start-${idx}`" v-model="s.start_time" type="time" class="input" />
          </label>
        </div>

        <div v-if="!dayOnly" class="time">
          <label class="label-inline" :for="`slot-end-${idx}`">
            <span class="k">End</span>
            <input :id="`slot-end-${idx}`" v-model="s.end_time" type="time" class="input" />
          </label>
        </div>

        <div class="note">
          <label class="label-inline" :for="`slot-note-${idx}`">
            <span class="k">Note</span>
            <input
              :id="`slot-note-${idx}`"
              v-model="s.note"
              type="text"
              class="input"
              placeholder="Room / pickup note"
            />
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { formatSchoolPortalClientLabel } from '../../../utils/schoolPortalClientLabel.js';
import { isSchoolScheduleClientLocked } from '../../../utils/schoolStaffRoiLabels.js';

const props = defineProps({
  dayOnly: { type: Boolean, default: false },
  slots: { type: Array, default: () => [] },
  caseloadClients: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false },
  error: { type: String, default: '' },
  // 'codes' | 'initials' | 'full_name'
  clientLabelMode: { type: String, default: 'codes' },
  highlightClientId: { type: [Number, String], default: null }
});

const isHighlightedSlot = (s) => {
  const hid = Number(props.highlightClientId || 0);
  if (!hid) return false;
  return Number(s?.client_id || 0) === hid;
};
const emit = defineEmits(['save']);

const draftSlots = ref([]);
const planningSlots = computed(()=>props.dayOnly ? draftSlots.value : draftSlots.value.filter(slot=>!slot.appointment_linked));

const normalize = (s) => {
  const rawId = Number(s?.client_id);
  return {
    id: s?.id || null,
    appointment_linked: s?.appointment_linked === true,
    client_id: Number.isFinite(rawId) && rawId > 0 ? rawId : '',
    start_time: s?.start_time ? String(s.start_time).slice(0, 5) : '',
    end_time: s?.end_time ? String(s.end_time).slice(0, 5) : '',
    note: s?.note ? String(s.note) : ''
  };
};

watch(
  () => props.slots,
  (next) => {
    draftSlots.value = (Array.isArray(next) ? next : []).map(normalize);
  },
  { immediate: true }
);

const slotKey = (s, idx) => String(s?.id || `draft-${idx}`);

const getClientById = (clientId) => {
  const id = Number(clientId || 0);
  if (!id) return null;
  return (Array.isArray(props.caseloadClients) ? props.caseloadClients : []).find((c) => Number(c?.id) === id) || null;
};

const isLockedClient = (c) => isSchoolScheduleClientLocked(c);
const isLockedClientId = (clientId) => isLockedClient(getClientById(clientId));
const optionStyle = (c) => (isLockedClient(c) ? { color: '#9ca3af' } : null);

const displayClient = (c) => {
  const mode = String(props.clientLabelMode || 'codes');
  if (isLockedClient(c) || mode !== 'full_name') {
    const src = mode === 'initials' ? (c?.initials || c?.identifier_code) : (c?.identifier_code || c?.initials);
    let raw = String(src || '').replace(/\s+/g, '');
    if (mode !== 'initials') raw = raw.toUpperCase();
    if (isLockedClient(c)) {
      if (raw) {
        if (raw.length >= 6) return `${raw.slice(0, 3)}${raw.slice(-3)}`;
        return raw;
      }
      return String(c?.school_portal_locked_label || 'NO ROI').trim() || 'NO ROI';
    }
    if (!raw) return `Client ${c?.id || ''}`.trim();
    if (raw.length >= 6) return `${raw.slice(0, 3)}${raw.slice(-3)}`;
    return raw;
  }
  return formatSchoolPortalClientLabel(c, 'full_name');
};

const save = () => {
  const out = draftSlots.value.map((s) => ({
    id: s.id || null,
    client_id: s.client_id === '' || s.client_id === null || s.client_id === undefined ? null : Number(s.client_id),
    start_time: s.start_time ? String(s.start_time) : null,
    end_time: s.end_time ? String(s.end_time) : null,
    note: s.note ? String(s.note) : null
  }));
  emit('save', out);
};
</script>

<style scoped>
.editor {
  border: 1px solid var(--border);
  border-radius: 12px;
  background: white;
  padding: 10px;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
.title {
  font-weight: 900;
  color: var(--text-primary);
}
.subtitle {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-secondary);
}
.rows {
  display: grid;
  gap: 4px;
}
.row {
  display: grid;
  grid-template-columns: minmax(170px, 210px) 180px 180px 1fr;
  gap: 12px;
  align-items: center;
  padding: 3px 0;
  border-bottom: 1px solid rgba(0,0,0,0.06);
}
.row-highlight-client {
  background: rgba(79, 70, 229, 0.08);
  border-radius: 8px;
}
label {
  display: block;
  font-size: 11px;
  font-weight: 800;
  color: var(--text-secondary);
}
.label-inline {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  min-width: 0;
}
.label-inline .k {
  font-size: 11px;
  font-weight: 900;
  color: var(--text-secondary);
  flex: 0 0 auto;
}
.input {
  width: 100%;
  margin-top: 0;
  min-width: 0;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: white;
  color: var(--text-primary);
}
.input-locked {
  color: #6b7280;
  background: #f3f4f6;
  border-color: #d1d5db;
}
.client,
.time,
.note {
  min-width: 0;
}
.note .input {
  max-width: 720px;
}
.error {
  color: #c33;
  margin-bottom: 10px;
}
@media (max-width: 1050px) {
  .row {
    grid-template-columns: 1fr;
    grid-auto-rows: auto;
  }
  .client,
  .time,
  .note {
    grid-column: 1;
  }
}
</style>

