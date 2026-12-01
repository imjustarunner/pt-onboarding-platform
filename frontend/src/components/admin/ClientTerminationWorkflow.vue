<template>
  <Teleport to="body">
    <div class="transition-overlay" @keydown.esc.stop="!saving && $emit('close')">
      <section class="transition-dialog" role="dialog" aria-modal="true" aria-labelledby="transition-title" ref="dialog" tabindex="-1" @keydown="trapFocus">
        <header><div><span class="brand">AuricWell · Continuity of care</span><h2 id="transition-title">Terminate client / transfer care</h2><p>{{ clientName }}</p></div><button type="button" :disabled="saving" @click="$emit('close')" aria-label="Close termination">✕</button></header>
        <p v-if="loading" role="status">Loading assignments and termination history…</p>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <template v-if="context">
          <section v-if="context.workflows.length" class="history">
            <h3>Termination &amp; transfer history</h3>
            <article v-for="work in context.workflows" :key="work.id">
              <strong>{{ providerName(work.providerId) }} · {{ destinationLabel(work.destination) }}</strong>
              <p>{{ work.reason }}</p><p v-if="work.transferNote">{{ work.transferNote }}</p>
              <p v-if="work.schedule?.assignments?.length">Previous day: {{ work.schedule.assignments.map(a => a.day || 'Not recorded').join(', ') }}</p>
              <p>{{ work.noteId ? 'Termination note completed' : work.noteRequired ? 'Termination note assigned to ' + providerName(work.providerId) : 'No termination note required' }}</p>
              <button v-if="work.noteId" type="button" @click="viewNote(work)">Open provider’s termination note</button>
              <button v-else-if="work.workQueueKey && work.providerId === actorId" type="button" @click="openWorkspace(work.workQueueKey)">Write termination note</button>
              <p v-if="work.referralPending" class="error">Office referral needs completion.</p>
              <button v-if="work.referralPending" type="button" :disabled="saving" @click="retryReferral(work)">Retry office referral</button>
            </article>
          </section>
          <section v-if="context.legacyTasks?.length || context.legacyNotes?.length" class="history">
            <h3>Existing termination documentation</h3>
            <article v-for="task in context.legacyTasks.filter(t=>!t.noteId && t.status!=='signed')" :key="task.workQueueKey"><p>Termination note assigned to {{ providerName(task.providerId) }}</p><button v-if="task.providerId===actorId" type="button" @click="openWorkspace(task.workQueueKey)">Continue termination note</button></article>
            <article v-for="saved in context.legacyNotes" :key="saved.noteId"><p>{{ providerName(saved.providerId) }} · Completed termination note</p><button type="button" @click="viewNote({...saved,legacy:true})">Open provider’s termination note</button></article>
          </section>
          <form v-if="!result && availableProviders.length" @submit.prevent="submit">
            <fieldset :disabled="saving">
              <label>Outgoing provider <select v-model="providerId" required><option value="">Choose assigned provider…</option><option v-for="p in availableProviders" :key="p.id" :value="String(p.id)">{{ p.first_name }} {{ p.last_name }}</option></select></label>
              <label>Reason for ending this provider’s care <textarea v-model="reason" required rows="2" maxlength="2000" placeholder="Record the provider or family’s reason." /></label>
              <fieldset class="destinations"><legend>Will this client continue receiving services?</legend>
                <label v-for="option in destinationOptions" :key="option.id" :class="{selected:destination===option.id}"><input type="radio" name="destination" v-model="destination" :value="option.id" required />{{ option.label }}</label>
              </fieldset>
              <template v-if="destination.startsWith('office_')">
                <h3>Office referral preferences</h3><p>Confirm missing preferences with the family before posting to Client Exchange.</p>
                <label v-if="destination==='office_provider'">Refer to provider <select v-model="targetProviderId" required><option value="">Choose provider…</option><option v-for="p in context.providers.filter(p=>Number(p.id)!==Number(providerId) && Number(p.is_active)!==0 && !Number(p.is_archived))" :key="p.id" :value="String(p.id)">{{ p.first_name }} {{ p.last_name }}</option></select></label>
                <div class="fields"><label>Visit format <select v-model="preferences.modality" required><option value="">Choose…</option><option value="in_person">In person</option><option value="virtual">Virtual</option><option value="either">Either</option></select></label>
                <label v-if="preferences.modality!=='virtual'">Office city <select v-model="preferences.serviceLocation" required><option value="">Choose…</option><option>Colorado Springs</option><option>Denver</option><option>Either location</option></select></label></div>
                <label>Insurance plan or self-pay <input v-model="preferences.insurance" required maxlength="160" /></label>
                <fieldset><legend>Available days</legend><label class="inline" v-for="day in days" :key="day"><input v-model="preferences.schedule.days" type="checkbox" :value="day" />{{ day }}</label></fieldset>
                <fieldset><legend>Available times</legend><label class="inline" v-for="period in periods" :key="period"><input v-model="preferences.schedule.periods" type="checkbox" :value="period" />{{ period }}</label></fieldset>
                <label>Scheduling details <input v-model="preferences.availability" maxlength="1000" /></label>
                <label>Clinical concerns for referral <textarea v-model="concerns" required rows="2" maxlength="2000" /></label>
              </template>
              <label v-if="destination!=='end_care'">Transfer note for the next provider <textarea v-model="transferNote" rows="3" maxlength="4000" placeholder="Continuity needs, approach preferences, and prior day/time." /></label>
              <p v-if="destination!=='end_care'" class="hint">This comment is advisory. It does not exclude providers. Only providers and support/admin can view this note; school staff cannot.</p>
              <p v-if="Number(providerId)===actorId">You are ending your own care. Continue directly to your termination note after reviewing the reason and continuation plan.</p>
              <label v-else class="inline"><input v-model="noteRequired" type="checkbox" />Assign the outgoing provider a termination note</label>
              <label v-if="!noteRequired">Why is a termination note not required? <textarea v-model="noteExemption" required maxlength="2000" rows="2" /></label>
              <section class="review"><h3>Review this change</h3><p>Future sessions with this provider will be canceled without a cancellation fee. Past sessions, signed notes, and office assignments remain in the history.</p><p v-if="destination==='school'">The client stays on {{ context.school?.name }}’s roster as Other / transfer needed. The outgoing provider and their assigned day are removed.</p><p v-else-if="destination.startsWith('office_')">The client remains available for reassignment through an office referral.</p><p v-else>Other providers’ services stay active. The client becomes inactive only when no other services or assignments remain.</p>
              <label class="inline"><input v-model="confirmed" type="checkbox" required />{{ Number(providerId)===actorId ? 'I reviewed the reason and continuing-care plan.' : 'I reviewed the provider, reason, continuation route, and documentation assignment.' }}</label></section>
              <button class="primary" type="submit" :disabled="saving">{{ saving ? 'Saving…' : Number(providerId)===actorId ? 'Continue to my termination note' : 'Initiate termination / transfer' }}</button>
            </fieldset>
          </form>
          <p v-else-if="!result && !context.workflows.length">No current provider is assigned. Assign a provider before initiating clinical termination.</p>
          <section v-if="result" role="status" class="review"><h3>Termination / transfer saved</h3><p v-if="result.schedulePending">Session cleanup is queued for retry. Do not rebook until cleanup completes.</p><p v-if="result.referralPending" class="error">{{ result.warning }}</p><p v-else>Provider assignments and continuation route have been saved.</p><button v-if="result.workQueueKey && result.providerId===actorId" type="button" class="primary" @click="openWorkspace(result.workQueueKey)">Write termination note</button><p v-else-if="result.workQueueKey">The outgoing provider has a termination-note task in Note Workspace.</p><button type="button" @click="finish">Done</button></section>
        </template>
        <section v-if="note" ref="notePreview" tabindex="-1" class="note-preview"><h3>Provider’s termination note</h3><p>{{ note.authorName }}</p><div v-for="(value,key) in note.sections" :key="key"><h4>{{ key }}</h4><p>{{ value }}</p></div><button type="button" @click="note=null">Close note</button></section>
      </section>
    </div>
  </Teleport>
