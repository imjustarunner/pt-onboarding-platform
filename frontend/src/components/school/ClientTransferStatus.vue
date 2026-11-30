<template>
  <button type="button" class="transfer-status" :title="hoverText" @mouseenter="load" @focus="load" @click.stop="openNote">Other / transfer needed</button>
  <Teleport to="body"><div v-if="opened" class="transfer-backdrop" @click.self="opened=false" @keydown.esc="opened=false"><section class="transfer-note" role="dialog" aria-modal="true" aria-label="Provider transfer note" tabindex="-1" ref="preview"><button type="button" @click="opened=false">Close</button><h2>AuricWell · Transfer of care</h2><p v-if="loading" role="status">Loading transfer details…</p><p v-if="error" role="alert">{{ error }}</p><template v-if="workflow"><h3>Transfer note</h3><p>{{ workflow.transferNote || workflow.reason }}</p><p v-if="workflow.schedule?.assignments?.length">Previous day: {{ workflow.schedule.assignments.map(a=>a.day||'Not recorded').join(', ') }}</p><p v-if="workflow.schedule?.sessions?.length">Recent scheduled times: {{ workflow.schedule.sessions.map(s=>dateLabel(s.start_at)).join('; ') }}</p><template v-if="note"><h3>Provider’s termination note</h3><p>{{ note.authorName }}</p><div v-for="(value,key) in note.sections" :key="key"><h4>{{ key }}</h4><p>{{ value }}</p></div></template><p v-else>Termination note {{ workflow.noteRequired ? 'assigned to the outgoing provider; not completed yet.' : 'not required for this transition.' }}</p></template></section></div></Teleport>
</template>
<script setup>
import {ref,computed,nextTick} from 'vue';
import api from '../../services/api';
const props=defineProps({clientId:{type:Number,required:true},agencyId:{type:Number,required:true}});
const workflow=ref(null),loaded=ref(false),loading=ref(false),error=ref(''),opened=ref(false),note=ref(null),preview=ref(null);
let pending;
const config=()=>({headers:{'X-Agency-Id':String(props.agencyId)}});
const hoverText=computed(()=>workflow.value?[workflow.value.transferNote||workflow.value.reason,...(workflow.value.schedule?.assignments||[]).map(a=>`Previous day: ${a.day||'Not recorded'}`),'Click to open the provider’s termination note.'].join('\n'):'View provider transfer details and termination note');
async function load(){if(loaded.value)return;if(pending)return pending;loading.value=true;pending=(async()=>{try{const {data}=await api.get(`/clients/${props.clientId}/termination-workflow`,config());workflow.value=data.workflows.find(w=>w.destination!=='end_care')||data.workflows[0]||null;loaded.value=true;}catch(e){error.value=e.response?.data?.error?.message||'Transfer details are unavailable.';}finally{loading.value=false;pending=null;}})();return pending;}
async function openNote(){opened.value=true;await nextTick();preview.value?.focus();await load();if(!workflow.value?.noteId)return;try{note.value=(await api.get(`/clients/${props.clientId}/termination-workflow/${workflow.value.id}/note`,config())).data;}catch(e){error.value=e.response?.data?.error?.message||'Termination note could not be opened.';}}
const dateLabel=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?String(value):d.toLocaleString();};
</script>
<style scoped>
.transfer-status{font:inherit;text-align:left;border:1px solid #c7d7ec;border-radius:6px;color:#173e75;background:#eef4ff;padding:4px 7px;cursor:pointer}.transfer-backdrop{position:fixed;inset:0;z-index:14500;background:rgb(15 23 42 / 50%);display:flex;align-items:center;justify-content:center;padding:16px}.transfer-note{background:white;color:#172b4d;width:800px;max-width:100%;max-height:90dvh;overflow:auto;box-sizing:border-box;border-radius:14px;padding:24px}.transfer-note p{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}.transfer-note button{float:right;font:inherit;padding:8px 14px;border:1px solid #cbd5e1;border-radius:8px;background:white;color:inherit}
</style>
