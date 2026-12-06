<script setup>
import { prepareConversaSubmission } from '../../utils/conversaSubmissionReview.js';
import { smsDeliveryLabel } from '../../utils/smsDeliveryPresentation.js';
import MessageLinkText from '../messages/MessageLinkText.vue';
import MessageLinkControl from '../messages/MessageLinkControl.vue';
import EmailAudioAttachment from '../messages/EmailAudioAttachment.vue';
import EmailSendReceipt from '../messages/EmailSendReceipt.vue';
import EmailDeliveryChoice from '../messages/EmailDeliveryChoice.vue';

const messageInput = ref(null);
const availabilityPrompt = ref(null);
import ConversaIcon from '../../components/conversa/ConversaIcon.vue';
import ConversaBadge from '../../components/conversa/ConversaBadge.vue';
import ConversaSender from '../../components/conversa/ConversaSender.vue';
import { computed, onUnmounted, ref, watch } from 'vue';
import api from '../../services/api';
import { downloadAttachment, encodeEmailFiles } from '../../utils/communicationAttachments';
import ConversationEmailBody from '../messages/ConversationEmailBody.vue';
import ThreadEmailSearch from '../messages/ThreadEmailSearch.vue';
import { emailConversationText } from '../../utils/emailConversationText';
import { rankEmailMessages } from '../../utils/threadEmailSearch';
import TicketAssignmentControl from '../tickets/TicketAssignmentControl.vue';
import { emailReplyRecipients } from '../../utils/messageThreads';
import DirectoryRecipientInput from './DirectoryRecipientInput.vue';
import GroupEmailBadge from './GroupEmailBadge.vue';
import { isTicketedGroup, isGroupEmail, ticketHref } from '../../utils/groupEmailPresentation';

const props = defineProps({
  detail: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  inbox: { type: Object, default: null },
  agencyId: { type: [Number, String], default: null },
  organizationSlug: { type: String, default: '' },
  claimBusy: Boolean,
  canCloseTicket: Boolean,
  clearSentDraft: { type: Function, default: null },
  viewerId: { type: [Number, String], default: null },
  ticketArchiveBusy: Boolean
});

const emit = defineEmits(['reply', 'patch', 'draft', 'spam', 'insight', 'open-sms-tools', 'refresh', 'claim-ticket', 'open-ticket', 'close-and-archive', 'ticket-updated']);

const attachments = ref([]);
const composerMode = ref('reply'); // reply | reply_all | forward | internal
const showCcBcc = ref(false);
const to = ref('');
const cc = ref('');
const bcc = ref('');
const subject = ref('');
const body = ref('');
const sending = ref(false);
const sendError = ref('');
const showSnooze = ref(false);
const showSchedule = ref(false);
const schedulePreset = ref(null);
const undoDelaySeconds = ref(20);
const confirmOpen = ref(false);
const pendingWarnings = ref([]);
const undoBanner = ref(null);
const insight = ref(null);
const insightBusy = ref(false);
const aiBusy = ref(false);
const trustBusy = ref(false);
let undoTimer = null;
let initializingDraft = false;

const conv = computed(() => props.detail?.conversation || null);
const ticketManaged = computed(() => conv.value?.channel === 'email'
  && conv.value?.ticket_relationship !== 'related_followup'
  && (conv.value?.support_ticket_id || isTicketedGroup(conv.value)));
const linkedTicket = computed(() => props.detail?.context?.linkedTo?.ticket || {});
const claimedBy = computed(() => conv.value?.ticket_claimed_by_user_id || linkedTicket.value.claimed_by_user_id || null);
const ticketUrl = computed(() => ticketHref(conv.value?.support_ticket_id || linkedTicket.value.id, props.agencyId || conv.value?.agency_id, props.organizationSlug));
const olderMessages = ref([]);
const olderCursor = ref(null);
const loadingOlder = ref(false);
const messages = computed(() => [...olderMessages.value, ...(props.detail?.messages || [])]);
const newestFirst = computed(() => conv.value?.channel === 'email');
const messageScroller = ref(null);
const threadQuery = ref('');
function messageTime(message) {
  return Date.parse(message.sent_at || message.scheduled_send_at || message.created_at) || 0;
}
const displayedMessages = computed(() => newestFirst.value
  ? [...messages.value].sort((a, b) => messageTime(b) - messageTime(a) || Number(b.id) - Number(a.id))
  : messages.value);
const emailSearchIndex = computed(() => displayedMessages.value.filter(message => !message.is_internal_note).map(message => ({
  message,
  header: [message.subject || conv.value?.subject, fromLabel(message), message.from?.email,
    ...[...(message.to || []), ...(message.cc || [])].map(address => address.email || address),
    ...(message.attachments || []).map(file => file.filename)].filter(Boolean).join(' '),
  body: emailConversationText(message)
})));
const visibleMessages = computed(() => newestFirst.value && threadQuery.value.trim()
  ? rankEmailMessages(emailSearchIndex.value, threadQuery.value)
  : displayedMessages.value);
