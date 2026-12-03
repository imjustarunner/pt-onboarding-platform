<template>
  <main class="email-composer conversa-surface" :class="{ 'inline-composer': inline }">
    <header v-if="!docked || record?.state === 'editing'" class="composer-toolbar">
      <div v-if="!docked" class="composer-heading"><ConversaBrand compact /><h1>{{ title }}</h1></div>
      <div class="composer-actions">
        <button v-if="record?.state === 'editing'" class="send" :form="sendFormId" type="submit"
          :disabled="busy || loading || recipientBlocked || (isCaseloadEmail && !record.audience?.count)">
          {{ busy ? 'Working…' : `Send · ${draft.undoDelaySeconds}s Undo` }}
        </button>
        <button v-if="!docked" type="button" :disabled="busy || loading" @click="saveAndClose">Save &amp; close ×</button>
      </div>
    </header>
    <p v-if="error" role="alert" class="error">{{ error }} <button v-if="status==='Draft not saved'" type="button" :disabled="busy" @click="retrySave">Retry saving</button></p>
    <p v-if="loading" role="status">Opening draft…</p>
    <form v-else-if="!record && caseloadAgencies?.length" @submit.prevent="openDraft">
      <label>Organization
        <select v-model="caseloadAgencyId" required>
          <option :value="null" disabled>Choose an organization</option>
          <option v-for="agency in caseloadAgencies" :key="agency.id" :value="agency.id" :disabled="!agency.count">
            {{ agency.name }} · {{ agency.count }} assigned {{ agency.count === 1 ? 'client' : 'clients' }}
          </option>
        </select>
      </label>
      <button class="send" type="submit" :disabled="!caseloadAgencyId">Continue</button>
    </form>
    <p v-else-if="!record && caseloadAgencies" role="status">No clients are assigned to you.</p>
    <button v-else-if="!record" type="button" @click="openDraft">Try opening draft again</button>
    <template v-else-if="record">
      <p class="status" role="status">{{ status }}<span v-if="senderPreview?.fromEmail"> · From {{ senderPreview.fromEmail }} · Replies to {{ senderPreview.replyTo }}</span></p>
      <p v-if="senderPreviewUnavailable" role="status">Sender details are temporarily unavailable. Your draft can still be saved; sending will recheck the mailbox.</p>
      <template v-if="record.state === 'editing'">
        <form :id="sendFormId" @submit.prevent="send"><fieldset :disabled="busy">
          <section v-if="isCaseloadEmail && record.audience" class="caseload-audience" aria-label="Recipients">
            <strong>{{ record.audience.agencyName || 'My clients' }}</strong>
            <p>{{ record.audience.count }} {{ record.audience.count === 1 ? 'address' : 'addresses' }} will receive a separate Bcc copy.</p>
            <p v-if="record.audience.missing">{{ record.audience.missing }} assigned {{ record.audience.missing === 1 ? 'client has' : 'clients have' }} no eligible client or guardian email address.</p>
          </section>
          <template v-else>
          <div class="to-row"><EmailRecipientField :agency-id="qv ? null : record.agency_id" v-model="draft.to" label="To" required /><button v-if="!draft.cc && !draft.bcc" type="button" :aria-expanded="showCopyFields" @click="showCopyFields=!showCopyFields">Cc / Bcc</button></div>
          <div v-show="showCopyFields || draft.cc || draft.bcc" class="recipients"><EmailRecipientField :agency-id="qv ? null : record.agency_id" v-model="draft.cc" label="Cc" /><EmailRecipientField :agency-id="qv ? null : record.agency_id" v-model="draft.bcc" label="Bcc" /></div>
          <details v-if="schoolGroups.length" class="school-recipients">
            <summary>Affiliated school groups</summary>
            <button v-for="school in schoolGroups" :key="school.id" type="button" @click="addSchoolGroup(school)">{{ school.name }}</button>
          </details>
          <EmailRecipientCheck :recipients="{to:draft.to,cc:draft.cc,bcc:draft.bcc}" :check="checkRecipients" @blocked="recipientBlocked=$event" @replace="replaceRecipient" />
          </template>
          <label>Subject<input v-model="draft.subject" maxlength="998" :required="isCaseloadEmail" /></label>
          <details v-if="replyHistory.length" class="reply-history" open>
            <summary>Message you’re replying to</summary>
            <div class="reply-history-scroll">
              <article v-for="message in replyHistory" :key="message.id">
                <header><strong>{{ message.sender }}</strong><time :datetime="message.timestamp">{{ message.time }}</time></header>
                <p>{{ message.text }}</p>
              </article>
            </div>
          </details>
          <p v-else-if="replyHistoryFailed" role="status">Original messages could not be loaded. <button type="button" @click="loadReplyHistory(record.conversation_id)">Try again</button></p>
          <label>Your message<textarea ref="bodyInput" v-model="draft.text" :required="isCaseloadEmail" placeholder="Write your message…" rows="12" /></label>
          <MessageLinkControl :textarea="bodyInput" :disabled="busy" />
          <label v-if="!isCaseloadEmail" class="files">Attach files<input type="file" multiple @change="attach" /></label>
          <ul v-if="draft.attachments.length"><li v-for="(a,i) in draft.attachments" :key="i">{{ a.filename }} <button type="button" @click="draft.attachments.splice(i,1)">Remove</button></li></ul>
          <div v-if="confirmAttachment" ref="attachmentReview" tabindex="-1" class="attachment-warning" role="alert">
            <p>Your message mentions an attachment, but no file is attached.</p>
            <button type="button" @click="send({confirmMissingAttachment:true})">Send without an attachment</button>
            <button type="button" @click="confirmAttachment=false">Keep editing</button>
          </div>
          <section v-if="filingChoices.length" ref="filingReview" tabindex="-1" class="attachment-warning" aria-label="Client records for this email">
            <p>Which client or clients is this conversation about? Select every child discussed.</p>
            <label v-for="client in filingChoices" :key="client.id" class="filing-client"><input type="checkbox" v-model="draft.clientIds" :value="client.id" /> <span>{{ client.name }}</span></label>
            <button v-if="filingChoices.length > 1" type="button" @click="draft.clientIds=filingChoices.map(c=>c.id)">Select all listed children</button>
            <button v-if="filingRequired" type="button" :disabled="!draft.clientIds?.length" @click="send({confirmMissingAttachment:true})">Continue sending</button>
            <button v-if="filingRequired" type="button" @click="deferFiling">Send and flag for filing review</button>
          </section>
          <div v-show="availabilityPrompt" ref="deliveryReview" tabindex="-1">
            <EmailDeliveryChoice :info="availabilityPrompt" :busy="busy" @choose="send({confirmMissingAttachment:true,deliveryChoice:$event})" @cancel="availabilityPrompt=null" />
          </div>
          <label>Send delay<select v-model.number="draft.undoDelaySeconds"><option v-if="![5,10,20,30,60,120,300,600].includes(draft.undoDelaySeconds)" :value="draft.undoDelaySeconds">{{ draft.undoDelaySeconds }} seconds</option><option :value="5">5 seconds</option><option :value="10">10 seconds</option><option :value="20">20 seconds</option><option :value="30">30 seconds</option><option :value="60">1 minute</option><option :value="120">2 minutes</option><option :value="300">5 minutes</option><option :value="600">10 minutes</option></select></label>
          <p>You can undo during the {{ draft.undoDelaySeconds }}-second delay. If delivery is scheduled for later, you can cancel until sending begins.</p>
          <footer><button :disabled="busy" type="button" @click="discard">Discard draft</button></footer>
          <details v-if="draft.quotedHtml || draft.quotedText"><summary>Full email history and formatting</summary><div v-if="draft.quotedHtml" class="quoted-email" v-html="readableEmailHtml({body_html:draft.quotedHtml},{collapseQuotes:false})" /><pre v-else v-html="readableEmailHtml({body_text:draft.quotedText})" /></details>
        </fieldset></form>
      </template>
      <div v-else-if="record.state === 'sending'">
        <p role="status">Awaiting confirmation for draft {{ record.id }}.</p>
        <button type="button" :disabled="busy" @click="checkSubmission">Check submission status</button>
      </div>
      <div v-else>
        <EmailSendReceipt v-if="sendResult" :receipt="sendResult" :check-status="fetchDelivery" :busy="busy" @undo="undo" @status="onDeliveryStatus" />
        <button v-if="sendResult?.cancelled && record.state!=='editing'" type="button" :disabled="busy" @click="undo">Restore cancelled email as draft</button>
        <button type="button" @click="closeWindow">Close</button>
      </div>
    </template>
  </main>
