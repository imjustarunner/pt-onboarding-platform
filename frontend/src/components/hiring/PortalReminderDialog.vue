<template>
  <Teleport to="body">
    <div class="reminder-overlay" @click.self="close" @keydown.esc="close">
      <section ref="dialog" class="reminder-dialog" role="dialog" aria-modal="true" aria-labelledby="reminder-title" tabindex="-1" @keydown.tab="trapFocus">
        <header><div><img src="/assets/plotline/website/brand/logos/plotline-primary-transparent.png" alt="Plotline" width="112"><p>A People Operations Platform</p><h2 id="reminder-title">Send portal reminder</h2></div><button type="button" :disabled="busy" aria-label="Close reminder" @click="close">Close</button></header>
        <p>Remind {{ candidate.first_name || 'this person' }} to continue their saved pre-hire or onboarding. Their forms, signatures and progress will be preserved.</p>
        <label for="reminder-note">Personal note <span>(optional)</span></label>
        <textarea id="reminder-note" v-model="note" rows="3" maxlength="2000" :disabled="busy || !!result" @input="invalidate" placeholder="Add a short message from People Operations."></textarea>
        <button v-if="!result" type="button" :disabled="busy" @click="preview">{{ loading ? 'Loading preview…' : 'Review email' }}</button>
        <p v-if="error" role="alert">{{ error }}</p>
        <template v-if="draft">
          <dl><dt>To</dt><dd>{{ draft.recipientEmail }}</dd><dt>From / replies</dt><dd>{{ draft.peopleOperationsEmail }} · People Operations</dd><dt>Subject</dt><dd>{{ draft.subject }}</dd></dl>
          <p v-if="draft.lastReminder" class="reminder-status">Previous reminder: {{ draft.lastReminder.status }} · {{ formatDate(draft.lastReminder.requestedAt) }}<span v-if="draft.lastReminder.communicationId"> · Email record #{{ draft.lastReminder.communicationId }}</span></p>
          <p v-if="draft.blockedReason" role="status">{{ draft.blockedReason }}</p>
          <iframe title="Portal reminder email preview" sandbox="" :srcdoc="draft.html"></iframe>
          <p class="reminder-private">The preview contains a sample link. The email will contain only this person’s private link.</p>
        </template>
        <p v-if="result" role="status" class="reminder-result">{{ resultMessage }}</p>
        <footer><button type="button" :disabled="busy" @click="close">{{ result ? 'Done' : 'Cancel' }}</button><button v-if="draft && !result" type="button" class="reminder-send" :disabled="busy || !!draft.blockedReason" @click="send">{{ sending ? 'Sending…' : 'Send reminder' }}</button></footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import api from '../../services/api';
