<template>
  <div class="gsl" :class="{ 'gsl--video-fs': videoFullscreen }">
    <header v-if="!videoFullscreen" class="gsl__header">
      <div class="gsl__header-left">
        <BrandingLogo size="large" class="gsl__logo" />
        <div>
          <span class="auricwell-supervision-brand"><img src="/auricwell/mark.svg" alt="" />AuricWell · Supervision</span>
          <h1>{{ displayTitle }}</h1>
          <p class="gsl__meta">
            <span v-if="presenterSubtitle" class="gsl__presenter-line">{{ presenterSubtitle }}</span>
            <span v-if="sessionMeta">{{ sessionMeta }}</span>
            <span class="gsl__live">● Live</span>
          </p>
        </div>
      </div>
      <div class="gsl__header-right">
        <SupervisionShareLink :session-id="supervisionSessionId" :can-invite-guest="isSupervisor && !isInLobby" />
        <button v-if="!isInLobby" type="button" class="btn btn-secondary btn-sm" @click="tileFocus = 'collapsed'; presentationBandOpen = true">Presentation layout</button>
        <button
          v-if="isSupervisor || isPresenter"
          type="button"
          class="btn btn-secondary btn-sm"
          @click="viewAsAttendee = !viewAsAttendee"
        >
          {{ viewAsAttendee ? 'Exit attendee view' : 'View as attendee' }}
        </button>
        <button
          v-if="isSupervisor"
          type="button"
          class="btn btn-secondary btn-sm"
          title="Mute attendees, keeping presenters, hosts, and co-hosts unmuted"
          @click="muteAllExceptPresenters"
        >
          Mute attendees
        </button>
        <span class="gsl__count" title="Participants">{{ participantHint }}</span>
        <button type="button" class="btn btn-danger btn-sm" :disabled="ending" @click="onLeaveClick">
          {{ ending ? 'Ending…' : canEndForEveryone ? 'Leave / End session' : 'Leave session' }}
        </button>
      </div>
    </header>

    <div
      v-if="isGuestSession && !guestBannerDismissed && !videoFullscreen"
      class="gsl__guest-banner"
      role="status"
    >
      <p>
        You’re joined as a guest. To count attendance and log time, sign in with your account —
        you’ll return to this same session.
      </p>
      <div class="gsl__guest-banner-actions">
        <button type="button" class="btn btn-danger btn-sm gsl__guest-login-btn" @click="$emit('guest-login')">
          Log in to claim attendance
        </button>
        <button
          type="button"
          class="gsl__guest-banner-x"
          aria-label="Dismiss guest sign-in reminder"
          title="Dismiss"
          @click="guestBannerDismissed = true"
        >×</button>
      </div>
    </div>

    <div
      v-if="showTranscriptionNotice && !videoFullscreen"
      class="gsl__transcript-banner"
      role="status"
    >
      <span class="gsl__transcript-dot" :class="{ 'gsl__transcript-dot--inactive': !transcriptionActive }" aria-hidden="true" />
      <p><strong>{{ transcriptionStatus }}.</strong> When enabled, live speech may be captured and summarized for participants with access.</p>
      <button
        type="button"
        class="gsl__transcript-x"
        aria-label="Dismiss transcription notice"
        @click="transcriptionNoticeDismissed = true"
      >×</button>
    </div>

    <SupervisionVideoLobbyPanel
      v-if="showLobbyPanel"
      :session-id="numericSessionId"
      :is-supervisor="isSupervisor"
      theme="dark"
      :overlay="videoFullscreen"
    />

    <section v-if="!isInLobby" class="gsl__consent" role="status">
      <p>This session uses audio transcription and summaries for authorized participants. Transcription starts automatically when the facilitator joins and can be paused using the session controls.</p>
      <p>Your current supervision agreement still needs your signature and your assigned supervisor’s countersignature. Pending signatures do not block transcription.</p>
      <a href="/supervision/agreements" target="_blank" rel="noopener noreferrer">Review or sign your supervision agreement (new tab)</a>
      <p>{{ transcriptHint || (transcriptRequested && transcriptAllowed && !transcriptPaused ? 'Transcription is on.' : 'Preparing transcription…') }}</p>
    </section>

    <div
      class="gsl__top-row"
      :class="{ 'gsl__top-row--compact': videoStripCollapsed, 'gsl__top-row--grow': !videoFullscreen && !showWaitingRoomStage && !presentationBandOpen }"
    >
    <div
      class="gsl__video-strip"
      :class="{
        'gsl__video-strip--lobby': showWaitingRoomStage,
        'gsl__video-strip--collapsed': videoStripCollapsed,
        'gsl__video-strip--featured': videoStripFeatured
      }"
    >
      <SupervisionWaitingRoomStage
        v-if="showWaitingRoomStage"
        :pip="prioritizeSelfView"
        :meeting-title="displayTitle"
        :host-present="hostPresent"
        :host-role-label="hostRoleLabel"
        :host-status-label="hostStatusLabel"
        :goals="[]"
        :agenda="waitingAgenda"
        @show-waiting-room="prioritizeSelfView = false"
      />
      <aside
        v-if="showWaitingRoomStage && !prioritizeSelfView"
        class="gsl__lobby-rail"
        aria-label="Session preview"
      >
        <div
          class="gsl__self-stage gsl__self-stage--pip"
          @click="onSelfStageClick"
        >
          <SupervisionVideoRoom
            supervision-diagnostics
            v-if="token && vonageSessionId && applicationId"
            ref="videoRoomRef"
            :token="token"
            :vonage-session-id="vonageSessionId"
            :room-sid="vonageSessionId"
            :application-id="applicationId"
            :api-key="applicationId"
            :session-title="''"
            :session-id="supervisionSessionId"
            :is-host="isSupervisor"
            :is-host-or-cohost="isSupervisor"
            screen-share-mode="restricted"
            :can-share-screen="canShareScreenByDefault"
            :can-grant-screen-share="canGrantScreenShare"
            mute-others-mode="host"
            :start-muted="joinMutedByDefault"
            lobby-mode
            :diagnostics="diagnostics"
            :local-display-name="localDisplayName"
            :local-role-label="localRoleLabel"
            :local-profile-photo-url="localProfilePhotoUrl"
            layout="standard"
            @disconnected="$emit('disconnected', $event)"
            @connected="onVideoConnected"
            @meeting-ended="$emit('meeting-ended', $event)"
          />
          <span class="gsl__self-pip-label">You · tap to enlarge</span>
        </div>
      </aside>
      <div
        v-else
        class="gsl__self-stage"
        :class="{
          'gsl__self-stage--featured': showWaitingRoomStage && prioritizeSelfView
        }"
        @click="onSelfStageClick"
      >
        <SupervisionVideoRoom
          supervision-diagnostics
          v-if="token && vonageSessionId && applicationId"
          ref="videoRoomRef"
          :token="token"
          :vonage-session-id="vonageSessionId"
          :room-sid="vonageSessionId"
          :application-id="applicationId"
          :api-key="applicationId"
          :session-title="''"
          :session-id="supervisionSessionId"
          :is-host="isSupervisor"
          :is-host-or-cohost="isSupervisor"
          screen-share-mode="restricted"
          :can-share-screen="canShareScreenByDefault"
          :can-grant-screen-share="canGrantScreenShare"
          mute-others-mode="host"
          :start-muted="joinMutedByDefault"
          show-layout-controls
          :diagnostics="diagnostics"
          :local-display-name="localDisplayName"
          :local-role-label="localRoleLabel"
          :local-profile-photo-url="localProfilePhotoUrl"
          layout="standard"
          :equal-tiles-when-remote="true"
          allow-tile-focus
          v-model:tile-focus="tileFocus"
          v-model:video-fullscreen="videoFullscreen"
          :activity-notice="videoFullscreenActivityNotice"
          :raised-hands-notice="videoFullscreenHandsNotice"
          @disconnected="$emit('disconnected', $event)"
          @connected="onVideoConnected"
          @hands-map-change="onHandsMapChange"
          @audio-map-change="onAudioMapChange"
          @participant-left="onParticipantLeft"
          @meeting-ended="$emit('meeting-ended', $event)"
          @activity-notice-click="onFullscreenActivityClick"
          @leave-request="onLeaveClick"
          @screen-sharing-change="onScreenSharingChange"
        >
          <template #extra-controls>
            <button type="button" class="btn btn-secondary btn-sm" @click="showSessionDetails">Show goals, agenda &amp; actions</button>
          </template>
        </SupervisionVideoRoom>
      </div>
    </div>

      <aside v-if="!videoFullscreen && !showWaitingRoomStage" class="gsl__workspace">
        <section class="gsl__workspace-section" :class="{ 'gsl__workspace-section--collapsed': !agendaOpen }">
          <button type="button" class="gsl__section-head" @click="agendaOpen = !agendaOpen">
            <span>Agenda</span>
            <span class="gsl__section-chevron" :class="{ 'gsl__section-chevron--open': agendaOpen }">▾</span>
          </button>
          <div v-show="agendaOpen" class="gsl__section-body">
            <MeetingAgendaPanel
              meeting-type="supervision_session"
              :meeting-id="numericSessionId || supervisionSessionId"
              :can-add-item="canEditAgenda"
              :embedded="true"
              :live="agendaOpen"
              :live-sidebar="true"
              theme="dark"
              @updated="refreshSharedContent"
            />
          </div>
        </section>
        <section class="gsl__workspace-section">
          <MeetingGoalsActionsPanel
            :session-id="numericSessionId || supervisionSessionId"
            section="both"
            :disabled="!canEditAgenda"
            live
            embedded
            @saved="refreshSharedContent"
          />
        </section>
        <section v-if="canFacilitate" class="gsl__workspace-section" :class="{ 'gsl__workspace-section--collapsed': !attendanceOpen }">
          <button type="button" class="gsl__section-head" @click="attendanceOpen = !attendanceOpen">
            <span>Attendance</span>
            <span class="gsl__section-chevron" :class="{ 'gsl__section-chevron--open': attendanceOpen }">▾</span>
          </button>
          <div v-show="attendanceOpen" class="gsl__section-body gsl__section-body--attendance">
            <MeetingAttendancePanel
              ref="attendancePanelRef"
              meeting-kind="supervision"
              :event-id="numericSessionId || supervisionSessionId"
              :live-poll="attendanceOpen"
              :raised-hands="raisedHandCount"
              :raised-hand-names="raisedHandNames"
              :muted-names="mutedParticipantNames"
            />
          </div>
        </section>
        <section class="gsl__workspace-section" :class="{ 'gsl__workspace-section--collapsed': !transcriptOpen }">
          <button type="button" class="gsl__section-head" @click="transcriptOpen = !transcriptOpen">
            <span>Transcript</span>
            <span class="gsl__section-chevron" :class="{ 'gsl__section-chevron--open': transcriptOpen }">▾</span>
          </button>
          <div v-show="transcriptOpen" class="gsl__section-body">
            <button type="button" class="btn btn-secondary" @click="toggleTranscriptCapture">{{transcriptPaused ? 'Resume transcription' : 'Pause transcription'}}</button>
            <p v-if="transcriptHint" class="gsl__transcript-hint">{{ transcriptHint }}</p>
            <pre v-if="transcriptCombined" class="gsl__transcript">{{ transcriptCombined }}</pre>
            <p v-else class="gsl__transcript-empty">Transcript will appear here once speech is detected.</p>
          </div>
        </section>
      </aside>
    </div>

    <div
      v-if="!videoFullscreen && !showWaitingRoomStage"
      class="gsl__presentation-band"
      :class="{
        'gsl__presentation-band--collapsed': !presentationBandOpen,
        'gsl__presentation-band--grow': presentationBandOpen && !chatBandOpen
      }"
    >
      <button type="button" class="gsl__section-head gsl__presentation-band-head" @click="presentationBandOpen = !presentationBandOpen">
        <span>Presentation</span>
        <span class="gsl__section-chevron" :class="{ 'gsl__section-chevron--open': presentationBandOpen }">▾</span>
      </button>
      <section v-show="presentationBandOpen" class="gsl__stage-wrap">
        <div v-if="canHandoffPresentation && availablePresentations.length > 1 && !editingSlide" class="gsl__handoff">
          <span>Switch presenter (replaces the presentation on everyone’s screen):</span>
          <button v-for="(deck, index) in availablePresentations" :key="deck.id" type="button" class="btn btn-secondary btn-sm"
            :disabled="Number(deck.id) === Number(presentation?.id) || (!isSupervisor && !isMyDeckActive && Number(deck.presenterUserId) !== Number(myPresentation?.presenterUserId))" @click="handoffPresentation(deck.id)">
            Presentation {{ index + 1 }} · {{ deck.presenterName || 'Presenter' }}
          </button>
        </div>
        <p v-if="presentationError" role="alert">{{ presentationError }}</p>
        <div class="gsl__stage">
          <template v-if="externalEmbedUrl">
            <iframe
              class="gsl__embed"
              :src="externalEmbedUrl"
              title="Presentation"
              allowfullscreen
            />
          </template>
          <template v-else-if="currentSlide">
            <div class="gsl__slide">
              <h2>{{ currentSlide.title || slideSectionLabel(currentSlide) }}</h2>
              <div v-if="hasCaseGlance" class="gsl__case-inline">
                <span v-if="caseSummary.client"><strong>Client</strong> {{ caseSummary.client }}</span>
                <span v-if="caseSummary.presentingConcerns"><strong>Concerns</strong> {{ caseSummary.presentingConcerns }}</span>
                <span v-if="caseSummary.duration"><strong>Duration</strong> {{ caseSummary.duration }}</span>
                <span v-if="caseSummary.setting"><strong>Setting</strong> {{ caseSummary.setting }}</span>
              </div>
              <div v-if="!editingSlide" class="gsl__slide-body" v-html="slideBodyHtml" />
              <div v-else class="gsl__slide-editor">
                <div class="gsl__slide-toolbar" role="toolbar" aria-label="Text formatting">
                  <button type="button" class="gsl__tool" title="Bold" @mousedown.prevent @click="applySlideFormat('bold')"><strong>B</strong></button>
                  <button type="button" class="gsl__tool" title="Italic" @mousedown.prevent @click="applySlideFormat('italic')"><em>I</em></button>
                  <button type="button" class="gsl__tool" title="Bullet list" @mousedown.prevent @click="applySlideFormat('insertUnorderedList')">• List</button>
                </div>
                <div
                  ref="slideEditor"
                  class="gsl__slide-richtext"
                  contenteditable="true"
                  role="textbox"
                  aria-multiline="true"
                  data-placeholder="Write your case content for this section…"
                  @input="onSlideBodyInput"
                />
                <label class="gsl__slide-notes-field">
                  <span>Presenter notes <em>(only you see these)</em></span>
                  <textarea v-model="slideEditDraft.presenterNotes" rows="2" @input="scheduleSlideSave" />
                </label>
              </div>
            </div>
          </template>
          <div v-else class="gsl__stage-empty">Presentation will appear here</div>
          <div class="gsl__stage-controls">
            <span>{{ slidePositionLabel }}</span>
            <div class="gsl__stage-nav">
              <template v-if="editingSlide">
                <span v-if="slideEditSaveStatus" class="gsl__slide-save-status">{{ slideEditSaveStatus }}</span>
                <button type="button" class="btn btn-primary btn-sm" :disabled="slideEditSaving" @click="saveSlideEdits">
                  {{ slideEditSaving ? 'Saving…' : 'Save section' }}
                </button>
                <button type="button" class="btn btn-secondary btn-sm" :disabled="slideEditSaving" @click="finishSlideEditing">
                  Done
                </button>
              </template>
              <template v-else>
                <button v-if="canControlSlides" type="button" class="btn btn-secondary btn-sm" @click="prevSlide">←</button>
                <button v-if="canControlSlides" type="button" class="btn btn-secondary btn-sm" @click="nextSlide">→</button>
                <button v-if="canEditCurrentSlide" type="button" class="btn btn-secondary btn-sm" @click="openSlideEditor">Edit section</button>
                <button v-if="canPresentMyDeck" type="button" class="btn btn-primary btn-sm" @click="presentMyDeck">Present</button>
                <button v-if="canStopPresenting" type="button" class="btn btn-secondary btn-sm" @click="stopPresenting">Stop presenting</button>
              </template>
            </div>
          </div>
        </div>

        <div v-if="showPresenterNotes" class="gsl__below">
          <div class="gsl__card">
            <h3>Presenter notes <small>visible to you</small></h3>
            <p>{{ currentSlide?.presenter_notes || 'No notes for this slide.' }}</p>
          </div>
        </div>
      </section>
    </div>

    <div
      v-if="!videoFullscreen && !showWaitingRoomStage"
      class="gsl__chat-bar"
      :class="{ 'gsl__chat-bar--collapsed': !chatBandOpen }"
    >
      <MeetingLiveActivityPanel
        :session-id="numericSessionId || supervisionSessionId"
        :join-token="joinToken"
        :join-identity="joinIdentity"
        :guest-display-name="localDisplayName"
        :is-host="canFacilitate"
        :can-create-polls="canFacilitate"
        :can-answer-questions="canFacilitate"
        :start-open="true"
        :below-video="true"
        theme="dark"
        @update:open="chatBandOpen = $event"
        @activity-notice="onLiveActivityNotice"
      />
    </div>

    <div
      v-if="showHostLeaveModal"
      class="gsl__modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gsl-leave-title"
    >
      <div class="gsl__modal">
        <h3 id="gsl-leave-title">Leave Group Supervision?</h3>
        <p>
          Leave without ending disconnects you. The other participants can continue,
          and you can rejoin. Only the assigned supervisor can end the meeting for everyone.
        </p>
        <div class="gsl__modal-actions">
          <button type="button" class="btn btn-primary" :disabled="ending" @click="confirmLeaveOnly">
            Leave without ending
          </button>
          <button v-if="canEndForEveryone" type="button" class="btn btn-danger" :disabled="ending" @click="confirmEndForAll">
            {{ ending ? 'Ending…' : 'Leave and end meeting for everyone' }}
          </button>
          <button type="button" class="btn btn-ghost" :disabled="ending" @click="showHostLeaveModal = false">
            Cancel
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import SupervisionShareLink from './SupervisionShareLink.vue';
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import api, { isApiRateLimited } from '../../services/api';
import { useAuthStore } from '../../store/auth';
import { supervisionAccessFor } from '../../utils/supervisionInvitationAccess';
import BrandingLogo from '../BrandingLogo.vue';
import SupervisionVideoRoom from './SupervisionVideoRoom.vue';
import SupervisionVideoLobbyPanel from './SupervisionVideoLobbyPanel.vue';
import SupervisionWaitingRoomStage from './SupervisionWaitingRoomStage.vue';
import MeetingAgendaPanel from '../meetings/MeetingAgendaPanel.vue';
import MeetingGoalsActionsPanel from '../meetings/MeetingGoalsActionsPanel.vue';
import MeetingLiveActivityPanel from '../meetings/MeetingLiveActivityPanel.vue';
import MeetingAttendancePanel from '../meetings/MeetingAttendancePanel.vue';
import {
  supervisionLiveRoomProps,
  useSupervisionLiveSession
} from '../../composables/useSupervisionLiveSession';

