<template>
  <div class="join-supervision-view">
    <MeetingSessionExitPanel
      v-if="sessionExit || (sessionHasEnded && !token)"
      :variant="sessionExit?.variant || 'host-ended'"
      :can-rejoin="sessionExit ? sessionExit.canRejoin : false"
      meeting-label="session"
      session-kind="supervision"
      :banner-dismissed="exitBannerDismissed"
      :closed-by-name="meetingClosedByName"
      :closed-at="liveEndedAt"
      :can-end-meeting="isSupervisor && canEndForEveryone && !sessionHasEnded"
      :ending="endingSession"
      :action-error="endError"
      @end-meeting="endFromExit"
      @rejoin="rejoinSession"
      @go-to-schedule="goToScheduleFromExit"
      @dismiss-banner="dismissHostEndedBanner"
    />
    <div v-else-if="resolving" class="join-placeholder">Resolving session…</div>
    <div v-else-if="error && !token && !sessionHasEnded" class="join-error">
      <p>{{ error }}</p>
      <button v-if="canRecoverRsvp" type="button" class="join-login-btn" :disabled="recoveringRsvp" @click="acceptRsvpAndJoin">{{ recoveringRsvp ? 'Updating RSVP…' : 'Update RSVP and join' }}</button>
      <button
        v-if="showLoginFallback"
        type="button"
        class="join-login-btn"
        @click="goLogin"
      >
        Log in to join
      </button>
      <button
        v-if="sessionExit === null && !showLoginFallback && !canRecoverRsvp"
        type="button"
        class="join-login-btn join-login-btn--secondary"
        :disabled="joinRetrySeconds > 0"
        @click="rejoinSession"
      >
        {{ joinRetrySeconds > 0 ? `Try again in ${joinRetrySeconds}s` : 'Try joining again' }}
      </button>
    </div>
    <SupervisionLiveRoom
      v-else-if="token && vonageSessionId && applicationId"
      ref="liveRoomRef"
      :presence-managed-externally="true"
      :supervision-session-id="numericSessionId || sessionId"
      :token="token"
      :vonage-session-id="vonageSessionId"
      :application-id="applicationId"
      :diagnostics="diagnostics"
      :session-title="sessionTitle || 'Supervision'"
      :session-meta="sessionMeta"
      :is-supervisor="isSupervisor"
      :can-end-for-everyone="canEndForEveryone"
      :ending="endingSession"
      :is-presenter="isPresenter"
      :is-in-lobby="isInLobby"
      :lobby-enabled-for-session="lobbyEnabledForSession"
      :join-identity="joinIdentity"
      :local-display-name="localDisplayName"
      :local-role-label="localRoleLabel"
      :local-profile-photo-url="localProfilePhotoUrl"
      :join-token="isOpaqueJoinRef ? String(sessionId || '') : ''"
      :host-present="hostPresent"
      :host-role-label="hostRoleLabel"
      :host-status-label="hostStatusLabel"
      :waiting-goals="waitingGoals"
      :waiting-agenda="waitingAgenda"
      :waiting-action-items="waitingActionItems"
      :is-guest-session="isGuestJoin"
      :participant-join-url="participantJoinUrl"
      @leave="onLeaveRequest"
      @connected="onVideoConnected"
      @meeting-ended="onMeetingEnded"
      @disconnected="onVideoDisconnected"
      @guest-login="goLogin"
    />
    <div v-else class="join-placeholder">Loading…</div>
    <Teleport to="body">
      <p v-if="endingSession" class="join-session-action" role="status">{{ endStatus }}</p>
      <p v-else-if="endError && !sessionExit" class="join-session-action join-session-action--error" role="alert">{{ endError }}</p>
    </Teleport>
  </div>
</template>

