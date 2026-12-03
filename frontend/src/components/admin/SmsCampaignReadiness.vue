<template>
  <section class="card sms-readiness">
    <h3>Campaign registration and consent</h3>
    <p>Each independent business needs its own approved carrier brand and linked campaign. Client appointment texts use Notifyre; workforce texts use the separate staff program. Saving these details does not submit a registration to either carrier.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <SmsCombinedVerbalApproval v-if="canRecordCampaignApproval && agencyId" :key="agencyId" :agency-id="agencyId" @saved="onCombinedApprovalSaved" />
    <label>Sending number
      <select v-model="numberId" @change="selectNumber">
        <option value="">Select a number</option>
        <option v-for="row in rows" :key="row.numberId" :value="row.numberId">{{ row.phoneNumber }} — {{ row.registration ? 'Registration recorded' : 'Not configured' }}</option>
      </select>
    </label>
    <details>
      <summary>Enrollment reminder consent audit</summary>
      <p>Old attendance confirmations and imported SMS flags are not proof of a current subscription. Review the signed disclosure and recipient authority before activating texts.</p>
      <button type="button" :disabled="busy" @click="auditIntakes(0)">Check enrollment choices</button>
      <template v-if="intakeAudit">
        <p>{{ intakeAudit.note }}</p>
        <p>{{ intakeAudit.counts.signed_choice_for_review }} signed choices to review · {{ intakeAudit.counts.legacy_yes_needs_evidence_review }} legacy Yes answers · {{ intakeAudit.counts.declined }} declined · {{ intakeAudit.counts.no_recorded_choice }} without a recorded choice</p>
        <table><thead><tr><th>Client</th><th>Intake</th><th>Choice</th><th>Next step</th></tr></thead><tbody>
          <tr v-for="entry in intakeAudit.entries" :key="entry.clientId">
            <td>{{ entry.clientId }}</td><td>{{ entry.submissionId || '—' }}</td><td>{{ entry.classification.replaceAll('_', ' ') }}</td>
            <td><button v-if="entry.classification === 'signed_choice_for_review'" type="button" :disabled="!numberId || busy" @click="useIntakeEvidence(entry.clientId)">Review for selected number</button></td>
          </tr>
        </tbody></table>
        <button v-if="intakeAudit.nextAfterClientId" type="button" :disabled="busy" @click="auditIntakes(intakeAudit.nextAfterClientId)">Next 100 clients</button>
      </template>
    </details>
    <details v-if="numberId" open>
      <summary>Request and track signed SMS consent</summary>
      <p>Send the link by email, show it in person, or include it with onboarding. Do not text an unsigned recipient to request SMS consent. Every recipient or authorized guardian signs their own choices; a parent’s signature does not enroll other contacts.</p>
      <form @submit.prevent="requestSignature">
        <label>Recipient phone<input v-model="signaturePhone" type="tel" required /></label>
        <label>Required signer<select v-model="signerRole"><option value="client">Client receiving the texts</option><option value="guardian">Authorized guardian receiving the texts</option><option value="staff">Staff member receiving the texts</option></select></label>
        <button :disabled="busy">Create consent signing link</button>
      </form>
      <p v-if="signingUrl">Copy and share this private link: <a :href="signingUrl" target="_blank" rel="noopener noreferrer">{{ signingUrl }}</a></p>
      <p v-if="publicEvidenceUrl"><a :href="publicEvidenceUrl" target="_blank" rel="noopener noreferrer">Open this program’s public consent example (no recipient data)</a></p>
      <p>Signed choices from Provider Update and My Account appear here for review. Staff do not need to sign a second form.</p>
      <button type="button" :disabled="busy" @click="load">Refresh consent status</button>
      <table v-if="requests.length">
        <thead><tr><th>Request</th><th>Phone ends in</th><th>Signer</th><th>Signature</th><th>Actions</th></tr></thead>
        <tbody><tr v-for="request in requests" :key="request.id">
          <td>{{ request.id }}</td><td>{{ request.phone_last_four }}</td><td>{{ request.enrollment_category === 'hiring' ? 'Hiring / onboarding only' : request.enrollment_category === 'staff_communications' ? 'Signed staff communication choices' : request.signer_role }}</td>
          <td>{{ request.signed_at ? 'Signed' : new Date(request.expires_at) < new Date() ? 'Expired — issue a new link' : 'Awaiting signature' }}</td>
          <td v-if="request.signed_at"><button type="button" @click="downloadEvidence(request.id)">Review signed evidence</button><label><input v-model="reviewed[request.id]" type="checkbox" /> I reviewed the signed choices and verified the signer’s authority</label> <button type="button" :disabled="busy || !reviewed[request.id]" @click="activateSignature(request.id)">Approve choices and activate</button><span v-if="request.activation_json">Recorded activation results available</span></td><td v-else>Texting remains blocked without consent</td>
        </tr></tbody>
      </table>
    </details>
    <details v-if="numberId && registration.purposes?.includes('marketing')">
      <summary>Send an optional program announcement</summary>
      <form @submit.prevent="sendMarketing">
        <p>This sends one promotional text from the dedicated marketing number. The recipient must have separate signed marketing consent and must not have opted out.</p>
        <label>Recipient phone<input v-model="marketingPhone" type="tel" required /></label>
        <label>Message<textarea v-model="marketingBody" required maxlength="1000" rows="4" /></label>
        <p>{{ registration.brandName }}: {{ marketingBody }} Reply STOP to opt out.</p>
        <button :disabled="busy">Send promotional text</button>
      </form>
    </details>
    <details v-if="numberId">
      <summary>Carrier registration details (platform administrator)</summary>
      <form @submit.prevent="saveRegistration">
        <div class="fields">
          <label v-for="field in registrationFields" :key="field.key">{{ field.label }}
            <input v-model="registration[field.key]" :type="field.url ? 'url' : 'text'" required />
          </label>
        </div>
        <fieldset>
          <legend>Approved message purposes</legend>
          <label v-for="purpose in purposes" :key="purpose.value"><input v-model="registration.purposes" type="checkbox" :value="purpose.value" /> {{ purpose.label }}</label>
        </fieldset>
        <label>Who sends STOP / START / HELP responses?
          <select v-model="registration.keywordOwner"><option value="application">AuricWell</option><option value="vonage">Vonage Opt-Out Assist (verified enabled)</option><option value="notifyre">Notifyre-managed keywords (verified enabled)</option></select>
        </label>
        <template v-if="registration.provider === 'notifyre' && registration.purposes?.includes('reminders')">
          <label><input v-model="registration.verbalReminderConsentApproved" type="checkbox" /> I verified carrier approval of the verbal appointment-reminder opt-in script (version {{ VERBAL_REMINDER_CONSENT_VERSION }})</label>
        </template>
        <label v-if="registration.provider === 'notifyre' && registration.purposes?.includes('care')">
          <input v-model="registration.verbalProviderConsentApproved" type="checkbox" />
          I verified carrier approval of the verbal provider texting opt-in script for this number (version {{ VERBAL_PROVIDER_CONSENT_VERSION }})
        </label>
        <p v-if="registration.provider === 'notifyre' && registration.purposes?.some(purpose => ['reminders','care'].includes(purpose))">
          Record approval on each number that will send texts under the combined disclosure.
        </p>
        <label v-if="supportsClientTextConsent">
          <input v-model="registration.verbalClientTextConsentApproved" type="checkbox" />
          I verified carrier approval of the combined verbal opt-in for appointment reminders and provider texting (version {{ VERBAL_CLIENT_TEXT_CONSENT_VERSION }})
        </label>
        <p v-if="supportsClientTextConsent">Staff can record one verbal consent from the client chart or guardian preferences.
        </p>
        <label><input v-model="registration.allowRestart" type="checkbox" /> {{ registration.provider === 'notifyre' && !registration.startEnrollment ? 'START / UNSTOP enrollment for registered reminder/provider texts is documented in the message flow' : 'START / UNSTOP reactivation is documented in the registered message flow' }}</label>
        <fieldset v-if="registration.provider === 'notifyre' && registration.startEnrollment">
          <legend>First-time family START enrollment</legend>
          <label><input v-model="registration.startEnrollment.enabled" type="checkbox" /> I verified carrier approval for this number’s first-time text-to-join flow</label>
          <template v-if="registration.startEnrollment.enabled">
            <label>Disclosure version <input v-model="registration.startEnrollment.version" required maxlength="100" /></label>
            <label>Carrier approval reference <input v-model="registration.startEnrollment.approvalReference" required maxlength="500" /></label>
            <label>Exact approved disclosure <textarea v-model="registration.startEnrollment.disclosure" required maxlength="4000" rows="4" /></label>
            <label v-for="purpose in purposes.filter(p => ['care','reminders','billing'].includes(p.value) && registration.purposes.includes(p.value))" :key="purpose.value"><input v-model="registration.startEnrollment.purposes" type="checkbox" :value="purpose.value" /> {{ purpose.label }}</label>
          </template>
          <p>Configure each intended receiving number after approval. START evidence is retained before account creation; identity review is still required. This does not submit a campaign or enroll existing phone lists.</p>
        </fieldset>
        <label><input v-model="registration.approved" type="checkbox" /> I verified carrier approval for this program</label>
        <label><input v-model="registration.numberLinked" type="checkbox" /> I verified this number is linked and active on this campaign</label>
        <button :disabled="busy">Save registration status</button>
      </form>
    </details>
    <details v-if="numberId" :open="intakeEvidenceSelected">
      <summary>Record a recipient’s documented consent</summary>
      <form @submit.prevent="saveConsent">
        <p>Use the recipient’s actual choice and the exact disclosure they saw. A phone number or a staff member’s permission is not recipient consent. Recording an opt-in sends a subscription confirmation.</p>
        <label>Recipient phone<input v-model="consent.phone" type="tel" required placeholder="+1…" /></label>
        <label>Purpose<select v-model="consent.purpose"><option v-for="purpose in purposes" :key="purpose.value" :value="purpose.value">{{ purpose.label }}</option></select></label>
        <label>Recipient choice<select v-model="consent.status"><option value="opted_in">Opted in</option><option value="opted_out">Opted out of this purpose</option></select></label>
        <template v-if="consent.status === 'opted_in'">
          <label>Collection method<select v-model="consent.evidence.source"><option value="paper_form">Signed paper form</option><option value="web_form">Web form</option><option value="preference_center">Recipient preference center</option></select></label>
          <label>Evidence reference<input v-model="consent.evidence.reference" required placeholder="Secure signed form or submission reference" /></label>
          <label>Signed evidence reference<input v-model="consent.evidence.signatureReference" required placeholder="Signed form or signature record" /></label>
          <label><input v-model="consent.evidence.signerVerified" type="checkbox" required /> I verified that the recipient or authorized guardian signed this consent</label>
          <label>Exact disclosure shown or read<textarea v-model="consent.evidence.disclosure" required rows="4" /></label>
          <label>When the recipient consented<input v-model="collectedAt" type="datetime-local" required /></label>
          <label v-if="consent.purpose === 'marketing'"><input v-model="consent.evidence.separateMarketingConsent" type="checkbox" required /> Evidence records separate affirmative written marketing consent</label>
        </template>
        <button :disabled="busy">{{ consent.status === 'opted_in' ? 'Record consent and send confirmation' : 'Record opt-out' }}</button>
      </form>
    </details>
    <SmsPhoneEnrollmentQueue :agency-id="agencyId" />
    <SmsCampaignPacketBuilder :agency-id="agencyId" @use-profile="usePublishedProfile" />
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
import SmsCombinedVerbalApproval from './SmsCombinedVerbalApproval.vue';
import SmsCampaignPacketBuilder from './SmsCampaignPacketBuilder.vue';
import SmsPhoneEnrollmentQueue from './SmsPhoneEnrollmentQueue.vue';
const props = defineProps({ agencyId: { type: [String, Number], required: true }, canRecordCampaignApproval: Boolean });
const rows = ref([]), numberId = ref(''), error = ref(''), notice = ref(''), busy = ref(false), collectedAt = ref('');
const requests = ref([]), signaturePhone = ref(''), signerRole = ref('client'), signingUrl = ref('');
const reviewed = ref({});
const intakeAudit = ref(null), intakeEvidenceSelected = ref(false);
const marketingPhone = ref(''), marketingBody = ref('');
const purposes = [{ value: 'care', label: 'Client care and two-way support' }, { value: 'reminders', label: 'Appointment reminders' }, { value: 'workforce', label: 'Workforce notifications' }, { value: 'billing', label: 'Optional billing-account notifications' }, { value: 'marketing', label: 'Optional marketing' }, { value: 'account_security', label: 'Account security' }, { value: 'polling', label: 'Optional polls and surveys' }];
const registrationFields = [
  ['legalName', 'Exact legal business name'], ['brandName', 'Client-facing registered brand name'],
  ['brandId', 'Vonage brand ID'], ['campaignId', 'Vonage campaign ID'], ['resellerId', 'Vonage reseller ID (R000000 for a customer campaign)'],
  ['supportContact', 'Public support phone or email'], ['website', 'Practice website', true],
  ['privacyUrl', 'Public privacy policy', true], ['termsUrl', 'Public SMS terms', true], ['evidenceUrl', 'Public opt-in proof (no client data)', true]
].map(([key, label, url]) => ({ key, label, url }));
const blankRegistration = () => ({ purposes: [], keywordOwner: 'application', approved: false, numberLinked: false, allowRestart: false, startEnrollment: { enabled: false, version: '', approvalReference: '', disclosure: '', purposes: [] } });
const registration = ref(blankRegistration());
const supportsClientTextConsent = computed(() => registration.value.provider === 'notifyre'
  && registration.value.purposes?.some(purpose => ['reminders', 'care'].includes(purpose)));
