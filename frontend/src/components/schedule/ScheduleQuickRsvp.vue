<template>
  <div class="schedule-quick-rsvp" role="group" :aria-label="'RSVP for ' + (event.shortLabel || event.title || 'event')"
    @mousedown.stop @pointerdown.stop @click.stop @dblclick.stop @keydown.stop>
    <strong v-if="answered" class="rsvp-result" aria-live="polite">{{ answered }}</strong>
    <span v-if="closed">RSVP closed</span>
    <button v-else-if="answered && (canChange || training) && !editing" type="button" @click="editing = true">Change RSVP</button>
    <template v-if="!closed && !declining && (!answered || editing)">
      <button v-for="choice in availableChoices" :key="choice.label" type="button" :disabled="saving" @click="choose(choice)">
        {{ choice.label }}
      </button>
    </template>
    <form v-if="declining && !closed" @submit.prevent="save(choices[1])">
      <label>Reason for declining<input v-model.trim="reason" required maxlength="2000" /></label>
      <button type="submit" :disabled="saving || !reason">Confirm No</button>
      <button type="button" :disabled="saving" @click="declining=false">Back</button>
    </form>
    <span v-if="error" role="alert" class="rsvp-feedback">{{ error }}</span>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
import { notifyCompanyEventRsvpChanged } from '../../utils/companyEventRsvpEvents.js';

const props = defineProps({ event: { type: Object, required: true }, canChange: Boolean });
const emit = defineEmits(['saved']);
const choices = [
  { label: 'Yes', meeting: 'accepted', company: 'yes' },
  { label: 'No', meeting: 'declined', company: 'no' },
  { label: 'Maybe', meeting: 'maybe', company: 'maybe' }
];
const selected = ref(props.event.myRsvp);
const saving = ref(false);
const editing = ref(false);
const answered = computed(() => ({ accepted: 'Attending', yes: 'Attending', declined: 'Not Attending', no: 'Not Attending', maybe: 'Maybe Attending' })[selected.value] || '');
const error = ref('');
const training = computed(() => props.event.meetingSubtype === 'training');
const availableChoices = computed(() => training.value ? choices.slice(0,2) : choices);
const closed = ref(false), declining = ref(false), reason = ref('');
watch(() => [props.event.eventId, props.event.trainingRsvpClosesAt], ([,cutoff],_,onCleanup) => {
  declining.value=false; reason.value=''; editing.value=false; error.value='';
  let timer;
  function refreshDeadline() {
    const remaining = Date.parse(cutoff) - Date.now();
    closed.value = training.value && remaining <= 0;
    if (training.value && remaining > 0) timer=setTimeout(refreshDeadline, Math.min(remaining,2147483647));
  }
  refreshDeadline();
  onCleanup(()=>clearTimeout(timer));
}, {immediate:true});
watch(() => props.event.myRsvp, value => { selected.value = value; });

function choose(choice) {
  if (training.value && choice.meeting === 'declined' && props.event.trainingDeclineReasonRequired) declining.value=true;
  else return save(choice);
}
async function save(choice) {
  if (saving.value) return;
  const { eventId, companyEventId, agencyId } = props.event;
  if (!eventId && !companyEventId) return;
  const response = companyEventId ? choice.company : choice.meeting;
  saving.value = true;
  error.value = '';
  try {
    if (companyEventId) {
      await api.post('/me/company-events/' + companyEventId + '/respond', { response, agencyId }, { params: { agencyId }, skipGlobalLoading: true });
      notifyCompanyEventRsvpChanged({ eventId: companyEventId, agencyId, response });
    } else if (training.value) {
      await api.post('/team-meetings/' + eventId + '/training/rsvp', {response,scope:'single',reason:response==='declined' ? reason.value : ''}, {skipGlobalLoading:true});
      window.dispatchEvent(new Event('meeting-rsvp-changed'));
    } else {
      await api.post('/team-meetings/' + eventId + '/my-rsvp', { response }, { skipGlobalLoading: true });
      window.dispatchEvent(new Event('meeting-rsvp-changed'));
    }
    selected.value = response;
    editing.value = false;
    declining.value = false;
    reason.value = '';
    emit('saved', { eventId, companyEventId, response });
  } catch (failure) {
    error.value = failure.response?.data?.error?.message || 'Could not save your RSVP.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.schedule-quick-rsvp { display: flex; flex-wrap: wrap; gap: 3px; align-items: center; position: relative; z-index: 2; }
button { padding: 2px 5px; border: 1px solid currentColor; border-radius: 5px; font: inherit; font-size: 11px; color: inherit; background: var(--bg-card, white); cursor: pointer; }
.rsvp-result { font-size: 11px; padding: 2px 5px; border-radius: 5px; background: var(--bg-card, white); }
.rsvp-feedback { font-size: 11px; flex-basis: 100%; }
</style>
