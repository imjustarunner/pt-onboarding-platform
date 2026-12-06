<template>
 <details v-if="!preview" class="guardian-reminder-schedule" @toggle="opened">
  <summary>{{ft('My appointment reminder schedule')}}</summary>
  <p>{{ft('Choose your own reminder timing and channels for this client. Your choices override the provider’s reminder schedule, including when provider reminders are off. Other recipients keep their own settings.')}}</p>
  <p>{{ft('Confirmation, cancellation, and new-time requests remain available in your appointment portal even when reminders are off. School sessions keep their absence-reporting options.')}}</p>
  <p v-if="loading" role="status">{{ft('Loading your reminder choices…')}}</p><p v-if="error" role="alert">{{error}}</p>
  <template v-if="preferences"><label>{{ft('My reminders')}}<select v-model="mode"><option value="inherit">{{ft('Use the provider’s schedule')}}</option><option value="custom">{{ft('Use my own schedule')}}</option><option value="off">{{ft('No appointment reminders for me')}}</option></select></label>
   <fieldset v-for="(rule,index) in mode==='custom'?rules:[]" :key="rule.id"><legend>{{ft('Reminder')}} {{index+1}}</legend>
    <label>{{ft('Minutes before the appointment')}}<input type="number" min="5" max="10080" v-model.number="rule.offsetMinutes" /></label>
    <label v-for="channel in preferences.availableChannels || []" :key="channel"><input type="checkbox" :value="channel" v-model="rule.channels" />{{ft(channelName(channel))}}</label>
    <button type="button" @click="rules.splice(index,1)">{{ft('Remove reminder')}}</button>
   </fieldset>
   <button v-if="mode==='custom'" type="button" :disabled="rules.length>=12" @click="add">{{ft('Add reminder')}}</button>
   <p>{{ft('Texts require recorded consent and an approved text route. A reminder will ask you to confirm only while your appointment is unconfirmed.')}}</p>
   <button type="button" :disabled="saving || loading" @click="save">{{saving?ft('Saving…'):ft('Save my reminder schedule')}}</button>
  </template><p v-if="notice" role="status">{{notice}}</p>
 </details>
</template>
<script setup>
import {ref,watch} from 'vue';
import api from '../../services/api';
import {useFamilyLocale} from '../../composables/useFamilyLocale';
const {ft}=useFamilyLocale();
const props=defineProps({clientId:{type:Number,required:true},agencyId:Number,preview:Boolean}),emit=defineEmits(['saved']);
const loading=ref(false),saving=ref(false),error=ref(''),notice=ref(''),preferences=ref(null),mode=ref('inherit'),rules=ref([]);let sequence=0;
const path=()=>`/guardian-portal/clients/${props.clientId}/reminder-preferences`;
async function load(){const own=++sequence;loading.value=true;error.value='';try{const {data}=await api.get(path(),{params:{agencyId:props.agencyId},skipGlobalLoading:true});if(own!==sequence)return;preferences.value=data;mode.value=data.reminderLead?.mode || 'inherit';rules.value=JSON.parse(JSON.stringify(data.reminderLead?.rules || []));}catch(e){if(own===sequence)error.value=e.response?.data?.error?.message || ft('Could not load your reminder choices.');}finally{if(own===sequence)loading.value=false;}}
function opened(event){if(event.target.open&&!preferences.value&&!loading.value)void load();}
function add(){rules.value.push({id:crypto.randomUUID(),offsetMinutes:60,channels:[(preferences.value.availableChannels || [])[0] || 'in_app']});}
async function save(){const context=[props.clientId,props.agencyId].join(':');saving.value=true;error.value='';notice.value='';try{const {data}=await api.put(path(),{...preferences.value,channels:mode.value==='custom'?Object.fromEntries(['in_app','email','sms'].map(channel=>[channel,rules.value.some(rule=>rule.channels.includes(channel))])):preferences.value.channels,agencyId:props.agencyId,optionalRemindersEnabled:mode.value!=='off',reminderLead:{mode:mode.value,...(mode.value==='custom'?{rules:rules.value}: {})}},{skipGlobalLoading:true});if(context!==[props.clientId,props.agencyId].join(':'))return;preferences.value=data;emit('saved',data);notice.value=ft('Your reminder schedule is saved. It applies only to your notifications.');}catch(e){error.value=e.response?.data?.error?.message || ft('Could not save your reminder schedule.');}finally{saving.value=false;}}
const channelName=channel=>({email:'Email',sms:'Text message',in_app:'In-app notification'}[channel] || channel);
watch(()=>[props.clientId,props.agencyId],()=>{++sequence;preferences.value=null;error.value='';notice.value='';});
</script>
<style scoped>
.guardian-reminder-schedule{margin:12px 0;padding:14px;border:1px solid #bdcdd8;border-radius:10px}.guardian-reminder-schedule summary{font-weight:650;cursor:pointer}.guardian-reminder-schedule label{display:flex;gap:8px;align-items:center;margin:10px 0}.guardian-reminder-schedule fieldset{margin:12px 0;border:1px solid #bdcdd8;border-radius:8px}.guardian-reminder-schedule input,.guardian-reminder-schedule select,.guardian-reminder-schedule button{font:inherit;padding:8px;max-width:100%}.guardian-reminder-schedule p{font-size:14px}.guardian-reminder-schedule [role=alert]{color:#a32319}
</style>
