<template>
  <details @toggle="onToggle">
    <summary>Review imported diagnosis errors</summary>
    <p>Open the protected review worklist for this practice. Each preview checks the current intake, its diagnosis order and its service-date coverage.</p>
    <label>Reviewed intake worklist <input type="file" accept=".json" :disabled="busy" @change="readFile" /></label>
    <button v-if="items.length" type="button" :disabled="busy" @click="run(false)">Check {{ items.length }} source lists</button>
    <button v-if="eligible" type="button" :disabled="busy" @click="run(true)">Correct {{ eligible }} eligible unsigned lists</button>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <table v-if="results.length"><thead><tr><th>Chart</th><th>Intake</th><th>List</th><th>Result</th></tr></thead>
      <tbody><tr v-for="r in results" :key="r.key"><td>{{ r.clientId }}</td><td>{{ r.draftId }}</td><td>{{ r.source }}</td><td>
        {{ labels[r.disposition] || 'Review required' }}
        <p v-if="r.requiresClinicalReview">Removing the invalid entries leaves no confirmed diagnosis. This intake requires clinical review.</p>
        <span v-if="r.reason"> · {{ r.reason.replaceAll('_',' ') }}</span>
        <span v-if="r.auditId"> · Audit #{{ r.auditId }}</span>
        <details v-if="r.diagnoses?.length"><summary>Proposed diagnosis order</summary>
          <ol><li v-for="d in r.diagnoses" :key="d.code || d.icd10Code || d.icd10_code">{{ d.code || d.icd10Code || d.icd10_code }} · {{ d.justification }}</li></ol>
        </details>
        <details v-if="r.disposition==='signed_amendment_required'"><summary>Review and sign this historical correction</summary>
          <p>The proposed order and justification above will amend this intake. The current chart diagnosis set is kept separately.</p>
          <label><input v-model="r.attested" type="checkbox" :disabled="busy" /> I reviewed these diagnoses and personally sign the amendment to this intake.</label>
          <button type="button" :disabled="busy || !r.attested" @click="signAmendment(r)">Sign this intake amendment</button>
        </details>
      </td></tr></tbody>
    </table>
  </details>
</template>
<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import api from '../../../services/api';
const props=defineProps({agencyId:{type:[Number,String],required:true}});
const labels={draft_correction:'Eligible unsigned correction',draft_corrected:'Correction saved',suggestion_only:'Suggested diagnoses only',signed_amendment_required:'Finalized intake requires a signed amendment',signed_historical:'Historical amendment signed',awaiting_supervisor:'Historical amendment signed and awaiting supervisor approval',review:'Review required',unverified:'Request unverified. Recheck the source list.'};
const items=ref([]),results=ref([]),busy=ref(false),message=ref(''),error=ref('');
const eligible=computed(()=>results.value.filter(x=>x.disposition==='draft_correction').length);
let generation=0;
function reset(){generation++;items.value=[];results.value=[];busy.value=false;message.value='';error.value='';}
watch(()=>props.agencyId,reset);
onBeforeUnmount(reset);
function onToggle(event){if(!event.target.open && !busy.value)reset();}
async function readFile(event){
  const file=event.target.files?.[0]; reset(); if(!file)return;
  const own=generation;
  try {
    if(file.size>2_000_000)throw Error('Choose the protected intake scope JSON.');
    const worklist=JSON.parse(await file.text());
    const list=worklist?.records;
    if(own!==generation)return;
    if(!Array.isArray(list) || list.some(row=>!Array.isArray(row?.proof)||typeof row.key!=='string'||!/^\d+:\d+:intake_(?:confirmed|suggested):\d+$/.test(row.key)))throw Error('Choose the reviewed intake scope JSON.');
    items.value=list.map(({key,proof})=>{
      const [agency,client,source,draft]=key.split(':');
      return {key,proof,agencyId:Number(agency),clientId:Number(client),draftId:Number(draft),source:source.slice(7)};
    }).filter(r=>r.agencyId===Number(props.agencyId));
    message.value=items.value.length ? 'Ready to check the selected practice.' : 'No reviewed records for this practice.';
  }catch(e){if(own===generation)error.value=e.message;}
  finally{event.target.value='';}
}
async function signAmendment(item){
  if(busy.value || !item.attested || item.disposition!=='signed_amendment_required')return;
  const own=generation;
  busy.value=true;error.value='';
  try{
    const {data}=await api.post(`/clients/${item.clientId}/intake-note/${item.draftId}/amendments`,{
      sourceHash:item.amendmentSourceHash,importRepairHash:item.sourceHash,reviewProof:item.proof,sections:[],attested:true,
      reason:'Correct administrative payer or service information imported in the diagnosis list. Retain the documented diagnoses and justification in their original order.'
    },{skipGlobalLoading:true});
    if(own!==generation)return;
    if(!data?.amendmentId || !data.contentHash)throw Error('The amendment was not confirmed.');
    item.disposition=data.awaitingSupervisor?'awaiting_supervisor':'signed_historical';
  }catch(e){if(own===generation){item.disposition='unverified';item.reason='refresh_before_retry';error.value=e.response?.data?.error?.message || 'Recheck this intake before retrying.';}}
  finally{if(own===generation){item.attested=false;busy.value=false;}}
}
async function run(apply){
  if(busy.value)return;
  const own=++generation;
  const selected=apply?results.value.filter(r=>r.disposition==='draft_correction'):[...items.value];
  if(!apply)results.value=[];
  busy.value=true;error.value='';
  try {
    for(const [index,item] of selected.entries()){
      if(own!==generation)return;
      message.value=`${apply?'Correcting':'Checking'} ${index+1} of ${selected.length}`;
      try{
        const {data}=await api.post(`/clients/${item.clientId}/intake-note/${item.draftId}/diagnosis-repair`,
          {agencyId:item.agencyId,source:item.source,reviewProof:item.proof,apply,...(apply?{sourceHash:item.sourceHash}:{})},{skipGlobalLoading:true});
        if(own!==generation)return;
        if(apply)Object.assign(item,data);
        else results.value.push({...item,...data});
      }catch(failure){
        if(own!==generation)return;
        const failureResult={disposition:'unverified',reason:failure.response?.status===403?'access_denied':'check_current_record'};
        if(apply)Object.assign(item,failureResult);else results.value.push({...item,...failureResult});
        if([401,429].includes(failure.response?.status)||!failure.response){error.value='Batch paused. Recheck the current records before another correction.';return;}
      }
    }
    message.value=apply?'Unsigned correction requests finished. See each receipt below.':'Preview complete.';
  }finally{if(own===generation)busy.value=false;}
}
</script>
<style scoped>
table { border-collapse:collapse; width:100% } th,td { padding:.3rem; border-bottom:1px solid #d7dfe4; text-align:left; vertical-align:top } button { margin:.35rem } summary { cursor:pointer } li { white-space:pre-wrap }
</style>
