<script setup>
import {computed,ref,watch} from 'vue';
import api from '../../services/api';
import {prepareEmailPreview} from '../../utils/emailPreview.js';
const props=defineProps({appointmentId:Number,communicationId:Number,meetingType:{type:String,default:'team'},meetingId:Number});
const record=ref(null),error=ref(''),loading=ref(false),open=ref(false);let sequence=0;
const preview=computed(()=>prepareEmailPreview(record.value?.html,{allowBrandImages:true}));
async function show(){
 open.value=!open.value;if(!open.value||record.value)return;
 const own=++sequence;loading.value=true;error.value='';
 try{const {data}=await api.get(props.meetingId?`/team-meetings/notification-center/${props.meetingType}/${props.meetingId}/emails/${props.communicationId}`:`/appointments/${props.appointmentId}/communications/${props.communicationId}/email`,{skipGlobalLoading:true,skipTeamMeetingAccess:true});if(own===sequence)record.value=data;}
 catch(e){if(own===sequence)error.value=e.response?.data?.error?.message||'The saved email could not be opened.';}
 finally{if(own===sequence)loading.value=false;}
}
watch(()=>[props.appointmentId,props.communicationId,props.meetingType,props.meetingId],()=>{sequence++;record.value=null;open.value=false;loading.value=false;error.value='';});
</script>
<template><div class="saved-email"><button type="button" :aria-expanded="open" @click="show">{{open?'Hide email':'View sent email'}}</button><template v-if="open"><p v-if="loading" role="status">Opening saved email…</p><p v-if="error" role="alert">{{error}}</p><template v-if="record"><strong>{{record.subject}}</strong><p class="hint">Saved email. Action links and tracking images are disabled in this preview.</p><iframe v-if="preview.html" title="Saved notification email" sandbox="" referrerpolicy="no-referrer" :srcdoc="preview.html" /><p v-else class="plain">{{preview.text}}</p></template></template></div></template>
<style scoped>.saved-email{margin-top:6px}.saved-email button{font:inherit;font-size:12px;padding:5px 9px;border:1px solid #bcccdc;border-radius:6px;background:white;color:#193e68;cursor:pointer}.saved-email strong{display:block;margin-top:8px}.saved-email iframe{display:block;width:100%;height:540px;max-height:65vh;border:1px solid #dbe4ed;background:white;margin-top:8px}.plain{white-space:pre-wrap}.hint{font-size:12px;color:#64748b}</style>
