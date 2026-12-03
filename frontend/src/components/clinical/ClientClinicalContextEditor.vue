<template>
  <section class="clinical-context" aria-label="Current clinical context">
    <h3>Presenting problem and diagnoses</h3>
    <template v-if="!editing">
      <p>{{ presentingProblem || 'No presenting problem recorded.' }}</p>
      <button type="button" :disabled="disabled || busy" @click="open">Edit presenting problem or diagnoses</button>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <form v-if="editing" @submit.prevent="save">
      <p>Saved changes are used for future notes. Review each diagnosis and its justification.</p>
      <label>Presenting problem<textarea v-model="problem" rows="4" maxlength="16000" :disabled="busy" /></label>
      <ClinicalDiagnosisSearch v-model="query" :agency-id="agencyId" show-common @select="addDiagnosis" />
      <article v-for="(diagnosis,index) in diagnoses" :key="diagnosis.icd10Code">
        <strong>{{ diagnosis.icd10Code }} · {{ diagnosis.description }}</strong>
        <button v-if="index" type="button" :disabled="busy" @click="diagnoses.unshift(...diagnoses.splice(index,1))">Make primary</button>
        <span v-else>Primary</span>
        <button type="button" :disabled="busy" @click="diagnoses.splice(index,1)">Remove</button>
        <label>Clinical justification<textarea v-model="diagnosis.justification" required rows="3" maxlength="16000" :disabled="busy" /></label>
      </article>
      <button type="submit" :disabled="busy">{{ busy ? 'Saving…' : 'Save to client file' }}</button>
      <button type="button" :disabled="busy" @click="editing=false">Cancel</button>
    </form>
    <p v-if="notice" role="status">{{ notice }}</p>
  </section>
</template>
<script setup>
import { ref,watch,onBeforeUnmount } from 'vue';
import api from '../../services/api';
import ClinicalDiagnosisSearch from './ClinicalDiagnosisSearch.vue';
const props=defineProps({agencyId:[Number,String],clientId:[Number,String],presentingProblem:String,disabled:Boolean});
const emit=defineEmits(['saved']);
const editing=ref(false),busy=ref(false),problem=ref(''),diagnoses=ref([]),query=ref(''),revision=ref(0),error=ref(''),notice=ref('');
let sequence=0;
watch(()=>[props.agencyId,props.clientId],()=>{sequence++;editing.value=false;busy.value=false;error.value='';notice.value='';});
onBeforeUnmount(()=>sequence++);
function addDiagnosis(row){if(!diagnoses.value.some(d=>d.icd10Code===row.code))diagnoses.value.push({icd10Code:row.code,description:row.description,justification:''});query.value='';}
async function open(){
 const own=++sequence;busy.value=true;error.value='';notice.value='';
 try{
  const {data}=await api.get(`/medical-billing/clients/${props.clientId}/clinical-context`,{params:{agencyId:props.agencyId},skipGlobalLoading:true});
  if(own!==sequence)return;
  revision.value=data.revision;problem.value=data.presentingProblem ?? props.presentingProblem ?? '';
  diagnoses.value=data.diagnoses.map(d=>({icd10Code:d.icd10_code,description:d.description || '',justification:d.justification || ''}));
  editing.value=true;
 }catch(e){if(own===sequence)error.value=e.response?.data?.error?.message || 'Could not load the current clinical context.';}
 finally{if(own===sequence)busy.value=false;}
}
async function save(){
 const own=sequence;busy.value=true;error.value='';
 try{
  const {data}=await api.patch(`/medical-billing/clients/${props.clientId}/clinical-context`,{
   agencyId:Number(props.agencyId),revision:revision.value,presentingProblem:problem.value,
   diagnoses:diagnoses.value.map((d,index)=>({...d,isPrimary:index===0}))
  },{skipGlobalLoading:true});
  if(own!==sequence)return;
  emit('saved',data);editing.value=false;notice.value='Clinical context saved for future notes.';
 }catch(e){if(own===sequence)error.value=e.response?.data?.error?.message || 'Could not save the clinical context.';}
 finally{if(own===sequence)busy.value=false;}
}
</script>
<style scoped>
.clinical-context{border:1px solid #cbdbe6;border-radius:10px;padding:14px;margin:12px 0;background:#f5f9fc;color:#193a54}h3{margin:0 0 8px}label{display:grid;gap:6px;margin:12px 0}textarea{font:inherit;width:100%;box-sizing:border-box;padding:10px;border:1px solid #a9bdcf;border-radius:7px}button{font:inherit;border:1px solid #a9bdcf;border-radius:7px;padding:8px 12px;background:white;color:inherit;cursor:pointer;margin-right:8px}article{padding:10px 0;border-top:1px solid #cbdbe6}span{margin:0 8px;font-weight:600}
</style>
