<template>
  <div
    class="join-team-meeting-view join-team-meeting-view--branded"
    :class="{ 'join-team-meeting-view--video-fs': videoFullscreen, 'join-team-meeting-view--interview': isInterviewMeeting }"
  >
    <InterviewEndedGuestPanel
      v-if="interviewGuestEnded"
      :headline="interviewGuestEnded.headline"
      :message="interviewGuestEnded.message"
      :people-ops-label="interviewGuestEnded.peopleOpsLabel"
      :agency-name="interviewGuestEnded.agencyName"
      :contact-email="interviewGuestEnded.contactEmail"
      :contact-phone="interviewGuestEnded.contactPhone"
      @done="goToScheduleFromExit"
    />
    <MeetingSessionExitPanel
      v-else-if="sessionExit || (meetingCompletedAt && !token)"
      :variant="sessionExit?.variant || 'host-ended'"
      :can-rejoin="sessionExit ? sessionExit.canRejoin : false"
      meeting-label="meeting"
      :session-kind="isInterviewMeeting ? 'interview' : 'team-meeting'"
      :banner-dismissed="exitBannerDismissed"
      :closed-by-name="meetingClosedByName"
      :closed-at="meetingCompletedAt"
      :can-end-meeting="isHost && canEndForEveryone && !meetingCompletedAt"
      :ending="completing"
      :action-error="completeError"
      @end-meeting="markCompletedAndLeave"
      @rejoin="rejoinMeeting"
      @go-to-schedule="goToScheduleFromExit"
      @dismiss-banner="dismissHostEndedBanner"
    />
    <div v-else-if="resolving || joiningPhase" class="join-placeholder">
      {{ joiningStatusText }}
      <div v-if="showEmployeeLogin" class="join-employee-login">
        <button type="button" class="btn btn-secondary btn-sm" @click="goToEmployeeLogin">
          Employee login
        </button>
      </div>
    </div>
    <div v-else-if="error && !token && !meetingCompletedAt" class="join-error">
      <p>{{ error }}</p>
      <div class="join-error-actions">
        <button type="button" class="btn btn-secondary btn-sm" @click="retryJoin">
          Retry
        </button>
        <button
          v-if="showEmployeeLogin"
          type="button"
          class="btn btn-primary btn-sm"
          @click="goToEmployeeLogin"
        >
          Employee login
        </button>
      </div>
    </div>
    <template v-else-if="token && (vonageSessionId || roomName)">
      <div
        v-if="showTranscriptionNotice && !videoFullscreen && !isInLobby"
        class="join-transcript-banner"
        role="status"
      >
        <span class="join-transcript-banner__dot" aria-hidden="true" />
        <p>{{ transcriptCapturing ? 'Speech capture is active in this browser. Captured speech may be summarized for attendees with workspace access.' : (transcriptHint || 'Transcription is enabled. Waiting for speech capture to start in this browser.') }}</p>
        <button
          type="button"
          class="join-transcript-banner__x"
          aria-label="Dismiss transcription notice"
          @click="transcriptionNoticeDismissed = true"
        >×</button>
      </div>
      <div v-if="guestLinkEnabled" class="join-guest-link-status" :class="{'join-guest-link-status--fullscreen':videoFullscreen}" role="status">
        {{ guestRoomOpen ? 'This room is open · Guests can join with the shared link.' : 'Guest link enabled · Guests wait for admission.' }}
      </div>
      <header v-if="!videoFullscreen" class="join-header">
        <div class="join-header__left">
          <InterviewRoomBrand v-if="isInterviewMeeting" :agency-name="meetingBrand?.name || agencyStore.currentAgency?.name || 'Your team'" :logo-url="meetingBrand?.logoUrl || joinHeaderLogoUrl || ''" />
          <BrandingLogo v-else size="large" class="join-header__logo" :logo-url="joinHeaderLogoUrl || undefined" />
          <div v-if="!isInterviewMeeting">
            <h1>{{ displayMeetingTitle }}</h1>
            <p class="join-header__meta">
              <span v-if="sessionMetaLine">{{ sessionMetaLine }}</span>
              <span class="join-header__live">● Live</span>
            </p>
          </div>
        </div>
        <div class="join-header__right">
          <button
            v-if="showEmployeeLogin"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="goToEmployeeLogin"
          >
            Employee login
          </button>
          <button
            v-if="showEnableAttendanceButton"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="enablingTracking"
            @click="enableAttendanceTracking"
          >
            {{ enablingTracking ? 'Enabling…' : 'Enable attendance' }}
          </button>
          <button
            v-if="showEnableTranscriptionButton"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="enablingTranscription"
            @click="enableTranscription"
          >
            {{ enablingTranscription ? 'Starting…' : 'Enable transcription' }}
          </button>
          <span v-if="enableTrackingError" class="join-tracking-error">{{ enableTrackingError }}</span>
          <button
            type="button"
            class="join-dark-toggle"
            :title="meetingDarkMode ? 'Switch to brand theme' : 'Switch to dark theme'"
            :aria-pressed="meetingDarkMode"
            @click="toggleMeetingDarkMode"
          >{{ meetingDarkMode ? '☀' : '🌙' }}</button>
          <div v-if="canManageMeetingLive" class="join-tools">
            <button type="button" class="btn btn-secondary btn-sm" @click="toolsOpen = !toolsOpen">Tools</button>
            <div v-if="toolsOpen" class="join-tools__menu">
              <button type="button" class="join-tools__item" @click="openAddAttendeeModal">
                Invite someone
              </button>
              <button
                v-if="canMuteParticipants && !isTraining"
                type="button"
                class="join-tools__item"
                @click="participantsPanelOpen = !participantsPanelOpen; toolsOpen = false"
              >
                Participants &amp; co-host
              </button>
              <template v-if="canMuteParticipants && !isTraining">
                <div class="join-tools__divider" />
                <button
                  v-if="!micsLocked"
                  type="button"
                  class="join-tools__item join-tools__item--warning"
                  @click="lockMics"
                >
                  🔇 Lock all mics
                </button>
                <button
                  v-else
                  type="button"
                  class="join-tools__item join-tools__item--success"
                  @click="unlockMics"
                >
                  🔓 Unlock mics
                </button>
              </template>
            </div>

          <!-- Participants / co-host panel -->
          <div v-if="canMuteParticipants && participantsPanelOpen" class="join-participants-panel">
            <div class="join-participants-panel__head">
              <span class="join-participants-panel__title">Participants</span>
              <button
                type="button"
                class="join-participants-panel__close"
                @click="participantsPanelOpen = false"
                aria-label="Close"
              >×</button>
            </div>
            <div class="join-participants-panel__body">
              <div v-if="!videoRoomRef?.remotes?.length" class="join-participants-panel__empty">
                No other participants yet.
              </div>
              <div
                v-for="remote in (videoRoomRef?.remotes || [])"
                :key="remote.connectionId || remote.streamId"
                class="join-participants-panel__row"
              >
                <span class="join-participants-panel__name">{{ cleanRemoteName(remote.name) }}</span>
                <span
                  v-if="coHostedConnectionIds.has(remote.connectionId)"
                  class="join-participants-panel__badge"
                >Co-host</span>
                <button
                  v-else
                  type="button"
                  class="join-participants-panel__cohost-btn"
                  @click="makeCoHost(remote)"
                >
                  Make co-host
                </button>
              </div>
            </div>
          </div>
          </div>
          <span
            v-if="canAdmitParticipants && waitingLobbyCount > 0"
            class="join-waiting-chip"
            title="People waiting to be admitted"
          >
            {{ waitingLobbyCount }} waiting
          </span>
          <span v-if="raisedHandCount" class="join-hand-chip" title="Hands raised">✋ {{ raisedHandCount }}</span>
          <span v-if="meetingCompletedAt" class="join-completed-chip">Session completed</span>
          <button v-if="!isInterviewMeeting" type="button" class="btn btn-danger btn-sm" @click="requestLeave">
            {{ isHost ? 'Leave / End meeting' : 'Leave meeting' }}
          </button>
        </div>
      </header>
      <Teleport to="body">
        <button v-if="isInterviewMeeting" type="button" class="interview-leave" @click="requestLeave">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M14 8l4 4-4 4M8 12h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          Leave interview
        </button>
      </Teleport>
      <MeetingDialInPanel v-if="!videoFullscreen && !showEmployeeLogin && resolvedEventId && canUseMeetingDialIn" meeting-type="team-meeting" :meeting-id="Number(resolvedEventId)" />
      <nav v-if="isInterviewMeeting && canSeeFullWorkspace && !isInLobby && !videoFullscreen" class="interview-jumps" aria-label="Interview sections">
        <button type="button" @click="jumpToInterviewSection('video')">Video</button>
        <button type="button" @click="jumpToInterviewSection('tools')">Interview guide</button>
        <button type="button" @click="jumpToInterviewSection('brief')">Candidate info</button>
      </nav>
      <div
        class="join-session-layout"
        :class="{
          'join-session-layout--interview': isInterviewMeeting && canSeeFullWorkspace && !isInLobby && !videoFullscreen,
          'join-session-layout--chat-only': !canSeeMeetingWorkspace,
          'join-session-layout--lobby': isInLobby && !videoFullscreen,
          'join-session-layout--video-focus': !chatPanelOpen || videoFullscreen,
          'join-session-layout--video-fs': videoFullscreen
        }"
      >
        <aside v-if="isInterviewMeeting && canSeeFullWorkspace && !isInLobby && !videoFullscreen" id="interview-candidate-brief" tabindex="-1" class="interview-candidate-brief" aria-label="Candidate materials">
          <div v-if="sharedInterviewQuestion?.text" class="interview-question-preview">
            <p>Applicant’s question view</p>
            <InterviewQuestionCard :question="sharedInterviewQuestion" variant="panel" />
          </div>
        </aside>
        <div ref="videoColumn" tabindex="-1" class="join-video" :class="{ 'join-video--lobby': isInLobby && !videoFullscreen }">
          <!-- Admission controls stay above the video so flex layout cannot squeeze them away. -->
          <SupervisionVideoLobbyPanel
            v-if="canAdmitParticipants && resolvedEventId && !meetingCompletedAt"
            class="join-host-lobby"
            :session-id="resolvedEventId"
            :is-supervisor="canAdmitParticipants"
            :admission-only="isInterviewMeeting && !isHost"
            :calendar-guests-enabled="canReviewCalendarGuests"
            meeting-kind="team-meeting"
            theme="dark"
            :overlay="videoFullscreen"
            @update:waiting-count="waitingLobbyCount = $event"
          />
          <SupervisionWaitingRoomStage
            v-if="isInLobby && !videoFullscreen"
            :meeting-title="displayMeetingTitle"
            :host-present="hostPresent"
            :host-role-label="hostRoleLabel"
            :host-status-label="hostStatusLabel"
            :goals="isGroupHuddle ? [] : waitingGoals"
            :agenda="waitingAgenda"
            :action-items="isHuddle ? [] : waitingActionItems"
          />
          <div
            class="join-video__stage"
            :class="{ 'join-video__stage--pip': isInLobby && !videoFullscreen, 'join-video__stage--collapsed': tileFocus === 'collapsed' && !videoFullscreen }"
          >
            <SupervisionVideoRoom
              v-if="!isTraining || trainingState"
              :interview-room="isInterviewMeeting"
              :training-policy="trainingPolicy"
              ref="videoRoomRef"
              :token="token"
              :vonage-session-id="vonageSessionId"
              :room-name="roomName"
              :application-id="applicationId"
              :diagnostics="diagnostics"
              :event-id="resolvedEventId || eventId"
              :is-host="isHost"
              :is-host-or-cohost="canMuteParticipants"
              :screen-share-mode="screenShareMode"
              :can-share-screen="canShareScreenByDefault"
              :can-grant-screen-share="canGrantScreenShare"
              :start-muted="!isHost"
              :start-video-off="isTraining ? (!trainingState?.proctor && (!trainingState?.event.videoDefaultOn || !trainingState?.event.videoAllowed)) : false"
              :mute-others-mode="muteOthersMode"
              :lobby-mode="isInLobby && !videoFullscreen"
              :show-layout-controls="!isInLobby"
              allow-tile-focus
              v-model:tile-focus="tileFocus"
              v-model:video-fullscreen="videoFullscreen"
              :activity-notice="videoFullscreenActivityNotice"
              :raised-hands-notice="videoFullscreenHandsNotice"
              layout="standard"
              :equal-tiles-when-remote="true"
              :focus-candidate="isInterviewMeeting && canSeeFullWorkspace"
              :hide-leave-control="isInterviewMeeting"
              :preserve-video-aspect="isInterviewMeeting"
              :local-display-name="localDisplayName"
              :local-role-label="localRoleLabel"
              :local-profile-photo-url="localProfilePhotoUrl"
              @connected="onVideoConnected"
              @disconnected="onDisconnected"
              @meeting-ended="onMeetingEnded"
              @interview-guest-ended="onInterviewGuestEndedSignal"
              @hands-map-change="onHandsMapChange"
              @training-state-changed="trainingPanelRef?.reloadAfterChange()"
              @hand-raised-change="isTraining && trainingPanelRef?.hand($event ? 'raise' : 'lower')"
              @audio-map-change="onAudioMapChange"
              @transcript-control="onRemoteTranscriptControl"
              @cohost-granted="onCohostGranted"
              @participant-left="onParticipantLeft"
              @activity-notice-click="onFullscreenActivityClick"
              @screen-sharing-change="onMeetingScreenSharing"
              @leave-request="requestLeave"
            >

              <template #extra-controls>
                <button v-if="canSeeMeetingWorkspace && !isInLobby && !isInterviewMeeting && !isEvaluationMeeting" type="button" class="btn btn-secondary btn-sm" @click="showMeetingDetails">Show goals, agenda &amp; actions</button>
                <button v-if="canManageMeetingLive && !isInLobby" type="button" class="btn btn-secondary btn-sm" @click="openAddAttendeeModal">Invite someone</button>
              </template>
            </SupervisionVideoRoom>
          </div>
          <InterviewSharedChat v-if="isInterviewMeeting && canSeeFullWorkspace && !isInLobby && resolvedEventId && !videoFullscreen"
            :endpoint="`/team-meetings/${resolvedEventId}/interview-chat`" />
          <section
            v-if="resolvedEventId && !isInLobby && !isInterviewMeeting"
            class="join-live-activity"
            :class="{
              'join-live-activity--collapsed': !chatPanelOpen || videoFullscreen,
              'join-live-activity--fs-probe': videoFullscreen
            }"
            aria-label="Chat, polls, and Q&A"
            :aria-hidden="videoFullscreen ? 'true' : undefined"
          >
            <MeetingLiveActivityPanel
              ref="liveChatRef"
              :participants="trainingState?.participants || meetingChatParticipants"
              :join-identity="joinIdentity"
              :guest-display-name="localDisplayName"
              :event-id="resolvedEventId"
              :is-host="isHost"
              :can-create-polls="canCreatePolls"
              :start-open="chatPanelOpen"
              :below-video="true"
              theme="dark"
              @update:open="chatPanelOpen = $event"
              @activity-notice="onLiveActivityNotice"
            />
          </section>
          <ScheduledTrainingPanel v-if="isTraining && resolvedEventId" ref="trainingPanelRef" :event-id="resolvedEventId" :live="!isInLobby" @state="trainingState=$event" @private-chat="trainingPrivateChat" />
          <section v-if="transcriptEnabled && !canSeeFullWorkspace && !videoFullscreen && !isInterviewMeeting && !isEvaluationMeeting" class="join-stack-section">
            <MeetingNotesPanel
              :event-id="resolvedEventId"
              :live-capturing="transcriptCapturing"
              :live-hint="transcriptHint"
              :live-preview="transcriptLivePreview"
              auto-refresh
              read-only
            />
          </section>
        </div>
        <aside v-if="resolvedEventId && !isInLobby && canSeeMeetingWorkspace && !videoFullscreen" class="join-workspace">
          <div v-if="workspaceBannerVisible && !isInterviewMeeting && !isEvaluationMeeting" class="join-workspace__banner">
            <span class="join-workspace__lock" aria-hidden="true">🔒</span>
            <p>
              {{ workspaceBannerText }}
            </p>
            <button
              type="button"
              class="join-workspace__banner-x"
              aria-label="Dismiss"
              @click="workspaceBannerVisible = false"
            >×</button>
          </div>

          <div v-if="isInterviewMeeting" class="join-workspace__body join-workspace__body--stack" ref="interviewTools" tabindex="-1">
            <InterviewLiveWorkspace :key="resolvedEventId" ref="interviewWorkspace"
              brief-target="#interview-candidate-brief"
              :capture-photo="captureInterviewerPhoto"
              :event-id="resolvedEventId"
              :agency-id="agencyStore.currentAgency?.id || authStore.user?.agencyId || null"
              :dark="true"
              @shared-question="sharedInterviewQuestion = $event"
              @guest-access-ended="onGuestAccessEndedByInterviewer"
            />
            <details v-if="showAttendanceTab" class="join-stack-section join-interview-support">
              <summary>Attendance and participants</summary>
              <MeetingAttendancePanel
                ref="attendancePanelRef"
                :event-id="resolvedEventId"
                :live-poll="true"
                :tracking-enabled="isAttendanceTrackingActive"
                :raised-hands="raisedHandCount"
                :raised-hand-names="raisedHandNames"
                :muted-names="mutedParticipantNames"
                :dark="true"
                @tracking-status="onAttendanceTrackingStatus"
              />
            </details>
            <details v-if="showNotesTab" class="join-stack-section join-interview-support">
              <summary>Transcript controls</summary>
              <MeetingNotesPanel
                :event-id="resolvedEventId"
                :live-capturing="transcriptCapturing"
                :live-hint="transcriptHint"
                :live-preview="transcriptLivePreview"
                :auto-refresh="true"
                :can-control-transcript="isAdminMeeting || isHost"
                :can-stop-transcript="isHost"
                :paused="transcriptPaused"
                :room-stopped="transcriptRoomStopped"
                :stop-meta="transcriptStopMeta"
                @pause="onTranscriptPause"
                @resume="onTranscriptResume"
                @stop="onTranscriptStop"
                @control="onTranscriptControlApi"
              />
            </details>
          </div>

          <div v-else-if="isEvaluationMeeting" class="join-workspace__body join-workspace__body--stack">
            <section class="join-stack-section join-stack-section--eval">
              <div v-if="evaluationLoading" class="join-eval-msg">Loading evaluation…</div>
              <div v-else-if="evaluationError" class="join-eval-msg join-eval-msg--error">{{ evaluationError }}</div>
              <EmployeeEvaluationWorkspace
                v-else-if="evaluationBundle || evaluationCycleId"
                :key="evaluationCycleId || evaluationBundle?.cycle?.id"
                :bundle="evaluationBundle"
                :cycle-id="evaluationCycleId"
                :agency-id="agencyStore.currentAgency?.id || authStore.user?.agencyId || null"
                :mode="evaluationWorkspaceMode"
                compact
                @updated="onEvaluationUpdated"
              />
              <div v-else class="join-eval-msg">No evaluation cycle is linked to this meeting yet.</div>
            </section>
            <section v-if="showAttendanceTab" class="join-stack-section">
              <MeetingAttendancePanel
                ref="attendancePanelRef"
                :event-id="resolvedEventId"
                :live-poll="true"
                :tracking-enabled="isAttendanceTrackingActive"
                :raised-hands="raisedHandCount"
                :raised-hand-names="raisedHandNames"
                :muted-names="mutedParticipantNames"
                :dark="true"
                @tracking-status="onAttendanceTrackingStatus"
              />
            </section>
            <section v-if="showNotesTab" class="join-stack-section">
              <MeetingNotesPanel
                :event-id="resolvedEventId"
                :live-capturing="transcriptCapturing"
                :live-hint="transcriptHint"
                :live-preview="transcriptLivePreview"
                :auto-refresh="true"
                :can-control-transcript="isAdminMeeting || isHost"
                :can-stop-transcript="isHost"
                :paused="transcriptPaused"
                :room-stopped="transcriptRoomStopped"
                :stop-meta="transcriptStopMeta"
                @pause="onTranscriptPause"
                @resume="onTranscriptResume"
                @stop="onTranscriptStop"
                @control="onTranscriptControlApi"
              />
            </section>
          </div>

          <div v-else class="join-workspace__body join-workspace__body--stack">
            <section v-if="detailsRequested || workspaceContent.agenda || meetingSettings?.agenda !== false" class="join-stack-section">
              <MeetingAgendaPanel
                meeting-type="provider_schedule_event"
                :meeting-id="resolvedEventId"
                :can-add-item="canEditAgenda"
                :embedded="true"
                :live="true"
                :poll-ms="isTraining ? 30000 : 8000"
                :live-sidebar="true"
                theme="dark"
                @updated="refreshWorkspaceLayout"
              />
            </section>
            <section v-if="!isGroupHuddle && (detailsRequested || workspaceContent.goals || meetingSettings?.goals !== false)" class="join-stack-section">
              <MeetingGoalsActionsPanel :disabled="isTraining && !trainingState?.proctor"
                :event-id="resolvedEventId"
                section="goals"
                :compact="false"
                :meeting-subtype="meetingSubtype"
                :live="true"
                :poll-ms="isTraining ? 30000 : 8000"
                @saved="refreshWorkspaceLayout"
                embedded
              />
            </section>
            <section v-if="!isHuddle && (detailsRequested || workspaceContent.actionItems || meetingSettings?.actionItems !== false)" class="join-stack-section">
              <MeetingGoalsActionsPanel :disabled="isTraining && !trainingState?.proctor"
                :event-id="resolvedEventId"
                section="actions"
                :compact="false"
                :meeting-subtype="meetingSubtype"
                :live="true"
                :poll-ms="isTraining ? 30000 : 8000"
                @saved="refreshWorkspaceLayout"
                embedded
              />
            </section>
            <section v-if="showAttendanceTab" class="join-stack-section">
              <button v-if="isTraining" type="button" class="btn btn-secondary btn-sm" :aria-expanded="trainingAttendanceOpen" @click="trainingAttendanceOpen = !trainingAttendanceOpen">
                {{ trainingAttendanceOpen ? 'Hide' : 'Show' }} attendance
              </button>
              <MeetingAttendancePanel
                v-if="!isTraining || trainingAttendanceOpen"
                ref="attendancePanelRef"
                :event-id="resolvedEventId"
                :live-poll="true"
                :tracking-enabled="isAttendanceTrackingActive"
                :raised-hands="raisedHandCount"
                :raised-hand-names="raisedHandNames"
                :muted-names="mutedParticipantNames"
                :dark="true"
                @tracking-status="onAttendanceTrackingStatus"
              />
            </section>
            <section v-if="showNotesTab" class="join-stack-section">
              <button v-if="isTraining" type="button" class="btn btn-secondary btn-sm" :aria-expanded="trainingNotesOpen" @click="trainingNotesOpen = !trainingNotesOpen">
                {{ trainingNotesOpen ? 'Hide' : 'Show' }} meeting notes
              </button>
              <MeetingNotesPanel
                v-if="!isTraining || trainingNotesOpen"
                :event-id="resolvedEventId"
                :live-capturing="transcriptCapturing"
                :live-hint="transcriptHint"
                :live-preview="transcriptLivePreview"
                :auto-refresh="true"
                :can-control-transcript="isAdminMeeting || isHost"
                :can-stop-transcript="isHost"
                :paused="transcriptPaused"
                :room-stopped="transcriptRoomStopped"
                :stop-meta="transcriptStopMeta"
                @pause="onTranscriptPause"
                @resume="onTranscriptResume"
                @stop="onTranscriptStop"
                @control="onTranscriptControlApi"
              />
            </section>
          </div>
          <div class="join-lang-row">
            <span class="join-lang-label">{{ t('Language', meetingLang) }}</span>
            <button
              type="button"
              class="join-lang-btn"
              :class="{ active: meetingLang === 'en' }"
              @click="meetingLang = 'en'"
            >English</button>
            <button
              type="button"
              class="join-lang-btn"
              :class="{ active: meetingLang === 'es' }"
              @click="meetingLang = 'es'"
            >Español</button>
          </div>
        </aside>
      </div>
    </template>
    <div v-else class="join-placeholder">
      <p>{{ joiningStatusText || 'Preparing meeting…' }}</p>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        style="margin-top:12px"
        @click="retryJoin"
      >
        Retry
      </button>
    </div>

    <div v-if="showHostLeaveModal" class="join-modal-backdrop" role="dialog" aria-modal="true">
      <div class="join-modal">
        <template v-if="isInterviewMeeting">
          <h3>Leave interview meeting?</h3>
          <p>
            Use <strong>End Interview</strong> to close candidate access while your team stays in the room.
            The host or a cohost can leave and end the meeting for everyone.
          </p>
          <p v-if="completeError" class="error-inline">{{ completeError }}</p>
          <div class="join-modal-actions">
            <button type="button" class="btn btn-primary" :disabled="completing || endingInterviewGuest" @click="endInterviewGuestFromLeaveModal">
              {{ endingInterviewGuest ? 'Ending…' : 'End Interview (candidate only)' }}
            </button>
            <button v-if="canEndForEveryone" type="button" class="btn btn-danger" :disabled="completing || endingInterviewGuest" @click="markCompletedAndLeave">
              {{ completing ? 'Closing…' : 'Leave and end meeting for everyone' }}
            </button>
            <button type="button" class="btn btn-secondary" :disabled="completing || endingInterviewGuest" @click="leaveWithoutClosing">
              Leave without ending
            </button>
            <button type="button" class="btn btn-ghost" :disabled="completing || endingInterviewGuest" @click="showHostLeaveModal = false">
              Cancel
            </button>
          </div>
        </template>
        <template v-else>
          <h3>Leave meeting?</h3>
          <p>
            Leave without ending to let everyone else continue. The host or a cohost can
            leave and end the meeting for everyone.
          </p>
          <p v-if="completeError" class="error-inline">{{ completeError }}</p>
          <div class="join-modal-actions">
            <button type="button" class="btn btn-secondary" :disabled="completing" @click="leaveWithoutClosing">
              Leave without ending
            </button>
            <button v-if="canEndForEveryone" type="button" class="btn btn-danger" :disabled="completing" @click="markCompletedAndLeave">
              {{ completing ? 'Closing…' : 'Leave and end meeting for everyone' }}
            </button>
            <button type="button" class="btn btn-ghost" :disabled="completing" @click="showHostLeaveModal = false">
              Cancel
            </button>
          </div>
        </template>
      </div>
    </div>

    <div v-if="showAddAttendeeModal" class="join-modal-backdrop" role="dialog" aria-modal="true" @click.self="closeAddAttendeeModal">
      <div class="join-modal">
        <h3>Invite someone</h3>
        <section v-if="canShareGuestLink" class="join-guest-link-controls">
          <h4>Share a guest link</h4>
          <p>Guests can join without an account. Attendance and eligible compensation are tracked only when they log in. Your waiting-room settings still apply.</p>
          <button type="button" class="btn btn-primary btn-sm" :disabled="guestLinkBusy" @click="copyGuestLink">{{ guestLinkBusy ? 'Preparing link…' : guestLinkCopied ? 'Guest link copied' : 'Copy guest join link' }}</button>
          <label v-if="guestJoinUrl">Guest join link<input :value="guestJoinUrl" readonly aria-label="Guest join link" @focus="$event.target.select()" /></label>
          <p v-if="guestLinkMessage" role="status">{{ guestLinkMessage }}</p>
          <p v-if="guestLinkError" role="alert">{{ guestLinkError }}</p>
        </section>
        <h4>Invite a team member</h4>
        <p class="muted" style="margin: 0 0 4px;">
          Send a personal invitation. Waiting-room settings still apply, and attendance and eligible compensation follow this meeting’s tracking settings.
        </p>
        <input
          v-model="addAttendeeSearch"
          type="text"
          class="input"
          placeholder="Search by name or email…"
          :disabled="addAttendeeCandidatesLoading"
          autocomplete="off"
        />
        <div v-if="addAttendeeCandidatesLoading" class="muted" style="margin-top: 8px;">Loading people…</div>
        <ul v-else class="join-add-attendee-list">
          <li v-for="c in filteredAddAttendeeCandidates" :key="c.id">
            <button
              type="button"
              class="join-add-attendee-item"
              :disabled="addingAttendeeId === c.id || addedAttendeeIds.has(c.id)"
              @click="addAttendee(c)"
            >
              <span>{{ c.label }}</span>
              <span class="join-add-attendee-added" v-if="addedAttendeeIds.has(c.id)">Added ✓</span>
              <span v-else class="join-add-attendee-add">{{ addingAttendeeId === c.id ? 'Sending…' : 'Send invitation' }}</span>
            </button>
          </li>
          <li v-if="!filteredAddAttendeeCandidates.length" class="muted" style="padding: 8px 0;">
            No matches.
          </li>
        </ul>
        <p v-if="addAttendeeNotice" role="status">{{ addAttendeeNotice }}</p>
        <p v-if="addAttendeeError" class="error-inline">{{ addAttendeeError }}</p>
        <div class="join-modal-actions">
          <button type="button" class="btn btn-secondary" @click="closeAddAttendeeModal">Done</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import ScheduledTrainingPanel from '../../components/meetings/ScheduledTrainingPanel.vue';
