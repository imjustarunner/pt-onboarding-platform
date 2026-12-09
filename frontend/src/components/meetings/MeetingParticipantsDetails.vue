<template>
 <section class="participant-details"><h4>Participants</h4><p v-if="receipt" role="status">{{receipt}}</p><p v-if="error" class="error">{{ error }}</p>
 <div v-for="person in participants" :key="person.id" class="participant-row"><div><strong>{{ person.name }}</strong><small v-if="rsvpEnabled || person.rsvp !== 'pending'" class="rsvp-badge" :class="`rsvp-${person.rsvp || 'pending'}`">{{ person.rsvp === 'accepted' ? 'Confirmed' : person.rsvp === 'declined' ? 'Declined' : person.rsvp === 'maybe' ? 'Maybe' : 'Awaiting RSVP' }}{{ person.isHost ? ' · Host' : '' }}</small><small v-if="person.rsvp_decline_reason">Reason: {{person.rsvp_decline_reason}}</small><small v-if="person.compensation">{{ person.compensation }}</small></div>
 <label><input type="checkbox" :checked="!!person.is_required" :disabled="!canEdit || saving || person.openResponseOnly" @change="save(person,'is_required',$event.target.checked)" /> Mandatory</label>
 <label><input type="checkbox" :checked="person.isHost || !!person.is_cohost" :disabled="!canEdit || saving || person.isHost || person.openResponseOnly || person.trainingWalkIn" @change="save(person,'is_cohost',$event.target.checked)" /> Co-host</label>
 <button v-if="canEdit && Number(person.trainingSeconds)>0" type="button" :disabled="saving" @click="save(person)">Recheck training pay</button>
 <label v-if="rsvpEnabled && Number(person.id) === viewerId">My RSVP <select :value="person.rsvp || 'pending'" :disabled="saving" @change="rsvp($event.target.value)"><option value="pending" disabled>Awaiting RSVP</option><option value="accepted">Attending</option><option value="maybe">Maybe</option><option value="declined">Not attending</option></select></label>
 </div></section>
</template>
<script setup>
import { ref, watch } from 'vue';import api from '../../services/api';
const emit=defineEmits(['updated']);
const props=defineProps({eventId:{type:[Number,String],required:true}}),participants=ref([]),rsvpEnabled=ref(true),canEdit=ref(false),viewerId=ref(0),saving=ref(false),error=ref(''),receipt=ref('');
watch(()=>props.eventId,async(id)=>{if(!Number(id))return;try{const{data}=await api.get(`/team-meetings/${id}/participants`,{skipGlobalLoading:true});participants.value=data.participants||[];canEdit.value=!!data.canEdit;rsvpEnabled.value=data.rsvpEnabled!==false;viewerId.value=Number(data.viewerId || 0);}catch(e){error.value=e.response?.data?.error?.message||'Could not load participants.';}},{immediate:true});
async function save(person,key,value) {
 saving.value=true; error.value=''; receipt.value='';
 try {
  const next={...person,[key]:value};
  const body=key ? {isRequired:!!next.is_required,isCohost:!!next.is_cohost} : {recheckTrainingPay:true};
  const {data}=await api.put(`/team-meetings/${props.eventId}/participants/${person.id}`,body);
  if(key) person[key]=value;
  if(data?.trainingClaim) {
   const status=String(data.trainingClaim).replaceAll('_',' ');
   receipt.value=data.trainingClaim==='submitted' ? `Recorded attendance for ${person.name} was submitted for payroll review.` : `${person.name} · ${status}.`;
  }
  emit('updated');
 } catch(e) {error.value=e.response?.data?.error?.message || 'Could not update participant.';}
 finally {saving.value=false;}
}
async function rsvp(response){if(!rsvpEnabled.value)return;saving.value=true;error.value='';try{await api.post(`/team-meetings/${props.eventId}/my-rsvp`,{response});const person=participants.value.find(p=>Number(p.id)===viewerId.value);if(person)person.rsvp=response;emit('updated');window.dispatchEvent(new CustomEvent('meeting-rsvp-changed'));}catch(e){error.value=e.response?.data?.error?.message||'Could not save your RSVP.';}finally{saving.value=false;}}
</script>
<style scoped>
.participant-row .rsvp-badge { display:inline-block; padding:3px 8px; border-radius:12px; font-weight:700; }.participant-row .rsvp-accepted{background:#d1fae5;color:#065f46}.participant-row .rsvp-declined{background:#fee2e2;color:#991b1b}.participant-row .rsvp-pending{background:#fef3c7;color:#92400e}

.participant-details{border:1px solid #dce5e9;border-radius:10px;padding:12px;margin:10px 0}.participant-row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:10px 0;border-top:1px solid #e5ebef}.participant-row>div{flex:1;min-width:180px}.participant-row small{display:block;color:#546b76;margin-top:3px}
</style>
