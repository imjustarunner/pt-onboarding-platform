<template>
  <form class="batch-modifiers" :aria-label="single ? 'Claim line modifier' : 'Bulk claim modifiers'" @submit.prevent="save">
    <h3>Add a claim modifier</h3>
    <label>Modifier action
      <select v-model="mode" :disabled="busy">
        <option value="manual">Enter a modifier</option>
        <option value="colorado_medicaid_u9">Colorado Medicaid oversight · U9</option>
      </select>
    </label>
    <label v-if="mode === 'manual'">Modifier
      <input v-model.trim="modifier" required pattern="[A-Za-z0-9]{2}" maxlength="2" :disabled="busy" />
    </label>
    <label>Filter service lines by code
      <select v-model="serviceCode" :disabled="busy">
        <option value="">All service codes</option>
        <option v-for="code in serviceCodes" :key="code" :value="code">{{ code }}</option>
      </select>
    </label>
    <button type="button" :disabled="busy || !visibleLines.length" @click="selectVisibleLines">Select displayed lines</button>
    <button type="button" :disabled="busy || !selected.length" @click="selected = []">Clear line selection</button>
    <div class="batch-lines" tabindex="0" role="region" aria-label="Selected claims’ service lines">
      <label v-for="line in visibleLines" :key="line.key">
        <input v-model="selected" type="checkbox" :value="line.key" :disabled="busy" />
        <span>{{ line.reference }} · {{ line.date }}<template v-if="line.client"> · {{ line.client }}</template> · Rendering: {{ line.rendering }} · Supervisor: {{ line.supervisor }} · {{ line.payer }} · {{ line.code }} · Line {{ line.lineNumber }} · {{ line.modifiers }}</span>
      </label>
      <p v-if="!visibleLines.length">No service lines match.</p>
    </div>
    <label>Reason for the billing change
      <textarea v-model.trim="reason" required minlength="10" maxlength="1000" rows="2" :disabled="busy" />
    </label>
    <label class="batch-attestation">
      <input v-model="attested" type="checkbox" :disabled="busy" />
      I reviewed the payer requirements and confirmed this modifier applies to the selected service lines.
    </label>
    <div class="batch-buttons">
      <button class="primary" type="submit" :disabled="busy || !selected.length || !attested || reason.length < 10">
        {{ busy ? 'Saving modifiers…' : `Add ${mode === 'colorado_medicaid_u9' ? 'U9' : 'modifier'} to ${selected.length} selected ${selected.length === 1 ? 'line' : 'lines'}` }}
      </button>
      <button type="button" :disabled="busy" @click="emit('close')">Close</button>
    </div>
  </form>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { diagnosisList, workClaimId } from '../../utils/billingWorkspace.js';

const props = defineProps({ items: { type: Array, required: true }, busy: Boolean, clientDisplay: String, single: Boolean });
const emit = defineEmits(['save', 'close']);
const mode = ref('manual'), modifier = ref(''), serviceCode = ref(''), reason = ref('');
const attested = ref(false), selected = ref([]);
function clientLabel(item) {
  const chart = item.client_id ? 'Chart #' + item.client_id : null;
  if (props.clientDisplay === 'initials') return item.client_initials || chart;
  if (props.clientDisplay === 'chart') return chart;
  return item.client_name || chart;
}
const lines = computed(() => props.items.flatMap(item => (item.service_lines || []).map(line => ({
  key: `${workClaimId(item)}:${line.lineNumber}`, claimId: workClaimId(item),
  revision: Number(item.billing_revision ?? 0), reference: item.claim_reference || `Claim #${workClaimId(item)}`,
  date: item.date_of_service || 'Date unrecorded',
  client: props.clientDisplay === 'hidden' ? null : item.client_label || clientLabel(item),
  rendering: item.rendering_provider_name || 'Unrecorded', supervisor: item.supervisor_name || item.assigned_supervisor_names || 'Unrecorded',
  payer: item.payer_name || 'Payer unrecorded', code: line.procedureCode,
  lineNumber: Number(line.lineNumber), modifiers: diagnosisList(line.modifiers) || 'No modifiers'
}))));
const serviceCodes = computed(() => [...new Set(lines.value.map(line => line.code).filter(Boolean))].sort());
const visibleLines = computed(() => lines.value.filter(line => !serviceCode.value || line.code === serviceCode.value));
function selectVisibleLines() {
  selected.value = [...new Set([...selected.value, ...visibleLines.value.map(line => line.key)])];
}
watch(() => lines.value.map(line => line.key).join(','), () => {
  const available = new Set(lines.value.map(line => line.key));
  selected.value = selected.value.filter(key => available.has(key));
});
watch([mode, modifier, selected], () => { attested.value = false; });
function save() {
  if (!attested.value || props.busy) return;
  const keys = new Set(selected.value), claims = new Map();
  for (const line of lines.value) {
    if (!keys.has(line.key)) continue;
    if (!claims.has(line.claimId)) claims.set(line.claimId, { claimId: line.claimId, revision: line.revision, lineNumbers: [] });
    claims.get(line.claimId).lineNumbers.push(line.lineNumber);
  }
  if (claims.size) emit('save', { mode: mode.value, modifier: modifier.value.toUpperCase(), reason: reason.value, attested: true, claims: [...claims.values()] });
}
</script>

<style scoped>
.batch-modifiers{border:1px solid var(--app-line,#dae4ee);border-radius:10px;margin:10px 0;padding:14px;display:grid;gap:10px}
.batch-modifiers h3{margin:0;font-size:1rem}
.batch-modifiers label{display:grid;gap:5px}
.batch-modifiers label.batch-attestation,.batch-lines label{display:flex;gap:9px;align-items:flex-start}
.batch-modifiers button{justify-self:start}
.batch-lines{border:1px solid var(--app-line,#dae4ee);max-height:33vh;overflow:auto;padding:8px;display:grid;gap:6px}
.batch-buttons{display:flex;gap:8px;flex-wrap:wrap}
</style>
