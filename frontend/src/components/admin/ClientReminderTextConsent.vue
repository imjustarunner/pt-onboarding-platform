<template>
  <section class="reminder-consent" :aria-label="heading">
    <h3>{{ heading }}</h3>
    <p v-if="loading" role="status">Loading contact and texting status…</p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="notice" role="status" class="notice">{{ notice }}</p>
    <template v-if="context">
      <p>Each recipient has their own choices. Session reminders use the linked recipient’s contact details. Additional contacts can receive the reminders they signed up for.</p>
      <div v-if="context.recipients.some(r => r.reminderPreferences)" class="recipient-table">
        <table>
          <caption>Recipient preferences for this client</caption>
          <thead><tr><th scope="col">Recipient</th><th scope="col">Reminder email</th><th scope="col">Reminder texts</th><th scope="col">Provider texting</th></tr></thead>
          <tbody>
            <tr v-for="contact in context.recipients" :key="contact.id">
              <th scope="row">{{ contact.name }} <small>{{ contact.relationship === 'self' ? 'Client' : 'Guardian' }}</small></th>
              <td>{{ channelLabel(contact.reminderPreferences?.email) }}</td>
              <td>{{ contact.textChoices?.reminders ? textState(contact.textChoices.reminders) + ' · Delivery ' + channelLabel(contact.reminderPreferences?.sms) : channelLabel(contact.reminderPreferences?.sms) }}</td>
              <td>{{ textState(contact.textChoices?.care || {state:'no_consent'}) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!fixedRecipient && !selfOnly && context.additionalRecipients?.length" class="recipient-table additional-recipients">
        <table>
          <caption>Additional reminder contacts</caption>
          <thead><tr><th scope="col">Recipient</th><th scope="col">Reminder email</th><th scope="col">Reminder texts</th></tr></thead>
          <tbody>
            <tr v-for="contact in context.additionalRecipients" :key="contact.id">
              <th scope="row">{{ contact.name }}</th>
              <td>{{ contact.emailEnabled ? contact.email : 'Off' }}</td>
              <td>{{ contact.smsEnabled ? contact.phone : ['pending', 'invited'].includes(contact.smsStatus) ? 'Awaiting their opt-in' : 'Off' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!context.recipients.length">{{ selfOnly ? 'Save the client’s own phone and review their portal access.' : recipientId ? 'This guardian is not eligible to receive reminder texts for this client. Review their linked account and appointment access.' : 'Save an eligible guardian’s phone and link their account first. Adult clients can use their own saved phone.' }}</p>
      <div v-else class="consent-content">
        <label v-if="!fixedRecipient && (!selfOnly || context.recipients.length > 1)">
          Recipient
          <select v-model="selectedId" :disabled="busy" @change="resetAttestation">
            <option value="">Choose a client or guardian</option>
            <option v-for="contact in context.recipients" :key="contact.id" :value="String(contact.id)">{{ contact.name }} — {{ contact.relationship === 'self' ? 'Client' : 'Guardian' }}</option>
          </select>
        </label>
        <template v-if="person">
          <p v-if="fixedRecipient || selfOnly"><strong>Recipient</strong> {{ person.name }}</p>
          <p v-if="person.reminderEligible === false">Scheduled reminders use this chart’s linked recipients. This client’s direct number can still be eligible for provider texting.</p>
          <p v-if="person.reminderPreferences && person.reminderEligible !== false">
            <strong>Reminder email</strong> {{ person.reminderPreferences.email ? person.email : 'Off' }}.
            <strong>Optional reminders</strong> {{ channelLabel(person.reminderPreferences.optionalReminders) }}.
            <strong>Schedule changes</strong> {{ channelLabel(person.reminderPreferences.scheduleChanges) }}.
            <strong>Confirmation requests</strong> {{ channelLabel(person.reminderPreferences.confirmationRequests) }}.
            <strong>Provider schedule updates</strong> {{ channelLabel(person.reminderPreferences.providerScheduleUpdates) }}.
          </p>
          <section v-if="person.id && person.email && person.reminderPreferences" class="email-choice">
            <h4>Reminder email choice</h4><p>Applies to this recipient’s scheduling emails for linked clients at this practice. Explicit opt-outs stay off until the recipient requests a change.</p>
            <label v-if="!person.reminderPreferences.email" class="check"><input v-model="emailRequested" type="checkbox" :disabled="busy" /> The recipient requested reminder emails at {{person.email}}.</label>
            <button type="button" class="btn btn-secondary" :disabled="busy || (!person.reminderPreferences.email && !emailRequested)" @click="saveEmailChoice(!person.reminderPreferences.email)">{{person.reminderPreferences.email?'Turn reminder emails off':'Turn reminder emails on'}}</button>
          </section>
          <p><strong>Phone</strong> {{ person.phone || 'No valid phone saved' }} · {{ person.id ? 'Linked recipient account' : 'Client chart contact' }}</p>
          <p v-if="!person.phone"><a :href="person.id ? guardianAccountPath(person.id)+'?tab=account' : '/admin/clients/'+clientId+'?tab=demographics'">{{ person.id ? 'Edit this recipient’s account contact' : 'Edit this client’s chart contact' }}</a></p>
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
            <p v-else-if="program.choice.at">{{ consentSource(program.choice.source) }} · {{ formatDate(program.choice.at) }}</p>
            <p v-if="program.purpose === 'reminders' && isActive(program.choice) && person.reminderPreferences?.sms === false">
              Consent is on file. This recipient’s reminder texts are currently off.
            </p>
            <p v-if="program.choice.confirmation === 'accepted'">Welcome text accepted for sending.</p>
            <p v-else-if="program.choice.confirmation === 'review'" class="pending">Welcome text needs delivery review.</p>
            <p v-else-if="program.choice.confirmation === 'not_repeated'">Already active. A second confirmation was unnecessary.</p>
            <p v-else-if="program.choice.lastConsent">No welcome text submission confirmed for this consent.</p>
            <GuardianSmsDeliveryStatus v-if="program.choice.lastDelivery" :delivery="program.choice.lastDelivery" />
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
              Verify that this number identifies only this recipient on the chart and that their account allows care-team messaging.
            </p>
            <button v-if="program.purpose === 'care' && canRequestProviderTexts" type="button" class="btn btn-secondary"
              :disabled="busy || requestHandled" @click="requestProviderConsent">Email provider-texting agreement</button>
            <p v-if="program.purpose === 'care' && canRequestProviderTexts">Send the agreement link to {{ person.email }}. The client decides whether to opt in.</p>
            <p v-if="program.canStart || program.choice.state === 'opted_out'">
              <template v-if="program.canStart && program.senderNumber && !isActive(program.choice)">The recipient can text START to {{ program.senderNumber }} to enroll or restart. </template>
              {{ program.purpose === 'reminders' ? 'NOREMIND stops appointment reminders.' : 'NOPROVIDER stops provider texts.' }} STOP turns off all texts.
            </p>
          </article>
          <section v-if="person.intakeTextRecovery?.purposes?.length || person.intakeTextRecovery?.reviewPurposes?.length">
            <p v-if="person.intakeTextRecovery.purposes.length">
              This recipient has signed intake consent for {{ intakePurposeLabels(person.intakeTextRecovery.purposes) }}.
            </p>
            <button v-if="person.intakeTextRecovery.purposes.length" type="button" class="btn btn-primary"
              :disabled="busy" @click="activateSavedIntake">Activate signed intake consent</button>
            <p v-if="person.intakeTextRecovery.reviewPurposes.length" class="pending">
              Review the original signed form for {{ intakePurposeLabels(person.intakeTextRecovery.reviewPurposes) }}.
              The saved answers alone do not establish the agreement for this phone and type of text.
            </p>
          </section>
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
              <p v-if="selectedPrograms.every(program => !program.activationBlocked)">
                Saving the agreement turns on the agreed texts and sends a confirmation from each newly enabled number.
              </p>
              <label>How consent was obtained<select v-model="method" :disabled="busy"><option value="phone">Phone call</option><option value="in_person">In person</option></select></label>
              <label>When they agreed<input v-model="collectedAt" type="datetime-local" step="1" required :disabled="busy" /><small>Use the actual conversation time in your local time zone.</small></label>
              <label class="check"><input v-model="phoneConfirmed" type="checkbox" :disabled="busy" /><span>I verified that the recipient controls this phone.</span></label>
              <label class="check"><input v-model="authorityConfirmed" type="checkbox" :disabled="busy" /><span>I verified the recipient’s identity and authority to receive these texts for this client.</span></label>
              <label class="check"><input v-model="attested" type="checkbox" :disabled="busy" /><span>I read the displayed consent language and the recipient verbally agreed to receive these texts.</span></label>
              <button class="btn btn-primary" :disabled="busy || !attested || !phoneConfirmed || !authorityConfirmed">{{ saveLabel }}</button>
            </template>
          </form>
        </template>
      </div>
    </template>
  </section>
</template>

<script setup>
import GuardianSmsDeliveryStatus from './GuardianSmsDeliveryStatus.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';
import { guardianAccountPath } from '../../utils/guardianDirectory.js';
import { textConsentStateLabel } from '../../utils/textConsentState.js';

const props = defineProps({
  clientId: { type: Number, required: true },
  selfOnly: Boolean,
  requestProviderTexts: Boolean,
  recipientId: { type: Number, default: null },
  agencyId: { type: Number, default: null }
});
const emit = defineEmits(['consent-updated']);
const fixedRecipient = computed(() => props.recipientId !== null);
const heading = computed(() => props.selfOnly ? 'Client texting & notifications' : fixedRecipient.value ? 'Recipient preferences and consent' : 'Recipient preferences and verbal consent');
const context = ref(null), loading = ref(false), busy = ref(false), error = ref(''), notice = ref(''), selectedId = ref('');
const selectedPurposes = ref([]), method = ref('phone'), collectedAt = ref('');
const attested = ref(false), phoneConfirmed = ref(false), authorityConfirmed = ref(false);
const textLabels = { reminders: 'Appointment reminders', care: 'Provider texting' };
let generation = 0, requestKeys = {};
const emailRequested=ref(false);
watch(selectedId,()=>{emailRequested.value=false;});
async function saveEmailChoice(enabled){
 const recipient=person.value,run=generation;if(!recipient || busy.value)return;busy.value=true;error.value='';notice.value='';
 try{await api.put(`/clients/${props.clientId}/reminder-email-preference`,{agencyId:props.agencyId,recipientId:recipient.id,expectedEmail:recipient.email,enabled,requested:emailRequested.value});if(run!==generation)return;notice.value='Reminder email preference saved. No email was sent.';await load(run);emailRequested.value=false;emit('consent-updated',person.value);}
 catch(e){if(run===generation)error.value=e.response?.data?.error?.message || 'The email preference could not be updated.';}finally{if(run===generation)busy.value=false;}
}
const requestHandled = ref(false);
watch(selectedId,()=>{requestHandled.value=false;});
const canRequestProviderTexts = computed(() => {
  const recipient = person.value;
  const care = recipient?.textChoices?.care;
  return props.requestProviderTexts && recipient?.relationship === 'self' && !!recipient.id && !!recipient.email
    && !recipient.stopped && care?.canEnroll && !isActive(care);
});
async function requestProviderConsent() {
  if (!canRequestProviderTexts.value || busy.value || requestHandled.value) return;
  const recipient = person.value, run = generation;
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const {data} = await api.post(`/clients/${props.clientId}/provider-text-consent-request`, {
      agencyId:props.agencyId, recipientId:recipient.id, expectedEmail:recipient.email
    });
    if (run !== generation) return;
    notice.value = ({
      submitted:'The agreement email was submitted for delivery.',
      queued:'The agreement email is queued for approval.',
      redirected:'The agreement email was redirected to the test inbox.',
      skipped:'The agreement email was skipped. Review communication preferences and email history.'
    })[data.status] || 'Delivery could not be confirmed. Check email history before retrying.';
    requestHandled.value = true;
  } catch (e) {
    if (run !== generation) return;
    if (!e.response || e.response.status >= 500) requestHandled.value = true;
    error.value = e.response?.data?.error?.message || 'Request status could not be confirmed. Check email history before retrying.';
  } finally {
    if (run === generation) busy.value = false;
  }
}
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
const channelLabel = value => value === true ? 'On' : value === false ? 'Off' : 'Unavailable';
const consentSource = source => ({
  inbound_start: 'Texted START',
  portal_preferences: 'Portal agreement',
  email_confirmation: 'Email confirmation',
  enrollment: 'Signed enrollment',
  prior_ehr_contact: 'Imported consent',
  web_form: 'Signed form',
  paper_form: 'Signed form'
}[source] || 'Consent recorded');
const savedPrograms = computed(() => person.value?.stopped ? [] : programs.value.filter(program => program.choice.canActivateSaved));
const savedCombined = program => !!context.value?.combinedProgram
  && program.choice.lastConsent?.version === context.value.combinedProgram.version;
const savedActivationBlock = program => savedCombined(program) ? program.combinedActivationBlocked : program.activationBlocked;
const eligiblePrograms = computed(() => person.value?.phone && !person.value.stopped ? programs.value.filter(program =>
  program.disclosure && program.choice.canEnroll !== false && !isActive(program.choice)
  && program.choice.state !== 'opted_out' && !program.choice.canActivateSaved) : []);
const canUseCombinedForRemaining = computed(() => !!context.value?.combinedProgram && programs.value.length === 2
  && programs.value.every(program => program.combinedActivationBlocked === null && program.choice.canEnroll !== false)
  && programs.value.some(program => isActive(program.choice)) && eligiblePrograms.value.length === 1);
const useCurrentDisclosure = computed(() => canUseCombinedForRemaining.value || (!!context.value?.combinedProgram && eligiblePrograms.value.length === 2
  && eligiblePrograms.value.every(program => program.combinedActivationBlocked === null)
  && eligiblePrograms.value.some(program => program.choice.state === 'pending' && savedActivationBlock(program))));
const availablePrograms = computed(() => eligiblePrograms.value.filter(program =>
  useCurrentDisclosure.value || !(program.choice.state === 'pending' && savedActivationBlock(program))));
const combined = computed(() => {
  if (canUseCombinedForRemaining.value) return context.value?.combinedProgram;
  if (availablePrograms.value.length !== 2) return null;
  const separateScriptsReady = availablePrograms.value.every(program => program.activationBlocked === null);
  const combinedNeedsApproval = availablePrograms.value.some(program => program.combinedActivationBlocked);
  return separateScriptsReady && combinedNeedsApproval ? null : context.value?.combinedProgram;
});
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
  collectedAt.value = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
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
      ...(props.recipientId || props.agencyId ? { params: { ...(props.recipientId ? { guardianId: props.recipientId } : {}), ...(props.agencyId ? { agencyId: props.agencyId } : {}) } } : {})
    });
    if (token === generation) {
      const recipients = fixedRecipient.value
        ? data.recipients.filter(recipient => Number(recipient.id) === props.recipientId)
        : props.selfOnly ? data.recipients.filter(recipient => recipient.relationship === 'self') : data.recipients;
      context.value = { ...data, recipients };
      if (!selectedId.value && recipients.length === 1) selectedId.value = String(recipients[0].id);
    }
  } catch (e) {
    if (token === generation) error.value ||= e.response?.data?.error?.message || 'Unable to load text consent.';
  } finally {
    if (token === generation) loading.value = false;
  }
}

