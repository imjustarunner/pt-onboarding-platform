<template><section v-if="canManageBilling" class="client-billing-settings"><h2>Billing &amp; insurance</h2><p class="workspace-intro">Start with the coverage overview. Edit policy details, review returned benefits, or verify coverage from the insurance workspace below.</p><ClientInsuranceEditor :client-id="clientId" :agency-id="agencyId" :account-support="accountSupport" start-open profile-layout /><details v-if="accountSupport" class="billing-group"><summary>Billing contacts and account access</summary><ClientAccountSupport :client-id="clientId" :agency-id="agencyId" @manage-contacts="$emit('manage-contacts')" /></details><details class="billing-group"><summary>Responsible party and invoices</summary><ResponsibleBillingParty staff :client-id="clientId" :agency-id="agencyId" /><ExternalResponsibleInvoices :client-id="clientId" :agency-id="agencyId" /></details><details class="billing-group"><summary>Self-pay rates and pro bono</summary><section class="rate-settings">
<h3>Client self-pay settings</h3>
<p v-if="error" role="alert">{{ error }} <button type="button" @click="load">Refresh settings</button></p><p v-if="notice" role="status">{{ notice }}</p>
<form v-if="funding" @submit.prevent="saveFunding">
  <label>Client charges<select v-model="choice"><option :value="false">Use self-pay rates</option><option :value="true">Pro bono · no client charge</option></select></label>
  <template v-if="choice!==funding.proBono"><p>This change applies to clinical services from now forward.</p>
    <label>Reason for funding change<textarea v-model="fundingReason" required maxlength="2000" /></label>
    <button :disabled="busy">Save funding setting</button></template>
</form>
<h3>Service prices</h3><p v-if="funding?.proBono">Pro bono is active. Client charges are waived for covered visits.</p>
<p v-else>New self-pay terms use the practice price unless you enter a client override. A completed visit and signed terms are required to post a client balance.</p>
<ul><li v-for="rate in effectiveRates" :key="rate.serviceCode">{{rate.serviceCode}} · {{ rate.amountCents==null ? 'Price unset' : money(rate.amountCents)+' per '+rate.priceBasis }} · {{ rate.rateSource }} <button v-if="rate.priceBasis!=='hour' && rate.amountCents>0" type="button" @click="edit(rate)">Edit override</button></li></ul>
<form @submit.prevent="save"><label>Service code<input v-model="code" required maxlength="32" @input="revision=0" /></label><label>Client’s agreed rate ($)<input v-model="amount" required type="number" min="0.01" step="0.01" /></label><label>Price basis<select v-model="basis"><option value="visit">Per visit</option><option value="unit">Per unit</option></select></label><label>Agreed terms / reason<textarea v-model="reason" required maxlength="2000" /></label><button :disabled="busy">{{busy?'Saving…':'Save client rate override'}}</button></form></section></details></section><ClientCareCoverageSummary v-else :client-id="clientId" /></template>
<script setup>
import {ref,watch,computed,onBeforeUnmount} from 'vue';
import {useAuthStore} from '../../store/auth';
import {canAccessMedicalBilling} from '../../config/medicalBillingAccess.js';
import ClientCareCoverageSummary from './ClientCareCoverageSummary.vue';import api from '../../services/api';import ClientInsuranceEditor from './ClientInsuranceEditor.vue';import ClientAccountSupport from './ClientAccountSupport.vue';import ResponsibleBillingParty from './ResponsibleBillingParty.vue';import ExternalResponsibleInvoices from './ExternalResponsibleInvoices.vue';
const props=defineProps({clientId:[String,Number],agencyId:[String,Number],accountSupport:Boolean});defineEmits(['manage-contacts']);
const auth=useAuthStore();const canManageBilling=computed(()=>canAccessMedicalBilling(auth.user,props.agencyId));
const rates=ref([]),code=ref(''),amount=ref(''),basis=ref('visit'),reason=ref(''),revision=ref(0),busy=ref(false),error=ref(''),notice=ref('');let seq=0;
const effectiveRates=ref([]),funding=ref(null),choice=ref(false),fundingReason=ref('');
const money=value=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(value)/100);
async function load(){const own=++seq;effectiveRates.value=[];funding.value=null;fundingReason.value='';notice.value='';if(!canManageBilling.value){rates.value=[];return;}rates.value=[];code.value='';amount.value='';reason.value='';revision.value=0;error.value='';try{const {data}=await api.get(`/family-billing/account/clients/${props.clientId}/settings`,{params:{agencyId:props.agencyId}});if(own===seq){rates.value=data.rates||[];effectiveRates.value=data.effectiveRates||rates.value;funding.value=data.funding||null;choice.value=funding.value?.proBono===true;}}catch(e){if(own===seq)error.value=e.response?.data?.error?.message||'Client billing settings could not be loaded.';}}
function edit(rate){code.value=rate.serviceCode;amount.value=(rate.amountCents/100).toFixed(2);basis.value=rate.priceBasis;revision.value=rates.value.find(r=>r.serviceCode===rate.serviceCode)?.revision||0;reason.value='';}
async function save(){if(busy.value||!canManageBilling.value)return;const own=seq;busy.value=true;error.value='';notice.value='';try{const {data}=await api.put(`/family-billing/account/clients/${props.clientId}/service-rates/${encodeURIComponent(code.value.trim().toUpperCase())}`,{agencyId:props.agencyId,amountCents:Math.round(Number(amount.value)*100),priceBasis:basis.value,revision:revision.value,reason:reason.value});if(own!==seq)return;await load();if(own+1!==seq)return;edit(data);notice.value='Client service rate saved. Review and sign updated payment terms before collecting.';}catch(e){if(own===seq)error.value=e.response?.data?.error?.message||'The client rate could not be saved.';}finally{busy.value=false;}}
async function saveFunding(){
  if(busy.value||!funding.value)return;
  const own=seq;busy.value=true;notice.value='';error.value='';
  try{
    const {data}=await api.put(`/family-billing/account/clients/${props.clientId}/self-pay-funding`,{agencyId:props.agencyId,proBono:choice.value,revision:funding.value.revision,reason:fundingReason.value});
    if(own!==seq)return;funding.value=data;choice.value=data.proBono;fundingReason.value='';notice.value='Client funding saved.';
  }catch(e){if(own===seq)error.value=e.response?.data?.error?.message||'Could not save client funding.';}finally{busy.value=false;}
}
watch(()=>[props.clientId,props.agencyId,canManageBilling.value],load,{immediate:true});onBeforeUnmount(()=>{seq++;});
</script>
<style scoped>.client-billing-settings{display:grid;gap:20px;min-width:0}.billing-group{padding:16px;border:1px solid var(--border,#cddce6);border-radius:10px}.billing-group>summary{font-weight:700;cursor:pointer;padding:4px}.billing-group[open]>summary{margin-bottom:12px}.rate-settings{padding:18px;border:1px solid var(--border,#d5e1ed);border-radius:10px}.rate-settings form{display:grid;gap:12px;max-width:600px}.rate-settings label{display:grid;gap:6px}.rate-settings input,.rate-settings select,.rate-settings textarea{padding:10px;font:inherit;border:1px solid #b6c9dc;border-radius:6px}.rate-settings button{padding:10px;font:inherit}.rate-settings [role=alert]{color:#a12727}</style>
