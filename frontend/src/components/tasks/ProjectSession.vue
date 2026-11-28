<template>
  <section class="project-session" aria-label="Project session">
    <header><div><strong>Project session</strong><p>{{ joined ? 'Your project is the shared workspace.' : session ? 'Your team has a session open in this project.' : 'Bring the team together around this project.' }}</p></div>
      <template v-if="!session && canEdit"><button type="button" :disabled="busy || !ready" @click="start('in_person')">Start in-person session</button><button type="button" :disabled="busy || !ready || !videoConfigured" :title="videoConfigured ? 'Start with team video beside the project' : 'Video is not configured for this environment'" @click="start('video')">Start video session</button></template>
      <button v-if="session && !joined" type="button" :disabled="busy" @click="join">Join {{ session.mode === 'video' ? 'video' : 'in-person' }} session</button>
      <template v-if="joined"><button type="button" @click="copyLink">{{ copied ? 'Link copied' : 'Copy session link' }}</button><button type="button" @click="leave">Leave</button><button v-if="isHost" type="button" :disabled="busy" @click="end">End for everyone</button></template>
    </header>
    <p v-if="error" class="session-error" role="alert">{{ error }} <button v-if="!ready" type="button" @click="poll">Retry</button></p>
    <template v-if="joined && session">
      <div class="session-status"><span>{{ session.mode === 'video' ? 'Video session' : 'In-person session' }} · {{ isHost ? 'You are presenting' : 'Team workspace' }}</span><label v-if="!isHost"><input v-model="following" type="checkbox" /> Follow presenter</label><span>{{ isHost ? 'Your tab changes are shared with everyone following.' : following ? 'Following the presenter’s project view.' : 'Exploring independently.' }}</span></div>
      <VideoSessionRoom v-if="video" :api-key="video.apiKey" :session-id="video.sessionId" :token="video.token" :local-name="localName" :is-host-or-cohost="isHost" :mute-others-mode="'none'" :compact="true" :start-muted="true" :start-video-off="true" :play-join-tone="false" :play-leave-tone="false" @disconnected="leave" @error="onVideoError" />
      <p v-else class="in-person-hint">Keep this workspace open on each device, or display it in the room. Project updates refresh while you meet.</p>
    </template>
  </section>
</template>
<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '../../store/auth';
import api from '../../services/api';
const VideoSessionRoom = defineAsyncComponent(() => import('../video/VideoSessionRoom.vue'));
const props = defineProps({ projectId: [Number,String], currentTab: String, canEdit: Boolean });
const emit = defineEmits(['sync-tab', 'refresh']);
const auth = useAuthStore(), route = useRoute(), session = ref(null), joined = ref(false), following = ref(true), video = ref(null), videoConfigured = ref(false), ready = ref(false), busy = ref(false), error = ref(''), copied = ref(false);
const localName = computed(() => auth.user?.firstName || auth.user?.first_name || 'You');
const isHost = computed(() => Number(session.value?.hostUserId) === Number(auth.user?.id));
const base = () => `/task-projects/${props.projectId}/session`;
let timer, stopped = false, ticks = 0, syncingTab = null, polling = false;
async function poll() {
  if (stopped || polling) return;
  polling = true;
  try {
    const { data } = await api.get(base(), { skipGlobalLoading: true });
    if (stopped) return;
    const oldInstance = session.value?.instanceId;
    session.value = data.session; videoConfigured.value = !!data.videoConfigured; ready.value = true;
    if (joined.value && (!data.session || (oldInstance && oldInstance !== data.session.instanceId))) { leave(); error.value = 'The session ended. You can continue working in the project.'; return; }
    if (joined.value && !isHost.value && following.value && data.session?.tab && data.session.tab !== props.currentTab) { syncingTab = data.session.tab; emit('sync-tab', data.session.tab); }
    if (joined.value && ++ticks % 5 === 0) emit('refresh');
  } catch (e) {
    if (stopped) return;
    if ([401,403,404].includes(e.response?.status)) leave();
    error.value = e.response?.data?.error?.message || 'The session could not refresh. Check your connection.';
  } finally { polling = false; }
}
async function start(mode) {
  busy.value = true; error.value = '';
  try { const { data } = await api.post(base(), { mode }, { skipGlobalLoading: true }); session.value = data.session; await join(); }
  catch (e) { error.value = e.response?.data?.error?.message || 'Could not start the session.'; } finally { busy.value = false; }
}
async function join() {
  busy.value = true; error.value = '';
  try {
    const { data } = await api.post(`${base()}/join`, {}, { skipGlobalLoading: true });
    if (stopped) return;
    session.value = data.session; video.value = data.video; joined.value = true; following.value = true;
    if (data.session?.tab) { syncingTab = data.session.tab; emit('sync-tab', data.session.tab); }
    emit('refresh');
  } catch (e) { error.value = e.response?.data?.error?.message || 'Could not join the session.'; } finally { busy.value = false; }
}
function leave() { joined.value = false; video.value = null; }
async function end() {
  busy.value = true; error.value = '';
  try { await api.delete(base(), { skipGlobalLoading: true }); leave(); session.value = null; }
  catch (e) { error.value = e.response?.data?.error?.message || 'Could not end the session.'; } finally { busy.value = false; }
}
async function copyLink() {
  const url = new URL(window.location.href); url.searchParams.set('projectSession','1');
  try { await navigator.clipboard.writeText(url.toString()); copied.value = true; } catch { error.value = 'Copy the address from your browser to invite project members.'; }
}
function onVideoError() { error.value = 'Video could not connect. Leave and rejoin to retry. Your project remains available.'; }
watch(() => props.currentTab, async tab => {
  if (syncingTab === tab) { syncingTab = null; return; }
  if (!joined.value || !isHost.value) return;
  try { await api.put(base(), { tab }, { skipGlobalLoading: true }); }
  catch { error.value = 'Could not share this view. Check your connection.'; }
});
watch(following, enabled => { if (enabled && session.value?.tab && !isHost.value) emit('sync-tab', session.value.tab); });
onMounted(async () => { await poll(); if (session.value && route.query.projectSession === '1') await join(); if (!stopped) timer = setInterval(poll, 3000); });
onUnmounted(() => { stopped = true; clearInterval(timer); leave(); });
</script>
<style scoped>
.project-session{margin:16px 24px;border:1px solid var(--app-line,var(--border-color,#d6ded8));background:var(--app-surface,var(--bg-primary,#fff));border-radius:12px;padding:16px;color:var(--app-ink,var(--text-primary,#203b37))}header{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header>div{margin-right:auto}header p{font-size:.9rem;margin:5px 0;color:var(--app-muted,var(--text-secondary,#526a63))}button{font:inherit;font-size:.9rem;border:1px solid var(--app-line,var(--border-color,#d6ded8));border-radius:8px;padding:9px 12px;cursor:pointer;color:inherit;background:transparent}button:disabled{opacity:.5;cursor:default}.session-status{display:flex;flex-wrap:wrap;gap:12px;align-items:center;font-size:.85rem;padding:14px 0}.session-status label{display:flex;gap:8px;align-items:center}.session-status input{width:18px;height:18px;margin:0}.in-person-hint{font-size:.9rem;line-height:1.6}.session-error{color:var(--danger,#a32929)}.project-session :focus-visible{outline:3px solid #1f6b5a;outline-offset:3px}.project-session :deep(.vsr){max-height:420px}
</style>