const authStore = useAuthStore();

const props = defineProps({
  ...supervisionLiveRoomProps,
  isGuestSession: { type: Boolean, default: false },
  participantJoinUrl: { type: String, default: '' }
});
const emit = defineEmits(['leave', 'connected', 'meeting-ended', 'disconnected', 'guest-login']);

const videoRoomRef = ref(null);
const transcriptionNoticeDismissed = ref(false);
const tileFocus = ref('equal');
const videoFullscreen = ref(false);
const videoFullscreenActivityNotice = ref('');
let fullscreenNoticeTimer = null;
const waitingAgenda = ref([]);
const sharedGoals = ref([]);
const sharedActions = ref([]);
const anyScreenSharing = ref(false);
let contentLayoutReady = false;
let sharedContentPoll = null;
let sharedContentLoading = false;
let roomDisposed = false;
let pendingContentReveal = false;
let emptyLayoutAwaitingAdmission = false;
function showSessionDetails() {
  agendaOpen.value = true;
  videoFullscreen.value = false;
}
function onScreenSharingChange(active) {
  anyScreenSharing.value = active;
  if (!active && pendingContentReveal) {
    pendingContentReveal = false;
    void nextTick(showSessionDetails);
  }
}
function contentList(value) {
  if (Array.isArray(value)) return value;
  try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}
