<template><section class="provider-plan-assignment"><h4>Plans used in provider notes</h4><p>Each provider’s own approved plans are used automatically. Choose an explicit default to use another approved plan. Other providers’ plans remain visible in the shared chart.</p>
 <p v-if="error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
 <div v-for="provider in providers" :key="provider.id" class="provider-plan-row"><label :for="`plan-provider-${provider.id}`">{{ provider.name }}</label>
 <select :id="`plan-provider-${provider.id}`" v-model="choices[provider.id]" :disabled="busy||!canEdit(provider.id)"><option value="">Use provider’s own plans</option><option v-for="plan in approved" :key="plan.id" :value="String(plan.id)">{{ plan.title }} · #{{ plan.id }} · author #{{ plan.created_by_user_id }}</option></select>
 <button v-if="canEdit(provider.id)" type="button" :disabled="busy" @click="save(provider.id)">Save plan assignment</button></div>
 <p v-if="loaded&&!providers.length">Assign a clinical provider to this client before choosing a plan default.</p>
 </section></template>
<script setup>
import {computed,ref,watch} from 'vue';
import api from '../../../services/api';
import {useAuthStore} from '../../../store/auth';
const props=defineProps({agencyId:[Number,String],clientId:[Number,String],plans:{type:Array,default:()=>[]}}),emit=defineEmits(['updated']);
const auth=useAuthStore(),providers=ref([]),choices=ref({}),busy=ref(false),error=ref(''),notice=ref(''),loaded=ref(false);let generation=0;
const approved=computed(()=>props.plans.filter(plan=>['active','final','finalized'].includes(plan.status)));
const canEdit=id=>['admin','super_admin'].includes(auth.user?.role)||Number(auth.user?.id)===Number(id);
watch(()=>[props.agencyId,props.clientId],async()=>{const own=++generation;loaded.value=false;error.value='';notice.value='';providers.value=[];choices.value={};if(!props.agencyId||!props.clientId)return;
 try{const {data}=await api.get(`/medical-billing/clients/${props.clientId}/provider-treatment-plans`,{params:{agencyId:props.agencyId},skipGlobalLoading:true});if(own!==generation)return;providers.value=data.providers;for(const provider of data.providers)choices.value[provider.id]=String(data.assignments.find(row=>Number(row.provider_user_id)===Number(provider.id))?.treatment_plan_id||'');loaded.value=true;}
 catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'Provider plan assignments could not load.';}
},{immediate:true});
async function save(providerUserId){if(busy.value||!canEdit(providerUserId))return;const own=generation;busy.value=true;error.value='';notice.value='';try{await api.put(`/medical-billing/clients/${props.clientId}/provider-treatment-plans`,{agencyId:Number(props.agencyId),providerUserId:Number(providerUserId),planId:choices.value[providerUserId]?Number(choices.value[providerUserId]):null},{skipGlobalLoading:true});if(own===generation){notice.value='Plan assignment saved for new documentation from today. Signed notes stay unchanged.';emit('updated');}}catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'Plan assignment could not be saved.';}finally{busy.value=false;}}
</script>
<style scoped>.provider-plan-assignment{border:1px solid #ceddd8;padding:18px;border-radius:12px;margin:18px 0}.provider-plan-row{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:12px 0}.provider-plan-row select{max-width:100%;padding:8px}.provider-plan-assignment p{line-height:1.6}</style>