import MeetingDialInPanel from '../../components/meetings/MeetingDialInPanel.vue';
import { ref, onMounted, onUnmounted, computed, watch, provide, nextTick, inject } from 'vue';
import { meetingViewportKey } from '../../utils/meetingMiniMode';
import { t } from '../../composables/useMeetingI18n.js';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { suspendInactivityTimeout, resumeInactivityTimeout } from '../../utils/activityTracker';
import { createMeetingRefresh } from '../../utils/meetingRefresh';
import { useTeamMeetingLiveTranscript } from '../../composables/useTeamMeetingLiveTranscript';
import SupervisionVideoRoom from '../../components/supervision/SupervisionVideoRoom.vue';
import SupervisionVideoLobbyPanel from '../../components/supervision/SupervisionVideoLobbyPanel.vue';
import SupervisionWaitingRoomStage from '../../components/supervision/SupervisionWaitingRoomStage.vue';
import MeetingAgendaPanel from '../../components/meetings/MeetingAgendaPanel.vue';
import MeetingGoalsActionsPanel from '../../components/meetings/MeetingGoalsActionsPanel.vue';
import MeetingAttendancePanel from '../../components/meetings/MeetingAttendancePanel.vue';
import MeetingNotesPanel from '../../components/meetings/MeetingNotesPanel.vue';
import MeetingLiveActivityPanel from '../../components/meetings/MeetingLiveActivityPanel.vue';
import MeetingSessionExitPanel from '../../components/meetings/MeetingSessionExitPanel.vue';
import InterviewLiveWorkspace from '../../components/hiring/InterviewLiveWorkspace.vue';
import InterviewSharedChat from '../../components/hiring/InterviewSharedChat.vue';
import InterviewQuestionCard from '../../components/hiring/InterviewQuestionCard.vue';
import InterviewRoomBrand from '../../components/hiring/InterviewRoomBrand.vue';
import '../../styles/interviewRoom.css';
import InterviewEndedGuestPanel from '../../components/hiring/InterviewEndedGuestPanel.vue';
import EmployeeEvaluationWorkspace from '../../components/evaluations/EmployeeEvaluationWorkspace.vue';
import BrandingLogo from '../../components/BrandingLogo.vue';
import api from '../../services/api';
import { resolveHostImpliedPortalSlug } from '../../utils/orgScopedPath';
import { tenantDarkLogoUrl } from '../../utils/tenantBrandAssets.js';
import { applyDarkMode, getStoredDarkMode, setDarkMode } from '../../utils/darkMode';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const agencyStore = useAgencyStore();