function sharedContentCounts() {
  return [sharedGoals.value, sharedActions.value, waitingAgenda.value].map(items =>
    items.filter(item => String(typeof item === 'string' ? item : item.text || item.title || '').trim()).length);
}
async function refreshSharedContent() {
  const sid = numericSessionId.value || Number(props.supervisionSessionId || 0);
  if (!sid || sharedContentLoading || isApiRateLimited()) return;
  sharedContentLoading = true;
  const before = sharedContentCounts();
  try {
    const [artifactResponse, agendaResponse] = await Promise.all([
      api.get(`/supervision/sessions/${sid}/artifacts`, { skipGlobalLoading: true, skipAuthRedirect: true }),
      api.get('/meeting-agendas', { params: { meetingType: 'supervision_session', meetingId: sid }, skipGlobalLoading: true, skipAuthRedirect: true })
    ]);
    if (roomDisposed) return;
    const artifact = artifactResponse?.data?.artifact || artifactResponse?.data || {};
    sharedGoals.value = contentList(artifact.goals || artifact.goals_json);
    sharedActions.value = contentList(artifact.actionItems || artifact.action_items_json);
    waitingAgenda.value = contentList(agendaResponse?.data?.items);
    const counts = sharedContentCounts();
    if (!contentLayoutReady && !counts.some(Boolean) && !presentation.value) {
      tileFocus.value = 'equal';
      videoFullscreen.value = !props.isInLobby;
      emptyLayoutAwaitingAdmission = props.isInLobby;
    } else if (contentLayoutReady && counts.some((count, index) => count > before[index])) {
      if (anyScreenSharing.value) pendingContentReveal = true;
      else showSessionDetails();
    }
    contentLayoutReady = true;
  } catch { /* Retain content and layout if the snapshot could not be loaded. */ }
  finally { sharedContentLoading = false; }
}