const intakePurposeLabels = purposes => purposes.map(purpose => textLabels[purpose].toLowerCase()).join(' and ');

async function activateSavedIntake() {
  const recipient = person.value;
  const recovery = recipient?.intakeTextRecovery;
  if (busy.value || !recovery?.purposes.length) return;
  const token = generation;
  busy.value = true;
  notice.value = '';
  error.value = '';
  try {
    const { data } = await api.post(`/clients/${props.clientId}/reminder-text-consent`, {
      activateSavedIntake: true, submissionId: recovery.submissionId,
      recipientId: recipient.id || 'client', phone: recipient.phone, ...(props.agencyId ? { agencyId: props.agencyId } : {})
    });
    if (token !== generation) return;
    notice.value = Object.entries(data.outcomes || {}).map(([purpose, result]) =>
      outcome({ label: textLabels[purpose] }, { ...result, reminderSchedule: purpose === 'reminders' ? data.reminderSchedule : null })).join(' ');
    await load(token);
    if (token === generation && person.value) emit('consent-updated', person.value);
  } catch (e) {
    if (token === generation) error.value = e.response?.data?.error?.message || 'Could not activate the saved intake consent.';
  } finally {
    if (token === generation) busy.value = false;
  }
}

function outcome(program, data) {
  if (!data.activated) return data.duplicate
    ? `${program.label}: this consent was already processed.`
    : `${program.label}: the agreement was recorded. Check the recipient’s current status above.`;
  const confirmation = {
    accepted: 'Confirmation accepted for sending.',
    not_repeated: 'Texting was already on for this phone.',
    review: 'The welcome text needs delivery review.'
  }[data.confirmation] || '';
  const schedule = data.reminderSchedule === 'review' ? ' Future reminders could not be refreshed. Save notification preferences to retry.' : '';
  return `${program.label} enabled. ${confirmation}${schedule}`;
}