// Dark theme toggle — persisted per user, defaults to their stored pref.
const meetingDarkMode = ref(false);
function initMeetingDarkMode() {
  const uid = authStore.user?.id || null;
  const stored = getStoredDarkMode(uid);
  meetingDarkMode.value = stored === true;
  if (stored === true) applyDarkMode(true);
}
function toggleMeetingDarkMode() {
  const uid = authStore.user?.id || null;
  const next = !meetingDarkMode.value;
  meetingDarkMode.value = next;
  setDarkMode(uid, next);
}

const eventId = computed(() => route.params.eventId);
const organizationSlug = computed(() => route.params.organizationSlug);
/** Opaque join token from the URL (interview guests must keep using this, not the numeric event id). */
const meetingJoinRef = computed(() => String(eventId.value || '').trim());
/** Dedicated portal hosts (app.itsco.health) strip /{slug} from the path in the router. */
const hostPortalSlug = computed(() => resolveHostImpliedPortalSlug());

const joinHeaderLogoUrl = computed(() => {
  const slug = String(organizationSlug.value || hostPortalSlug.value || '').trim();
  return tenantDarkLogoUrl(slug) || tenantDarkLogoUrl(window.location.hostname) || '';
});

const meetingLang = ref('en');
provide('meetingLang', meetingLang);

const resolving = ref(false);
const error = ref('');
const token = ref('');
const vonageSessionId = ref('');
const applicationId = ref('');
const diagnostics = ref(null);
const meetingSubtype = ref('general');
const meetingBrand = ref(null);
const meetingKind = ref('TEAM_MEETING');
const attendanceTrackingEnabled = ref(false);
const enablingTracking = ref(false);
const enableTrackingError = ref('');
/** True once the host has explicitly started transcription for a general meeting. */
const transcriptionExplicitlyEnabled = ref(false);
const enablingTranscription = ref(false);
/** Co-host: elevated by host signal during this session. */
const isCoHostBySignal = ref(false);
/** connectionIds the host has granted co-host this session. */
const coHostedConnectionIds = ref(new Set());
const participantsPanelOpen = ref(false);
/** True while all participant mics are hard-locked by the host/co-host. */
const micsLocked = ref(false);
const meetingCompletedAt = ref(null);
const meetingClosedByName = ref('');
const roomName = ref('');
const isHost = ref(false);
const isInterviewer = ref(false);
const canEndForEveryone = ref(false);
const resolvedEventId = ref(0);
const optionalRoomCapabilities=ref(null);
const currentRoomCapabilities=computed(() => Number(optionalRoomCapabilities.value?.eventId)>0
  && Number(optionalRoomCapabilities.value.eventId)===Number(resolvedEventId.value) ? optionalRoomCapabilities.value : null);
const canUseMeetingDialIn=computed(() => currentRoomCapabilities.value?.dialIn===true);
const canReviewCalendarGuests=computed(() => currentRoomCapabilities.value?.calendarGuests===true);
const roomMode = ref('main');
const waitingRoomEnabled = ref(true);
const guestLinkEnabled = ref(false);
const guestJoinUrl = ref('');
const guestLinkBusy = ref(false);
const guestLinkCopied = ref(false);
const guestLinkMessage = ref('');
const guestLinkError = ref('');
const addAttendeeNotice = ref('');
const guestRoomOpen = computed(() => !waitingRoomEnabled.value);
const waitingLobbyCount = ref(0);
const hostPresent = ref(false);
const hostRoleLabel = ref('Host');
const hostStatusLabel = ref('');
const waitingMeetingTitle = ref('');
const waitingGoals = ref([]);
const waitingAgenda = ref([]);
const waitingActionItems = ref([]);
/** Booked invitee count (excludes host) — used for Group Huddle / Group Meeting titles. */
const bookedParticipantCount = ref(0);
const joinIdentity = ref('');
const localDisplayName = ref('');
const localRoleLabel = ref('');
const localProfilePhotoUrl = ref('');
const joinAttemptedForPath = ref('');
/** auth | resolve | token | '' when idle/ready */
const joiningPhase = ref('');
const JOIN_TIMEOUT_MS = 25000;
const showHostLeaveModal = ref(false);
const completing = ref(false);
const endingInterviewGuest = ref(false);
const completeError = ref('');
const intentionalLeave = ref(false);
const interviewGuestEnded = ref(null);
const interviewRecordId = ref(null);
const sessionExit = ref(null);
const exitBannerDismissed = ref(false);
const videoRoomRef = ref(null);
const captureInterviewerPhoto = () => videoRoomRef.value?.captureLocalCameraPhoto?.();
const attendancePanelRef = ref(null);
/** When the participant entered the main room (for chat/polls visibility). */
const joinedMainAt = ref(null);
const workspaceBannerVisible = ref(true);
const transcriptionNoticeDismissed = ref(false);
const videoConnected = ref(false);
let admissionPollInterval = null;
let pendingAdmission = null;
let presencePollInterval = null;
let pendingHeartbeat = null;
let completionPollInterval = null;

/** Roles that see full meeting workspace (agenda/goals/actions/attendance/transcript). */
const FULL_WORKSPACE_ROLES = new Set([
  'super_admin',
  'admin',
  'support',
  'staff',
  'clinical_practice_assistant',
  'provider_plus',
  'schedule_manager',
  'assistant_admin'
]);

/** Non-provider staff may create polls (host always can). Providers vote/chat/ask only. */
const POLL_CREATE_ROLES = new Set([
  'super_admin',
  'superadmin',
  'admin',
  'support',
  'staff',
  'clinical_practice_assistant',
  'schedule_manager',
  'assistant_admin'
]);

const isInLobby = computed(() => roomMode.value === 'lobby' || String(roomName.value || '').endsWith('-lobby'));

const isAttendanceTrackingActive = computed(() => {
  const kind = String(meetingKind.value || '').toUpperCase();
  if (kind === 'HUDDLE') return true;
  const subtype = String(meetingSubtype.value || '').toLowerCase();
  if (subtype === 'admin' || ['training','town_hall','leadership_circle','supervisors_meeting'].includes(subtype) || subtype === 'interview' || subtype === 'evaluation') return true;
  return attendanceTrackingEnabled.value;
});

/** General meetings need the host to opt-in to transcription separately. */
const meetingSettings = ref(null);
const isAutoTranscriptKind = computed(() => {
  if (String(meetingKind.value || '').toUpperCase() === 'TEAM_MEETING' && String(meetingSubtype.value || 'general').toLowerCase() === 'general') return false;
  if (typeof meetingSettings.value?.transcription === 'boolean') return meetingSettings.value.transcription;
  const kind = String(meetingKind.value || '').toUpperCase();
  const subtype = String(meetingSubtype.value || '').toLowerCase();
  return kind === 'HUDDLE' || subtype === 'admin' || ['training','town_hall','leadership_circle','supervisors_meeting'].includes(subtype) || subtype === 'interview' || subtype === 'evaluation';
});

const transcriptEnabled = computed(() => (
  videoConnected.value
  && !!token.value
  && !isInLobby.value
  && !!Number(resolvedEventId.value || 0)
  && !intentionalLeave.value
  && meetingSettings.value?.transcription !== false
  && (isAutoTranscriptKind.value || transcriptionExplicitlyEnabled.value)
));

const {
  capturing: transcriptCapturing,
  transcriptHint,
  livePreview: transcriptLivePreview,
  paused: transcriptPaused,
  roomStopped: transcriptRoomStopped,
  stopMeta: transcriptStopMeta,
  pause: pauseTranscriptLocal,
  resume: resumeTranscriptLocal,
  applyRoomStop: applyTranscriptRoomStop,
  stopAndFlush: stopTranscriptCapture
} = useTeamMeetingLiveTranscript({
  eventId: resolvedEventId,
  enabled: transcriptEnabled,
  getStream: () => videoRoomRef.value?.getTranscriptionStream?.(),
  displayName: localDisplayName
});
const meetingViewport = inject(meetingViewportKey, null);
watch([transcriptEnabled, transcriptPaused, transcriptRoomStopped], ([enabled, paused, stopped]) => {
  if (meetingViewport) meetingViewport.transcriptionStatus.value = stopped ? 'Transcription stopped'
    : paused ? 'Transcription paused' : enabled ? 'Transcription is on' : 'Transcription is off';
}, { immediate: true });

const toolsOpen = ref(false);
const showAddAttendeeModal = ref(false);
const addAttendeeSearch = ref('');
const addAttendeeCandidates = ref([]);
const addAttendeeCandidatesLoading = ref(false);
const addingAttendeeId = ref(0);
const addedAttendeeIds = ref(new Set());
const addAttendeeError = ref('');
const tileFocus = ref('equal');
const videoFullscreen = ref(false);
const sharedInterviewQuestion = ref(null);
const videoColumn = ref(null);
const interviewTools = ref(null);
const interviewWorkspace = ref(null);
function jumpToInterviewSection(section) {
  if (section === 'tools') interviewWorkspace.value?.showGuide();
  const target = section === 'tools' ? interviewTools.value : section === 'video'
    ? videoColumn.value : document.getElementById('interview-candidate-brief');
  if (!target) return;
  const layout = target.closest('.join-session-layout');
  target.focus({ preventScroll: true });
  if (layout) layout.scrollTop += target.getBoundingClientRect().top - layout.getBoundingClientRect().top;
  target.scrollTop = 0;
}
const detailsRequested = ref(false);
const screenSharing = ref(false);
let contentRevealPending = false;
function onMeetingScreenSharing(active) {
  screenSharing.value = !!active;
  if (!active && contentRevealPending) {
    contentRevealPending = false;
    void nextTick(() => showMeetingDetails());
  }
}
const workspaceContent = ref({ agenda: false, goals: false, actionItems: false });
let workspaceLayoutTimer = null;
let workspaceLayoutLoading = false;
let workspaceLayoutInitialized = false;
let workspaceContentKeys = new Set();
let workspaceLayoutGeneration = 0;
function showMeetingDetails() {
  detailsRequested.value = true;
  videoFullscreen.value = false;
}
async function refreshWorkspaceLayout() {
  const eid = Number(resolvedEventId.value || 0);
  if (!eid || !canSeeMeetingWorkspace.value || isInLobby.value || isInterviewMeeting.value || isEvaluationMeeting.value || workspaceLayoutLoading) return;
  const generation = workspaceLayoutGeneration;
  workspaceLayoutLoading = true;
  try {
    const [workspaceResult, agendaResult] = await Promise.all([
      api.get(`/team-meetings/${eid}/workspace`, { skipGlobalLoading: true, skipAuthRedirect: true }),
      api.get('/meeting-agendas', { params: { meetingType: 'provider_schedule_event', meetingId: eid }, skipGlobalLoading: true, skipAuthRedirect: true })
    ]);
    if (generation !== workspaceLayoutGeneration || eid !== Number(resolvedEventId.value) || intentionalLeave.value) return;
    const data = workspaceResult.data || {};
    applyGuestLinkStatus(data);
    if (!data.workspace || !Array.isArray(agendaResult.data?.items)) return;
    if (data.meetingSettings) meetingSettings.value = data.meetingSettings;
    const present = rows => (Array.isArray(rows) ? rows : []).filter(item => String(item?.text || item?.title || item?.description || '').trim());
    const content = {
      agenda: present(agendaResult.data.items),
      goals: isGroupHuddle.value ? [] : present(data.workspace.goals),
      actionItems: isHuddle.value ? [] : present(data.workspace.actionItems)
    };
    const keys = new Set(Object.entries(content).flatMap(([kind, rows]) => rows.map((row, index) => `${kind}:${row.id ?? index}`)));
    const hasNewContent = [...keys].some(key => !workspaceContentKeys.has(key));
    workspaceContent.value = Object.fromEntries(Object.entries(content).map(([kind, rows]) => [kind, rows.length > 0]));
    if (!workspaceLayoutInitialized) {
      // Training has additional required content even without agenda/goals.
      if (!keys.size && !detailsRequested.value && !isTraining.value) {
        tileFocus.value = 'equal';
        videoFullscreen.value = true;
      }
    } else if (hasNewContent) {
      if (screenSharing.value) contentRevealPending = true;
      else showMeetingDetails();
    }
    workspaceContentKeys = keys;
    workspaceLayoutInitialized = true;
  } catch { /* Preserve the chosen layout while content cannot be verified. */ }
  finally { workspaceLayoutLoading = false; }
}

const videoFullscreenActivityNotice = ref('');
let fullscreenNoticeTimer = null;
const chatPanelOpen = ref(true);
const raisedHandCount = ref(0);
const raisedHandNames = ref([]);
const mutedParticipantNames = ref([]);

const videoFullscreenHandsNotice = computed(() => {
  if (!raisedHandCount.value) return '';
  const names = (raisedHandNames.value || []).filter(Boolean).slice(0, 2).join(', ');
  if (names && raisedHandCount.value <= 2) return names;
  if (names) return `${names} +${raisedHandCount.value - 2}`;
  return `${raisedHandCount.value} hand${raisedHandCount.value === 1 ? '' : 's'} raised`;
});

