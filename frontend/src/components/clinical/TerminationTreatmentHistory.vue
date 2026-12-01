<template>
  <section class="termination-history" aria-label="Treatment-plan outcomes over time">
    <h3>Treatment-plan outcomes over time</h3>
    <p v-if="loading" role="status">Loading the documented course of care…</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="load">Retry</button></p>
    <template v-else>
      <p v-if="!outcomes.length">No treatment-plan objectives are available. Describe the course of care from the available record without inventing outcomes.</p>
      <p v-else>Review the recorded progress below in either writing method. Narriva uses this same documented treatment history when preparing the termination summary.</p>
      <article v-for="item in outcomes" :key="`${item.treatmentPlanId}-${item.objectiveId}`">
        <h4>{{ item.goal }}</h4><p>{{ item.objective }}</p>
        <p v-if="item.evidenceGap">No comparable ratings were recorded. Describe any narrative evidence of progress in the note.</p>
        <div v-for="comparison in item.comparisons" :key="comparison.rater" class="outcome-trend">
          <strong>{{ comparison.rater }} · {{ outcomeLabel(comparison.outcome) }}</strong>
          <svg v-if="comparison.observations.length" viewBox="0 0 340 110" role="img" :aria-label="`${item.objective}: ${comparison.observations.map(row=>`${row.date}: ${row.value}`).join(', ')}`">
            <line x1="20" y1="95" x2="320" y2="95" stroke="#9aaebe" />
            <line v-if="comparison.target!=null" x1="20" :y1="y(comparison.target)" x2="320" :y2="y(comparison.target)" stroke="#737e8b" stroke-dasharray="5 4" />
            <polyline :points="points(comparison.observations)" fill="none" stroke="#146b7a" stroke-width="3" />
            <circle v-for="(row,index) in comparison.observations" :key="row.id || index" :cx="x(index,comparison.observations.length)" :cy="y(row.value)" r="4" fill="#146b7a" />
            <text x="1" y="16" font-size="10">10</text><text x="6" y="97" font-size="10">1</text>
          </svg>
          <p>Baseline: {{ comparison.baseline ?? 'Not recorded' }} · Latest: {{ comparison.latest }} · Target: {{ comparison.target ?? 'Not recorded' }}</p>
          <details><summary>Dates and recorded ratings</summary><ul><li v-for="(row,index) in comparison.observations" :key="row.id || index">{{ row.date }}: {{ row.value }} / 10</li></ul></details>
        </div>
      </article>
    </template>
  </section>
</template>
<script setup>
import {ref,watch} from 'vue';import api from '../../services/api';
const props=defineProps({agencyId:Number,clientId:Number,throughDate:String});
const outcomes=ref([]),loading=ref(false),error=ref('');let version=0;
const x=(index,length)=>length===1?170:20+300*index/(length-1),y=value=>95-(Number(value)-1)*10;
const points=rows=>rows.map((row,index)=>`${x(index,rows.length)},${y(row.value)}`).join(' ');
const outcomeLabel=value=>({met:'Goal met',improved:'Improved',regressed:'Regressed',unchanged:'Unchanged',not_comparable:'Measurement changed',not_assessed:'Insufficient evidence'})[value]||value;
async function load(){const request=++version;outcomes.value=[];error.value='';if(!props.agencyId||!props.clientId){loading.value=false;return;}loading.value=true;try{const {data}=await api.get('/clinical-notes/termination-treatment-history',{params:{agencyId:props.agencyId,clientId:props.clientId,throughDate:props.throughDate||undefined},skipGlobalLoading:true});if(request===version)outcomes.value=data.outcomes||[];}catch(e){if(request===version)error.value=e.response?.data?.error?.message||'Treatment history could not be loaded.';}finally{if(request===version)loading.value=false;}}
watch(()=>[props.agencyId,props.clientId,props.throughDate],load,{immediate:true});
</script>
<style scoped>
.termination-history{border:1px solid #d4e1e9;border-radius:12px;padding:18px;margin:16px 0;min-width:0;background:#f7fafc;line-height:1.55}.termination-history article{padding:14px 0;border-top:1px solid #d4e1e9}.termination-history h4{margin:8px 0}.outcome-trend svg{display:block;width:100%;max-width:580px;height:auto}.outcome-trend{margin:12px 0}.outcome-trend p{margin:6px 0}
</style>
