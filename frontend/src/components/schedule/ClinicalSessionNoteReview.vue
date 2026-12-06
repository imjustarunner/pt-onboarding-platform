<template>
 <section class="session-note-review" aria-label="Session note review">
  <p v-if="loading" role="status">Loading this session’s note…</p>
  <p v-if="error" role="alert">{{error}} <button type="button" @click="load">Retry</button></p>
  <template v-if="record">
   <p class="session-note-review__owner">Viewing the note assigned to <strong>{{record.providerName}}</strong><span v-if="record.relationship==='supervisor'"> · Your supervisee</span><span v-else-if="record.relationship==='administrator'"> · Administrator review</span>. This view preserves the provider’s authorship.</p>
   <button v-if="record.note" type="button" @click="opened=!opened">{{opened?'Hide note':record.note.signed?'Open signed note':'Open note'}}</button>
   <button v-else-if="record.draft" type="button" @click="opened=!opened">{{opened?'Hide draft':'Open draft'}}</button>
   <p v-else>No note or draft has been saved for this session. The assigned provider can start it from their schedule.</p>
   <ClientChartCompletedNote v-if="opened && record.note" :note-id="record.note.id" :agency-id="agencyId" />
   <article v-else-if="opened && record.draft" aria-label="Read-only session draft">
    <p>Draft · Not signed</p>
    <section v-for="(body,title) in draftSections" :key="title"><h4>{{title}}</h4><p class="session-note-review__text">{{text(body)}}</p></section>
   </article>
  </template>
 </section>
</template>
<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import api from '../../services/api';
import ClientChartCompletedNote from '../admin/clientChart/ClientChartCompletedNote.vue';
const props=defineProps({agencyId:[Number,String],clinicalSessionId:[Number,String],active:{type:Boolean,default:true}});
const record=ref(null),loading=ref(false),error=ref(''),opened=ref(false);let generation=0;
const draftSections=computed(()=>record.value?.draft?.output?.sections || { 'Session narrative':record.value?.draft?.inputText || 'No narrative saved.' });
const text=value=>typeof value==='string'?value:JSON.stringify(value,null,2);
async function load(){
 const run=++generation;record.value=null;opened.value=false;error.value='';loading.value=false;
 if(!props.active||!Number(props.clinicalSessionId)||!Number(props.agencyId))return;
 loading.value=true;
 try{const {data}=await api.get(`/clinical-data/sessions/${props.clinicalSessionId}/note-review`,{params:{agencyId:Number(props.agencyId)},skipGlobalLoading:true});if(run===generation)record.value=data;}
 catch(e){if(run===generation)error.value=e.response?.data?.error?.message || 'This session note could not be loaded.';}
 finally{if(run===generation)loading.value=false;}
}
watch(()=>[props.agencyId,props.clinicalSessionId,props.active],load,{immediate:true});
onBeforeUnmount(()=>{generation++;});
</script>
<style scoped>
.session-note-review{padding:18px}.session-note-review__owner{padding:12px 16px;border:1px solid #c9dbe7;border-radius:10px;background:#f1f7fa;line-height:1.5}.session-note-review__text{white-space:pre-wrap;line-height:1.6}button{padding:10px 14px;border:1px solid #a5becf;border-radius:8px;background:white;color:#164a71;font:inherit;cursor:pointer}
</style>