function onLiveActivityNotice(payload) {
  const text = String(payload?.text || '').trim();
  if (!text) return;
  if (!videoFullscreen.value) return;
  videoFullscreenActivityNotice.value = text;
  if (fullscreenNoticeTimer) clearTimeout(fullscreenNoticeTimer);
  fullscreenNoticeTimer = setTimeout(() => {
    videoFullscreenActivityNotice.value = '';
  }, 8000);
}

function onFullscreenActivityClick() {
  videoFullscreen.value = false;
  videoFullscreenActivityNotice.value = '';
  chatPanelOpen.value = true;
}

watch(videoFullscreen, (on) => {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('meeting-video-fullscreen', !!on);
  if (!on) videoFullscreenActivityNotice.value = '';
});

const isAdminMeeting = computed(() => String(meetingSubtype.value || '').toLowerCase() === 'admin');
const isInterviewMeeting = computed(() => String(meetingSubtype.value || '').toLowerCase() === 'interview');
const isEvaluationMeeting = computed(() => String(meetingSubtype.value || '').toLowerCase() === 'evaluation');

const showEmployeeLogin = computed(() => {
  if (!isInterviewMeeting.value) return false;
  if (authStore.isAuthenticated && authStore.user?.id) return false;
  return true;
});

function goToEmployeeLogin() {
  const slug = organizationSlug.value || hostPortalSlug.value || '';
  const redirect = encodeURIComponent(route.fullPath);
  if (slug) {
    router.push(`/${slug}/login?redirect=${redirect}`);
  } else {
    router.push(`/login?redirect=${redirect}`);
  }
}
const isHuddle = computed(() => String(meetingKind.value || '').toUpperCase() === 'HUDDLE');
/** 2+ invitees → group (3+ people). Solo/1:1 stay individual. */
const isMultiParticipant = computed(() => Number(bookedParticipantCount.value || 0) >= 2);
const isGroupHuddle = computed(() => isHuddle.value && isMultiParticipant.value);
const isIndividualHuddle = computed(() => isHuddle.value && !isMultiParticipant.value);

const evaluationBundle = ref(null);
const evaluationLoading = ref(false);
const evaluationError = ref('');
const evaluationCycleId = computed(() => Number(evaluationBundle.value?.cycle?.id || 0) || null);

const evaluationWorkspaceMode = computed(() => {
  const empId = Number(
    evaluationBundle.value?.cycle?.employee_user_id
    || evaluationBundle.value?.cycle?.employeeUserId
    || 0
  );
  const me = Number(authStore.user?.id || 0);
  if (empId && me && empId === me) {
    const status = String(evaluationBundle.value?.cycle?.status || '').toLowerCase();
    if (['scheduled', 'in_progress'].includes(status)) return 'employee';
    return 'readonly';
  }
  if (
    isHost.value
    || authStore.user?.capabilities?.canManageHiring === true
    || FULL_WORKSPACE_ROLES.has(actorRole.value)
  ) {
    return 'admin';
  }
  return 'readonly';
});

function onEvaluationUpdated(bundle) {
  if (bundle?.cycle) evaluationBundle.value = bundle;
}

async function loadEvaluationCycleForEvent(eventId) {
  const eid = Number(eventId || 0);
  if (!eid || !isEvaluationMeeting.value) {
    evaluationBundle.value = null;
    evaluationError.value = '';
    return;
  }
  evaluationLoading.value = true;
  evaluationError.value = '';
  try {
    const { data } = await api.get(`/evaluations/events/${eid}/cycle`, {
      skipGlobalLoading: true,
      skipAuthRedirect: true
    });
    evaluationBundle.value = data;
  } catch (e) {
    evaluationBundle.value = null;
    const status = Number(e?.response?.status || 0);
    if (status === 404) {
      evaluationError.value = 'No evaluation is linked to this meeting yet.';
    } else {
      evaluationError.value = e?.response?.data?.error?.message || e?.message || 'Failed to load evaluation';
    }
  } finally {
    evaluationLoading.value = false;
  }
}

watch(
  () => [Number(resolvedEventId.value || 0), isEvaluationMeeting.value, isInLobby.value],
  ([eid, isEval, lobby]) => {
    if (!isEval || lobby || !eid) {
      if (!isEval) {
        evaluationBundle.value = null;
        evaluationError.value = '';
      }
      return;
    }
    void loadEvaluationCycleForEvent(eid);
  }
);

const displayMeetingTitle = computed(() => {
  const kind = String(meetingKind.value || '').toUpperCase();
  const subtype = String(meetingSubtype.value || '').toLowerCase();
  if (kind === 'HUDDLE') return isGroupHuddle.value ? 'Group Huddle' : 'Huddle';
  if (subtype === 'training') return 'Training';
  if (subtype === 'admin') return 'Admin Meeting';
  if (subtype === 'town_hall') return 'Town Hall';
  if (subtype === 'leadership_circle') return 'Leadership Circle';
  if (subtype === 'supervisors_meeting') return 'Supervisors meeting';
  if (subtype === 'interview') return 'Interview';
  if (subtype === 'evaluation') return 'Employee Evaluation';
  if (kind === 'TEAM_MEETING') return isMultiParticipant.value ? 'Group Meeting' : 'Meeting';
  return waitingMeetingTitle.value || 'Meeting';
});

const sessionMetaLine = computed(() => {
  const title = String(waitingMeetingTitle.value || '').trim();
  if (title && title.toLowerCase() !== String(displayMeetingTitle.value || '').toLowerCase()) {
    return title;
  }
  return '';
});

const muteOthersMode = computed(() => (isAdminMeeting.value ? 'everyone' : 'host'));

const showTranscriptionNotice = computed(() => (
  !transcriptionNoticeDismissed.value
  && transcriptEnabled.value
  && !transcriptPaused.value
  && !transcriptRoomStopped.value
));

const isGeneralTeamMeeting = computed(() => (
  String(meetingKind.value || '').toUpperCase() === 'TEAM_MEETING'
  && String(meetingSubtype.value || 'general').toLowerCase() === 'general'
));

const showEnableAttendanceButton = computed(() => (
  isHost.value
  && !isInLobby.value
  && !!token.value
  && isGeneralTeamMeeting.value
  && !attendanceTrackingEnabled.value
  && !meetingCompletedAt.value
));

const showEnableTranscriptionButton = computed(() => (
  isHost.value
  && !isInLobby.value
  && !!token.value
  && isGeneralTeamMeeting.value
  && meetingSettings.value?.transcription !== false
  && !transcriptionExplicitlyEnabled.value
  && !meetingCompletedAt.value
));

const trainingState = ref(null);
const meetingChatParticipants = ref([]);
const trainingViewerId = computed(()=>Number(trainingState.value?.viewerUserId || /^user-(\d+)$/.exec(joinIdentity.value)?.[1] || authStore.user?.id));
const trainingPanelRef = ref(null);
const trainingAttendanceOpen = ref(false);
const trainingNotesOpen = ref(false);
const liveChatRef = ref(null);
const isTraining = computed(()=>meetingSubtype.value==='training');
const trainingPolicy = computed(()=>!isTraining.value ? null : {
  userId:trainingViewerId.value, proctor:!!trainingState.value?.proctor,
  primaryId:Number(trainingState.value?.participants.find(p=>p.isHost)?.id),
  proctorIds:(trainingState.value?.participants || []).filter(p=>p.isHost || Number(p.is_cohost)).map(p=>Number(p.id)),
  approvedIds:trainingState.value?.approvedIds || [],
  muteAll:trainingState.value?.event.muteAll ?? true,
  videoAllowed:trainingState.value?.event.videoAllowed ?? false,
  canUnmute:!!trainingState.value?.proctor || trainingState.value?.event.muteAll===false || (trainingState.value?.approvedIds || []).includes(trainingViewerId.value)
});
watch(() => trainingState.value?.event?.videoAllowed, (allowed, previous) => {
  if (isTraining.value && allowed !== undefined && allowed !== previous) tileFocus.value = allowed ? 'equal' : 'speaker';
});
async function trainingPrivateChat(id) {
  videoFullscreen.value = false;
  chatPanelOpen.value = true;
  await nextTick();
  liveChatRef.value?.openPrivateChat(id);
}
const actorRole = computed(() => String(authStore.user?.role || '').toLowerCase().trim());

/** Roles that may force-mute other participants (in addition to host). */
const MUTE_PARTICIPANT_ROLES = new Set([
  'super_admin',
  'superadmin',
  'admin',
  'support',
  'clinical_practice_assistant',
  'provider_plus'
]);

const canMuteParticipants = computed(() => isTraining.value ? !!trainingState.value?.proctor : (
  isHost.value || isCoHostBySignal.value || MUTE_PARTICIPANT_ROLES.has(actorRole.value)
));

const canAdmitParticipants = computed(() => (
  isHost.value || isCoHostBySignal.value || !!trainingState.value?.proctor
  || (isInterviewMeeting.value && isInterviewer.value)
));

/** Who may invite/add people mid-meeting — host, admin, support, or super admin. */
const canManageMeetingLive = computed(() => (
  isHost.value || isCoHostBySignal.value || !!trainingState.value?.proctor || ['super_admin', 'superadmin', 'admin', 'support'].includes(actorRole.value)
));

/** Host + admin-side roles see the full right-rail workspace. Providers see chat/polls only. */
const canSeeFullWorkspace = computed(() => {
  if (isTraining.value) return true;
  if (isHost.value) return true;
  if (isInterviewMeeting.value) return isInterviewer.value;
  // Evaluation meetings: host, reviewers, and the evaluated employee all need the sidebar.
  if (isEvaluationMeeting.value) {
    if (authStore.user?.capabilities?.canManageHiring === true) return true;
    if (FULL_WORKSPACE_ROLES.has(actorRole.value)) return true;
    return !!Number(authStore.user?.id || 0);
  }
  return FULL_WORKSPACE_ROLES.has(actorRole.value);
});

// Regular attendees may collaborate on shared content without gaining access
// to attendance administration, transcripts or specialized private workspaces.
const canSeeMeetingWorkspace = computed(() => canSeeFullWorkspace.value || (
  !isInterviewMeeting.value && !isEvaluationMeeting.value && !!Number(authStore.user?.id || 0)
));

watch([isInterviewMeeting, canSeeFullWorkspace], ([interview, interviewer]) => {
  if (interview) tileFocus.value = interviewer ? 'remote' : 'equal';
}, { immediate: true });

/** Agenda mutations: host or admin — not every workspace viewer. */
const canEditAgenda = computed(() => {
  if (isTraining.value) return !!trainingState.value?.proctor;
  if (isHost.value) return true;
  if (!isInterviewMeeting.value && !isEvaluationMeeting.value) return !!Number(authStore.user?.id || 0);
  return ['super_admin', 'admin', 'support', 'clinical_practice_assistant'].includes(actorRole.value);
});

/** Multi-participant rooms restrict screen share to host (+ grants); 1:1 stays open. */
const screenShareMode = computed(() => (
  isTraining.value || meetingSettings.value?.screenShare === false ? 'restricted' : 'everyone'
));
const canShareScreenByDefault = computed(() => {
  if (isTraining.value) return !!trainingState.value?.proctor;
  if (screenShareMode.value !== 'restricted') return true;
  return !!isHost.value || isCoHostBySignal.value;
});
const canGrantScreenShare = computed(() => {
  if (isTraining.value) return false;
  if (screenShareMode.value !== 'restricted') return false;
  return !!isHost.value || isCoHostBySignal.value;
});

const showAttendanceTab = computed(() => {
  if (!canSeeFullWorkspace.value) return false;
  const kind = String(meetingKind.value || '').toUpperCase();
  return kind === 'HUDDLE' || kind === 'TEAM_MEETING';
});

const showNotesTab = computed(() => {
  if (!canSeeFullWorkspace.value) return false;
  if (meetingSettings.value?.transcription != null) return meetingSettings.value.transcription;
  const kind = String(meetingKind.value || '').toUpperCase();
  if (kind === 'HUDDLE') return true;
  if (kind !== 'TEAM_MEETING') return false;
  const subtype = String(meetingSubtype.value || '').toLowerCase();
  if (subtype === 'admin' || ['training','town_hall','leadership_circle','supervisors_meeting'].includes(subtype) || subtype === 'interview' || subtype === 'evaluation') return true;
  return transcriptionExplicitlyEnabled.value;
});

/** Host or non-provider staff can create polls (providers vote / chat / ask). */
const canCreatePolls = computed(() => {
  if (isHost.value) return true;
  const role = actorRole.value;
  if (role === 'provider' || role === 'provider_plus') return false;
  return POLL_CREATE_ROLES.has(role);
});

const workspaceBannerText = computed(() => {
  if (isGroupHuddle.value) {
    return 'Group huddle workspace — agenda, attendance, and notes stay with this session. Chat & polls are under the video.';
  }
  if (isIndividualHuddle.value) {
    return 'Huddle workspace — agenda, goals, attendance, and notes stay with this session. Chat & polls are under the video.';
  }
  return 'Meeting workspace — agenda, goals, attendance, and transcript stay with this session. Chat & polls are under the video.';
});

watch(isInLobby, (lobby, wasLobby) => {
  if (wasLobby && !lobby && !joinedMainAt.value) {
    joinedMainAt.value = new Date().toISOString();
  }
  if (!lobby && !joinedMainAt.value && token.value) {
    joinedMainAt.value = new Date().toISOString();
  }
});

const joiningStatusText = computed(() => {
  switch (joiningPhase.value) {
    case 'auth':
      return 'Checking your session…';
    case 'resolve':
      return 'Resolving meeting…';
    case 'token':
      return 'Connecting to video room…';
    default:
      return resolving.value ? 'Resolving meeting…' : '';
  }
});

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function retryJoin() {
  joinAttemptedForPath.value = '';
  error.value = '';
  joiningPhase.value = '';
  void runJoinFlowForCurrentRoute();
}

function applyGuestLinkStatus(data = {}) {
  if (typeof data.guestLinkEnabled === 'boolean') guestLinkEnabled.value = data.guestLinkEnabled;
  if (typeof data.waitingRoomEnabled === 'boolean') waitingRoomEnabled.value = data.waitingRoomEnabled;
}

