<template>
  <aside v-if="(visible.length || pollError) && !inMeeting && !sessionBlocked" class="active-meeting-toasts" aria-label="Meetings you can join" aria-live="polite">
    <p v-if="pollError" role="alert" class="active-meeting-error">{{ pollError }} <button type="button" @click="refresh">Try again</button></p>
    <div v-for="meeting in visible" :key="`${meeting.key}:${meeting.latestJoin?.key || ''}`" class="active-meeting-toast" :class="{ 'active-meeting-toast--arrival': recentArrival(meeting) }">
      <div><strong>{{ meeting.title }}</strong><br><span v-if="recentArrival(meeting)">{{ meeting.latestJoin.displayName }} joined the meeting.</span>
        <span v-else>{{ meeting.isLive ? 'In progress' : 'Starting soon' }}</span>
        <br v-if="meeting.presentCount > 0"><span v-if="meeting.presentCount > 0">{{ meeting.presentCount }} {{ meeting.presentCount === 1 ? 'person here' : 'people here' }}<template v-if="meeting.waitingCount > 0"> · {{ meeting.waitingCount }} waiting for admission</template></span></div>
      <button type="button" @click="join(meeting)">{{ meeting.previouslyJoined ? 'Rejoin' : 'Join' }}</button>
      <button type="button" :aria-label="`Dismiss ${meeting.title} for this meeting`" @click="dismiss(meeting.key)">×</button>
    </div>
  </aside>
</template>
<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../../services/api';
import { navigateToJoinLink } from '../../utils/appJoinNavigation';
import { hasLiveMeeting } from '../../utils/liveMeetingPresence';
import { useActiveMeeting } from '../../composables/useActiveMeeting';
import {useAuthStore} from '../../store/auth';
import {useAgencyStore} from '../../store/agency';
import {useSessionLockStore} from '../../store/sessionLock';
const props = defineProps({ userId: { type: [Number,String], required: true } });
const route = useRoute();
const router = useRouter();
const mini = useActiveMeeting();
const auth=useAuthStore(),agency=useAgencyStore(),lock=useSessionLockStore();
const sessionBlocked=computed(()=>(lock.isLocked && !lock.bootVerifying)||lock.warningActive||lock.verificationFailed);
const scopeKey=computed(()=>`${Number(auth.user?.id)||0}:${Number(props.userId)||0}:${Number(agency.currentAgency?.id)||0}`);
const eligible=computed(()=>!!props.userId&&Number(props.userId)===Number(auth.user?.id)&&!sessionBlocked.value);
const pollError=ref('');
const prompts = ref([]);
const storageKey=()=>`meeting-dismissals:${props.userId}`;
function savedDismissals(){try{const value=JSON.parse(localStorage.getItem(storageKey())||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
const dismissed = ref(savedDismissals());
const now = ref(Date.now());
const meetingElsewhere = ref(hasLiveMeeting());
const inMeeting = computed(() => meetingElsewhere.value || route.meta?.publicMarketingHub || (mini.state.active && mini.state.connected !== false) || /\/join\/(team-meeting|supervision|invitation)(\/|$)/.test(route.path));
function recentArrival(meeting) {
  const joined = Date.parse(meeting.latestJoin?.joinedAt || '');
  return Number.isFinite(joined) && now.value >= joined && now.value - joined < 90000;
}
const visible = computed(() => prompts.value.filter(meeting => {
  const saved = dismissed.value[meeting.key];
  const until = typeof saved === 'number' ? saved : saved?.until;
  if (!(until > now.value)) return true;
  return recentArrival(meeting) && saved?.arrivalKey !== meeting.latestJoin?.key;
}));
let timer;
let inFlight = false;
let mounted = true,generation=0,lastFetchedAt=0;
async function refresh(force=false) {
  now.value = Date.now();
  meetingElsewhere.value = hasLiveMeeting();
  if (inFlight || !eligible.value || !mounted || document.visibilityState === 'hidden') return;
  if (!force && lastFetchedAt && Date.now() - lastFetchedAt < 15000) return;
  const key=scopeKey.value,request=generation,current=()=>mounted&&eligible.value&&key===scopeKey.value&&request===generation;
  inFlight = true;
  try {
    const { data } = await api.get('/meeting-invitations/active', { skipGlobalLoading: true, skipAuthRedirect: true });
    lastFetchedAt = Date.now();
    if(current()){prompts.value=Array.isArray(data?.prompts)?data.prompts:[];pollError.value='';}
  }catch{if(current())pollError.value='Meeting invitations could not be checked. Your existing invitations have been kept.';}
  finally{if(request===generation)inFlight=false;}
}
function dismiss(key) {
  if(!eligible.value)return;
  const meeting = prompts.value.find(row => row.key === key);
  dismissed.value = Object.fromEntries(Object.entries({ ...dismissed.value,
    [key]: { until: Date.now() + 7 * 86400000, arrivalKey: meeting?.latestJoin?.key || null }
  }).filter(([, saved]) => (typeof saved === 'number' ? saved : saved?.until) > Date.now()));
  try { localStorage.setItem(storageKey(), JSON.stringify(dismissed.value)); } catch { /* storage optional */ }
}
function join(meeting) { if(!eligible.value)return; navigateToJoinLink(router,meeting.joinUrl); }
function onFocus() { void refresh(true); }
function onVisible() { void refresh(false); }
watch(()=>[scopeKey.value,sessionBlocked.value],()=>{generation++;inFlight=false;lastFetchedAt=0;prompts.value=[];pollError.value='';dismissed.value=savedDismissals();if(eligible.value)void refresh(true);});
watch(() => route.path, () => { if (!inMeeting.value) void refresh(false); });
onMounted(() => { void refresh(true); timer=setInterval(()=>refresh(true),15000); window.addEventListener('focus',onFocus); document.addEventListener('visibilitychange',onVisible); });
onUnmounted(() => { mounted=false;generation++; clearInterval(timer); window.removeEventListener('focus',onFocus); document.removeEventListener('visibilitychange',onVisible); });
</script>
<style scoped>
.active-meeting-error{margin:0;padding:12px;border:1px solid #6ee7b7;border-radius:12px;background:#123d34;color:white;font:13px/1.5 system-ui,sans-serif}

.active-meeting-toasts { position:fixed; bottom:max(20px,env(safe-area-inset-bottom)); left:16px; z-index:1100; display:grid; gap:8px; width:min(440px,calc(100vw - 32px)); max-height:45dvh; overflow:auto; }
.active-meeting-toast { display:flex; align-items:center; gap:12px; padding:12px; color:#fff; background:#123d34; border:1px solid #6ee7b7; border-radius:12px; box-shadow:0 4px 20px #0004; }
.active-meeting-toast div { flex:1; min-width:0; overflow-wrap:anywhere; }
.active-meeting-toast button { min-height:44px; padding:6px 12px; border:0; border-radius:8px; cursor:pointer; background:#ecfdf5; color:#064e3b; }
.active-meeting-toast--arrival { animation: meeting-arrival 1s ease-in-out 3; }
@keyframes meeting-arrival { 50% { border-color: #fff; box-shadow: 0 0 0 3px #6ee7b777; } }
@media (prefers-reduced-motion: reduce) { .active-meeting-toast--arrival { animation: none; border-color: #fff; } }
</style>
