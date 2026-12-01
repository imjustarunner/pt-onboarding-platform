<template>
  <section class="reference-workspace" aria-label="Plotline reference workspace" :aria-busy="loading">
    <header class="reference-brand">
      <div><img class="plotline-logo" src="/assets/plotline/website/brand/logos/plotline-primary-transparent.webp" alt="Plotline by PlotTwistCo" /><p>A People Operations Platform</p></div>
      <div class="company-identity"><img v-if="companyLogo" :src="companyLogo" alt="" /><div><strong>{{ company?.name || 'People Operations' }}</strong><span>Confidential hiring workspace</span></div></div>
    </header>
    <div class="reference-heading"><div><p class="eyebrow">THE PEOPLE BEHIND THE WORK</p><h2>References{{ candidateName ? ` for ${candidateName}` : '' }}</h2><p>Professional perspectives, brought together for a thoughtful hiring decision.</p></div><button type="button" class="secondary" :disabled="loading || busy" @click="load">Refresh references</button></div>
    <p class="privacy-note">Staff with hiring permission only. Applicants see completion status and method only; answers, ratings and contact notes stay private.</p>
    <p v-if="error" role="alert" class="notice error">{{ error }}</p><p v-if="message" role="status" class="notice success">{{ message }}</p>
    <p v-if="loading" role="status" class="loading">Loading reference records…</p>
    <template v-else-if="!loadFailed">
      <div class="reference-summary" aria-label="Reference progress"><div><strong>{{ directory.length }}</strong><span>References</span></div><div><strong>{{ completedCount }}</strong><span>Completed</span></div><div><strong>{{ awaitingCount }}</strong><span>Awaiting response</span></div></div>
      <div v-if="consent" class="notice reference-consent" :class="consent.allowed ? 'authorized' : 'attention'" :role="consent.allowed ? 'status' : 'note'"><strong>{{ consent.allowed ? 'Reference authorization recorded' : completedCount ? 'Authorization needed for new invitations' : 'Authorization needs attention' }}</strong><p>{{ consent.message }}</p><p v-if="!consent.allowed && completedCount">Completed references remain available for pre-hire review. Authorization is needed before sending new requests.</p><p v-if="!consent.allowed && requests.length">Previously saved requests and answers remain available below. New requests require confirmed authorization.</p></div>
      <div v-if="directory.length" class="reference-layout">
        <nav class="reference-tabs" aria-label="References"><button v-for="entry in directory" :key="entry.key" type="button" :aria-pressed="selected === entry.key" :disabled="busy" @click="selectReference(entry.key)"><span>{{ entry.name || `Reference ${entry.index + 1}` }}</span><small>{{ statusLabel(entry) }}</small><small v-if="entry.historyOnly">Saved history</small></button></nav>
        <article v-if="person" class="reference-card">
          <header class="contact-heading"><div><p class="eyebrow">PROFESSIONAL REFERENCE</p><h3>{{ person.name || `Reference ${selected + 1}` }}</h3><p class="contact-details"><a v-if="person.email" :href="`mailto:${person.email}`">{{ person.email }}</a><span v-if="person.phone || person.phone_number">{{ person.phone || person.phone_number }}</span></p></div><span class="status-badge" :class="{ complete: completed }">{{ statusLabel(person) }}</span></header>
          <p v-if="person.historyOnly" class="notice attention">This reference is preserved from saved request or contact history. It is available for review; restore the applicant’s current contact details and confirm authorization before any new outreach.</p>
          <p v-if="phoneCompletion" class="completion-method">Completed by phone with People Operations</p>
          <section v-for="request in requestsForReference.filter(r => r.responses_json && !r.declined)" :key="request.id" :id="`reference-${userId}-request-${request.id}`" tabindex="-1" class="answer-panel">
            <div class="panel-heading"><div><p class="eyebrow">CONFIDENTIAL RESPONSE</p><h4>Online answers</h4></div><span>{{ time(request.completed_at) }}</span></div>
            <p v-if="request.reference_name || request.reference_email" class="response-identity">Submitted for {{ request.reference_name || request.reference_email }}<span v-if="request.reference_name && request.reference_email"> · {{ request.reference_email }}</span></p>
            <ReferenceAnswers :answers="request.responses_json" :questionnaire="request.questionnaire || questionnaire" />
          </section>
          <p v-if="latest?.declined" class="notice">This person was unable to provide a reference. Their request history is retained below.</p>
          <section v-if="!person.historyOnly" class="outreach-panel" aria-label="Reference outreach">
            <h4>{{ completed ? 'Reference collected' : 'Request a perspective' }}</h4>
            <p v-if="completed">The saved response is available for review. No additional invitation is needed.</p>
            <template v-else>
              <p v-if="latest">Deadline: {{ time(latest.token_expires_at) }} · Sent: {{ time(latest.sent_at) }}</p>
              <p v-else>Review the questions, make any adjustments, then send when you are ready. Invitations are never sent just by opening this page.</p>
              <label v-if="!latest || latest.status !== 'sent'">Reference deadline (end of day, UTC)<input v-model="deadline" type="date" :min="new Date().toISOString().slice(0,10)" /></label>
              <button type="button" :disabled="busy || !questionnaire || !person.email || latest?.declined" @click="prepare">{{ latest?.status === 'sent' ? 'Email reference link again' : 'Email online reference link' }}</button>
            </template>
            <section v-if="preparing && prepared" class="reference-prepare" aria-label="Prepare reference request">
              <h4>Review questions for {{ person.name }}</h4>
              <p>The applicant supplied this contact during their application. Send when you are ready to request a reference.</p>
              <p v-if="latest?.status === 'sent'">This reminder uses the questions already sent to this reference.</p>
              <fieldset :disabled="busy || latest?.status === 'sent'">
                <legend>Rating and written questions</legend>
                <div v-for="trait in prepared.traits" :key="trait.key" class="question-editor">
                  <label>Rating title<input v-model="trait.label" required maxlength="120" /></label>
                  <label>Question<textarea v-model="trait.question" required maxlength="1000" rows="2" /></label>
                  <label>Helpful example<input v-model="trait.example" maxlength="1000" /></label>
                </div>
                <div v-for="(question, index) in prepared.questions" :key="question.key" class="question-editor">
                  <label>Written question<textarea v-model="question.label" maxlength="1000" rows="2" /></label>
                  <label class="check-label"><input v-model="question.required" type="checkbox" /> Required</label>
                  <button type="button" class="secondary" @click="prepared.questions.splice(index, 1)">Remove question</button>
                </div>
                <button type="button" class="secondary" :disabled="prepared.questions.length >= 10" @click="addQuestion">Add written question</button>
              </fieldset>
              <p>The form also asks how long they have known the applicant, professional strengths, development areas and rehire preference.</p>
              <p v-if="consent?.allowed !== true" class="notice attention">Confirm the applicant’s reference authorization before sending.</p>
              <div class="actions"><button type="button" :disabled="busy || consent?.allowed !== true" @click="send">{{ busy ? 'Sending…' : 'Send reference request' }}</button><button type="button" class="secondary" :disabled="busy" @click="preparing = false">Cancel</button></div>
            </section>
          </section>
          <details v-if="!person.historyOnly" class="contact-editor"><summary>Add a contact note or phone reference</summary>
            <form @submit.prevent="save">
              <div class="field-pair"><label>Contact method<select v-model="draft.method"><option value="phone">Phone</option><option value="email">Email</option><option value="note">Internal note</option></select></label><label>Outcome<select v-model="draft.outcome"><option value="note">Note</option><option value="no_answer">No answer</option><option value="voicemail">Left voicemail</option><option value="follow_up">Follow-up needed</option><option v-if="draft.method === 'phone'" value="completed">Completed by phone</option></select></label></div>
              <label>Contact notes<textarea v-model="draft.note" rows="3" maxlength="8000" :required="!draft.useQuestionnaire" placeholder="Record the call, date/time if different, and any follow-up." /></label>
              <label v-if="draft.method === 'phone' && draft.outcome === 'completed'" class="check-label"><input v-model="draft.useQuestionnaire" type="checkbox" /> Record the same questions used online</label>
              <ReferenceQuestionnaire v-if="draft.method === 'phone' && draft.outcome === 'completed' && draft.useQuestionnaire && questionnaire" v-model="answers" :questionnaire="questionnaire" :candidate-name="candidateName" />
              <p v-if="draft.outcome === 'completed'">The applicant will be notified that this reference was completed by phone. Notes and answers remain private.</p>
              <button :disabled="busy">{{ busy ? 'Saving…' : 'Save contact log' }}</button>
            </form>
          </details>
          <section v-if="contactsForReference.length" aria-label="Contact history"><h4>Contact history</h4><article v-for="contact in contactsForReference" :key="contact.id" :id="`reference-${userId}-contact-${contact.id}`" tabindex="-1" class="contact-entry"><strong>{{ contact.outcome === 'completed' ? 'Completed by phone' : contact.outcome?.replaceAll('_', ' ') }}</strong><p>{{ contact.contact_method }} · {{ time(contact.created_at) }} · {{ contact.author_name }}</p><p class="note">{{ contact.note }}</p><ReferenceAnswers v-if="contact.responses_json" :answers="contact.responses_json" :questionnaire="contact.questionnaire || questionnaire" /></article></section>
          <details class="request-history"><summary>Email and request history</summary><article v-for="request in requestsForReference" :key="request.id"><p>#{{ request.id }} · {{ request.status }} · Sent {{ time(request.sent_at) }} · Deadline {{ time(request.token_expires_at) }} · Completed {{ time(request.completed_at) }}</p><p>Email open detected: {{ time(request.email_opened_at) }} · Link opened: {{ time(request.link_opened_at) }}<br />48-hour reminder: {{ time(request.reminder_48h_sent_at) }} · Final reminder: {{ time(request.reminder_24h_sent_at) }}</p></article><small>Email opens are best-effort: mail clients may block images or load them automatically.</small><article v-for="event in eventsForReference" :key="event.id"><p>{{ time(event.created_at) }} · {{ event.metadata?.kind?.replaceAll('_', ' ') }} · {{ event.metadata?.outcome }}</p><p v-if="event.metadata?.error">{{ event.metadata.error }}</p><details v-if="event.metadata?.textBody"><summary>{{ event.metadata.subject || 'Email text' }}</summary><pre>{{ event.metadata.textBody }}</pre></details></article></details>
        </article>
      </div>
      <div v-else class="reference-empty"><h3>No reference contacts yet</h3><p>No application contacts or saved reference history are available for this applicant.</p></div>
    </template>
    <footer class="reference-footer"><img src="/assets/plotline/website/brand/logos/plotline-primary-transparent.webp" alt="Plotline" /><span>A People Operations Platform · by PlotTwistCo</span></footer>
  </section>
