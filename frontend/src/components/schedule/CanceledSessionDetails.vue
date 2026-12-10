<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { buildNoteAidQuery, noteAidPath } from '../../utils/noteAidLaunch.js';
import { reportViewerDateTime } from '../../utils/reportDateTime.js';
import api from '../../services/api';
import AppointmentCommunicationsPanel from './AppointmentCommunicationsPanel.vue';
import AppointmentReinstatement from './AppointmentReinstatement.vue';
const props = defineProps({appointmentId:{type:Number,required:true},canBookReplacement:Boolean});
const emit = defineEmits(['reinstated','busy','book-replacement']);
const route = useRoute();
const prefix = computed(() => route?.params?.organizationSlug ? '/' + encodeURIComponent(route.params.organizationSlug) : '');
const summary=ref(null),error=ref('');let generation=0;
watch(()=>props.appointmentId,async(id)=>{const run=++generation;summary.value=null;error.value='';try{const {data}=await api.get(`/appointments/${id}/timeline`,{skipGlobalLoading:true});if(run===generation)summary.value=data.cancellation;}catch{if(run===generation)error.value='Cancellation details could not be loaded.';}},{immediate:true});
</script>
<template>
  <section aria-label="Retained session cancellation" class="canceled-session-details">
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="summary"><p><strong>Canceled by {{ summary.actorName || (summary.actorUserId ? `user #${summary.actorUserId}` : 'the scheduling system') }}</strong> for {{ summary.providerName }} · {{ reportViewerDateTime(summary.canceledAt) }}.</p><p>{{ summary.reason }} · {{ summary.source === 'cancel_forward' ? 'Cancel everything forward' : summary.source === 'planned_out' ? 'Planned Out' : summary.source === 'cancel_day' ? 'Cancel day' : 'Individual session cancellation' }}. No service rendered; nonbillable.<template v-if="summary.feeCents === 0"> No cancellation fee.</template></p></template>
    <ul v-if="summary?.clients?.length" class="cancellation-links">
      <li v-for="client in summary.clients" :key="client.id">
        <RouterLink :to="{path:prefix + '/clients/' + client.id,query:{agencyId:summary.agencyId}}">{{ client.name }}’s chart</RouterLink>
        <RouterLink v-for="guardian in client.guardians" :key="guardian.id" :to="{path:prefix + '/guardian-contacts/' + guardian.id,query:{agencyId:summary.agencyId}}">{{ guardian.name }}’s guardian profile</RouterLink>
        <RouterLink v-if="client.noteId" :to="{path:noteAidPath({organizationSlug:route?.params?.organizationSlug}),query:buildNoteAidQuery({clientId:client.id,agencyId:summary.agencyId,noteId:client.noteId,appointmentId})}">Open cancellation note</RouterLink>
      </li>
    </ul>
    <details><summary>Recipients, delivery results, and receipt confirmations</summary><AppointmentCommunicationsPanel :appointment-id="appointmentId" /></details>
    <AppointmentReinstatement :appointment-id="appointmentId" :can-book-replacement="canBookReplacement"
      @reinstated="emit('reinstated', $event)" @busy="emit('busy', $event)" @book-replacement="emit('book-replacement', $event)" />
  </section>
</template>
<style scoped>.canceled-session-details{margin:10px 0;overflow-wrap:anywhere;font-size:13px}summary{cursor:pointer;font-weight:600}.cancellation-links{list-style:none;padding:0}.cancellation-links li{display:flex;flex-wrap:wrap;gap:12px}</style>
