<template>
  <section class="family-notification-choices" :aria-label="ft('Notification choices')">
    <p v-if="loading" role="status">{{ ft("Loading your notification choices…") }}</p>
    <p v-if="error" role="alert">{{ ft(error) }} <button type="button" @click="load">{{ ft("Try again") }}</button></p>
    <form v-if="data" @submit.prevent="save">
      <h2>{{ ft("Notification choices") }}</h2>
      <div class="channel-choices">
        <label v-for="category in visibleCategories" :key="category.key">
          <span>{{ ft(category.label) }}<small v-if="category.emailOnly">{{ ft("Email only") }}</small></span>
          <select v-model="choices[category.key]" :name="category.key" :disabled="busy" required>
            <option value="" disabled>{{ ft("Choose a channel") }}</option>
            <option v-for="channel in channels.filter(option => !category.emailOnly || ['email','off'].includes(option.key))"
              :key="channel.key" :value="channel.key">{{ ft(channel.label) }}</option>
          </select>
        </label>
      </div>
      <fieldset v-for="entry in appointmentTextAgencies" :key="entry.agencyId" :disabled="busy">
        <legend>{{ ft('Appointment response texts') }}<span v-if="appointmentTextAgencies.length > 1"> · {{ entry.name }}</span></legend>
        <label><input v-model="entry.draft.confirm" type="checkbox" /> {{ ft('Confirmation texts') }}</label>
        <label><input v-model="entry.draft.cancel" type="checkbox" /> {{ ft('Cancellation texts') }}</label>
      </fieldset>
      <p v-if="wantsTexts && !separateTextControls" class="text-disclosure">{{ ft("You are requesting text updates for the choices above. Texts remain off until your number and text permission are verified. Message and data rates may apply. STOP stops texts; HELP requests help; START requests a restart where supported.") }}</p>
      <p v-if="mixed">{{ ft("Some profiles had different preferences. Choose a channel for each marked row to apply one set of choices across your family.") }}</p><details><summary>{{ ft("About these choices") }}</summary><p>{{ ft(data.disclosure) }}</p></details>
      <label class="confirm"><input v-model="confirmed" type="checkbox" required :disabled="busy"/> {{ ft("I confirm these notification choices.") }}</label>
      <button type="submit" :disabled="busy">{{ busy ? ft("Saving…") : ft("Confirm my choices") }}</button>
      <p v-if="saved" role="status">{{ ft('Your choices are saved.') }} {{ wantsTexts ? ft('Text preferences will apply when enrollment is active.') : '' }}</p>
    </form>
    <section v-if="saved && wantsTexts && !separateTextControls" class="text-disclosure"><h3>{{ ft("Text enrollment") }}</h3>
      <article v-for="entry in smsEntries" :key="entry.agencyId"><h4>{{ entry.name }}</h4><p>{{ smsMessage(entry.setup?.smsStatus) }}</p>
        <GuardianSmsFailureEmailPreference v-if="typeof entry.setup?.failureEmailEnabled === 'boolean'"
          :client-id="entry.clientId" :agency-id="entry.agencyId" :enabled="entry.setup.failureEmailEnabled"
          @updated="entry.setup.failureEmailEnabled = $event" />
        <button v-if="entry.setup?.smsStatus==='needs_phone'" type="button" @click="editContact=!editContact">{{ ft("Update my phone number") }}</button>
        <template v-if="entry.setup?.textConsent && ['needs_consent','awaiting_review'].includes(entry.setup.smsStatus)">
          <p>{{ entry.setup.textConsent.disclosure }}</p>
          <p>{{ ft('This agreement covers your saved phone and all dependents linked to your account in this campaign.') }}</p>
          <p>{{ ft('Appointment reminders') }}: {{ entry.setup.textConsent.senderNumbers.reminders }}<br />{{ ft('Provider texting') }}: {{ entry.setup.textConsent.senderNumbers.care }}</p>
          <button type="button" :disabled="busy" @click="beginConsent(entry)">{{ ft('I agree — activate both text services') }}</button>
        </template>
        <p v-if="entry.notice" role="status">{{ ft(entry.notice) }}</p>
      </article>
      <FamilyAccountSettings v-if="editContact" :agency-id="agencyId || targets[0]?.agencyId" @notifications="editContact=false;checkSms()"/>
      <button type="button" :disabled="busy" @click="checkSms">{{ ft("Check text enrollment") }}</button><button type="button" @click="$emit('saved')">{{ ft("Continue") }}</button>
    </section>
  </section>