function applyTokenPayload(data) {
  optionalRoomCapabilities.value={...data.capabilities,eventId:Number(data.eventId || 0)};
  applyClosurePayload(data);
  applyGuestLinkStatus(data);
  const tok = String(data.token || data.data?.token || '').trim();
  if (tok) token.value = tok;
  const sid = String(data.sessionId || data.roomSid || data.vonageSessionId || '').trim();
  if (sid) vonageSessionId.value = sid;
  applicationId.value = String(data.applicationId || data.apiKey || applicationId.value || '').trim();
  diagnostics.value = data.diagnostics || diagnostics.value;
  roomName.value = data.roomName || data.room_name || roomName.value;
  isHost.value = !!(data.isHost ?? data.is_host);
  isInterviewer.value = data.isInterviewer === true;
  const prevMode = roomMode.value;
  roomMode.value = String(data.roomMode || (String(roomName.value || '').endsWith('-lobby') ? 'lobby' : 'main')).toLowerCase();
  if (roomMode.value === 'main' && (!joinedMainAt.value || prevMode === 'lobby')) {
    joinedMainAt.value = new Date().toISOString();
  }
  if (data.waitingRoomEnabled != null || data.lobbyEnabledForSession != null) {
    waitingRoomEnabled.value = !!(data.waitingRoomEnabled ?? data.lobbyEnabledForSession);
  }
  joinIdentity.value = String(data.identity || joinIdentity.value || '').trim();
  localDisplayName.value = String(data.displayName || localDisplayName.value || '').trim();
  localRoleLabel.value = String(data.roleLabel || localRoleLabel.value || '').trim();
  if (isHost.value && (!localRoleLabel.value || localRoleLabel.value.toLowerCase() === 'supervisor')) {
    localRoleLabel.value = 'Host';
  } else if (!isHost.value && !localRoleLabel.value) {
    localRoleLabel.value = 'Participant';
  }
  localProfilePhotoUrl.value = String(data.profilePhotoUrl || localProfilePhotoUrl.value || '').trim();
  if (Number(data.eventId || 0) > 0) resolvedEventId.value = Number(data.eventId);
  if (data.kind) meetingKind.value = String(data.kind).toUpperCase();
  if (data.meetingSubtype || data.meeting_subtype) {
    meetingSubtype.value = String(data.meetingSubtype || data.meeting_subtype || 'general').toLowerCase();

  }
  if (data.attendanceTrackingEnabled != null) {
    attendanceTrackingEnabled.value = !!data.attendanceTrackingEnabled;
  }

}

function applyClosurePayload(data = {}) {
  const closedAt = data.meetingClosedAt || data.meetingCompletedAt || data.meeting_completed_at || null;
  if (closedAt) meetingCompletedAt.value = closedAt;
  const closedBy = String(
    data.meetingClosedByName
    || data.meetingCompletedByName
    || data.closedByName
    || ''
  ).trim();
  if (closedBy) meetingClosedByName.value = closedBy;
}

function stopAdmissionPolling() {
  pendingAdmission = null;
  if (admissionPollInterval) {
    clearInterval(admissionPollInterval);
    admissionPollInterval = null;
  }
}

function stopPresenceHeartbeat() {
  pendingHeartbeat = null;
  if (presencePollInterval) {
    clearInterval(presencePollInterval);
    presencePollInterval = null;
  }
}

function stopCompletionPolling() {
  if (completionPollInterval) {
    clearInterval(completionPollInterval);
    completionPollInterval = null;
  }
}

const completionRefresh = createMeetingRefresh();
async function pollMeetingCompletion() {
  try { await completionRefresh.run(readMeetingCompletion); } catch { /* Keep the connected room during a temporary API failure. */ }
}

async function readMeetingCompletion() {
  const eid = meetingJoinRef.value || resolvedEventId.value || eventId.value;
  if (!eid || intentionalLeave.value || meetingCompletedAt.value) return;
  try {
    const resp = await api.get(`/team-meetings/${encodeURIComponent(eid)}/admission-status`, {
      params: isTraining.value ? { statusOnly: '1' } : undefined,
      skipAuthRedirect: true,
      skipGlobalLoading: true,
      timeout: 10000
    });
    const data = resp?.data || {};
    applyGuestLinkStatus(data);
    if (data.interviewGuestEnded) { onInterviewGuestEndedSignal(data); return; }
    if (data.attendanceTrackingEnabled != null) {
      applyAttendanceTrackingStatus(!!data.attendanceTrackingEnabled);
    }
    if (data.transcriptState) applyTranscriptState(data.transcriptState);
    if (data.meetingCompleted || data.meetingCompletedAt || data.roomMode === 'ended') {
      applyClosurePayload(data);
      meetingCompletedAt.value = meetingCompletedAt.value || new Date().toISOString();
      onMeetingEnded();
    }
  } catch (e) {
    if (e?.response?.data?.interviewGuestEnded) onInterviewGuestEndedSignal(e.response.data);
    else if (Number(e?.response?.status) === 410) onMeetingEnded();
    else throw e;
  }
}

function startCompletionPolling() {
  stopCompletionPolling();
  pollMeetingCompletion();
  completionPollInterval = setInterval(pollMeetingCompletion, 10000);
}

async function sendPresence(action = 'heartbeat') {
  const eid = isInterviewMeeting.value ? eventId.value : (resolvedEventId.value || eventId.value);
  const identity = joinIdentity.value;
  if (!eid || !identity) return;
  const heartbeat = action === 'heartbeat';
  if (heartbeat && pendingHeartbeat) return;
  const request = Symbol();
  if (heartbeat) pendingHeartbeat = request;
  try {
    const { data } = await api.post(`/team-meetings/${encodeURIComponent(eid)}/join-presence`, {
      identity,
      joinIdentity: identity,
      action,
      displayName: localDisplayName.value || undefined
    }, { skipAuthRedirect: true, skipGlobalLoading: true });
    if (heartbeat && pendingHeartbeat === request) {
      canEndForEveryone.value = !intentionalLeave.value && data?.canEndForEveryone === true;
    }
  } catch {
    if (pendingHeartbeat === request) canEndForEveryone.value = false;
  } finally {
    if (pendingHeartbeat === request) pendingHeartbeat = null;
  }
}

function startPresenceHeartbeat() {
  stopPresenceHeartbeat();
  sendPresence('heartbeat');
  presencePollInterval = setInterval(() => sendPresence('heartbeat'), 15000);
}

async function pollAdmission() {
  const eid = meetingJoinRef.value || eventId.value;
  if (!eid || !isInLobby.value || intentionalLeave.value || pendingAdmission) return;
  const request = Symbol();
  pendingAdmission = request;
  try {
    const resp = await api.get(`/team-meetings/${encodeURIComponent(eid)}/admission-status`, {
      skipAuthRedirect: true,
      skipGlobalLoading: true,
      timeout: 10000
    });
    if (pendingAdmission !== request || !isInLobby.value || intentionalLeave.value) return;
    const data = resp?.data || {};
    applyGuestLinkStatus(data);
    if (data.interviewGuestEnded) { onInterviewGuestEndedSignal(data); return; }
    if (data.meetingCompleted || data.meetingCompletedAt || data.roomMode === 'ended') {
      applyClosurePayload(data);
      meetingCompletedAt.value = meetingCompletedAt.value || new Date().toISOString();
      stopAdmissionPolling();
      onMeetingEnded();
      return;
    }
    if (Object.prototype.hasOwnProperty.call(data, 'hostPresent')) {
      hostPresent.value = !!data.hostPresent;
    }
    if (data.hostRoleLabel) hostRoleLabel.value = String(data.hostRoleLabel);
    if (data.hostStatusLabel) hostStatusLabel.value = String(data.hostStatusLabel);
    if (data.sessionTitle) waitingMeetingTitle.value = String(data.sessionTitle);
    if (Array.isArray(data.goals)) waitingGoals.value = data.goals;
    if (Array.isArray(data.agenda)) waitingAgenda.value = data.agenda;
    if (Array.isArray(data.actionItems)) waitingActionItems.value = data.actionItems;
    if (data.admitted && data.token) {
      applyTokenPayload(data);
      stopAdmissionPolling();
      startPresenceHeartbeat();
      startCompletionPolling();
    }
  } catch (e) {
    if (pendingAdmission === request && e?.response?.data?.interviewGuestEnded) onInterviewGuestEndedSignal(e.response.data);
  } finally {
    if (pendingAdmission === request) pendingAdmission = null;
  }
}

function startAdmissionPolling() {
  stopAdmissionPolling();
  pollAdmission();
  admissionPollInterval = setInterval(pollAdmission, 2500);
}

/**
 * Resolve meeting org from join-info.
 * @returns {Promise<'continue'|'redirected'|'error'>}
 * - continue: stay on current (slugless) path and fetch the video token
 * - redirected: navigated to /{slug}/join/...; that route will resume join
 * - error: stop (error message already set)
 */
async function resolveAndRedirect() {
  const eid = eventId.value;
  if (!eid) {
    error.value = 'Invalid event';
    return 'error';
  }
  resolving.value = true;
  joiningPhase.value = 'resolve';
  error.value = '';
  try {
    const resp = await withTimeout(
      api.get(`/team-meetings/join-info/${encodeURIComponent(eid)}`, { skipAuthRedirect: true }),
      JOIN_TIMEOUT_MS,
      'Meeting lookup'
    );
    const data = resp?.data || {};
    const slug = String(data.orgSlug || '').trim();
    if (route.query?.staff === '1' && data.isInterviewer !== true) {
      error.value = 'Your signed-in account is not an assigned interviewer or hiring manager for this interview.';
      return 'error';
    }
    // Assigned interviewers keep their current authenticated origin. Tenant
    // branding still comes from the event; cookies cannot cross tenant domains.
    if (data.canonicalJoinUrl && data.isInterviewer !== true) {
      const target = new URL(data.canonicalJoinUrl);
      if (target.protocol === 'https:' && target.origin !== window.location.origin) {
        window.location.replace(target.href);
        return 'redirected';
      }
    }

    if (data.meetingSubtype || data.meeting_subtype) {
      const subtype = String(data.meetingSubtype || data.meeting_subtype || 'general').toLowerCase();
      meetingSubtype.value = (subtype === 'admin' || ['training','town_hall','leadership_circle','supervisors_meeting'].includes(subtype) || subtype === 'interview' || subtype === 'evaluation')
        ? subtype
        : 'general';

    }
    if (!slug) {
      error.value = 'Meeting not found';
      joinAttemptedForPath.value = '';
      return 'error';
    }
    const joinKey = String(data.joinToken || eid).trim();
    if (Number(data.eventId || 0) > 0) resolvedEventId.value = Number(data.eventId);

    // On app.{portal}.health the router strips /{portal}/… back to /join/….
    // Redirecting to /itsco/join/... would loop forever and never fetch a token.
    const hostSlug = String(hostPortalSlug.value || '').trim().toLowerCase();
    if (hostSlug && hostSlug === slug.toLowerCase()) {
      return 'continue';
    }

    if (organizationSlug.value === slug || (data.isInterviewer === true && route.params.interviewAgencySlug === slug)) return 'continue';

    // Generic multi-tenant hosts still need the org-scoped join URL.
    joinAttemptedForPath.value = '';
    router.replace(`/${slug}/join/team-meeting/${encodeURIComponent(joinKey)}`);
    return 'redirected';
  } catch (e) {
    const data = e?.response?.data || {};
    if (Number(e?.response?.status || 0) === 410 && (data.interviewGuestEnded || data.interview_guest_ended)) {
      applyInterviewGuestEnded(data);
      return 'error';
    }
    if (Number(e?.response?.status || 0) === 410 || data.meetingCompletedAt) {
      applyClosurePayload(data);
      meetingCompletedAt.value = meetingCompletedAt.value || new Date().toISOString();
      intentionalLeave.value = true;
      showSessionExit({ variant: 'host-ended', canRejoin: false });
      return 'error';
    }
    error.value = data?.error?.message || e?.message || 'Meeting not found';
    joinAttemptedForPath.value = '';
    return 'error';
  } finally {
    resolving.value = false;
    joiningPhase.value = '';
  }
}

async function tryHydrateSession() {
  if (authStore.isAuthenticated && authStore.user?.id) return true;
  try {
    const resp = await withTimeout(
      api.get('/users/me', { skipAuthRedirect: true, skipGlobalLoading: true }),
      JOIN_TIMEOUT_MS,
      'Session check'
    );
    const u = resp?.data || null;
    if (u && (u.id || u.email)) {
      authStore.setAuth(
        localStorage.getItem('authToken') || null,
        u,
        localStorage.getItem('sessionId') || null
      );
      return true;
    }
  } catch {
    /* guest join still allowed */
  }
  return !!(authStore.isAuthenticated && authStore.user?.id);
}

async function fetchTokenAndJoin({ afterLogin = false } = {}) {
  const eid = meetingJoinRef.value || eventId.value;
  if (!eid) {
    error.value = 'Invalid event';
    return;
  }
  error.value = '';
  joiningPhase.value = 'token';
  try {
    const resp = await withTimeout(
      api.get(`/team-meetings/${encodeURIComponent(eid)}/video-token`, {
        skipAuthRedirect: true,
        skipGlobalLoading: true
      }),
      JOIN_TIMEOUT_MS,
      'Video token'
    );
    applyTokenPayload(resp?.data || {});
    const payload = resp?.data || {};
    meetingSettings.value = payload.meetingSettings || null;
    meetingBrand.value = payload.branding || null;
    // Interviews only: if we somehow still got a guest token while authenticated as staff,
    // retry once after session hydrate — do not bounce to host link (403 for non-hosts).
    const joinedAsGuest = !!(payload.isGuest || String(payload.identity || '').startsWith('guest-'));
    if (
      joinedAsGuest
      && isInterviewMeeting.value
      && authStore.isAuthenticated
      && authStore.user?.id
      && !afterLogin
    ) {
      const ok = await tryHydrateSession();
      if (ok) return fetchTokenAndJoin({ afterLogin: true });
    }
    if (!token.value) {
      error.value = `Video token was empty. Check Network tab: GET /api/team-meetings/${eid}/video-token.`;
      return;
    }
    if (!vonageSessionId.value) {
      vonageSessionId.value = String(resp?.data?.roomSid || '').trim();
    }
    if (!vonageSessionId.value && !roomName.value) {
      error.value = 'Video room was not created for this meeting. Try again or contact support.';
      return;
    }
    const u = authStore.user || {};
    const authName = `${u.firstName || u.first_name || ''} ${u.lastName || u.last_name || ''}`.trim() || u.email || '';
    if (authName && (!localDisplayName.value || localDisplayName.value === 'Guest')) {
      localDisplayName.value = authName;
    }
    if (!localProfilePhotoUrl.value) {
      localProfilePhotoUrl.value = String(u.profile_photo_url || u.profilePhotoUrl || '').trim();
    }
    if (roomMode.value === 'lobby') startAdmissionPolling();
    else startCompletionPolling();
    startPresenceHeartbeat();
  } catch (e) {
    const status = Number(e?.response?.status || 0);
    if (status === 401) {
      if (!afterLogin) {
        const ok = await ensureAuthenticatedSession();
        if (!ok) return;
        return fetchTokenAndJoin({ afterLogin: true });
      }
      // Not authenticated — send to login once. Do not clear an existing session here;
      // a 403/access error must not look like a logout loop.
      joinAttemptedForPath.value = '';
      const slug = organizationSlug.value;
      if (slug) {
        router.replace(`/${slug}/login?redirect=${encodeURIComponent(route.fullPath)}`);
        return;
      }
    }
    const data = e?.response?.data || {};
    if (status === 410 && (data.interviewGuestEnded || data.interview_guest_ended)) {
      applyInterviewGuestEnded(data);
      return;
    }
    if (status === 410 || data.meetingCompletedAt) {
      applyClosurePayload(data);
      meetingCompletedAt.value = meetingCompletedAt.value || new Date().toISOString();
      intentionalLeave.value = true;
      showSessionExit({ variant: 'host-ended', canRejoin: false });
      return;
    }
    error.value = data?.error?.message || e?.message || 'Failed to join video room';
    joinAttemptedForPath.value = '';
  } finally {
    joiningPhase.value = '';
  }
}

