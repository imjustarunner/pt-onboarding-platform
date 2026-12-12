<template>
  <details class="source-detail" @toggle="toggle">
    <summary>Individual services, claims and payers</summary>
    <p v-if="loading" role="status">Loading services…</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="load">Retry</button></p>
    <template v-else-if="report">
      <label>Service source <select v-model="source"><option value="">All sources</option><option>TherapyNotes</option><option>AuricWell</option></select></label>
      <label>Service code <select v-model="code"><option value="">All codes</option><option v-for="c in codes" :key="c">{{ c }}</option></select></label>
      <button type="button" @click="load">Refresh details</button>
      <p>{{ report.importId ? (report.pinned ? 'Calculated with import #' : 'Comparison import #') + report.importId : 'No import identified' }}. Import units are source quantities. Carryover, overrides and indirect time appear in the payroll totals above.</p>
      <p v-if="!report.showBilling">Claim and payer details require billing access for this practice.</p>
      <p v-if="report.groupLinksAvailable===false">Grouped claim references are unavailable.</p>
      <div v-if="visible.length" class="scroll"><table>
        <thead><tr><th>Source / reference</th><th>Service date</th><th>Client</th><th>Code</th><th>Note</th><th>Units / minutes</th><th>Payroll</th><th v-if="report.showBilling">Claim / payer or client billing</th></tr></thead>
        <tbody><tr v-for="(r,i) in visible" :key="i"><td>{{ r.source }}<small v-if="r.importRow">Import row {{ r.importRow }}</small><small v-if="r.sessionId">AuricWell session #{{ r.sessionId }}</small></td>
          <td>{{ r.serviceDate || 'Date unavailable' }}</td><td>{{ r.client }}</td><td>{{ r.serviceCode }}</td><td>{{ r.noteStatus }}</td><td>{{ r.units ?? '—' }}</td><td>{{ r.outcome }}</td>
          <td v-if="report.showBilling"><small v-for="c in r.claims" :key="c">{{ c }}</small><span v-if="!r.claims?.length">No confirmed billing reference</span></td></tr></tbody>
      </table></div><p v-else>{{ report.notice || 'No individual services match this selection.' }}</p>
      <details v-if="report.savedServices?.length"><summary>AuricWell lines saved with this calculation</summary><p>The current clinical records could not be verified against this saved calculation.</p>
        <ul><li v-for="(s,i) in report.savedServices" :key="i">{{ s.serviceDate }} · {{ s.serviceCode }} · {{ s.clinicalStatus }} · {{ s.unpaid ? 'Unpaid' : s.throughImport ? 'Covered by import' : 'AuricWell' }} · {{ s.units }} units</li></ul>
      </details>
    </template>
  </details>
</template>
<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import api from '../../services/api.js';
const props=defineProps({periodId:[Number,String],userId:[Number,String]});
const open=ref(false),loading=ref(false),error=ref(''),report=ref(null),source=ref(''),code=ref('');
let generation=0;
const codes=computed(()=>[...new Set((report.value?.rows||[]).map(r=>r.serviceCode))].sort());
const visible=computed(()=>(report.value?.rows||[]).filter(r=>(!source.value||source.value===r.source)&&(!code.value||code.value===r.serviceCode)));
async function load(){
  const id=++generation;report.value=null;error.value='';loading.value=false;
  if(!open.value||!props.periodId||!props.userId)return;
  loading.value=true;
  try{
    const {data}=await api.get('/payroll/periods/'+props.periodId+'/auricwell-service-report',{params:{view:'post-services',userId:props.userId}});
    if(id===generation)report.value=data;
  }catch(e){if(id===generation)error.value=e.response?.data?.error?.message||'Service details could not be loaded.';}
  finally{if(id===generation)loading.value=false;}
}
function toggle(e){open.value=e.currentTarget.open;if(open.value&&!report.value)load();}
watch(()=>[props.periodId,props.userId],()=>{source.value='';code.value='';load();},{flush:'sync'});
onBeforeUnmount(()=>{generation++;});
</script>
<style scoped>
.source-detail{padding:14px;border:1px solid var(--border,#d6e1e8);border-radius:10px}summary{cursor:pointer;font-weight:650}label,button{display:inline-block;margin:12px 12px 0 0}.scroll{overflow:auto;max-height:27rem}th,td{padding:7px;text-align:left;vertical-align:top;border-bottom:1px solid #d6e1e8}small{display:block}table{width:100%;border-collapse:collapse}
</style>
