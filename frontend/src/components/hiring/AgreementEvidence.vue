<template>
 <section class="agreement-evidence">
  <h3>Already have a signed agreement?</h3><p>Attach the signed copy or select the agreement already in Plotline. The original signature stays intact. Other pre-hire requirements remain on the checklist.</p>
  <button v-if="!open" type="button" @click="open=true;load()">Record signed agreement</button>
  <form v-else @submit.prevent="save">
   <label>Where is the agreement?<select v-model="mode"><option value="upload">Signed outside Plotline · upload PDF</option><option value="app">Already signed in Plotline</option></select></label>
   <template v-if="mode==='upload'"><label>Signed agreement PDF<input type="file" accept="application/pdf" required @change="file=$event.target.files[0]" /></label><a v-if="fileUrl" :href="fileUrl" target="_blank" rel="noopener">Review the attached signed PDF ↗</a><label>Actual signing date<input v-model="signedDate" type="date" required :max="today" /></label></template>
   <label v-else>Signed agreement<select v-model="signedDocumentId" required><option value="">Select a saved signed agreement</option><option v-for="doc in choices" :key="doc.id" :value="doc.id">{{ doc.title }} · #{{ doc.id }}</option></select><small v-if="!choices.length">No signed employment agreement was found for this person in this company. Upload the externally signed copy instead.</small></label>
   <label>Source or review notes<textarea v-model="note" required minlength="8" maxlength="2000" rows="3" placeholder="For example: signed through our previous system; reviewed the complete signed PDF." /></label>
   <label class="review"><input v-model="reviewed" type="checkbox" required /> I reviewed this signed agreement and confirmed it belongs to this applicant and company.</label>
   <p v-if="error" role="alert">{{ error }}</p><p v-if="message" role="status">{{ message }}</p>
   <button type="submit" :disabled="busy||!reviewed">{{ busy?'Recording…':'Save agreement evidence' }}</button><button type="button" :disabled="busy" @click="open=false">Close</button>
  </form>
 </section>
</template>
<script setup>
import {ref,watch,onBeforeUnmount} from 'vue';import api from '../../services/api';
const props=defineProps({userId:Number,agencyId:[Number,String]});const emit=defineEmits(['saved']);
const open=ref(false),mode=ref('upload'),file=ref(null),signedDate=ref(''),signedDocumentId=ref(''),note=ref(''),reviewed=ref(false),choices=ref([]),busy=ref(false),error=ref(''),message=ref('');
const fileUrl=ref('');
watch(file,value=>{if(fileUrl.value)URL.revokeObjectURL(fileUrl.value);fileUrl.value=value?URL.createObjectURL(value):'';});
onBeforeUnmount(()=>{if(fileUrl.value)URL.revokeObjectURL(fileUrl.value);});
const today=new Date().toLocaleDateString('en-CA');let generation=0;
watch(()=>[props.userId,props.agencyId],()=>{generation++;open.value=false;choices.value=[];file.value=null;mode.value='upload';signedDate.value='';signedDocumentId.value='';reviewed.value=false;note.value='';error.value='';message.value='';});
async function load(){const run=generation;try{const{data}=await api.get(`/hiring/candidates/${props.userId}/agreement-evidence-options`,{params:{agencyId:props.agencyId}});if(run===generation)choices.value=data;}catch{if(run===generation)error.value='Could not load saved agreements. Retry before selecting one.';}}
async function save(){if(busy.value||!reviewed.value)return;const run=generation;busy.value=true;error.value='';message.value='';try{
 const body=new FormData();body.append('reviewed','true');body.append('note',note.value);if(mode.value==='upload'){body.append('file',file.value);body.append('signedDate',signedDate.value);}else body.append('signedDocumentId',signedDocumentId.value);
 const{data}=await api.post(`/hiring/candidates/${props.userId}/agreement-evidence`,body,{params:{agencyId:props.agencyId}});if(run!==generation)return;message.value=data.message;emit('saved');
 }catch(e){if(run===generation)error.value=e.response?.data?.error?.message||'Could not save agreement evidence.';}finally{busy.value=false;}}
</script>
<style scoped>
.agreement-evidence{padding:24px;border:1px solid #d4e2da;border-radius:14px;background:#f4f8f5;margin:20px 0;color:#173e34}.agreement-evidence h3{margin:0 0 10px;color:inherit}.agreement-evidence p{max-width:850px;line-height:1.6}form{display:grid;gap:16px;max-width:850px}label{display:grid;gap:8px}input,select,textarea,button{font:inherit}input:not([type=checkbox]),select,textarea{padding:11px;border:1px solid #a9bfb1;border-radius:7px;background:white}.review{display:flex;align-items:flex-start}button{justify-self:start;padding:11px 16px;border:1px solid #173e34;border-radius:8px;background:#173e34;color:white;cursor:pointer}button:disabled{opacity:.5}[role=alert]{color:#9a3427}
</style>
