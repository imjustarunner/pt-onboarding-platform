<template>
 <section class="portal-status" :class="{'portal-status--compact':compact}" aria-label="Portal owners and sign-in status">
  <header><h4>Portal owners</h4><button type="button" @click="$emit('manage')">Manage portal access →</button></header>
  <p v-if="loading" role="status">Checking portal setup and sign-ins…</p>
  <p v-else-if="error" role="status">{{error}}</p>
  <p v-else-if="!accounts.length">No linked portal account is on file.</p>
  <ul v-else><li v-for="account in accounts" :key="account.id"><strong>{{account.name || account.relationship || 'Account holder'}}</strong><span>{{account.relationship}} · {{account.available ? 'Access enabled':'Access disabled'}}</span><span>{{setupLabel(account.passwordSetupStatus)}}</span><span>{{account.lastLogin ? `Last sign-in: ${date(account.lastLogin)}`:'No sign-in recorded in this practice'}}</span><span v-if="account.enrollmentStatus">Enrollment: {{account.enrollmentStatus}}</span></li></ul>
 </section>
</template>
<script setup>
import {onBeforeUnmount,ref,watch} from 'vue';
import api from '../../../services/api';
const props=defineProps({clientId:[Number,String],agencyId:[Number,String],compact:Boolean});defineEmits(['manage']);
const accounts=ref([]),error=ref(''),loading=ref(false);let generation=0;
const setupLabel=value=>({password_set:'Password setup complete',temporary_password:'Permanent password setup still needed',temporary_password_expired:'Password setup needed',setup_link_pending:'Setup link available',setup_link_expired:'Setup link expired',setup_required:'Portal setup not completed'}[value] || 'Portal setup not verified');
const date=value=>new Date(value).toLocaleString('en-US',{timeZone:'America/Denver'});
watch(()=>[props.clientId,props.agencyId],async()=>{const run=++generation;accounts.value=[];error.value='';loading.value=false;if(!props.clientId || !props.agencyId)return;loading.value=true;try{const{data}=await api.get(`/portal-admin/clients/${props.clientId}/accounts`,{params:{agencyId:props.agencyId},skipGlobalLoading:true});if(run===generation)accounts.value=data.accounts || [];}catch{if(run===generation)error.value='Portal setup and sign-in status are unavailable with the current access.';}finally{if(run===generation)loading.value=false;}},{immediate:true});onBeforeUnmount(()=>generation++);
</script>
<style scoped>
.portal-status{padding:18px;border:1px solid #d9e4ec;border-radius:12px;background:#f9fbfd}.portal-status header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}h4{margin:0}ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;padding:0;list-style:none}li{padding:14px;background:white;border:1px solid #d9e4ec;border-radius:9px}li span{display:block;margin-top:5px;font-size:13px;color:#52677e}button{font:inherit;color:#175b7a;cursor:pointer;border:0;background:transparent;text-decoration:underline}
.portal-status--compact{padding:8px 0;border:0;background:transparent}.portal-status--compact header h4{font-size:13px}.portal-status--compact header button{font-size:12px}.portal-status--compact ul{display:flex;gap:12px;flex-wrap:wrap;margin:6px 0}.portal-status--compact li{padding:5px 8px;border:0;background:#f4f8f7}.portal-status--compact li span{display:inline;font-size:12px;margin-left:8px}
</style>
