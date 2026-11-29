<template>
  <section class="reminder-consent" :aria-label="heading">
    <h3>{{ heading }}</h3>
    <p v-if="loading" role="status">Loading contact and texting status…</p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="notice" role="status" class="notice">{{ notice }}</p>
    <template v-if="context">
      <p v-if="!context.recipients.length">{{ recipientId ? 'This guardian is not eligible to receive reminder texts for this client. Review their linked account and appointment access.' : 'Save an eligible guardian’s phone and link their account first. Adult clients can use their own saved phone.' }}</p>
      <div v-else class="consent-content">
        <label v-if="!recipientId">
          Recipient
          <select v-model="selectedId" :disabled="busy" @change="resetAttestation">
            <option value="">Choose a client or guardian</option>
            <option v-for="contact in context.recipients" :key="contact.id" :value="String(contact.id)">{{ contact.name }} — {{ contact.relationship === 'self' ? 'Client' : 'Guardian' }}</option>
          </select>
        </label>
        <template v-if="person">
          <p v-if="recipientId"><strong>Recipient</strong> {{ person.name }}</p>
          <p><strong>Phone</strong> {{ person.phone || 'No valid phone saved' }}</p>
          <p v-if="person.stopped" class="pending">This number selected STOP. Staff cannot turn texts back on. The recipient must restart through the registered program.</p>
          <article v-for="program in programs" :key="program.purpose" class="text-program">
            <div class="program-heading">
              <h4>{{ program.label }}</h4>
              <span class="program-state" :class="{ pending: program.choice.state === 'pending' }">{{ textState(program.choice) }}</span>
            </div>
            <p v-if="program.senderNumber">{{ program.purpose === 'reminders' ? 'Scheduled reminders come from' : 'Text the provider directly at' }} {{ program.senderNumber }}</p>
            <p v-if="program.choice.lastConsent">
              Staff #{{ program.choice.lastConsent.actorUserId }} recorded verbal consent on {{ formatDate(program.choice.lastConsent.collectedAt) }}.
            </p>
            <p v-else-if="program.choice.at">Recorded {{ formatDate(program.choice.at) }}</p>
            <p v-if="program.choice.confirmation === 'accepted'">Welcome text accepted for sending.</p>
            <p v-else-if="program.choice.confirmation === 'review'" class="pending">Welcome text needs delivery review.</p>
            <p v-if="useCurrentDisclosure && program.choice.state === 'pending'" class="pending">
              Consent is saved under an earlier script. Read the current approved disclosure and record a new agreement to turn on these texts.
            </p>
            <p v-else-if="activationBlock(program) && !isActive(program.choice) && !person.stopped" class="pending">
              {{ activationBlock(program) }}
            </p>
            <p v-if="program.choice.state === 'pending' && !useCurrentDisclosure && !activationBlock(program) && !program.choice.canActivateSaved && program.choice.canEnroll">
              Read the current disclosure and record fresh consent to enable this kind of text.
            </p>
            <p v-if="program.choice.canEnroll === false && person.phone && !person.stopped && program.purpose === 'care'">
              This recipient needs verified permission to message the care team.
            </p>
            <p v-if="program.canStart || program.choice.state === 'opted_out'">
              <template v-if="program.canStart && program.senderNumber && !isActive(program.choice)">The recipient can text START to {{ program.senderNumber }} to enroll or restart. </template>
              {{ program.purpose === 'reminders' ? 'NOREMIND stops appointment reminders.' : 'NOPROVIDER stops provider texts.' }} STOP turns off all texts.
            </p>
          </article>
          <button v-if="savedPrograms.length" class="btn btn-primary" type="button" :disabled="busy" @click="save(savedPrograms, true)">Activate saved consent</button>
          <form v-if="availablePrograms.length" @submit.prevent="save(selectedPrograms)">
            <h4>Record verbal consent</h4>
            <details v-if="combined" open>
              <summary>Read the appointment reminders and provider texting disclosure</summary>
              <p class="disclosure">{{ combined.disclosure }}</p>
            </details>
            <p v-else-if="needsSelection">Select the types of text the recipient agreed to receive.</p>
            <template v-if="!combined">
              <div v-for="program in availablePrograms" :key="program.purpose" class="consent-program">
                <label v-if="needsSelection" class="check">
                  <input v-model="selectedPurposes" type="checkbox" :value="program.purpose" :disabled="busy" /> {{ program.label }}
                </label>
                <details v-if="selectedPrograms.includes(program)" open>
                  <summary>Read the {{ program.label.toLowerCase() }} disclosure to the recipient</summary>
                  <p class="disclosure">{{ program.disclosure }}</p>
                </details>
              </div>
            </template>
            <template v-if="selectedPrograms.length">
              <label>How consent was obtained<select v-model="method" :disabled="busy"><option value="phone">Phone call</option><option value="in_person">In person</option></select></label>
              <label>When they agreed<input v-model="collectedAt" type="datetime-local" required :disabled="busy" /><small>Use the actual conversation time in your local time zone.</small></label>
              <label class="check"><input v-model="phoneConfirmed" type="checkbox" :disabled="busy" /> I verified that the recipient controls this phone.</label>
              <label class="check"><input v-model="authorityConfirmed" type="checkbox" :disabled="busy" /> I verified the recipient’s identity and authority to receive these texts for this client.</label>
              <label class="check"><input v-model="attested" type="checkbox" :disabled="busy" /> I read the displayed consent language and the recipient verbally agreed to receive these texts.</label>
              <button class="btn btn-primary" :disabled="busy || !attested || !phoneConfirmed || !authorityConfirmed">{{ saveLabel }}</button>
            </template>
          </form>
        </template>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';
