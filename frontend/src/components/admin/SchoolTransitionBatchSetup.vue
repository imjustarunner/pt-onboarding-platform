<template>
  <details class="school-batch">
    <summary>Set school transition dates for several providers</summary>
    <p>The date controls when booked EHR appointments appear in SchoolCareBridge. It does not change provider login permissions. Canceling an appointment keeps the client’s standing school place.</p>
    <button type="button" :disabled="busy || !providers.length" @click="useRequestedRoster">Select November 30 rollout names</button>
    <ul v-if="unmatched.length"><li v-for="match in unmatched" :key="match.label">{{ match.label }} — {{ match.status === 'ambiguous' ? 'more than one match; choose the full name below' : 'not matched in this practice; review the roster' }}</li></ul>
    <label>School transition effective date<input v-model="effectiveDate" type="date" :disabled="busy" @input="invalidate" /></label>
    <fieldset :disabled="busy"><legend>Providers to review</legend><label v-for="provider in providers" :key="provider.id"><input v-model="selected" type="checkbox" :value="Number(provider.id)" @change="invalidate" />{{ [provider.first_name,provider.last_name].filter(Boolean).join(' ') }} · #{{ provider.id }}</label></fieldset>
    <button type="button" :disabled="busy || !selected.length || !effectiveDate" @click="preview">Review schools and dates</button>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="plan">
      <ul><li v-for="row in plan.rows" :key="`${row.providerId}:${row.schoolId}`"><strong>{{ row.providerName }}</strong> · {{ row.schoolName || 'No school' }} · {{ row.status === 'ready' ? effectiveDate : row.status.replaceAll('_',' ') }}<span v-if="row.message"> — {{ row.message }}</span></li></ul>
      <label><input v-model="reviewed" type="checkbox" :disabled="busy || saved" />I reviewed these providers, their schools, and the effective date.</label>
      <button type="button" :disabled="busy || !reviewed || !plan.ready || saved" @click="apply">{{ busy ? 'Saving school dates…' : `Save ${plan.ready} school transition dates` }}</button>
      <p v-if="saved" role="status">Saved {{ plan.saved }} school dates. {{ plan.blocked }} need follow-up. Providers with no school assignment were skipped.</p>
    </template>
  </details>
</template>
<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import sharedApi from '../../services/api';
import { transitionRequestScope } from '../../utils/transitionRequestScope.js';
import { matchSchoolCutoverProviders, schoolCutoverDate } from '../../utils/schoolCutoverRoster.js';
const props=defineProps({agencyId:{type:[Number,String],required:true},providers:{type:Array,default:()=>[]}});
const emit=defineEmits(['busy','saved']);
const api=transitionRequestScope(sharedApi,()=>props.agencyId);
const selected=ref([]),effectiveDate=ref(schoolCutoverDate),unmatched=ref([]),plan=ref(null),reviewed=ref(false),busy=ref(false),saved=ref(false),error=ref('');let version=0;
const invalidate=()=>{plan.value=null;reviewed.value=false;saved.value=false;error.value='';};
function useRequestedRoster(){const matches=matchSchoolCutoverProviders(props.providers);selected.value=matches.filter(match=>match.providerId).map(match=>match.providerId);unmatched.value=matches.filter(match=>!match.providerId);effectiveDate.value=schoolCutoverDate;invalidate();}
async function run(action){if(busy.value)return;const current=version;busy.value=true;emit('busy',true);error.value='';try{await action(current);}catch(e){if(current===version)error.value=e.response?.data?.error?.message||'School dates could not be saved. Review the batch before retrying.';}finally{if(current===version){busy.value=false;emit('busy',false);}}}
const payload=()=>({agencyId:Number(props.agencyId),providerIds:[...selected.value],effectiveDate:effectiveDate.value});
async function preview(){await run(async current=>{const response=await api.post('/school-appointment-transition/batch/preview',payload(),{timeout:180000});if(current===version){plan.value=response.data;reviewed.value=false;saved.value=false;}});}
async function apply(){if(!reviewed.value||!plan.value?.fingerprint)return;await run(async current=>{const response=await api.post('/school-appointment-transition/batch/apply',{...payload(),fingerprint:plan.value.fingerprint,reviewed:true},{timeout:300000});if(current===version){plan.value=response.data;saved.value=true;emit('saved',response.data);}});}
watch(()=>props.agencyId,()=>{version++;selected.value=[];unmatched.value=[];busy.value=false;emit('busy',false);invalidate();});
onBeforeUnmount(()=>{version++;emit('busy',false);});
</script>
<style scoped>
.school-batch{margin:16px 0;padding:16px;border:1px solid #cad9e3;border-radius:12px;background:var(--bg-primary,#fff)}summary{font-weight:700;cursor:pointer}p,li{font-size:.9rem;line-height:1.5}fieldset{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;max-height:240px;overflow:auto;margin:14px 0;border:1px solid #cad9e3;border-radius:8px}label{display:flex;align-items:center;gap:8px;font-size:.9rem;margin:8px 0}button,input{font:inherit}button{padding:9px 14px;border:1px solid #8da8ba;border-radius:8px;background:var(--bg-primary,#fff);color:inherit;cursor:pointer}button:disabled{opacity:.5;cursor:default}[role=alert]{color:#b02b2b}
</style>
