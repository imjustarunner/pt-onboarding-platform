<script setup>
import {computed} from 'vue';
import GuardianContactCard from './GuardianContactCard.vue';
const props=defineProps({profiles:{type:Array,default:()=>[]},preferencesOnly:Boolean});
defineEmits(['messages']);
const agencies=computed(()=>{
 const grouped=new Map();
 for(const profile of props.profiles){
  const readable=!profile.no_view&&!profile.guardian_portal_locked;
  for(const context of profile.care_contexts?.length?profile.care_contexts:[profile]){
   const id=Number(context.agency_id),clientId=Number(profile.client_id);
   if(!id||!clientId)continue;
   if(!grouped.has(id))grouped.set(id,{agencyId:id,clientId,clientIds:[],textControls:false});
   const agency=grouped.get(id);if(readable){if(!agency.textControls)agency.clientId=clientId;agency.textControls=true;if(!agency.clientIds.includes(clientId))agency.clientIds.push(clientId);}
  }
 }
 return [...grouped.values()];
});
</script>
<template><section v-if="agencies.length" class="family-agency-contacts" aria-label="Your agency contact numbers"><GuardianContactCard v-for="agency in agencies" :key="agency.agencyId" :agency-id="agency.agencyId" :client-id="agency.clientId" :client-ids="agency.clientIds" :text-controls="agency.textControls" :preferences-only="preferencesOnly" :hide-messages="!agency.textControls" @messages="$emit('messages',agency)" /></section></template>
<style scoped>.family-agency-contacts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:16px;margin:18px 0}.family-agency-contacts :deep(.practice-contact){margin:0}</style>