</template>
<script setup>
import {computed,nextTick,onMounted,onBeforeUnmount,ref} from 'vue';
import {useRouter,useRoute} from 'vue-router';
import {useAuthStore} from '../../store/auth';
import api from '../../services/api';
const props=defineProps({clientId:{type:Number,required:true},agencyId:Number,clientName:String});
const emit=defineEmits(['close','saved']);
const router=useRouter(),route=useRoute(),auth=useAuthStore();
const actorId=computed(()=>Number(auth.user?.id));
const context=ref(null),loading=ref(true),error=ref(''),saving=ref(false),result=ref(null),note=ref(null),dialog=ref(null),notePreview=ref(null);
const providerId=ref(''),reason=ref(''),destination=ref(''),transferNote=ref(''),targetProviderId=ref(''),concerns=ref(''),noteRequired=ref(true),noteExemption=ref(''),confirmed=ref(false);
const preferences=ref({modality:'',serviceLocation:'',insurance:'',availability:'',schedule:{days:[],periods:[]}});
const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],periods=['morning','afternoon','evening'];
const requestKey=ref(globalThis.crypto.randomUUID());
const config=computed(()=>({headers:{'X-Agency-Id':String(props.agencyId)}}));
const pendingProvider=p=>context.value?.workflows.some(w=>w.providerId===Number(p.id)&&!w.completedAt);
const availableProviders=computed(()=>(context.value?.providers||[]).filter(p=>p.assigned&&!pendingProvider(p)&&(context.value.canManageOthers||Number(p.id)===actorId.value)));
const destinationOptions=computed(()=>[{id:'end_care',label:'No — end this provider’s services'},...(context.value?.school?[{id:'school',label:'Yes — continue at the school; transfer needed'}]:[]),{id:'office_exchange',label:'Yes — ITSCO office; place in Client Exchange'},{id:'office_provider',label:'Yes — ITSCO office; refer to a specific provider'}]);
const destinationLabel=value=>({end_care:'Provider services ended',school:'Other / transfer needed',office_exchange:'Office · Client Exchange',office_provider:'Office · provider referral'})[value];
const providerName=id=>{const p=context.value?.providers.find(p=>Number(p.id)===id);return p?[p.first_name,p.last_name].join(' '):'Assigned provider';};
const previousFocus=document.activeElement;
async function load(){loading.value=true;try{context.value=(await api.get(`/clients/${props.clientId}/termination-workflow`,config.value)).data;if(!providerId.value){const own=availableProviders.value.find(p=>Number(p.id)===actorId.value);providerId.value=String(own?.id||availableProviders.value[0]?.id||'');}}catch(e){error.value=e.response?.data?.error?.message||'Could not load termination. Close and try again.';}finally{loading.value=false;}}
async function submit(){await save({requestKey:requestKey.value,providerId:Number(providerId.value),reason:reason.value,destination:destination.value,transferNote:transferNote.value,targetProviderId:Number(targetProviderId.value)||null,noteRequired:Number(providerId.value)===actorId.value || noteRequired.value,noteExemption:noteExemption.value,preferences:{...preferences.value,concerns:[concerns.value],schedule:{...preferences.value.schedule,notes:preferences.value.availability}},confirmed:confirmed.value});if(result.value?.workQueueKey && result.value.providerId===actorId.value && !error.value)await openWorkspace(result.value.workQueueKey);}
async function save(payload){saving.value=true;error.value='';try{result.value=(await api.post(`/clients/${props.clientId}/termination-workflow`,payload,config.value)).data;await load();}catch(e){error.value=e.response?.data?.error?.message||'Could not save termination.';}finally{saving.value=false;}}
async function retryReferral(work){await save({requestKey:work.requestKey,providerId:work.providerId,reason:work.reason,destination:work.destination,transferNote:work.transferNote,preferences:work.preferences,targetProviderId:work.targetProviderId,noteRequired:work.noteRequired,noteExemption:'Previously reviewed',confirmed:true});}
async function openWorkspace(key){finish();await router.push({path:route.params.organizationSlug?`/${route.params.organizationSlug}/note-aid`:'/note-aid',query:{clientId:props.clientId,agencyId:props.agencyId,workQueueId:key}});}
async function viewNote(work){try{note.value=(await api.get(work.legacy ? `/clients/${props.clientId}/termination-notes/${work.noteId}` : `/clients/${props.clientId}/termination-workflow/${work.id}/note`,config.value)).data;await nextTick();notePreview.value?.scrollIntoView?.({block:'start'});notePreview.value?.focus();}catch(e){error.value=e.response?.data?.error?.message||'Termination note could not be opened.';}}
function finish(){emit('saved',{clientId:props.clientId,transition:true,client:result.value?.client,result:result.value});emit('close');}
function trapFocus(e){if(e.key!=='Tab')return;const els=[...dialog.value.querySelectorAll('button,input,textarea,select')].filter(el=>!el.disabled);if(e.shiftKey&&document.activeElement===els[0]){e.preventDefault();els.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===els.at(-1)){e.preventDefault();els[0]?.focus();}}
onMounted(async()=>{await load();await nextTick();dialog.value?.focus();});onBeforeUnmount(()=>{if(previousFocus?.isConnected)previousFocus.focus();});
</script>
<style scoped>
.transition-overlay{position:fixed;inset:0;z-index:14000;background:rgb(15 23 42 / 50%);display:flex;align-items:center;justify-content:center;padding:16px}.transition-dialog{box-sizing:border-box;background:var(--card-bg,#fff);color:var(--text-primary,#172b4d);width:900px;max-width:100%;max-height:calc(100dvh - 32px);overflow:auto;border-radius:18px;padding:24px;font-family:inherit}.transition-dialog *{box-sizing:border-box}header{display:flex;justify-content:space-between;gap:16px;align-items:start}.brand{color:#204882;font-size:.85rem;font-weight:700}h2{font-size:1.35rem;margin:8px 0}h3{font-size:1rem}p{line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}fieldset{border:0;padding:0;margin:12px 0;min-width:0}label{display:block;font-weight:600;margin:12px 0}input,select,textarea,button{font:inherit}input:not([type=checkbox]):not([type=radio]),select,textarea{width:100%;display:block;margin-top:6px;padding:10px;border:1px solid #ccd7e5;border-radius:8px;color:inherit;background:var(--card-bg,#fff)}textarea{resize:vertical}.inline{display:inline-flex;gap:8px;align-items:baseline;font-weight:400;margin-right:14px}button{padding:10px 14px;background:white;border:1px solid #cbd5e1;border-radius:8px;cursor:pointer;margin:4px 8px 4px 0;color:inherit}button.primary{background:#173e75;color:white;border-color:#173e75}.destinations{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.destinations label{border:1px solid #ccd7e5;border-radius:10px;display:flex;align-items:baseline;gap:10px;padding:12px;margin:0}.destinations .selected{background:#eef4ff;border-color:#204882}.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.review,.history article,.note-preview{background:#f5f8fc;border:1px solid #d6e0ee;border-radius:12px;padding:16px;margin:14px 0}.error{color:#a62121}.hint{font-size:.85rem;color:#53657b}button:disabled{opacity:.6;cursor:wait}@media(max-width:600px){.transition-dialog{padding:16px}.destinations,.fields{grid-template-columns:1fr}}
</style>
