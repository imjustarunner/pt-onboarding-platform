<template>
 <section class="session-note-review" aria-label="Session note review">
  <p v-if="loading" role="status">Loading this session’s note…</p>
  <p v-if="error" role="alert">{{error}} <button type="button" @click="load">Retry</button></p>
  <template v-if="record">
   <p class="session-note-review__owner">Viewing the note assigned to <strong>{{record.providerName}}</strong><span v-if="record.relationship==='supervisor'"> · Your supervisee</span><span v-else-if="record.relationship==='administrator'"> · Administrator review</span>. This view preserves the provider’s authorship.</p>
   <button v-if="record.note" type="button" @click="opened=!opened">{{opened?'Hide note':record.note.signed?'Open signed note':'Open note'}}</button>
   <button v-else-if="record.draft" type="button" @click="opened=!opened">{{opened?'Hide draft':'Open draft'}}</button>
   <details v-else-if="record.canDocumentForRenderer">
    <summary>Write a note for this encounter</summary>
    <form @submit.prevent="saveCoveringDraft">
     <p>You will be the writer. {{record.providerName}} remains the treating clinician. Review your saved note before signing it.</p>
     <label v-for="field in fields" :key="field">{{field}}<textarea v-model="narrative[field]" rows="3" required :disabled="saving" /></label>
     <button type="submit" :disabled="saving || fields.some(key=>!narrative[key]?.trim())">Save unsigned note</button>
    </form>
   </details>
   <p v-else>No note or draft has been saved for this session.</p>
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
const fields=['Subjective','Objective','Assessment','Plan','Medical necessity'];
const narrative=ref({}),saving=ref(false);
watch(()=>[props.agencyId,props.clinicalSessionId],()=>{narrative.value={};saving.value=false;});
async function saveCoveringDraft(){
 const own=generation;
 if(saving.value || !record.value?.canDocumentForRenderer || fields.some(key=>!narrative.value[key]?.trim()))return;
 saving.value=true;error.value='';
 try{
  const {data}=await api.post(`/clinical-data/sessions/${props.clinicalSessionId}/notes`,{documentForRenderer:true,agencyId:Number(props.agencyId),title:'Progress note',noteType:'PROGRESS_NOTE',notePayload:JSON.stringify({sections:{...narrative.value}})},{skipGlobalLoading:true});
  if(own!==generation)return;
  if(!data?.note?.id)throw Error('The saved note could not be confirmed.');
  narrative.value={};saving.value=false;await load();
  if(Number(record.value?.note?.id)===Number(data.note.id))opened.value=true;
 }catch(e){if(own===generation)error.value=e.response?.data?.error?.message || e.message || 'Could not save the note.';}
 finally{if(own===generation)saving.value=false;}
}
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
