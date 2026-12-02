<template>
  <div class="modal-overlay" @click.self="close">
    <section class="bulk-provider-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-provider-title" tabindex="-1" @keydown.esc.stop.prevent="close">
      <header><h2 id="bulk-provider-title">Change provider for selected clients</h2><button type="button" class="btn btn-secondary" :disabled="working" @click="close">Close</button></header>
      <p>Review the selected clients, then apply the new service provider. Existing appointment providers and signed records stay unchanged. A client with upcoming appointments that need transfer will be listed as blocked.</p>
      <div v-if="!receipt" class="bulk-provider-controls">
        <label>Agency<select v-model="agencyId" :disabled="working"><option value="">Choose agency</option><option v-for="agency in agencies" :key="agency.id" :value="String(agency.id)">{{ agency.name }}</option></select></label>
        <label>Service<select v-model="serviceKind" :disabled="working"><option value="counseling">Clinical</option><option value="tutoring">Learning</option><option value="coaching">Coaching</option><option value="consultation">Consulting</option></select></label>
        <div><label for="bulk-client-provider">New provider</label><ProviderSearchSelect v-model="providerId" input-id="bulk-client-provider" :options="eligibleProviders" :loading="providersLoading" :disabled="working||!agencyId" label="New provider for selected clients" /></div>
        <label>School service day<select v-model="serviceDay" :disabled="working"><option value="keep">Keep each client’s current day(s)</option><option v-for="day in weekdays" :key="day" :value="day">{{ day }}</option><option value="Unknown">Not assigned yet</option></select></label>
        <p>{{ scopedClients.length }} client(s) in this agency.<template v-if="scopedClients.length!==clients.length"> Other agencies remain selected for a separate batch.</template> School availability and capacity are checked for each client.</p>
        <p v-if="scopedClients.length>200" role="alert">Select up to 200 clients per batch.</p>
        <button type="button" class="btn btn-secondary" :disabled="working||!providerId||!scopedClients.length||scopedClients.length>200" @click="review">{{ working ? 'Checking…' : 'Review provider changes' }}</button>
      </div>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <table v-if="items.length"><thead><tr><th>Client</th><th>Result</th><th>Details</th></tr></thead><tbody>
        <tr v-for="item in items" :key="item.clientId"><td>{{ clientLabel(item.clientId) }}</td><td>{{ statusLabel(item.status) }}</td><td>{{ item.message || (item.days?.length ? item.days.map(day=>day||'Day not assigned').join(', ') : '') }}</td></tr>
      </tbody></table>
      <div v-if="preview&&!receipt" class="bulk-provider-confirm">
        <p>{{ ready.length }} ready or already assigned · {{ preview.items.length-ready.length }} blocked. Only reviewed, eligible clients will change. Capacity is checked again when each change is saved.</p>
        <label><input v-model="confirmed" type="checkbox" :disabled="working" /> I reviewed these clients and confirm the provider changes.</label>
        <button type="button" class="btn btn-primary" :disabled="working||!confirmed||!ready.length" @click="apply">{{ working ? 'Updating…' : `Apply to ${ready.length} clients` }}</button>
      </div>
      <p v-if="receipt" role="status">{{ receipt.updated }} updated · {{ receipt.unchanged }} already assigned · {{ receipt.failed }} failed. Blocked clients were not changed.</p>
    </section>
  </div>
