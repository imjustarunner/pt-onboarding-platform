<template>
 <section class="meeting-attempt-editor" aria-label="Meeting notification delivery">
  <h4>Invitation delivery</h4><p>Choose the invitation channels. Text delivery requires an available approved route and the recipient’s recorded consent.</p>
  <p v-if="error" role="alert">{{error}}</p>
  <label v-for="channel in available" :key="channel"><input type="checkbox" :checked="invitationChannels.includes(channel)" :disabled="disabled" @change="toggleInvitation(channel,$event.target.checked)" />{{channelName(channel)}}</label>
  <label><input type="checkbox" :checked="custom" :disabled="disabled" @change="change('notificationRules',$event.target.checked?[]:null)" />Customize each reminder attempt</label>
  <template v-if="custom"><fieldset v-for="(rule,index) in modelValue.notificationRules" :key="rule.id" :disabled="disabled"><legend>Reminder {{index+1}}</legend>
    <label>Minutes before the meeting<input type="number" :value="rule.offsetMinutes" min="1" max="10080" @change="update(index,{offsetMinutes:Number($event.target.value)})" /></label>
    <label v-for="channel in available" :key="channel"><input type="checkbox" :checked="rule.channels.includes(channel)" @change="toggleRule(index,channel,$event.target.checked)" />{{channelName(channel)}}</label>
    <label><input type="checkbox" :checked="rule.askConfirmation!==false" :disabled="modelValue.rsvpEnabled===false" @change="update(index,{askConfirmation:$event.target.checked})" />Request RSVP if still unanswered</label>
    <label>Message (optional)<textarea :value="rule.message" maxlength="1000" rows="2" @input="update(index,{message:$event.target.value})" /></label>
    <button type="button" @click="change('notificationRules',modelValue.notificationRules.filter((_,i)=>i!==index))">Remove reminder</button>
   </fieldset><button type="button" :disabled="disabled || modelValue.notificationRules.length>=12" @click="add">Add reminder</button></template>
  <p>After a decline, reminders stop. After an acceptance, reminders continue without asking for RSVP again.</p>
 </section>
</template>
<script setup>
import {computed,ref,watch} from 'vue';
import api from '../../services/api';
const props=defineProps({agencyId:Number,modelValue:{type:Object,default:()=>({})},disabled:Boolean,availableChannels:Array}),emit=defineEmits(['update:modelValue']);
const remote=ref(['email','in_app']),error=ref('');let sequence=0;
const available=computed(()=>props.availableChannels || remote.value),custom=computed(()=>Array.isArray(props.modelValue.notificationRules));
const invitationChannels=computed(()=>props.modelValue.invitationChannels || ['email','in_app']);
const channelName=channel=>({email:'Email',sms:'Text message',in_app:'In-app notification'}[channel] || channel);
const change=(key,value)=>emit('update:modelValue',{...props.modelValue,[key]:value});
function toggleInvitation(channel,on){change('invitationChannels',on?[...new Set([...invitationChannels.value,channel])]:invitationChannels.value.filter(value=>value!==channel));}
function update(index,patch){change('notificationRules',props.modelValue.notificationRules.map((rule,i)=>i===index?{...rule,...patch}:rule));}
function toggleRule(index,channel,on){const current=props.modelValue.notificationRules[index].channels;update(index,{channels:on?[...new Set([...current,channel])]:current.filter(value=>value!==channel)});}
function add(){change('notificationRules',[...props.modelValue.notificationRules,{id:crypto.randomUUID(),offsetMinutes:60,channels:[available.value[0] || 'in_app'],askConfirmation:true,message:''}]);}
watch(()=>[props.agencyId,props.availableChannels],async()=>{const own=++sequence;if(props.availableChannels || !props.agencyId)return;error.value='';try{const {data}=await api.get('/team-meetings/notification-channel-options',{params:{agencyId:props.agencyId},skipGlobalLoading:true,skipTeamMeetingAccess:true});if(own===sequence)remote.value=Array.isArray(data.availableChannels)?data.availableChannels:['email','in_app'];}catch{if(own===sequence)error.value='Could not verify text availability. Email and in-app options remain available.';}},{immediate:true});
</script>
<style scoped>
.meeting-attempt-editor{border:1px solid #c8d7e2;border-radius:10px;padding:14px;margin:12px 0}.meeting-attempt-editor label{display:flex;align-items:center;gap:8px;margin:10px 0}.meeting-attempt-editor fieldset{border:1px solid #c8d7e2;margin:12px 0;padding:12px;border-radius:8px}.meeting-attempt-editor textarea{font:inherit;width:100%;padding:8px}.meeting-attempt-editor input[type=number]{width:110px;padding:8px}.meeting-attempt-editor button{font:inherit;padding:8px}.meeting-attempt-editor p{font-size:13px}
</style>