const publicEvidenceUrl = computed(() => { try { const url = new URL(registration.value.evidenceUrl); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; } });
function usePublishedProfile(profile) {
  if (!numberId.value) { error.value = 'Select a sending number first.'; return; }
  if (registration.value.campaignId) { error.value = 'This number already has a campaign. Select a new number; existing campaign details are preserved.'; return; }
  registration.value = JSON.parse(JSON.stringify(profile));
  registration.value.startEnrollment ||= { enabled: false, version: '', approvalReference: '', disclosure: '', purposes: [] };
  notice.value = 'Details copied. Enter the real campaign ID after approval; approval and number linkage remain unchecked.';
}
const VERBAL_REMINDER_CONSENT_VERSION = '2026-11-01.1';
const VERBAL_PROVIDER_CONSENT_VERSION = '2026-11-28.1';
const VERBAL_CLIENT_TEXT_CONSENT_VERSION = '2026-11-28.2';
const consent = ref({ phone: '', purpose: 'reminders', status: 'opted_in', evidence: { source: 'paper_form', reference: '', signatureReference: '', signerVerified: false, disclosure: '', separateMarketingConsent: false } });
const failure = (e) => { error.value = e.response?.data?.error?.message || e.message || 'Could not save'; };
async function load() {
  try {
    const [registrations, pending] = await Promise.all([
      api.get(`/sms-numbers/agency/${props.agencyId}/registrations`),
      api.get(`/sms-numbers/agency/${props.agencyId}/consent-requests`)
    ]);
    rows.value = registrations.data; requests.value = pending.data;
  }
  catch (e) { failure(e); }
}
async function auditIntakes(afterClientId) {
  busy.value = true; error.value = '';
  try { const { data } = await api.get(`/sms-numbers/agency/${props.agencyId}/intake-consent-audit`, { params: { afterClientId } }); intakeAudit.value = data; }
  catch (e) { failure(e); } finally { busy.value = false; }
}
async function useIntakeEvidence(clientId) {
  busy.value = true; error.value = '';
  try {
    const { data } = await api.get(`/sms-numbers/agency/${props.agencyId}/intake-consent-audit/${clientId}/evidence`);
    consent.value = { phone: data.phone, purpose: data.purpose, status: data.status, evidence: data.evidence };
    const date = new Date(data.evidence.collectedAt);
    collectedAt.value = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    intakeEvidenceSelected.value = true;
    notice.value = `Review the reminder choice signed by ${data.signerName}, the number they control, and the selected campaign. Nothing has been activated or sent.`;
  } catch (e) { failure(e); } finally { busy.value = false; }
}
async function requestSignature() {
  busy.value = true; error.value = ''; signingUrl.value = '';
  try {
    const { data } = await api.post(`/sms-numbers/agency/${props.agencyId}/consent-requests`, { numberId: Number(numberId.value), phone: signaturePhone.value, signerRole: signerRole.value });
    signingUrl.value = new URL(data.path, window.location.origin).href;
    await load();
  } catch (e) { failure(e); } finally { busy.value = false; }
}
async function downloadEvidence(id) {
  error.value = '';
  try {
    const { data } = await api.get(`/sms-numbers/agency/${props.agencyId}/consent-requests/${id}/evidence`);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `sms-consent-${id}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) { failure(e); }
}
async function activateSignature(id) {
  busy.value = true; error.value = ''; notice.value = '';
  try {
    await api.post(`/sms-numbers/agency/${props.agencyId}/consent-requests/${id}/review`, { signerVerified: reviewed.value[id] === true });
    notice.value = 'Signed choices activated. Only selected subscriptions receive a confirmation.'; await load();
  } catch (e) { failure(e); } finally { busy.value = false; }
}
async function sendMarketing() {
  busy.value = true; error.value = ''; notice.value = '';
  try {
    await api.post(`/sms-numbers/agency/${props.agencyId}/marketing-send`, { numberId: Number(numberId.value), phone: marketingPhone.value, body: marketingBody.value });
    notice.value = 'Vonage accepted the promotional text. Delivery is confirmed by its receipt.';
    marketingBody.value = '';
  } catch (e) { failure(e); } finally { busy.value = false; }
}
function onCombinedApprovalSaved(review) {
  const ids = new Set(review.numbers.map(line => line.numberId));
  const approval = {
    verbalClientTextConsentApproved: true,
    verbalClientTextConsentVersion: review.version
  };
  for (const row of rows.value) {
    if (row.registration && ids.has(Number(row.numberId))) Object.assign(row.registration, approval);
  }
  if (ids.has(Number(numberId.value))) Object.assign(registration.value, approval);
}
function selectNumber() {
  intakeEvidenceSelected.value = false;
  consent.value.evidence.signerVerified = false;
  registration.value = JSON.parse(JSON.stringify(rows.value.find((r) => r.numberId === Number(numberId.value))?.registration || blankRegistration()));
  if (registration.value.verbalReminderConsentVersion !== VERBAL_REMINDER_CONSENT_VERSION) {
    registration.value.verbalReminderConsentApproved = false;
  }
  if (registration.value.verbalProviderConsentVersion !== VERBAL_PROVIDER_CONSENT_VERSION) {
    registration.value.verbalProviderConsentApproved = false;
  }
  registration.value.startEnrollment ||= { enabled: false, version: '', approvalReference: '', disclosure: '', purposes: [] };
  if (registration.value.verbalClientTextConsentVersion !== VERBAL_CLIENT_TEXT_CONSENT_VERSION) {
    registration.value.verbalClientTextConsentApproved = false;
  }
  notice.value = '';
}
async function saveRegistration() {
  busy.value = true; error.value = ''; notice.value = '';
  try {
    const verbalReminderConsentApproved = registration.value.provider === 'notifyre'
      && registration.value.purposes.includes('reminders') && registration.value.verbalReminderConsentApproved === true;
    const verbalProviderConsentApproved = registration.value.provider === 'notifyre'
      && registration.value.purposes.includes('care') && registration.value.verbalProviderConsentApproved === true;
    const verbalClientTextConsentApproved = supportsClientTextConsent.value && registration.value.verbalClientTextConsentApproved === true;
    await api.put(`/sms-numbers/agency/${props.agencyId}/registrations`, {
      numberId: Number(numberId.value),
      registration: {
        ...registration.value,
        verbalReminderConsentApproved,
        verbalReminderConsentVersion: verbalReminderConsentApproved ? VERBAL_REMINDER_CONSENT_VERSION : null,
        verbalProviderConsentApproved,
        verbalProviderConsentVersion: verbalProviderConsentApproved ? VERBAL_PROVIDER_CONSENT_VERSION : null,
        verbalClientTextConsentApproved,
        verbalClientTextConsentVersion: verbalClientTextConsentApproved ? VERBAL_CLIENT_TEXT_CONSENT_VERSION : null
      }
    });
    await load(); notice.value = registration.value.approved && registration.value.numberLinked ? 'Registration recorded. Recipient consent is still required before delivery.' : 'Registration saved with delivery disabled.';
  } catch (e) { failure(e); } finally { busy.value = false; }
}
async function saveConsent() {
  busy.value = true; error.value = ''; notice.value = '';
  try {
    await api.post(`/sms-numbers/agency/${props.agencyId}/consents`, { ...consent.value, numberId: Number(numberId.value), evidence: { ...consent.value.evidence, collectedAt: collectedAt.value ? new Date(collectedAt.value).toISOString() : null } });
    notice.value = consent.value.status === 'opted_in' ? 'Consent recorded and confirmation sent.' : 'Opt-out recorded.';
  } catch (e) { failure(e); } finally { busy.value = false; }
}
watch(() => props.agencyId, () => { numberId.value = ''; rows.value = []; requests.value = []; signingUrl.value = ''; error.value = ''; notice.value = ''; intakeAudit.value = null; intakeEvidenceSelected.value = false; consent.value = { phone: '', purpose: 'reminders', status: 'opted_in', evidence: { source: 'paper_form', signerVerified: false } }; collectedAt.value = ''; if (props.agencyId) load(); }, { immediate: true });
</script>

<style scoped>
.sms-readiness { padding: 20px; }
.sms-readiness label { display: block; margin: 12px 0; }
.sms-readiness input:not([type=checkbox]), .sms-readiness select, .sms-readiness textarea { display: block; width: 100%; padding: 8px; }
.sms-readiness details { margin-top: 18px; }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
[role=alert] { color: #b91c1c; }
</style>
