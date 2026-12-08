<template>
  <section v-if="state.canManageSchedule || state.canManageSessionRsvp || state.canManageTrainingSeriesPolicy" aria-label="Manage this training session">
    <div class="session-actions">
      <button v-if="state.canManageSchedule" type="button" :disabled="saving" @click="open('edit')">Edit this session</button>
      <button v-if="state.canManageSessionRsvp" type="button" :disabled="saving" @click="open('registration')">RSVP settings</button>
      <button v-if="state.canManageTrainingSeriesPolicy" type="button" :disabled="saving" @click="open('series')">Series RSVP policy</button>
      <button v-if="state.canManageSchedule" type="button" :disabled="saving" @click="open('cancel')">Cancel this session</button>
    </div>
    <form v-if="mode" @submit.prevent="save">
      <template v-if="mode === 'edit'">
        <label>Session title<input v-model.trim="title" required maxlength="200" /></label>
        <label>Start ({{ zone }})<input v-model="start" required type="datetime-local" /></label>
        <label>End ({{ zone }})<input v-model="end" required type="datetime-local" /></label>
      </template>
      <template v-else-if="mode === 'registration'">
        <label><input v-model="enabled" type="checkbox" /> Allow RSVPs for this session</label>
        <label v-if="enabled">RSVP deadline ({{ zone }})<input v-model="deadline" type="datetime-local" required /></label>
      </template>
      <template v-else-if="mode==='series'">
        <label><input v-model="closeEarly" type="checkbox" @change="!closeEarly && (autoCancel=false)" /> Close RSVP 30 minutes before each remaining session</label>
        <label v-if="closeEarly"><input v-model="autoCancel" type="checkbox" /> Automatically cancel dates with zero attending participants. Trainers do not count.</label>
        <p>Enabling automatic cancellation applies to RSVP-enabled dates more than 30 minutes away.</p>
      </template>
      <template v-else>
        <label>Reason for cancelling this session<textarea v-model.trim="reason" required maxlength="500" /></label>
        <label><input v-model="notify" type="checkbox" /> Notify participants about this cancellation</label>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="session-actions">
        <button type="submit" :disabled="saving">{{ mode === 'cancel' ? 'Confirm cancellation' : mode==='series' ? 'Save series policy' : 'Save this session' }}</button>
        <button type="button" :disabled="saving" @click="mode=''">Back</button>
      </div>
    </form>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import api from '../../services/api';
import { parseScheduleUtcInstant } from '../../utils/scheduleEventInstants';
import { trainingDateTimeLocal, trainingWallInstant } from '../../utils/scheduledTraining';

const props = defineProps({state:{type:Object,required:true}});
const emit = defineEmits(['changed','cancelled']);
const event = computed(() => props.state.event);
const zone = computed(() => event.value.timeZone || 'America/Denver');
const mode = ref(''), title = ref(''), start = ref(''), end = ref('');
const enabled = ref(false), deadline = ref(''), reason = ref(''), notify = ref(true);
const closeEarly=ref(false), autoCancel=ref(false);
const saving = ref(false), error = ref(''), message = ref('');

function open(action) {
  mode.value = action;
  closeEarly.value = props.state.trainingRsvpLeadMinutes===30;
  autoCancel.value = props.state.autoCancelEmptyTraining===true;
  title.value = event.value.title;
  start.value = trainingDateTimeLocal(event.value.startAt, zone.value);
  end.value = trainingDateTimeLocal(event.value.endAt, zone.value);
  enabled.value = event.value.rsvpEnabled !== false;
  deadline.value = trainingDateTimeLocal(props.state.sessionRegistrationClosesAt || event.value.startAt, zone.value);
  reason.value = '';
  notify.value = event.value.notifyParticipants !== false;
  error.value = message.value = '';
}

// Preserve the original instant for unchanged fields, including repeated DST hours.
function instant(value, original) {
  const existing = parseScheduleUtcInstant(original);
  if (existing && value === trainingDateTimeLocal(original,zone.value)) return existing.toISOString();
  const [date,time] = value.split('T');
  return trainingWallInstant(date,time,zone.value);
}
async function save() {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  const action = mode.value;
  const session = event.value;
  const path = `/users/${session.providerId}/schedule-events/${session.id}`;
  try {
    if (action === 'edit') {
      const startAt = instant(start.value,session.startAt), endAt = instant(end.value,session.endAt);
      const duration = Date.parse(endAt) - Date.parse(startAt);
      if (duration <= 0 || duration > 86400000) throw Error('Choose an end after the start and within 24 hours.');
      const timingChanged = startAt !== parseScheduleUtcInstant(session.startAt)?.toISOString() || endAt !== parseScheduleUtcInstant(session.endAt)?.toISOString();
      await api.patch(path,{title:title.value,scope:'single',...(timingChanged ? {startAt,endAt,timeZone:zone.value} : {})});
    } else if (action === 'registration') {
      const registrationClosesAt = enabled.value ? instant(deadline.value, props.state.sessionRegistrationClosesAt) : undefined;
      await api.patch(`/team-meetings/${session.id}/training/registration`, {rsvpEnabled:enabled.value,registrationClosesAt});
    } else if (action === 'series') {
      const {data}=await api.patch(`/team-meetings/${session.id}/training/series-policy`,{trainingRsvpLeadMinutes:closeEarly.value?30:0,autoCancelEmptyTraining:autoCancel.value});
      message.value=`Series policy saved for ${data.updated} upcoming dates.`;
    } else if (action === 'cancel') {
      const {data} = await api.delete(path,{params:{scope:'single',notifyParticipants:notify.value},data:{cancelReason:reason.value}});
      if (!data?.cancelledCount) throw Error('This session could not be cancelled. Refresh its details.');
      emit('cancelled');
    }
    mode.value = '';
    if(action!=='series') message.value = action === 'cancel' ? 'Session cancelled.' : 'Session updated.';
    if (action !== 'cancel') emit('changed');
  } catch (e) {
    error.value = e.response?.data?.error?.message || e.message || 'Could not save this session.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.session-actions { display:flex; flex-wrap:wrap; gap:8px; margin:8px 0; }
button { padding:7px 10px; cursor:pointer; }
form { display:grid; gap:10px; max-width:32rem; margin:12px 0; }
label { display:block; }
input:not([type=checkbox]), textarea { display:block; width:100%; box-sizing:border-box; padding:7px; font:inherit; }
</style>
