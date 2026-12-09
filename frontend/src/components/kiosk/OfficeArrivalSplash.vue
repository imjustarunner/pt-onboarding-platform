<template>
  <Teleport to="body">
    <p v-if="pollError && !arrival && !sessionBlocked" class="arrival-poll-error" role="alert">{{ pollError }} <button type="button" @click="load">Try again</button></p>
    <div v-if="arrival && !sessionBlocked" class="arrival-shade" @keydown="trapFocus">
      <section ref="panel" class="arrival-panel" role="alertdialog" aria-modal="true" aria-labelledby="arrival-title" aria-describedby="arrival-message" tabindex="-1">
        <span class="arrival-icon" aria-hidden="true">✓</span>
        <p class="arrival-eyebrow"><img src="/auricwell/logo.png" alt="" width="28" height="28" style="vertical-align:middle;margin-right:8px" />AuricWell · Office check-in</p>
        <h2 id="arrival-title">Your client is here.</h2>
        <p id="arrival-message">{{ arrival.message }}</p>
        <div v-if="arrival.feedback" class="feedback-summary">
          <p class="feedback-context">{{arrival.feedback.serviceType==='tutoring'?'Tutoring':'Therapy / counseling'}} · {{arrival.feedback.respondentType==='caregiver'?'Guardian report':arrival.feedback.respondentType==='youth_self'?'Youth self-report':'Adult self-report'}}</p>
          <div class="score-grid"><section v-for="metric in metrics" :key="metric.key"><h3>{{metric.label}}</h3><div class="score-circle" :style="{borderColor:color(arrival.feedback.metrics[metric.key].current)}"><strong>{{score(arrival.feedback.metrics[metric.key].current)}}</strong><small>out of 10</small></div><p>Average <strong>{{score(arrival.feedback.metrics[metric.key].average)}}</strong> / 10</p><p class="change">{{change(arrival.feedback.metrics[metric.key].changeFromStart)}} <span>since first recorded score</span></p></section></div>
          <p v-if="!arrival.feedback.completed" class="arrival-hint">Feedback is still in progress. Scores update here when submitted.</p>
          <p v-if="!arrival.feedback.linked" class="arrival-hint">History is available after this visit is attached to a confirmed client.</p>
          <button class="arrival-secondary" :aria-expanded="expanded" @click="toggleAnswers">{{expanded?'Hide answers':'View answers'}}</button>
          <div v-if="expanded" class="answers"><p v-if="responsesLoading">Loading responses…</p><p v-else-if="responsesError" role="alert">{{responsesError}} <button @click="loadResponses">Try again</button></p><template v-else-if="responses"><p v-if="!responses.completedAt">Answers haven’t been submitted yet.</p><section v-for="form in responses.forms" :key="form.id"><h3>{{form.title}}</h3><p v-if="responses.skippedFormIds.includes(form.id)">Skipped by respondent</p><dl v-else><template v-for="field in form.fields" :key="field.id"><dt>{{field.label}}</dt><dd>{{answer(form,field)}}</dd></template></dl></section></template></div>
          <p class="arrival-hint">Custom feedback, not validated measures. Higher scores are better; distress is reversed.</p>
        </div>
        <p v-else-if="arrival.feedbackUnavailable" class="arrival-hint">Feedback could not load yet. Your arrival alert is still available.</p>
        <p class="arrival-hint">{{ arrival.email_status === 'pending' ? 'Acknowledge now to stop the pending email reminder.' : 'Your arrival alert is saved in Notifications.' }}</p>
        <p v-if="pollError" role="alert">{{ pollError }} <button type="button" @click="load">Try again</button></p>
        <p v-if="error" role="alert">{{ error }}</p>
        <button class="arrival-primary" :disabled="saving" @click="acknowledge(false)">{{ saving ? 'Saving…' : 'Got it · I’ll meet them' }}</button>
        <div class="arrival-options">
          <button class="arrival-option" type="button" @click="toggleChime">{{ chimeEnabled ? 'Mute check-in sound' : 'Enable check-in sound' }}</button>
          <button v-if="!confirmInAppOnly" class="arrival-option" type="button" :disabled="saving" @click="confirmInAppOnly = true">Check-in delivery options</button>
          <template v-else>
            <button class="arrival-option" type="button" :disabled="saving" @click="acknowledge(true)">Keep future check-ins in-app only</button>
            <button class="arrival-option" type="button" @click="confirmInAppOnly = false">Keep email alerts</button>
          </template>
        </div>
        <p v-if="chimeEnabled && !chimeReady" class="arrival-hint">Use a button on this screen to allow audio playback.</p>
        <small v-if="arrivals.length > 1">{{ arrivals.length - 1 }} more arrival{{ arrivals.length > 2 ? 's' : '' }} waiting</small>
      </section>
    </div>
  </Teleport>