const showHostLeaveModal = ref(false);
const agendaOpen = ref(true);
const attendanceOpen = ref(true);
const transcriptOpen = ref(true);
/** Presentation/chat bands collapse into each other: collapsing chat frees its
 * space for the presentation band, and collapsing presentation frees its space
 * for the video row — so people decide the split themselves. */
const presentationBandOpen = ref(true);
const chatBandOpen = ref(true);
const guestBannerDismissed = ref(false);

const videoStripCollapsed = computed(() => (
  !videoFullscreen.value && tileFocus.value === 'collapsed'
));
const videoStripFeatured = computed(() => (
  !videoFullscreen.value
  && !videoStripCollapsed.value
  && ['local', 'remote', 'speaker'].includes(tileFocus.value)
));

function slideSectionLabel(slide) {
  const title = String(slide?.title || '').trim();
  if (title) return title;
  const key = String(slide?.section_key || '').trim();
  if (!key) return 'Case Presentation';
  return key
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const {
  numericSessionId,
  showLobbyPanel,
  showWaitingRoomStage,
  prioritizeSelfView,
  onSelfStageClick,
  viewAsAttendee,
  transcriptHint,
  transcriptionStatus,
  transcriptionActive,
    transcriptRequested,
    transcriptAllowed,
    availablePresentations,
    canHandoffPresentation,
    handoffPresentation,
    presentationError,
  transcriptCapturing,
  transcriptPaused,
  pauseLiveTranscript,
  resumeLiveTranscript,
  liveTranscriptPreview,
  sessionTranscriptPreview,
  currentSlide,
  presentation,
  canControlSlides,
  showPresenterNotes,
  isMyDeckActive,
  canPresentMyDeck,
  canStopPresenting,
  canEditCurrentSlide,
  presentMyDeck,
  stopPresenting,
  saveCurrentSlideContent,
  setPresentationEditingGuard,
  caseSummary,
  slidePositionLabel,
  slideBodyHtml,
  externalEmbedUrl,
  onVideoConnected,
  prevSlide,
  nextSlide
} = useSupervisionLiveSession(props, emit, {
  enablePresentation: true,
  enableActivityFeed: false,
  getAudioStream: () => videoRoomRef.value?.getTranscriptionStream?.(),
  isTranscriptVisible: () => transcriptOpen.value && !videoFullscreen.value
});

const editingSlide = ref(false);
const slideEditDraft = reactive({ bodyHtml: '', presenterNotes: '' });
const slideEditSaving = ref(false);
const slideEditSaveStatus = ref('');
const slideEditor = ref(null);
let slideSaveTimer = null;
let slideSavePromise = null;
function scheduleSlideSave() {
  clearTimeout(slideSaveTimer);
  slideSaveTimer = setTimeout(() => { void saveSlideEdits(); }, 700);
}

function syncSlideEditor() {
  const el = slideEditor.value;
  if (!el) return;
  const html = String(slideEditDraft.bodyHtml || '');
  if (el.innerHTML !== html) el.innerHTML = html;
}

function openSlideEditor() {
  if (!canEditCurrentSlide.value) return;
  slideEditDraft.bodyHtml = String(currentSlide.value?.body_html || '');
  slideEditDraft.presenterNotes = String(currentSlide.value?.presenter_notes || '');
  editingSlide.value = true;
  slideEditSaveStatus.value = '';
  setPresentationEditingGuard(true);
  nextTick(syncSlideEditor);
}

function closeSlideEditor() {
  clearTimeout(slideSaveTimer);
  editingSlide.value = false;
  setPresentationEditingGuard(false);
}

function onSlideBodyInput() {
  slideEditDraft.bodyHtml = slideEditor.value?.innerHTML || '';
  scheduleSlideSave();
}

function applySlideFormat(command) {
  const el = slideEditor.value;
  if (!el || slideEditSaving.value) return;
  el.focus();
  try { document.execCommand(command, false, null); } catch { /* ignore */ }
  slideEditDraft.bodyHtml = el.innerHTML || '';
  scheduleSlideSave();
}

async function saveSlideEdits() {
  clearTimeout(slideSaveTimer);
  if (slideSavePromise) await slideSavePromise;
  if (!editingSlide.value) return true;
  slideEditDraft.bodyHtml = slideEditor.value?.innerHTML || '';
  const savedDraft = { bodyHtml: slideEditDraft.bodyHtml, presenterNotes: slideEditDraft.presenterNotes };
  slideEditSaving.value = true;
  slideEditSaveStatus.value = '';
  slideSavePromise = saveCurrentSlideContent(savedDraft);
  const ok = await slideSavePromise;
  slideSavePromise = null;
  slideEditSaving.value = false;
  slideEditSaveStatus.value = ok ? `Saved ${new Date().toLocaleTimeString()}` : 'Could not save — try again.';
  return ok;
}
async function finishSlideEditing() { if (await saveSlideEdits()) closeSlideEditor(); }

// Reset the local editor whenever navigation moves to a different slide.
watch(() => currentSlide.value?.id, () => {
  if (editingSlide.value) closeSlideEditor();
});

const displayTitle = computed(() => 'Group Supervision');
async function toggleTranscriptCapture() {
  try { if (transcriptPaused.value) await resumeLiveTranscript(); else await pauseLiveTranscript(); }
  catch (error) { transcriptHint.value = error.response?.data?.error?.message || 'Unable to change transcription. Please retry.'; }
}
const presenterSubtitle = computed(() => {
  const raw = String(props.sessionTitle || '').trim();
  const m = raw.match(/Presenting:\s*(.+)$/i);
  if (m?.[1]) return `Presenting: ${m[1].trim()}`;
  return '';
});
const joinMutedByDefault = computed(() => !props.isSupervisor);
const hasCaseGlance = computed(() => {
  const c = caseSummary.value || {};
  return !!(c.client || c.presentingConcerns || c.duration || c.setting);
});

watch(() => props.isInLobby, inLobby => {
  if (!inLobby && emptyLayoutAwaitingAdmission) {
    emptyLayoutAwaitingAdmission = false;
    if (!sharedContentCounts().some(Boolean) && !presentation.value) videoFullscreen.value = true;
  }
});
watch(() => presentation.value?.id, (id, previous) => {
  if (id && id !== previous) {
    if (anyScreenSharing.value) pendingContentReveal = true;
    else showSessionDetails();
  }
});
onMounted(() => {
  void refreshSharedContent();
  sharedContentPoll = setInterval(() => { void refreshSharedContent(); }, 8000);
});

const canFacilitate = computed(() => (
  !viewAsAttendee.value && (props.isSupervisor || props.isPresenter)
));

/** Agenda edit/status: host, co-host, or agency admin — not presenters/attendees. */
const canEditAgenda = computed(() => {
  if (viewAsAttendee.value) return false;
  if (props.isSupervisor) return true;
  if (supervisionAccessFor(props.supervisionSessionId)) return false;
  const role = String(authStore.user?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'support', 'clinical_practice_assistant'].includes(role);
});

/** Default screen share: host/co-host or tagged presenter (grants handled in VideoSessionRoom). */
const canShareScreenByDefault = computed(() => (
  !viewAsAttendee.value && (props.isSupervisor || props.isPresenter)
));
const canGrantScreenShare = computed(() => {
  if (viewAsAttendee.value) return false;
  if (props.isSupervisor) return true;
  if (supervisionAccessFor(props.supervisionSessionId)) return false;
  const role = String(authStore.user?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'support'].includes(role);
});

async function onLeaveClick() {
  if (props.ending) return;
  if (editingSlide.value && !await saveSlideEdits()) return;
  if (props.canEndForEveryone) {
    showHostLeaveModal.value = true;
    return;
  }
  emit('leave', { endForAll: false });
}

function confirmLeaveOnly() {
  if (props.ending) return;
  showHostLeaveModal.value = false;
  emit('leave', { endForAll: false });
}

function confirmEndForAll() {
  if (props.ending || !props.canEndForEveryone) return;
  showHostLeaveModal.value = false;
  emit('leave', { endForAll: true });
}

/** Presenter remotes are labeled "Presenter · Name" from the server-issued token role. */
function muteAllExceptPresenters() {
  const room = videoRoomRef.value;
  if (!room?.muteAllExcept) return;
  const list = room.remotes || [];
  const presenterConnectionIds = list
    .filter((r) => /^(presenter|supervisor|host|co[- ]?host)\b/i.test(String(r?.name || '').trim()))
    .map((r) => r.connectionId)
    .filter(Boolean);
  room.muteAllExcept(presenterConnectionIds);
}

const attendancePanelRef = ref(null);
const raisedHandCount = ref(0);
const raisedHandNames = ref([]);
const mutedParticipantNames = ref([]);

function onHandsMapChange(payload) {
  const map = payload?.byConnection || payload || {};
  const names = payload?.nameByConnection || {};
  raisedHandCount.value = Object.keys(map).filter((k) => map[k]).length;
  raisedHandNames.value = Object.keys(map)
    .filter((k) => map[k])
    .map((k) => names[k])
    .filter(Boolean);
}

function onAudioMapChange(payload) {
  const map = payload?.mutedByConnection || {};
  const names = payload?.nameByConnection || {};
  mutedParticipantNames.value = Object.keys(map)
    .filter((k) => map[k])
    .map((k) => names[k])
    .filter(Boolean);
}

function onParticipantLeft() {
  attendancePanelRef.value?.load?.({ quiet: true });
}

const showTranscriptionNotice = computed(() => (
  !transcriptionNoticeDismissed.value
  && !props.isInLobby
  && !!props.token
));

const transcriptCombined = computed(() => {
  const base = sessionTranscriptPreview.value;
  const live = liveTranscriptPreview.value;
  if (base && live) return `${base}\n${live}`;
  return base || live || '';
});

const videoFullscreenHandsNotice = computed(() => {
  if (!raisedHandCount.value) return '';
  const names = (raisedHandNames.value || []).filter(Boolean).slice(0, 2).join(', ');
  if (names && raisedHandCount.value <= 2) return names;
  if (names) return `${names} +${raisedHandCount.value - 2}`;
  return `${raisedHandCount.value} hand${raisedHandCount.value === 1 ? '' : 's'} raised`;
});

function onFullscreenActivityClick() {
  videoFullscreen.value = false;
  videoFullscreenActivityNotice.value = '';
}

function onLiveActivityNotice(payload) {
  const text = String(payload?.text || '').trim();
  if (!text || !videoFullscreen.value) return;
  videoFullscreenActivityNotice.value = text;
  if (fullscreenNoticeTimer) clearTimeout(fullscreenNoticeTimer);
  fullscreenNoticeTimer = setTimeout(() => { videoFullscreenActivityNotice.value = ''; }, 8000);
}

onUnmounted(() => {
  roomDisposed = true;
  clearInterval(sharedContentPoll);
  clearTimeout(slideSaveTimer);
  if (fullscreenNoticeTimer) clearTimeout(fullscreenNoticeTimer);
});

defineExpose({
  disconnect: (...args) => videoRoomRef.value?.disconnect?.(...args)
});
</script>

<style scoped>
.gsl {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  /* Scroll the whole shell rather than clipping content — small screens (iPad)
     need a reliable way to reach everything, especially chat. */
  overflow-y: auto;
  background: linear-gradient(180deg, color-mix(in srgb, var(--agency-secondary-color, #1d2633) 88%, #000), #0c1018);
  color: #eef2f8;
  padding: 12px 16px 16px;
  box-sizing: border-box;
  font-family: "Segoe UI", "Helvetica Neue", ui-sans-serif, system-ui, -apple-system, sans-serif;
}
.gsl--video-fs {
  padding: 0;
  background: #070a10;
}
.gsl__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}
.gsl__header-left, .gsl__header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}
.gsl__logo {
  flex: 0 0 auto;
}
.gsl__logo :deep(.logo-image) {
  height: 52px;
  max-height: 52px;
}
.gsl__header h1 {
  letter-spacing: -0.02em;
  color: #f4faf6;
  margin: 0;
  font-size: 1.35rem;
  font-weight: 800;
}
.gsl__presenter-line {
  color: #fde68a;
  font-weight: 700;
}
.gsl__case-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin: 0 0 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
  font-size: 0.82rem;
  color: #d1fae5;
}
.gsl__case-inline strong {
  display: inline-block;
  margin-right: 4px;
  color: #86efac;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.gsl__meta {
  margin: 2px 0 0;
  color: #a8b3c7;
  font-size: 0.85rem;
  display: flex;
  gap: 10px;
  align-items: center;
}
.gsl__live {
  color: #3dce7a;
  font-weight: 600;
}
.gsl__count {
  opacity: 0.85;
  font-size: 0.9rem;
}
/* Row 1: video + workspace side panel. Height is a flex-grow share of
   whatever vertical space is actually left after the header/banners — a real
   percentage of the screen rather than a pixel ceiling — and it absorbs the
   presentation band's space when that band is collapsed. */
.gsl__top-row {
  display: flex;
  gap: 12px;
  min-height: 0;
  flex: 3 1 0%;
  margin-bottom: 10px;
  transition: flex-grow 0.2s ease;
}
.gsl__top-row--grow {
  flex: 8 1 0%;
}
.gsl__video-strip {
  position: relative;
  border-radius: 14px;
  overflow: visible;
  background: #070a10;
  border: 1px solid rgba(255, 255, 255, 0.08);
  z-index: 6;
  /* Live (non-lobby): the lion's share of the row's width; the workspace
     panel next to it takes the rest. Lobby overrides this below since it's
     the row's only child there. */
  flex: 1 1 68%;
  min-width: 0;
  height: 100%;
  /* Floor so the presentation/chat bands below can never squeeze this so
     short that the video's own control bar wraps and gets clipped by this
     box's overflow:hidden — the page scrolls instead (see .gsl overflow-y). */
  min-height: min(40vh, 380px);
}
.gsl__video-strip--featured {
  flex-grow: 1.4;
}
.gsl__video-strip--collapsed {
  flex: 0 0 auto;
  height: auto;
  min-height: 88px;
  max-height: none;
}
.gsl__video-strip--collapsed :deep(.vsr__stage--focus-collapsed) { height: 104px; flex: 0 0 104px; }
.gsl__video-strip :deep(.supervision-video-room),
.gsl__video-strip :deep(.vsr) {
  height: 100%;
  min-height: 0;
  border-radius: 0;
  overflow: visible;
}
.gsl__video-strip :deep(.vsr__viewport),
.gsl__video-strip :deep(.vsr__stage) {
  min-height: 0;
  height: 100%;
  place-content: center;
}
/* Let the video component's own solo/duo/grid layout fill this larger box —
   it already stretches tiles evenly (2 columns x auto rows) with no dead
   space. A prior attempt to force auto-fit(160px) columns here backfired: on
   wide desktops it reserved several empty phantom columns whenever there were
   fewer than ~6 tiles, shrinking real tiles into a corner with a big blank
   gap next to them. Removed — bigger, fully-filled tiles beat tiny squares. */
.gsl__video-strip--lobby {
  overflow: hidden;
  border-radius: 16px;
  background: #0b1210;
  min-height: 66vh;
  height: auto;
  /* Lobby is the row's only child — take the full row width. */
  flex: 1 1 auto;
}
.gsl__lobby-rail {
  position: absolute;
  top: auto;
  right: 14px;
  bottom: 14px;
  z-index: 5;
  /* Percentage of the screen, not a fixed px ceiling — it should keep scaling
     up on bigger screens instead of topping out. */
  width: 46%;
  max-height: calc(100% - 28px);
  overflow: auto;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 10px;
  pointer-events: none;
}
.gsl__lobby-prep {
  pointer-events: auto;
  background: rgba(255, 255, 255, 0.92);
  color: #134e3a;
  border-radius: 18px;
  padding: 12px 14px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  max-height: 42%;
  overflow: auto;
  font-family: "Segoe UI", "Helvetica Neue", ui-sans-serif, system-ui, -apple-system, sans-serif;
}
.gsl__lobby-prep-kicker {
  margin: 0 0 8px;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #3f6b58;
}
.gsl__lobby-prep-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.gsl__lobby-prep-list li {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 8px;
  align-items: start;
  font-size: 0.86rem;
  line-height: 1.35;
}
.gsl__lobby-prep-tag {
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #166534;
  background: #dcfce7;
  border-radius: 999px;
  padding: 2px 7px;
}
.gsl__self-stage {
  position: relative;
  z-index: 3;
  height: 100%;
  min-height: inherit;
}
.gsl__self-stage--pip {
  position: relative;
  width: 100%;
  flex: 0 0 auto;
  min-height: 0;
  height: auto;
  border-radius: 14px;
  overflow: hidden;
  cursor: pointer;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
  border: 2px solid rgba(255, 255, 255, 0.4);
  z-index: 5;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
}
.gsl__self-stage--pip :deep(.supervision-video-room),
.gsl__self-stage--pip :deep(.vsr) {
  flex: 0 0 auto;
  min-height: 0 !important;
  height: auto;
}
.gsl__self-stage--pip :deep(.vsr__stage),
.gsl__self-stage--pip :deep(.vsr__tile) {
  min-height: 0 !important;
  height: 100%;
}
.gsl__self-stage--featured {
  position: absolute;
  inset: 0;
  z-index: 2;
}
.gsl__self-pip-label {
  position: absolute;
  left: 8px;
  top: 8px;
  z-index: 6;
  background: rgba(0, 0, 0, 0.55);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 0.72rem;
  font-weight: 700;
  pointer-events: none;
}
.gsl__case dd {
  margin: 2px 0 0;
}
.gsl__guest-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  background: rgba(127, 29, 29, 0.35);
  border: 1px solid rgba(248, 113, 113, 0.6);
  color: #fee2e2;
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.gsl__guest-banner p {
  margin: 0;
  flex: 1;
  line-height: 1.4;
  font-size: 0.9rem;
}
.gsl__guest-banner-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.gsl__guest-login-btn {
  animation: gsl-guest-pulse 1.8s ease-in-out infinite;
}
@keyframes gsl-guest-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.55); }
  50% { box-shadow: 0 0 0 8px rgba(239, 68, 68, 0); }
}
@media (prefers-reduced-motion: reduce) {
  .gsl__guest-login-btn { animation: none; }
}
.gsl__guest-banner-x {
  border: 0;
  background: transparent;
  color: #fecaca;
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
  flex-shrink: 0;
}
.gsl__guest-banner-x:hover {
  background: rgba(255, 255, 255, 0.1);
}
.gsl__transcript-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  background: rgba(6, 95, 70, 0.28);
  border: 1px solid rgba(52, 211, 153, 0.45);
  color: #d1fae5;
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.gsl__transcript-dot.gsl__transcript-dot--inactive {
  background: #94a3b8;
  box-shadow: none;
}
.gsl__transcript-banner p {
  margin: 0;
  flex: 1;
  line-height: 1.35;
  font-size: 0.88rem;
}
.gsl__transcript-dot {
  width: 8px;
  height: 8px;
  margin-top: 6px;
  border-radius: 50%;
  background: #34d399;
  box-shadow: 0 0 0 4px rgba(52, 211, 153, 0.25);
  flex-shrink: 0;
}
.gsl__transcript-x {
  border: 0;
  background: transparent;
  color: #a7f3d0;
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}
.gsl__workspace {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 14px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  overflow-y: auto;
  /* Fills the row's height next to the video, taking a fixed-ish share of its
     width (agenda/goals/actions/attendance don't need to grow past this). */
  flex: 0 1 340px;
  min-width: 260px;
  height: 100%;
}
/* Collapsible sections: auto-height when expanded, header-only when collapsed —
   siblings actually reflow into the freed space instead of leaving a gap. */
