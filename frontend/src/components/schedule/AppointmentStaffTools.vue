<script setup>
import { computed, ref, watch } from 'vue';
import AppointmentSessionActions from './AppointmentSessionActions.vue';
import AppointmentConversa from './AppointmentConversa.vue';
import api from '../../services/api';
import {useRoute} from 'vue-router';
import { CONVERSA_LOGO_URL } from '../../constants/conversa';
const route=useRoute();
const props = defineProps({ actionsTarget: Object, transport: Object, basePath: {type:String,default:'/appointments'}, appointmentId: { type: Number, required: true } });
const emit=defineEmits(['details']);
const data = ref(null); const draft = ref(''); const showOnSchedule = ref(false); const editing = ref(false); const loading = ref(false); const saving = ref(false); const error = ref(''); const saved = ref(''); const selectedClientId = ref(0); const messaging = ref(false); let request = 0;
const selectedClient = computed(() => data.value?.clients?.find(c => Number(c.id) === Number(selectedClientId.value)));
const openingLearning = ref(false);
async function openLearningWorkspace() {
  if (openingLearning.value) return;
  openingLearning.value=true;error.value='';
  const id=props.appointmentId;
  try {
    const {data:result}=await api.post(`/appointments/${id}/learning-workspace`,{}, {skipGlobalLoading:true});
    if (props.appointmentId!==id) return;
    const expected = '/tutoring-session/appointment/' + id;
    const valid = result.destination === expected || result.destination === expected + '?agencyId=' + data.value.agencyId
      || /^\/(?:in-person-tutoring-session|tutoring-session)\/\d+$/.test(result.destination || '');
    if (!valid) throw new Error('The Learning Hub could not be opened.');
    const prefix=route?.params?.organizationSlug?`/${route.params.organizationSlug}`:'';
    window.location.assign(prefix+result.destination);
  } catch(e) { const message=e.response?.data?.error?.message||e.message||'';error.value=/unknown column|sqlstate|field list|ER_[A-Z_]+/i.test(message)?'The Learning Hub could not be opened. Your appointment is unchanged. Try again, or contact support if this continues.':message||'Could not open the learning session.'; }
  finally { openingLearning.value=false; }
}
async function load() {
  const current = ++request; loading.value = true; error.value = ''; saved.value = ''; data.value = null; editing.value = false; messaging.value = false;
  try { const result = await (props.transport || api).get(`${props.basePath}/${props.appointmentId}/staff-tools`, { skipGlobalLoading: true, timeout:15000 }); if (current === request) { data.value = result.data; emit('details',result.data);draft.value = result.data.alert?.text || ''; showOnSchedule.value = !!result.data.alert?.showOnSchedule; selectedClientId.value = result.data.clients?.[0]?.id || 0; } }
  catch (e) { if (current === request && (props.transport || e.response?.status !== 403)) error.value = e.response?.data?.error?.message || 'Could not load appointment tools.'; }
  finally { if (current === request) loading.value = false; }
}
async function save() {
  if (saving.value) return;
  saving.value = true; error.value = ''; saved.value = '';
  const appointmentId = props.appointmentId;
  try {
    const result = await (props.transport || api).put(`${props.basePath}/${appointmentId}/staff-alert`, { text: draft.value, revision: data.value.alert.revision, showOnSchedule: showOnSchedule.value }, { skipGlobalLoading: true });
    window.dispatchEvent(new CustomEvent('appointment-staff-alert-changed', { detail: { appointmentId, alert: result.data.alert } }));
    if (props.appointmentId !== appointmentId) return;
    data.value.alert = result.data.alert; showOnSchedule.value = !!result.data.alert?.showOnSchedule; editing.value = false; saved.value = result.data.alert.text ? 'Session pin saved.' : 'Session pin removed.';
  } catch (e) { if (props.appointmentId === appointmentId) error.value = e.response?.data?.error?.message || 'Could not save the session pin.'; }
  finally { saving.value = false; }
}
watch(() => props.appointmentId, load, { immediate: true });
</script>
<template>
  <section v-if="data || loading || error" class="appointment-staff-tools">
    <p v-if="error" role="alert" tabindex="-1">{{ error }} <button type="button" :disabled="saving||openingLearning" @click="load">Reload appointment tools</button></p>
    <p v-if="loading" role="status">Loading appointment tools…</p>
    <template v-if="data">
      <Teleport :to="actionsTarget || 'body'" :disabled="!actionsTarget"><AppointmentSessionActions v-if="data.sessionJoinMode" :key="appointmentId" :mode="data.sessionJoinMode" :agency-id="Number(data.agencyId)" :appointment-id="appointmentId" />
      <p v-else-if="data.canOpenLearningWorkspace"><button type="button" :disabled="openingLearning" @click="openLearningWorkspace">{{ openingLearning ? 'Opening…' : 'Open Learning Hub' }}</button></p></Teleport>
      <div class="staff-tools-row">
      <div class="staff-alert" :class="{ 'staff-alert--active': !!data.alert.text }">
        <div class="staff-alert__heading">
          <strong>Session pin</strong>
          <div v-if="data.canEdit && !editing && data.alert.text" class="staff-alert__actions">
            <button type="button" class="pin-icon-action" aria-label="Edit session pin" title="Edit session pin" @click="editing = true; draft = data.alert.text; showOnSchedule = !!data.alert.showOnSchedule">✎</button>
            <button type="button" class="pin-icon-action" aria-label="Remove session pin" title="Remove session pin" :disabled="saving" @click="draft = ''; showOnSchedule = false; save()">⌫</button>
          </div>
        </div>
        <button v-if="data.canEdit && !editing && !data.alert.text" type="button" class="session-pin-add" title="Add a session pin: a staff-only reminder for this appointment, optionally shown on the schedule. Never sent to clients." @click="editing = true; draft = ''; showOnSchedule = false">
          <svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="m19 3 10 10-4 2-4 8-5-1-8 8 4-12-3-4 8-6z" stroke-linejoin="round"/><circle cx="25" cy="25" r="6" fill="#fff" stroke="#fff"/><path d="M25 21v8m-4-4h8" stroke="#06325b"/></svg>
          <span>Add Session Pin</span>
        </button>
        <p class="hint">Visible to providers, support, and admin on this appointment. Choose where the pin appears before saving. The note author must acknowledge a current pin before starting or continuing this session note. Never sent to clients.</p>
        <p v-if="data.alert.text && !editing" class="alert-text">{{ data.alert.text }}</p>
        <p v-if="data.alert.text && !editing" class="hint">{{ data.alert.showOnSchedule ? 'Shown on the schedule.' : 'On this appointment only.' }}</p>
        <form v-if="editing" @submit.prevent="save">
          <label>Session pin for this appointment<textarea v-model="draft" rows="2" maxlength="500" :disabled="saving" placeholder="For example: prepare the worksheet before this session." /></label>
          <fieldset class="clip-visibility"><legend>Where to show this pin</legend><label><input v-model="showOnSchedule" type="radio" :value="false" :disabled="saving" /> In this appointment</label><label><input v-model="showOnSchedule" type="radio" :value="true" :disabled="saving" /> In this appointment and on the schedule</label></fieldset>
          <div class="staff-alert__actions"><button type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save pin' }}</button><button type="button" :disabled="saving" @click="editing = false">Discard changes</button><button v-if="data.alert.text" type="button" :disabled="saving" @click="draft = ''; showOnSchedule = false; save()">Remove pin</button></div>
        </form>
      </div>
      <div v-if="data.clients.length" class="staff-contact">
        <label v-if="data.clients.length > 1">Client<select v-model="selectedClientId" @change="messaging = false"><option v-for="client in data.clients" :key="client.id" :value="client.id">{{ client.name }}</option></select></label>
        <button type="button" class="conversa-launch" :aria-expanded="messaging" @click="messaging = !messaging"><img :src="CONVERSA_LOGO_URL" alt="Conversa" /><span><strong>{{ messaging ? 'Close conversation' : 'Contact client' }}</strong><small>Secure message, email, or text</small></span><span aria-hidden="true">{{ messaging ? '⌃' : '→' }}</span></button>
        <AppointmentConversa v-if="messaging && selectedClient" :key="selectedClient.id" :appointment-id="appointmentId" :agency-id="data.agencyId" :client-id="selectedClient.id" :client-name="selectedClient.name" @close="messaging = false" />
      </div>
      </div>
      <div v-for="alert in data.diagnosisAlerts || []" :key="`${alert.clientId}:${alert.diagnosisId}:${alert.code}`" class="staff-alert staff-alert--active" role="status"><strong>Diagnosis review</strong><p>{{ alert.message }}</p><a :href="`/admin/clients/${alert.clientId}?tab=clinical`">Review clinical record</a></div>
    </template>
    <p v-if="saved" role="status">{{ saved }}</p>
  </section>
