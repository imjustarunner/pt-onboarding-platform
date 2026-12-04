<template>
  <details class="external-meeting">
    <summary>Log a meeting held outside the app</summary>
    <form @submit.prevent="save">
      <p>Record time for an employee using their assigned hourly rate. We’ll send them a branded receipt and submit the claim for payroll review.</p>
      <div class="meeting-grid">
        <label>Employee<select v-model="form.userId" required :disabled="locked"><option value="" disabled>Select an employee</option><option v-for="user in users" :key="user.id" :value="user.id">{{ user.last_name }}, {{ user.first_name }}</option></select></label>
        <label>Meeting date<input v-model="form.claimDate" type="date" required :disabled="locked" /></label>
        <label>Start time<input v-model="form.startTime" type="time" required :disabled="locked" /></label>
        <label>End time<input v-model="form.endTime" type="time" required :disabled="locked" /></label>
        <label>Timezone<select v-model="form.timeZone" required :disabled="locked"><option>America/Denver</option><option>America/Chicago</option><option>America/New_York</option><option>America/Los_Angeles</option><option>America/Phoenix</option></select></label>
        <label>Pay category<select v-model="form.rateType" required :disabled="locked"><option value="admin_time">Administrative time</option><option value="support_activity">Support activity</option><option value="indirect">Indirect time</option></select></label>
      </div>
      <label>What was the meeting for?<textarea v-model="form.purpose" required maxlength="1000" rows="3" :disabled="locked" placeholder="A short description for the employee’s claim and email" /></label>
      <p class="hint">The receipt identifies the person signed in as the person who added the claim. Payroll is copied and Founders blind-copied.</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="receipt" role="status">Claim #{{ receipt.claimId }} added: {{ receipt.totalMinutes }} minutes at {{ money(receipt.hourlyRate) }}/hour ({{ money(receipt.estimatedAmount) }} estimated). Its email is queued; payment is awaiting payroll review.</p>
      <button v-if="!receipt" class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? 'Adding claim…' : pending ? 'Retry this claim' : 'Add time claim and notify employee' }}</button>
      <button v-else class="btn btn-secondary" type="button" @click="reset">Log another meeting</button>
    </form>
  </details>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
const props = defineProps({ agencyId: [Number, String], users: { type: Array, default: () => [] } });
const emit = defineEmits(['created']);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const initial = () => ({ userId: '', claimDate: today(), startTime: '', endTime: '', timeZone: 'America/Denver', rateType: 'admin_time', purpose: '' });
const form = ref(initial()), saving = ref(false), pending = ref(null), receipt = ref(null), error = ref('');
const locked = computed(() => saving.value || !!pending.value || !!receipt.value);
const money = value => Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
let version = 0;
function reset() { version++; form.value = initial(); pending.value = null; receipt.value = null; error.value = ''; saving.value = false; }
watch(() => props.agencyId, reset);
async function save() {
  const current = version;
  if (!pending.value) pending.value = { ...form.value, userId: Number(form.value.userId), agencyId: Number(props.agencyId), requestId: crypto.randomUUID() };
  const payload = pending.value;
  saving.value = true; error.value = '';
  try {
    const { data } = await api.post(`/payroll/users/${payload.userId}/external-meetings`, Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'userId')));
    if (current !== version) return;
    receipt.value = data;
    emit('created', data);
  } catch (failure) {
    if (current !== version) return;
    error.value = failure.response?.data?.error?.message || 'Delivery could not be confirmed. Retry this same claim to check its receipt.';
    if (failure.response?.status >= 400 && failure.response.status < 500) pending.value = null;
  } finally { if (current === version) saving.value = false; }
}
</script>
<style scoped>
.external-meeting { margin:18px 0; padding:16px; border:1px solid var(--border,#d4ddd7); border-radius:10px; background:var(--bg-card,#fff); }
summary { font-weight:600; }
form { display:grid; gap:14px; margin-top:16px; }
.meeting-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px; }
label { display:grid; gap:6px; min-width:0; }
input,select,textarea { box-sizing:border-box; width:100%; min-width:0; padding:10px; font:inherit; }
p { margin:0; line-height:1.6; }
button { justify-self:start; }
@media(max-width:760px) { .meeting-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media(max-width:420px) { .meeting-grid { grid-template-columns:1fr; } }
</style>
