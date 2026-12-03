<template>
  <section class="na-quick-session" aria-label="Quick session">
    <div class="na-quick-session__grid">
      <div class="na-quick-session__cell na-quick-session__cell--client">
        <span class="lbl">Client</span>
        <a
          v-if="profileHref && clientLabel"
          class="na-quick-session__client-link"
          :href="profileHref"
          target="_blank"
          rel="noopener noreferrer"
          :title="'Open client profile'"
        >
          <strong>{{ clientLabel }}</strong>
        </a>
        <strong v-else>{{ clientLabel || '—' }}</strong>
        <span v-if="clientLinked" class="badge">Chart linked</span>
        <span v-if="payerLabel" class="payer">Payer · {{ payerLabel }}</span>
      </div>
      <div class="na-quick-session__cell">
        <span class="lbl">Date of service</span>
        <input
          v-if="editable"
          type="date"
          class="na-quick-session__input"
          :value="dateOfService"
          @input="$emit('update:dateOfService', $event.target.value)"
        />
        <strong v-else>{{ dateOfService || '—' }}</strong>
      </div>
      <div class="na-quick-session__cell na-quick-session__cell--code">
        <div class="lbl na-quick-session__code-label">Service <slot name="service-information" /></div>
        <select
          v-if="editable && displayCodeChoices.length"
          class="na-quick-session__select"
          :value="serviceCodeSelectValue"
          @change="onCodeChange($event.target.value)"
        >
          <option v-for="opt in displayCodeChoices" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
          <option v-if="moreCodesAvailable && !showAllCodes" value="__choose_more__">
            Choose more…
          </option>
        </select>
        <strong v-else>{{ serviceCodeLabel || serviceCode || '—' }}</strong>
        <slot name="service-assist" />
      </div>
      <slot name="assessment-type" />
      <div class="na-quick-session__cell na-quick-session__cell--participants">
        <span class="lbl">Participants</span>
        <select
          v-if="editable"
          class="na-quick-session__select"
          :value="participants"
          @change="$emit('update:participants', $event.target.value)"
        >
          <option value="Client Only">Client Only</option>
          <option value="Client and Others">Client and Others</option>
          <option value="Others (client not present)">Others (client not present)</option>
        </select>
        <strong v-else>{{ participants || 'Client Only' }}</strong>
      </div>
      <div v-if="editable && needsAttendeeDetail" class="na-quick-session__cell"><span class="lbl">Other participants</span>
        <input
          type="text"
          class="na-quick-session__input na-quick-session__input--detail"
          :class="{ 'na-quick-session__input--required': attendeesRequired }"
          :value="participantsDetail"
          :placeholder="attendeesRequired ? 'Who attended? (required)' : 'Who attended? (e.g. mother, guardian)'"
          required
          @input="$emit('update:participantsDetail', $event.target.value)"
        />
        <span v-if="!editable && participantsDetail" class="detail">{{ participantsDetail }}</span>
        <span v-if="editable && attendeesRequired && !String(participantsDetail || '').trim()" class="na-quick-session__req">
          Name who attended
        </span>
      </div>
      <div class="na-quick-session__cell">
        <span class="lbl">Duration (min)</span>
        <input
          v-if="editable"
          type="number"
          min="1"
          max="240"
          class="na-quick-session__input na-quick-session__input--num"
          :value="durationMinutes"
          @change="$emit('update:durationMinutes', Number($event.target.value) || null)"
        />
        <strong v-else>{{ durationLabel }}</strong>
      </div>
      <div class="na-quick-session__cell na-quick-session__cell--location">
        <ClinicalLocationPicker :client-present="!/client.*(?:not present|absent)|without client/i.test(participants)" v-if="editable" :model-value="locationModel || {locationLabel}" :choices="locationChoices" @update:model-value="$emit('update:locationModel',$event)" />
        <template v-else><span class="lbl">Location</span><strong>{{ locationLabel || '—' }}</strong></template>
      </div>
      <div class="na-quick-session__cell">
        <span class="lbl">Start</span>
        <input
          v-if="editable"
          type="time"
          class="na-quick-session__input"
          :value="startTime"
          @input="$emit('update:startTime', $event.target.value)"
        />
        <strong v-else>{{ displayTime(startTime) }}</strong>
      </div>
      <div class="na-quick-session__cell">
        <span class="lbl">End</span>
        <input
          v-if="editable"
          type="time"
          class="na-quick-session__input"
          :value="endTime"
          @input="$emit('update:endTime', $event.target.value)"
        />
        <strong v-else>{{ displayTime(endTime) }}</strong>
      </div>
      <div class="na-quick-session__cell">
        <span class="lbl">Clinician</span>
        <strong>{{ clinicianLabel || '—' }}</strong>
      </div>
      <div v-if="editable && !finalized && (resolvedAddonMenuOptions.length || billingAddons.length)" class="na-quick-session__cell na-quick-session__cell--addons">
        <span class="lbl">Add-ons</span>
        <div class="na-quick-session__addon-wrap">
          <button
            type="button"
            class="na-quick-session__addon-btn"
            title="Add billing add-on codes"
            aria-haspopup="menu"
            :aria-expanded="addonMenuOpen ? 'true' : 'false'"
            @click="addonMenuOpen = !addonMenuOpen"
          >
            + Add on Code
          </button>
          <div
            v-if="addonMenuOpen"
            class="na-quick-session__addon-menu"
            role="menu"
          >
            <button
              v-for="opt in resolvedAddonMenuOptions"
              :key="`addon-opt-${opt.code}`"
              type="button"
              role="menuitemcheckbox"
              class="na-quick-session__addon-option"
              :aria-checked="isAddonSelected(opt.code) ? 'true' : 'false'"
              @click="onAddonMenuPick(opt.code)"
            >
              <span class="na-quick-session__addon-check" aria-hidden="true">
                {{ isAddonSelected(opt.code) ? '✓' : '' }}
              </span>
              <span>{{ opt.label || opt.code }}</span>
            </button>
          </div>
        </div>
        <div v-if="(billingAddons || []).length" class="na-quick-session__addon-chips">
          <span
            v-for="addon in billingAddons"
            :key="`qa-${addon.code}-${addon.units || 1}`"
            class="na-quick-session__addon-chip"
          >
            +{{ addon.code }}{{ addon.units > 1 ? ` ×${addon.units}` : '' }}
          </span>
        </div>
      </div>
    </div>
    <p v-if="durationHint" class="na-quick-session__hint">{{ durationHint }}</p>
    <p v-if="participantsFlag" class="na-quick-session__flag">
      Note may indicate others attended — update Participants or confirm client-only when signing.
    </p>
  </section>
