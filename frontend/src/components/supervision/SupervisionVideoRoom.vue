<template>
  <div class="supervision-video-room">
    <div v-if="sessionTitle" class="supervision-video-room__title">{{ sessionTitle }}</div>
    <VideoSessionRoom
      v-if="token && vonageSessionId && projectId"
      ref="videoRoomRef"
      :key="`${vonageSessionId}-${token.slice(0, 12)}`"
      :training-policy="trainingPolicy"
      :token="token"
      :session-id="vonageSessionId"
      :application-id="projectId"
      :api-key="projectId"
      :local-name="localName"
      :local-profile-photo-url="localProfilePhotoUrl"
      :layout="layout"
      :diagnostics="diagnostics"
      :can-recreate-room="canRecreateRoom"
      :promote-local-when-alone="promoteLocalWhenAlone"
      :equal-tiles-when-remote="equalTilesWhenRemote"
      :tile-focus="tileFocus"
      :focus-candidate="focusCandidate"
      :preserve-video-aspect="preserveVideoAspect"
      :video-fullscreen="videoFullscreen"
      :activity-notice="activityNotice"
      :raised-hands-notice="raisedHandsNotice"
      :hide-controls="hideControls"
      :hide-leave-control="hideLeaveControl"
      :controls-target="controlsTarget"
      :allow-tile-focus="allowTileFocus"
      :show-layout-controls="showLayoutControls"
      :mute-others-mode="muteOthersMode"
      :is-host-or-cohost="isHostOrCohost || isHost"
      :screen-share-mode="screenShareMode"
      :can-share-screen="canShareScreen"
      :can-grant-screen-share="canGrantScreenShare"
      :start-muted="startMuted"
      :start-video-off="startVideoOff"
      :play-join-tone="playJoinTone"
      :lobby-mode="lobbyMode"
      :interview-room="interviewRoom"
      @update:tile-focus="$emit('update:tileFocus', $event)"
      @update:video-fullscreen="$emit('update:videoFullscreen', $event)"
      @activity-notice-click="$emit('activity-notice-click', $event)"
      @leave-request="$emit('leave-request')"
      @connection-status="reportConnection($event.event, $event)"
      @disconnected="reportConnection('disconnected', $event); $emit('disconnected', $event)"
      @connected="reportConnection('connected'); $emit('connected', $event)"
      @error="reportConnection('connect-failed', $event); $emit('error', $event)"
      @recreate-room="$emit('recreate-room')"
      @meeting-ended="$emit('meeting-ended', $event)"
      @interview-guest-ended="$emit('interview-guest-ended', $event)"
      @training-state-changed="$emit('training-state-changed')"
      @hand-raised-change="$emit('hand-raised-change', $event)"
      @hands-map-change="$emit('hands-map-change', $event)"
      @audio-map-change="$emit('audio-map-change', $event)"
      @screen-sharing-change="$emit('screen-sharing-change', $event)"
      @reaction="$emit('reaction', $event)"
      @transcript-control="$emit('transcript-control', $event)"
      @cohost-granted="$emit('cohost-granted', $event)"
      @participant-left="$emit('participant-left', $event)"
    >
      <template #branding><slot name="branding" /></template>
      <template #extra-controls>
        <slot name="extra-controls" />
      </template>
    </VideoSessionRoom>
    <div v-else class="supervision-video-room__empty">
      <p>Waiting for video credentials…</p>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import VideoSessionRoom from '../video/VideoSessionRoom.vue';
import { useAuthStore } from '../../store/auth';
import { supervisionAccessFor } from '../../utils/supervisionInvitationAccess';
import { reportSupervisionConnection } from '../../utils/supervisionConnectionDiagnostics';

const videoRoomRef = ref(null);

