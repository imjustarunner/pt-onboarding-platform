<template>
  <span class="join-actions" @pointerdown.stop @mousedown.stop @click.stop @keydown.stop>
    <button v-if="showJoin" type="button" class="join" :disabled="busy" @click="join">Join session</button>
    <button type="button" :disabled="busy" @click="copy">Copy client link</button>
    <dialog ref="dialog" @close="people = []">
      <form method="dialog"><button aria-label="Close" class="close">×</button></form>
      <h3>Copy a family invitation</h3>
      <p>Choose the person who will receive this link.</p>
      <button
        v-for="person in people"
        :key="person.id"
        :disabled="busy"
        type="button"
        @click="copyFor(person.id)"
      >
        {{ person.name }}
      </button>
      <p v-if="message" role="status">{{ message }}</p>
    </dialog>
    <small v-if="message && !people.length" role="status">{{ message }}</small>
  </span>
</template>
<script setup>
import { ref, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../../services/api';
import { openCounselingFromAppointment } from '../../services/counselingApi';
const props = defineProps({
  appointmentId: Number,
  agencyId: Number,
  mode: String,
  showJoin: { type: Boolean, default: true },
});
const router = useRouter(),
  route = useRoute();
const people = ref([]),
  dialog = ref(null),
  message = ref(''),
  busy = ref(false);
async function run(fn) {
  if (busy.value) return;
  busy.value = true;
  message.value = '';
  try {
    await fn();
  } catch (error) {
    message.value =
      error.response?.data?.error?.message || error.message || 'Try again from the appointment.';
  } finally {
    busy.value = false;
  }
}
function join() {
  return run(async () => {
    if (props.mode === 'google_meet') {
      const result = await openCounselingFromAppointment({
        agencyId: props.agencyId,
        appointmentId: props.appointmentId,
      });
      if (!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(result.meetUrl || ''))
        throw Error('The Google Meet link is not ready yet.');
      window.location.assign(result.meetUrl);
      return;
    }
    const slug = route.params.organizationSlug;
    const { data } = await api.post(
      '/tutoring-sessions/' + props.appointmentId + '/address',
      {},
      { params: { agencyId: props.agencyId }, skipGlobalLoading: true },
    );
    if (!data.roomRef) throw Error('The Learning Hub address is unavailable.');
    await router.push({
      name: slug ? 'OrganizationBookedSessionHub' : 'BookedSessionHub',
      params: { ...(slug ? { organizationSlug: slug } : {}), roomRef: data.roomRef },
      query: { agencyId: props.agencyId, join: '1' },
    });
  });
}
const link = async (recipientUserId) =>
  (
    await api.get('/tutoring-sessions/' + props.appointmentId + '/join-link', {
      params: { agencyId: props.agencyId, recipientUserId },
      skipGlobalLoading: true,
    })
  ).data;
async function write(data) {
  if (!data.url) throw Error('This appointment has no available family invitation.');
  await navigator.clipboard.writeText(data.url);
  if (dialog.value?.open) dialog.value.close();
  message.value = 'Client link copied.';
}
const copyFor = (id) => run(async () => write(await link(id)));
function copy() {
  return run(async () => {
    const data = await link();
    if (data.url) return write(data);
    if (data.recipients?.length === 1) return write(await link(data.recipients[0].id));
    if (!data.recipients?.length) throw Error('No family member has access to this appointment.');
    people.value = data.recipients;
    await nextTick();
    dialog.value.showModal();
  });
}
</script>
<style scoped>
.join-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.join-actions button {
  cursor: pointer;
  font: inherit;
  font-size: 0.8rem;
  padding: 0.4em 0.7em;
  border: 1px solid #9fbec3;
  border-radius: 0.45rem;
  background: white;
  color: #19465a;
}
.join-actions .join {
  background: #105c60;
  color: white;
}
.join-actions dialog {
  max-width: min(90vw, 24rem);
  padding: 22px;
  color: #173546;
  border: 1px solid #a7cbd0;
  border-radius: 12px;
}
.join-actions dialog::backdrop {
  background: #122c4566;
}
.close {
  float: right;
}
.join-actions small {
  background: white;
  color: #19465a;
}
</style>