async function ensureAuthenticatedSession() {
  // Always verify via cookie/API first so a fresh tab (or absolute join URL) hydrates
  // the session before we send the user to login.
  joiningPhase.value = 'auth';
  try {
    const resp = await withTimeout(
      api.get('/users/me', { skipAuthRedirect: true, skipGlobalLoading: true }),
      JOIN_TIMEOUT_MS,
      'Session check'
    );
    const u = resp?.data || null;
    if (u && (u.id || u.email)) {
      authStore.setAuth(
        localStorage.getItem('authToken') || null,
        u,
        localStorage.getItem('sessionId') || null
      );
      return true;
    }
  } catch (e) {
    if (String(e?.message || '').includes('timed out') && authStore.isAuthenticated) {
      return true;
    }
    /* fall through */
  } finally {
    if (joiningPhase.value === 'auth') joiningPhase.value = '';
  }
  if (authStore.isAuthenticated) return true;
  joinAttemptedForPath.value = '';
  const slug = organizationSlug.value;
  if (slug) {
    router.replace(`/${slug}/login?redirect=${encodeURIComponent(route.fullPath)}`);
  } else {
    router.replace('/login');
  }
  return false;
}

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

const filteredAddAttendeeCandidates = computed(() => {
  const q = String(addAttendeeSearch.value || '').trim().toLowerCase();
  const list = addAttendeeCandidates.value || [];
  if (!q) return list.slice(0, 30);
  return list.filter((c) => c.label.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)).slice(0, 30);
});

async function loadAddAttendeeCandidates() {
  const selfId = Number(authStore.user?.id || 0);
  const agencyId = authStore.user?.agencies?.[0]?.id || authStore.user?.agencyId || 0;
  addAttendeeCandidatesLoading.value = true;
  addAttendeeError.value = '';
  try {
    const params = agencyId ? { agencyId } : { allAgencies: 'true' };
    const resp = await api.get(isTraining.value ? `/team-meetings/${resolvedEventId.value || eventId.value}/training/invite-candidates` : `/users/${selfId}/meeting-candidates`, {
      params,
      skipGlobalLoading: true
    });
    const rows = Array.isArray(resp?.data?.users) ? resp.data.users : [];
    addAttendeeCandidates.value = rows.map((u) => {
      const id = Number(u.id || 0);
      const first = String(u.preferredName || u.preferred_name || u.firstName || u.first_name || '').trim();
      const last = String(u.lastName || u.last_name || '').trim();
      const email = String(u.email || '').trim();
      return { id, email, label: `${first} ${last}`.trim() || email || `User ${id}` };
    }).filter((c) => c.id > 0 && c.id !== selfId);
  } catch (e) {
    addAttendeeError.value = e?.response?.data?.error?.message || e?.message || 'Failed to load people';
  } finally {
    addAttendeeCandidatesLoading.value = false;
  }
}

function openAddAttendeeModal() {
  toolsOpen.value = false;
  addAttendeeError.value = '';
  addAttendeeSearch.value = '';
  addAttendeeNotice.value = '';
  addedAttendeeIds.value = new Set();
  showAddAttendeeModal.value = true;
  if (!addAttendeeCandidates.value.length) void loadAddAttendeeCandidates();
}

function closeAddAttendeeModal() {
  showAddAttendeeModal.value = false;
}

async function addAttendee(candidate) {
  const eid = Number(resolvedEventId.value || eventId.value || 0);
  if (!eid || !candidate?.id) return;
  addingAttendeeId.value = candidate.id;
  addAttendeeError.value = '';
  try {
    const { data } = await api.post(`/team-meetings/${eid}/attendees`, { userId: candidate.id, resend: true });
    addAttendeeNotice.value = data?.notificationWarning || (data?.notificationSent ? `Invitation sent to ${candidate.label}.` : `Added ${candidate.label} to the meeting.`);
    addedAttendeeIds.value = new Set([...addedAttendeeIds.value, candidate.id]);
  } catch (e) {
    addAttendeeError.value = e?.response?.data?.error?.message || e?.message || 'Failed to add attendee';
  } finally {
    addingAttendeeId.value = 0;
  }
}

// isHost is verified by the server and includes persisted roster cohosts.
const canShareGuestLink = computed(() => !isInterviewMeeting.value && isHost.value);
async function copyGuestLink() {
  const eid = Number(resolvedEventId.value || eventId.value || 0);
  if (!eid || guestLinkBusy.value || !canShareGuestLink.value) return;
  guestLinkBusy.value = true;
  guestLinkCopied.value = false;
  guestLinkError.value = '';
  guestLinkMessage.value = '';
  try {
    const { data } = await api.post(`/team-meetings/${eid}/guest-link`, {}, { skipGlobalLoading: true });
    guestJoinUrl.value = data.joinUrl;
    applyGuestLinkStatus(data);
    try {
      await navigator.clipboard.writeText(data.joinUrl);
      guestLinkCopied.value = true;
      guestLinkMessage.value = guestRoomOpen.value ? 'Link copied. This room is open to guests.' : 'Link copied. Guests will wait for admission.';
    } catch {
      guestLinkMessage.value = 'Your guest link is ready. Select the link above to copy it.';
    }
  } catch (e) {
    guestLinkError.value = e?.response?.data?.error?.message || e.message || 'Could not prepare a guest link.';
  } finally { guestLinkBusy.value = false; }
}

async function enableAttendanceTracking() {
  const eid = Number(resolvedEventId.value || 0);
  if (!eid || !isHost.value) return;
  enablingTracking.value = true;
  enableTrackingError.value = '';
  try {
    const { data } = await api.post(`/team-meetings/${encodeURIComponent(eid)}/enable-attendance-tracking`);
    applyAttendanceTrackingStatus(!!data?.attendanceTrackingEnabled);
    await attendancePanelRef.value?.load?.();
    // Attendance only — transcription requires a separate opt-in for general meetings.
  } catch (e) {
    enableTrackingError.value = e?.response?.data?.error?.message || 'Could not enable attendance tracking.';
  } finally {
    enablingTracking.value = false;
  }
}

async function enableTranscription() {
  const eid = Number(resolvedEventId.value || 0);
  if (!eid || !isHost.value) return;
  enablingTranscription.value = true;
  enableTrackingError.value = '';
  try {
    await api.post(`/team-meetings/${encodeURIComponent(eid)}/transcript-control`, {action:'start'});
    transcriptionExplicitlyEnabled.value = true;
    videoRoomRef.value?.signalTranscriptControl?.({
      action: 'start',
      byName: localDisplayName.value || 'Host',
      startedAt: new Date().toISOString()
    });
  } catch (e) {
    enableTrackingError.value = e?.response?.data?.error?.message || 'Could not enable transcription.';
  } finally {
    enablingTranscription.value = false;
  }
}

async function makeCoHost(remote) {
  if (!isHost.value || !remote?.connectionId) return;
  const name = cleanRemoteName(remote.name);
  coHostedConnectionIds.value = new Set([...coHostedConnectionIds.value, remote.connectionId]);
  videoRoomRef.value?.signalCohostGrant?.(remote.connectionId, name);
}