const props = defineProps({
  interviewRoom: { type: Boolean, default: false },
  trainingPolicy: { type: Object, default: null },
  token: { type: String, default: '' },
  /** Vonage session id (preferred). Legacy alias: roomSid */
  vonageSessionId: { type: String, default: '' },
  sessionId: { type: [Number, String], default: null },
  roomSid: { type: String, default: '' },
  roomName: { type: String, default: '' },
  applicationId: { type: String, default: '' },
  apiKey: { type: String, default: '' },
  sessionTitle: { type: String, default: '' },
  isHost: { type: Boolean, default: false },
  layout: { type: String, default: 'standard' },
  diagnostics: { type: Object, default: null },
  canRecreateRoom: { type: Boolean, default: false },
  promoteLocalWhenAlone: { type: Boolean, default: true },
  /** When false, remotes fill the stage and local stays a small corner PiP. */
  equalTilesWhenRemote: { type: Boolean, default: true },
  tileFocus: { type: String, default: 'equal' },
  focusCandidate: { type: Boolean, default: false },
  preserveVideoAspect: { type: Boolean, default: false },
  videoFullscreen: { type: Boolean, default: false },
  activityNotice: { type: String, default: '' },
  raisedHandsNotice: { type: String, default: '' },
  hideControls: { type: Boolean, default: false },
  hideLeaveControl: { type: Boolean, default: false },
  controlsTarget: { type: String, default: '' },
  allowTileFocus: { type: Boolean, default: false },
  showLayoutControls: { type: Boolean, default: false },
  muteOthersMode: { type: String, default: 'host' },
  isHostOrCohost: { type: Boolean, default: false },
  /** everyone (default) | restricted — restricted uses canShareScreen + host grants */
  screenShareMode: { type: String, default: 'everyone' },
  canShareScreen: { type: Boolean, default: true },
  canGrantScreenShare: { type: Boolean, default: false },
  /** Join with microphone off (group supervision default for attendees). */
  startMuted: { type: Boolean, default: false },
  startVideoOff: { type: Boolean, default: false },
  playJoinTone: { type: Boolean, default: true },
  localDisplayName: { type: String, default: '' },
  localRoleLabel: { type: String, default: '' },
  localProfilePhotoUrl: { type: String, default: '' },
  lobbyMode: { type: Boolean, default: false },
  supervisionDiagnostics: { type: Boolean, default: false }
});

function reportConnection(event, detail) {
  if (props.supervisionDiagnostics) reportSupervisionConnection(props.sessionId, event, detail);
}

defineEmits([
  'disconnected',
  'connected',
  'training-state-changed',
  'error',
  'recreate-room',
  'update:tileFocus',
  'update:videoFullscreen',
  'activity-notice-click',
  'leave-request',
  'meeting-ended',
  'interview-guest-ended',
  'hand-raised-change',
  'hands-map-change',
  'audio-map-change',
  'reaction',
  'transcript-control',
  'cohost-granted',
  'participant-left',
  'screen-sharing-change'
]);

const authStore = useAuthStore();