const props = defineProps({ candidate:{type:Object,required:true}, agencyId:{type:[String,Number],required:true} });
const emit = defineEmits(['close','sent']);
const note=ref(''), draft=ref(null), error=ref(''), result=ref(null), loading=ref(false), sending=ref(false), dialog=ref(null);
const busy=computed(()=>loading.value || sending.value);
let requestKey=null, active=true, previousFocus;
const formatDate=value=>new Date(typeof value==='string' && /^\d{4}-\d\d-\d\d /.test(value)?value.replace(' ','T')+'Z':value).toLocaleString();
const resultMessage=computed(()=>{
  const value=result.value;
  const message=value.status==='sent' ? (value.redirected ? 'Test reminder sent to the controlled QA inbox.' : 'Reminder sent. Inbox receipt is not yet confirmed.')
    : value.status==='pending' ? 'Reminder is queued for email review. Do not send another copy.'
    : value.status==='failed' ? 'The reminder was not sent. Review the agency’s email settings and delivery record.'
    : 'Delivery needs review before another reminder is sent. Do not send another copy.';
  return `${message}${value.communicationId ? ` Email record #${value.communicationId}.` : ''}`;
});
function invalidate(){draft.value=null;requestKey=null;error.value='';}
async function preview(){
  loading.value=true;error.value='';
  try{
    const {data}=await api.post(`/hiring/candidates/${props.candidate.id}/portal-reminder/preview`,{note:note.value},{params:{agencyId:props.agencyId}});
    if(active){draft.value=data;requestKey=crypto.randomUUID();}
  }catch(e){if(active)error.value=e.response?.data?.error?.message || 'Could not load the reminder preview. Please try again.';}
  finally{if(active)loading.value=false;}
}
async function send(){
  if(busy.value || !draft.value || draft.value.blockedReason || !requestKey || result.value)return;
  sending.value=true;error.value='';
  try{
    const {data}=await api.post(`/hiring/candidates/${props.candidate.id}/portal-reminder`,{note:note.value,previewHash:draft.value.previewHash,requestKey},{params:{agencyId:props.agencyId}});
    if(active){result.value=data;emit('sent',data);}
  }catch(e){
    if(active){
      error.value=e.response?.data?.error?.message || 'The request did not finish. Delivery may have started. Review the reminder status before sending another copy.';
      // Keep the same request ID on a network retry. A fresh ID could duplicate a send.
      if(e.response?.status===409)draft.value=null;
    }
  }finally{if(active)sending.value=false;}
}
function close(){if(!busy.value)emit('close');}
function trapFocus(event){
  const elements=[...dialog.value.querySelectorAll('button:not(:disabled),textarea:not(:disabled),iframe')];
  const first=elements[0],last=elements.at(-1);
  if(event.shiftKey && [first,dialog.value].includes(document.activeElement)){event.preventDefault();last?.focus();}
  else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
}
onMounted(async()=>{previousFocus=document.activeElement;await nextTick();dialog.value?.focus();await preview();});
onBeforeUnmount(()=>{active=false;previousFocus?.focus?.();});
</script>

<style scoped>
.reminder-overlay{position:fixed;inset:0;background:#102e26a6;z-index:12000;padding:24px;display:flex;justify-content:center;overflow:auto}.reminder-dialog{width:min(900px,100%);height:max-content;box-sizing:border-box;background:#fff;color:#203b33;border:1px solid #dce6e1;border-radius:16px;padding:28px;box-shadow:0 20px 70px #0003}.reminder-dialog header,.reminder-dialog footer{display:flex;justify-content:space-between;gap:16px;align-items:center}.reminder-dialog header p{font-size:12px;margin:4px 0}.reminder-dialog h2{margin:20px 0 0}.reminder-dialog label{display:block;font-weight:600;margin:18px 0 8px}.reminder-dialog label span{font-weight:400}.reminder-dialog textarea{box-sizing:border-box;width:100%;padding:12px;border:1px solid #b5c8bf;border-radius:8px;font:inherit;margin-bottom:12px}.reminder-dialog button{font:inherit;padding:10px 18px;border:1px solid #b5c8bf;border-radius:8px;background:#fff;color:#143e33;cursor:pointer}.reminder-dialog button:disabled{opacity:.5;cursor:default}.reminder-dialog .reminder-send{background:#143e33;color:white}.reminder-dialog dl{display:grid;grid-template-columns:130px 1fr;gap:8px;background:#f3f7f4;padding:16px;border-radius:8px}.reminder-dialog dd{margin:0;overflow-wrap:anywhere}.reminder-dialog dt{font-weight:600}.reminder-dialog iframe{width:100%;height:540px;border:1px solid #dce6e1;border-radius:8px;background:white}.reminder-private,.reminder-status{font-size:13px}.reminder-result{padding:16px;background:#edf5f0;border-radius:8px}.reminder-dialog footer{justify-content:flex-end;margin-top:20px}[role=alert]{color:#922c26}@media(max-width:600px){.reminder-overlay{padding:8px}.reminder-dialog{padding:18px}.reminder-dialog dl{grid-template-columns:1fr;gap:4px}.reminder-dialog dd{margin-bottom:8px}}
</style>