import { textConsentStateLabel } from '../../utils/textConsentState.js';

const props = defineProps({
  clientId: { type: Number, required: true },
  recipientId: { type: Number, default: null }
});
const emit = defineEmits(['consent-updated']);
const heading = computed(() => props.recipientId ? 'Text consent and enrollment' : 'Client and guardian texting');
const context = ref(null), loading = ref(false), busy = ref(false), error = ref(''), notice = ref(''), selectedId = ref('');
const selectedPurposes = ref([]), method = ref('phone'), collectedAt = ref('');
const attested = ref(false), phoneConfirmed = ref(false), authorityConfirmed = ref(false);
const textLabels = { reminders: 'Appointment reminders', care: 'Provider texting' };
let generation = 0, requestKeys = {};
const person = computed(() => context.value?.recipients.find(r => String(r.id) === selectedId.value));
const programs = computed(() => {
  if (!person.value) return [];
  // The previous API returns only the reminder script. Keep that usable while
  // paired deployments converge.
  const configured = context.value.programs || { reminders: context.value };
  return Object.entries(textLabels).filter(([purpose]) => configured[purpose] || person.value.textChoices?.[purpose])
    .map(([purpose, label]) => ({
      purpose, label, ...configured[purpose],
      choice: person.value.textChoices?.[purpose] || { state: person.value.enabled ? 'verbal' : 'no_consent' }
    }));
});
const isActive = choice => ['on', 'verbal', 'on_other'].includes(choice.state);
const textState = choice => textConsentStateLabel(choice);
const savedPrograms = computed(() => person.value?.stopped ? [] : programs.value.filter(program => program.choice.canActivateSaved));
const savedCombined = program => !!context.value?.combinedProgram
  && program.choice.lastConsent?.version === context.value.combinedProgram.version;
const savedActivationBlock = program => savedCombined(program) ? program.combinedActivationBlocked : program.activationBlocked;
const eligiblePrograms = computed(() => person.value?.phone && !person.value.stopped ? programs.value.filter(program =>
  program.disclosure && program.choice.canEnroll !== false && !isActive(program.choice)
  && !['opted_out', 'inactive'].includes(program.choice.state) && !program.choice.canActivateSaved) : []);
const useCurrentDisclosure = computed(() => !!context.value?.combinedProgram && eligiblePrograms.value.length === 2
  && eligiblePrograms.value.every(program => program.combinedActivationBlocked === null)
  && eligiblePrograms.value.some(program => program.choice.state === 'pending' && savedActivationBlock(program)));
const availablePrograms = computed(() => eligiblePrograms.value.filter(program =>
  useCurrentDisclosure.value || !(program.choice.state === 'pending' && savedActivationBlock(program))));
const combined = computed(() => availablePrograms.value.length === 2 ? context.value?.combinedProgram : null);
const needsSelection = computed(() => !context.value?.combinedProgram && programs.value.length > 1);
const activationBlock = program => program.choice.state === 'pending' ? savedActivationBlock(program)
  : combined.value ? program.combinedActivationBlocked : program.activationBlocked;
const selectedPrograms = computed(() => {
  if (combined.value) return availablePrograms.value.map(program => ({
    ...program, ...combined.value, activationBlocked: program.combinedActivationBlocked
  }));
  if (!needsSelection.value) return availablePrograms.value;
  return availablePrograms.value.filter(program => selectedPurposes.value.includes(program.purpose));
});
const saveLabel = computed(() => busy.value ? 'Saving…' : selectedPrograms.value.some(program => !program.activationBlocked)
  ? 'Record consent and enable texts' : 'Record verbal consent');

function resetChecks() {
  attested.value = false;
  phoneConfirmed.value = false;
  authorityConfirmed.value = false;
}
function resetAttestation() {
  resetChecks();
  selectedPurposes.value = [];
  const now = new Date();
  collectedAt.value = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  requestKeys = {};
}
const formatDate = value => new Date(value).toLocaleString();
watch(() => selectedPrograms.value.map(program => `${program.purpose}:${program.version}`).join(','), resetChecks);
watch([method, collectedAt], () => { requestKeys = {}; });

async function load(token = generation) {
  loading.value = true;
  try {
    const { data } = await api.get(`/clients/${props.clientId}/reminder-text-consent`, {
      skipGlobalLoading: true,
      ...(props.recipientId ? { params: { guardianId: props.recipientId } } : {})
    });
    if (token === generation) context.value = data;
  } catch (e) {
    if (token === generation) error.value ||= e.response?.data?.error?.message || 'Unable to load text consent.';
  } finally {
    if (token === generation) loading.value = false;
  }
}

