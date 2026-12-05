<template>
  <Teleport to="body">
    <div class="pf-overlay" @click.self="close" @keydown.esc="close">
      <section ref="dialog" class="pf-dialog" role="dialog" aria-modal="true" aria-labelledby="pf-title" tabindex="-1" @keydown.tab="trapFocus">
        <header class="pf-header"><div><img class="pf-logo-light" src="/assets/plotline/website/brand/logos/plotline-primary-transparent.png" alt="Plotline" width="110"><img class="pf-logo-dark" src="/assets/plotline/website/brand/logos/plotline-wordmark-light-transparent.png" alt="Plotline" width="110"><p>People Operations <span v-if="state">· {{ state.facts.organization }}</span></p><h2 id="pf-title">Follow-up &amp; decisions</h2><p>{{ personName || state?.facts.firstName || 'Person record' }}</p></div><button type="button" :disabled="busy" @click="close">Close</button></header>
        <p v-if="loading" role="status">Loading this person’s recorded context…</p>
        <p v-if="error" class="pf-error" role="alert">{{ error }}</p>
        <button v-if="!loading && !state" type="button" @click="load">Retry</button>
        <div v-if="state" class="pf-layout">
          <aside class="pf-context">
            <h3>Record context</h3>
            <dl><dt>Job / role</dt><dd>{{ state.facts.jobTitle || 'Not recorded' }}</dd><dt>Current stage</dt><dd>{{ state.facts.stageLabel }}</dd><dt>Follow-up status</dt><dd>{{ statusName(state.facts.caseStatus) }}</dd><dt>Agreement</dt><dd>{{ state.facts.agreementSigned ? 'Signed' : 'No completed agreement recorded' }}</dd><dt>Start date</dt><dd>{{ state.facts.startDate || 'Not recorded' }}</dd><dt>Recorded agreement expiry</dt><dd>{{ state.facts.offerExpiresOn || 'Not recorded' }}</dd><dt>Supervisor</dt><dd>{{ state.facts.supervisor || 'Not recorded' }}</dd><dt>Last outreach</dt><dd>{{ date(state.facts.lastOutreachAt) }}</dd><dt>Last recorded reply</dt><dd>{{ date(state.facts.lastResponseAt) }}</dd><dt v-if="state.facts.responseDueAt">Response deadline</dt><dd v-if="state.facts.responseDueAt">{{ date(state.facts.responseDueAt) }}</dd></dl>
            <p v-if="state.facts.progress" class="pf-small">{{ state.facts.progress.requiredCompleted ?? state.facts.progress.completed }} of {{ state.facts.progress.requiredTotal ?? state.facts.progress.total }} required assigned tasks complete</p>
            <details><summary>Open assigned requirements · {{ state.facts.outstanding.length }}</summary><ul><li v-for="(item,index) in state.facts.outstanding" :key="index">{{ item }}</li></ul><p v-if="!state.facts.outstanding.length">No open assigned document or training tasks were found.</p></details>
            <h3>Contact history</h3>
            <p class="pf-small">{{ state.coverage }}</p>
            <ol class="pf-history"><li v-for="item in state.events.slice(0,12)" :key="item.id"><time>{{ date(item.detail.occurredAt || item.createdAt) }}</time><strong>{{ eventName(item) }}</strong><p v-if="item.event_type === 'contact'">{{ item.detail.note }}</p><span class="pf-small">Recorded by {{ item.actor_name || 'People Operations' }}</span></li></ol>
            <details v-if="state.communications.length"><summary>Recorded email · {{ state.communications.length }}</summary><ul class="pf-mail"><li v-for="mail in state.communications" :key="mail.id">{{ mail.subject }}<br><span>{{ statusName(mail.delivery_status) }} · {{ date(mail.sent_at) }}</span></li></ul></details>
            <button type="button" :disabled="busy" @click="contactOpen = !contactOpen">Log contact or reply</button>
            <form v-if="contactOpen" class="pf-contact" @submit.prevent="logContact">
              <label>Method<select v-model="contact.method"><option value="phone">Phone</option><option value="email">Email</option><option value="portal">Portal</option><option value="other">Other</option></select></label>
              <label>Outcome<select v-model="contact.outcome"><option value="attempt">Contact attempt</option><option value="response">Response received</option><option value="note">Internal note</option></select></label>
              <label>When<input v-model="contact.when" type="datetime-local" required></label>
              <label>Contact note<textarea v-model="contact.note" rows="3" maxlength="2000" required></textarea></label><button type="submit" :disabled="busy">Save contact</button>
            </form>
          </aside>
          <main class="pf-main">
            <p v-if="state.facts.closed" class="pf-notice">This record is closed. Its messages and decision history remain available below.</p>
            <p v-if="state.facts.internalReview" class="pf-notice">The person submitted their requirements. The outstanding review belongs to our team.</p>
            <p v-if="state.facts.caseStatus === 'response_received'" class="pf-notice">A response is recorded. Review it before continuing no-response escalation.</p>
            <template v-if="!result && !state.facts.closed">
              <fieldset :disabled="busy"><div class="pf-controls">
                <label>Your goal for this person<select v-model="form.goal" @change="changeGoal"><option v-for="goal in state.goals" :key="goal.id" :value="goal.id">{{ goal.label }}</option></select></label>
                <label>Employment status<select v-model="form.employment" :disabled="state.facts.employmentBegun" @change="changeEmployment"><option value="unknown">Needs review</option><option value="not_started">Work has not begun · Reviewed</option><option value="started">Employment has begun</option></select></label>
                <label>Desired outcome<select v-model="form.action" @change="changeAction"><option v-for="action in actions" :key="action.id" :value="action.id">{{ action.label }}</option></select></label>
                <label>Tone<select v-model="form.tone" @change="invalidate"><option v-for="tone in state.tones" :key="tone.id" :value="tone.id">{{ tone.label }}</option></select></label>
                <label v-if="action?.deadline">Response due · {{ timeZone }}<input v-model="form.deadline" type="datetime-local" required @change="invalidate"></label>
              </div>
              <p v-if="suggestion" class="pf-notice">{{ suggestion.explanation }}</p>
              <p class="pf-small">Tone changes the wording. The selected outcome controls deadlines and decisions.</p>
              <label v-if="['checkin','response','extend'].includes(form.action)">Offer or flexibility you are willing to authorize · Optional<textarea v-model="form.offer" rows="2" maxlength="1200" placeholder="For example: We can offer a later start date, subject to an updated written agreement." @input="invalidate"></textarea></label>
              <label>Private direction · Optional<textarea v-model="form.direction" rows="2" maxlength="1500" placeholder="For example: We want to keep working with them, but need a clear response. Be firm and respectful." @input="invalidate"></textarea></label>
              <p class="pf-small">Used to guide professional wording. Kept in the staff draft record and excluded from the recipient email.</p>
              <button type="button" class="pf-primary" :disabled="!form.action" @click="generate">{{ generating ? 'Preparing draft…' : draft ? 'Regenerate draft' : 'Generate draft' }}</button>
              <p v-if="draft" class="pf-small">Regenerating replaces edits with a new draft. The previous saved draft remains in history.</p>
              </fieldset>
              <template v-if="draft">
                <p v-if="draft.generator === 'template_fallback'" class="pf-notice">Personalized wording was unavailable. A factual template is ready for your review.</p>
                <p v-if="draft.stale" class="pf-error">The record changed after this draft was prepared. Refresh and generate a new draft before sending.</p>
                <div class="pf-envelope"><p><strong>To</strong> {{ state.recipient }}</p><p><strong>From / replies</strong> {{ state.replyTo || 'Sender needs configuration' }} · People Operations</p></div>
                <template v-if="!reviewing">
                  <label>Subject<input v-model="draft.subject" maxlength="240" :disabled="busy"></label>
                  <label>Email message<textarea v-model="draft.body" rows="15" maxlength="12000" :disabled="busy"></textarea></label>
                  <p class="pf-small">Keep the recorded facts, deadline and selected outcome intact. Change those choices above and regenerate when needed.</p>
                  <label>Internal {{ action?.closing ? 'decision reason · Required before confirmation' : 'note' }}<textarea v-model="form.reason" rows="2" maxlength="2000" :disabled="busy"></textarea></label>
                  <p v-if="state.blockedReason && !action?.reviewOnly" class="pf-notice">{{ state.blockedReason }}</p>
                  <div class="pf-footer"><button type="button" :disabled="busy || draft.stale" @click="save">Save draft</button><button type="button" class="pf-primary" :disabled="busy || draft.stale" @click="review">Review message &amp; outcome</button></div>
                </template>
                <template v-else>
                  <div class="pf-review-head"><h3>Email preview</h3><button type="button" :disabled="busy" @click="reviewing = false; approved = false">Edit message</button></div>
                  <iframe title="People Operations email preview" sandbox="" :srcdoc="draft.html"></iframe>
                  <div class="pf-effect"><strong>Proposed outcome · {{ statusName(action?.status) }}</strong><p>{{ effect }}</p></div>
                  <label class="pf-check"><input v-model="approved" type="checkbox" :disabled="busy"><span>{{ action?.closing ? 'I reviewed the agreement, whether work has begun, contact history, decision reason and any reported barriers.' : 'I reviewed the recipient, message, recorded facts and proposed update.' }}</span></label>
                  <label v-if="form.offer" class="pf-check"><input v-model="offerApproved" type="checkbox" :disabled="busy"><span>I am authorized to offer the specific terms stated in this message.</span></label>
                  <div class="pf-footer"><button type="button" class="pf-primary" :disabled="busy || !approved || (!!form.offer && !offerApproved) || (!!state.blockedReason && !action?.reviewOnly)" @click="confirm">{{ sending ? 'Recording action…' : action?.reviewOnly ? 'Create separation review' : 'Confirm action & send email' }}</button></div>
                </template>
              </template>
            </template>
            <p v-if="notice" class="pf-notice" role="status">{{ notice }}</p>
            <section v-if="result" class="pf-effect" role="status"><h3>{{ receiptTitle }}</h3><p>{{ receiptText }}</p><p v-if="result.communicationId">Email record #{{ result.communicationId }}</p><p v-if="result.reviewTaskId">Review task #{{ result.reviewTaskId }}</p><button type="button" @click="finish">Done</button></section>
            <details v-if="state.savedDrafts.length" class="pf-saved"><summary>Saved drafts &amp; receipts · {{ state.savedDrafts.length }}</summary><ul><li v-for="saved in state.savedDrafts" :key="saved.id"><div><strong>{{ saved.subject }}</strong><p>{{ statusName(saved.status) }}<span v-if="saved.mailStatus"> · Email {{ statusName(saved.mailStatus).toLowerCase() }}</span> · {{ saved.selection.tone }}</p></div><button type="button" :disabled="busy" @click="openSaved(saved)">{{ saved.status === 'draft' && !state.facts.closed ? 'Continue draft' : 'View record' }}</button></li></ul></details>
            <section v-if="viewedReceipt"><div class="pf-review-head"><h3>Saved message</h3><button type="button" @click="viewedReceipt = null">Close record</button></div><p>Outcome: {{ statusName(viewedReceipt.selection.action) }} · {{ statusName(viewedReceipt.status) }}</p><p v-if="viewedReceipt.selection.reason">Internal reason: {{ viewedReceipt.selection.reason }}</p><iframe title="Saved People Operations message" sandbox="" :srcdoc="viewedReceipt.html"></iframe></section>
          </main>
        </div>
      </section>
    </div>
  </Teleport>
