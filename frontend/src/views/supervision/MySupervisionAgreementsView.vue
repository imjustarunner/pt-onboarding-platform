<template>
  <main class="agreements">
    <PlotlineSignature context="Supervision agreements" product="PO"/><p>A People Operations Platform</p>
    <h1>Your supervision agreements</h1>
    <p>Review and sign your individual supervision agreements here. Check who has signed and complete your own signature here.</p>
    <p v-if="loading" role="status">Loading agreements…</p>
    <p v-if="error" role="alert">{{ error }} <button @click="load">Retry</button></p>
    <button type="button" :disabled="loading" @click="load">Refresh signatures</button>
    <p v-if="route.query.agreementId && !loading && !agreements.some(a=>String(a.id)===String(route.query.agreementId))" role="status">The linked agreement is not a current agreement for this account. Confirm the company and supervisor assignment with People Operations.</p>
    <SupervisionAgreementCard v-for="agreement in ordered" :key="agreement.id" :agreement="agreement" :show-brand="false" @signed="signed" @refresh="load" />
    <p v-if="!loading && !error && !agreements.length">No individual supervision agreements are assigned to your account.</p>
  </main>
</template>
<script setup>
import { ref, onMounted,computed,watch } from 'vue';
import {useRoute}from'vue-router';
import PlotlineSignature from '../../components/plotline/PlotlineSignature.vue';
import api from '../../services/api';
import SupervisionAgreementCard from '../../components/supervision/SupervisionAgreementCard.vue';
const agreements = ref([]), loading = ref(false), error = ref('');
const route=useRoute();let generation=0;
const ordered=computed(()=>[...agreements.value].sort((a,b)=>Number(String(b.id)===String(route.query.agreementId))-Number(String(a.id)===String(route.query.agreementId))));
function signed(updated){agreements.value=agreements.value.map(item=>item.id===updated.id?updated:item);}
async function load() {
  const current=++generation;
  loading.value = true; error.value = '';
  try { const { data } = await api.get('/supervision/agreements', { params: { userId: 'me',...(Number(route.query.agencyId)>0?{agencyId:Number(route.query.agencyId)}:{}) } }); if(current===generation)agreements.value = data.agreements || []; }
  catch (e) { if(current===generation)error.value = e.response?.data?.error?.message || 'Unable to load your agreements.'; }
  finally { if(current===generation)loading.value = false; }
}
onMounted(load);
watch(()=>route.query.agencyId,()=>{agreements.value=[];load();});
</script>
<style scoped>.agreements { max-width: 960px; margin: 24px auto; padding: 20px; } h1 { margin-bottom: 16px; }.agreements>button{padding:10px 16px;border:1px solid #bdd1c6;border-radius:8px;background:white;color:#214c3e;font:inherit;min-height:44px;cursor:pointer}</style>