async function save(programsToSave, resume = false) {
  if (busy.value || !person.value || !programsToSave.length || (!resume && (!attested.value || !phoneConfirmed.value || !authorityConfirmed.value))) return;
  const token = generation, clientId = props.clientId, recipient = person.value;
  const base = { recipientId: recipient.id === 0 ? 'client' : recipient.id, phone: recipient.phone, ...(props.agencyId ? { agencyId: props.agencyId } : {}) };
  const consentAt = new Date(collectedAt.value), consentMethod = method.value;
  if (!resume && !Number.isFinite(+consentAt)) { error.value = 'Enter the actual consent date and time.'; return; }
  busy.value = true;
  error.value = '';
  notice.value = '';
  const saved = [], failures = [];
  const pending = new Map();
  function recordOutcome(program, data) {
    if (data.pendingReason) {
      const labels = pending.get(data.pendingReason) || [];
      labels.push(program.label);
      pending.set(data.pendingReason, labels);
    } else {
      saved.push(outcome(program, data));
    }
  }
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
          else recordOutcome(program, result);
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
          recordOutcome(program, data);
        } catch (e) {
          failures.push(`${program.label}: ${e.response?.data?.error?.message || failureMessage}`);
        }
      }
    }
    if (token !== generation) return;
    for (const [reason, labels] of pending) {
      saved.push(`${labels.join(' and ')}: consent saved. Texts remain off. ${reason}`);
    }
    notice.value = saved.join(' ');
    error.value = failures.join(' ');
    if (!failures.length) resetAttestation();
    await load(token);
    if (token === generation && person.value) emit('consent-updated', person.value);
  } finally {
    if (token === generation) busy.value = false;
  }
}

