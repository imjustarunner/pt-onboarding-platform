<template>
  <Teleport to="body"><div class="draft-review-backdrop" @click.self="$emit('close')"><section class="draft-review" role="dialog" aria-modal="true" aria-label="Review saved draft">
    <header><h2>Review saved draft</h2><button type="button" @click="$emit('close')">Close</button></header>
    <p>This note is a draft. You are viewing the latest saved copy; its author continues editing.</p>
    <button type="button" :disabled="loading" @click="load">{{loading?'Loading…':'Refresh saved draft'}}</button>
    <p v-if="error" role="alert">{{error}}</p>
    <template v-if="draft"><p>Saved {{draft.updatedAt}} · {{draft.serviceCode}} · {{draft.dateOfService}}</p>
      <section v-for="(body,title) in draft.sections" :key="title"><h3>{{title}}</h3><p>{{body}}</p></section>
      <section v-for="section in assessmentSections" :key="section.title"><h3>{{ section.title }}</h3><p>{{ section.body }}</p></section>
      <p v-if="!Object.keys(draft.sections || {}).length">The author has started this draft and has not saved note sections yet.</p>
    </template>
  </section></div></Teleport>
</template>
<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import api from '../../services/api';
import {formatMentalStatusExamLines,formatRiskAssessmentText,formatMedicationsText} from '../../utils/noteAidUiHelpers';
import {MSE_DOMAINS} from '../../utils/noteAidSessionQueue.js';
const props=defineProps({draftId:{type:[Number,String],required:true}});
defineEmits(['close']);
const draft=ref(null),loading=ref(false),error=ref('');let sequence=0;
const assessmentSections=computed(()=>{const chart=draft.value?.structuredChart || {};const names=Object.keys(draft.value?.sections || {}).join(' ').toLowerCase();return [{title:'Mental status exam',body:names.includes('mental status')?'':formatMentalStatusExamLines(chart.mentalStatusExam,{domains:MSE_DOMAINS}).join('\n')},{title:'Risk assessment',body:names.includes('risk')?'':formatRiskAssessmentText(chart.riskAssessment)},{title:'Medications',body:names.includes('medication')?'':formatMedicationsText(chart.medications)}].filter(section=>section.body);});
onBeforeUnmount(()=>{sequence++;});
async function load(){const own=++sequence;loading.value=true;error.value='';try{const {data}=await api.get(`/clinical-notes/drafts/${props.draftId}/review`,{skipGlobalLoading:true});if(own===sequence)draft.value=data.draft;}catch(failure){if(own===sequence)error.value=failure.response?.data?.error?.message || 'The draft could not be loaded. Retry the saved copy.';}finally{if(own===sequence)loading.value=false;}}
watch(()=>props.draftId,()=>{draft.value=null;load();},{immediate:true});
</script>
<style scoped>
.draft-review-backdrop{position:fixed;inset:0;background:#10233888;z-index:2500;display:grid;place-items:center;padding:20px}.draft-review{background:white;color:#18374c;border-radius:12px;max-width:1000px;width:100%;max-height:90vh;overflow:auto;padding:24px;box-sizing:border-box}.draft-review header{display:flex;justify-content:space-between;gap:20px}.draft-review p{white-space:pre-wrap}.draft-review section{border-top:1px solid #ccdbe5;margin-top:18px}.draft-review button{font:inherit;cursor:pointer;padding:8px 12px}
</style>
