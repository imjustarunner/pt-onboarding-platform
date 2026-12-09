<template>
  <dialog ref="dialog" class="response-prompt" aria-labelledby="today-appointment-title" @cancel="dismissAll">
    <template v-if="appointment">
      <h2 id="today-appointment-title">{{ ft('You have an appointment today') }}</h2>
      <p>{{ appointment.name }} · {{ appointment.when }}</p>
      <p v-if="appointment.providerName">{{ appointment.providerName }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="response-actions">
        <button type="button" class="primary" :disabled="busy" @click="confirm">{{ ft('Confirm appointment') }}</button>
        <button type="button" :disabled="busy" @click="change('cancel')">{{ ft('I can’t attend') }}</button>
        <button type="button" :disabled="busy" @click="change('reschedule')">{{ ft('Request a new time') }}</button>
        <button type="button" :disabled="busy" @click="dismissAll">{{ ft('Decide later') }}</button>
      </div>
    </template>
  </dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useFamilyLocale } from '../../composables/useFamilyLocale';
import api from '../../services/api';

const props = defineProps({ profiles:{type:Array,default:()=>[]} });
const emit = defineEmits(['change-appointment']);
const { ft, locale } = useFamilyLocale();
const dialog = ref(null), appointments = ref([]), busy = ref(false), error = ref('');
const dismissed = new Set();
let generation = 0;

const targets = computed(() => [...new Map(props.profiles.flatMap(profile =>
  (profile.care_contexts?.length ? profile.care_contexts : [profile]).map(context => [
    `${profile.client_id}:${context.agency_id}`,
    { clientId:profile.client_id, agencyId:context.agency_id, name:profile.first_name || profile.full_name }
  ])
)).values()].filter(target => target.clientId && target.agencyId));
const appointment = computed(() => appointments.value[0]);

function dismissAll() {
  for (const row of appointments.value) dismissed.add(row.id);
  appointments.value = [];
}

function change(action) {
  const row = appointment.value;
  if (!row) return;
  dismissAll();
  emit('change-appointment', row, action);
}

async function confirm() {
  const row = appointment.value;
  if (!row || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await api.post(`/guardian-portal/clients/${row.clientId}/appointments/${row.id}/confirm`, { agencyId:row.agencyId });
    dismissed.add(row.id);
    appointments.value = appointments.value.filter(item => item.id !== row.id);
  } catch (e) {
    error.value = e.response?.data?.error?.message || ft('Your response could not be saved. Try again or contact your care team.');
  } finally { busy.value = false; }
}

const mapAppointmentRow = (target, row) => {
  const raw = String(row.startAt || '');
  const start = new Date(/(Z|[+-]\d{2}:\d{2})$/i.test(raw) ? raw : raw.replace(' ', 'T') + 'Z');
  return { ...target, ...row, start:+start, when:start.toLocaleTimeString(locale.value, { timeZone:row.timeZone, timeStyle:'short' }) };
};

watch(() => targets.value.map(row => `${row.clientId}:${row.agencyId}`).join(','), async () => {
  const sequence = ++generation;
  const currentTargets = targets.value;
  if (!currentTargets.length) {
    appointments.value = [];
    return;
  }

  let rows = [];
  if (currentTargets.length > 1) {
    try {
      const targetParam = currentTargets.map(t => `${t.clientId}:${t.agencyId}`).join(',');
      const { data } = await api.get('/guardian-portal/clients/today-responses', {
        params: { targets: targetParam },
        skipGlobalLoading: true
      });
      const byClient = data?.byClient || {};
      rows = currentTargets.flatMap(target =>
        (byClient[`${target.clientId}:${target.agencyId}`] || []).map(row => mapAppointmentRow(target, row))
      );
    } catch (err) {
      // Graceful fallback if talking to an older backend without the batch route
      if (err?.response?.status === 404) {
        const settled = await Promise.allSettled(currentTargets.map(async target => {
          const { data } = await api.get(`/guardian-portal/clients/${target.clientId}/appointments/today-responses`, {
            params:{ agencyId:target.agencyId }, skipGlobalLoading:true
          });
          return (data.appointments || []).map(row => mapAppointmentRow(target, row));
        }));
        rows = settled.flatMap(result => result.status === 'fulfilled' ? result.value : []);
      }
    }
  } else {
    const target = currentTargets[0];
    try {
      const { data } = await api.get(`/guardian-portal/clients/${target.clientId}/appointments/today-responses`, {
        params:{ agencyId:target.agencyId }, skipGlobalLoading:true
      });
      rows = (data.appointments || []).map(row => mapAppointmentRow(target, row));
    } catch {
      rows = [];
    }
  }

  if (sequence !== generation) return;
  appointments.value = [...new Map(rows.filter(row => !dismissed.has(row.id)).map(row => [row.id,row])).values()]
    .sort((a,b) => a.start - b.start);
}, { immediate:true });

watch(appointment, row => {
  if (row && !dialog.value?.open) dialog.value?.showModal?.();
  if (!row && dialog.value?.open) dialog.value.close();
}, { flush:'post' });
</script>

<style scoped>
.response-prompt{box-sizing:border-box;width:min(480px,calc(100vw - 32px));padding:24px;border:1px solid #bdccda;border-radius:14px;color:#173451;background:#fff}
.response-prompt::backdrop{background:#14263c80}
.response-actions{display:flex;flex-wrap:wrap;gap:8px}
.response-actions button{min-height:44px;border:1px solid #bdccda;border-radius:8px;background:#f4f7fa;color:inherit;padding:8px 12px}
.response-actions .primary{background:#174c70;color:#fff}
</style>