function cleanRemoteName(raw) {
  const parts = String(raw || '').trim().split('·').map((p) => p.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : String(raw || '').trim();
}

function onCohostGranted() {
  isCoHostBySignal.value = true;
}

function lockMics() {
  micsLocked.value = true;
  videoRoomRef.value?.lockAllMics?.();
  toolsOpen.value = false;
}

function unlockMics() {
  micsLocked.value = false;
  videoRoomRef.value?.unlockAllMics?.();
  toolsOpen.value = false;
}

async function onTranscriptPause() {
  await pauseTranscriptLocal();
  videoRoomRef.value?.signalTranscriptControl?.({ action: 'pause', byName: localDisplayName.value });
}

async function onTranscriptResume() {
  await resumeTranscriptLocal();
  videoRoomRef.value?.signalTranscriptControl?.({ action: 'resume', byName: localDisplayName.value });
}

async function onTranscriptStop(data) {
  await applyTranscriptRoomStop({
    stoppedByName: data?.stoppedByName || localDisplayName.value || 'Host',
    stoppedAt: data?.stoppedAt || new Date().toISOString()
  });
  videoRoomRef.value?.signalTranscriptControl?.({
    action: 'stop',
    stoppedByName: data?.stoppedByName || localDisplayName.value || 'Host',
    stoppedAt: data?.stoppedAt || new Date().toISOString()
  });
}

function onTranscriptControlApi(payload) {
  const action = String(payload?.action || '');
  if (action === 'pause') void pauseTranscriptLocal();
  else if (action === 'resume') void resumeTranscriptLocal();
  else if (action === 'stop') {
    void applyTranscriptRoomStop({
      stoppedByName: payload?.stoppedByName,
      stoppedAt: payload?.stoppedAt
    });
  }
}

function onRemoteTranscriptControl(payload) {
  const action = String(payload?.action || '');
  if (action === 'start') {
    // Verify the persisted host action, including for late joiners/reconnects.
    void pollMeetingCompletion();
  } else if (action === 'pause') void pauseTranscriptLocal();
  else if (action === 'resume') void resumeTranscriptLocal();
  else if (action === 'stop') {
    void applyTranscriptRoomStop({
      stoppedByName: payload?.stoppedByName || payload?.byName,
      stoppedAt: payload?.stoppedAt || new Date().toISOString()
    });
  }
}

function applyAttendanceTrackingStatus(enabled) {
  const next = !!enabled;
  const wasEnabled = attendanceTrackingEnabled.value;
  attendanceTrackingEnabled.value = next;
  if (next && !wasEnabled) transcriptionNoticeDismissed.value = false;
}

function applyTranscriptState(state) {
  const wasEnabled = transcriptionExplicitlyEnabled.value;
  transcriptionExplicitlyEnabled.value = !!state.startedAt;
  if (state.startedAt && !wasEnabled) transcriptionNoticeDismissed.value = false;
  if (state.stoppedAt && !transcriptRoomStopped.value) {
    void applyTranscriptRoomStop({stoppedAt:state.stoppedAt,stoppedByName:state.stoppedByName});
  } else if (!state.stoppedAt && !transcriptRoomStopped.value) {
    if (state.paused && !transcriptPaused.value) void pauseTranscriptLocal();
    else if (!state.paused && transcriptPaused.value) void resumeTranscriptLocal();
  }
}

function onAttendanceTrackingStatus(enabled) {
  applyAttendanceTrackingStatus(enabled);
}

async function teardownLiveSession() {
  canEndForEveryone.value = false;
  stopAdmissionPolling();
  stopPresenceHeartbeat();
  stopCompletionPolling();
  // Capture flushes in the background; leaving must release camera/mic now.
  const flushed = stopTranscriptCapture();
  try {
    videoRoomRef.value?.disconnect?.(false);
  } catch { /* ignore */ }
  sendPresence('leave');
  token.value = '';
  vonageSessionId.value = '';
  roomName.value = '';
  videoConnected.value = false;
  await Promise.resolve(flushed).catch(() => {});
}

function showSessionExit({ variant = 'left', canRejoin = true } = {}) {
  const ended = !!meetingCompletedAt.value || variant === 'host-ended' || variant === 'ended-by-you';
  sessionExit.value = {
    variant,
    canRejoin: !!canRejoin && !ended
  };
  exitBannerDismissed.value = false;
}

function dismissHostEndedBanner() {
  exitBannerDismissed.value = true;
  goToScheduleFromExit();
}

function goToScheduleFromExit() {
  sessionExit.value = null;
  exitBannerDismissed.value = false;
  navigateAway();
}

async function rejoinMeeting() {
  if (meetingCompletedAt.value) {
    showSessionExit({ variant: 'host-ended', canRejoin: false });
    return;
  }
  sessionExit.value = null;
  exitBannerDismissed.value = false;
  intentionalLeave.value = false;
  joinAttemptedForPath.value = '';
  error.value = '';
  await fetchTokenAndJoin();
}

function navigateAway() {
  const slug = organizationSlug.value || authStore.user?.organization?.slug;
  if (isInterviewMeeting.value) {
    router.push(slug ? `/${slug}/dashboard` : '/dashboard').catch(() => {});
  } else if (slug) {
    router.push(`/${slug}/my-schedule`).catch(() => {});
  } else {
    router.push('/my-schedule').catch(() => {});
  }
}

function onVideoConnected() {
  videoConnected.value = true;
}

async function finishLeave({ variant = 'left', canRejoin = true } = {}) {
  intentionalLeave.value = true;
  void teardownLiveSession();
  showHostLeaveModal.value = false;
  showSessionExit({ variant, canRejoin });
}

function requestLeave() {
  if (isHost.value && !isInterviewMeeting.value && !meetingCompletedAt.value) {
    showHostLeaveModal.value = true;
    completeError.value = '';
    return;
  }
  const ended = !!meetingCompletedAt.value;
  void finishLeave({ variant: ended ? 'host-ended' : 'left', canRejoin: !ended });
}

async function markCompletedAndLeave() {
  if (completing.value) return;
  if (!canEndForEveryone.value) {
    completeError.value = 'Only the host or a cohost can end this meeting for everyone. You can leave without ending it.';
    return;
  }
  const eid = resolvedEventId.value || eventId.value;
  if (!eid || !window.confirm('Are you sure you want to end this meeting for everyone?')) return;
  completing.value = true;
  completeError.value = '';
  // Server force-disconnect may fire before the POST returns — don't re-open the modal.
  intentionalLeave.value = true;
  try {
    const { data } = await api.post(`/team-meetings/${encodeURIComponent(eid)}/complete`, {}, { skipGlobalLoading: true });
    applyClosurePayload(data || {});
    meetingCompletedAt.value = meetingCompletedAt.value || new Date().toISOString();
    showHostLeaveModal.value = false;
    void finishLeave({ variant: 'ended-by-you', canRejoin: false });
  } catch (e) {
    intentionalLeave.value = false;
    if ([403, 409].includes(Number(e?.response?.status))) canEndForEveryone.value = false;
    completeError.value = e?.response?.data?.error?.message || e?.message || 'Failed to complete meeting';
  } finally {
    completing.value = false;
  }
}

function leaveWithoutClosing() {
  showHostLeaveModal.value = false;
  void finishLeave({ variant: 'left', canRejoin: true });
}

function onMeetingEnded(payload = {}) {
  if (sessionExit.value || intentionalLeave.value || interviewGuestEnded.value) return;
  applyClosurePayload(payload || {});
  meetingCompletedAt.value = meetingCompletedAt.value || new Date().toISOString();
  void finishLeave({ variant: 'host-ended', canRejoin: false });
}

function applyInterviewGuestEnded(payload = {}) {
  intentionalLeave.value = true;
  interviewGuestEnded.value = {
    headline: payload.headline || 'Your interview has ended',
    message: payload.message
      || 'Thank you for your time today — we truly appreciate you meeting with us. If you have any follow-up questions, please reach out to the People Operations team.',
    peopleOpsLabel: payload.peopleOpsLabel || payload.people_ops_label || 'People Operations',
    agencyName: payload.agencyName || payload.agency_name || '',
    contactEmail: payload.contactEmail || payload.contact_email || '',
    contactPhone: payload.contactPhone || payload.contact_phone || ''
  };
  token.value = '';
  void teardownLiveSession();
}

function onInterviewGuestEndedSignal(payload = {}) {
  // Interviewers ignore this; only the candidate/guest leaves.
  if (canSeeFullWorkspace.value || isHost.value) return;
  if (interviewGuestEnded.value || intentionalLeave.value) return;
  applyInterviewGuestEnded(payload || {});
}

function onGuestAccessEndedByInterviewer(payload = {}) {
  // Host/interviewers stay; optionally stash interview id for leave-modal end.
  if (payload?.interview?.id) interviewRecordId.value = payload.interview.id;
}

async function endInterviewGuestFromLeaveModal() {
  const eid = resolvedEventId.value || eventId.value;
  if (!eid) return;
  endingInterviewGuest.value = true;
  completeError.value = '';
  try {
    let id = interviewRecordId.value;
    if (!id) {
      const r = await api.get(`/hiring/interview-hub/by-schedule-event/${eid}`, {
        params: {
          agencyId: agencyStore.currentAgency?.id || authStore.user?.agencyId || undefined
        },
        skipGlobalLoading: true
      });
      id = r.data?.data?.interview?.id || r.data?.interview?.id || null;
      interviewRecordId.value = id;
    }
    if (!id) {
      completeError.value = 'Interview record not found for this meeting.';
      return;
    }
    await api.post(
      `/hiring/interview-hub/interviews/${id}/end-guest-access`,
      { agencyId: agencyStore.currentAgency?.id || authStore.user?.agencyId || undefined },
      { skipGlobalLoading: true }
    );
    showHostLeaveModal.value = false;
  } catch (e) {
    completeError.value = e?.response?.data?.error?.message || e?.message || 'Failed to end interview access';
  } finally {
    endingInterviewGuest.value = false;
  }
}

async function onDisconnected(payload = {}) {
  if (intentionalLeave.value || sessionExit.value || interviewGuestEnded.value) return;
  videoConnected.value = false;
  if (payload?.reason === 'alone-timeout') {
    await finishLeave({ variant: 'alone-timeout', canRejoin: !meetingCompletedAt.value });
    return;
  }
  if (meetingCompletedAt.value) {
    void finishLeave({ variant: 'host-ended', canRejoin: false });
    return;
  }
  // Interview guests may be force-disconnected when End Interview runs.
  if (isInterviewMeeting.value && !canSeeFullWorkspace.value && !isHost.value) {
    try {
      const eid = resolvedEventId.value || eventId.value;
      if (eid) {
        await api.get(`/team-meetings/join-info/${encodeURIComponent(eid)}`, { skipGlobalLoading: true, skipAuthRedirect: true });
      }
    } catch (e) {
      const data = e?.response?.data || {};
      if (Number(e?.response?.status || 0) === 410 && (data.interviewGuestEnded || data.interview_guest_ended)) {
        applyInterviewGuestEnded(data);
        return;
      }
    }
  }
  if (isHost.value) {
    showHostLeaveModal.value = true;
    return;
  }
  void finishLeave({ variant: 'left', canRejoin: true });
}

async function runJoinFlowForCurrentRoute() {
  const pathKey = String(route.fullPath || '');
  if (joinAttemptedForPath.value === pathKey) return;
  joinAttemptedForPath.value = pathKey;
  error.value = '';

  {
    const resolved = await resolveAndRedirect();
    if (resolved !== 'continue') return;
  }
  await tryHydrateSession();
  await fetchTokenAndJoin();
}

watch(
  () => [route.fullPath, organizationSlug.value, eventId.value],
  () => {
    void runJoinFlowForCurrentRoute();
  },
  { immediate: true }
);

watch(
  () => token.value,
  (t, prev) => {
    const has = String(t || '').trim();
    const had = String(prev || '').trim();
    if (has && !had) suspendInactivityTimeout();
    else if (!has && had) resumeInactivityTimeout();
  }
);

watch(
  () => Number(resolvedEventId.value || 0),
  async (eid) => {
    trainingAttendanceOpen.value = false;
    trainingNotesOpen.value = false;
    if (!eid) return;
    try {
      const { data } = await api.get(`/team-meetings/${eid}/workspace`, {
        skipGlobalLoading: true,
        skipAuthRedirect: true
      });
      meetingSettings.value = data?.meetingSettings || null;
      applyGuestLinkStatus(data);
      const subtype = String(data?.meetingSubtype || 'general').toLowerCase();
      meetingSubtype.value = (subtype === 'admin' || ['training','town_hall','leadership_circle','supervisors_meeting'].includes(subtype) || subtype === 'interview' || subtype === 'evaluation') ? subtype : 'general';

      if (data?.kind) meetingKind.value = String(data.kind).toUpperCase();
      if (data?.attendanceTrackingEnabled != null) {
        attendanceTrackingEnabled.value = !!data.attendanceTrackingEnabled;
      }
      if (data?.title) waitingMeetingTitle.value = String(data.title).trim();
      const parts = Array.isArray(data?.participants) ? data.participants : [];
      meetingChatParticipants.value = parts;
      // Workspace participants include the host; group label uses booked invitees only.
      bookedParticipantCount.value = parts.filter((p) => {
        if (p?.isHost) return false;
        return Number(p?.userId || p?.user_id || p?.id || 0) > 0;
      }).length;
    } catch {
      if (!isTraining.value && String(meetingSubtype.value || '').toLowerCase() !== 'interview' && String(meetingSubtype.value || '').toLowerCase() !== 'evaluation') {
        meetingSubtype.value = 'general';
      }
    }
    if (isTraining.value) return;
    try {
      const { data: att } = await api.get(`/team-meetings/${eid}/attendance`, {
        skipGlobalLoading: true,
        skipAuthRedirect: true
      });
      applyClosurePayload(att || {});
      if (att?.kind) meetingKind.value = String(att.kind).toUpperCase();
      if (att?.meetingSubtype) {
        const subtype = String(att.meetingSubtype).toLowerCase();
        meetingSubtype.value = (subtype === 'admin' || ['training','town_hall','leadership_circle','supervisors_meeting'].includes(subtype) || subtype === 'interview' || subtype === 'evaluation')
          ? subtype
          : meetingSubtype.value;

      }
      if (att?.attendanceTrackingEnabled != null) {
        attendanceTrackingEnabled.value = !!att.attendanceTrackingEnabled;
      }
    } catch { /* ignore */ }
  }
);

watch([resolvedEventId, isInLobby, canSeeMeetingWorkspace, isTraining], () => {
  clearInterval(workspaceLayoutTimer);
  workspaceLayoutGeneration += 1;
  workspaceLayoutInitialized = false;
  workspaceContentKeys = new Set();
  if (!resolvedEventId.value || isInLobby.value || !canSeeMeetingWorkspace.value) return;
  void refreshWorkspaceLayout();
  workspaceLayoutTimer = setInterval(refreshWorkspaceLayout, isTraining.value ? 30000 : 8000);
});

onMounted(async () => {
  initMeetingDarkMode();
  await runJoinFlowForCurrentRoute();
});

onUnmounted(() => {
  workspaceLayoutGeneration += 1;
  clearInterval(workspaceLayoutTimer);
  resumeInactivityTimeout();
  if (!intentionalLeave.value) sendPresence('leave');
  stopAdmissionPolling();
  stopPresenceHeartbeat();
  stopCompletionPolling();
  if (fullscreenNoticeTimer) clearTimeout(fullscreenNoticeTimer);
  if (typeof document !== 'undefined') {
    document.body.classList.remove('meeting-video-fullscreen');
  }
});
</script>

<style scoped>
.join-guest-link-status{padding:8px 12px;border:1px solid #79ac93;border-radius:8px;background:#e8f5ee;color:#1b5439;font-size:13px;flex-shrink:0}.join-guest-link-status--fullscreen{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:10350;max-width:calc(100vw - 40px);pointer-events:none}.join-guest-link-controls{padding:14px;border:1px solid #d9e5df;border-radius:12px;margin-bottom:18px}.join-guest-link-controls h4{margin-top:0}.join-guest-link-controls p{font-size:14px;line-height:1.5}.join-guest-link-controls label{display:block;margin-top:12px}.join-guest-link-controls input{display:block;width:100%;box-sizing:border-box;margin-top:4px}.join-modal-backdrop{z-index:10400!important}
.join-team-meeting-view {
  min-height: 100vh;
  min-height: 100dvh;
  max-height: 100vh;
  max-height: 100dvh;
  display: flex;
  flex-direction: column;
  padding: 12px 16px 16px;
  background: var(--bg-primary, #0f0f0f);
  gap: 10px;
  box-sizing: border-box;
  overflow: hidden;
}
/* Match group-supervision brand wash (tenant secondary → deep base). */
.join-team-meeting-view--branded {
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--agency-secondary-color, #1d2633) 88%, #000),
    #0c1018
  );
  color: #eef2f8;
}
.join-team-meeting-view--interview{background:#0b352b url('/assets/plotline/interview/background.png') center/cover}.join-team-meeting-view--interview .join-header{padding-right:208px;min-height:76px}.join-team-meeting-view--interview .join-header__right{margin-left:auto}.join-team-meeting-view--interview .join-header__left{min-width:0}
@media(max-width:700px){.join-team-meeting-view--interview .join-header{padding-right:140px;min-height:70px}}
.join-team-meeting-view--branded .join-header h1 {
  color: #f4faf6;
}
.join-team-meeting-view--branded .join-header__live {
  color: color-mix(in srgb, var(--agency-primary-color, #3dce7a) 70%, #3dce7a);
}
.join-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
  flex-wrap: wrap;
  padding: 4px 0 2px;
}
.join-header__left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.join-header__logo {
  flex: 0 0 auto;
}
.join-header__logo :deep(.logo-image) {
  height: 48px;
  max-height: 48px;
}
.join-header h1 {
  margin: 0;
  font-size: 1.3rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #f4faf6;
}
.join-header__meta {
  margin: 2px 0 0;
  color: #a8b3c7;
  font-size: 0.85rem;
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.join-header__live {
  color: #3dce7a;
  font-weight: 600;
}
.join-header__right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.join-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  flex-wrap: wrap;
}
.join-tracking-error {
  font-size: 0.8rem;
  color: #fecaca;
}
.join-completed-chip {
  font-size: 0.8rem;
  font-weight: 700;
  color: #bbf7d0;
  background: rgba(22, 163, 74, 0.25);
  border: 1px solid rgba(74, 222, 128, 0.45);
  border-radius: 999px;
  padding: 4px 10px;
}
.join-lobby-banner,
.join-transcript-banner {
  background: rgba(59, 130, 246, 0.18);
  border: 1px solid rgba(147, 197, 253, 0.45);
  color: #dbeafe;
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 0.92rem;
  flex-shrink: 0;
}
.join-transcript-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  background: rgba(6, 95, 70, 0.28);
  border-color: rgba(52, 211, 153, 0.45);
  color: #d1fae5;
}
.join-transcript-banner p {
  margin: 0;
  flex: 1;
  line-height: 1.35;
  font-size: 0.88rem;
}
.join-transcript-banner__dot {
  width: 8px;
  height: 8px;
  margin-top: 6px;
  border-radius: 50%;
  background: #34d399;
  box-shadow: 0 0 0 4px rgba(52, 211, 153, 0.25);
  flex-shrink: 0;
}
.join-transcript-banner__x {
  border: 0;
  background: transparent;
  color: #a7f3d0;
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}
.join-session-layout {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(320px, 400px);
  grid-template-rows: minmax(0, 1fr);
  gap: 14px;
  min-height: 0;
  align-items: stretch;
  overflow: hidden;
}
.join-session-layout--chat-only {
  grid-template-columns: 1fr;
}
.join-session-layout--lobby {
  grid-template-columns: 1fr;
}
.join-session-layout--video-fs {
  grid-template-columns: 1fr;
  gap: 0;
}
.join-team-meeting-view--video-fs {
  padding: 0;
  background: #070a10;
}
.join-live-activity--fs-probe {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  opacity: 0 !important;
  pointer-events: none !important;
  overflow: hidden !important;
  clip: rect(0, 0, 0, 0);
  min-height: 0 !important;
  padding: 0 !important;
  border: 0 !important;
}
.join-dark-toggle {
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  padding: 5px 9px;
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
  color: #e8edf5;
  transition: background 0.15s;
}
.join-dark-toggle:hover { background: rgba(255, 255, 255, 0.14); }
.join-tools { position: relative; }
.join-tools__menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 20;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  min-width: 180px;
  padding: 6px;
}
.join-tools__item {
  display: block;
  width: 100%;
  text-align: left;
  border: none;
  background: none;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 600;
  color: #0f172a;
}
.join-tools__item:hover { background: #f1f5f9; }
.join-tools__divider { height: 1px; background: #e2e8f0; margin: 4px 0; }
.join-tools__item--warning { color: #b45309; }
.join-tools__item--warning:hover { background: #fef3c7; }
.join-tools__item--success { color: #15803d; }
.join-tools__item--success:hover { background: #dcfce7; }

/* Participants / co-host panel */
.join-participants-panel {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 100;
  width: 260px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
  overflow: hidden;
}
.join-participants-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px 8px;
  border-bottom: 1px solid #e2e8f0;
}
.join-participants-panel__title {
  font-size: 13px;
  font-weight: 800;
  color: #0f172a;
}
.join-participants-panel__close {
  border: none;
  background: transparent;
  font-size: 18px;
  cursor: pointer;
  color: #64748b;
  line-height: 1;
  padding: 0 2px;
}
.join-participants-panel__body {
  max-height: 260px;
  overflow-y: auto;
  padding: 6px 0;
}
.join-participants-panel__empty {
  font-size: 12px;
  color: #94a3b8;
  padding: 10px 14px;
}
.join-participants-panel__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px;
}
.join-participants-panel__row:hover {
  background: #f8fafc;
}
.join-participants-panel__name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.join-participants-panel__badge {
  font-size: 10px;
  font-weight: 800;
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #86efac;
  border-radius: 999px;
  padding: 2px 8px;
  white-space: nowrap;
}
.join-participants-panel__cohost-btn {
  border: 1px solid #e2e8f0;
  background: #fff;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 11px;
  font-weight: 700;
  color: #334155;
  cursor: pointer;
  white-space: nowrap;
}
.join-participants-panel__cohost-btn:hover {
  border-color: #22c55e;
  color: #166534;
  background: #f0fdf4;
}

.join-hand-chip {
  font-size: 0.78rem;
  font-weight: 700;
  background: #fef3c7;
  color: #92400e;
  border-radius: 999px;
  padding: 4px 8px;
}
.join-waiting-chip {
  font-size: 0.78rem;
  font-weight: 800;
  background: #dbeafe;
  color: #1d4ed8;
  border-radius: 999px;
  padding: 4px 10px;
  animation: join-waiting-pulse 1.6s ease-in-out infinite;
}
@keyframes join-waiting-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.35); }
  50% { box-shadow: 0 0 0 5px rgba(37, 99, 235, 0); }
}
.join-host-lobby {
  flex: 0 0 auto;
  position: sticky;
  top: 0;
  z-index: 6;
}
.join-session-layout:not(.join-session-layout--video-fs) .join-video:not(.join-video--lobby) .join-host-lobby {
  max-height: 35dvh;
  overflow-y: auto;
}
.join-video {
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
}
.join-video--lobby {
  position: relative;
  flex: 1;
  min-height: 66vh;
  border-radius: 16px;
  overflow: hidden;
  background: #0b1210;
}
.join-video__stage {
  position: relative;
  z-index: 3;
  flex: 1;
  /* Floor so a tall chat panel below can never squeeze the video area smaller
     than it needs to render its controls without wrapping/clipping them —
     .join-video scrolls (see below) instead of fighting for the same space. */
  min-height: clamp(420px, 46dvh, 560px);
}
.join-video__stage--pip {
  position: absolute;
  right: 14px;
  bottom: 14px;
  top: auto;
  width: min(300px, 32vw);
  max-width: calc(100% - 28px);
  max-height: min(480px, 65vh);
  height: auto;
  min-height: 0;
  border-radius: 14px;
  overflow: auto;
  z-index: 5;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
  border: 2px solid rgba(255, 255, 255, 0.4);
  display: flex;
  flex-direction: column;
}
.join-video__stage--pip :deep(.supervision-video-room),
.join-video__stage--pip :deep(.vsr) {
  flex: 0 0 auto;
  min-height: 0 !important;
  height: auto;
}
.join-video__stage--pip :deep(.vsr__viewport) {
  flex: 0 0 auto;
}
.join-video__stage--pip :deep(.vsr__stage),
.join-video__stage--pip :deep(.vsr__tile) {
  min-height: 0 !important;
  height: 100%;
}
.join-session-layout--video-fs .join-video {
  overflow: hidden;
}
.join-session-layout--video-focus .join-video :deep(.supervision-video-room) {
  flex: 1 1 0;
  min-height: 0;
}
.join-session-layout--video-focus .join-video :deep(.vsr) {
  flex: 1 1 0;
  min-height: 0;
}
.join-live-activity {
  border: 1px solid rgba(255, 255, 255, 0.10);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.04);
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  flex: 0 0 auto;
}
.join-live-activity--collapsed,
.join-session-layout--video-focus .join-live-activity {
  min-height: 0;
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  background: transparent;
}
.join-live-activity__title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 800;
  color: #0f172a;
}
.join-video--lobby .join-video__stage--pip :deep(.supervision-video-room),
.join-video--lobby .join-video__stage--pip :deep(.vsr) {
  flex: 0 0 auto;
  min-height: 0 !important;
  height: auto;
}
.join-video :deep(.supervision-video-room) {
  flex: 1 1 auto;
  min-height: min(42vh, 480px);
  display: flex;
  flex-direction: column;
}
.join-video :deep(.vsr) {
  flex: 1 1 auto;
  min-height: min(38vh, 420px);
  display: flex;
  flex-direction: column;
}
.join-video :deep(.vsr__stage:not(.vsr__stage--strip):not(.vsr__stage--focus-collapsed)) {
  flex: 1 1 0;
  min-height: 0 !important;
  height: auto !important;
}
.join-video--lobby :deep(.vsr__viewport) { aspect-ratio: 1; height: auto; min-height: 0; }
.join-video--lobby :deep(.vsr__stage:not(.vsr__stage--strip)) { flex: 1 1 auto; height: 100% !important; }
.join-video :deep(.vsr__controls) {
  position: relative;
  z-index: 30;
  flex-shrink: 0;
}
.join-video :deep(.vsr__tile video),
.join-video :deep(.vsr__tile .OT_root),
.join-video :deep(.vsr__tile .OT_publisher),
.join-video :deep(.vsr__tile .OT_subscriber),
.join-video :deep(.vsr__tile .OT_widget-container) {
  position: absolute !important;
  inset: 0 !important;
  width: 100% !important;
  height: 100% !important;
}
.join-video__stage--collapsed,
.join-video__stage--collapsed :deep(.supervision-video-room),
.join-video__stage--collapsed :deep(.vsr) {
  flex: 0 0 auto;
  min-height: 0;
  height: auto;
}
.join-video__stage--collapsed :deep(.vsr__stage--focus-collapsed) {
  flex: 0 0 104px;
  height: 104px !important;
}
.join-workspace {
  min-width: 0;
  max-height: calc(100vh - 48px);
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.04);
  box-shadow: none;
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow: hidden;
  color: #e8edf5;
}
.join-workspace__banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 12px 12px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(6, 95, 70, 0.28);
  border: 1px solid rgba(52, 211, 153, 0.45);
  color: #d1fae5;
  font-size: 0.82rem;
  line-height: 1.35;
}
.join-workspace__banner p {
  margin: 0;
  flex: 1;
}
.join-workspace__lock {
  flex-shrink: 0;
  line-height: 1.2;
}
.join-workspace__banner-x {
  border: 0;
  background: transparent;
  color: #a7f3d0;
  font-size: 1.1rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}