</template>
<script setup>
import { useFamilyLocale } from '../../composables/useFamilyLocale';
const { ft, locale: familyLocale } = useFamilyLocale();
import FamilyAccountSettings from './FamilyAccountSettings.vue';
import GuardianSmsFailureEmailPreference from './GuardianSmsFailureEmailPreference.vue';
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import api from '../../services/api';
const props=defineProps({agencyId:[Number,String],clientId:[Number,String],profiles:{type:Array,default:()=>[]},learning:Boolean,separateTextControls:Boolean});
const emit=defineEmits(['saved']);
const channels=[{key:'email',label:'Email'},{key:'sms',label:'Text'},{key:'both',label:'Both'},{key:'off',label:'Off'}];
const targets=computed(()=>props.profiles.length ? [...new Map(props.profiles.flatMap(p=>(p.care_contexts?.length?p.care_contexts:[p]).map(c=>[`${c.agency_id}:${p.client_id}`,{agencyId:c.agency_id,clientId:p.client_id,name:c.agency_name||p.organization_name||'Care team'}]))).values()] : props.agencyId&&props.clientId ? [{agencyId:props.agencyId,clientId:props.clientId,name:'Your care team'}] : []);
const data=ref(null),entries=ref([]),choices=ref({}),loading=ref(false),busy=ref(false),error=ref(''),confirmed=ref(false),saved=ref(false),mixed=ref(false),smsEntries=ref([]),editContact=ref(false);
let seq=0;
const visibleCategories=computed(()=>props.learning?(data.value?.categories||[]).filter(c=>c.key!=='insurance'):(data.value?.categories||[]));
const appointmentTextAgencies = computed(() => [...new Map(entries.value.filter(entry => entry.appointmentReplyTexts)
  .map(entry => [Number(entry.agencyId), entry])).values()]);
const wantsTexts=computed(()=>Object.values(choices.value).some(v=>['sms','both'].includes(v)));
const smsMessage=status=>({needs_phone:'Add your phone number in Settings, then return here to enroll.',needs_consent:'Review and confirm the disclosure to activate appointment reminders and direct provider texting at your saved phone.',enrolled:'Text enrollment is active. Your saved choices control the updates you receive.',awaiting_review:'You can confirm the current disclosure here to activate both text services.',stopped:'Texts are stopped for this number. Your care team can help you restart them.',unavailable:'Text enrollment is not available for this agency yet. Your email choices are saved.'}[status]||'Text enrollment could not be checked.');
async function checkSms(){
 const own=seq;const selected=targets.value;
 const results=await Promise.allSettled(selected.map(t=>api.get(`/guardian-portal/clients/${t.clientId}/notification-setup`,{params:{agencyId:t.agencyId}})));
 if(own!==seq)return;
 const agencies=[...new Set(selected.map(t=>Number(t.agencyId)))];
 smsEntries.value=agencies.map(agencyId=>{
  const indexes=selected.flatMap((t,i)=>Number(t.agencyId)===agencyId?[i]:[]),target=selected[indexes[0]];
  const setups=indexes.map(i=>results[i].status==='fulfilled'?results[i].value.data:null);
  const priority=['stopped','needs_phone','unavailable','needs_consent','awaiting_review','enrolled'];
  const smsStatus=priority.find(status=>setups.some(s=>s?.smsStatus===status));
  return {...target,clientIds:indexes.map(i=>Number(selected[i].clientId)),
   setup:setups.every(Boolean)?{...setups[0],smsStatus}:null,
   requestKey:smsEntries.value.find(e=>Number(e.agencyId)===agencyId)?.requestKey||crypto.randomUUID(),notice:''};
 });
}
async function beginConsent(entry){
 if(busy.value)return;const own=seq;busy.value=true;error.value='';
 try{
  const consent=entry.setup.textConsent;
  const {data:result}=await api.post(`/guardian-portal/clients/${entry.clientId}/notification-setup/sms-consent`,{
   agencyId:entry.agencyId,clientIds:entry.clientIds,confirm:'yes',version:consent.version,disclosure:consent.disclosure,phone:consent.phone,requestKey:entry.requestKey
  });
  if(own!==seq)return;
  await checkSms();
  if(own!==seq)return;
  const current=smsEntries.value.find(e=>Number(e.agencyId)===Number(entry.agencyId));
  if(current){current.notice=!result.activated||Object.values(result.outcomes||{}).some(o=>o.confirmation==='review')?'Your consent is saved. A profile or confirmation needs care-team review.':'Text consent is saved. Check each texting number for its confirmation.';current.requestKey=crypto.randomUUID();}
 }catch(e){if(own===seq)error.value=e.response?.status<500?e.response?.data?.error?.message:'Text consent could not be confirmed.';}
 finally{busy.value=false;}
}
async function load(){const own=++seq;data.value=null;entries.value=[];error.value='';confirmed.value=false;saved.value=false;editContact.value=false;smsEntries.value=[];if(!targets.value.length)return;loading.value=true;
 try{const rows=await Promise.all(targets.value.map(async t=>({...t,...(await api.get(`/portal-migration/clients/${t.clientId}/notification-choices`,{params:{agencyId:t.agencyId}})).data})));if(own!==seq)return;
 entries.value=rows.map(entry=>({...entry,draft:{...entry.appointmentReplyTexts}}));data.value=rows[0];choices.value={};mixed.value=false;
 for(const c of data.value.categories){const values=new Set(rows.map(r=>r.choices[c.key]));choices.value[c.key]=values.size===1?[...values][0]:'';if(values.size>1)mixed.value=true;}
 if(props.learning)choices.value.insurance='off';
 }catch{if(own===seq)error.value='We could not load all family preferences. Try again before changing them.';}finally{if(own===seq)loading.value=false;}}