</template>
<style scoped>
.staff-tools-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start}.staff-tools-row>.staff-contact{margin:0;padding:12px;border:1px solid #cbd5e1;border-radius:10px;min-width:0}.staff-tools-row>.staff-alert{min-width:0}@media(max-width:600px){.staff-tools-row{grid-template-columns:minmax(0,1fr)}}
.conversa-launch{display:flex;align-items:center;gap:16px;width:100%;padding:16px!important;border:1px solid #ccdae8!important;border-radius:14px!important;background:linear-gradient(120deg,#f2f7fc,#fff)!important;text-align:left;color:#17385e!important}.conversa-launch img{width:132px;max-width:32%;height:40px;object-fit:contain}.conversa-launch>span:nth-child(2){display:grid;gap:4px;flex:1}.conversa-launch small{font-size:12px;color:#526b88}.conversa-launch>span:last-child{font-size:22px}.staff-contact{padding-top:12px;border-top:1px solid #e1e8f0}

.session-pin-add{display:inline-flex;align-items:center;gap:12px;background:linear-gradient(110deg,#031d50,#008b9a);color:#fff;border:0;border-radius:999px;padding:10px 22px;margin:10px 0;font-weight:700;font-size:18px;box-shadow:0 2px 5px #002c4940}.session-pin-add span{border-left:1px solid #ffffffa0;padding-left:14px}.pin-icon-action{padding:5px 8px;min-width:32px;min-height:32px}.clip-visibility{border:0;padding:0;margin:12px 0}.clip-visibility legend{font-size:13px;font-weight:600}.clip-visibility label{display:flex;align-items:center;gap:8px;margin:8px 0}.clip-visibility input{width:auto;margin:0;flex:none}
.appointment-staff-tools{grid-column:1/-1;min-width:0}.staff-alert{padding:12px;border:1px solid #cbd5e1;border-radius:10px}.staff-alert--active{background:#fef3c755;border-color:#d6a63d}.staff-alert__heading,.staff-alert__actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.staff-alert__heading{justify-content:space-between}.hint{font-size:12px;color:var(--text-secondary,#64748b);margin:6px 0}.alert-text{white-space:pre-wrap;overflow-wrap:anywhere}.staff-contact{margin-top:12px}button{font:inherit;cursor:pointer;padding:7px 10px;border-radius:7px;border:1px solid #cbd5e1;background:var(--bg-card,#fff);color:inherit}label{display:grid;gap:6px;margin:10px 0}textarea,select{width:100%;box-sizing:border-box;font:inherit;padding:8px;border-radius:8px;border:1px solid #cbd5e1}p[role=alert]{color:#b91c1c}
</style>