</template>
<script setup>
import MessageLinkControl from '../components/messages/MessageLinkControl.vue';
import EmailSendReceipt from '../components/messages/EmailSendReceipt.vue';
import ConversaBrand from '../components/conversa/ConversaBrand.vue';
import EmailRecipientField from '../components/messages/EmailRecipientField.vue';
import EmailRecipientCheck from '../components/messages/EmailRecipientCheck.vue';
import EmailDeliveryChoice from '../components/messages/EmailDeliveryChoice.vue';
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from 'axios';
import api, { messagingRequestOptions } from '../services/messagingApi';
import { emailReplyRecipients } from '../utils/messageThreads';
import { emailPreviewText, quoteEmailHistory, quoteEmailHistoryHtml } from '../utils/emailReading';
import { readableEmailHtml } from '../utils/emailPresentation';
import { encodeEmailFiles } from '../utils/communicationAttachments';
const props=defineProps({composeContext:{type:Object,default:null},inline:Boolean,docked:Boolean});
const emit=defineEmits(['close','composer-state']);
const recipientBlocked = ref(false);
const schoolGroups = ref([]);
function addSchoolGroup(school) {
  const addresses = String(draft.value.to || '').split(/[,;\s]+/).filter(Boolean);
  if (!addresses.some(email => email.toLowerCase() === school.email)) draft.value.to = [...addresses, school.email].join(', ');
}
const replyHistory = ref([]), replyHistoryFailed = ref(false);
let historyRequest = 0;