const vonageSessionId = computed(() =>
  // Do not fall back to props.sessionId — callers use that for the supervision DB id.
  String(props.vonageSessionId || props.roomSid || '').trim()
);
const projectId = computed(() =>
  String(props.applicationId || props.apiKey || '').trim()
);
const localName = computed(() => {
  const role = String(props.localRoleLabel || (props.isHost ? 'Supervisor' : '')).trim();
  const fromProp = String(props.localDisplayName || '').trim();
  const u = authStore.user || {};
  const authPerson = `${u.preferredName || u.preferred_name || u.firstName || u.first_name || ''} ${u.lastName || u.last_name || ''}`.trim();
  const authName = authPerson || u.email || '';
  const authenticated = !!(authStore.isAuthenticated || u.id || authName);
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
  // Prefer real person name over email / stale "Guest" labels.
  const name = role.toLowerCase() === 'applicant' || supervisionAccessFor(props.sessionId)
    ? preferName(fromProp) : preferName(fromProp, authPerson, authName);
  let roleSafe = role;
  // Prefer an explicit role label (e.g. Host / Participant for team meetings).
  if (props.isHost && !roleSafe) roleSafe = 'Supervisor';
  else if (!props.isHost && role && role.toLowerCase() === 'guest' && authenticated) roleSafe = 'Supervisee';
  else if (!roleSafe && authenticated) roleSafe = props.isHost ? 'Supervisor' : 'Supervisee';
  // Team-meeting hosts should never fall through as "Supervisor".
  if (props.isHost && roleSafe.toLowerCase() === 'supervisor' && props.localRoleLabel) {
    roleSafe = String(props.localRoleLabel).trim() || roleSafe;
  }
  if (roleSafe && name && roleSafe.toLowerCase() !== name.toLowerCase()) return `You · ${roleSafe} · ${name}`;
  if (roleSafe) return `You · ${roleSafe}`;
  if (name) return `You · ${name}`;
  return authenticated ? 'You · Supervisee' : 'You';
});

const localProfilePhotoUrl = computed(() => {
  const fromProp = String(props.localProfilePhotoUrl || '').trim();
  if (fromProp) return fromProp;
  if (props.localRoleLabel.toLowerCase() === 'applicant' || supervisionAccessFor(props.sessionId)) return '';
  const u = authStore.user || {};
  return String(u.profile_photo_url || u.profilePhotoUrl || '').trim();
});

defineExpose({
  captureLocalCameraPhoto: () => videoRoomRef.value?.captureLocalCameraPhoto?.(),
  getTranscriptionStream: () => videoRoomRef.value?.getTranscriptionStream?.(),
  toggleMic: (...args) => videoRoomRef.value?.toggleMic?.(...args),
  toggleCamera: (...args) => videoRoomRef.value?.toggleCamera?.(...args),
  toggleScreenShare: (...args) => videoRoomRef.value?.toggleScreenShare?.(...args),
  applyViewOption: (...args) => videoRoomRef.value?.applyViewOption?.(...args),
  toggleRaiseHand: (...args) => videoRoomRef.value?.toggleRaiseHand?.(...args),
  sendReaction: (...args) => videoRoomRef.value?.sendReaction?.(...args),
  signalTranscriptControl: (...args) => videoRoomRef.value?.signalTranscriptControl?.(...args),
  signalCohostGrant: (...args) => videoRoomRef.value?.signalCohostGrant?.(...args),
  lockAllMics: (...args) => videoRoomRef.value?.lockAllMics?.(...args),
  unlockAllMics: (...args) => videoRoomRef.value?.unlockAllMics?.(...args),
  disconnect: (...args) => videoRoomRef.value?.disconnect?.(...args),
  muteAllExcept: (...args) => videoRoomRef.value?.muteAllExcept?.(...args),
  get remotes() { return videoRoomRef.value?.remotes || []; },
  get publishAudio() { return videoRoomRef.value?.publishAudio; },
  get publishVideo() { return videoRoomRef.value?.publishVideo; },
  get sharingScreen() { return videoRoomRef.value?.sharingScreen; },
  get screenSharing() { return videoRoomRef.value?.screenSharing; },
  get videoFullscreen() { return videoRoomRef.value?.videoFullscreen; },
  get localHandRaised() { return videoRoomRef.value?.localHandRaised; },
  get handByConnection() { return videoRoomRef.value?.handByConnection; }
});
</script>

<style scoped>
.supervision-video-room {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 220px;
  background: #0f1117;
  border-radius: 10px;
  overflow: hidden;
  color: #fff;
}
.supervision-video-room__title {
  padding: 10px 14px;
  font-weight: 600;
  font-size: 0.95rem;
  background: rgba(255, 255, 255, 0.04);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.supervision-video-room__empty {
  flex: 1;
  display: grid;
  place-items: center;
  color: #889;
  padding: 24px;
}
</style>