.join-workspace__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 12px 14px 16px;
  display: flex;
  flex-direction: column;
}
.join-workspace__body--stack {
  gap: 14px;
}
.join-stack-section {
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.03);
}
.join-stack-section--eval {
  background: #f8fafc;
  border-color: rgba(22, 101, 52, 0.25);
  color: #111827;
}
.join-eval-msg {
  font-size: 13px;
  color: #6b7280;
  padding: 8px 4px;
}
.join-eval-msg--error {
  color: #b91c1c;
}
.join-workspace :deep(.meeting-agenda-panel),
.join-workspace :deep(.mgap) {
  color: #e8edf5;
}
.join-workspace :deep(.muted) {
  color: #93a0b8;
}
.join-stack-section--chat {
  min-height: 280px;
  display: flex;
  flex-direction: column;
}
.join-stack-title {
  margin: 0 0 8px;
  font-size: 0.95rem;
  font-weight: 800;
  color: #0f172a;
}
.join-workspace__body :deep(.mlap),
.join-workspace__body :deep(.mlap__panel) {
  flex: 1;
  min-height: 220px;
}
.join-workspace__body :deep(.mgap__head h3),
.join-workspace__body :deep(.map__head h4),
.join-workspace__body :deep(.mnp__head h4),
.join-workspace__body :deep(.agenda-section-head h3) {
  color: #e2e8f0;
  font-size: 0.95rem;
}
.join-workspace__body :deep(.btn-secondary),
.join-workspace__body :deep(.agenda-section-head .btn) {
  border-color: #a7f3d0;
  color: #047857;
  background: #fff;
}
.join-workspace__body :deep(.agenda-status-select) {
  border-color: #6ee7b7;
  background: #ecfdf5;
  color: #047857;
  font-weight: 700;
  font-size: 0.72rem;
  border-radius: 999px;
  padding: 2px 8px;
}
.join-placeholder {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: #cbd5e1;
}
.join-employee-login {
  display: flex;
  justify-content: center;
}
.join-error {
  color: #fecaca;
  background: rgba(127, 29, 29, 0.35);
  border: 1px solid rgba(248, 113, 113, 0.4);
  border-radius: 10px;
  padding: 12px 14px;
}
.join-error-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 12px;
}
.muted { color: #94a3b8; }
.error-inline { color: #b91c1c; margin: 0; }
.join-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 80;
  padding: 16px;
}
.join-modal {
  background: #fff;
  color: #0f172a;
  border-radius: 14px;
  padding: 20px;
  max-width: 480px;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.join-modal h3 { margin: 0; font-size: 1.1rem; }
.join-modal p { margin: 0; line-height: 1.45; font-size: 0.95rem; color: #334155; }
.join-modal-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.join-add-attendee-list {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  max-height: 320px;
  overflow-y: auto;
  border-top: 1px solid #e2e8f0;
}
.join-add-attendee-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 0;
  border-bottom: 1px solid #f1f5f9;
  background: transparent;
  padding: 9px 4px;
  font-size: 0.9rem;
  color: #0f172a;
  cursor: pointer;
  text-align: left;
}
.join-add-attendee-item:hover:not(:disabled) { background: #f8fafc; }
.join-add-attendee-item:disabled { cursor: default; }
.join-add-attendee-add {
  color: #1d4ed8;
  font-weight: 700;
  font-size: 0.82rem;
}
.join-add-attendee-added {
  color: #15803d;
  font-weight: 700;
  font-size: 0.82rem;
}
@media (max-width: 900px) {
  .join-video--lobby { min-height: 0; overflow: auto; }
  .join-video--lobby :deep(.swr) { position: relative; inset: auto; flex: 0 0 auto; }
  .join-video--lobby :deep(.swr__overlay) { position: relative; inset: auto; padding: 18px; max-width: none; }
  .join-session-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .join-session-layout:not(.join-session-layout--video-fs):not(.join-session-layout--lobby) {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
  .join-session-layout:not(.join-session-layout--video-fs):not(.join-session-layout--interview) .join-video:not(.join-video--lobby) {
    flex: 0 0 auto;
    height: auto;
    overflow: visible;
  }
  .join-workspace {
    flex: 0 0 auto;
    max-height: none;
  }
  .join-video__stage--pip {
    position: relative;
    inset: auto;
    flex: 0 0 auto;
    width: min(320px, calc(100% - 28px));
    margin: 14px auto;
    max-height: none;
    overflow: visible;
  }
}

/* Global dark mode — override light-colored modal and add-attendee surfaces */
[data-theme="dark"] .join-modal {
  background: #1e2430;
  color: #e2e8f0;
  border: 1px solid rgba(255,255,255,0.12);
}
[data-theme="dark"] .join-modal p { color: #94a3b8; }
[data-theme="dark"] .join-tools__menu {
  background: #1e2430;
  border-color: rgba(255,255,255,0.12);
}
[data-theme="dark"] .join-tools__item {
  color: #e2e8f0;
}
[data-theme="dark"] .join-tools__item:hover { background: rgba(255,255,255,0.08); }
[data-theme="dark"] .join-add-attendee-item {
  color: #e2e8f0;
  border-bottom-color: rgba(255,255,255,0.08);
}
[data-theme="dark"] .join-add-attendee-item:hover:not(:disabled) {
  background: rgba(255,255,255,0.06);
}
[data-theme="dark"] .join-add-attendee-list {
  border-top-color: rgba(255,255,255,0.12);
}

/* Language toggle row — sits at the bottom of the workspace panel */
.join-lang-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px 10px;
  border-top: 1px solid rgba(255,255,255,0.08);
  flex-shrink: 0;
}
.join-lang-label {
  font-size: 12px;
  color: #94a3b8;
  margin-right: 2px;
}
.join-lang-btn {
  background: transparent;
  border: 1px solid rgba(148,163,184,0.3);
  border-radius: 4px;
  color: #94a3b8;
  font-size: 12px;
  padding: 3px 10px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.join-lang-btn:hover { background: rgba(255,255,255,0.06); color: #e2e8f0; }
.join-lang-btn.active {
  background: rgba(59,130,246,0.18);
  border-color: #3b82f6;
  color: #93c5fd;
}
</style>

<style scoped>
.join-session-layout--interview { grid-template-columns: minmax(230px, 290px) minmax(0, 1fr) minmax(330px, 410px); }
.join-session-layout--interview .join-workspace { background: #172332; }
.join-team-meeting-view--interview { overflow: clip; }
.join-team-meeting-view--interview .join-header { position: relative; }
.join-team-meeting-view--interview .join-header > .interview-leave {
  position: absolute; top: 50%; right: 0; transform: translateY(-50%);
}
.interview-jumps { display: none; }
.join-session-layout--interview .join-video__stage:not(.join-video__stage--collapsed) {
  display: flex; flex-direction: column; flex: 1 0 auto; min-height: 0;
}
.join-session-layout--interview .join-video__stage > :deep(.supervision-video-room),
.join-session-layout--interview .join-video__stage :deep(.vsr:not(.vsr--mini-window):not(.vsr--fullscreen)) {
  height: auto; flex: 1 0 auto; min-height: 0;
}
.join-session-layout--interview .join-video__stage:not(.join-video__stage--collapsed) :deep(.vsr__viewport) { flex: 1 0 auto; }
.join-session-layout--interview .join-video__stage :deep(.vsr__stage:not(.vsr__stage--strip):not(.vsr__stage--focus-collapsed)) {
  flex: 1 0 clamp(300px, 42dvh, 580px);
}
.join-session-layout--interview .join-video > :deep(.interview-shared-chat) {
  position: static; flex: 0 0 clamp(160px, 23dvh, 220px); height: clamp(160px, 23dvh, 220px);
}
.interview-question-preview { padding: 10px; background: #172332; }
.interview-question-preview > p { margin: 0 0 8px; color: #cbbdff; font-size: .8rem; }
.join-session-layout--interview .join-workspace__body > * { flex-shrink: 0; }
.join-interview-support summary { cursor: pointer; padding: 4px 0; font-weight: 600; }
.join-interview-support[open] summary { margin-bottom: 12px; }
.interview-candidate-brief { min-width: 0; overflow: auto; border-radius: 12px; }
@media (max-width: 1250px) {
  .interview-jumps { display: flex; flex-wrap: wrap; gap: 6px; }
  .interview-jumps button { padding: 6px 12px; border: 1px solid #708e83; border-radius: 8px; background: #183c32; color: white; font: inherit; cursor: pointer; }
}
@media (min-width: 901px) and (max-width: 1250px) {
  .join-session-layout--interview { grid-template-columns: minmax(0, 1fr) minmax(330px, 390px); grid-template-rows: minmax(500px, 1fr) auto; overflow: auto; }
  .interview-candidate-brief { grid-column: 1; grid-row: 2; max-height: 340px; }
  .join-session-layout--interview .join-workspace { grid-column: 2; grid-row: 1 / 3; }
}
@media (max-width: 900px) {
  .join-session-layout--interview { display: flex; flex-direction: column; overflow: auto; }
  .join-session-layout--interview .join-video { order: 0; min-height: 0; height: auto; flex: 0 0 auto; overflow: visible; }
  .join-session-layout--interview .join-host-lobby { position: static; }
  .interview-candidate-brief { order: 2; flex: 0 0 auto; overflow: visible; }
  .join-session-layout--interview .join-workspace { order: 1; max-height: none; flex: 0 0 auto; overflow: visible; }
  .join-session-layout--interview .join-workspace__body { overflow: visible; }
}
</style>