</template>
<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import api from '../../services/api';
import ProviderSearchSelect from '../clients/ProviderSearchSelect.vue';
import {offersAssignmentService} from '../../utils/clientRosterContext.js';
const props=defineProps({clients:{type:Array,required:true},initialAgencyId:[String,Number]});
const emit=defineEmits(['close','updated','busy']);
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const agencies=computed(()=>[...new Map(props.clients.map(client=>[Number(client.agency_id),{id:Number(client.agency_id),name:client.agency_name||`Agency #${client.agency_id}`}])).values()]);
const agencyId=ref(String(props.initialAgencyId|| (agencies.value.length===1?agencies.value[0].id:'') )),providerId=ref(''),serviceKind=ref('counseling'),serviceDay=ref('keep');
const providers=ref([]),providersLoading=ref(false),working=ref(false),error=ref(''),preview=ref(null),receipt=ref(null),confirmed=ref(false);
const scopedClients=computed(()=>props.clients.filter(client=>Number(client.agency_id)===Number(agencyId.value)));
const eligibleProviders=computed(()=>providers.value.filter(provider=>offersAssignmentService(provider,Number(agencyId.value),serviceKind.value)));
const ready=computed(()=>(preview.value?.items||[]).filter(item=>['ready','unchanged'].includes(item.status)));
const items=computed(()=>receipt.value?[...receipt.value.items,...(preview.value?.items||[]).filter(item=>item.status==='blocked')]:preview.value?.items||[]);
const clientLabel=id=>{const client=props.clients.find(row=>Number(row.id)===Number(id));return client?.full_name||client?.initials||`Chart #${id}`;};
const statusLabel=status=>({ready:'Ready',unchanged:'Already assigned',blocked:'Blocked',updated:'Updated',failed:'Failed'})[status]||status;
let generation=0;
const options=()=>({skipGlobalLoading:true,timeout:120000,headers:{'X-Agency-Id':String(agencyId.value)}});
const input=()=>({agencyId:Number(agencyId.value),providerId:Number(providerId.value),serviceKind:serviceKind.value,serviceDay:serviceDay.value,clientIds:scopedClients.value.map(client=>Number(client.id))});
watch(working,value=>emit('busy',value));
watch(agencyId,async()=>{
  const own=++generation;providers.value=[];providerId.value='';preview.value=null;receipt.value=null;error.value='';confirmed.value=false;
  if(!agencyId.value)return;
  providersLoading.value=true;
  try{const {data}=await api.get('/office-clients/providers',{...options(),params:{agencyIds:String(agencyId.value),serviceAssignments:'1'}});if(own===generation)providers.value=data.providers||[];}
  catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'Providers could not load.';}
  finally{if(own===generation)providersLoading.value=false;}
},{immediate:true});
watch([providerId,serviceKind,serviceDay],()=>{preview.value=null;receipt.value=null;confirmed.value=false;error.value='';});
async function review(){
  if(working.value||!providerId.value||!scopedClients.value.length||scopedClients.value.length>200)return;
  const own=++generation;working.value=true;error.value='';confirmed.value=false;receipt.value=null;
  try{const {data}=await api.post('/clients/bulk/provider-preview',input(),options());if(own===generation)preview.value=data;}
  catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'Provider changes could not be reviewed.';}
  finally{if(own===generation)working.value=false;}
}
async function apply(){
  if(working.value||!confirmed.value||!ready.value.length)return;
  const own=++generation;working.value=true;error.value='';
  const reviewed=ready.value.map(item=>({clientId:item.clientId,previewToken:item.previewToken}));
  try{const {data}=await api.post('/clients/bulk/provider-assignments',{...input(),clientIds:reviewed.map(item=>item.clientId),items:reviewed,confirm:true},options());
    if(own!==generation)return;receipt.value=data;
    emit('updated',{...data,successfulIds:(data.items||[]).filter(item=>['updated','unchanged'].includes(item.status)).map(item=>item.clientId)});
  }catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'The request did not finish. Refresh the preview to verify each client before retrying.';}
  finally{if(own===generation)working.value=false;}
}
function close(){if(!working.value)emit('close');}
onBeforeUnmount(()=>{generation++;});
</script>
<style scoped>
.modal-overlay{position:fixed;inset:0;z-index:11000;background:#14273b99;display:grid;place-items:center;padding:20px}.bulk-provider-dialog{width:min(960px,100%);max-height:92vh;overflow:auto;background:white;color:#183b56;border-radius:16px;padding:24px;box-shadow:0 18px 60px #0003}.bulk-provider-dialog header{display:flex;justify-content:space-between;gap:16px;align-items:center}.bulk-provider-dialog h2{margin:0}.bulk-provider-controls,.bulk-provider-confirm{display:grid;gap:12px;margin:18px 0}.bulk-provider-controls label{display:grid;gap:5px}.bulk-provider-controls select{min-height:40px;padding:8px;border:1px solid #c8d5e2;border-radius:8px}.bulk-provider-dialog p{line-height:1.5}.bulk-provider-dialog table{width:100%;border-collapse:collapse;margin:18px 0}.bulk-provider-dialog th,.bulk-provider-dialog td{text-align:left;padding:10px;border-bottom:1px solid #dce5ed;vertical-align:top}.error{color:#a52727}.bulk-provider-confirm label{display:flex;align-items:start;gap:8px}
</style>