watch(() => conv.value?.id, () => { threadQuery.value = ''; });
watch([() => conv.value?.id, threadQuery], () => {
  if (messageScroller.value) messageScroller.value.scrollTop = 0;
}, { flush: 'post' });
watch(() => props.detail?.conversation?.id, () => { olderMessages.value = []; olderCursor.value = null; attachments.value = []; });
const canLoadOlder = computed(() => olderCursor.value !== false && !isTelephony.value && (olderMessages.value.length || (props.detail?.messages?.length || 0) >= 200));
async function loadOlder() {
  const id = conv.value?.id;
  const beforeId = olderCursor.value || Math.min(...messages.value.map((m) => Number(m.id)));
  loadingOlder.value = true;
  try {
    const { data } = await api.get(`/communications/conversations/${id}/messages`, { params: { beforeId }, skipGlobalLoading: true });
    if (conv.value?.id !== id) return;
    olderMessages.value = [...data.messages, ...olderMessages.value];
    olderCursor.value = data.nextBeforeId || false;
  } catch (e) { sendError.value = 'Could not load older messages'; }
  finally { loadingOlder.value = false; }
}
async function downloadMessageAttachment(attachment) {
  try { await downloadAttachment(`/communications/conversations/${conv.value.id}/attachments/${attachment.id}`, attachment.filename); }
  catch (e) { sendError.value = 'Could not download attachment'; }
}
async function selectAttachments(event) {
  try { attachments.value = await encodeEmailFiles(event.target.files || []); }
  catch (e) { sendError.value = e.message; }
}
const isSms = computed(() => String(conv.value?.channel || '') === 'sms');
const isCallLike = computed(() => ['call', 'voicemail'].includes(String(conv.value?.channel || '')));
const isTelephony = computed(() => isSms.value || isCallLike.value);
const primaryEmail = computed(() => {
  const primary = props.detail?.context?.participants?.find((p) => p.is_primary)
    || props.detail?.context?.participants?.[0];
  return String(primary?.email || '').trim().toLowerCase() || null;
});

async function markKnown() {
  if (!conv.value?.id) return;
  trustBusy.value = true;
  try {
    await api.post(
      `/communications/conversations/${conv.value.id}/resolve-unknown`,
      { mode: 'known_only' },
      {
        params: { agencyId: props.agencyId },
        skipGlobalLoading: true
      }
    );
    emit('refresh');
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not mark known';
  } finally {
    trustBusy.value = false;
  }
}

async function addContact() {
  if (!primaryEmail.value || !props.agencyId) return;
  // Prefer Hub resolve flow when available; fall back to display-name prompt for Center
  const name = window.prompt('Display name for this contact (optional):', '') || null;
  trustBusy.value = true;
  try {
    await api.post(
      `/communications/conversations/${conv.value.id}/resolve-unknown`,
      {
        mode: 'new_contact',
        fullName: name,
        email: primaryEmail.value
      },
      {
        params: { agencyId: props.agencyId },
        skipGlobalLoading: true
      }
    );
    emit('refresh');
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not add contact';
  } finally {
    trustBusy.value = false;
  }
}

async function blockSender() {
  if (!primaryEmail.value || !props.agencyId) return;
  const reason = window.prompt('Block reason (required):', '');
  if (!reason || !String(reason).trim()) return;
  trustBusy.value = true;
  try {
    await api.post('/communications/contacts/block', {
      agencyId: props.agencyId,
      email: primaryEmail.value,
      reason: String(reason).trim(),
      conversationId: conv.value?.id || null
    }, { skipGlobalLoading: true });
    emit('refresh');
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not block sender';
  } finally {
    trustBusy.value = false;
  }
}

function smsDeepLinkIds() {
  const ext = String(conv.value?.external_thread_id || '');
  const clientMatch = ext.match(/^sms:client:(\d+)$/);
  const contactMatch = ext.match(/^sms:contact:(\d+)$/);
  const linkedClient = props.detail?.context?.linkedTo?.client?.id;
  return {
    clientId: clientMatch ? Number(clientMatch[1]) : linkedClient || null,
    contactId: contactMatch ? Number(contactMatch[1]) : null
  };
}

watch(
  () => props.detail?.conversation?.id,
  () => {
    availabilityPrompt.value = null;
    sendError.value = '';
    composerMode.value = isCallLike.value ? 'internal' : 'reply';
    showCcBcc.value = false;
    confirmOpen.value = false;
    showSchedule.value = false;
    schedulePreset.value = null;
    if (undoBanner.value?.conversationId !== conv.value?.id) clearUndoBanner();
    insight.value = props.detail?.conversation?.ai_summary
      ? {
          summary: props.detail.conversation.ai_summary,
          suggestedAction: props.detail.conversation.ai_suggested_action,
          cached: true
        }
      : null;
    initializingDraft = true;
    body.value = props.detail?.conversation?.draft_body || '';
    initializingDraft = false;
    subject.value = props.detail?.conversation?.subject || '';
    const primary = props.detail?.context?.participants?.find((p) => p.is_primary)
      || props.detail?.context?.participants?.[0];
    const recipients = emailReplyRecipients(messages.value, { inboxEmail: conv.value?.inbox_from_email, fallbackEmail: primary?.email });
    to.value = recipients.to.join(', ');
    cc.value = '';
    bcc.value = '';
  },
  { immediate: true }
);