async function save(){if(busy.value||!confirmed.value||data.value.categories.some(c=>!choices.value[c.key]))return;const own=seq;busy.value=true;error.value='';saved.value=false;
 const snapshot={...choices.value};
 const appointmentTextChanges = new Map(appointmentTextAgencies.value.map(entry => [
   entry, Object.fromEntries(Object.entries(entry.draft).filter(([key, value]) => value !== entry.appointmentReplyTexts[key]))
 ]));
 try{const results=await Promise.allSettled(entries.value.map(async entry=>{const r=await api.put(`/portal-migration/clients/${entry.clientId}/notification-choices`,{agencyId:entry.agencyId,token:entry.token,preferences:{choices:snapshot,revision:entry.revision,version:entry.version,confirm:'yes',...(Object.keys(appointmentTextChanges.get(entry) || {}).length ? {appointmentReplyTexts:appointmentTextChanges.get(entry)} : {})}});entry.revision=r.data.revision;
 if (appointmentTextChanges.has(entry)) entry.appointmentReplyTexts = {...entry.draft};
 return r;}));
 if(own!==seq)return;const failed=results.filter(r=>r.status==='rejected').length;if(failed){error.value=`${failed} profile(s) could not be updated. The other profiles were saved. Reload preferences before trying again.`;confirmed.value=false;return;}
 saved.value=true;mixed.value=false;if(wantsTexts.value && !props.separateTextControls)await checkSms();else emit('saved');
 }finally{busy.value=false;}}
watch(()=>targets.value.map(t=>`${t.agencyId}:${t.clientId}`).join(','),load,{immediate:true});
onBeforeUnmount(()=>{seq++;});
</script>
<style scoped>
.family-notification-choices { padding: 18px; border: 1px solid #d6e3ef; border-radius: 12px; background: white; color: #173451; }
.channel-choices { display: grid; gap: 12px; margin-bottom: 16px; }
.channel-choices label { display: grid; grid-template-columns: minmax(0, 1fr) minmax(120px, 1fr); gap: 12px; align-items: center; }
.channel-choices small { display: block; margin-top: 2px; color: #52647c; }
.channel-choices select { min-height: 44px; min-width: 0; width: 100%; padding: 8px; border: 1px solid #aebed2; border-radius: 8px; background: white; color: inherit; font: inherit; }
fieldset { margin-bottom: 12px; }
fieldset label, .confirm { display: flex; align-items: center; gap: 8px; padding: 5px 0; }
input[type=checkbox] { width: 18px; height: 18px; flex: none; accent-color: #16457c; }
.confirm, details { margin-top: 16px; }
button { padding: 12px 16px; background: #16457c; color: white; border: 0; border-radius: 8px; font: 600 14px system-ui; cursor: pointer; }
p { line-height: 1.6; }
p[role=alert] { color: #a12727; }
.text-disclosure { padding: 14px; background: #f2f6fc; border-radius: 8px; }
@media (max-width: 440px) {
  .family-notification-choices { padding: 12px; }
  .channel-choices label { grid-template-columns: 1fr; gap: 4px; }
}
</style>
