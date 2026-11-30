<template>
  <main class="student-device">
    <header>
      <div>Next Level Up · Learning Hub</div>
      <h1>Student board</h1>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="error && !closed" @click="retry" :disabled="reading">Try again</button>
    <div v-if="pending && !closed">
      Your last change is waiting to be saved.
      <button :disabled="saving" @click="retryChange">Retry my change</button>
      <button :disabled="saving" @click="pending = null">Discard my change</button>
    </div>
    <p v-if="!boardId && !error && !closed" role="status">Opening your board…</p>
    <SharedTeachingBoard
      v-if="boardId && !closed"
      :board-id="boardId"
      :events="events"
      :actor="actor"
      :save="save"
      :busy="!!error || saving || !!pending"
      teaching-tools
    />
    <button v-if="!closed && proof" @click="leave">Finish student work</button>
    <p v-if="closed" role="status">This student screen is closed.</p>
    <a v-if="closed" :href="loginPath">Return to tutor sign-in</a>
  </main>
</template>
<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { useAuthStore } from '../../store/auth';
import { useRoute } from 'vue-router';
import { getApiBaseUrl } from '../../utils/apiBaseUrl';
import SharedTeachingBoard from '../../components/meetings/SharedTeachingBoard.vue';

const auth = useAuthStore();
const slug = useRoute().params.organizationSlug;
const loginPath = (slug ? '/' + encodeURIComponent(slug) : '') + '/login';
const key = 'studentBoardDevice.' + (slug || '');
const pending = ref(null);
const api = getApiBaseUrl(),
  boardId = ref(null),
  events = ref([]),
  actor = ref(''),
  proof = ref(''),
  error = ref(''),
  closed = ref(false),
  reading = ref(false),
  saving = ref(false);
let invite = location.hash.slice(1),
  cursor = 0,
  stopped = false,
  timer;
async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(api + '/tutoring-sessions/board-device/' + path, {
    method,
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(proof.value ? { 'X-Student-Board': proof.value } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(data.error?.message || 'The board could not be reached.'), {
      status: response.status,
    });
  }
  return response.json();
}
function wipe() {
  clearTimeout(timer);
  sessionStorage.removeItem(key);
  proof.value = '';
  boardId.value = null;
  events.value = [];
  pending.value = null;
  closed.value = true;
}
function merge(rows) {
  const byId = new Map(events.value.map((e) => [e.id, e]));
  for (const row of rows) byId.set(row.id, row);
  events.value = [...byId.values()].sort((a, b) => a.id - b.id);
}
function report(e) {
  error.value = e.message;
  if ([401, 403, 410].includes(e.status)) wipe();
}
async function retry() {
  if (reading.value || stopped || closed.value) return;
  clearTimeout(timer);
  reading.value = true;
  try {
    if (
      auth.isAuthenticated ||
      localStorage.getItem('authToken') ||
      sessionStorage.getItem('__pt_demo_window_token__')
    )
      throw Object.assign(new Error('Sign out before using a student screen.'), { status: 403 });
    if (!proof.value) {
      const session = await fetch(api + '/users/me', {
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      });
      if (session.status !== 401)
        throw new Error(
          session.ok
            ? 'This browser is signed in. Use a signed-out browser or choose “Use this device” in the tutor’s Hub.'
            : 'Could not verify sign-out. Try again.',
        );
      if (invite) {
        const result = await request('exchange', { method: 'POST', body: { invite } });
        if (stopped || closed.value) return;
        proof.value = result.proof;
        invite = '';
        sessionStorage.setItem(key, proof.value);
      } else proof.value = sessionStorage.getItem(key) || '';
      if (!proof.value)
        throw Object.assign(new Error('Ask your tutor for a new pairing link.'), { status: 410 });
    }
    let more;
    do {
      const page = await request('page?afterId=' + cursor);
      if (stopped || closed.value) return;
      boardId.value = page.boardId;
      actor.value = page.actor;
      merge(page.artifacts);
      cursor = page.nextCursor;
      more = page.hasMore;
    } while (more);
    error.value = '';
  } catch (e) {
    report(e);
  } finally {
    reading.value = false;
  }
  if (!stopped && !closed.value && proof.value) timer = setTimeout(retry, error.value ? 3000 : 1000);
}
async function save(type, payload, requestId) {
  saving.value = true;
  try {
    const result = await request('page', { method: 'POST', body: { type, payload, requestId } });
    if (!closed.value) {
      merge([result.artifact]);
      pending.value = null;
    }
    return result;
  } catch (e) {
    if (!e.status || e.status >= 500) pending.value = { type, payload, requestId };
    else pending.value = null;
    report(e);
    throw e;
  } finally {
    saving.value = false;
  }
}
async function retryChange() {
  const change = pending.value;
  if (!change || closed.value) return;
  try {
    await save(change.type, change.payload, change.requestId);
    error.value = '';
  } catch {
    /* save keeps the pending action and error when retryable */
  }
}
async function leave() {
  try {
    await request('leave', { method: 'POST' });
    wipe();
    error.value = '';
  } catch (e) {
    report(e);
  }
}
function accountChanged(e) {
  if (e.newValue && ['user', 'authToken'].includes(e.key)) {
    wipe();
    error.value = 'The account in this browser changed. Pair a signed-out student screen.';
  }
}
function restore(event) {
  if (event.persisted) location.reload();
}
onMounted(() => {
  if (invite) {
    sessionStorage.removeItem(key);
    history.replaceState(history.state, '', location.pathname + location.search);
  }
  window.addEventListener('storage', accountChanged);
  window.addEventListener('pageshow', restore);
  retry();
});
onBeforeUnmount(() => {
  stopped = true;
  clearTimeout(timer);
  window.removeEventListener('storage', accountChanged);
  window.removeEventListener('pageshow', restore);
});
</script>
<style scoped>
.student-device {
  margin: auto;
  max-width: 100rem;
  padding: clamp(0.5rem, 2vw, 1.5rem);
  font: 1rem/1.4 system-ui;
  color: #16334b;
}
.student-device header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 2px solid #168074;
  margin-bottom: 0.7rem;
}
.student-device h1 {
  font-size: 1.3rem;
}
.student-device button {
  padding: 0.55rem 0.85rem;
}
</style>
