<script setup>
import MessageLinkControl from '../messages/MessageLinkControl.vue';
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
import EmailSendReceipt from '../messages/EmailSendReceipt.vue';
import ConversaBrand from '../conversa/ConversaBrand.vue';
import SecureMessageBanner from '../conversa/SecureMessageBanner.vue';
import SecureFamilyAudience from '../session-comments/SecureFamilyAudience.vue';
import { useAuthStore } from '../../store/auth';
import { getActivePinia } from 'pinia';

const messageInput = ref(null);
const auth = getActivePinia() ? useAuthStore() : { user: null };
const sharedAudience = ref(null);
import EmailDeliveryChoice from '../messages/EmailDeliveryChoice.vue';

const props = defineProps({ appointmentId: Number, agencyId: { type: Number, required: true }, clientId: { type: Number, required: true }, clientName: { type: String, default: '' } });
const emit = defineEmits(['close']);
const basePerson = ref(null); const recipient = ref(null); const recipientKey = ref('');
const textRecipientId = ref(null);
const method = ref('secure'); const body = ref(''); const subject = ref(''); const error = ref(''); const status = ref('');
const emailReceipt = ref(null);
const busy = ref(false); const loading = ref(false); const deliveryChoice = ref(null); let request = 0;
const clientKey = computed(() => `client:${props.clientId}@${props.agencyId}`);
const recipients = computed(() => [...new Map([
  ...(basePerson.value ? [{ personKey: clientKey.value, displayName: basePerson.value.displayName, email: basePerson.value.email }] : []),
  ...(basePerson.value?.clientMessaging?.guardians || [])
].filter(p => p.personKey).map(p => [p.personKey, p])).values()]);
const textRecipients = computed(() => basePerson.value?.appointmentText?.recipients || []);
const textRecipient = computed(() => textRecipients.value.find(person => person.id === textRecipientId.value));
const target = computed(() => method.value === 'sms' ? textRecipient.value : recipient.value);
const availableMethods = computed(() => ['secure', 'email', 'sms'].map(id => ({ id, label: { secure: 'Secure message', email: 'Email', sms: 'Text' }[id], ...(id === 'sms' ? basePerson.value : recipient.value)?.methods?.find(m => m.id === id) })));
const activeMethod = computed(() => availableMethods.value.find(m => m.id === method.value));
const address = computed(() => method.value === 'sms' ? textRecipient.value?.phone : recipient.value?.email);
async function loadRecipient(key) {
  const current = ++request; loading.value = true; error.value = ''; recipient.value = null;
  try {
    const { data } = await api.get(`/messages/hub/people/${encodeURIComponent(key)}`, { params: { agencyId: props.agencyId }, skipGlobalLoading: true });
    if (current !== request) return;
    recipient.value = data.person;
    if (!data.person) error.value = 'This recipient is not available to your account.';
  } catch (e) { if (current === request) error.value = e.response?.data?.error?.message || 'Could not load communication options.'; }
  finally { if (current === request) loading.value = false; }
}
async function load() {
  const current = ++request; loading.value = true; basePerson.value = null; recipient.value = null; error.value = ''; status.value = ''; body.value = ''; subject.value = ''; deliveryChoice.value = null; method.value = 'secure';
  try {
    const { data } = await api.get(`/messages/hub/people/${encodeURIComponent(clientKey.value)}`,
      { params: { agencyId: props.agencyId, ...(props.appointmentId ? { appointmentId: props.appointmentId } : {}) }, skipGlobalLoading: true });
    if (current !== request) return;
    basePerson.value = data.person;
    textRecipientId.value = textRecipients.value[0]?.id ?? null;
    const preferred = data.person?.clientMessaging?.defaultTalkingToPersonKey;
    const key = recipients.value.some(p => p.personKey === preferred) ? preferred : clientKey.value;
    recipientKey.value = key;
    if (key !== clientKey.value) await loadRecipient(key);
    else recipient.value = data.person;
  } catch (e) { if (current === request) error.value = e.response?.data?.error?.message || 'Could not load client communications.'; }
  finally { if (current === request) loading.value = false; }
}
async function checkEmailStatus(receipt) {
  const { data } = await api.get(`/communications/conversations/${receipt.conversationId}/messages/${receipt.messageId}/delivery`,
    { skipGlobalLoading: true });
  return data.message;
}
function selectMethod(id) { if (busy.value) return; method.value = id; body.value = ''; subject.value = ''; error.value = ''; status.value = ''; deliveryChoice.value = null; }
async function send(choice = null) {
  if (busy.value || loading.value || !body.value.trim() || !activeMethod.value?.available
      || (method.value === 'sms' && !textRecipient.value)) return;
  const current=request;
  if(method.value==='secure'&&(!await sharedAudience.value?.prepareSend()||current!==request))return;
  busy.value = true; error.value = ''; status.value = ''; emailReceipt.value = null;
  try {
    const { data } = await api.post('/messages/hub/send', {
      agencyId: props.agencyId, personKey: method.value === 'sms' ? clientKey.value : recipientKey.value,
      clientId: props.clientId, ...(props.appointmentId ? { appointmentId: props.appointmentId } : {}), method: method.value, body: body.value.trim(), subject: subject.value.trim(),
      ...(method.value === 'sms' ? { appointmentTextRecipient: {
        recipientId: textRecipient.value.id, phone: textRecipient.value.phone,
        numberId: textRecipient.value.numberId, from: textRecipient.value.from
      } } : {}),
      mode: 'new', newTopic: true, deliveryChoice: choice, ...(method.value==='secure'?{expectedRecipientUserIds:[...(sharedAudience.value?.recipientUserIds||[])],serviceId:sharedAudience.value?.serviceId||undefined}:{})
    }, { skipGlobalLoading: true });
    if (data?.error) throw new Error(data.error.message || 'Message was not sent.');
    if (method.value === 'email' && data.messageId && data.threadRef?.conversationId) {
      emailReceipt.value = { ...data, conversationId: data.threadRef.conversationId };
    } else {
      status.value = data.queued || data.scheduled ? 'Message queued for sending.' : 'Message sent through Conversa.';
    }
    body.value = ''; subject.value = ''; deliveryChoice.value = null;
  } catch (e) {
    if (['FAMILY_SHARED_AUDIENCE_REVIEW_REQUIRED','FAMILY_SHARED_AUDIENCE_CHANGED'].includes(e.response?.data?.error?.code)) await sharedAudience.value?.refreshAfterAudienceChange();
    if (e.response?.data?.error?.code === 'RECIPIENT_AVAILABILITY_CHOICE_REQUIRED') deliveryChoice.value = e.response.data.error.availability;
    else error.value = e.response?.data?.error?.message || e.message || 'Message could not be sent.';
  } finally { busy.value = false; }
}
watch(() => [props.clientId, props.agencyId, props.appointmentId], () => { emailReceipt.value = null; void load(); }, { immediate: true });
</script>
<template>
  <section class="appointment-conversa conversa-surface" aria-label="Message client from appointment">
    <header><ConversaBrand compact /><button type="button" :disabled="busy" @click="emit('close')">Close messages</button></header>
    <p>For {{ clientName }}. Messages use the client’s existing Conversa conversation and communication permissions.</p>
    <p v-if="loading" role="status">Loading communication options…</p>
    <label v-if="recipients.length > 1 && method === 'email'">Recipient
      <select v-model="recipientKey" :disabled="busy || loading" @change="loadRecipient(recipientKey)"><option v-for="person in recipients" :key="person.personKey" :value="person.personKey">{{ person.displayName }}{{ person.email ? ` · ${person.email}` : '' }}</option></select>
    </label>
    <div class="channels" role="group" aria-label="Communication channel"><button v-for="channel in availableMethods" :key="channel.id" type="button" :aria-pressed="method === channel.id" :disabled="busy || loading" @click="selectMethod(channel.id)">{{ channel.label }}</button></div>
    <SecureMessageBanner v-if="method === 'secure'" shared />
    <SecureFamilyAudience v-if="method==='secure' && recipientKey" ref="sharedAudience" required :agency-id="agencyId" :client-id="clientId" :person-key="recipientKey" :me-id="auth.user?.id" :scope-key="`${clientId}:${recipientKey}`" />
    <label v-if="method === 'sms' && textRecipients.length > 1">Text recipient
      <select v-model="textRecipientId" :disabled="busy || loading"><option v-for="person in textRecipients" :key="person.id" :value="person.id">{{ person.name }} · {{ person.phone }}</option></select>
    </label>
    <p v-if="target">{{ method === 'secure' ? 'Shared care conversation' : `To: ${target.displayName || target.name || clientName}${address ? ` · ${address}` : ''}` }}</p>
    <p v-if="method === 'sms' && textRecipient">From {{ textRecipient.from }}</p>
    <p v-if="!loading && !activeMethod?.available" role="status">{{ activeMethod?.reason || 'This channel is not available for this recipient.' }}</p>
    <label v-if="method !== 'sms'">Subject<input v-model="subject" :disabled="busy" maxlength="200" /></label>
    <label>Message<textarea ref="messageInput" v-model="body" :disabled="busy || loading || !activeMethod?.available" rows="5" maxlength="10000" :placeholder="method === 'secure' ? 'Write to all listed eligible recipients…' : 'Write to the selected contact…'" /></label>
    <MessageLinkControl :textarea="messageInput" :disabled="busy || loading || !activeMethod?.available" />
    <p v-if="method === 'sms'" class="hint">Texts follow existing consent and opt-out rules. Use secure messages for private care details.</p>
    <EmailDeliveryChoice :info="deliveryChoice" :busy="busy" @choose="send($event)" @cancel="deliveryChoice = null" />
    <p v-if="error" role="alert">{{ error }}</p><p v-if="status" role="status">{{ status }}</p>
    <template v-if="emailReceipt">
      <p v-if="emailReceipt.fromEmail">From {{ emailReceipt.fromEmail }}<template v-if="emailReceipt.replyTo"> · Replies to {{ emailReceipt.replyTo }}</template></p>
      <EmailSendReceipt :receipt="emailReceipt" :check-status="checkEmailStatus" :busy="busy" :allow-undo="false" />
    </template>
    <button type="button" class="btn btn-primary" :disabled="busy || loading || !body.trim() || !activeMethod?.available || (method === 'secure' && !sharedAudience?.canSend)" @click="send()">{{ busy ? 'Sending…' : 'Send through Conversa' }}</button>
  </section>
</template>
<style scoped>
.appointment-conversa{border:1px solid var(--border,#dbe4ed);border-radius:12px;padding:16px;margin-top:12px;min-width:0;background:var(--bg-card,#fff)}header,.channels{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.channels{justify-content:flex-start;margin:12px 0}button{padding:8px 12px;font:inherit;cursor:pointer;border:1px solid #cbd5e1;border-radius:8px;background:var(--bg-card,#fff);color:inherit}button[aria-pressed=true]{background:#dcfce7;border-color:#15803d}button:disabled{opacity:.6;cursor:default}label{display:grid;gap:6px;margin:12px 0}input,textarea,select{font:inherit;padding:10px;border:1px solid #cbd5e1;border-radius:8px;width:100%;box-sizing:border-box}p{font-size:13px;line-height:1.5}p[role=alert]{color:#b91c1c}.hint{color:#64748b}
</style>