</template>
<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import api from '../../services/api';
import {useAuthStore} from '../../store/auth';
import {useAgencyStore} from '../../store/agency';
import {useSessionLockStore} from '../../store/sessionLock';
import {createWaitingRoomChime} from '../../utils/waitingRoomChime';
const auth=useAuthStore(),agency=useAgencyStore(),lock=useSessionLockStore();
const sessionBlocked=computed(()=>(lock.isLocked && !lock.bootVerifying)||lock.verificationFailed);
const scopeKey=computed(()=>`${Number(auth.user?.id)||0}:${Number(agency.currentAgency?.id)||0}`);
const eligible=computed(()=>!!auth.user?.id&&!sessionBlocked.value);
const pollError=ref('');
const arrivals=ref([]), saving=ref(false), error=ref(''), panel=ref(null);
const arrival=computed(()=>arrivals.value[0] || null);
const confirmInAppOnly = ref(false);
const chimeKey = 'office-arrival-chime';
const chimeEnabled = ref(false);
const chimeReady = ref(false);
const chime = createWaitingRoomChime(ready => { chimeReady.value = ready; });
function unlockChime(){
  if (chimeEnabled.value && eligible.value) chime.enable();
}
function toggleChime(){
  chimeEnabled.value = !chimeEnabled.value;
  try { localStorage.setItem(chimeKey, String(chimeEnabled.value)); } catch { /* device storage is optional */ }
  if(chimeEnabled.value) chime.play();
  else chime.cancelPending();
}