<script setup>
import {finishMeetingTranscription} from '../../utils/finishMeetingTranscription';
import { ref, onMounted, onUnmounted, computed, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '../../store/auth';
import SupervisionLiveRoom from '../../components/supervision/SupervisionLiveRoom.vue';
import MeetingSessionExitPanel from '../../components/meetings/MeetingSessionExitPanel.vue';
import api, { isApiRateLimited } from '../../services/api';
import { rateLimitRetryAt } from '../../utils/rateLimitRetry';
import { resolveHostImpliedPortalSlug } from '../../utils/orgScopedPath';
import { supervisionAccessFor } from '../../utils/supervisionInvitationAccess';
import { reportSupervisionConnection } from '../../utils/supervisionConnectionDiagnostics';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

const sessionId = computed(() => route.params.sessionId);
const organizationSlug = computed(() => route.params.organizationSlug);
const hostPortalSlug = computed(() => resolveHostImpliedPortalSlug());

const resolving = ref(false);
const error = ref('');
const joinRetrySeconds = ref(0);
const showLoginFallback = ref(false);
const canRecoverRsvp = ref(false), recoveringRsvp = ref(false);
const token = ref('');
const vonageSessionId = ref('');
const applicationId = ref('');
const diagnostics = ref(null);
const roomName = ref('');
const sessionTitle = ref('');
const sessionMeta = ref('');
const numericSessionId = ref(null);
const admissionPollInterval = ref(null);
const presencePollInterval = ref(null);
const isSupervisor = ref(false);
const canEndForEveryone = ref(false);
const isPresenter = ref(false);
const roomMode = ref('main');
const lobbyEnabledForSession = ref(false);
const joinIdentity = ref('');
const localDisplayName = ref('');
const localRoleLabel = ref('');
const localProfilePhotoUrl = ref('');
const hostPresent = ref(false);
const hostRoleLabel = ref('Supervisor');
const hostStatusLabel = ref('');
const waitingGoals = ref([]);
const waitingAgenda = ref([]);
const waitingActionItems = ref([]);
const isGuestJoin = ref(false);
const joinAttemptedForPath = ref('');
const intentionalLeave = ref(false);
const sessionExit = ref(null);
const exitBannerDismissed = ref(false);
const liveRoomRef = ref(null);
const videoConnected = ref(false);
const liveEndedAt = ref(null);
const meetingClosedByName = ref('');
const participantJoinUrl = ref('');
const endingSession = ref(false);
const endStatus = ref('');
const endError = ref('');
let disconnectedWhileEnding = false;
let joinInFlight = false;
let admissionInFlight = false;
let presenceInFlight = false;
let admissionGeneration = 0;
let presenceGeneration = 0;
let joinRetryTimer = null;
let disposed = false;

function clearJoinRetry() {
  if (joinRetryTimer) clearInterval(joinRetryTimer);
  joinRetryTimer = null;
  joinRetrySeconds.value = 0;
}

function showJoinError(e, fallback) {
  if (disposed) return;
  clearJoinRetry();
  if (Number(e?.response?.status) !== 429) {
    error.value = e?.response?.data?.error?.message || e?.message || fallback;
    return;
  }
  error.value = 'The service is temporarily busy. Please wait a moment and try joining again.';
  const retryAt = rateLimitRetryAt(e, Date.now(), 5000);
  const tick = () => {
    joinRetrySeconds.value = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
    if (!joinRetrySeconds.value) clearJoinRetry();
  };
  tick();
  if (joinRetrySeconds.value) joinRetryTimer = setInterval(tick, 1000);
}

const sessionHasEnded = computed(() => !!liveEndedAt.value);

function applyClosurePayload(data = {}) {
  const closedAt = data.meetingClosedAt || data.liveEndedAt || data.live_ended_at || data.closedAt || null;
  if (closedAt) liveEndedAt.value = closedAt;
  const closedBy = String(
    data.meetingClosedByName
    || data.closedByName
    || data.liveEndedByName
    || ''
  ).trim();
  if (closedBy) meetingClosedByName.value = closedBy;
}

const isInLobby = computed(() => roomMode.value === 'lobby' || String(roomName.value || '').endsWith('-lobby'));
const isOpaqueJoinRef = computed(() => {
  const ref = String(sessionId.value || '').trim();
  return !!ref && !/^\d+$/.test(ref);
});

function applyTokenPayload(data) {
  const tok = (data.token || data.data?.token || '').trim();
  token.value = tok;
  vonageSessionId.value = String(data.sessionId || data.roomSid || data.vonageSessionId || '').trim();
  applicationId.value = String(data.applicationId || data.apiKey || '').trim();
  diagnostics.value = data.diagnostics || null;
  roomName.value = data.roomName || data.room_name || '';
  isSupervisor.value = !!data.isSupervisor;
  isPresenter.value = !!data.isPresenter;
  roomMode.value = String(data.roomMode || (String(roomName.value || '').endsWith('-lobby') ? 'lobby' : 'main')).toLowerCase();
  lobbyEnabledForSession.value = !!(data.lobbyEnabledForSession ?? data.waitingRoomEnabled);
  sessionTitle.value = data.sessionTitle || data.session_title || sessionTitle.value;
  if (data.supervisionSessionId) numericSessionId.value = Number(data.supervisionSessionId);
  sessionMeta.value = data.sessionType ? String(data.sessionType) : '';
  joinIdentity.value = String(data.identity || '').trim();
  isGuestJoin.value = !!data.guest || String(data.identity || '').startsWith('guest-');
  const u = authStore.user || {};
  const authPerson = `${u.firstName || u.first_name || ''} ${u.lastName || u.last_name || ''}`.trim();
  const authName = authPerson || u.email || '';
  const fromApi = String(data.displayName || '').trim();
  // Prefer a real person name over an email (API sometimes falls back to email).
  const preferName = (...cands) => {
    for (const c of cands) {
      const t = String(c || '').trim();
      if (t && !t.includes('@') && t.toLowerCase() !== 'guest') return t;
    }
    for (const c of cands) {
      const t = String(c || '').trim();
      if (t && t.toLowerCase() !== 'guest') return t;
    }
    return '';
  };
  localDisplayName.value = supervisionAccessFor(numericSessionId.value || sessionId.value)
    ? preferName(fromApi) : preferName(authPerson, fromApi, authName);
  const roleFromApi = String(data.roleLabel || '').trim();
  localRoleLabel.value = (roleFromApi && roleFromApi.toLowerCase() !== 'guest')
    ? roleFromApi
    : 'Supervisee';
  if (Object.prototype.hasOwnProperty.call(data, 'hostPresent')) {
    hostPresent.value = !!data.hostPresent;
  }
  if (data.hostRoleLabel) hostRoleLabel.value = String(data.hostRoleLabel);
  if (data.hostStatusLabel) hostStatusLabel.value = String(data.hostStatusLabel);
  if (Array.isArray(data.goals)) waitingGoals.value = data.goals;
  if (Array.isArray(data.agenda)) waitingAgenda.value = data.agenda;
  if (Array.isArray(data.actionItems)) waitingActionItems.value = data.actionItems;
}

function stopAdmissionPolling() {
  admissionGeneration++;
  admissionInFlight = false;
  if (admissionPollInterval.value) {
    clearInterval(admissionPollInterval.value);
    admissionPollInterval.value = null;
  }
}

function stopPresenceHeartbeat() {
  presenceGeneration++;
  presenceInFlight = false;
  if (presencePollInterval.value) {
    clearInterval(presencePollInterval.value);
    presencePollInterval.value = null;
  }
}

function startAdmissionPolling() {
  stopAdmissionPolling();
  admissionPollInterval.value = setInterval(pollAdmissionStatus, 2000);
}

async function pollAdmissionStatus() {
  const sid = sessionId.value;
  if (disposed || intentionalLeave.value || !sid || !isInLobby.value || admissionInFlight || isApiRateLimited()) return;
  const generation = admissionGeneration;
  admissionInFlight = true;
  try {
    const resp = await api.get(`/supervision/sessions/${encodeURIComponent(sid)}/admission-status`, {
      skipAuthRedirect: true,
      skipGlobalLoading: true
    });
    if (disposed || intentionalLeave.value || generation !== admissionGeneration) return;
    const data = resp?.data || {};
    if (data.roomMode === 'ended' || data.sessionEnded) {
      onMeetingEnded(data);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(data, 'hostPresent')) {
      hostPresent.value = !!data.hostPresent;
    }
    if (data.hostRoleLabel) hostRoleLabel.value = String(data.hostRoleLabel);
    if (data.hostStatusLabel) hostStatusLabel.value = String(data.hostStatusLabel);
    if (Array.isArray(data.goals)) waitingGoals.value = data.goals;
    if (Array.isArray(data.agenda)) waitingAgenda.value = data.agenda;
    if (Array.isArray(data.actionItems)) waitingActionItems.value = data.actionItems;
    if (data.sessionTitle && !sessionTitle.value) sessionTitle.value = String(data.sessionTitle);
    if (data.admitted && data.token) {
      videoConnected.value = false;
      applyTokenPayload(data);
      stopAdmissionPolling();
      // Keep heartbeat running (already started in lobby).
      startPresenceHeartbeat();
    }
  } catch (e) {
    if (!disposed && !intentionalLeave.value && generation === admissionGeneration && Number(e?.response?.status) === 410) {
      onMeetingEnded(e?.response?.data);
    }
  } finally {
    if (generation === admissionGeneration) admissionInFlight = false;
  }
}

function startPresenceHeartbeat() {
  stopPresenceHeartbeat();
  const generation = presenceGeneration;
  const tick = async () => {
    const sid = numericSessionId.value || sessionId.value;
    const identity = joinIdentity.value;
    if (disposed || intentionalLeave.value || generation !== presenceGeneration || !sid || !identity || presenceInFlight || isApiRateLimited()) return;
    presenceInFlight = true;
    try {
      const { data } = await api.post(
        `/supervision/sessions/${encodeURIComponent(sid)}/join-presence`,
        {
          identity,
          action: 'heartbeat',
          inMainRoom: videoConnected.value && !isInLobby.value,
          displayName: localDisplayName.value || undefined
        },
        { skipAuthRedirect: true, skipGlobalLoading: true }
      );
      if (!disposed && !intentionalLeave.value && generation === presenceGeneration) canEndForEveryone.value = data?.canEndForEveryone === true;
    } catch (e) {
      if (!disposed && !intentionalLeave.value && generation === presenceGeneration) {
        if (Number(e?.response?.status) === 410) onMeetingEnded(e?.response?.data);
        else canEndForEveryone.value = false;
      }
    } finally {
      if (generation === presenceGeneration) presenceInFlight = false;
    }
  };
  void tick();
  // Faster than stale window so hosts keep seeing lobby waiters.
  presencePollInterval.value = setInterval(tick, 10000);
}

async function leavePresence() {
  const sid = numericSessionId.value || sessionId.value;
  const identity = joinIdentity.value;
  if (!sid || !identity) return;
  try {
    await api.post(
      `/supervision/sessions/${encodeURIComponent(sid)}/join-presence`,
      { identity, action: 'leave' },
      { skipAuthRedirect: true, skipGlobalLoading: true, timeout: 10000 }
    );
  } catch { /* ignore */ }
}

function teardownLiveSession({ keepHostEndPermission = false } = {}) {
  if (!keepHostEndPermission) canEndForEveryone.value = false;
  stopAdmissionPolling();
  stopPresenceHeartbeat();
  try {
    liveRoomRef.value?.disconnect?.(false);
  } catch { /* ignore */ }
  // Release media and show the exit immediately, even if attendance is slow.
  void leavePresence();
  token.value = '';
  vonageSessionId.value = '';
  roomName.value = '';
  videoConnected.value = false;
}

function showSessionExit({ variant = 'left', canRejoin = true } = {}) {
  sessionExit.value = { variant, canRejoin: !!canRejoin && !sessionHasEnded.value };
  exitBannerDismissed.value = false;
}

function dismissHostEndedBanner() {
  exitBannerDismissed.value = true;
  goToScheduleFromExit();
}

function navigateAway() {
  const slug = organizationSlug.value;
  if (authStore.isAuthenticated) {
    if (slug) router.push(`/${slug}/my-schedule`).catch(() => {});
    else router.push('/my-schedule').catch(() => {});
    return;
  }
  error.value = 'You left the session. Use Rejoin below if the room is still open.';
  sessionExit.value = null;
}

function goToScheduleFromExit() {
  sessionExit.value = null;
  exitBannerDismissed.value = false;
  navigateAway();
}

async function rejoinSession() {
  if (endingSession.value || joinInFlight || joinRetrySeconds.value > 0) return;
  endError.value = '';
  clearJoinRetry();
  if (sessionHasEnded.value) {
    showSessionExit({ variant: 'host-ended', canRejoin: false });
    return;
  }
  sessionExit.value = null;
  exitBannerDismissed.value = false;
  intentionalLeave.value = false;
  error.value = '';
  joinAttemptedForPath.value = '';
  reportSupervisionConnection(numericSessionId.value || sessionId.value, 'rejoin-requested');
  await fetchTokenAndJoin();
}

async function endFromExit() {
  if (!isSupervisor.value || sessionHasEnded.value) return;
  await endLiveSessionForEveryone();
}
async function endLiveSessionForEveryone() {
  if (endingSession.value) return;
  if (!canEndForEveryone.value) {
    endError.value = 'Only the assigned supervisor can end this meeting for everyone. You can leave without ending it.';
    return;
  }
  const sid = numericSessionId.value || sessionId.value;
  if (!sid || !window.confirm('Are you sure you want to end this meeting for everyone?')) return;
  endingSession.value = true;
  disconnectedWhileEnding = false;
  endError.value = '';
  endStatus.value = 'Saving transcript before ending the session…';
  try {
    await finishMeetingTranscription(`/supervision/sessions/${encodeURIComponent(sid)}`);
    if (disposed || sessionHasEnded.value) return;
    endStatus.value = 'Ending the session for everyone…';
    const { data } = await api.post(`/supervision/sessions/${encodeURIComponent(sid)}/end-live`, {}, {
      skipGlobalLoading: true,
      skipAuthRedirect: true,
      timeout: 20000
    });
    if (disposed) return;
    applyClosurePayload(data || {});
    liveEndedAt.value = liveEndedAt.value || new Date().toISOString();
    await finishLeave({ variant: 'ended-by-you', canRejoin: false });
  } catch (e) {
    if (disposed || sessionHasEnded.value) return;
    if ([403, 409].includes(Number(e?.response?.status))) canEndForEveryone.value = false;
    endError.value = e?.response?.data?.error?.message || e?.message || 'Unable to end the session. Please retry.';
    if (disconnectedWhileEnding) await finishLeave({ variant: 'connection-lost', canRejoin: true });
  } finally {
    endingSession.value = false;
    endStatus.value = '';
  }
}

async function finishLeave({ variant = 'left', canRejoin = true } = {}) {
  intentionalLeave.value = true;
  // Losing camera/microphone or the video connection must not strand the host.
  // This retains only the last server-verified UI capability; transcript/end
  // endpoints independently recheck current assignment and membership on click.
  teardownLiveSession({keepHostEndPermission:isSupervisor.value && canRejoin && !sessionHasEnded.value});
  showSessionExit({ variant, canRejoin });
}

async function onLeaveRequest(payload = {}) {
  if (endingSession.value || intentionalLeave.value || sessionExit.value) return;
  const endForAll = payload?.endForAll === true;
  if (endForAll) {
    await endLiveSessionForEveryone();
    return;
  }
  await finishLeave({ variant: 'left', canRejoin: !sessionHasEnded.value });
}

function onMeetingEnded(payload = {}) {
  if (disposed) return;
  applyClosurePayload(payload || {});
  liveEndedAt.value = liveEndedAt.value || new Date().toISOString();
  endError.value = '';
  endingSession.value = false;
  endStatus.value = '';
  if (['host-ended', 'ended-by-you'].includes(sessionExit.value?.variant)) return;
  void finishLeave({ variant: 'host-ended', canRejoin: false });
}

function onVideoDisconnected(payload = {}) {
  if (disposed || intentionalLeave.value || sessionExit.value) return;
  videoConnected.value = false;
  if (endingSession.value) {
    disconnectedWhileEnding = true;
    return;
  }
  const variant = payload?.reason === 'alone-timeout' ? 'alone-timeout'
    : ['networkDisconnected', 'serverRotation'].includes(payload?.reason) ? 'connection-lost' : 'left';
  void finishLeave({ variant, canRejoin: !sessionHasEnded.value });
}

function onVideoConnected() {
  if (disposed || intentionalLeave.value) return;
  videoConnected.value = true;
  startPresenceHeartbeat();
}

function goLogin() {
  const slug = organizationSlug.value;
  if (slug) {
    router.push(`/${slug}/login?redirect=${encodeURIComponent(route.fullPath)}`);
  } else {
    router.push(`/login?redirect=${encodeURIComponent(route.fullPath)}`);
  }
}

/**
 * @returns {Promise<'continue'|'redirected'|'error'>}
 */
async function resolveAndRedirect() {
  const sid = sessionId.value;
  if (!sid) {
    error.value = 'Invalid session';
    return 'error';
  }
  resolving.value = true;
  error.value = '';
  try {
    const resp = await api.get(`/supervision/join-info/${encodeURIComponent(sid)}`, { skipAuthRedirect: true });
    const data = resp?.data || {};
    const slug = String(data.orgSlug || '').trim();
    if (data.canonicalJoinUrl) {
      const target = new URL(data.canonicalJoinUrl);
      if (route.query?.account === '1') target.searchParams.set('account', '1');
      if (target.protocol === 'https:' && target.origin !== window.location.origin) {
        window.location.replace(target.href);
        return 'redirected';
      }
    }

    if (!slug) {
      error.value = 'Session organization not found';
      joinAttemptedForPath.value = '';
      return 'error';
    }
    if (Number(data.sessionId || 0) > 0) numericSessionId.value = Number(data.sessionId);
    const joinLink = String(
      data.joinUrl
      || data.participantJoinUrl
      || data.participant_join_url
      || ''
    ).trim();
    if (joinLink) participantJoinUrl.value = joinLink;
    applyClosurePayload(data);
    if (data.liveEndedAt || data.meetingClosedAt || sessionHasEnded.value) {
      intentionalLeave.value = true;
      showSessionExit({ variant: 'host-ended', canRejoin: false });
      return 'error';
    }

    // Dedicated portal hosts strip /{slug}/… — stay on /join/supervision/:id and continue.
    const hostSlug = String(hostPortalSlug.value || '').trim().toLowerCase();
    if (hostSlug && hostSlug === slug.toLowerCase()) {
      return 'continue';
    }
    if (slug !== organizationSlug.value) {
      joinAttemptedForPath.value = '';
      const joinKey = String(data.joinToken || sid).trim();
      router.replace(`/${slug}/join/supervision/${encodeURIComponent(joinKey)}${route.query?.account === '1' ? '?account=1' : ''}`);
      return 'redirected';
    }
    return 'continue';
  } catch (e) {
    if (Number(e?.response?.status || 0) === 410 || e?.response?.data?.liveEndedAt) {
      applyClosurePayload(e?.response?.data || {});
      liveEndedAt.value = liveEndedAt.value || e?.response?.data?.liveEndedAt || new Date().toISOString();
      intentionalLeave.value = true;
      showSessionExit({ variant: 'host-ended', canRejoin: false });
      return 'error';
    }
    showJoinError(e, 'Session not found');
    joinAttemptedForPath.value = '';
    return 'error';
  } finally {
    resolving.value = false;
  }
}

function appearsLoggedInLocally() {
  if (authStore.isAuthenticated) return true;
  try {
    return !!(localStorage.getItem('user') || localStorage.getItem('authToken'));
  } catch {
    return false;
  }
}

async function requestVideoToken(sid, { authRetry = false } = {}) {
  const headers = {};
  if (authRetry) {
    try {
      const storedToken = localStorage.getItem('authToken');
      if (storedToken) headers.Authorization = `Bearer ${storedToken}`;
    } catch { /* ignore */ }
  }
  return api.get(`/supervision/sessions/${encodeURIComponent(sid)}/video-token`, {
    skipAuthRedirect: true,
    skipGlobalLoading: true,
    headers
  });
}

async function fetchTokenAndJoin() {
  if (joinInFlight) return;
  joinInFlight = true;
  error.value = '';
  showLoginFallback.value = false;
  canRecoverRsvp.value = false;
  const sid = sessionId.value;
  try {
    let resp;
    try {
      resp = await requestVideoToken(sid);
    } catch (firstErr) {
      const firstStatus = Number(firstErr?.response?.status || 0);
      // iPad/Safari: cookie may lag a beat after navigation; retry with Bearer if we look logged in.
      if (firstStatus === 401 && appearsLoggedInLocally()) {
        await new Promise((r) => setTimeout(r, 350));
        resp = await requestVideoToken(sid, { authRetry: true });
      } else {
        throw firstErr;
      }
    }
    applyTokenPayload(resp?.data || {});
    // Heartbeat in lobby too — otherwise waiters vanish from the host list after ~25s.
    startPresenceHeartbeat();
    if (isInLobby.value) startAdmissionPolling();
    return;
  } catch (e) {
    const status = Number(e?.response?.status || 0);
    reportSupervisionConnection(numericSessionId.value || sid, 'join-request-failed', { code: status });
    if (status === 401) {
      showLoginFallback.value = true;
      error.value = 'Please log in to join this session.';
      return;
    }
    if (status === 403 && appearsLoggedInLocally() && numericSessionId.value) {
      try {
        const { data } = await api.get(`/supervision/sessions/${numericSessionId.value}/rsvp`, { skipAuthRedirect: true });
        if (data.status === 'DECLINED' && data.canAccept) {
          canRecoverRsvp.value = true;
          error.value = 'You previously RSVP’d not attending. You can update your response and join this session.';
          return;
        }
      } catch { /* Keep the original access error when there is no current invitation. */ }
    }
    if (status === 409) {
      error.value = e?.response?.data?.error?.message
        || 'This session is full right now. When someone leaves, try the link again.';
      return;
    }
    if (status === 410 || e?.response?.data?.liveEndedAt) {
      applyClosurePayload(e?.response?.data || {});
      liveEndedAt.value = liveEndedAt.value || e?.response?.data?.liveEndedAt || new Date().toISOString();
      intentionalLeave.value = true;
      showSessionExit({ variant: 'host-ended', canRejoin: false });
      return;
    }
    showJoinError(e, 'Failed to join video room');
  } finally {
    joinInFlight = false;
  }
}

async function acceptRsvpAndJoin() {
  if (!canRecoverRsvp.value || recoveringRsvp.value) return;
  recoveringRsvp.value = true;
  try {
    await api.post(`/supervision/sessions/${numericSessionId.value}/rsvp`, { response: 'accepted', reason: '' });
    window.dispatchEvent(new CustomEvent('meeting-rsvp-changed'));
    await fetchTokenAndJoin();
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Could not update your RSVP. Please try again.';
  } finally { recoveringRsvp.value = false; }
}

async function runJoinFlowForCurrentRoute() {
  const pathKey = String(route.fullPath || '');
  if (joinAttemptedForPath.value === pathKey) return;
  clearJoinRetry();
  joinAttemptedForPath.value = pathKey;

  {
    const resolved = await resolveAndRedirect();
    if (resolved !== 'continue') return;
  }
  await fetchTokenAndJoin();
}

watch(
  () => [route.fullPath, organizationSlug.value, sessionId.value],
  () => {
    void runJoinFlowForCurrentRoute();
  },
  { immediate: true }
);

function onPageLeave() {
  void leavePresence();
}

onMounted(() => {
  window.addEventListener('pagehide', onPageLeave);
  window.addEventListener('beforeunload', onPageLeave);
});

onUnmounted(() => {
  disposed = true;
  clearJoinRetry();
  window.removeEventListener('pagehide', onPageLeave);
  window.removeEventListener('beforeunload', onPageLeave);
  stopAdmissionPolling();
  stopPresenceHeartbeat();
  if (!intentionalLeave.value) void leavePresence();
});
</script>

<style scoped>
.join-supervision-view {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-primary, #0f0f0f);
}
.join-session-action {
  position: fixed;
  top: max(12px, env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
  z-index: 10400;
  width: max-content;
  max-width: calc(100vw - 32px);
  margin: 0;
  padding: 14px 20px;
  border: 1px solid #6ee7b7;
  border-radius: 12px;
  background: #123d34;
  color: #fff;
  box-shadow: 0 4px 20px #0004;
}
.join-session-action--error { background: #7f1d1d; border-color: #fca5a5; }
.join-placeholder {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  padding: 24px;
}
.join-error {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: #b91c1c;
  padding: 24px;
  text-align: center;
}
.join-login-btn {
  border: none;
  border-radius: 10px;
  background: #15803d;
  color: #fff;
  font-weight: 700;
  padding: 10px 16px;
  cursor: pointer;
}
.join-login-btn--secondary {
  background: #1e293b;
  color: #e2e8f0;
}
.join-login-btn:disabled {
  opacity: 0.65;
  cursor: wait;
}
</style>
