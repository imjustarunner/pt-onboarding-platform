<template>
  <section v-if="meetings.length || error" class="meeting-time-queue" aria-label="Meeting time to finalize">
    <h3>Meeting time to finalize</h3><p>Confirm attendance for your in-person CPA or mentorship meetings.</p>
    <p v-if="error" role="alert">{{error}} <button type="button" @click="load">Retry</button></p>
    <article v-for="meeting in meetings" :key="meeting.id"><div><strong>{{meeting.title}}</strong><p>{{when(meeting)}} · {{meeting.location || 'Meeting point not recorded'}}</p></div><InPersonMeetingFinalizer :event-id="Number(meeting.id)" @saved="saved" /></article>
  </section>
</template>
<script setup>
import { onActivated, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '../../store/auth';
import api from '../../services/api';
import { parseScheduleUtcInstant } from '../../utils/scheduleEventInstants';
import InPersonMeetingFinalizer from './InPersonMeetingFinalizer.vue';
const auth=useAuthStore(),meetings=ref([]),error=ref(''),emit=defineEmits(['saved']);
let version=0,lastLoad=0;
async function load(){lastLoad=Date.now();const current=++version;meetings.value=[];error.value='';if(!auth.user?.id)return;try{const {data}=await api.get('/team-meetings/in-person-finalizations',{skipGlobalLoading:true,skipTeamMeetingAccess:true});if(current===version)meetings.value=data.meetings || [];}catch{if(current===version)error.value='Could not load pending meeting time.';}}
function saved(data){void load();emit('saved',data);}
const when=meeting=>parseScheduleUtcInstant(meeting.startAt)?.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:meeting.timeZone}) || '';
onMounted(load);onActivated(()=>{if(Date.now()-lastLoad>10000)void load();});watch(()=>auth.user?.id,load);
</script>
<style scoped>
.meeting-time-queue{border:1px solid #9dbbad;background:var(--bg-primary,#f2f8f5);padding:18px;border-radius:12px;margin:12px 0}.meeting-time-queue article{display:flex;gap:18px;align-items:center;justify-content:space-between;flex-wrap:wrap;border-top:1px solid #c8d9d0;padding:12px 0}.meeting-time-queue h3,.meeting-time-queue p{margin:6px 0}
</style>