</template>

<script setup>
import ClinicalLocationPicker from './ClinicalLocationPicker.vue';
import { computed, ref, watch } from 'vue';
import {
  EXTENDED_ENCOUNTER_CODE,
  isExtendedEncounterCode,
  psychotherapyCodeOptionLabel
} from '../../utils/noteAidSessionQueue.js';

function displayTime(value) {
  const match=/^(\d{1,2}):(\d{2})/.exec(value || '');
  if(!match)return value || '—';
  const hour=Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? 'PM' : 'AM'}`;
}
const props = defineProps({
  clientLabel: { type: String, default: '' },
  clientLinked: { type: Boolean, default: false },
  profileHref: { type: String, default: '' },
  payerLabel: { type: String, default: '' },
  dateOfService: { type: String, default: '' },
  serviceLabel: { type: String, default: '' },
  serviceCode: { type: String, default: '' },
  serviceCodeChoices: { type: Array, default: () => [] },
  /** All eligible codes for the logged-in user (Choose more…). */
  allServiceCodeChoices: { type: Array, default: () => [] },
  /** When units are 2 for 90834, treat as extended encounter in the select. */
  billingPrimaryUnits: { type: Number, default: 1 },
  participants: { type: String, default: 'Client Only' },
  participantsDetail: { type: String, default: '' },
  durationMinutes: { type: [Number, null], default: null },
  locationLabel: { type: String, default: '' },
  locationModel: { type: Object, default: null },
  locationChoices: { type: Array, default: () => [] },
  startTime: { type: String, default: '' },
  endTime: { type: String, default: '' },
  clinicianLabel: { type: String, default: '' },
  setupComplete: { type: Boolean, default: false },
  participantsFlag: { type: Boolean, default: false },
  attendeesRequired: { type: Boolean, default: false },
  editable: { type: Boolean, default: true },
  finalized: { type: Boolean, default: false },
  durationHint: { type: String, default: '' },
  billingAddons: { type: Array, default: () => [] },
  addonMenuOptions: { type: Array, default: () => [] },
  includeInteractiveComplexity: { type: Boolean, default: false },
  includeAfterHours99051: { type: Boolean, default: false }
});

const emit = defineEmits([
  'update:dateOfService',
  'update:serviceCode',
  'update:participants',
  'update:participantsDetail',
  'update:durationMinutes',
  'update:locationLabel',
  'update:locationModel',
  'update:startTime',
  'update:endTime',
  'toggle-setup',
  'choose-more-codes',
  'toggle-addon-code'
]);

const showAllCodes = ref(false);
const addonMenuOpen = ref(false);

const DEFAULT_ADDON_MENU = [
  { code: '90785', label: '90785 — Interactive complexity' },
  { code: '99051', label: '99051 — After hours' }
];

const resolvedAddonMenuOptions = computed(() => {
  const list = (props.addonMenuOptions || []).length
    ? props.addonMenuOptions
    : DEFAULT_ADDON_MENU;
  return list.map((o) => ({
    code: String(o.code || '').toUpperCase(),
    label: o.label || o.code
  })).filter((o) => o.code);
});

function isAddonSelected(code) {
  const c = String(code || '').toUpperCase();
  if (c === '90785') return !!props.includeInteractiveComplexity;
  if (c === '99051') return !!props.includeAfterHours99051;
  return (props.billingAddons || []).some((a) => String(a.code || '').toUpperCase() === c);
}

function onAddonMenuPick(code) {
  emit('toggle-addon-code', code);
  addonMenuOpen.value = false;
}

watch(
  () => props.serviceCodeChoices,
  () => { showAllCodes.value = false; }
);

const needsAttendeeDetail = computed(
  () => props.participants && props.participants !== 'Client Only'
);

const durationLabel = computed(() => {
  if (props.durationMinutes != null && props.durationMinutes !== '') return `${props.durationMinutes} min`;
  return '—';
});

function toOption(code) {
  const value = String(code || '').trim().toUpperCase();
  if (!value) return null;
  return { value, label: psychotherapyCodeOptionLabel(value) };
}

const toolChoices = computed(() => {
  const base = (props.serviceCodeChoices || []).map((c) => String(c).toUpperCase()).filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const c of base) {
    if (c === '90834' && !seen.has(EXTENDED_ENCOUNTER_CODE)) {
      // Keep standard 90834, and also offer extended after it when psychotherapy group.
      out.push(toOption(c));
      seen.add(c);
      out.push(toOption(EXTENDED_ENCOUNTER_CODE));
      seen.add(EXTENDED_ENCOUNTER_CODE);
      continue;
    }
    if (seen.has(c)) continue;
    out.push(toOption(c));
    seen.add(c);
  }
  return out.filter(Boolean);
});

const allChoices = computed(() => {
  const list = (props.allServiceCodeChoices || []).length
    ? props.allServiceCodeChoices
    : props.serviceCodeChoices;
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const c = String(raw).toUpperCase();
    if (!c || seen.has(c)) continue;
    seen.add(c);
    out.push(toOption(c));
    if (c === '90834' && !seen.has(EXTENDED_ENCOUNTER_CODE)) {
      seen.add(EXTENDED_ENCOUNTER_CODE);
      out.push(toOption(EXTENDED_ENCOUNTER_CODE));
    }
  }
  return out.filter(Boolean);
});

const moreCodesAvailable = computed(() => {
  const tool = new Set(toolChoices.value.map((o) => o.value));
  return allChoices.value.some((o) => !tool.has(o.value));
});

const displayCodeChoices = computed(() => (showAllCodes.value ? allChoices.value : toolChoices.value));

const serviceCodeSelectValue = computed(() => {
  const code = String(props.serviceCode || '').toUpperCase();
  if (
    (code === '90834' && Number(props.billingPrimaryUnits) >= 2)
    || isExtendedEncounterCode(code)
  ) {
    return EXTENDED_ENCOUNTER_CODE;
  }
  return code;
});

const serviceCodeLabel = computed(() => psychotherapyCodeOptionLabel(serviceCodeSelectValue.value));

function onCodeChange(raw) {
  const v = String(raw || '');
  if (v === '__choose_more__') {
    showAllCodes.value = true;
    emit('choose-more-codes');
    return;
  }
  emit('update:serviceCode', v);
}
</script>

<style scoped>
.na-quick-session {
  background: white;
  border: 1px solid var(--na-border, #e2e8f0);
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
}

.na-quick-session__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 175px), 1fr));
  gap: 10px 10px;
  align-items: start;
}

.lbl {
  display: block;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--na-muted, #64748b);
  margin-bottom: 2px;
}

.na-quick-session__cell {
  min-width: 0;
  overflow-wrap: anywhere;
}

.na-quick-session__cell strong {
  font-size: 0.8rem;
  line-height: 1.3;
  word-break: break-word;
}

.na-quick-session__client-link {
  color: inherit;
  text-decoration: none;
}

.na-quick-session__client-link:hover strong,
.na-quick-session__client-link:focus-visible strong {
  color: #0f766e;
  text-decoration: underline;
}

.badge {
  display: inline-block;
  margin-top: 4px;
  font-size: 0.65rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #0f766e;
  background: #ccfbf1;
  border-radius: 999px;
  padding: 2px 7px;
}

.payer {
  display: block;
  margin-top: 4px;
  font-size: 0.75rem;
  color: #475569;
  font-weight: 600;
}

.na-quick-session__input,
.na-quick-session__select {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 5px 8px;
  font: inherit;
  font-size: 0.78rem;
  background: #fff;
}

.na-quick-session__input--num {
  max-width: 5.5rem;
}

.na-quick-session__input--detail {
  margin-top: 4px;
}

.na-quick-session__input--required {
  border-color: #f59e0b;
}

.na-quick-session__req {
  display: block;
  margin-top: 2px;
  font-size: 0.72rem;
  color: #b45309;
}

.detail {
  display: block;
  margin-top: 2px;
  font-size: 0.78rem;
  color: #64748b;
}

.na-quick-session__setup {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid #f59e0b;
  background: #fffbeb;
  color: #92400e;
  border-radius: 10px;
  padding: 6px 10px;
  font: inherit;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.na-quick-session__addon-btn {
  border: 1px solid #1d4ed8;
  background: #eff6ff;
  color: #1e3a8a;
  border-radius: 10px;
  padding: 6px 10px;
  font: inherit;
  font-size: 0.78rem;
  font-weight: 800;
  cursor: pointer;
}

.na-quick-session__addon-wrap {
  position: relative;
  display: inline-block;
}

.na-quick-session__addon-menu {
  position: absolute;
  z-index: 30;
  top: calc(100% + 4px);
  left: 0;
  min-width: 14rem;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  padding: 4px;
}

.na-quick-session__addon-option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
  color: #0f172a;
}

.na-quick-session__addon-option:hover {
  background: #f1f5f9;
}

.na-quick-session__addon-check {
  width: 1rem;
  color: #0f766e;
  font-weight: 700;
}

.na-quick-session__addon-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}

.na-quick-session__addon-chip {
  font-size: 0.72rem;
  font-weight: 800;
  color: #1d4ed8;
  background: #dbeafe;
  border-radius: 999px;
  padding: 2px 8px;
}

.na-quick-session__setup .chev {
  opacity: 0.7;
}

.na-quick-session__hint {
  margin: 8px 0 0;
  font-size: 0.78rem;
  color: #64748b;
}

.na-quick-session__flag {
  margin: 8px 0 0;
  font-size: 0.8rem;
  color: #b45309;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 8px;
  padding: 6px 10px;
}


.na-quick-session__cell .lbl, .na-quick-session__cell :deep(.clp > label) {
  font-size: .76rem; font-weight: 650; text-transform: none; letter-spacing: normal;
  line-height: 1.4; color: #42576c;
}
.na-quick-session__cell .lbl {display:flex;align-items:center;gap:.25rem;min-height:1.65rem;margin-bottom:.22rem}
.na-quick-session__cell :deep(.clp > label) {display:grid;gap:.22rem;line-height:1.65rem}
.na-quick-session__cell :is(input,select), .na-quick-session__cell :deep(.clp select) {box-sizing:border-box;min-height:2.25rem;width:100%;font:inherit;font-size:.875rem;color:#19354d}
.na-quick-session__cell .lbl :deep(button) {height:1.5rem;width:1.5rem;min-width:0;min-height:0;padding:0}

.na-quick-session__cell--location,.na-quick-session__cell--location :deep(.clp){display:contents}
.na-quick-session__cell--location :deep(.clp > label){display:grid;min-width:0;gap:.22rem;font-size:.76rem;font-weight:650;line-height:1.65rem;color:#42576c}
.na-quick-session__cell--location :deep(input),.na-quick-session__cell--location :deep(select){box-sizing:border-box;width:100%;min-width:0;min-height:2.25rem;font-size:.875rem;font-family:inherit;border:1px solid #c6d4e0;border-radius:7px;padding:8px;font-weight:400}
.na-quick-session__cell--location :deep(.clp > p){grid-column:1/-1}
</style>