const metrics=[{key:'connection',label:'Connection'},{key:'progress',label:'Progress'}];
const expanded=ref(false),responses=ref(null),responsesLoading=ref(false),responsesError=ref('');let responseVersion=0;
const score=value=>Number.isFinite(value)?value.toFixed(1):'—';
const change=value=>Number.isFinite(value)?`${value>0?'+':''}${value.toFixed(1)}`:'—';
const color=value=>!Number.isFinite(value)?'#829085':`hsl(${value<=5?value*8:40+(value-5)*17} 65% 36%)`;
function answer(form,field){const value=responses.value.answers?.[form.id]?.[field.id];if(value==null||value==='')return 'Not answered';const label=v=>field.options?.find(o=>o.value===v)?.label||String(v);return Array.isArray(value)?value.map(label).join(', '):typeof value==='boolean'?(value?'Yes':'No'):label(value);}
async function loadResponses(){const id=arrival.value?.feedback?.submissionId;if(!id||!eligible.value)return;const request=++responseVersion,key=scopeKey.value;responses.value=null;responsesError.value='';responsesLoading.value=true;try{const {data}=await api.get(`/kiosk/client-checkins/${id}/responses`,{skipGlobalLoading:true});if(!disposed&&eligible.value&&key===scopeKey.value&&request===responseVersion)responses.value=data.visit;}catch{if(!disposed&&eligible.value&&key===scopeKey.value&&request===responseVersion)responsesError.value='Responses could not load.';}finally{if(request===responseVersion)responsesLoading.value=false;}}
function toggleAnswers(){expanded.value=!expanded.value;if(expanded.value)loadResponses();else{responseVersion++;responses.value=null;}}
watch(()=>arrival.value?.feedback?.completed,()=>{if(expanded.value)loadResponses();});
let version=0;
let timer,disposed=false,fetching=false,previousFocus,lastFetchedAt=0;
async function load(force=true){
  if(fetching||saving.value||disposed||!eligible.value||document.visibilityState==='hidden')return;
  if(!force && lastFetchedAt && Date.now()-lastFetchedAt < 5000)return;
  fetching=true;const request=version,key=scopeKey.value,current=()=>!disposed&&eligible.value&&request===version&&key===scopeKey.value;
  try{const {data}=await api.get('/notifications/office-arrivals',{skipGlobalLoading:true});lastFetchedAt=Date.now();if(current()){arrivals.value=data.arrivals||[];pollError.value='';}}
  catch{if(current())pollError.value='Arrival notifications could not be checked. Your existing alerts have been kept.';}
  finally{if(request===version)fetching=false;}
}
async function acknowledge(inAppOnly){
  if(saving.value||!arrival.value||!eligible.value)return;
  const id=arrival.value.id,key=scopeKey.value,request=++version;fetching=false;const current=()=>!disposed&&eligible.value&&request===version&&key===scopeKey.value;saving.value=true;error.value='';
  try{await api.post(`/notifications/office-arrivals/${id}/acknowledge`,{inAppOnly},{skipGlobalLoading:true});if(current())arrivals.value=arrivals.value.filter(a=>a.id!==id);}
  catch{if(current())error.value='Acknowledgment could not be saved. Please try again.';}
  finally{if(request===version)saving.value=false;}
}
watch(()=>[scopeKey.value,sessionBlocked.value],([nextScope,nextBlocked],[prevScope,prevBlocked])=>{
 const [nextUid,nextAid]=String(nextScope||'').split(':');
 const [prevUid,prevAid]=String(prevScope||'').split(':');
 // Skip redundant initial 0 -> agencyId hydration reload within 5s for the same active user.
 if(!nextBlocked && !prevBlocked && nextUid===prevUid && prevAid==='0' && nextAid!=='0' && lastFetchedAt && Date.now()-lastFetchedAt < 5000)return;
 version++;responseVersion++;fetching=false;saving.value=false;arrivals.value=[];responses.value=null;responsesLoading.value=false;responsesError.value='';expanded.value=false;error.value='';pollError.value='';if(eligible.value)void load();
});
function trapFocus(event){
  if(event.key!=='Tab')return;
  const buttons=[...panel.value.querySelectorAll('button:not(:disabled)')];
  if(!buttons.length){event.preventDefault();return;}
  if(event.shiftKey && [buttons[0],panel.value].includes(document.activeElement)){event.preventDefault();buttons.at(-1).focus();}
  else if(!event.shiftKey && document.activeElement===buttons.at(-1)){event.preventDefault();buttons[0].focus();}
}
watch(()=>arrival.value?.id,async(id,old)=>{
  responseVersion++;expanded.value=false;responses.value=null;responsesError.value='';confirmInAppOnly.value=false;
  if (id && eligible.value && chimeEnabled.value) chime.play();
  else if (!id) chime.cancelPending();
  if(id){if(!old)previousFocus=document.activeElement;await nextTick();if(eligible.value&&arrival.value?.id===id)panel.value?.focus();}
  else if(!sessionBlocked.value)previousFocus?.focus?.();
});
function onFocus(){load(true);}
function onVisible(){load(false);}
onMounted(()=>{
  try { chimeEnabled.value = localStorage.getItem(chimeKey) === 'true'; } catch { /* device storage is optional */ }
  load(true);timer=setInterval(()=>load(true),10_000);window.addEventListener('focus',onFocus);document.addEventListener('visibilitychange',onVisible);
  window.addEventListener('pointerdown',unlockChime);
  window.addEventListener('keydown',unlockChime);
});
onUnmounted(()=>{disposed=true;responseVersion++;responses.value=null;clearInterval(timer);window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('pointerdown',unlockChime);window.removeEventListener('keydown',unlockChime);chime.dispose();if(!sessionBlocked.value)previousFocus?.focus?.();});
</script>
<style scoped>
.arrival-poll-error{position:fixed;bottom:16px;right:16px;z-index:18000;max-width:380px;padding:14px;border:1px solid #bdcdbd;border-radius:12px;background:#f7f8f0;color:#24443d;font:13px/1.5 system-ui,sans-serif}

.arrival-shade{position:fixed;inset:0;z-index:19000;background:#122b25a6;backdrop-filter:blur(7px);display:grid;place-items:center;padding:24px;overflow:auto}.arrival-panel{width:min(100%,740px);max-height:94dvh;overflow:auto;box-sizing:border-box;padding:42px;border-radius:28px;background:#f7f8f0;color:#24443d;text-align:center;box-shadow:0 24px 80px #0004;font-family:inherit}.arrival-icon{display:grid;place-items:center;margin:auto;width:72px;height:72px;border-radius:50%;font-size:36px;background:#dcebd9;color:#426b3c}.arrival-eyebrow{font-size:11px;letter-spacing:2px;margin:26px 0 12px}h2{font-size:36px;margin:0 0 20px;letter-spacing:-1px}p{line-height:1.65}.arrival-hint{font-size:13px;color:#647567}.arrival-panel button{font:inherit;width:100%;min-height:48px;border-radius:12px;padding:14px;cursor:pointer;margin-top:12px}.arrival-primary{border:0;background:#24443d;color:white}.arrival-secondary{border:1px solid #bdcdbd;background:transparent;color:#24443d;font-size:13px!important}.arrival-panel button:focus-visible{outline:3px solid #b78432;outline-offset:4px}.arrival-panel button:disabled{opacity:.6;cursor:wait}small{display:block;margin-top:16px}@media(max-width:500px){.arrival-panel{padding:26px}h2{font-size:30px}}
.arrival-options{display:flex;justify-content:center;flex-wrap:wrap;gap:4px 14px}.arrival-panel .arrival-option{width:auto;min-height:32px;padding:4px 6px;margin-top:10px;border:0;background:transparent;color:#476354;font-size:12px;text-decoration:underline}
.score-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.score-grid section{padding:12px;border:1px solid #d5dfcf;border-radius:16px}.score-grid h3{margin:0 0 12px}.score-circle{width:82px;height:82px;border:6px solid;border-radius:50%;display:flex;flex-direction:column;justify-content:center;margin:auto}.score-circle strong{font-size:29px}.score-circle small{margin:0;font-size:11px}.score-grid p{font-size:13px;margin:12px 0}.change{font-weight:700}.change span{display:block;font-weight:400;font-size:11px}.feedback-context{font-size:12px}.answers{text-align:left;border-top:1px solid #d5dfcf;margin-top:20px;padding-top:12px}.answers dt{font-weight:600;line-height:1.5}.answers dd{margin:8px 0 20px;white-space:pre-wrap}
</style>
