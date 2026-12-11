<template><section v-if="!hideEmpty || tasks.length || loading || error" class="portal-payment-tasks"><h2>{{ ft(signed ? 'Signed payment authorizations' : hideEmpty ? 'Payment setup' : 'Action items') }}</h2><p v-if="loading" role="status">{{ ft("Loading your tasks…") }}</p><p v-if="error" role="alert">{{ ft(error) }} <button @click="load">{{ ft("Retry") }}</button></p><component v-for="task in tasks" :key="task.id" :is="readOnly ? 'div' : RouterLink" :to="readOnly ? undefined : {path:'/billing/complete',query:{task:task.id,agencyId}}"><PortalIcon name="tasks" /><span><strong>{{ ft(task.title || (signed ? 'Signed payment authorization' : 'Payment setup')) }}</strong><small v-if="!readOnly">{{ ft(signed ? 'Open your signed authorization' : 'Review the requested authorization') }}</small></span><span v-if="!readOnly" aria-hidden="true">→</span></component><p v-if="!loading && !error && !tasks.length">{{ ft(signed ? "No signed payment authorizations." : "No pending payment setup tasks.") }}</p></section></template>
<script setup>
import { useFamilyLocale } from '../../composables/useFamilyLocale';
import {inject,ref,watch} from 'vue';import baseApi from '../../services/api';
import { RouterLink } from 'vue-router';
const api = inject('portalReadApi', baseApi);import PortalIcon from './PortalIcon.vue';
const { ft } = useFamilyLocale();
const props=defineProps({agencyId:[Number,String],clientId:[Number,String],hideEmpty:Boolean,signed:Boolean,readOnly:Boolean});const tasks=ref([]),loading=ref(false),error=ref('');let sequence=0;
async function load(){const request=++sequence;tasks.value=[];error.value='';loading.value=false;if(!props.agencyId)return;loading.value=true;try{const {data}=await api.get('/family-billing/tasks',{params:{agencyId:props.agencyId,clientId:props.clientId||undefined}});if(request===sequence)tasks.value=(data.tasks||[]).filter(task => task.status === (props.signed ? 'completed' : 'pending') && (!props.clientId || task.clientIds?.some(id => Number(id) === Number(props.clientId))));}catch{if(request===sequence)error.value='Your tasks could not be loaded.';}finally{if(request===sequence)loading.value=false;}}
watch(()=>[props.agencyId,props.clientId,props.signed],load,{immediate:true});
</script>
<style scoped>
h2{font-size:18px;margin:0 0 16px}p{font-size:14px;color:#536984}a{display:flex;align-items:center;gap:12px;padding:16px 0;text-decoration:none;border-top:1px solid #e2eaf4;color:var(--portal-accent)}a svg{width:24px;height:24px;flex-shrink:0}a>span:nth-child(2){flex:1}strong{font-size:14px}small{display:block;font-size:12px;color:#5b6e89;margin-top:5px;line-height:1.5}button{background:white;color:var(--portal-accent);border:1px solid #dbe5f0;padding:6px 12px;border-radius:7px}
</style>
