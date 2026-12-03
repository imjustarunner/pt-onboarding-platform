<template>
  <MeetingDialInPanel v-if="!isGuestSession" meeting-type="supervision" :meeting-id="Number(supervisionSessionId)" />
  <IndividualSupervisionLiveRoom
    v-if="isIndividual"
    ref="activeRoomRef"
    v-bind="roomProps"
    @leave="$emit('leave', $event)"
    @connected="$emit('connected', $event)"
    @meeting-ended="$emit('meeting-ended', $event)"
    @disconnected="$emit('disconnected', $event)"
    @guest-login="$emit('guest-login')"
  />
  <GroupSupervisionLiveRoom
    v-else
    ref="activeRoomRef"
    v-bind="roomProps"
    @leave="$emit('leave', $event)"
    @connected="$emit('connected', $event)"
    @meeting-ended="$emit('meeting-ended', $event)"
    @disconnected="$emit('disconnected', $event)"
    @guest-login="$emit('guest-login')"
  />
</template>

<script setup>
import MeetingDialInPanel from '../meetings/MeetingDialInPanel.vue';
import { computed, ref, defineExpose } from 'vue';
import IndividualSupervisionLiveRoom from './IndividualSupervisionLiveRoom.vue';
import GroupSupervisionLiveRoom from './GroupSupervisionLiveRoom.vue';
import {
  isIndividualSupervisionType,
  supervisionLiveRoomProps
} from '../../composables/useSupervisionLiveSession';

const props = defineProps({
  ...supervisionLiveRoomProps,
  isGuestSession: { type: Boolean, default: false },
  participantJoinUrl: { type: String, default: '' }
});
defineEmits(['leave', 'connected', 'meeting-ended', 'disconnected', 'guest-login']);

const activeRoomRef = ref(null);

defineExpose({
  disconnect: (...args) => activeRoomRef.value?.disconnect?.(...args)
});

const isIndividual = computed(() => isIndividualSupervisionType(props.sessionMeta));

const roomProps = computed(() => ({
  presenceManagedExternally: props.presenceManagedExternally,
  supervisionSessionId: props.supervisionSessionId,
  token: props.token,
  vonageSessionId: props.vonageSessionId,
  applicationId: props.applicationId,
  diagnostics: props.diagnostics,
  sessionTitle: props.sessionTitle,
  sessionMeta: props.sessionMeta,
  isSupervisor: props.isSupervisor,
  canEndForEveryone: props.canEndForEveryone,
  ending: props.ending,
  isPresenter: props.isPresenter,
  isInLobby: props.isInLobby,
  lobbyEnabledForSession: props.lobbyEnabledForSession,
  participantHint: props.participantHint,
  joinIdentity: props.joinIdentity,
  localDisplayName: props.localDisplayName,
  localRoleLabel: props.localRoleLabel,
  localProfilePhotoUrl: props.localProfilePhotoUrl,
  joinToken: props.joinToken,
  hostPresent: props.hostPresent,
  hostRoleLabel: props.hostRoleLabel,
  hostStatusLabel: props.hostStatusLabel,
  waitingGoals: props.waitingGoals,
  waitingAgenda: props.waitingAgenda,
  waitingActionItems: props.waitingActionItems,
  isGuestSession: props.isGuestSession,
  participantJoinUrl: props.participantJoinUrl
}));
</script>
