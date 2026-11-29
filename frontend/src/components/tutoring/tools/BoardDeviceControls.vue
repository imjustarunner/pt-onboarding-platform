<template>
  <section class="device-controls">
    <h3>Student screen</h3>
    <button :disabled="busy" @click="issue(false)">Copy pairing link</button>
    <button :disabled="busy" @click="confirmHandoff = true">Use this device</button>
    <button :disabled="busy" @click="revoke">Disconnect student screen</button>
    <div v-if="confirmHandoff" role="group" aria-label="Hand over device">
      <p>
        Save any private drafts and close other staff tabs. Handing over this device signs you out. Sign in
        again to return as tutor.
      </p>
      <button :disabled="busy" @click="issue(true)">Sign out and hand over</button>
      <button :disabled="busy" @click="confirmHandoff = false">Keep tutoring</button>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
<script setup>
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '../../../store/auth';
const props = defineProps({
  request: { type: Function, required: true },
  currentBoard: { type: Function, required: true },
});
const busy = ref(false),
  message = ref(''),
  confirmHandoff = ref(false);
const route = useRoute();
async function issue(handoff) {
  busy.value = true;
  try {
    const boardId = await props.currentBoard();
    if (!boardId) throw new Error('Open a shared whiteboard first.');
    const { token } = await props.request('/board-device', 'post', { boardId });
    const slug = route.params.organizationSlug;
    const path = (slug ? '/' + encodeURIComponent(slug) : '') + '/tutoring/student-board#' + token;
    if (handoff) {
      await useAuthStore().logout('student_board_handoff', { skipStatusPrompt: true, redirectTo: path });
    } else {
      await navigator.clipboard.writeText(new URL(path, location.origin).href);
      message.value = 'Pairing link copied. Open it within five minutes on a signed-out student screen.';
    }
  } catch (e) {
    message.value = e.response?.data?.error?.message || e.message || 'Pairing failed. Try again.';
  } finally {
    busy.value = false;
    confirmHandoff.value = false;
  }
}
async function revoke() {
  busy.value = true;
  try {
    await props.request('/board-device', 'delete');
    message.value = 'Student screen disconnected.';
  } catch (e) {
    message.value = e.response?.data?.error?.message || 'Could not disconnect. Try again.';
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.device-controls {
  padding: 0.8rem;
  border: 1px solid #cadcde;
  border-radius: 10px;
}
.device-controls h3 {
  margin: 0 0 0.5rem;
}
.device-controls button {
  margin: 0.2rem 0.15rem;
}
.device-controls p {
  font-size: 0.875rem;
}
</style>
