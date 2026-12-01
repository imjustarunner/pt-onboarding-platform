<script setup>
import {onBeforeUnmount,ref,watch} from 'vue';
import api from '../../services/api';
const props=defineProps({appointmentId:{type:Number,required:true},editable:Boolean});
const emit=defineEmits(['changed']);
const room=ref(null),url=ref(''),replacement=ref(''),editing=ref(false),generating=ref(false),confirm=ref(false),busy=ref(false),error=ref(''),notice=ref('');let generation=0;
const endpoint=()=>`/appointments/${props.appointmentId}/virtual-room`;
async function run(action){if(busy.value)return;busy.value=true;error.value='';const version=generation;try{await action(version);}catch(e){if(version===generation)error.value=e.response?.data?.error?.message||'Could not update the virtual room. Try again.';}finally{if(version===generation)busy.value=false;}}
async function load(){const version=++generation;room.value=null;url.value='';editing.value=false;generating.value=false;confirm.value=false;notice.value='';busy.value=false;await run(async()=>{const {data}=await api.get(endpoint(),{skipGlobalLoading:true});if(version===generation)room.value=data;});}
function prepare(){return run(async v=>{const {data}=await api.post(`${endpoint()}/prepare`,{}, {timeout:60000});if(v===generation){room.value=data;notice.value='The room is ready for this client’s sessions.';emit('changed');}});}
function reveal(){return run(async v=>{const {data}=await api.get(endpoint(),{params:{reveal:1},skipGlobalLoading:true});if(v===generation)url.value=data.url||'';});}
function save(){if(!confirm.value)return;return run(async v=>{const {data}=await api.put(endpoint(),{url:replacement.value,revision:room.value.revision,confirmFuture:true});if(v===generation){room.value=data;url.value='';editing.value=false;confirm.value=false;notice.value='Future visits and reminders will use your Doxy link. Earlier visits retain their saved room.';emit('changed');}});}
function regenerate() {
  return run(async version => {
    const { data } = await api.post(`${endpoint()}/regenerate`, { revision:room.value.revision, confirmFuture:true }, {timeout:60000});
    if (version !== generation) return;
    room.value = data;
    url.value = '';
    generating.value = false;
    notice.value = data.previousRoomNeedsReview
      ? 'The new link is ready. Google did not confirm that the previous room closed.'
      : 'The new guest link is ready for this appointment and future visits in its series.';
    emit('changed');
  });
}
async function copy(){try{await navigator.clipboard.writeText(url.value);notice.value='Link copied.';}catch{error.value='Copy the revealed link manually.';}}
watch(()=>props.appointmentId,load,{immediate:true});onBeforeUnmount(()=>generation++);
</script>
<template>
  <div v-if="room?.available||error" class="virtual-room">
    <p v-if="room?.available"><strong>{{room.type==='doxy'?'Doxy room':'Google Meet room'}}</strong><br /><small>{{room.scopeLabel}} · {{room.ready?'Ready':'Preparing needed'}}</small></p>
    <button v-if="room?.available&&!room.ready" type="button" :disabled="busy" @click="prepare">{{busy?'Preparing…':'Prepare room for this client'}}</button>
    <template v-if="room?.ready&&room.canReveal">
      <button v-if="!url" type="button" :disabled="busy" @click="reveal">Reveal meeting link</button>
      <div v-else class="room-link"><a :href="url" target="_blank" rel="noopener noreferrer">Join session</a><button type="button" @click="copy">Copy link</button><small>{{url}}</small></div>
      <button v-if="editable && room.canUseDoxy !== false" type="button" :disabled="busy" @click="editing=!editing;confirm=false">{{editing?'Keep current room':'Use my Doxy link'}}</button>
    </template>
    <button v-if="room?.available && room.canReplace && room.type==='google_meet'" type="button" :disabled="busy" @click="generating=!generating">{{ generating ? 'Keep current link' : 'Generate new Google Meet link' }}</button>
    <section v-if="generating">
      <p>{{ room.recurring ? 'Future visits in this series will use the new link.' : 'This appointment will use the new link.' }} Share it again with anyone who already received the previous link.</p>
      <button type="button" :disabled="busy" @click="regenerate">Confirm and generate</button>
    </section>
    <p v-if="room?.ready&&!room.canReveal"><small>Prepared for the assigned provider. Send the link to an authorized client or guardian from Notifications.</small></p>
    <form v-if="editing" @submit.prevent="save"><label>Your Doxy room<input v-model="replacement" type="url" placeholder="https://doxy.me/your-room" required :disabled="busy" /></label><label class="room-confirm"><input v-model="confirm" type="checkbox" :disabled="busy" />{{room.recurring?'Use this link for all future visits in this client’s series and their future reminders.':'Use this link for this appointment and its future reminders.'}}</label><button :disabled="busy||!confirm">Save future meeting link</button></form>
    <p v-if="notice" role="status">{{notice}}</p><p v-if="error" role="alert">{{error}} <button type="button" :disabled="busy" @click="load">Reload room</button></p>
  </div>
</template>
<style scoped>
.virtual-room{font-size:13px;min-width:0}.virtual-room p{margin:7px 0}.virtual-room button,.virtual-room input[type=url]{font:inherit;border:1px solid #bdcfe2;border-radius:8px;background:var(--bg-card,#fff);color:inherit;padding:8px 10px;margin:4px 4px 4px 0}.virtual-room button{cursor:pointer}.room-link{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.room-link small{width:100%;overflow-wrap:anywhere}label{display:grid;gap:6px;margin:10px 0}.room-confirm{display:flex;align-items:flex-start}p[role=alert]{color:#a32626}
</style>