watch([() => props.clientId, () => props.recipientId, () => props.agencyId, () => props.selfOnly], () => {
  generation++;
  context.value = null;
  requestHandled.value = false;
  selectedId.value = fixedRecipient.value ? String(props.recipientId) : '';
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
.recipient-table { overflow-x: auto; margin: 12px 0; }
.recipient-table table { width: 100%; border-collapse: collapse; text-align: left; }
.recipient-table caption { text-align: left; font-weight: 600; padding: 0 0 8px; }
.recipient-table th, .recipient-table td { padding: 7px 10px; border-bottom: 1px solid #d4dfeb; }
.recipient-table small { display: block; font-weight: normal; }
.consent-content, .reminder-consent form { display: grid; gap: 12px; width: 100%; min-width: 0; }
.consent-content { margin-top: 12px; }
.reminder-consent form { border-top: 1px solid #d4dfeb; padding-top: 16px; }
.reminder-consent p { margin: 6px 0; }
.text-program { border: 1px solid #d4dfeb; border-radius: 8px; padding: 12px 14px; min-width: 0; }
.program-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.program-state { border-radius: 6px; padding: 3px 8px; background: #edf3fa; font-weight: 650; }
.reminder-consent label { display: grid; gap: 5px; }
.reminder-consent input, .reminder-consent select { padding: 9px; border: 1px solid #b8c9db; border-radius: 6px; max-width: 100%; min-width: 0; box-sizing: border-box; }
.reminder-consent form label.check { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: start; gap: 10px; width: 100%; height: auto; min-height: 0; margin: 0; padding: 0; white-space: normal; }
.reminder-consent form label.check input[type="checkbox"] { position: static; width: 18px; height: 18px; min-width: 18px; max-width: 18px; margin: 3px 0 0; padding: 0; }
.reminder-consent form label.check span { min-width: 0; width: auto; line-height: 1.55; overflow-wrap: anywhere; }
.disclosure { background: #f4f7fb; padding: 14px; overflow-wrap: anywhere; }
.pending { color: #674a09; background: #fff4d5; border-radius: 6px; padding: 6px 8px; }
.notice { padding: 9px 12px; background: #e9f4f1; border-radius: 6px; }
.error { color: #a52e38; }
.reminder-consent small { color: #495e76; }
.reminder-consent button { justify-self: start; margin-top: 6px; }
</style>