function showReplyHistory(messages = []) {
  const history = messages.filter(message => !message.is_internal_note &&
    (!message.send_status || ['received', 'sent'].includes(message.send_status)));
  const latestInbound = history.findLast(message => message.direction === 'inbound');
  if (latestInbound) history.splice(history.indexOf(latestInbound), 1);
  replyHistory.value = [latestInbound, ...history.reverse()].filter(Boolean).map(message => {
    const rawTime = String(message.sent_at || message.created_at || '');
    const timestamp = rawTime && !/(Z|[+-]\d{2}:\d{2})$/i.test(rawTime) ? rawTime.replace(' ', 'T') + 'Z' : rawTime;
    const date = new Date(timestamp);
    return { id: message.id, sender: message.from?.name || message.from?.email || 'Sender', timestamp,
      time: Number.isFinite(+date) ? date.toLocaleString() : '', text: emailPreviewText(message.body_text || message.body_html) || 'Open the full email history to view this message.' };
  });
}

async function loadReplyHistory(id) {
  const sequence = ++historyRequest;
  replyHistoryFailed.value = false;
  try {
    const {data} = await request('get', `/conversations/${id}?markRead=0`);
    if (sequence === historyRequest) showReplyHistory(data.messages);
  } catch {
    if (sequence === historyRequest) replyHistoryFailed.value = true;
  }
}
async function checkRecipients(recipients) {
  const {data} = await request('post',`/drafts/${record.value.id}/recipients/check`,recipients);
  return data;
}
function replaceRecipient({field,address,replacement}) {
  if (!['to','cc','bcc'].includes(field)) return;
  draft.value[field] = String(draft.value[field] || '').split(/[,;\s]+/).filter(Boolean)
    .map(value => value.toLowerCase() === address.toLowerCase() ? replacement : value).join(', ');
}
const route=useRoute(); const router=useRouter(); const context=props.composeContext || route.query; const qv=props.composeContext ? !!context.quickView : route.meta.publicQuickView === true;
const sendFormId = `email-send-${useId()}`;
const setDraftRoute=id=>props.composeContext ? Promise.resolve() : router.replace({query:{draftId:id}});
const record=ref(null),draft=ref({to:'',cc:'',bcc:'',subject:'',text:'',quotedText:'',quotedHtml:'',attachments:[],undoDelaySeconds:undefined});
const error=ref(''),status=ref(''),loading=ref(true),busy=ref(false),fromEmail=ref(''),bodyInput=ref(null),sendResult=ref(null);
const senderPreview=ref(null),senderPreviewUnavailable=ref(false);
const caseloadAgencies = ref(null);
const caseloadAgencyId = ref(null);
const isCaseloadEmail = computed(() => record.value?.draft?._myClients === true || context.audience === 'my_clients');
const title=computed(()=>isCaseloadEmail.value ? 'Email my clients' : ({new:'New email',reply:'Reply',reply_all:'Reply all',forward:'Forward'})[record.value?.mode || context.mode] || 'Email draft');
const filingChoices=ref([]),filingRequired=ref(false);
let filingGeneration=0;
async function loadFilingChoices(){
 if(qv || !record.value?.agency_id || record.value.mode!=='new' || record.value.draft?._schoolContact || isCaseloadEmail.value)return;
 const generation=++filingGeneration;
 try{const {data}=await request('get',`/client-filing-options?${new URLSearchParams({agencyId:record.value.agency_id,to:draft.value.to,cc:draft.value.cc,bcc:draft.value.bcc})}`);
 if(generation===filingGeneration)filingChoices.value=data.clients||[];}
 catch{/* send validates recipient access and required filing again */}
}
async function deferFiling(){draft.value.deferClientFiling=true;draft.value.clientIds=[];await send({confirmMissingAttachment:true});}
const showCopyFields=ref(false),confirmAttachment=ref(false),availabilityPrompt=ref(null),confirmedDelivery=ref('');
const attachmentReview = ref(null), filingReview = ref(null), deliveryReview = ref(null);
watch([confirmAttachment, filingRequired, availabilityPrompt], ([attachment, filing, availability], previous) => {
  if (attachment && !previous[0]) attachmentReview.value?.focus();
  else if (filing && !previous[1]) filingReview.value?.focus();
  else if (availability && availability !== previous[2]) deliveryReview.value?.focus();
}, { flush: 'post' });
async function fetchDelivery(receipt) {
  const path = receipt.batchCount ? `/drafts/${record.value.id}/caseload-delivery`
    : `/conversations/${receipt.conversationId}/messages/${receipt.messageId}/delivery`;
  const { data } = await request('get', path);
  return data.message;
}
function onDeliveryStatus({label}){confirmedDelivery.value=label;status.value=label;notify('delivery');}
let saved='',timer=null,saveTask=null;
const config=()=>{const session=context.session || sessionStorage.getItem('plottwist.quickViewSession');return messagingRequestOptions({withCredentials:true,headers:qv && session && session!=='cookie' ? {'X-Quick-View-Session':session} : {}});};
const request=(method,path,data)=>qv ? axios({method,url:`${context.apiBase || '/api/quick-view'}${path}`,data,...config()}) : api({method,url:`/communications${path}`,data,...config()});
const notify=(change='draft')=>{window.dispatchEvent(new CustomEvent('email-workspace-changed',{detail:{change,draft:record.value ? {id:record.value.id,agencyId:record.value.agency_id,mode:record.value.mode,state:record.value.state,to:isCaseloadEmail.value?'My clients':draft.value.to,subject:draft.value.subject} : null}}));try{window.opener?.postMessage({type:'email-drafts-changed',change},window.location.origin);}catch{/* opener may be closed */}};
async function save() {
  clearTimeout(timer);
  if(saveTask) { await saveTask; return save(); }
  if(!record.value || record.value.state !== 'editing') return;
  const snapshot=JSON.stringify(draft.value); if(snapshot===saved)return;
  status.value='Saving…';
  saveTask=(async()=>{const {data}=await request('put',`/drafts/${record.value.id}`,{version:record.value.version,draft:JSON.parse(snapshot)});record.value.version=data.version;saved=snapshot;status.value='Draft saved';error.value='';notify();})();
  try { await saveTask; } catch(e) { status.value='Draft not saved';error.value=e.response?.data?.error?.message || 'Could not save. Keep this window open and retry.';throw e; } finally{saveTask=null;}
}
watch(()=>[draft.value.to,draft.value.cc,draft.value.bcc],(next,previous)=>{if(!loading.value && previous && next.some((v,i)=>v!==previous[i])){draft.value.clientIds=[];draft.value.deferClientFiling=false;filingChoices.value=[];filingRequired.value=false;void loadFilingChoices();}});
watch(draft,()=>{availabilityPrompt.value=null;confirmAttachment.value=false;if(loading.value||record.value?.state!=='editing')return;status.value='Unsaved changes';clearTimeout(timer);timer=setTimeout(()=>save().catch(()=>{}),500);},{deep:true});
async function attach(event){try{draft.value.attachments.push(...await encodeEmailFiles(event.target.files || []));await save();}catch(e){error.value=e.message;}finally{event.target.value='';}}
async function saveAndClose(){busy.value=true;try{await save();closeWindow();}catch{/* retain draft */}finally{busy.value=false;}}
function closeWindow(){notify();if(props.composeContext){emit('close');return;}if(window.opener){window.close();}else router.back();}
function beforeUnload(event){if(record.value?.state==='editing' && JSON.stringify(draft.value)!==saved){save().catch(()=>{});event.preventDefault();event.returnValue='';}}
function onHidden(){if(document.visibilityState==='hidden')save().catch(()=>{});}
function retrySave(){if(!busy.value)save().catch(()=>{});}
async function discard(){busy.value=true;try{clearTimeout(timer);if(saveTask)await saveTask;await request('delete',`/drafts/${record.value.id}`);record.value.state='discarded';saved=JSON.stringify(draft.value);closeWindow();}catch(e){error.value=e.response?.data?.error?.message || 'Could not discard draft';}finally{busy.value=false;}}
async function readSubmission() {
  const {data} = await request('get', `/drafts/${record.value.id}`);
  const latest = data.draft;
  if (!latest) return;
  record.value.state = latest.state;
  if (isCaseloadEmail.value) record.value.audience = latest.audience;
  if (latest.state === 'editing') return;
  record.value.version = latest.version;
  sendResult.value = latest.result || null;
  error.value = '';
  status.value = latest.result?.sent ? 'Sent' : latest.result?.scheduled ? 'Email scheduled' : 'Awaiting delivery confirmation';
  notify('delivery');
}
async function checkSubmission() {
  if (busy.value) return;
  busy.value = true;
  try {
    await readSubmission();
    if (record.value.state === 'editing') status.value = 'Draft available for editing';
  } catch { error.value = 'Could not check submission status. Try again.'; }
  finally { busy.value = false; }
}
async function send({confirmMissingAttachment=false, deliveryChoice=null} = {}) {
  if (busy.value || recipientBlocked.value) return;
  if (!isCaseloadEmail.value && !confirmMissingAttachment && !draft.value.attachments.length &&
      /\battach(?:ed|ment|ments|ing)?\b/i.test(draft.value.subject + '\n' + draft.value.text)) {
    status.value = 'Review the missing attachment before sending';
    confirmAttachment.value = true;
    return;
  }
  confirmAttachment.value = false;
  busy.value = true;
  error.value = '';
  try {
    await save();
    const {data} = await request('post', `/drafts/${record.value.id}/send`, {
      version: record.value.version,
      deliveryChoice,
      ...(isCaseloadEmail.value ? { fingerprint: record.value.audience?.fingerprint } : {})
    });
    availabilityPrompt.value = null;
    sendResult.value = data;
    confirmedDelivery.value = '';
    record.value.state = 'sent';
    status.value = data.sent ? 'Sent' : data.scheduled ? 'Email scheduled — not sent yet' : 'Delivery confirmation pending';
    notify('delivery');
  } catch (e) {
    const detail = e.response?.data?.error;
    if (detail?.code === 'CLIENT_FILING_CHOICE_REQUIRED') {
      status.value = 'Draft saved · Choose where to file the email before sending';
      filingRequired.value = true;
      filingChoices.value = detail.clients || [];
      if (!draft.value.clientIds) draft.value.clientIds = [];
      return;
    }
    if (detail?.code === 'RECIPIENT_AVAILABILITY_CHOICE_REQUIRED') {
      status.value = 'Draft saved · Choose a delivery time before sending';
      availabilityPrompt.value = detail.availability;
      return;
    }
    if (detail?.code === 'GROUP_MANAGER_REQUIRED') {
      status.value = 'Draft saved';
      error.value = 'Only group managers can email this list. Ask a group manager to send the message or choose another recipient.';
      return;
    }
    error.value = detail?.message || 'Could not confirm sending. Check the conversation before retrying.';
    try {
      await readSubmission();
    } catch { /* retain original error */ }
  } finally {
    busy.value = false;
  }
}
async function undo(){
  if(busy.value)return;
  busy.value=true;error.value='';
  try{
    if (sendResult.value.batchCount) {
      const {data} = await request('post', `/drafts/${record.value.id}/caseload-delivery/undo`, {});
      record.value = data.draft;
      draft.value = { ...draft.value, ...data.draft.draft };
      saved = JSON.stringify(draft.value);
      sendResult.value = null;
      status.value = 'Send cancelled. Draft saved — you can keep editing.';
      notify('delivery');
      return;
    }
    if(!sendResult.value.cancelled){
      const {data:cancelled}=await request('post',`/conversations/${sendResult.value.conversationId}/messages/${sendResult.value.messageId}/undo`,{});
      if(!draft.value.text && !draft.value.quotedText && !draft.value.quotedHtml && !draft.value.attachments.length){
        const addresses=list=>(list || []).map(a=>a.email || a).join(', ');
        draft.value={...draft.value,text:cancelled.body || '',subject:cancelled.subject || '',to:addresses(cancelled.to),cc:addresses(cancelled.cc),bcc:addresses(cancelled.bcc),attachments:cancelled.attachments || []};
      }
      sendResult.value={...sendResult.value,cancelled:true,sent:false,scheduled:false};status.value='Send cancelled. Restoring your draft…';notify('delivery');
    }
    const {data}=await request('post','/drafts',{agencyId:record.value.agency_id,conversationId:record.value.conversation_id,mode:record.value.mode,draft:draft.value});
    record.value=data.draft;saved=JSON.stringify(draft.value);sendResult.value=null;status.value='Send cancelled. Draft saved — you can keep editing.';
    await setDraftRoute(record.value.id);notify('delivery');
  }catch(e){error.value=sendResult.value?.cancelled?'The email was cancelled, but the draft could not be restored. Your writing is still here; choose Restore cancelled email as draft to retry.':e.response?.data?.error?.message || 'Could not cancel. Check delivery status before retrying.';}
  finally{busy.value=false;}
}
async function openDraft(){
  loading.value=true;error.value='';
  try{
    if(context.draftId){const {data}=await request('get',`/drafts/${context.draftId}`);record.value=data.draft;draft.value={...draft.value,...data.draft.draft};
      if (record.value.conversation_id && ['reply','reply_all'].includes(record.value.mode)) void loadReplyHistory(record.value.conversation_id);
    }
    else if (context.audience === 'my_clients') {
      if (caseloadAgencies.value === null) {
        const {data} = await request('get', '/drafts/my-clients');
        caseloadAgencies.value = data.agencies || [];
        const available = caseloadAgencies.value.filter(agency => agency.count > 0);
        if (!available.length) caseloadAgencies.value = [];
        if (available.length === 1) caseloadAgencyId.value = available[0].id;
      }
      if (!caseloadAgencyId.value) return;
      const {data} = await request('post', '/drafts', { agencyId: caseloadAgencyId.value, audience: 'my_clients' });
      record.value = data.draft;
      draft.value = { ...draft.value, ...data.draft.draft };
      await setDraftRoute(record.value.id);
      notify();
    } else {
      const mode=String(context.mode || 'new');let agencyId=Number(context.agencyId);const cid=Number(context.conversationId);let forwardedInquiry=false;draft.value.to=String(context.to || '');draft.value.clientIds=String(context.clientIds || context.clientId || '').split(',').map(Number).filter(id=>Number.isSafeInteger(id)&&id>0);
      if(cid){const {data}=await request('get',`/conversations/${cid}?markRead=0`);const c=data.conversation;if (['reply','reply_all'].includes(mode)) showReplyHistory(data.messages);forwardedInquiry=(data.messages||[]).some(message=>message.auto_reply_kind==='support_ticket_forward');agencyId=c.agency_id;fromEmail.value=c.inbox_from_email || '';const addresses=emailReplyRecipients(data.messages,{mode,inboxEmail:fromEmail.value});draft.value.to=addresses.to.join(', ');draft.value.cc=addresses.cc.join(', ');draft.value.subject=`${mode==='forward'?'Fwd:':'Re:'} ${String(c.subject || '').replace(/^(?:(?:re|fwd?)\s*:\s*)+/i,'')}`;draft.value.quotedText=quoteEmailHistory(data.messages);draft.value.quotedHtml=quoteEmailHistoryHtml(data.messages);}
      if(cid&&mode!=='forward'&&(context.forwardRecipient||forwardedInquiry)){draft.value.quotedText='';draft.value.quotedHtml='';}
      if(context.forwardRecipient){draft.value.to=String(context.to||'');draft.value.cc=String(context.cc||'');draft.value.quotedText='';draft.value.quotedHtml='';}
      // Creating a draft must not wait for Workspace mailbox provisioning.
      // Sender validation runs independently after the draft is editable.
      const {data}=await request('post','/drafts',{agencyId,conversationId:cid || null,mode,draft:draft.value,
        ...(context.schoolContactWorkflowId ? {schoolContactWorkflowId:context.schoolContactWorkflowId,schoolStaffUserId:context.schoolStaffUserId} : {})});record.value=data.draft;draft.value={...draft.value,...data.draft.draft};await setDraftRoute(record.value.id);notify();
    }
    fromEmail.value=record.value.from_email || fromEmail.value;sendResult.value=record.value.result || sendResult.value;
    if(String(record.value.id).startsWith('legacy-') && /<[^>]+>/.test(draft.value.text)){const doc=new DOMParser().parseFromString(draft.value.text,'text/html');doc.querySelectorAll('p,div,br').forEach(e=>e.append('\n'));draft.value.text=doc.body.textContent || '';}
    draft.value.undoDelaySeconds ??= 20;
    saved=JSON.stringify(draft.value);status.value=record.value.state==='editing'?(record.value.resumed?'Draft restored':'Draft saved'):'Submitted';
    if(record.value.state==='editing'){void loadSenderPreview(record.value.id);await loadFilingChoices();}
  }catch(e){error.value=e.response?.data?.error?.message || 'Could not open draft. Sign in again and retry.';}
  finally{await nextTick();loading.value=false;await nextTick();bodyInput.value?.focus();}
}
async function loadSenderPreview(id){
  senderPreview.value=null;senderPreviewUnavailable.value=false;
  try{const {data}=await request('get',`/drafts/${id}/sender`);if(record.value?.id===id)senderPreview.value=data;}
  catch{if(record.value?.id===id)senderPreviewUnavailable.value=true;}
}
onMounted(()=>{
  window.addEventListener('beforeunload',beforeUnload);window.addEventListener('online',retrySave);document.addEventListener('visibilitychange',onHidden);
  void openDraft();
});
onUnmounted(()=>{clearTimeout(timer);if(props.inline)save().catch(()=>{});window.removeEventListener('beforeunload',beforeUnload);window.removeEventListener('online',retrySave);document.removeEventListener('visibilitychange',onHidden);});
async function preparePopout(){if(busy.value||loading.value)return null;busy.value=true;try{await save();return record.value?.id;}finally{busy.value=false;}}
watch([status,error,busy,loading,()=>record.value?.id,()=>draft.value.subject,()=>draft.value.to],()=>emit('composer-state',{draftId:record.value?.id,conversationId:record.value?.conversation_id,mode:record.value?.mode,subject:draft.value.subject,recipient:isCaseloadEmail.value?'My clients':draft.value.to,status:error.value?'Needs attention':status.value,busy:busy.value,loading:loading.value}),{immediate:true});
watch(() => record.value?.agency_id, async (agencyId, _, onCleanup) => {
  schoolGroups.value = [];
  if (!agencyId || qv) return;
  let active = true;
  onCleanup(() => { active = false; });
  try {
    const { data } = await request('get', `/affiliated-school-email?agencyId=${agencyId}`);
    if (active) schoolGroups.value = data.schools || [];
  } catch { /* Manual address entry is available while the directory recovers. */ }
});
defineExpose({save,saveAndClose,preparePopout});
</script>
<style scoped>
.caseload-audience{padding:12px 14px;background:var(--bg-secondary,#edf4ef);border-radius:8px}.caseload-audience p{margin:5px 0 0}.quoted-email{overflow-wrap:anywhere;overflow-x:auto;line-height:1.5}.quoted-email :deep(img){max-width:100%;height:auto}.quoted-email :deep(table){max-width:100%}
.school-recipients{margin-top:0}.school-recipients summary{cursor:pointer}.school-recipients button{margin:6px 6px 0 0}
.reply-history{margin:12px 0;padding:10px 12px;border:1px solid #bdcdc5;border-radius:8px;opacity:1}
.reply-history summary{cursor:pointer;font-weight:650}
@media(prefers-reduced-motion:no-preference){
  .reply-history{animation:reply-context-arrived 1.8s ease-out}
  @keyframes reply-context-arrived{0%{box-shadow:0 0 0 3px #4d837b42}100%{box-shadow:0 0 0 0 #4d837b00}}
}
.reply-history-scroll{max-height:220px;overflow:auto;overscroll-behavior:contain}
.reply-history article{padding:10px 0;border-top:1px solid #bdcdc5;margin-top:8px}
.reply-history header{font-size:.85rem}
.reply-history p{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0}
.composer-heading{display:flex;align-items:center;gap:20px;flex-wrap:wrap}.composer-heading h1{font-size:18px}.email-composer header{flex-wrap:wrap;gap:12px}

fieldset{border:0;padding:0;margin:0;min-width:0}.email-composer{max-width:1050px;margin:auto;padding:24px;color:var(--text-primary,#20352b);background:var(--bg-primary,#fff);min-height:100vh}header,footer,.recipients,.to-row{display:flex;gap:16px;justify-content:space-between;align-items:center;flex-wrap:wrap}h1{font-size:1.5rem}label{display:flex;flex-direction:column;gap:6px;margin:12px 0;flex:1}input,textarea,select,button{font:inherit;color:inherit;border:1px solid #a5b9af;border-radius:6px;padding:10px;background:transparent}textarea{min-height:250px;resize:vertical;line-height:1.5;width:100%;box-sizing:border-box}button{cursor:pointer}button:disabled{opacity:.5}.send{background:#0047b3;color:white;min-width:120px}.error{color:#af2929}.status{font-size:.85rem;color:#47755f}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.6}details{margin-top:24px;border-top:1px solid #a5b9af;padding-top:14px;opacity:.85}footer{justify-content:flex-start}@media(max-width:600px){.email-composer{padding:12px}.recipients{display:block}}
.email-composer.inline-composer { min-height: 0; }
.email-composer .composer-toolbar { position: sticky; top: 0; z-index: 2; padding: 8px 0; background: var(--bg-primary, #fff); border-bottom: 1px solid var(--border, #cbd5e1); }
.attachment-warning, [tabindex="-1"] { scroll-margin-top: 84px; }
.composer-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.filing-client { flex-direction: row; align-items: center; gap: 8px; width: fit-content; }
.filing-client input { margin: 0; flex: none; }
</style>
