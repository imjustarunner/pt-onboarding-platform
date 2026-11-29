<template>
  <VirtualTutoringSessionView
    v-if="appointmentId"
    :key="route.fullPath"
    :resolved-appointment-id="appointmentId"
  />
  <main v-else class="entry">
    <p :role="error ? 'alert' : 'status'">{{ error || 'Opening your session…' }}</p>
    <button v-if="error" @click="open">Try again</button>
  </main>
</template>
<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import VirtualTutoringSessionView from './VirtualTutoringSessionView.vue';
import api from '../../services/api';
const route = useRoute(),
  router = useRouter();
const appointmentId = ref(null),
  error = ref('');
let generation = 0;
async function open() {
  const run = ++generation;
  appointmentId.value = null;
  error.value = '';
  const { roomRef, organizationSlug, appointmentId: id } = route.params;
  const params = {
    agencyId: route.query.agencyId,
    serviceId: route.query.serviceId,
    clientId: route.query.clientId,
  };
  try {
    const options = { params, skipGlobalLoading: true };
    const response = roomRef
      ? await api.get('/tutoring-sessions/room/' + encodeURIComponent(roomRef), options)
      : await api.post('/tutoring-sessions/' + Number(id) + '/address', {}, options);
    if (run !== generation) return;
    if (response.data.roomRef) {
      await router.replace({
        name: organizationSlug ? 'OrganizationBookedSessionHub' : 'BookedSessionHub',
        params: { ...(organizationSlug ? { organizationSlug } : {}), roomRef: response.data.roomRef },
        query: route.query,
      });
    } else appointmentId.value = Number(response.data.appointmentId);
  } catch (e) {
    if (run === generation)
      error.value = e.response?.data?.error?.message || 'Your session could not be opened.';
  }
}
watch(() => route.fullPath, open, { immediate: true });
onBeforeUnmount(() => {
  generation++;
});
</script>
<style scoped>
.entry {
  padding: 2rem;
  text-align: center;
}
</style>