</template>
<script setup>
import { ref, reactive, computed, watch, nextTick } from 'vue';
import api from '../../services/api';
import { toUploadsUrl } from '../../utils/uploadsUrl';
import { hiringReferenceDirectory } from '../../utils/hiringReferenceDirectory';
import ReferenceQuestionnaire from './ReferenceQuestionnaire.vue';
import ReferenceAnswers from './ReferenceAnswers.vue';
const props = defineProps({ userId: [Number, String], agencyId: [Number, String], company: Object, candidateName: String, references: { type: Array, default: () => [] }, initialReferenceIndex: [Number, String], referenceRequestId: [Number, String], referenceContactId: [Number, String] });
const companyLogo = computed(() => toUploadsUrl(props.company?.logo_url || props.company?.logo_path || ''));
const loadFailed = ref(false);
const selected = ref(''), loading = ref(false), busy = ref(false), error = ref(''), message = ref('');
const requests = ref([]), contacts = ref([]), events = ref([]), questionnaire = ref(null), consent = ref(null);
const directory = computed(() => hiringReferenceDirectory(props.references, requests.value, contacts.value));
const draft = reactive({ method: 'phone', outcome: 'note', note: '', useQuestionnaire: false });
const answers = ref({}), preparing = ref(false), prepared = ref(null);
let loadGeneration = 0;
function defaultDeadline() { const date = new Date(); for (let days = 5; days > 0;) { date.setUTCDate(date.getUTCDate() + 1); if (![0,6].includes(date.getUTCDay())) days--; } return date.toISOString().slice(0,10); }
const deadline = ref(defaultDeadline());
const person = computed(() => directory.value.find(entry => entry.key === selected.value));
const requestsForReference = computed(() => [...(person.value?.requests || [])].sort((a,b) => b.id - a.id));
const contactsForReference = computed(() => person.value?.contacts || []);
const eventsForReference = computed(() => events.value.filter(r => Number(r.metadata?.referenceIndex) === person.value?.index));
const latest = computed(() => requestsForReference.value[0]);
const phoneCompletion = computed(() => contactsForReference.value.some(r => r.outcome === 'completed'));
const completed = computed(() => phoneCompletion.value || requestsForReference.value.some(r => r.status === 'completed' && !r.declined));
function isComplete(entry) { return entry.requests.some(r => r.status === 'completed' && !r.declined) || entry.contacts.some(r => r.outcome === 'completed'); }
const completedCount = computed(() => directory.value.filter(isComplete).length);
const awaitingCount = computed(() => directory.value.filter(entry => !isComplete(entry) && entry.requests.some(r => r.status === 'sent')).length);
function statusLabel(entry) {
  if (!entry) return 'Not yet requested';
  if (isComplete(entry)) return 'Completed';
  const request = [...entry.requests].sort((a,b) => b.id - a.id)[0];
  if (request?.declined) return 'Unable to provide a reference';
  return ({ sent: 'Awaiting response', send_failed: 'Send failed', expired: 'Expired', cancelled: 'Cancelled' })[request?.status] || 'Not yet requested';
}
const time = value => {
  if (!value) return '—';
  const raw = typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:/.test(value) ? value.replace(' ', 'T') + 'Z' : value;
  return new Date(raw).toLocaleString(undefined, { timeZoneName: 'short' });
};
const options = () => ({ params: { agencyId: props.agencyId } });
function selectReference(key) { selected.value = key; reset(); }
function reset() { preparing.value = false; prepared.value = null; deadline.value = defaultDeadline(); Object.assign(draft, { method:'phone', outcome:'note', note:'', useQuestionnaire:false }); answers.value = { referenceName: person.value?.name || '', relationshipType:'', relationshipOther:'', wouldHire:'', traits:{}, hireReason:'', additionalComments:'' }; }
watch(() => draft.method, value => { if (value !== 'phone' && draft.outcome === 'completed') draft.outcome = 'note'; });
async function load() {
  const generation = ++loadGeneration;
  loading.value = true; loadFailed.value = false; error.value = '';
  requests.value = []; contacts.value = []; events.value = []; questionnaire.value = null; consent.value = null;
  try {
    const base = `/hiring/candidates/${props.userId}`;
    const config = options();
    const [r, w, e] = await Promise.all([api.get(`${base}/reference-requests`, config), api.get(`${base}/reference-workspace`, config), api.get(`${base}/reference-activity`, config)]);
    if (generation !== loadGeneration) return;
    requests.value = r.data; contacts.value = w.data.contacts; questionnaire.value = w.data.questionnaire; events.value = e.data; consent.value = w.data.consent || null;
    const targetRequest = requests.value.find(row => Number(row.id) === Number(props.referenceRequestId));
    const targetContact = contacts.value.find(row => Number(row.id) === Number(props.referenceContactId));
    const target = targetRequest || targetContact;
    const index = Number(target?.reference_index ?? props.initialReferenceIndex);
    const targetEntry = target && directory.value.find(entry => (targetRequest ? entry.requests : entry.contacts).some(row => Number(row.id) === Number(target.id)));
    const indexedEntry = directory.value.find(entry => entry.index === index);
    if (targetEntry || indexedEntry) selected.value = (targetEntry || indexedEntry).key;
    else if (!person.value) selected.value = directory.value[0]?.key || '';
    reset();
    await nextTick();
    if (generation !== loadGeneration) return;
    const element = document.getElementById(target ? `reference-${props.userId}-${targetRequest ? 'request' : 'contact'}-${target.id}` : '');
    element?.scrollIntoView?.({ block: 'nearest' }); element?.focus?.();
  } catch(e) { if (generation === loadGeneration) { loadFailed.value = true; error.value = e.response?.data?.error?.message || 'Could not load references. Please refresh to retry.'; } }
  finally { if (generation === loadGeneration) loading.value = false; }
}
function prepare() { if (person.value?.historyOnly || !questionnaire.value) return; prepared.value = JSON.parse(JSON.stringify(latest.value?.questionnaire || questionnaire.value)); prepared.value.questions ||= []; preparing.value = true; }
function addQuestion() { prepared.value.questions.push({ key: `question_${Date.now()}_${prepared.value.questions.length}`, label: '', required: false }); }
async function send() {
  if (busy.value || !person.value || person.value.historyOnly || consent.value?.allowed !== true || completed.value) return;
  const generation = loadGeneration;
  busy.value = true; error.value = ''; message.value = '';
  try { const { data } = await api.post(`/hiring/candidates/${props.userId}/reference-requests/send`, { referenceIndex: person.value.index, onlyIfNotSent: false, deadline: latest.value?.status === 'sent' ? null : deadline.value, questionnaire: prepared.value }, options()); if (generation !== loadGeneration) return; preparing.value = false; await load(); if (generation + 1 === loadGeneration) message.value = data.sent?.length ? 'Reference email sent.' : 'This reference was already completed.'; }
  catch(e) { if (generation === loadGeneration) error.value = e.response?.data?.error?.message || 'Could not send the reference email.'; }
  finally { busy.value = false; }
}
async function save() {
  if (busy.value || !person.value || person.value.historyOnly) return;
  const generation = loadGeneration;
  busy.value = true; error.value = ''; message.value = '';
  try { await api.post(`/hiring/candidates/${props.userId}/reference-contacts`, { referenceIndex: person.value.index, ...draft, responses: draft.method === 'phone' && draft.outcome === 'completed' && draft.useQuestionnaire ? answers.value : null }, options()); if (generation !== loadGeneration) return; reset(); await load(); if (generation + 1 === loadGeneration) message.value = 'Contact saved.'; }
  catch(e) { if (generation === loadGeneration) error.value = e.response?.data?.error?.message || 'Could not save the contact log.'; }
  finally { busy.value = false; }
}
watch(() => [props.userId, props.agencyId, props.referenceRequestId, props.referenceContactId, props.initialReferenceIndex], async () => { selected.value = ''; message.value = ''; reset(); await load(); }, { immediate:true });
</script>
<style scoped>
.reference-workspace { --ink:#173e34; --muted:#51675e; --line:#dce5df; color:var(--ink); background:#f5f7f4; border:1px solid var(--line); border-radius:20px; overflow:hidden; font-size:1rem; line-height:1.55; }
.reference-brand { display:flex; align-items:center; justify-content:space-between; gap:24px; padding:24px 30px; background:white; border-bottom:1px solid var(--line); }
.plotline-logo { width:150px; height:auto; display:block; }
.reference-brand p { margin:6px 0 0; font-size:.875rem; color:var(--muted); }
.company-identity { display:flex; align-items:center; gap:12px; text-align:right; }.company-identity img { width:48px; height:48px; object-fit:contain; }.company-identity strong,.company-identity span { display:block; }.company-identity span { font-size:.875rem; color:var(--muted); }
.reference-heading { display:flex; align-items:center; justify-content:space-between; gap:24px; padding:28px 30px 12px; }.reference-heading h2 { font-size:1.75rem; line-height:1.25; margin:8px 0; color:var(--ink); }.reference-heading p { margin:4px 0; color:var(--muted); }.eyebrow { font-size:.875rem; letter-spacing:.12em; font-weight:700; color:#915c42; margin:0; }
.privacy-note { margin:0 30px 22px; color:var(--muted); font-size:.875rem; max-width:850px; }.reference-summary { display:grid; grid-template-columns:repeat(3,1fr); gap:14px; padding:0 30px 22px; }.reference-summary>div { display:flex; gap:12px; align-items:center; background:white; padding:16px 20px; border:1px solid var(--line); border-radius:12px; }.reference-summary strong { font-size:1.6rem; }.reference-summary span { color:var(--muted); font-size:.875rem; }
.notice { padding:16px 20px; border:1px solid var(--line); border-radius:12px; background:#edf3ef; }.reference-workspace>.notice { margin:0 30px 22px; }.notice p { margin:6px 0 0; }.attention { background:#fff4e5; border-color:#ead4b8; color:#674521; }.error { background:#fff0ee; border-color:#efc4bf; color:#9a2b22; }.success,.authorized { background:#eaf3ed; border-color:#c2d8c9; }
.reference-layout { display:grid; grid-template-columns:minmax(180px,240px) minmax(0,1fr); gap:22px; align-items:start; padding:0 30px 30px; }.reference-tabs { display:flex; flex-direction:column; gap:10px; }.reference-workspace .reference-tabs button { text-align:left; background:white; color:var(--ink); padding:16px; }.reference-tabs span,.reference-tabs small { display:block; }.reference-tabs span { font-weight:700; }.reference-tabs small { font-size:.875rem; margin-top:5px; }.reference-tabs button[aria-pressed=true] { background:var(--ink); color:white; border-color:var(--ink); }
.reference-card { min-width:0; padding:26px; background:white; border:1px solid var(--line); border-radius:16px; }.contact-heading { display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:space-between; gap:12px; padding-bottom:20px; border-bottom:1px solid var(--line); }.contact-heading h3 { font-size:1.5rem; margin:6px 0; }.contact-details { display:flex; flex-wrap:wrap; gap:6px 16px; margin:0; overflow-wrap:anywhere; }.contact-details a { color:var(--ink); }.status-badge { padding:6px 12px; font-size:.875rem; font-weight:700; border-radius:20px; background:#f1f3f1; }.status-badge.complete { background:#e6f2e8; color:#225236; }.completion-method { color:var(--muted); }
.answer-panel { border:1px solid var(--line); border-top:3px solid #c98e6f; padding:22px; margin:24px 0; border-radius:12px; }.panel-heading { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; }.panel-heading span,.response-identity { color:var(--muted); font-size:.875rem; }.reference-workspace h4 { font-size:1.1rem; margin:0 0 12px; color:var(--ink); }.panel-heading h4 { margin:4px 0 8px; }
.outreach-panel { margin:24px 0; }.reference-prepare { margin:20px 0; padding:20px; background:#f5f7f4; border:1px solid var(--line); border-radius:12px; } fieldset { min-width:0; border:1px solid var(--line); border-radius:10px; padding:16px; }.question-editor { border-bottom:1px solid var(--line); padding-bottom:16px; margin-bottom:16px; }.reference-workspace label { display:block; margin:16px 0; font-weight:600; font-size:.95rem; }.reference-workspace input:not([type=checkbox]),.reference-workspace select,.reference-workspace textarea { display:block; width:100%; box-sizing:border-box; padding:12px; border:1px solid #aabdb1; border-radius:9px; font:inherit; color:var(--ink); background:white; margin-top:6px; }.reference-workspace input[type=date] { max-width:240px; }.reference-workspace .check-label { display:flex; align-items:center; gap:10px; }.field-pair { display:grid; grid-template-columns:1fr 1fr; gap:18px; }
.reference-workspace button { padding:11px 17px; border:1px solid var(--ink); border-radius:9px; background:var(--ink); color:white; font:inherit; cursor:pointer; min-height:44px; }.reference-workspace button.secondary { color:var(--ink); background:white; border-color:#b2c5ba; }.reference-workspace button:disabled { opacity:.55; cursor:default; }.reference-workspace :focus-visible { outline:3px solid #bd805d; outline-offset:3px; }.actions { display:flex; flex-wrap:wrap; gap:10px; }.reference-workspace summary { font-weight:600; padding:16px 0; cursor:pointer; }.contact-editor,.request-history { border-top:1px solid var(--line); margin-top:20px; }.contact-entry { padding:20px; background:#f5f7f4; border-radius:12px; margin:14px 0; }.contact-entry p { margin:6px 0; }.request-history article { border-top:1px solid var(--line); padding:8px 0; }.note,pre { white-space:pre-wrap; overflow-wrap:anywhere; }.reference-workspace small { font-size:.875rem; }.loading,.reference-empty { padding:26px 30px; }.reference-footer { padding:20px 30px; display:flex; flex-wrap:wrap; align-items:center; gap:16px; border-top:1px solid var(--line); color:var(--muted); font-size:.875rem; background:white; }.reference-footer img { width:95px; height:auto; }
@media(max-width:850px) { .reference-layout { grid-template-columns:1fr; }.reference-tabs { flex-direction:row; flex-wrap:wrap; }.reference-workspace .reference-tabs button { flex:1 1 160px; }.reference-summary>div { flex-direction:column; gap:2px; text-align:center; } }
@media(max-width:580px) { .reference-brand,.reference-heading { align-items:flex-start; flex-direction:column; padding:20px; }.company-identity { text-align:left; }.reference-heading h2 { font-size:1.5rem; }.privacy-note { margin:0 20px 20px; }.reference-summary { padding:0 20px 20px; gap:8px; }.reference-summary>div { padding:10px; }.reference-workspace>.notice { margin:0 20px 20px; }.reference-layout { padding:0 14px 20px; gap:16px; }.reference-card { padding:18px; }.answer-panel { padding:16px; }.field-pair { grid-template-columns:1fr; gap:0; }.reference-footer { padding:20px; } }
</style>