</template>
<script setup>
import {ref,reactive,computed,onMounted,onBeforeUnmount,nextTick,watch} from 'vue';
import api from '../../services/api';
const props=defineProps({userId:{type:Number,required:true},agencyId:{type:Number,required:true},personName:{type:String,default:''}});
const emit=defineEmits(['close','changed']);
const state=ref(null),draft=ref(null),error=ref(''),notice=ref(''),result=ref(null),viewedReceipt=ref(null),dialog=ref(null);
const loading=ref(false),generating=ref(false),saving=ref(false),sending=ref(false),reviewing=ref(false),approved=ref(false),offerApproved=ref(false),contactOpen=ref(false);
const busy=computed(()=>loading.value || generating.value || saving.value || sending.value);
const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Denver';
const localInput=date=>{const value=new Date(date);return new Date(+value-value.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const nextDeadline=()=>{const value=new Date();let days=0;while(days<5){value.setDate(value.getDate()+1);if(![0,6].includes(value.getDay()))days++;}value.setHours(17,0,0,0);return localInput(value);};
const form=reactive({goal:'clarify',action:'checkin',tone:'straightforward',employment:'unknown',direction:'',reason:'',offer:'',deadline:nextDeadline()});
const contact=reactive({method:'phone',outcome:'attempt',note:'',when:localInput(new Date())});
const actions=computed(()=>state.value?.actionsByEmployment?.[form.employment] || state.value?.actions || []);
const action=computed(()=>actions.value.find(item=>item.id===form.action));
const suggestion=computed(()=>state.value?.suggestions?.find(item=>item.goal===form.goal));
let active=true,previousFocus,version=0,scopeVersion=0;
const endpoint=()=>`/hiring/candidates/${props.userId}/follow-up`;
const params=()=>({agencyId:props.agencyId});
const statusName=value=>String(value || 'Not recorded').replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
const date=value=>value?new Date(typeof value==='string' && /^\d{4}-\d\d-\d\d /.test(value)?value.replace(' ','T')+'Z':value).toLocaleString(): 'Not recorded';
const eventName=item=>item.event_type==='contact'?`${statusName(item.detail.method)} · ${statusName(item.detail.outcome)}`:item.event_type==='action_confirmed'?`Action confirmed · ${statusName(item.detail.action)}`:item.event_type==='delivery_recorded'?`Email · ${statusName(item.detail.status)}`:'Draft prepared';
const effect=computed(()=>form.action==='separation'?'Creates a People Operations review task. The employee message stays a draft. Review final pay, notices, effective date, access and any client coverage before a separate separation decision.': ['decline','withdraw'].includes(form.action)?'Records Not hired, closes this pending applicant’s account access and retains their documents, signatures and completed work. Email delivery is tracked separately.':form.action==='response' || form.action==='extend'?'Records the response deadline and creates a staff review task. A missed deadline does not automatically withdraw an offer or end employment.':'Records this follow-up action and the message in the person’s company history.');
const receiptTitle=computed(()=>result.value?.status==='review_only'?'Separation review created':'Action recorded');
const receiptText=computed(()=>({sent:result.value?.redirected?'The email was sent to the controlled testing inbox.':'The email provider accepted the message. Inbox receipt is not yet confirmed.',pending:'The email is queued for delivery review. Do not send another copy.',failed:'The action is recorded, but the email was not sent. Review the delivery record before taking the next step.',review:'The action is recorded. Email delivery needs review; do not send another copy.',sending:'The action is recorded and delivery is still being processed.',review_only:'The employee notice remains a draft. The assigned staff member must review the separation details; employee access has not been changed.'}[result.value?.status] || 'Review the saved receipt before taking another action.'));
function invalidate(){draft.value=null;reviewing.value=false;approved.value=false;offerApproved.value=false;notice.value='';error.value='';if(!['checkin','response','extend'].includes(form.action))form.offer='';}
function goalAction(){return (form.goal==='close'?actions.value.find(item=>item.closing):form.goal==='clarify'?actions.value.find(item=>item.id==='response'):actions.value.find(item=>['update','checkin'].includes(item.id)))?.id || actions.value[0]?.id || '';}
function changeGoal(){form.action=goalAction();invalidate();}
function changeAction(){if(action.value?.closing)form.goal='close';invalidate();}
function changeEmployment(){invalidate();if(!actions.value.some(item=>item.id===form.action))form.action=goalAction();}
async function load(){
  const request=++version;loading.value=true;error.value='';
  try{const {data}=await api.get(endpoint(),{params:params()});if(active && request===version){state.value=data;if(!draft.value){form.employment=data.facts.employment;if(!actions.value.some(item=>item.id===form.action))form.action=actions.value[0]?.id || '';}}}
  catch(e){if(active && request===version)error.value=e.response?.data?.error?.message || 'Could not load this person’s follow-up record.';}
  finally{if(active && request===version)loading.value=false;}
}
function input(){return {...form,timeZone,deadline:action.value?.deadline && form.deadline?new Date(form.deadline).toISOString():null};}
async function generate(){
  const scope=scopeVersion;
  generating.value=true;error.value='';notice.value='';reviewing.value=false;
  try{const {data}=await api.post(`${endpoint()}/drafts`,input(),{params:params()});if(active && scope===scopeVersion){draft.value=data;await load();}}
  catch(e){if(active && scope===scopeVersion)error.value=e.response?.data?.error?.message || 'Could not prepare a draft. Please try again.';}
  finally{if(active && scope===scopeVersion)generating.value=false;}
}
async function persist(){
  const scope=scopeVersion;
  const {data}=await api.put(`${endpoint()}/drafts/${draft.value.id}`,{subject:draft.value.subject,body:draft.value.body,reason:form.reason},{params:params()});
  if(!active || scope!==scopeVersion)throw new Error('The selected person changed.');draft.value=data;return data;
}
async function save(){saving.value=true;error.value='';try{await persist();if(active){notice.value='Draft saved. No email has been sent.';await load();}}catch(e){if(active)error.value=e.response?.data?.error?.message || 'Could not save this draft.';}finally{if(active)saving.value=false;}}
async function review(){
  if(action.value?.closing && !form.reason.trim()){error.value='Enter the internal decision reason before reviewing.';return;}
  saving.value=true;error.value='';
  try{await persist();if(active){approved.value=false;offerApproved.value=false;reviewing.value=true;}}
  catch(e){if(active)error.value=e.response?.data?.error?.message || 'Could not prepare the review.';}
  finally{if(active)saving.value=false;}
}
async function confirm(){
  if(busy.value || !approved.value || !draft.value || result.value)return;
  const scope=scopeVersion;sending.value=true;error.value='';
  try{const {data}=await api.post(`${endpoint()}/drafts/${draft.value.id}/confirm`,{reviewHash:draft.value.reviewHash,confirmed:true,reviewedDecision:!!action.value?.closing,offerApproved:offerApproved.value},{params:params()});if(active && scope===scopeVersion){result.value=data;approved.value=false;emit('changed',data);await load();}}
  catch(e){if(active && scope===scopeVersion){error.value=e.response?.data?.error?.message || 'The request did not finish. The action or delivery may have started. Keep this draft and retry to retrieve its receipt.';approved.value=false;}}
  finally{if(active && scope===scopeVersion)sending.value=false;}
}
async function logContact(){
  saving.value=true;error.value='';
  try{await api.post(`${endpoint()}/contacts`,{...contact,occurredAt:new Date(contact.when).toISOString()},{params:params()});if(active){contactOpen.value=false;contact.note='';invalidate();await load();notice.value=contact.outcome==='response'?'Response recorded. The previous deadline review is paused.':'Contact added to this company’s history.';}}
  catch(e){if(active)error.value=e.response?.data?.error?.message || 'Could not save the contact note.';}
  finally{if(active)saving.value=false;}
}
function openSaved(saved){
  if(saved.status!=='draft' || state.value.facts.closed){viewedReceipt.value=saved;return;}
  Object.assign(form,saved.selection,{deadline:saved.selection.deadline?localInput(saved.selection.deadline):nextDeadline()});draft.value={...saved};result.value=null;reviewing.value=false;approved.value=false;error.value='';
}
function close(){if(!busy.value)emit('close');}
function finish(){emit('close');}
function trapFocus(event){const items=[...dialog.value.querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled),textarea:not(:disabled),summary,iframe')].filter(item=>item.getClientRects().length);const first=items[0],last=items.at(-1);if(event.shiftKey && [first,dialog.value].includes(document.activeElement)){event.preventDefault();last?.focus();}else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}}
watch(()=>[props.userId,props.agencyId],()=>{version++;scopeVersion++;draft.value=null;state.value=null;result.value=null;viewedReceipt.value=null;reviewing.value=false;approved.value=false;generating.value=false;saving.value=false;sending.value=false;void load();});
onMounted(async()=>{previousFocus=document.activeElement;await nextTick();dialog.value?.focus();await load();});
onBeforeUnmount(()=>{active=false;version++;previousFocus?.focus?.();});
</script>
<style scoped>
.pf-overlay{--pf-ink:#203c30;--pf-muted:#52685b;--pf-paper:#fcfbf8;--pf-card:#fff;--pf-line:#d5e0d7;--pf-soft:#edf4ee;--pf-action:#245d45;--pf-button:#fff;--pf-alert:#8a392a;--pf-alert-bg:#fff0eb;position:fixed;inset:0;background:#10251e9e;z-index:12000;padding:24px;overflow:auto;color:var(--pf-ink);font:14px/1.55 'Plotline Inter',Inter,system-ui,sans-serif}
:global([data-theme="dark"] .pf-overlay){--pf-ink:#e6eee8;--pf-muted:#b4c7b9;--pf-paper:#18251d;--pf-card:#213328;--pf-line:#405648;--pf-soft:#2c4133;--pf-action:#acd3b8;--pf-button:#102b1b;--pf-alert:#ffc3b5;--pf-alert-bg:#422c26}
.pf-logo-dark{display:none}:global([data-theme="dark"] .pf-logo-light){display:none}:global([data-theme="dark"] .pf-logo-dark){display:block}.pf-dialog{width:min(1080px,100%);margin:auto;background:var(--pf-paper);border:1px solid var(--pf-line);border-radius:16px;padding:26px;box-sizing:border-box}.pf-dialog *{box-sizing:border-box}.pf-header{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;padding-bottom:20px;border-bottom:1px solid var(--pf-line)}.pf-header p{margin:5px 0;color:var(--pf-muted)}.pf-dialog h2{margin:12px 0 3px;font-size:24px}.pf-dialog h3{font-size:15px;margin:0 0 12px}.pf-dialog button,.pf-dialog input,.pf-dialog select,.pf-dialog textarea{font:inherit;color:var(--pf-ink);background:var(--pf-card);border:1px solid var(--pf-line);border-radius:8px;padding:10px 12px;max-width:100%;min-width:0}.pf-dialog button{cursor:pointer}.pf-dialog button:disabled,.pf-dialog fieldset:disabled{opacity:.6;cursor:default}.pf-dialog button:focus-visible,.pf-dialog input:focus-visible,.pf-dialog textarea:focus-visible,.pf-dialog select:focus-visible,.pf-dialog summary:focus-visible{outline:3px solid var(--pf-action);outline-offset:3px}.pf-dialog .pf-primary{background:var(--pf-action);color:var(--pf-button);border-color:var(--pf-action)}.pf-layout{display:grid;grid-template-columns:240px minmax(0,1fr);gap:25px;padding-top:22px}.pf-context{border-right:1px solid var(--pf-line);padding-right:22px;min-width:0}.pf-context dl{margin:0 0 18px}.pf-context dt{font-size:12px;color:var(--pf-muted);margin-top:10px}.pf-context dd{margin:2px 0;overflow-wrap:anywhere}.pf-context details{margin:16px 0}.pf-context summary{cursor:pointer}.pf-context ul{padding-left:18px}.pf-small{font-size:12px;color:var(--pf-muted)}.pf-main{min-width:0}.pf-main fieldset{border:0;padding:0;margin:0;min-width:0}.pf-dialog label{display:flex;flex-direction:column;gap:6px;margin-bottom:15px;font-weight:550}.pf-dialog label input,.pf-dialog label select,.pf-dialog label textarea{width:100%;font-weight:400}.pf-dialog textarea{resize:vertical;line-height:1.65}.pf-controls{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}.pf-history{list-style:none;margin:16px 0;padding:0}.pf-history li{border-left:2px solid var(--pf-line);padding:0 0 0 11px;margin:0 0 16px;overflow-wrap:anywhere}.pf-history time{display:block;font-size:12px;color:var(--pf-muted)}.pf-history strong{display:block;font-size:13px}.pf-history p{font-size:13px;margin:5px 0}.pf-mail{font-size:12px;overflow-wrap:anywhere}.pf-mail li{margin:10px 0}.pf-contact{margin-top:16px}.pf-notice,.pf-effect{padding:14px 16px;background:var(--pf-soft);border-radius:9px;margin:16px 0;overflow-wrap:anywhere}.pf-error{padding:14px;background:var(--pf-alert-bg);color:var(--pf-alert);border-radius:8px}.pf-envelope{border-top:1px solid var(--pf-line);padding:15px 0;margin-top:20px;overflow-wrap:anywhere}.pf-envelope p{margin:5px 0}.pf-envelope strong{display:inline-block;min-width:100px;font-size:12px;color:var(--pf-muted);font-weight:500}.pf-footer{display:flex;justify-content:flex-end;gap:12px;flex-wrap:wrap;margin:18px 0}.pf-review-head{display:flex;justify-content:space-between;gap:12px;align-items:center;margin:18px 0}.pf-dialog iframe{width:100%;height:560px;border:1px solid var(--pf-line);border-radius:10px;background:#fff}.pf-dialog .pf-check{display:flex;flex-direction:row;align-items:flex-start;gap:12px;font-weight:400}.pf-check input{width:18px!important;height:18px;flex:none;accent-color:var(--pf-action);margin-top:2px}.pf-saved{border-top:1px solid var(--pf-line);padding-top:18px;margin-top:24px}.pf-saved summary{cursor:pointer;font-weight:550}.pf-saved ul{list-style:none;padding:0}.pf-saved li{display:flex;justify-content:space-between;gap:16px;align-items:center;padding:14px 0;border-bottom:1px solid var(--pf-line);overflow-wrap:anywhere}.pf-saved li p{font-size:12px;color:var(--pf-muted);margin:4px 0}.pf-saved li div{min-width:0}
@media(max-width:760px){.pf-overlay{padding:10px}.pf-dialog{padding:18px}.pf-layout{grid-template-columns:1fr}.pf-context{border-right:0;padding-right:0;border-bottom:1px solid var(--pf-line);padding-bottom:18px}.pf-context dl{display:grid;grid-template-columns:minmax(100px,1fr) minmax(0,2fr);gap:6px 12px}.pf-context dt{margin:0}.pf-context dd{margin:0}.pf-history{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}}@media(max-width:450px){.pf-controls,.pf-history{grid-template-columns:1fr}.pf-dialog input,.pf-dialog select,.pf-dialog textarea{font-size:16px}.pf-saved li{align-items:flex-start;flex-direction:column}.pf-header{gap:10px}.pf-dialog h2{font-size:21px}}
</style>