.gsl__workspace-section {
  flex: 0 0 auto;
  position: relative;
  z-index: 1;
  isolation: isolate;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  padding-bottom: 6px;
}
.gsl__workspace-section:last-child {
  border-bottom: 0;
}
.gsl__section-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: transparent;
  border: 0;
  color: #f8fafc;
  font-size: 0.92rem;
  font-weight: 700;
  padding: 4px 2px;
  cursor: pointer;
}
.gsl__section-chevron {
  color: #94a3b8;
  transition: transform 0.15s ease;
  transform: rotate(-90deg);
}
.gsl__section-chevron--open {
  transform: rotate(0deg);
}
.gsl__section-body {
  margin-top: 4px;
  max-height: 34vh;
  overflow: auto;
}
.gsl__section-body--attendance {
  max-height: 42vh;
}
.gsl__section-body :deep(.agenda-item),
.gsl__section-body :deep(.agenda-items li) {
  font-size: 0.9rem;
  line-height: 1.35;
}
.gsl__section-body :deep(.map) {
  color: #e8edf5;
}
.gsl__section-body :deep(.map__head h4) {
  color: #f8fafc;
}
.gsl__section-body :deep(.map__mins) {
  color: #cbd5e1 !important;
}
.gsl__section-body :deep(.map__name) {
  color: #e8edf5;
}
.gsl__section-body :deep(.map__list) {
  overflow: visible;
}
.gsl__transcript-hint {
  margin: 0 0 6px;
  font-size: 0.8rem;
  color: #93a0b8;
}
.gsl__transcript {
  margin: 0;
  white-space: pre-wrap;
  font-size: 0.78rem;
  line-height: 1.35;
  color: #d5deea;
}
.gsl__transcript-empty {
  margin: 0;
  font-size: 0.82rem;
  color: #8893a8;
}
.gsl__workspace :deep(.meeting-agenda-panel),
.gsl__workspace :deep(.mgap) {
  color: #e8edf5;
}
.gsl__workspace :deep(.mw-field),
.gsl__workspace :deep(.mlap__input) {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.14);
  color: #f3f6fb;
}
.gsl__workspace :deep(.muted) {
  color: #93a0b8;
}
/* Band 2: case presentation, full width below the video row. Grows to absorb
   the chat band's space when chat is collapsed; collapses to just its header
   (via the button below) to free space back up to the video row. */