watch(body, (v) => { if (!initializingDraft && !ticketManaged.value) emit('draft', v, conv.value?.id); }, { flush: 'sync' });
onUnmounted(() => clearUndoBanner());

function clearUndoBanner() {
  undoBanner.value = null;
  if (undoTimer) {
    clearTimeout(undoTimer);
    undoTimer = null;
  }
}


function formatWhen(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function fromLabel(msg) {
  if (msg.is_internal_note) {
    const n = [msg.author_first_name, msg.author_last_name].filter(Boolean).join(' ');
    return n ? `${n} (internal note)` : 'Internal note';
  }
  if (msg.send_status === 'scheduled') return 'Scheduled send';
  return msg.from?.name || msg.from?.email || (msg.direction === 'outbound' ? (props.inbox?.from_email || 'You') : 'Sender');
}

async function send({ skipConfirm = false, deliveryChoice = null } = {}) {
  if (ticketManaged.value) return;
  if (sending.value) return;
  if (!conv.value || sending.value) return;
  const conversationId = conv.value.id;
  const viewer = props.viewerId;
  sending.value = true;
  sendError.value = '';
  let submission=null,submitted=false;
  try {
    if (composerMode.value !== 'internal' && !isSms.value && !skipConfirm) {
      const { data: pre } = await api.post(
        '/communications/send-preflight',
        {
          agencyId: props.agencyId,
          inboxId: conv.value.inbox_id,
          to: to.value,
          cc: cc.value,
          bcc: bcc.value,
          subject: subject.value,
          text: body.value,
          fromEmail: props.inbox?.from_email || conv.value.inbox_from_email
        },
        { skipGlobalLoading: true }
      );
      if (pre?.warnings?.length) {
        pendingWarnings.value = pre.warnings;
        confirmOpen.value = true;
        sending.value = false;
        return;
      }
    }
    if (conv.value?.id !== conversationId) return;
    const payload = {
      mode: composerMode.value,
      isInternalNote: composerMode.value === 'internal',
      text: body.value,
      attachments: attachments.value,
      deliveryChoice,
      undoDelaySeconds: undoDelaySeconds.value,
      to: to.value,
      cc: cc.value,
      bcc: bcc.value,
      subject: subject.value,
      setStatus: composerMode.value === 'internal' ? undefined : 'waiting_on_them'
    };
    if (schedulePreset.value) payload.schedulePreset = schedulePreset.value;
    const request=isSms.value ? { ...payload, supportInbox: true } : payload;
    if(composerMode.value!=='internal')submission=await prepareConversaSubmission({actorId:props.viewerId,scope:`unified:${conversationId}`,payload:request},api);
    const currentDraft = () => props.viewerId === viewer && conv.value?.id === conversationId && body.value === payload.text;
    if (!currentDraft()) return;
    if(submission?.closeWithoutSending){
      await props.clearSentDraft(conversationId);
      if(currentDraft()){body.value='';attachments.value=[];submission.complete();}
      emit('refresh');return;
    }
    const { data } = await api.post(`/communications/conversations/${conversationId}/reply`, submission?.payload || request);
    submitted=!!submission;
    if (!currentDraft()) { emit('refresh'); return; }
    if (submission && !data?.refreshRequired && props.clearSentDraft) {
      try {
        await props.clearSentDraft(conversationId);
        if (currentDraft()) submission.complete();
      } catch {
        sendError.value = 'Submission recorded. Check the saved draft before sending again.';
        emit('reply', data);
        return;
      }
    }
    if (!currentDraft()) { emit('refresh'); return; }
    body.value = '';
    attachments.value = [];
    confirmOpen.value = false;
    schedulePreset.value = null;
    showSchedule.value = false;
    if (!isSms.value && composerMode.value !== 'internal' && data?.messageId) {
      undoBanner.value = { ...data, conversationId: data.conversation?.id || conversationId };
    }
    emit('reply', data);
  } catch (e) {
    const submissionError=submission?.failure(e);
    if (e?.response?.data?.error?.code === 'RECIPIENT_AVAILABILITY_CHOICE_REQUIRED') { confirmOpen.value=false; availabilityPrompt.value=e.response.data.error.availability; return; }
    sendError.value = submitted ? 'Submission recorded. Refresh to see its status.' : submissionError || e?.response?.data?.error?.message || e?.message || 'Send failed';
  } finally {
    sending.value = false;
  }
}

async function checkSendStatus(receipt) {
  const {data}=await api.get(`/communications/conversations/${receipt.conversationId}/messages/${receipt.messageId}/delivery`, {skipGlobalLoading:true});
  return data.message;
}
async function undoSend() {
  if (!conv.value || !undoBanner.value?.messageId || sending.value) return;
  sending.value=true;
  try {
    const { data } = await api.post(
      `/communications/conversations/${undoBanner.value.conversationId || conv.value.id}/messages/${undoBanner.value.messageId}/undo`,
      {},
      { skipGlobalLoading: true }
    );
    body.value = data.body || '';
    if(data.attachments) attachments.value = data.attachments;
    if(data.subject) subject.value = data.subject;
    clearUndoBanner();
    emit('reply', data);
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Undo failed';
  } finally { sending.value=false; }
}

function setMode(mode) {
  if (isCallLike.value && mode !== 'internal') return;
  composerMode.value = mode;
  const recipients = emailReplyRecipients(messages.value, { mode, inboxEmail: conv.value?.inbox_from_email, fallbackEmail: primaryEmail.value });
  to.value = recipients.to.join(', ');
  cc.value = recipients.cc.join(', ');
  bcc.value = '';
  if (mode === 'reply_all' || mode === 'forward') showCcBcc.value = true;
}

function openSmsTools() {
  emit('open-sms-tools', smsDeepLinkIds());
}

async function printThread() {
  if (!conv.value) return;
  const { data } = await api.get(`/communications/conversations/${conv.value.id}/export`, {
    params: { format: 'html' },
    responseType: 'text',
    skipGlobalLoading: true
  });
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(data);
  w.document.close();
}

async function downloadThread() {
  if (!conv.value) return;
  const { data } = await api.get(`/communications/conversations/${conv.value.id}/export`, {
    params: { format: 'txt' },
    responseType: 'text',
    skipGlobalLoading: true
  });
  const blob = new Blob([data], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `conversation-${conv.value.id}.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function markSpam() {
  if (!conv.value) return;
  if (!window.confirm('Mark as spam and block this sender?')) return;
  try {
    await api.post(`/communications/conversations/${conv.value.id}/spam`, { blockSender: true });
    emit('spam');
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not mark spam';
  }
}

function pickSchedule(preset) {
  schedulePreset.value = preset;
  showSchedule.value = false;
}

async function runAiDraft() {
  if (!conv.value || isTelephony.value) return;
  aiBusy.value = true;
  sendError.value = '';
  try {
    const { data } = await api.post(
      `/communications/conversations/${conv.value.id}/ai/draft`,
      { instruction: body.value.trim() || undefined },
      { skipGlobalLoading: true }
    );
    if (data?.draft) {
      body.value = data.draft;
      if (composerMode.value === 'internal') composerMode.value = 'reply';
    }
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'AI draft unavailable';
  } finally {
    aiBusy.value = false;
  }
}

async function runInsight({ force = false } = {}) {
  if (!conv.value) return;
  insightBusy.value = true;
  sendError.value = '';
  try {
    const { data } = await api.post(
      `/communications/conversations/${conv.value.id}/ai/insight`,
      { force },
      { skipGlobalLoading: true }
    );
    insight.value = data;
    emit('insight', data);
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'AI summary unavailable';
  } finally {
    insightBusy.value = false;
  }
}

function applySuggestedStatus() {
  if (!insight.value?.suggestedStatus) return;
  emit('patch', { status: insight.value.suggestedStatus });
}
watch([to, cc, bcc, body, subject], () => { availabilityPrompt.value = null; });
</script>

<template>
  <main class="uc-thread">
    <div v-if="loading" class="uc-thread-empty">Loading conversation…</div>
    <div v-else-if="!conv" class="uc-thread-empty">
      <h3>Select a conversation</h3>
      <p>Pick a thread from the list, or compose a new message.</p>
    </div>
    <template v-else>
      <header class="uc-thread-head">
        <div>
          <h3>
            {{ conv.subject || '(no subject)' }}
            <ConversaBadge :type="conv.channel" />
            <GroupEmailBadge v-if="isGroupEmail(conv)" :mailbox="conv" />
          </h3>
          <p class="uc-meta">
            <template v-if="conv.inbox_from_email || conv.inbox_display_name">
              Inbox: {{ conv.inbox_from_email || conv.inbox_display_name }}
            </template>
            <template v-else>Agency channel</template>
            <template v-if="conv.owner_first_name">
              · Owner: {{ conv.owner_first_name }} {{ conv.owner_last_name }}
            </template>
          </p>
        </div>
        <div class="uc-thread-actions">
          <ThreadEmailSearch v-if="newestFirst" :key="conv.id" v-model:query="threadQuery" :match-count="visibleMessages.length" />
          <button v-if="!ticketManaged" type="button" class="uc-btn ghost" title="Star" @click="emit('patch', { starred: !conv.starred })">
            {{ conv.starred ? '★' : '☆' }}
          </button>
          <button type="button" class="uc-btn ghost" @click="emit('patch', { markUnread: true })">Mark unread</button>
          <button v-if="!ticketManaged" type="button" class="uc-btn ghost" @click="emit('patch', { archive: true })">Archive</button>
          <template v-if="conv.is_unknown_sender || conv.sender_trust === 'unknown'">
            <button type="button" class="uc-btn ghost" :disabled="trustBusy" @click="markKnown">Mark known</button>
            <button type="button" class="uc-btn primary" :disabled="trustBusy" @click="addContact">
              Mark known &amp; add contact
            </button>
          </template>
          <button
            v-if="primaryEmail"
            type="button"
            class="uc-btn ghost danger"
            :disabled="trustBusy"
            @click="blockSender"
          >
            Block
          </button>
          <button type="button" class="uc-btn ghost" @click="printThread">Print</button>
          <button type="button" class="uc-btn ghost" @click="downloadThread">Download</button>
          <button v-if="!isTelephony && !ticketManaged" type="button" class="uc-btn ghost danger" @click="markSpam">Spam</button>
          <div v-if="!ticketManaged" class="uc-snooze-wrap">
            <button type="button" class="uc-btn ghost" @click="showSnooze = !showSnooze">Snooze</button>
            <div v-if="showSnooze" class="uc-snooze-menu">
              <button type="button" @click="emit('patch', { snoozePreset: '1h' }); showSnooze = false">1 hour</button>
              <button type="button" @click="emit('patch', { snoozePreset: 'later_today' }); showSnooze = false">Later today</button>
              <button type="button" @click="emit('patch', { snoozePreset: 'tomorrow' }); showSnooze = false">Tomorrow</button>
              <button type="button" @click="emit('patch', { snoozePreset: 'next_week' }); showSnooze = false">Next week</button>
              <button type="button" @click="emit('patch', { clearSnooze: true }); showSnooze = false">Clear snooze</button>
            </div>
          </div>
        </div>
      </header>

      <div v-if="ticketManaged" class="uc-ticket-summary">
        <a v-if="conv.support_ticket_id" class="uc-btn primary" :href="ticketUrl" @click.prevent="emit('open-ticket', conv.support_ticket_id)">Open ticket #{{ conv.support_ticket_id }}</a>
        <span v-if="conv.ticket_replied">Replied · waiting for a response</span>
        <span v-else-if="claimedBy">Claimed{{ conv.owner_first_name ? ` by ${conv.owner_first_name} ${conv.owner_last_name || ''}` : '' }}</span>
        <span v-else>Available to claim · reading does not take ownership</span>
        <span v-if="conv.ticket_status">{{ conv.ticket_status.replace(/_/g, ' ') }}</span>
        <button v-if="conv.can_claim_ticket && !claimedBy" type="button" class="uc-btn ghost" :disabled="claimBusy" @click="emit('claim-ticket')">{{ claimBusy ? 'Claiming…' : 'Claim ticket' }}</button>
        <TicketAssignmentControl
          v-if="canCloseTicket && conv.support_ticket_id && !conv.archived_at && conv.ticket_status !== 'closed'"
          :ticket-id="conv.support_ticket_id"
          :agency-id="conv.agency_id || agencyId"
          :owner-id="claimedBy"
          :owner-name="[conv.owner_first_name, conv.owner_last_name].filter(Boolean).join(' ')"
          :viewer-id="viewerId"
          @updated="emit('ticket-updated')"
          @refresh="emit('ticket-updated')"
        />
        <button
          v-if="canCloseTicket && (conv.is_ticketed_group || isTicketedGroup(conv)) && conv.support_ticket_id && !conv.archived_at"
          type="button"
          class="uc-btn ghost uc-close-archive"
          :disabled="ticketArchiveBusy"
          @click="emit('close-and-archive')"
        >Close &amp; archive</button>
      </div>

      <EmailSendReceipt v-if="undoBanner" :receipt="undoBanner" :check-status="checkSendStatus" :busy="sending" @undo="undoSend" @status="emit('refresh')" />

      <div v-if="insight?.summary" class="uc-insight">
        <div class="uc-insight-top">
          <strong>Thread summary</strong>
          <button type="button" class="uc-btn ghost" :disabled="insightBusy" @click="runInsight({ force: true })">
            {{ insightBusy ? 'Refreshing…' : 'Refresh' }}
          </button>
        </div>
        <p>{{ insight.summary }}</p>
        <p v-if="insight.suggestedAction" class="uc-insight-action">
          Next: {{ insight.suggestedAction }}
          <button
            v-if="insight.suggestedStatus && !ticketManaged"
            type="button"
            class="uc-btn ghost"
            @click="applySuggestedStatus"
          >
            Set status → {{ insight.suggestedStatus.replace(/_/g, ' ') }}
          </button>
        </p>
      </div>
      <div v-else class="uc-insight empty">
        <button type="button" class="uc-btn ghost" :disabled="insightBusy" @click="runInsight()">
          {{ insightBusy ? 'Summarizing…' : 'Summarize thread' }}
        </button>
      </div>

      <div ref="messageScroller" class="uc-messages">
        <button v-if="canLoadOlder && !newestFirst" class="btn btn-secondary" :disabled="loadingOlder" @click="loadOlder">{{ loadingOlder ? 'Loading…' : 'Load older messages' }}</button>
        <article
          v-for="msg in visibleMessages"
          :key="msg.id"
          class="uc-msg"
          :class="{
            internal: msg.is_internal_note,
            outbound: msg.direction === 'outbound',
            scheduled: msg.send_status === 'scheduled'
          }"
        >
          <div class="uc-msg-head">
            <ConversaIcon :type="msg.is_internal_note ? 'internal' : (msg.channel || conv.channel)" :size="16" />
            <ConversaSender :name="fromLabel(msg)" :address="msg.from?.email || ''" :organization="msg.sending_organization || msg.from?.organization || null" :logo="msg.from?.logo_url || ''" />
            <time>{{ formatWhen(msg.sent_at || msg.scheduled_send_at || msg.created_at) }}</time>
            <span v-if="msg.is_internal_note" class="uc-tag">Internal</span>
            <span v-else-if="msg.is_auto_reply" class="uc-tag auto">Auto-reply</span>
            <span v-else-if="msg.direction === 'outbound' && (msg.channel || conv.channel) === 'sms'" class="uc-tag">{{ smsDeliveryLabel(msg.send_status) }}</span>
            <span v-else-if="msg.send_status === 'failed'" class="uc-tag">Delivery failed — verify before resending</span>
            <span v-else-if="msg.send_status === 'sending'" class="uc-tag">Sending…</span>
            <span v-else-if="msg.send_status === 'scheduled'" class="uc-tag sched">Scheduled</span>
            <span v-else-if="msg.direction === 'inbound'" class="uc-tag ext">External</span>
          </div>
          <p v-if="!msg.is_internal_note && msg.to?.length" class="uc-meta">To: {{ msg.to.map((a) => a.email || a).join(', ') }}<template v-if="msg.cc?.length"> · CC: {{ msg.cc.map((a) => a.email || a).join(', ') }}</template></p>
          <ConversationEmailBody v-if="conv.channel === 'email' && !msg.is_internal_note" class="uc-msg-body" :message="msg" />
          <div v-else class="uc-msg-body pre"><MessageLinkText :text="msg.body_text" /></div>
          <EmailAudioAttachment v-for="file in msg.attachments || []" :key="`audio-${file.id}`" :file="file" :conversation-id="conv?.id" />
          <ul v-if="msg.attachments?.length" class="uc-atts">
            <li v-for="a in msg.attachments" :key="a.id"><button class="btn btn-link" @click="downloadMessageAttachment(a)"><ConversaIcon type="attachment" :size="14" /> {{ a.filename }}</button></li>
          </ul>
        </article>
        <button v-if="canLoadOlder && newestFirst" class="btn btn-secondary" :disabled="loadingOlder" @click="loadOlder">{{ loadingOlder ? 'Loading…' : 'Load older messages' }}</button>
      </div>

      <footer v-if="!ticketManaged" class="uc-composer">
        <p v-if="isCallLike" class="uc-channel-hint">
          Call/voicemail threads are read-only here. Add an internal note, or open Calls for recordings and dial-back.
        </p>
        <p v-else-if="isSms" class="uc-channel-hint">
          SMS replies send through your assigned care number (same rules as the clinical SMS inbox: number, opt-in, A2P).
        </p>
        <div class="uc-composer-tabs">
          <template v-if="!isTelephony">
            <button type="button" :class="{ on: composerMode === 'reply' }" @click="setMode('reply')">Reply</button>
            <button type="button" :class="{ on: composerMode === 'reply_all' }" @click="setMode('reply_all')">Reply all</button>
            <button type="button" :class="{ on: composerMode === 'forward' }" @click="setMode('forward')">Forward</button>
          </template>
          <template v-else-if="isSms">
            <button type="button" :class="{ on: composerMode === 'reply' }" @click="setMode('reply')">SMS reply</button>
            <button type="button" class="linkish" @click="openSmsTools">Full SMS tools</button>
          </template>
          <button type="button" :class="{ on: composerMode === 'internal' }" @click="setMode('internal')">Internal note</button>
          <button v-if="!isTelephony" type="button" class="linkish" @click="showCcBcc = !showCcBcc">CC / BCC</button>
          <button
            v-if="!isTelephony && !isSms"
            type="button"
            class="linkish ai"
            :disabled="aiBusy"
            @click="runAiDraft"
          >
            {{ aiBusy ? 'Drafting…' : 'AI assist' }}
          </button>
        </div>

        <div v-if="composerMode !== 'internal' && !isTelephony" class="uc-addr">
          <label>To <DirectoryRecipientInput v-model="to" :agency-id="agencyId" /></label>
          <template v-if="showCcBcc || composerMode === 'reply_all' || composerMode === 'forward'">
            <label>CC <DirectoryRecipientInput v-model="cc" :agency-id="agencyId" /></label>
            <label>BCC <DirectoryRecipientInput v-model="bcc" :agency-id="agencyId" /></label>
          </template>
          <label v-if="composerMode === 'forward'">Subject <input v-model="subject" type="text" /></label>
        </div>

        <textarea ref="messageInput"
          v-model="body"
          class="uc-body-input"
          :placeholder="composerMode === 'internal' ? 'Internal note (not sent externally)…' : (isSms ? 'Text message…' : 'Write your reply…')"
          rows="5"
        />
        <MessageLinkControl :textarea="messageInput" :disabled="sending" />

        <label v-if="!isTelephony && composerMode !== 'internal'">Attachments <input type="file" multiple @change="selectAttachments" /></label>
        <p v-if="attachments.length">{{ attachments.map((a) => a.filename).join(', ') }} <button type="button" @click="attachments = []">Remove attachments</button></p>
        <EmailDeliveryChoice :info="availabilityPrompt" :busy="sending" @choose="send({skipConfirm:true,deliveryChoice:$event})" @cancel="availabilityPrompt=null" />
        <div v-if="sendError" class="uc-send-err">{{ sendError }}</div>
        <div v-if="confirmOpen" class="uc-confirm-inline">
          <strong>Review before sending</strong>
          <ul>
            <li v-for="(w, i) in pendingWarnings" :key="i">{{ w.message }}</li>
          </ul>
          <div class="uc-composer-bar">
            <button type="button" class="uc-btn ghost" @click="confirmOpen = false">Go back</button>
            <button type="button" class="uc-btn primary" :disabled="sending" @click="send({ skipConfirm: true })">
              Send anyway
            </button>
          </div>
        </div>

        <div class="uc-composer-bar">
          <button type="button" class="uc-btn primary" :disabled="sending || !body.trim()" @click="send()">
            {{ sending ? 'Sending…' : (composerMode === 'internal' ? 'Add note' : (isSms ? 'Send SMS' : (schedulePreset ? 'Schedule send' : 'Send'))) }}
          </button>
          <label v-if="!isTelephony && composerMode !== 'internal'">Send delay
            <select v-model.number="undoDelaySeconds"><option :value="20">20 seconds</option><option :value="30">30 seconds</option><option :value="60">1 minute</option><option :value="120">2 minutes</option><option :value="300">5 minutes</option><option :value="600">10 minutes</option></select>
          </label>
          <div v-if="!isTelephony && composerMode !== 'internal'" class="uc-snooze-wrap">
            <button type="button" class="uc-btn ghost" @click="showSchedule = !showSchedule">
              {{ schedulePreset ? `Later: ${schedulePreset}` : 'Send later' }}
            </button>
            <div v-if="showSchedule" class="uc-snooze-menu">
              <button type="button" @click="pickSchedule(null)">Send with undo delay</button>
              <button type="button" @click="pickSchedule('in_1_hour')">In 1 hour</button>
              <button type="button" @click="pickSchedule('tomorrow_9am')">Tomorrow 9am</button>
              <button type="button" @click="pickSchedule('monday_9am')">Next Monday 9am</button>
            </div>
          </div>
          <button type="button" class="uc-btn ghost" @click="emit('patch', { status: 'follow_up', snoozePreset: 'tomorrow' })">
            Follow up
          </button>
          <button type="button" class="uc-btn ghost" @click="emit('patch', { status: 'waiting_on_them' })">
            Waiting on them
          </button>
          <span v-if="inbox?.from_email && !isTelephony" class="uc-from-hint">Sending as {{ inbox.from_email }}</span>
        </div>
      </footer>
    </template>
  </main>
</template>

<style scoped>
.uc-ticket-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 16px; background: var(--conversa-wash); border-bottom: 1px solid var(--conversa-border); font-size: 0.82rem; }
.uc-close-archive { margin-inline-start: auto; }
.uc-thread {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--conversa-surface);
}
.uc-thread-empty {
  margin: auto;
  text-align: center;
  color: var(--conversa-muted);
  padding: 40px 20px;
}
.uc-thread-empty h3 { color: var(--conversa-ink); margin: 0 0 6px; }
.uc-thread-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--conversa-border);
}
.uc-thread-head h3 {
  margin: 0;
  font-size: 1.05rem;
  color: var(--conversa-ink);
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.uc-channel-pill {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: capitalize;
  background: var(--conversa-border);
  color: var(--conversa-muted);
  padding: 2px 8px;
  border-radius: 999px;
}
.uc-meta { margin: 4px 0 0; font-size: 0.8rem; color: var(--conversa-muted); }
.uc-thread-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-start; }
.uc-btn.danger { color: var(--app-text-red, #b91c1c); }
.uc-undo {
  background: var(--conversa-blue);
  color: var(--conversa-surface);
  padding: 8px 14px;
  font-size: 0.85rem;
  font-weight: 600;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.uc-undo button {
  border: 1px solid rgba(255,255,255,0.7);
  background: transparent;
  color: var(--conversa-surface);
  border-radius: 6px;
  padding: 4px 10px;
  font-weight: 700;
  cursor: pointer;
}
.uc-insight {
  margin: 0;
  padding: 10px 16px;
  background: var(--conversa-blue-soft);
  border-bottom: 1px solid var(--conversa-border);
  font-size: 0.85rem;
  color: var(--conversa-blue);
}
.uc-insight.empty {
  background: var(--conversa-wash);
  border-bottom: 1px solid var(--conversa-border);
}
.uc-insight-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.uc-insight p { margin: 4px 0 0; }
.uc-insight-action {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-weight: 600;
}
.uc-composer-tabs .linkish.ai { color: var(--conversa-blue); font-weight: 700; }
.uc-channel-hint {
  margin: 0 0 8px;
  font-size: 0.8rem;
  color: var(--conversa-muted);
}
.uc-msg.scheduled { border-left: 3px solid #f59e0b; }
.uc-tag.sched { background: var(--app-tint-amber, #fef3c7); color: var(--app-text-red, #92400e); }
.uc-msg-body.pre { white-space: pre-wrap; }
.uc-snooze-wrap { position: relative; }
.uc-snooze-menu {
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 5;
  background: var(--conversa-surface);
  border: 1px solid var(--conversa-border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  min-width: 140px;
  padding: 4px;
}
.uc-snooze-menu button {
  display: block;
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  padding: 8px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
}
.uc-snooze-menu button:hover { background: var(--conversa-wash); }

.uc-messages {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.uc-msg {
  border: 1px solid var(--conversa-border);
  border-radius: 12px;
  padding: 12px 14px;
  background: var(--conversa-surface);
}
.uc-msg.internal { background: var(--conversa-gold-soft); border-color: var(--conversa-border); }
.uc-msg.outbound { background: var(--conversa-wash); }
.uc-msg-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
  font-size: 0.85rem;
}
.uc-msg-head time { color: var(--conversa-muted); margin-left: auto; font-size: 0.75rem; }
.uc-tag {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--app-tint-amber, #fef3c7);
  color: var(--app-text-red, #92400e);
}
.uc-tag.ext { background: var(--app-tint-red, #ffedd5); color: var(--app-text-red, #9a3412); }
.uc-msg-body {
  font-size: 0.92rem;
  line-height: 1.5;
  white-space: pre-wrap;
  color: var(--conversa-ink);
}
.uc-atts { margin: 8px 0 0; padding: 0; list-style: none; font-size: 0.8rem; color: var(--conversa-muted); }

.uc-composer {
  border-top: 1px solid var(--conversa-border);
  padding: 12px 14px 14px;
  background: var(--conversa-wash);
}
.uc-composer-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 8px;
}
.uc-composer-tabs button {
  border: none;
  background: transparent;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--conversa-muted);
  cursor: pointer;
}
.uc-composer-tabs button.on { background: var(--conversa-blue-soft); color: var(--conversa-blue); }
.uc-composer-tabs .linkish { font-weight: 500; text-decoration: underline; }
.uc-addr {
  display: grid;
  gap: 6px;
  margin-bottom: 8px;
}
.uc-addr label {
  display: grid;
  grid-template-columns: 56px 1fr;
  gap: 8px;
  align-items: center;
  font-size: 0.8rem;
  color: var(--conversa-muted);
}
.uc-addr input {
  border: 1px solid var(--conversa-border);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 0.85rem;
}
.uc-body-input {
  width: 100%;
  border: 1px solid var(--conversa-border);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 0.92rem;
  font-family: inherit;
  resize: vertical;
  min-height: 100px;
  box-sizing: border-box;
}
.uc-composer-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 10px;
}
.uc-from-hint { margin-left: auto; font-size: 0.75rem; color: var(--conversa-muted); }
.uc-send-err { color: var(--app-text-red, #b91c1c); font-size: 0.85rem; margin-top: 6px; }
.uc-confirm-inline {
  margin-top: 8px;
  padding: 10px 12px;
  background: var(--app-surface-muted, #fffbeb);
  border: 1px solid var(--app-line, #fde68a);
  border-radius: 10px;
  font-size: 0.85rem;
}
.uc-confirm-inline ul { margin: 6px 0 0; padding-left: 18px; }
.uc-btn {
  border: 1px solid var(--conversa-border);
  background: var(--conversa-surface);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  color: var(--conversa-ink);
}
.uc-btn.primary {
  background: var(--conversa-blue);
  border-color: var(--conversa-blue);
  color: var(--conversa-surface);
}
.uc-btn.primary:disabled { opacity: 0.55; cursor: not-allowed; }
.uc-btn.ghost { background: transparent; }
.uc-btn:hover { border-color: var(--conversa-blue); }
</style>