function outcome(program, data) {
  if (data.pendingReason) return `${program.label}: consent saved. Texts remain off. ${data.pendingReason}`;
  if (!data.activated) return `${program.label}: this consent was already processed.`;
  const confirmation = data.confirmation === 'accepted' ? 'Confirmation accepted for sending.' : 'The welcome text needs delivery review.';
  const schedule = data.reminderSchedule === 'review' ? ' Future reminders could not be refreshed. Save notification preferences to retry.' : '';
  return `${program.label} enabled. ${confirmation}${schedule}`;
}

async function save(programsToSave, resume = false) {
  if (busy.value || !person.value || !programsToSave.length || (!resume && (!attested.value || !phoneConfirmed.value || !authorityConfirmed.value))) return;
  const token = generation, clientId = props.clientId, recipient = person.value;
  const base = { recipientId: recipient.id === 0 ? 'client' : recipient.id, phone: recipient.phone };
  const consentAt = new Date(collectedAt.value), consentMethod = method.value;
  if (!resume && !Number.isFinite(+consentAt)) { error.value = 'Enter the actual consent date and time.'; return; }
  busy.value = true;
  error.value = '';
  notice.value = '';
  const saved = [], failures = [];
  try {
    const endpoint = `/clients/${clientId}/reminder-text-consent`;
    const attestation = (program, key) => ({
      method: consentMethod, collectedAt: consentAt.toISOString(), attested: true, authorityConfirmed: true, phoneConfirmed: true,
      version: program.version, disclosure: program.disclosure, requestKey: requestKeys[key] ||= crypto.randomUUID()
    });
    const failureMessage = 'The request could not be confirmed. Check its status before retrying.';
    if (!resume && combined.value && programsToSave.length === 2) {
      try {
        const { data } = await api.post(endpoint, { ...base, purpose: 'both', ...attestation(programsToSave[0], 'both') });
        for (const program of programsToSave) {
          const result = data.outcomes?.[program.purpose];
          if (!result || result.error) failures.push(`${program.label}: ${result?.error || failureMessage}`);
          else saved.push(outcome(program, result));
        }
      } catch (e) {
        failures.push(e.response?.data?.error?.message || failureMessage);
      }
    } else {
      for (const program of programsToSave) {
        if (token !== generation) return;
        try {
          const input = resume ? { resumeConsentEventId: program.choice.lastConsent.id } : attestation(program, program.purpose);
          const { data } = await api.post(endpoint, { ...base, purpose: program.purpose, ...input });
          saved.push(outcome(program, data));
        } catch (e) {
          failures.push(`${program.label}: ${e.response?.data?.error?.message || failureMessage}`);
        }
      }
    }
    if (token !== generation) return;
    notice.value = saved.join(' ');
    error.value = failures.join(' ');
    if (!failures.length) resetAttestation();
    await load(token);
    if (token === generation && person.value) emit('consent-updated', person.value);
  } finally {
    if (token === generation) busy.value = false;
  }
}

watch([() => props.clientId, () => props.recipientId], () => {
  generation++;
  context.value = null;
  selectedId.value = props.recipientId ? String(props.recipientId) : '';
  busy.value = false;
  error.value = '';
  notice.value = '';
  resetAttestation();
  load(generation);
}, { immediate: true });
onBeforeUnmount(() => { generation++; });
</script>

<style scoped>
.reminder-consent { border: 1px solid #d4dfeb; border-radius: 12px; padding: 20px; margin: 18px 0; background: #fff; color: #24374c; line-height: 1.55; }
.reminder-consent h3, .reminder-consent h4 { margin: 0; color: #153356; }
.consent-content, .reminder-consent form { display: grid; gap: 12px; max-width: 850px; }
.consent-content { margin-top: 12px; }
.reminder-consent form { border-top: 1px solid #d4dfeb; padding-top: 16px; }
.reminder-consent p { margin: 6px 0; }
.text-program { border: 1px solid #d4dfeb; border-radius: 8px; padding: 12px 14px; min-width: 0; }
.program-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.program-state { border-radius: 6px; padding: 3px 8px; background: #edf3fa; font-weight: 650; }
.reminder-consent label { display: grid; gap: 5px; }
.reminder-consent input, .reminder-consent select { padding: 9px; border: 1px solid #b8c9db; border-radius: 6px; max-width: 100%; min-width: 0; box-sizing: border-box; }
.reminder-consent .check { display: flex; align-items: flex-start; gap: 10px; }
.check input { margin-top: 6px; flex: none; }
.disclosure { background: #f4f7fb; padding: 14px; overflow-wrap: anywhere; }
.pending { color: #674a09; background: #fff4d5; border-radius: 6px; padding: 6px 8px; }
.notice { padding: 9px 12px; background: #e9f4f1; border-radius: 6px; }
.error { color: #a52e38; }
.reminder-consent small { color: #495e76; }
.reminder-consent button { justify-self: start; margin-top: 6px; }
</style>