.gsl__presentation-band {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1.6 1 0%;
  margin-bottom: 10px;
  transition: flex-grow 0.2s ease;
}
.gsl__presentation-band--grow {
  flex: 3.2 1 0%;
}
.gsl__presentation-band--collapsed {
  flex: 0 0 auto;
}
.gsl__presentation-band-head {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  margin-bottom: 6px;
  padding: 8px 12px;
}
.gsl__stage-wrap {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
/* Full-width chat/polls/Q&A bar under everything — the tabs stay horizontal and
   the whole thing is far easier to reach on a tablet than a buried side column. */
.gsl__chat-bar {
  flex: 1.6 1 0%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  transition: flex-grow 0.2s ease;
}
.gsl__chat-bar--collapsed {
  flex: 0 0 auto;
}
/* No outer height cap here — the panel's own S/M/L size presets already bound
   its height. A fixed cap previously fought the "L" preset (which wants up to
   840px) since this wrapper clips overflow, hiding the message input at the
   bottom of a tall panel. */
.gsl__stage {
  position: relative;
  background: #121722;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 14px;
  min-height: 160px;
  flex: 1 1 auto;
  padding: 14px 16px;
  overflow: auto;
}
.gsl__slide h2 {
  margin: 0 0 10px;
  font-size: 1.15rem;
  color: #f8fafc;
}
.gsl__stage-empty {
  color: #8893a8;
  display: grid;
  place-items: center;
  min-height: 140px;
}
.gsl__slide-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.gsl__slide-toolbar {
  display: flex;
  gap: 6px;
}
.gsl__tool {
  min-width: 32px;
  height: 30px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: #e8edf5;
  cursor: pointer;
  font-size: 0.82rem;
}
.gsl__slide-richtext {
  min-height: 140px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  padding: 10px 12px;
  color: #f3f6fb;
  line-height: 1.45;
  overflow: auto;
}
.gsl__slide-richtext:empty::before {
  content: attr(data-placeholder);
  color: #8893a8;
}
.gsl__slide-richtext:focus {
  outline: 2px solid #60a5fa;
  outline-offset: 1px;
}
.gsl__slide-notes-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.78rem;
  font-weight: 700;
  color: #cbd5e1;
}
.gsl__slide-notes-field em {
  font-weight: 500;
  color: #8893a8;
}
.gsl__slide-notes-field textarea {
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: #f3f6fb;
  padding: 8px 10px;
  font-family: inherit;
  resize: vertical;
}
.gsl__slide-save-status {
  font-size: 0.78rem;
  color: #86efac;
  font-weight: 600;
}
.gsl__embed {
  width: 100%;
  min-height: 200px;
  max-height: min(26vh, 260px);
  border: 0;
  border-radius: 8px;
  background: #000;
}
.gsl__modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(2, 6, 14, 0.72);
  display: grid;
  place-items: center;
  padding: 20px;
}
.gsl__modal {
  width: min(440px, 100%);
  background: #121722;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 14px;
  padding: 22px 20px;
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.45);
  color: #e8edf5;
}
.gsl__modal h3 {
  margin: 0 0 10px;
  font-size: 1.15rem;
  color: #f8fafc;
}
.gsl__modal p {
  margin: 0 0 18px;
  color: #94a3b8;
  line-height: 1.45;
  font-size: 0.92rem;
}
.gsl__modal-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gsl__modal-actions .btn {
  width: 100%;
  justify-content: center;
}
.gsl__stage-controls {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
  color: #a8b3c7;
}
.gsl__stage-nav { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.gsl__below {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 12px;
}
.gsl__card {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 14px;
}
.gsl__card h3 {
  margin: 0 0 8px;
  font-size: 0.95rem;
}
.gsl__card small {
  opacity: 0.65;
  font-weight: 400;
}
.gsl__case {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin: 0;
}
.gsl__case dt {
  font-size: 0.75rem;
  color: #93a0b8;
}
.gsl__case dd {
  margin: 2px 0 0;
}
@media (max-width: 980px) {
  .gsl__below, .gsl__case {
    grid-template-columns: 1fr;
  }
  .gsl__top-row {
    flex-direction: column;
  }
  .gsl__video-strip {
    flex: 1 1 auto;
    min-height: min(46vh, 420px);
  }
  .gsl__workspace {
    flex: 0 0 auto;
    height: auto;
    max-height: 42vh;
  }
  .gsl__video-strip--lobby {
    min-height: 54vh;
  }
  .gsl__lobby-rail {
    width: 58%;
    top: auto;
    bottom: 10px;
    right: 10px;
    max-height: 60%;
  }
  .gsl__lobby-prep { max-height: 36%; }
}
/* The media viewport and its controls share a bounded row; percentage heights
   on both used to push tiles behind the controls and leave a large empty stage. */
.gsl:not(.gsl--video-fs):not(.gsl--lobby) .gsl__top-row { flex: 0 0 auto; align-items: flex-start; }
.gsl:not(.gsl--video-fs) .gsl__video-strip:not(.gsl__video-strip--lobby) { flex: 1 1 68%; height: clamp(420px, 44vh, 520px); min-height: 0; }
.gsl:not(.gsl--video-fs) .gsl__video-strip:not(.gsl__video-strip--lobby) .gsl__self-stage { height: 100%; min-height: 0; }
.gsl:not(.gsl--video-fs) .gsl__video-strip:not(.gsl__video-strip--lobby) :deep(.vsr__viewport) { flex: 1 1 auto; height: auto; min-height: 0; }
.gsl:not(.gsl--video-fs) .gsl__video-strip:not(.gsl__video-strip--lobby) :deep(.vsr__stage) { height: auto; min-height: 0; }
.gsl:not(.gsl--video-fs) .gsl__video-strip--collapsed:not(.gsl__video-strip--lobby),
.gsl:not(.gsl--video-fs) .gsl__video-strip--collapsed .gsl__self-stage,
.gsl:not(.gsl--video-fs) .gsl__video-strip--collapsed :deep(.supervision-video-room),
.gsl:not(.gsl--video-fs) .gsl__video-strip--collapsed :deep(.vsr) { height: auto; min-height: 0; }
.gsl:not(.gsl--video-fs) .gsl__video-strip--collapsed :deep(.vsr__viewport) { flex: 0 0 auto; }
.gsl:not(.gsl--video-fs) .gsl__video-strip--collapsed :deep(.vsr__stage--focus-collapsed) { height: 104px; flex: 0 0 104px; }
.gsl:not(.gsl--video-fs) .gsl__workspace { height: auto; max-height: clamp(240px, 38vh, 440px); }
.gsl:not(.gsl--video-fs) .gsl__top-row--compact .gsl__workspace { max-height: 220px; }
.gsl:not(.gsl--video-fs) .gsl__presentation-band { flex: 0 0 auto; }
.gsl:not(.gsl--video-fs) .gsl__presentation-band:not(.gsl__presentation-band--collapsed) .gsl__stage { min-height: 260px; }
.gsl__consent { flex: 0 0 auto; padding: 10px 14px; margin-bottom: 10px; border: 1px solid #8fcdb2; border-radius: 10px; background: #18382f; color: #fff; }
.gsl__consent p { margin: 4px 0; }
.gsl__handoff { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
.gsl__slide-richtext :deep(ul), .gsl__slide-body :deep(ul) { list-style: disc outside; padding-left: 1.5rem; }
.gsl__slide-richtext :deep(ol), .gsl__slide-body :deep(ol) { list-style: decimal outside; padding-left: 1.5rem; }
.gsl__slide-richtext :deep(li), .gsl__slide-body :deep(li) { display: list-item; }
@media (max-width: 980px) {
  .gsl:not(.gsl--video-fs) .gsl__video-strip:not(.gsl__video-strip--lobby), .gsl:not(.gsl--video-fs) .gsl__workspace { width: 100%; flex: 0 0 auto; box-sizing: border-box; }
}
</style>

<style scoped>
.auricwell-supervision-brand { display:inline-flex; align-items:center; gap:6px; color:#52776c; font-size:12px; font-weight:700; letter-spacing:.06em; }
.auricwell-supervision-brand img { width:22px; height:26px; }
</style>
