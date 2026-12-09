<template>
  <Teleport to="body" :disabled="!mini && !videoFullscreen">
  <div
    v-bind="$attrs"
    class="vsr"
    :style="mini ? miniPosition : undefined"
    :class="{
      'vsr--mini-window': mini,
      'vsr--tile-focus': allowTileFocus,
      'vsr--compact': compact,
      'vsr--strip': layout === 'strip',
      'vsr--hide-controls': hideControls && !videoFullscreen && !mini,
      'vsr--fullscreen': videoFullscreen,
      'vsr--lobby': lobbyMode,
      'vsr--preserve-aspect': preserveVideoAspect,
      [`vsr--focus-${tileFocus}`]: !!tileFocus,
      [`vsr--tile-size-${tileSizePreset}`]: true
    }"
  >
    <slot name="branding" />
    <div v-if="mini" class="vsr__mini-header" @pointerdown="startMiniDrag">
      <span>Meeting in progress</span>
      <button type="button" class="vsr__ctrl" @click="meetingViewport.restore">Return to meeting</button>
      <button v-if="!hideLeaveControl" type="button" class="vsr__ctrl vsr__ctrl--danger" @click="requestLeave">Leave</button>
    </div>
    <p v-if="mini && meetingViewport.transcriptionStatus?.value" class="vsr__mini-notice" role="status">{{ meetingViewport.transcriptionStatus.value }}</p>
    <div v-if="errorMessage" class="vsr__error" role="alert">
      <p class="vsr__error-title">{{ errorMessage }}</p>
      <ul v-if="diagnosticHints.length" class="vsr__hints">
        <li v-for="(hint, i) in diagnosticHints" :key="i">{{ hint }}</li>
      </ul>
      <div class="vsr__error-actions">
        <button type="button" class="vsr__btn vsr__btn--primary" :disabled="renewing" @click="retryConnect">Retry</button>
        <button
          v-if="canRecreateRoom"
          type="button"
          class="vsr__btn"
          @click="retryWithNewRoom"
        >
          Reset video room
        </button>
      </div>
    </div>

    <div v-if="!errorMessage && connecting" class="vsr__connecting" role="status" aria-live="polite">
      <div class="vsr__pulse" aria-hidden="true" />
      <p>Connecting to your session…</p><p v-if="renewCredentials">If your browser asks, allow microphone and camera access. You can keep using the shared lesson while media reconnects.</p>
      <button type="button" class="vsr__btn vsr__btn--ghost" @click="disconnect">Cancel</button>
    </div>

    <!--
      Keep media targets mounted while connecting. Vonage can deliver remote streams before
      session.connect()/publisher setup finishes; unmounting these nodes during that window
      made subscriptions lose their target and left each participant seeing only themselves.
    -->
    <section v-if="aloneTimedOut" class="vsr__alone-ended" role="status">
      <h2>You left the video room</h2>
      <p>No one else joined while you were waiting. Your camera, microphone, and video connection have stopped.</p>
      <p>The meeting is still open. You can rejoin when someone is ready.</p>
      <button type="button" class="vsr__btn" @click="renewCredentials ? retryConnect() : emit('request-rejoin')">Rejoin meeting</button>
    </section>
    <div v-if="aloneWait.phase === 'prompt'" class="vsr__alone-prompt" role="alertdialog" aria-labelledby="alone-wait-title" aria-describedby="alone-wait-body">
      <h2 id="alone-wait-title">Waiting for someone?</h2>
      <p id="alone-wait-body">You’re the only person here. Video will disconnect in {{ aloneWait.secondsRemaining }} seconds to avoid an unattended call.</p>
      <p>You can wait up to 10 minutes alone, then rejoin when ready.</p>
      <button v-if="aloneWait.canExtend" type="button" class="vsr__btn" @click="extendAloneWait">Keep waiting</button>
      <button v-if="!hideLeaveControl" type="button" class="vsr__btn" @click="leaveAloneRoom">Leave meeting now</button>
    </div>
    <p v-else-if="aloneWait.phase === 'waiting'" class="vsr__alone-waiting" role="status">Waiting for someone to join · 1 person here</p>
    <template v-if="!errorMessage && !aloneTimedOut">
      <div class="vsr__viewport" :class="{ 'vsr__viewport--split': useSplitCamOffLayout }">
        <div
          ref="stageEl"
          class="vsr__stage"
          :style="stageGridStyle"
          :class="{
            'vsr__stage--strip': layout === 'strip',
            'vsr__stage--side-left': sideThumbnails && thumbnailSide === 'left',
            'vsr__stage--side-right': sideThumbnails && thumbnailSide === 'right',
            'vsr__stage--solo': isSoloStage && !screenFocused,
            'vsr__stage--duo': isDuoStage && !screenFocused,
            'vsr__stage--grid': isGridStage && !screenFocused,
            'vsr__stage--screen': screenFocused,
            'vsr__stage--focus-local': tileFocus === 'local' && !screenFocused,
            'vsr__stage--focus-remote': (tileFocus === 'remote' || tileFocus === 'speaker') && !screenFocused,
            'vsr__stage--focus-speaker': tileFocus === 'speaker' && !screenFocused,
            'vsr__stage--focus-collapsed': tileFocus === 'collapsed' && !screenFocused,
            [`vsr__stage--count-${Math.min(stageVideoCount, 6)}`]: layout !== 'strip' && !screenFocused && stageVideoCount > 0
          }"
        >
          <div
            v-show="screenFocused"
            class="vsr__tile vsr__tile--screen"
          >
            <div ref="screenEl" class="vsr__media" /><div v-if="screenFocused&&$slots['screen-overlay']" class="vsr__screen-overlay"><slot name="screen-overlay"/></div>
            <span class="vsr__label">{{ screenShareLabel || 'Screen share' }}</span>
          </div>

          <div
            v-for="r in remotes"
            v-show="!useSplitCamOffLayout || r.hasVideo"
            :key="r.streamId"
            class="vsr__tile vsr__tile--remote"
            :class="{
              'vsr__tile--cam-off': !useSplitCamOffLayout && !r.hasVideo,
              'vsr__tile--muted': !r.hasAudio,
              'vsr__tile--hand': handRaisedForConnection(r.connectionId),
              'vsr__tile--pip': screenFocused || tileFocus === 'local' || (tileFocus === 'remote' && r.streamId !== focusedRemoteStreamId) || (tileFocus === 'speaker' && r.streamId !== featuredSpeakerStreamId),
              'vsr__tile--featured': (
                (tileFocus === 'remote' && r.streamId === focusedRemoteStreamId)
                || (tileFocus === 'speaker' && r.streamId === featuredSpeakerStreamId)
              ),
              'vsr__tile--mini': tileFocus === 'collapsed' && !screenFocused,
              'vsr__tile--speaking': isParticipantSpeaking({ key: r.streamId }),
              'vsr__tile--paged-hidden': !screenFocused && tileFocus === 'equal' && tileHiddenByPage('remote', r.streamId)
            }"
            :style="tileStageStyle('remote', r.streamId)"
            @click="onTileActivate('remote', r.streamId)"
          >
            <div
              class="vsr__media"
              :ref="(el) => setRemoteMediaEl(r.streamId, el)"
            />
            <button v-if="allowTileFocus" type="button" class="vsr__tile-select"
              :aria-label="`Enlarge ${r.name}'s video`"
              :aria-pressed="!screenFocused && tileFocus === 'remote' && focusedRemoteStreamId === r.streamId"
              @click.stop="onTileActivate('remote', r.streamId)" />
            <span v-if="r.videoIssue" class="vsr__connection-issue" role="status">{{ r.videoIssue }}</span>
            <div v-if="!useSplitCamOffLayout && !r.hasVideo" class="vsr__avatar" aria-hidden="true">
              <img v-if="r.profilePhotoUrl" :src="r.profilePhotoUrl" alt="" class="vsr__avatar-img" />
              <span v-else class="vsr__avatar-initials">{{ initialsFromLabel(r.name) }}</span>
            </div>
            <span v-if="!r.hasAudio" class="vsr__mic-badge" title="Microphone off" aria-label="Microphone off">
              <svg class="vsr__mic-badge-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3z" stroke="currentColor" stroke-width="2"/>
                <path d="M19 11a7 7 0 0 1-14 0M12 18v3M4 4l16 16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              </svg>
            </span>
            <span v-if="handRaisedForConnection(r.connectionId)" class="vsr__hand-badge" title="Hand raised" aria-label="Hand raised">✋</span>
            <span class="vsr__label" :class="{ 'vsr__label--with-status': !r.hasAudio }">
              <span class="vsr__label-name">{{ r.name }}</span>
              <span v-if="!r.hasAudio" class="vsr__label-status vsr__label-status--muted">Muted</span>
            </span>
            <span v-if="!r.hasAudio" class="vsr__muted-pill" aria-label="Muted">Muted</span>
            <button
              v-else-if="canMuteOthers && r.connectionId"
              type="button"
              class="vsr__mute-other"
              title="Mute this participant"
              @click.stop="forceMuteRemote(r)"
            >
              Mute
            </button>
            <button
              v-if="canGrantScreenShare && r.connectionId && !shareGrantedFor(r.connectionId)"
              type="button"
              class="vsr__share-grant"
              title="Screen sharing is limited to the host and presenter in this session — let this participant share their screen too"
              @click.stop="grantScreenShare(r, true)"
            >
              Allow sharing
            </button>
            <button
              v-else-if="canGrantScreenShare && r.connectionId && shareGrantedFor(r.connectionId)"
              type="button"
              class="vsr__share-grant vsr__share-grant--on"
              title="Take back this participant's screen-share permission"
              @click.stop="grantScreenShare(r, false)"
            >
              Revoke sharing
            </button>
          </div>

          <div
            v-if="showStageEmpty"
            class="vsr__tile vsr__tile--remote vsr__tile--empty"
          >
            <span class="vsr__waiting" role="status">{{ stageEmptyMessage }}</span>
          </div>

          <div
            v-show="showLocalOnStage"
            class="vsr__tile vsr__tile--local"
            :class="{
              'vsr__tile--muted': !publishAudio,
              'vsr__tile--cam-off': !publishVideo && !useSplitCamOffLayout,
              'vsr__tile--hand': localHandRaised,
              'vsr__tile--solo': isSoloStage && !screenFocused && tileFocus === 'equal',
              'vsr__tile--duo': isDuoStage && !screenFocused && tileFocus === 'equal',
              'vsr__tile--grid-local': isGridStage && !screenFocused && tileFocus === 'equal',
              'vsr__tile--pip': screenFocused || (tileFocus === 'remote' && !!focusedRemoteStreamId) || (tileFocus === 'speaker' && !!featuredSpeakerStreamId),
              'vsr__tile--featured': tileFocus === 'local' || (tileFocus === 'remote' && !focusedRemoteStreamId) || (tileFocus === 'speaker' && !featuredSpeakerStreamId),
              'vsr__tile--mini': tileFocus === 'collapsed' && !screenFocused,
              'vsr__tile--speaking': isParticipantSpeaking({ key: 'local' }),
              'vsr__tile--paged-hidden': !screenFocused && tileFocus === 'equal' && tileHiddenByPage('local', 'local')
            }"
            :style="tileStageStyle('local', 'local')"
            @click="onTileActivate('local')"
          >
            <div ref="localMediaStageEl" class="vsr__media" />
            <button v-if="allowTileFocus" type="button" class="vsr__tile-select"
              aria-label="Enlarge your video" :aria-pressed="!screenFocused && tileFocus === 'local'"
              @click.stop="onTileActivate('local')" />
            <span v-if="lobbyMode" class="vsr__lobby-preview-label">Your preview</span>
            <div v-if="!publishVideo && !useSplitCamOffLayout" class="vsr__avatar" aria-hidden="true">
              <img v-if="localProfilePhotoUrl" :src="localProfilePhotoUrl" alt="" class="vsr__avatar-img" />
              <span v-else class="vsr__avatar-initials">{{ localInitials }}</span>
            </div>
            <span v-if="!publishAudio" class="vsr__mic-badge" title="Microphone off" aria-label="Microphone off">
              <svg class="vsr__mic-badge-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3z" stroke="currentColor" stroke-width="2"/>
                <path d="M19 11a7 7 0 0 1-14 0M12 18v3M4 4l16 16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              </svg>
            </span>
            <span v-if="localHandRaised" class="vsr__hand-badge" title="Hand raised" aria-label="Hand raised">✋</span>
            <span class="vsr__label" :class="{ 'vsr__label--with-status': !publishAudio }">
              <span class="vsr__label-name">{{ localName || 'You' }}</span>
              <span v-if="!publishAudio" class="vsr__label-status vsr__label-status--muted">Muted</span>
            </span>
            <button
              v-if="allowTileFocus"
              type="button"
              class="vsr__focus-btn"
              :title="tileFocus === 'local' ? 'Shrink video' : 'Enlarge video'"
              @click.stop="onTileActivate('local')"
            >
              {{ tileFocus === 'local' ? 'Shrink' : 'Expand' }}
            </button>
          </div>

          <div class="vsr__reactions" aria-live="polite">
            <div
              v-for="rx in floatingReactions"
              :key="rx.id"
              class="vsr__float-rx"
              :style="{ left: rx.left, top: rx.top, animationDuration: rx.duration }"
            >
              <span class="vsr__float-rx-emoji">{{ rx.emoji }}</span>
              <span class="vsr__float-rx-name">{{ rx.displayName }}</span>
            </div>
          </div>
        </div>

        <div v-if="isGridStage && !compact" class="vsr__grid-toolbar">
          <div class="vsr__tile-size-group" role="group" aria-label="Video tile size">
            <button type="button" class="vsr__tile-size-btn" :class="{ on: tileSizePreset === 's' }" title="Smaller tiles" @click="setTileSize('s')">S</button>
            <button type="button" class="vsr__tile-size-btn" :class="{ on: tileSizePreset === 'm' }" title="Medium tiles" @click="setTileSize('m')">M</button>
            <button type="button" class="vsr__tile-size-btn" :class="{ on: tileSizePreset === 'l' }" title="Larger tiles" @click="setTileSize('l')">L</button>
          </div>
          <button
            v-if="hiddenStageTileCount > 0"
            type="button"
            class="vsr__show-more-btn"
            @click="showMoreStageTiles"
          >
            Show {{ Math.min(hiddenStageTileCount, STAGE_TILE_PAGE_SIZE) }} more
          </button>
        </div>

        <aside
          v-if="camOffPanelEntries.length"
          class="vsr__cam-off-panel"
          aria-label="Camera off participants"
        >
          <div class="vsr__cam-off-panel-inner">
            <div
              v-for="entry in camOffPanelEntries"
              :key="entry.key"
              class="vsr__cam-off-chip"
              :class="{
                'vsr__cam-off-chip--speaking': isParticipantSpeaking(entry),
                'vsr__cam-off-chip--muted': !entry.hasAudio,
                'vsr__cam-off-chip--local': entry.kind === 'local'
              }"
            >
              <div class="vsr__cam-off-avatar" aria-hidden="true">
                <img v-if="entry.profilePhotoUrl" :src="entry.profilePhotoUrl" alt="" class="vsr__cam-off-avatar-img" />
                <span v-else class="vsr__cam-off-avatar-initials">{{ initialsFromLabel(entry.displayName) }}</span>
              </div>
              <div class="vsr__cam-off-meta">
                <span class="vsr__cam-off-name">{{ entry.displayName }}</span>
                <span v-if="!entry.hasAudio" class="vsr__cam-off-muted">Muted</span>
                <span v-else-if="isParticipantSpeaking(entry)" class="vsr__cam-off-speaking">Speaking</span>
              </div>
              <span v-if="!entry.hasAudio" class="vsr__cam-off-mic-off" title="Microphone off" aria-label="Microphone off">
                <svg class="vsr__mic-badge-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3z" stroke="currentColor" stroke-width="2"/>
                  <path d="M19 11a7 7 0 0 1-14 0M12 18v3M4 4l16 16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                </svg>
              </span>
              <span v-if="entry.kind === 'remote' && handRaisedForConnection(entry.connectionId)" class="vsr__cam-off-hand">✋</span>
              <span v-if="!entry.hasAudio" class="vsr__muted-pill vsr__muted-pill--chip" aria-label="Muted">Muted</span>
              <button
                v-else-if="entry.kind === 'remote' && canMuteOthers && entry.connectionId"
                type="button"
                class="vsr__cam-off-mute"
                title="Mute this participant"
                @click.stop="forceMuteRemote(entry.remote)"
              >
                Mute
              </button>
              <button
                v-if="entry.kind === 'remote' && canGrantScreenShare && entry.connectionId && !shareGrantedFor(entry.connectionId)"
                type="button"
                class="vsr__share-grant"
                title="Screen sharing is limited to the host and presenter in this session — let this participant share their screen too"
                @click.stop="grantScreenShare(entry.remote || entry, true)"
              >
                Allow sharing
              </button>
              <button
                v-else-if="entry.kind === 'remote' && canGrantScreenShare && entry.connectionId && shareGrantedFor(entry.connectionId)"
                type="button"
                class="vsr__share-grant vsr__share-grant--on"
                title="Take back this participant's screen-share permission"
                @click.stop="grantScreenShare(entry.remote || entry, false)"
              >
                Revoke sharing
              </button>
            </div>
          </div>
        </aside>

        <div ref="localPublisherHostEl" class="vsr__publisher-host vsr__sr-only" aria-hidden="true" />
      </div>

      <div
        v-if="automuteNoticeVisible && canSelfUnmute && !(interviewRoom && focusCandidate)"
        class="vsr__automute-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="vsr-automute-title"
      >
        <div class="vsr__automute-card">
          <h3 id="vsr-automute-title">You have been automuted</h3>
          <p>Please unmute to speak when you are ready.</p>
          <div class="vsr__automute-actions">
            <button type="button" class="vsr__ctrl vsr__ctrl--primary" @click="dismissAutomuteAndUnmute">Unmute</button>
            <button type="button" class="vsr__ctrl" @click="dismissAutomuteNotice">Stay muted</button>
          </div>
        </div>
      </div>
      <div v-else-if="!publishAudio" class="vsr__muted-banner" role="status" aria-live="polite">
        <span class="vsr__muted-banner-icon" aria-hidden="true">
          <svg class="vsr__mic-badge-icon" viewBox="0 0 24 24" fill="none">
            <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3z" stroke="currentColor" stroke-width="2"/>
            <path d="M19 11a7 7 0 0 1-14 0M12 18v3M4 4l16 16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="vsr__muted-banner-text">{{ lobbyMode ? 'Microphone off — test it or join muted' : (micLockedByHost ? 'Microphone locked by host' : forceMutedByHost ? 'Muted by host — click to unmute' : 'You are muted — others cannot hear you') }}</span>
      </div>
      <div v-if="micActionHint" class="vsr__mic-hint" role="alert">{{ micActionHint }}</div>
      <div v-if="connectionNotice" class="vsr__connection-hint" role="status" aria-live="polite">
        {{ connectionNotice }}
      </div>

      <div v-if="audioProblem" class="vsr__audio-problem" role="alert">
        {{ audioProblem }}
        <button v-if="renewCredentials" type="button" class="vsr__ctrl" :disabled="renewing" @click="retryConnect">Rejoin audio and video</button>
        <button type="button" v-if="!interviewMicUnavailable" class="vsr__ctrl" :disabled="audioDeviceBusy || !sessionReady || micLockedByHost" @click="changeMicrophone(selectedMicrophoneId)">Reconnect microphone</button>
        <button type="button" v-if="!interviewMicUnavailable" class="vsr__ctrl" :disabled="audioDeviceBusy || !sessionReady || micLockedByHost" @click="useBasicMicrophoneAudio">Use basic microphone audio</button>
      </div>
      <div v-if="blockedAudioCount || playbackError || audioResumeNeeded" class="vsr__audio-problem" role="alert">
        {{ playbackError || (audioResumeNeeded ? 'Back from another app? Tap to resume meeting sound if it is paused.' : 'Your browser has paused meeting sound.') }}
        <button type="button" class="vsr__ctrl" :disabled="playbackBusy" @click="enableMeetingAudio">{{ audioResumeNeeded ? 'Resume meeting sound' : 'Enable meeting sound' }}</button>
      </div>
      <details v-if="!hideControls && !lobbyMode && !interviewMicUnavailable" class="vsr__audio-settings" @toggle="refreshMicrophones">
        <summary>Audio settings</summary>
        <label>Microphone
          <select aria-label="Microphone input" :value="selectedMicrophoneId" :disabled="audioDeviceBusy || !sessionReady || micLockedByHost" @change="changeMicrophone($event.target.value)">
            <option value="default">System default microphone</option>
            <option v-for="device in microphoneDevices" :key="device.deviceId" :value="device.deviceId">{{ device.label || 'Microphone' }}</option>
          </select>
        </label>
        <label>Input level <meter aria-label="Microphone input level" min="0" max="1" :value="localMicLevel" /></label>
        <p>Speak and check that the level moves. If it stays flat, check your headset mute switch or choose another microphone.</p>
        <label>
          <input type="checkbox" :checked="automaticMicLevel" :disabled="audioProcessingBusy || audioDeviceBusy || !sessionReady" @change="changeAutomaticMicLevel($event.target.checked)" />
          Balance my microphone volume automatically
        </label>
        <p>Keep this on for speech. Turn it off if it raises background noise.</p>
        <p v-if="basicMicrophoneAudio" role="status">Basic microphone audio is on. Speak and check the input level.</p>
        <button v-else type="button" class="vsr__ctrl" :disabled="audioDeviceBusy || !sessionReady || micLockedByHost" @click="useBasicMicrophoneAudio">Use basic microphone audio</button>
        <p>If your voice cuts out, try basic microphone audio or choose another input. Speak and check the input level after reconnecting.</p>
        <button type="button" class="vsr__ctrl" :disabled="audioDeviceBusy || !sessionReady || micLockedByHost" @click="changeMicrophone(selectedMicrophoneId)">{{ audioDeviceBusy ? 'Reconnecting…' : 'Reconnect microphone' }}</button>
        <p>If you cannot hear other participants, enable meeting sound and check your computer’s speaker or headphone output.</p>
        <button type="button" class="vsr__ctrl" :disabled="playbackBusy || !sessionReady" @click="enableMeetingAudio">Enable meeting sound</button>
        <div v-if="remotes.length" class="vsr__listening-volumes">
          <strong>Participant volume</strong>
          <p>Adjust what you hear. This does not change anyone’s microphone or what others hear.</p>
          <label v-for="remote in remotes" :key="remote.streamId">
            <span>{{ cleanPersonName(remote.name) }}</span>
            <input type="range" min="0" max="100" step="5" :aria-label="`Listening volume for ${cleanPersonName(remote.name)}`" :value="remoteListeningVolume(remote)" @input="changeListeningVolume(remote, $event.target.value)" />
            <output>{{ remoteListeningVolume(remote) }}%</output>
          </label>
        </div>
      </details>
      <Teleport defer :to="controlsTarget || 'body'" :disabled="!controlsTarget || videoFullscreen || mini">
      <div v-if="!hideControls || videoFullscreen || mini" class="vsr__controls" role="toolbar" aria-label="Session media controls">
        <button v-if="meetingViewport?.canMinimize.value && sessionReady && !lobbyMode && !mini" type="button"
          class="vsr__ctrl vsr__mini-button" title="Keep this meeting open while you use the app" @click="minimizeMeeting">Mini</button>
        <button
          v-if="canSelfUnmute || publishAudio"
          type="button"
          class="vsr__ctrl vsr__ctrl--mic"
          :class="{ 'vsr__ctrl--danger': !publishAudio, 'vsr__ctrl--mic-muted': !publishAudio }"
          :aria-pressed="!publishAudio"
          :title="lobbyMode ? lobbyMicButtonTitle : (publishAudio ? 'Mute microphone' : (micLockedByHost ? 'Microphone locked by host' : 'Unmute microphone'))"
          @click.stop.prevent="toggleMic"
        >
          <span class="vsr__ctrl-mic-row">
            <span>{{ lobbyMode ? lobbyMicButtonLabel : (publishAudio ? 'Mute' : (micLockedByHost ? 'Locked' : 'Unmute')) }}</span>
            <span
              v-if="publishAudio"
              class="vsr__mic-meter"
              :class="{ 'vsr__mic-meter--active': localMicLevel > 0.04 }"
              aria-hidden="true"
            >
              <span
                v-for="bar in 5"
                :key="bar"
                class="vsr__mic-bar"
                :style="{ transform: `scaleY(${micBarScale(bar)})` }"
              />
            </span>
          </span>
        </button>
        <span
          v-else
          class="vsr__ctrl vsr__ctrl--mic-muted vsr__ctrl--static"
          title="Muted by host"
          aria-label="Muted by host"
        >Muted</span>
        <button
          type="button"
          class="vsr__ctrl"
          :class="{ 'vsr__ctrl--danger': !publishVideo }"
          :aria-pressed="!publishVideo"
          :disabled="interviewCameraUnavailable || (trainingPolicy && !trainingPolicy.proctor && !trainingPolicy.videoAllowed)"
          :title="interviewCameraUnavailable ? 'Check camera access and rejoin the interview' : (publishVideo ? 'Turn camera off' : 'Turn camera on')"
          @click.stop.prevent="toggleCamera"
        >
          {{ interviewCameraUnavailable ? 'Camera unavailable' : (publishVideo ? 'Camera' : 'Cam off') }}
        </button>
        <button
          v-if="!lobbyMode && (effectiveCanShareScreen || sharingScreen)"
          type="button"
          class="vsr__ctrl"
          :aria-pressed="hideSelfView"
          title="Hide self-view without turning off camera"
          @click="hideSelfView = !hideSelfView"
        >
          {{ hideSelfView ? 'Show me' : 'Hide me' }}
        </button>
        <button
          v-if="!lobbyMode"
          type="button"
          class="vsr__ctrl"
          :aria-pressed="sharingScreen"
          :disabled="screenShareStarting || !sessionReady || (!effectiveCanShareScreen && !sharingScreen)"
          :title="screenShareButtonTitle"
          @click="toggleScreenShare"
        >
          {{ screenShareStarting ? 'Starting share…' : sharingScreen ? 'Stop share' : 'Share screen' }}
        </button>
        <span
          v-if="voiceIsolationStatus"
          class="vsr__voice-iso"
          :class="{
            'vsr__voice-iso--on': voiceIsolationStatus === 'device' || voiceIsolationStatus === 'on' || voiceIsolationStatus === 'processing' || voiceIsolationStatus === 'browser',
            'vsr__voice-iso--off': voiceIsolationStatus === 'unavailable' || voiceIsolationStatus === 'unsupported'
          }"
          :title="voiceIsolationTitle"
        >
          {{ voiceIsolationLabel }}
        </span>
        <button
          type="button"
          class="vsr__ctrl"
          :class="{ 'vsr__ctrl--active': localHandRaised }"
          :aria-pressed="localHandRaised"
          title="Raise hand"
          @click="toggleRaiseHand"
        >
          {{ localHandRaised ? 'Hand up' : 'Raise hand' }}
        </button>
        <div class="vsr__react-group" title="Send a reaction">
          <button
            v-for="rx in reactionEmojis"
            :key="rx"
            type="button"
            class="vsr__react-btn"
            @click="sendReaction(rx)"
          >{{ rx }}</button>
        </div>
        <button v-if="focusCandidate && allowTileFocus && !lobbyMode" type="button" class="vsr__ctrl"
          :aria-pressed="tileFocus === 'remote' && !selectedRemoteStreamId && !screenFocused"
          @click="focusApplicant">Focus applicant</button>
        <div v-if="allowTileFocus || showLayoutControls || videoFullscreen" class="vsr__layout-wrap">
          <button
            ref="layoutMenuButton"
            type="button"
            class="vsr__ctrl"
            :class="{ 'vsr__ctrl--active': layoutMenuOpen || videoFullscreen }"
            title="Video layout"
            aria-haspopup="menu"
            :aria-expanded="layoutMenuOpen"
            @click="toggleLayoutMenu"
          >
            Layout
          </button>
          <div
            v-if="layoutMenuOpen"
            ref="layoutMenuEl"
            class="vsr__layout-menu"
            :class="{ 'vsr__layout-menu--up': layoutMenuOpensUp }"
            :style="layoutMenuStyle"
            role="menu"
          >
            <button
              v-for="opt in layoutMenuOptions"
              :key="opt.id"
              type="button"
              class="vsr__layout-item"
              :class="{ on: isLayoutOptionActive(opt) }"
              role="menuitem"
              @click="applyLayoutOption(opt)"
            >
              <span>{{ opt.label }}</span>
              <span v-if="isLayoutOptionActive(opt)" class="vsr__layout-check" aria-hidden="true">✓</span>
            </button>
          </div>
        </div>
        <slot name="extra-controls" />
      </div>
      </Teleport>
      <div v-if="videoFullscreen" class="vsr__fs-chrome">
        <button type="button" class="vsr__fs-exit" @click="setVideoFullscreen(false)">
          Exit full screen
        </button>
        <button v-if="!hideLeaveControl" type="button" class="vsr__fs-exit vsr__fs-leave" @click="requestLeave">
          Leave meeting
        </button>
        <span v-if="raisedHandsNotice" class="vsr__fs-hand" role="status">✋ {{ raisedHandsNotice }}</span>
        <button
          v-if="activityNotice"
          type="button"
          class="vsr__fs-notice"
          @click="onActivityNoticeClick"
        >
          {{ activityNotice }}
          <span class="vsr__fs-notice-hint">Tap to exit &amp; read</span>
        </button>
      </div>
    </template>
  </div>
  </Teleport>
</template>

<script setup>
import {createVideoConnectAttempt} from './videoConnectAttempt';
import { openInterviewMicrophone } from './interviewMicrophone';
let connectAttempt = null;
const pendingConnectPublishers = new Set();
const pendingInterviewMicrophones = new Set();
let interviewMicrophone = null;
const INTERVIEW_MIC_REJOIN_HINT = 'Allow microphone access in your browser, then leave and rejoin the interview.';

import { createMeetingWaitPolicy, participantIdentity } from './meetingWaitPolicy';
import { startLiveMeetingPresence } from '../../utils/liveMeetingPresence';
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, inject, shallowReactive } from 'vue';
import { meetingViewportKey } from '../../utils/meetingMiniMode';
import { updateRemoteVideoState } from './remoteVideoState.js';
import { mediaElement, tileGrid, createSpeakerTracker } from './meetingPresentation.js';
import { nativeAudioConstraints, enhancePublishedAudioTrack } from './nativeAudioCapture.js';
import { attachPublisherAudioDevice, silenceLocalPublisherMedia } from './localPublisherMedia.js';
import {
  isPublishTimeoutError,
  shouldUseVonageAdvancedNoiseSuppression
} from './vonageAudioProcessor.js';

defineOptions({ inheritAttrs: false });
const meetingViewport = inject(meetingViewportKey, null);
const mini = computed(() => !!meetingViewport?.mini.value && !videoFullscreen.value);
const miniPosition = ref({});
function minimizeMeeting() {
  setVideoFullscreen(false);
  layoutMenuOpen.value = false;
  miniPosition.value = {};
  void meetingViewport?.minimize();
}
let stopMiniDrag;
function startMiniDrag(event) {
  if (event.button !== 0 || event.target.closest('button')) return;
  stopMiniDrag?.();
  const header = event.currentTarget;
  const rect = header.closest('.vsr').getBoundingClientRect();
  const dx = event.clientX - rect.left, dy = event.clientY - rect.top;
  header.setPointerCapture?.(event.pointerId);
  const move = e => {
    miniPosition.value = {
      left: `${Math.max(0, Math.min(window.innerWidth - rect.width, e.clientX - dx))}px`,
      top: `${Math.max(0, Math.min(window.innerHeight - rect.height, e.clientY - dy))}px`,
      right: 'auto', bottom: 'auto'
    };
  };
  stopMiniDrag = () => {
    header.removeEventListener('pointermove', move);
    header.removeEventListener('pointerup', stopMiniDrag);
    header.removeEventListener('pointercancel', stopMiniDrag);
  };
  header.addEventListener('pointermove', move);
  header.addEventListener('pointerup', stopMiniDrag);
  header.addEventListener('pointercancel', stopMiniDrag);
}
function resetMiniPosition() { stopMiniDrag?.(); miniPosition.value = {}; }
onMounted(() => window.addEventListener('resize', resetMiniPosition));
onBeforeUnmount(() => {
  stopMiniDrag?.();
  window.removeEventListener('resize', resetMiniPosition);
});

const props = defineProps({
  deferAloneWarning: Boolean,
  stageWaitingLabel: String,
  trainingPolicy: { type: Object, default: null },
  /** Vonage Application ID (preferred) or legacy OpenTok project API key */
  apiKey: { type: String, default: '' },
  applicationId: { type: String, default: '' },
  sessionId: { type: String, default: '' },
  token: { type: String, default: '' },
  localName: { type: String, default: 'You' },
  localProfilePhotoUrl: { type: String, default: '' },
  compact: { type: Boolean, default: false },
  /** The interview shell supplies one persistent leave button above fullscreen. */
  hideLeaveControl: { type: Boolean, default: false },
  controlsTarget: { type: String, default: '' },
  layout: { type: String, default: 'standard' }, // standard | strip
  autoConnect: { type: Boolean, default: true },
  renewCredentials: Function,
  /** When alone, fill the main stage with self-view instead of a tiny PiP. */
  promoteLocalWhenAlone: { type: Boolean, default: true },
  /** When someone else joins, use equal side-by-side tiles (not a tiny corner PiP). */
  equalTilesWhenRemote: { type: Boolean, default: true },
  /** Optional server diagnostics (no secrets). */
  diagnostics: { type: Object, default: null },
  /** Show “Reset video room” when auth fails (parent handles recreate). */
  canRecreateRoom: { type: Boolean, default: false },
  /** equal | speaker | local | remote | collapsed — parent-driven expandable tiles */
  tileFocus: { type: String, default: 'equal' },
  /** Interviewers start with the candidate featured, regardless of join order. */
  focusCandidate: { type: Boolean, default: false },
  preserveVideoAspect: { type: Boolean, default: false },
  /** Hide built-in control bar when parent renders its own dock */
  hideControls: { type: Boolean, default: false },
  /** Show Expand/Shrink controls on tiles */
  allowTileFocus: { type: Boolean, default: false },
  /** Show Layout menu in controls */
  showLayoutControls: { type: Boolean, default: false },
  /** Immersive full-screen video (parent hides workspace/chat) */
  videoFullscreen: { type: Boolean, default: false },
  /** Toast while fullscreen (e.g. "New chat message") — tap exits to read */
  activityNotice: { type: String, default: '' },
  /** Compact hand-raise summary while fullscreen */
  raisedHandsNotice: { type: String, default: '' },
  /** Who may force-mute others: 'everyone' | 'host' | 'none' */
  muteOthersMode: { type: String, default: 'host' },
  /** Local user is host or co-host (for mute-others when mode is host) */
  isHostOrCohost: { type: Boolean, default: false },
  serverManagedEnd: { type: Boolean, default: false },
  /** everyone | restricted — restricted requires canShareScreen or a host grant */
  screenShareHostRole: { type: String, default: '' },
  screenShareMode: { type: String, default: 'everyone' },
  /** When mode is restricted: whether this user may share without a grant */
  canShareScreen: { type: Boolean, default: true },
  /** Host/admin may grant temporary screen-share to attendees */
  canGrantScreenShare: { type: Boolean, default: false },
  /** Start with microphone off and show an automute notice */
  startMuted: { type: Boolean, default: false },
  startVideoOff: { type: Boolean, default: false },
  showAutomuteNotice: { type: Boolean, default: true },
  /** Play a short tone when someone else joins */
  playJoinTone: { type: Boolean, default: true },
  /** Play a short tone when someone else leaves */
  playLeaveTone: { type: Boolean, default: true },
  /** Connection id / identity used for raise-hand map keys when known */
  localConnectionKey: { type: String, default: '' },
  /** Waiting-room layout: tall preview + stacked controls + mic meter */
  lobbyMode: { type: Boolean, default: false },
  interviewRoom: { type: Boolean, default: false }
});

const emit = defineEmits([
  'connected',
  'disconnected',
  'connection-status',
  'training-state-changed',
  'request-rejoin',
  'error',
  'stream-created',
  'stream-destroyed',
  'participant-left',
  'request-recreate-room',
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
  'screen-sharing-change',
  'workspace-changed'
]);

// Standalone rooms do not always bind v-model. Keep their layout functional too.
const tileFocus = ref(props.tileFocus);
const videoFullscreen = ref(props.videoFullscreen);
watch(() => props.tileFocus, value => { tileFocus.value = value; });
watch(() => props.videoFullscreen, value => { videoFullscreen.value = value; });
function setTileFocus(value) {
  tileFocus.value = value;
  emit('update:tileFocus', value);
}

const localMediaStageEl = ref(null);
const localPublisherHostEl = ref(null);
const screenEl = ref(null);
const connecting = ref(false);
const errorMessage = ref('');
const errorMeta = ref(null);
// A lobby only needs a camera preview. Acquiring the microphone there and then
// replacing the publisher on admission is unreliable on iOS (and needlessly
// runs audio processing twice on desktop). The main-room publisher acquires it.
const publishAudio = ref(!props.startMuted && !props.lobbyMode);
const publishVideo = ref(!props.startVideoOff);
const interviewMicUnavailable = ref(false);
const interviewCameraUnavailable = ref(false);
const automuteNoticeVisible = ref(props.showAutomuteNotice && !!props.startMuted && !props.lobbyMode);
/** A lobby mic test grants permission and verifies capture without publishing audio. */
const lobbyMicTested = ref(false);
/** Set when a host/co-host force-mutes this participant. Cleared when participant self-unmutes. */
const forceMutedByHost = ref(false);
/** Set when a host/co-host hard-locks all mics. Participants cannot unmute until unlocked. */
const legacyMicLockedByHost = ref(false);
const micLockedByHost = computed({get:()=>props.trainingPolicy ? !props.trainingPolicy.canUnmute : legacyMicLockedByHost.value,set:value=>{legacyMicLockedByHost.value=value;}});
/** Participants can unmute themselves unless the host has hard-locked all mics. */
const canSelfUnmute = computed(() => !micLockedByHost.value);
/** Non-blocking mic toggle feedback (do not use errorMessage — that unmounts the room). */
const micActionHint = ref('');
let micHintTimer = null;
const connectionNotice = ref('');
let connectionNoticeTimer = null;
/** True when the muted publisher has no audio track yet; attach one without restarting video. */
const needsAudioSourceAttach = ref(false);
const hideSelfView = ref(false);
/** on | processing | unavailable | unsupported */
const voiceIsolationStatus = ref('');
const automaticMicLevel = ref(true);
const basicMicrophoneAudio = ref(false);
const audioProcessingBusy = ref(false);
const listeningVolumes = ref(new Map());
/** @type {import('vue').Ref<Array<{ streamId: string, connectionId: string, name: string, hasVideo: boolean, hasAudio: boolean, profilePhotoUrl: string }>>} */
const remotes = ref([]);
const sharingScreen = ref(false);
const screenShareStarting = ref(false);
let screenShareAttempt = 0;
const screenShareEndWaiters = new Map();
const hasScreenShare = ref(false);
const prioritizeScreen = ref(true);
const screenFocused = computed(() => hasScreenShare.value && prioritizeScreen.value);
let layoutBeforeScreenShare = null;
watch(hasScreenShare, (active) => {
  emit('screen-sharing-change', active);
  if (active) {
    layoutBeforeScreenShare = {
      fullscreen: videoFullscreen.value,
      focus: tileFocus.value,
      priority: prioritizeScreen.value
    };
    prioritizeScreen.value = true;
    setVideoFullscreen(true);
  } else if (layoutBeforeScreenShare) {
    const previous = layoutBeforeScreenShare;
    layoutBeforeScreenShare = null;
    prioritizeScreen.value = previous.priority;
    setTileFocus(previous.focus);
    setVideoFullscreen(previous.fullscreen);
  }
});
const screenShareLabel = ref('');
const sessionReady = ref(false);
watch(sessionReady, ready => {
  if (!ready && meetingViewport?.mini.value) void meetingViewport.restore();
}, { flush: 'sync' });
const remoteMediaEls = new Map();
const localHandRaised = ref(false);
/** @type {import('vue').Ref<Record<string, boolean>>} */
const handByConnection = ref({});
/** @type {import('vue').Ref<Record<string, string>>} */
const audioNameByConnection = ref({});
/** @type {import('vue').Ref<Record<string, string>>} */
const handNameByConnection = ref({});
/** Local/remote names are formatted "You · Role · Name" or "Role · Name" for the
 * persistent tile label (role matters there). Transient UI — reaction bubbles,
 * hand-raise notices, muted-name lists — should show just the person's name,
 * since the role prefix reads as clutter ("Host · Jane raised their hand"). */
function cleanPersonName(raw) {
  const parts = String(raw || '').trim().split('·').map((p) => p.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : String(raw || '').trim();
}
/** @type {import('vue').Ref<Array<{ id: string, emoji: string, displayName: string, left: string, top: string, duration: string }>>} */
const floatingReactions = ref([]);
const reactionEmojis = ['👍', '❤️', '🎉', '👏', '💡'];
const speakerTracker = createSpeakerTracker();
let speakerTimer = null;
/** @type {import('vue').Ref<Record<string, boolean>>} */
const speakingByKey = ref({});
const localMicLevel = ref(0);
let joinToneCtx = null;
let reactionSeq = 0;

const hasRemote = computed(() => remotes.value.length > 0);
const layoutMenuOpen = ref(false);
const layoutMenuOpensUp = ref(false);
const layoutMenuButton = ref(null);
const layoutMenuEl = ref(null);
/** Positioned via fixed viewport coordinates (not absolute-within-parent) so it
 * can never get trapped/clipped by an ancestor's overflow:hidden — e.g. the
 * video box shrinking to make room for a tall chat panel below it. */
const layoutMenuStyle = ref({});

/** Flip the menu upward when there isn't enough room below the trigger (e.g. fullscreen
 * controls docked near the bottom of the screen) so it never renders off-viewport. */
function toggleLayoutMenu() {
  const next = !layoutMenuOpen.value;
  layoutMenuOpen.value = next;
  if (!next) return;
  nextTick(() => {
    const rect = layoutMenuButton.value?.getBoundingClientRect?.();
    if (!rect) return;
    const menu = layoutMenuEl.value;
    const width = menu?.offsetWidth || Math.min(560, window.innerWidth - 16);
    const height = menu?.offsetHeight || (window.innerWidth >= 600 ? 280 : 480);
    const spaceBelow = window.innerHeight - rect.bottom;
    const opensUp = spaceBelow < height && rect.top > spaceBelow;
    layoutMenuOpensUp.value = opensUp;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const desiredTop = opensUp ? rect.top - height - 6 : rect.bottom + 6;
    const top = Math.max(8, Math.min(desiredTop, window.innerHeight - height - 8));
    layoutMenuStyle.value = { left: `${left}px`, top: `${top}px`, bottom: 'auto' };
  });
}
const lastSpeakerStreamId = ref('');
const selectedRemoteStreamId = ref('');
const focusedRemoteStreamId = computed(() => stageRemotes.value.some((r) => r.streamId === selectedRemoteStreamId.value)
  ? selectedRemoteStreamId.value
  : (props.focusCandidate && stageRemotes.value.find(r => r.isInterviewCandidate)?.streamId) || stageRemotes.value[0]?.streamId || '');
let stopMeetingPresence = null;
watch(() => sessionReady.value && !props.lobbyMode, (connected) => {
  stopMeetingPresence?.();
  stopMeetingPresence = connected ? startLiveMeetingPresence() : null;
});
onBeforeUnmount(() => stopMeetingPresence?.());
const transportConnected = ref(false);
const aloneTimedOut = ref(false);
const aloneWait = ref({ phase: 'inactive' });
const waitPolicy = createMeetingWaitPolicy();
const roomConnections = shallowReactive(new Map());
let waitTimer = null;
function otherParticipantCount() {
  const own = participantIdentity(session?.connection).key;
  return new Set([...roomConnections.values()].map(participantIdentity).map(p => p.key).filter(key => key && key !== own)).size;
}
function updateAloneWait() {
  aloneWait.value = waitPolicy.update({ connected: transportConnected.value, others: Math.max(otherParticipantCount(),props.deferAloneWarning?1:0) });
  if (aloneWait.value.phase === 'expired') leaveAloneRoom();
}
function extendAloneWait() { aloneWait.value = waitPolicy.extend(); }
function leaveAloneRoom() {
  aloneTimedOut.value = true;
  disconnect(false);
  emit('disconnected', { reason: 'alone-timeout' });
}
function observeConnection(connection, announce = true) {
  const id = connectionIdFrom(connection);
  if (!id || id === connectionIdFrom(session?.connection)) return;
  const person = participantIdentity(connection);
  const known = [...roomConnections.values()].some(c => participantIdentity(c).key === person.key);
  roomConnections.set(id, connection);
  updateAloneWait();
  if (!known && announce) {
    showConnectionNotice(`${person.name} joined the meeting. ${otherParticipantCount() + 1} people here.`);
    playJoinChime();
  }
}
watch(transportConnected, (ready) => {
  clearInterval(waitTimer);
  updateAloneWait();
  if (ready) waitTimer = setInterval(updateAloneWait, 1000);
});
onBeforeUnmount(() => clearInterval(waitTimer));
const stageEl = ref(null);
const stageSize = ref({ width: 960, height: 540 });
const thumbnailSide = ref(props.focusCandidate ? 'left' : 'bottom');
watch(() => props.focusCandidate, enabled => { if (enabled) thumbnailSide.value = 'left'; });
const sideThumbnails = computed(()=>['left','right'].includes(thumbnailSide.value) && tileFocus.value==='remote' && !screenFocused.value && stageSize.value.width>=(props.focusCandidate?400:520));
let stageResizeObserver = null;
const thumbnailKeys = computed(() => {
  if (!screenFocused.value && !['remote', 'local', 'speaker'].includes(tileFocus.value)) return [];
  const featured = screenFocused.value ? null : tileFocus.value === 'remote'
    ? (focusedRemoteStreamId.value || 'local') : tileFocus.value === 'speaker'
      ? (featuredSpeakerStreamId.value || 'local') : 'local';
  return [...stageRemotes.value.map(r => r.streamId),
    ...(showLocalOnStage.value ? ['local'] : [])].filter(key => key !== featured);
});
const thumbnailGrid = computed(() => {
  const maxSide = mini.value ? 64 : props.focusCandidate && stageSize.value.width < 400 ? 72 : 120;
  const columns = Math.max(1, Math.min(thumbnailKeys.value.length, Math.floor(stageSize.value.width / (maxSide + 6))));
  const side = Math.max(1, Math.min(maxSide, Math.floor((stageSize.value.width - 6 * (columns + 1)) / columns)));
  return { columns, side, rows: Math.ceil(thumbnailKeys.value.length / columns) };
});
function tileStageStyle(kind, key) {
  if (!screenFocused.value && tileFocus.value === 'equal') return { order: tileOrderFor(kind, key) };
  if (sideThumbnails.value) {
    const index = thumbnailKeys.value.indexOf(key);
    return index < 0 ? null : { gridColumn: thumbnailSide.value === 'left' ? 1 : 2, gridRow: index + 1 };
  }
  const index = thumbnailKeys.value.indexOf(key);
  if (index < 0) return null;
  return { gridColumn: 2 + index % thumbnailGrid.value.columns, gridRow: 2 + Math.floor(index / thumbnailGrid.value.columns) };
}
const stageGridStyle = computed(() => {
  if(sideThumbnails.value){
    const rail=Math.min(194,Math.floor(stageSize.value.width*.24));
    const count=Math.max(1,thumbnailKeys.value.length);
    return {gridTemplateColumns:thumbnailSide.value==='left'?`${rail}px minmax(0,1fr)`:`minmax(0,1fr) ${rail}px`,
      gridTemplateRows:`repeat(${count},minmax(0,1fr))`,
      '--vsr-thumbnail-side':`${Math.max(1, Math.min(rail, (stageSize.value.height - 6 * (count - 1)) / count))}px`,
      '--vsr-camera-side':`${Math.min(stageSize.value.width-rail-6,stageSize.value.height)}px`};
  }
  if (screenFocused.value || ['remote', 'local', 'speaker'].includes(tileFocus.value)) {
    const { columns, side, rows } = thumbnailGrid.value;
    const minimumFeaturedHeight = mini.value ? 80 : 180;
    return {
      '--vsr-camera-side': `${Math.max(1, Math.min(stageSize.value.width, Math.max(minimumFeaturedHeight, stageSize.value.height - rows * (side + 6))))}px`,
      '--vsr-thumbnail-side': `${side}px`,
      gridTemplateColumns: `minmax(0, 1fr) repeat(${columns}, ${side}px) minmax(0, 1fr)`,
      gridTemplateRows: `minmax(${minimumFeaturedHeight}px, 1fr)${rows ? ` repeat(${rows}, ${side}px)` : ''}`
    };
  }
  if (props.lobbyMode || props.layout === 'strip' || tileFocus.value === 'collapsed') return null;
  const count = Math.max(1, Math.min(stageVideoCount.value, visibleStagePages.value * STAGE_TILE_PAGE_SIZE));
  const { width, height } = stageSize.value;
  const grid = tileGrid(count, width, height, props.compact || mini.value ? 'mini' : tileSizePreset.value);
  const side = Math.max(1, Math.floor(Math.min((width - 6 * (grid.columns - 1)) / grid.columns,
    Math.max(1, (height - 6 * (grid.rows - 1)) / grid.rows))));
  return { gridTemplateColumns: `repeat(${grid.columns}, ${side}px)`, gridTemplateRows: `repeat(${grid.rows}, ${side}px)`,
    '--vsr-camera-side': `${side}px`, justifyContent: 'center',
    alignContent: side * grid.rows + 6 * (grid.rows - 1) > height ? 'start' : 'center', overflowY: 'auto' };
});
watch(stageEl, (el) => {
  stageResizeObserver?.disconnect();
  if (!el || typeof ResizeObserver === 'undefined') return;
  stageResizeObserver = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (width > 0 && height > 0) stageSize.value = { width, height };
  });
  stageResizeObserver.observe(el);
});
/** Many-participant grids: default to a manageable first page (host/presenter
 * always included first), and let the person watching reveal more or shrink
 * tiles themselves — instead of an algorithm silently deciding what they see. */
const STAGE_TILE_PAGE_SIZE = 8;
const visibleStagePages = ref(1);
const tileSizePreset = ref('m');

function stageTileRoleRank(name) {
  const n = String(name || '');
  if (/\b(supervisor|host|co-host|cohost)\b/i.test(n)) return 0;
  if (/\bpresenter\b/i.test(n)) return 1;
  return 2;
}

const orderedStageEntries = computed(() => {
  const list = stageRemotes.value.map((r, idx) => ({
    kind: 'remote',
    key: String(r.streamId || ''),
    rank: stageTileRoleRank(r.name),
    tieBreak: idx
  }));
  if (showLocalOnStage.value) {
    const localRank = props.isHostOrCohost ? 0 : stageTileRoleRank(props.localName);
    list.push({
      kind: 'local',
      key: 'local',
      rank: localRank,
      tieBreak: localRank < 2 ? -1 : Number.MAX_SAFE_INTEGER
    });
  }
  list.sort((a, b) => (a.rank - b.rank) || (a.tieBreak - b.tieBreak));
  return list.map((entry, i) => ({ ...entry, position: i }));
});

function findStageEntry(kind, key) {
  const k = String(key || '');
  return orderedStageEntries.value.find((e) => e.kind === kind && e.key === k);
}
function tileOrderFor(kind, key) {
  return findStageEntry(kind, key)?.position ?? 999;
}
function tileHiddenByPage(kind, key) {
  const entry = findStageEntry(kind, key);
  if (!entry) return false;
  return entry.position >= visibleStagePages.value * STAGE_TILE_PAGE_SIZE;
}
const hiddenStageTileCount = computed(() => Math.max(
  0,
  orderedStageEntries.value.length - (visibleStagePages.value * STAGE_TILE_PAGE_SIZE)
));
function showMoreStageTiles() {
  visibleStagePages.value += 1;
}
function resetStagePagination() {
  visibleStagePages.value = 1;
}
function setTileSize(preset) {
  if (['s', 'm', 'l'].includes(preset)) tileSizePreset.value = preset;
}
const layoutMenuOptions = computed(() => [
  { id: 'screen', label: 'Shared screen priority (automatic on share)', kind: 'screen' },
  { id: 'equal', label: 'Equal tiles', kind: 'focus' },
  { id: 'speaker', label: props.trainingPolicy ? 'Speaking trainer priority' : 'Speaker priority', kind: 'focus' },
  { id: 'remote', label: 'Focus peer', kind: 'focus' },
  { id: 'peer-left', label: 'Large peer · small videos left', kind: 'side', side:'left' },
  { id: 'peer-right', label: 'Large peer · small videos right', kind: 'side', side:'right' },
  { id: 'peer-bottom', label: 'Large peer · small videos below', kind: 'side', side:'bottom' },
  { id: 'local', label: 'Focus you', kind: 'focus' },
  { id: 'collapsed', label: 'Collapse videos', kind: 'focus' },
  { id: 'fullscreen', label: 'Full screen videos', kind: 'fullscreen' }
]);
const useSplitCamOffLayout = computed(() =>
  props.layout !== 'strip'
  && !screenFocused.value
  && tileFocus.value === 'equal'
  && !videoFullscreen.value
);
const featuredSpeakerStreamId = computed(() => {
  if (tileFocus.value !== 'speaker') return '';
  if (lastSpeakerStreamId.value === 'local' && showLocalOnStage.value) return '';
  if (lastSpeakerStreamId.value && stageRemotes.value.some((r) => r.streamId === lastSpeakerStreamId.value)) {
    return lastSpeakerStreamId.value;
  }
  if (props.trainingPolicy) {
    const primary = stageRemotes.value.find(r => trainingStreamPermission(availableStreams.get(r.streamId)).primary);
    if (primary) return primary.streamId;
    if (props.trainingPolicy.userId === props.trainingPolicy.primaryId && showLocalOnStage.value) return '';
  }
  return stageRemotes.value[0]?.streamId || '';
});
const remotesOnVideo = computed(() => remotes.value.filter((r) => r.hasVideo));
const remotesCamOff = computed(() => remotes.value.filter((r) => !r.hasVideo));
const stageRemotes = computed(() => {
  const people = useSplitCamOffLayout.value ? remotesOnVideo.value : remotes.value;
  return props.trainingPolicy && !props.trainingPolicy.videoAllowed && !props.lobbyMode
    ? people.filter(r => trainingStreamPermission(availableStreams.get(r.streamId)).proctor) : people;
});
const showLocalOnStage = computed(() => (
  props.lobbyMode
  || (
    !hideSelfView.value
    && (!props.trainingPolicy || props.trainingPolicy.proctor || props.trainingPolicy.videoAllowed)
    && (!useSplitCamOffLayout.value || publishVideo.value)
  )
));
const stageVideoCount = computed(() => {
  let count = stageRemotes.value.length;
  if (showLocalOnStage.value) count += 1;
  return count;
});
const stageEmptyMessage = computed(() => {
  if (props.stageWaitingLabel && otherParticipantCount()) return 'Learner connected · camera off or connecting';
  return props.stageWaitingLabel || 'Waiting for others to join…';
});
const showStageEmpty = computed(() => (
  !screenFocused.value
  && !hasRemote.value
  && !showLocalOnStage.value
));
const camOffPanelEntries = computed(() => {
  if (!useSplitCamOffLayout.value) return [];
  const entries = remotesCamOff.value.map((r) => ({
    key: r.streamId,
    kind: 'remote',
    streamId: r.streamId,
    connectionId: r.connectionId,
    displayName: r.name,
    profilePhotoUrl: r.profilePhotoUrl,
    hasAudio: r.hasAudio,
    remote: r
  }));
  if (!hideSelfView.value && !publishVideo.value) {
    entries.push({
      key: 'local',
      kind: 'local',
      streamId: 'local',
      connectionId: '',
      displayName: props.localName || 'You',
      profilePhotoUrl: props.localProfilePhotoUrl,
      hasAudio: publishAudio.value,
      remote: null
    });
  }
  return entries;
});
const canMuteOthers = computed(() => {
  if (props.trainingPolicy) return false;
  const mode = String(props.muteOthersMode || 'host').toLowerCase();
  if (mode === 'everyone') return true;
  if (mode === 'none') return false;
  return !!props.isHostOrCohost;
});

/** connectionId → granted (host-tracked + local grant for self) */
const screenShareGrants = ref({});
const localShareGranted = ref(false);

const isRestrictedScreenShare = computed(() => (
  String(props.screenShareMode || 'everyone').toLowerCase() === 'restricted'
));
const canGrantScreenShare = computed(() => (
  isRestrictedScreenShare.value && !!props.canGrantScreenShare
));
const effectiveCanShareScreen = computed(() => {
  if (props.trainingPolicy) return !!props.trainingPolicy.proctor;
  if (!isRestrictedScreenShare.value) return props.canShareScreen !== false;
  return !!props.canShareScreen || !!localShareGranted.value;
});
const screenShareButtonTitle = computed(() => {
  if (sharingScreen.value) return 'Stop sharing your screen';
  if (effectiveCanShareScreen.value) return 'Share your screen';
  return 'Screen share is limited to the host/presenter — ask them to allow you';
});

function isScreenShareHost(connection){try{const data=typeof connection?.data==='string'?JSON.parse(connection.data):connection?.data;return !!data?.grantId&&data.role===props.screenShareHostRole;}catch{return false;}}
function shareGrantedFor(connectionId) {
  const id = String(connectionId || '').trim();
  if (!id) return false;
  return !!screenShareGrants.value[id];
}

function grantScreenShare(remote, granted) {
  if (!canGrantScreenShare.value) return;
  const connectionId = String(remote?.connectionId || remote?.connection?.connectionId || '').trim();
  if (!connectionId) return;
  const next = { ...screenShareGrants.value };
  if (granted) next[connectionId] = true;
  else delete next[connectionId];
  screenShareGrants.value = next;
  // Broadcast so the recipient enables share and other hosts see grant state.
  sendSessionSignal('screen_share_grant', {
    connectionId,
    granted: !!granted,
    displayName: remote?.name || ''
  });
}

function applyScreenShareGrantLocal(granted) {
  localShareGranted.value = !!granted;
  if (!granted && sharingScreen.value) stopScreenShare();
}

const voiceIsolationLabel = computed(() => {
  if (voiceIsolationStatus.value === 'device') return 'Voice isolation verified';
  if (voiceIsolationStatus.value === 'on') return 'Advanced noise suppression';
  if (voiceIsolationStatus.value === 'processing') return 'Enhancing mic…';
  if (voiceIsolationStatus.value === 'browser') return 'Native noise reduction on';
  if (voiceIsolationStatus.value === 'unavailable') return 'Standard mic';
  if (voiceIsolationStatus.value === 'unsupported') return 'Mic processing N/A';
  return '';
});
const voiceIsolationTitle = computed(() => {
  if (voiceIsolationStatus.value === 'device') {
    return 'The published microphone track reports Voice Isolation enabled. Echo cancellation and noise suppression are requested, with your chosen microphone volume setting.';
  }
  if (voiceIsolationStatus.value === 'on') {
    return 'Vonage advanced noise suppression is active. Your microphone volume setting applies separately. This is not Apple Voice Isolation.';
  }
  if (voiceIsolationStatus.value === 'processing') {
    return 'Opening and verifying the native-processed microphone track…';
  }
  if (voiceIsolationStatus.value === 'browser') {
    return 'The microphone reports browser noise suppression enabled. It may still pick up nearby voices and background sounds. Your microphone volume setting applies separately.';
  }
  if (voiceIsolationStatus.value === 'unavailable') {
    return 'This microphone track did not report noise reduction. Check the browser input and Mac Mic Mode (Voice Isolation).';
  }
  if (voiceIsolationStatus.value === 'unsupported') {
    return 'This browser cannot report mic processing. Your system may still apply voice isolation.';
  }
  return '';
});
const lobbyMicButtonLabel = computed(() => {
  if (props.startMuted && lobbyMicTested.value) return 'Mic tested';
  if (publishAudio.value) return 'Mic ready';
  return 'Test mic';
});
const lobbyMicButtonTitle = computed(() => {
  if (props.startMuted) {
    return lobbyMicTested.value
      ? 'Microphone tested; you will still join muted'
      : 'Test microphone; you will still join muted';
  }
  return publishAudio.value ? 'Join muted' : 'Test microphone and join with it on';
});

function trackFromAudioSource(source) {
  if (!source) return null;
  if (source.kind === 'audio') return source;
  if (typeof source.getAudioTracks === 'function') {
    return source.getAudioTracks()?.[0] || null;
  }
  if (typeof source.getTracks === 'function') {
    return source.getTracks().find((t) => t?.kind === 'audio') || null;
  }
  return null;
}

function resolvePublisherAudioTrack(pub = publisher) {
  // Prefer the live Vonage source over any cached track — diagnostics showed a
  // stale ended MediaStreamTrack surviving after publisher handoffs.
  const candidates = [];
  try {
    const live = pub?.getAudioSource?.();
    if (live) candidates.push(live);
  } catch { /* ignore */ }
  if (publisherAudioTrack) candidates.push(publisherAudioTrack);
  try {
    if (pub?.stream) candidates.push(pub.stream);
  } catch { /* ignore */ }

  let endedFallback = null;
  for (const source of candidates) {
    const track = trackFromAudioSource(source);
    if (!track) continue;
    if (track.readyState !== 'ended') {
      publisherAudioTrack = track;
      return track;
    }
    if (!endedFallback) endedFallback = track;
  }
  return endedFallback;
}

function trackAudioEnhancementStatus(track) {
  if (!track || typeof track.getSettings !== 'function') return '';
  try {
    const settings = track.getSettings() || {};
    const vi = settings.voiceIsolation;
    if (vi === true) return 'device';
    const viRaw = String(vi ?? '').toLowerCase();
    if (viRaw && viRaw !== 'off' && viRaw !== 'false' && viRaw !== '0') return 'device';
    if (settings.noiseSuppression === true) return 'browser';
  } catch { /* ignore */ }
  return '';
}

function refreshAudioEnhancementStatus(pub = publisher) {
  // Prefer the live published track settings — only claim Voice Isolation when
  // getSettings().voiceIsolation is actually enabled.
  try {
    const track = resolvePublisherAudioTrack(pub);
    const status = trackAudioEnhancementStatus(track);
    if (status === 'device') {
      voiceIsolationStatus.value = 'device';
      return;
    }
    const filter = pub?.getAudioFilter?.();
    if (filter?.type === 'advancedNoiseSuppression') {
      voiceIsolationStatus.value = 'on';
      return;
    }
    if (status) {
      voiceIsolationStatus.value = status;
      return;
    }
  } catch { /* ignore */ }
  try {
    const filter = pub?.getAudioFilter?.();
    if (filter?.type === 'advancedNoiseSuppression') {
      voiceIsolationStatus.value = 'on';
      return;
    }
  } catch { /* ignore */ }
  voiceIsolationStatus.value = 'unavailable';
}

function vonageAudioProcessorSupported() {
  return shouldUseVonageAdvancedNoiseSuppression(OTApi);
}

async function applyVonageAdvancedNoiseSuppression(pub = publisher) {
  if (!pub || typeof pub.applyAudioFilter !== 'function') return false;
  if (!vonageAudioProcessorSupported()) return false;
  try {
    const existing = pub.getAudioFilter?.();
    if (existing?.type === 'advancedNoiseSuppression') return true;
    await pub.applyAudioFilter({ type: 'advancedNoiseSuppression' });
    return true;
  } catch (e) {
    console.warn('[VideoSessionRoom] advancedNoiseSuppression failed', e?.message || e);
    return false;
  }
}

async function enhanceLocalPublisherAudio() {
  const activePublisher = publisher;
  const track = resolvePublisherAudioTrack(publisher);
  if (!track || track.readyState === 'ended') {
    refreshAudioEnhancementStatus(publisher);
    return null;
  }
  publisherAudioTrack = track;
  const result = await enhancePublishedAudioTrack(track, navigator.mediaDevices, { autoGainControl: automaticMicLevel.value, noiseReduction: !basicMicrophoneAudio.value });
  if (publisher !== activePublisher) return null;
  // The unstable WASM noise model remains disabled by the capability policy.
  void applyVonageAdvancedNoiseSuppression(publisher).then(() => {
    refreshAudioEnhancementStatus(publisher);
  });
  refreshAudioEnhancementStatus(publisher);
  return result;
}

async function changeAutomaticMicLevel(enabled) {
  if (audioProcessingBusy.value) return;
  automaticMicLevel.value = !!enabled;
  audioProcessingBusy.value = true;
  try {
    const result = await enhanceLocalPublisherAudio();
    if (!result?.applied || result.settings?.autoGainControl !== automaticMicLevel.value) {
      showMicHint('Your browser has not confirmed this volume setting. Check your input level while speaking.');
    }
  } finally { audioProcessingBusy.value = false; }
}

function listeningVolumeKey(remote) {
  return `${props.sessionId}:${remote.participantKey || remote.connectionId || remote.streamId}`;
}
function remoteListeningVolume(remote) {
  return listeningVolumes.value.get(listeningVolumeKey(remote)) ?? 100;
}
function changeListeningVolume(remote, value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return;
  const volume = Math.max(0, Math.min(100, Math.round(number)));
  try {
    for (const peer of remotes.value.filter(r => listeningVolumeKey(r) === listeningVolumeKey(remote))) {
      const subscriber = subscribers.get(peer.streamId);
      if (typeof subscriber?.setAudioVolume !== 'function') throw new Error('Volume control unavailable');
      subscriber.setAudioVolume(volume);
    }
    listeningVolumes.value.set(listeningVolumeKey(remote), volume);
  } catch {
    showMicHint('Your browser could not change this listening volume. Check your speaker or headphone volume.');
  }
}
function restoreListeningVolumes() {
  for (const remote of remotes.value) {
    try { subscribers.get(remote.streamId)?.setAudioVolume?.(remoteListeningVolume(remote)); } catch { /* Audio recovery must still continue. */ }
  }
}

function playJoinChime() {
  if (!props.playJoinTone) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!joinToneCtx) joinToneCtx = new AC();
    const ctx = joinToneCtx;
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.setValueAtTime(659.25, now + 0.08);
    osc.frequency.setValueAtTime(783.99, now + 0.16);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.34);
  } catch { /* ignore */ }
}

function playLeaveChime() {
  if (!props.playLeaveTone) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!joinToneCtx) joinToneCtx = new AC();
    const ctx = joinToneCtx;
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(392, now);
    osc.frequency.setValueAtTime(329.63, now + 0.1);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  } catch { /* ignore */ }
}

function showConnectionNotice(message) {
  connectionNotice.value = String(message || '').trim();
  if (connectionNoticeTimer) clearTimeout(connectionNoticeTimer);
  if (!connectionNotice.value) return;
  connectionNoticeTimer = setTimeout(() => {
    connectionNotice.value = '';
    connectionNoticeTimer = null;
  }, 8000);
}

function localConnectionId() {
  try {
    return connectionIdFrom(session?.connection) || String(props.localConnectionKey || '').trim();
  } catch {
    return String(props.localConnectionKey || '').trim();
  }
}

function connectionIdFrom(conn) {
  if (!conn) return '';
  return String(conn.connectionId || conn.id || '').trim();
}

function setRemoteAudioState({ streamId = '', connectionId = '', hasAudio, displayName = '' } = {}) {
  const sid = String(streamId || '').trim();
  const cid = String(connectionId || '').trim();
  const on = !!hasAudio;
  if (!sid && !cid) return;
  let matched = false;
  remotes.value = remotes.value.map((r) => {
    const hit = (sid && r.streamId === sid) || (cid && r.connectionId === cid);
    if (!hit) return r;
    matched = true;
    return r.hasAudio === on ? r : { ...r, hasAudio: on };
  });
  if (!matched) return;
  const remote = remotes.value.find((r) => (
    (sid && r.streamId === sid) || (cid && r.connectionId === cid)
  ));
  const nameKey = cid || remote?.connectionId || '';
  if (nameKey && displayName) {
    audioNameByConnection.value = { ...audioNameByConnection.value, [nameKey]: String(displayName).trim() };
  } else if (nameKey && on) {
    const nextNames = { ...audioNameByConnection.value };
    delete nextNames[nameKey];
    audioNameByConnection.value = nextNames;
  }
  if (!on) {
    if (remote?.streamId) setSpeaking(remote.streamId, false);
    if (nameKey && !displayName && remote?.name) {
      audioNameByConnection.value = { ...audioNameByConnection.value, [nameKey]: remote.name };
    }
  }
}

function setRemoteAudioByConnection(connectionId, hasAudio, displayName = '') {
  setRemoteAudioState({ connectionId, hasAudio, displayName });
}

/** Re-send our mic/camera state so peers who joined mid-toggle (or missed a signal) stay in sync. */
function rebroadcastLocalMediaState(toConnection = null) {
  broadcastMicState(publishAudio.value, toConnection);
  broadcastCameraState(publishVideo.value, toConnection);
}

/**
 * Keep remote camera state consistent across SDK event gaps.
 * Split cam-off layout remounts tiles when hasVideo flips — refresh after DOM settles.
 */
async function refreshRemoteVideo(streamId, hasVideo) {
  const id = String(streamId || '').trim();
  if (!id) return;
  const sub = subscribers.get(id);
  if (!hasVideo) return;
  for (const delay of [0, 200]) {
    // eslint-disable-next-line no-await-in-loop
    if (delay) await new Promise((r) => setTimeout(r, delay));
    // eslint-disable-next-line no-await-in-loop
    await nextTick();
    const el = remoteMediaEls.get(id);
    if (!el) continue;
    reparentSubscriberMedia(id, el);
    forceMediaFill(el);
    try {
      const mediaEl = mediaElement(sub);
      const video = mediaEl?.querySelector?.('video') || el.querySelector?.('video');
      if (video) {
        video.style.display = '';
        video.style.visibility = 'visible';
        video.style.opacity = '1';
        if (typeof video.play === 'function') void video.play().catch(() => {});
      }
    } catch { /* ignore */ }
  }
  // Do not call subscribeToVideo() here — each call logs Vonage ClientEvent
  // XHRs and can oscillate with videoEnabled/videoDisabled.
}

const camOffDebounceTimers = new Map();

function setRemoteVideoState({ streamId = '', connectionId = '', hasVideo }) {
  const key = String(streamId || connectionId || '').trim();
  if (hasVideo && key && camOffDebounceTimers.has(key)) {
    clearTimeout(camOffDebounceTimers.get(key));
    camOffDebounceTimers.delete(key);
  }
  // Brief videoDisabled blips during publish/audio-filter setup look like
  // "their camera is off" even when nobody toggled it. Camera-on applies now;
  // camera-off waits a beat in case a resume event follows.
  if (!hasVideo && key) {
    if (camOffDebounceTimers.has(key)) return;
    camOffDebounceTimers.set(key, setTimeout(() => {
      camOffDebounceTimers.delete(key);
      applyRemoteVideoState({ streamId, connectionId, hasVideo: false });
    }, 450));
    return;
  }
  applyRemoteVideoState({ streamId, connectionId, hasVideo });
}

function applyRemoteVideoState({ streamId = '', connectionId = '', hasVideo }) {
  const result = updateRemoteVideoState(remotes.value, { streamId, connectionId, hasVideo });
  remotes.value = result.remotes;
  // SDK videoEnabled/videoDisabled events may echo local subscription changes.
  // Never treat an identical echo as a new presentation update.
  if (!result.matched || !result.changed) return;
  const targets = remotes.value.filter((r) => (
    (result.streamId && r.streamId === result.streamId)
    || (result.connectionId && r.connectionId === result.connectionId)
  ));
  for (const r of targets) {
    // A publisher's hasVideo flag is display metadata. Stay subscribed and let
    // Vonage resume the track when video returns. subscribeToVideo() itself logs
    // two ClientEvent requests per call and can oscillate with SDK state events.
    void refreshRemoteVideo(r.streamId, result.hasVideo);
  }
}

function setRemoteVideoByConnection(connectionId, hasVideo) {
  setRemoteVideoState({ connectionId, hasVideo });
}

function broadcastCameraState(hasVideo, toConnection = null) {
  const connId = localConnectionId();
  if (!connId) return;
  sendSessionSignal('camera_state', {
    connectionId: connId,
    hasVideo: !!hasVideo,
    displayName: cleanPersonName(props.localName) || 'You'
  }, toConnection);
}

function emitAudioMapChange() {
  const mutedByConnection = {};
  const nameByConnection = { ...audioNameByConnection.value };
  for (const r of remotes.value) {
    if (!r.hasAudio && r.connectionId) {
      mutedByConnection[r.connectionId] = true;
      if (r.name) nameByConnection[r.connectionId] = cleanPersonName(r.name);
    }
  }
  const localId = localConnectionId();
  if (localId && !publishAudio.value) {
    mutedByConnection[localId] = true;
    nameByConnection[localId] = cleanPersonName(props.localName) || 'You';
  }
  emit('audio-map-change', {
    mutedByConnection: { ...mutedByConnection },
    nameByConnection: { ...nameByConnection }
  });
}

function broadcastMicState(hasAudio, toConnection = null) {
  const connId = localConnectionId();
  if (!connId) return;
  sendSessionSignal('mic_state', {
    connectionId: connId,
    hasAudio: !!hasAudio,
    displayName: cleanPersonName(props.localName) || 'You'
  }, toConnection);
}

function sendSessionSignal(type, data, toConnection = null) {
  // Allow once the Vonage session has a connection — don't wait on sessionReady
  // (that flag is set after publish, and early mic_state seeds would otherwise be dropped).
  if (!session || !session.connection) return false;
  try {
    const payload = JSON.stringify(data || {});
    const opts = { type: String(type || ''), data: payload };
    if (toConnection) opts.to = toConnection;
    session.signal(opts, (err) => {
      if (err) console.warn('[VideoSessionRoom] signal failed', type, err?.message || err);
    });
    return true;
  } catch (e) {
    console.warn('[VideoSessionRoom] signal error', e);
    return false;
  }
}

function handRaisedForConnection(connectionId) {
  const id = String(connectionId || '').trim();
  if (!id) return false;
  return !!handByConnection.value[id];
}

function setHandState(connectionId, raised, displayName = '') {
  const id = String(connectionId || '').trim();
  if (!id) return;
  const next = { ...handByConnection.value };
  const nextNames = { ...handNameByConnection.value };
  if (raised) {
    next[id] = true;
    if (displayName) nextNames[id] = String(displayName).trim();
  } else {
    delete next[id];
    delete nextNames[id];
  }
  handByConnection.value = next;
  handNameByConnection.value = nextNames;
  emit('hands-map-change', {
    byConnection: { ...next },
    nameByConnection: { ...nextNames }
  });
}

function toggleRaiseHand() {
  const next = !localHandRaised.value;
  localHandRaised.value = next;
  const connId = localConnectionId();
  const cleanName = cleanPersonName(props.localName) || 'You';
  if (connId) setHandState(connId, next, cleanName);
  sendSessionSignal('hand_raised', {
    raised: next,
    connectionId: connId,
    displayName: cleanName
  });
  emit('hand-raised-change', next);
}

function clearFloatingReactions() {
  floatingReactions.value = [];
}

function pushFloatingReaction({ emoji, displayName }) {
  if (!sessionReady.value) return;
  reactionSeq += 1;
  const id = `rx-${Date.now()}-${reactionSeq}`;
  const left = `${8 + Math.random() * 70}%`;
  const top = `${55 + Math.random() * 30}%`;
  const duration = `${2.8 + Math.random() * 0.8}s`;
  // Cap the live stack so a disconnect/close cannot dump a huge backlog onto the DOM.
  const next = [
    ...floatingReactions.value,
    { id, emoji, displayName: displayName || 'Someone', left, top, duration }
  ];
  floatingReactions.value = next.slice(-12);
  window.setTimeout(() => {
    floatingReactions.value = floatingReactions.value.filter((r) => r.id !== id);
  }, 3600);
}

function sendReaction(emoji) {
  const payload = {
    emoji: String(emoji || '').trim(),
    displayName: cleanPersonName(props.localName) || 'You',
    connectionId: localConnectionId()
  };
  if (!payload.emoji) return;
  pushFloatingReaction(payload);
  sendSessionSignal('reaction', payload);
  emit('reaction', payload);
}

function forceMuteRemote(remote) {
  if (!canMuteOthers.value || !remote?.connectionId) return;
  setRemoteAudioByConnection(remote.connectionId, false);
  // Emit immediately — don't wait for the watcher tick so the badge appears right away.
  emitAudioMapChange();
  sendSessionSignal('force_mute', {
    targetConnectionId: remote.connectionId,
    byName: props.localName || 'Someone'
  });
}

/** Mute every currently-unmuted remote except the given connection ids (e.g. presenters). */
function muteAllExcept(excludeConnectionIds = []) {
  if (!canMuteOthers.value) return 0;
  const exclude = new Set((excludeConnectionIds || []).map((id) => String(id || '').trim()).filter(Boolean));
  let count = 0;
  for (const remote of remotes.value) {
    if (!remote?.connectionId || exclude.has(String(remote.connectionId))) continue;
    if (remote.hasAudio === false) continue;
    forceMuteRemote(remote);
    count += 1;
  }
  return count;
}

function isLayoutOptionActive(opt) {
  if (!opt) return false;
  if (opt.kind === 'side') return tileFocus.value==='remote' && !screenFocused.value && thumbnailSide.value===opt.side;
  if (opt.kind === 'screen') return prioritizeScreen.value;
  if (opt.kind === 'fullscreen') return !!videoFullscreen.value;
  return !screenFocused.value && tileFocus.value === opt.id && !videoFullscreen.value;
}

function setVideoFullscreen(on) {
  if (on && tileFocus.value === 'collapsed') setTileFocus('equal');
  videoFullscreen.value = !!on;
  emit('update:videoFullscreen', !!on);
  layoutMenuOpen.value = false;
}

function focusApplicant() {
  selectedRemoteStreamId.value = '';
  prioritizeScreen.value = false;
  setTileFocus('remote');
}

function applyLayoutOption(opt) {
  if (!opt) return;
  if(opt.kind==='side'){thumbnailSide.value=opt.side;prioritizeScreen.value=false;setTileFocus('remote');layoutMenuOpen.value=false;return;}
  if (opt.kind === 'screen') {
    prioritizeScreen.value = true;
    if (tileFocus.value === 'collapsed') setTileFocus('equal');
    layoutMenuOpen.value = false;
    return;
  }
  if (opt.kind === 'fullscreen') {
    setVideoFullscreen(!videoFullscreen.value);
    return;
  }
  prioritizeScreen.value = false;
  setTileFocus(opt.id);
  layoutMenuOpen.value = false;
}

function onActivityNoticeClick() {
  emit('activity-notice-click');
  setVideoFullscreen(false);
}

function cycleLayoutFocus() {
  const order = ['equal', 'speaker', 'remote', 'local', 'collapsed'];
  const idx = order.indexOf(tileFocus.value);
  const next = order[(idx + 1) % order.length];
  setTileFocus(next);
}

watch(() => videoFullscreen.value, async (on) => {
  if (on) layoutMenuOpen.value = false;
  await nextTick();
  if(screenEl.value){const active=sharingScreen.value?screenPublisher:screenSubscriber;reparentMediaElement(mediaElement(active),screenEl.value);forceMediaFill(screenEl.value);}
});

function applyForceMuteLocal() {
  forceMutedByHost.value = true;
  automuteNoticeVisible.value = false;
  if (publishAudio.value) {
    publishAudio.value = false;
    try {
      publisher?.publishAudio?.(false);
    } catch { /* ignore */ }
  }
  broadcastMicState(false);
  setSpeaking('local', false);
  localMicLevel.value = 0;
}

const visibleLocal = computed(() => !hideSelfView.value);
const visibleTileCount = computed(() => stageVideoCount.value);
const isSoloStage = computed(() =>
  props.layout !== 'strip'
  && tileFocus.value === 'equal'
  && stageVideoCount.value === 1
  && (hasRemote.value || props.promoteLocalWhenAlone || props.lobbyMode)
);
const isDuoStage = computed(() =>
  props.equalTilesWhenRemote
  && props.layout !== 'strip'
  && tileFocus.value === 'equal'
  && stageVideoCount.value === 2
);
const isGridStage = computed(() =>
  props.equalTilesWhenRemote
  && props.layout !== 'strip'
  && tileFocus.value === 'equal'
  && stageVideoCount.value >= 3
);

function isParticipantSpeaking(entry) {
  return !!speakingByKey.value[String(entry?.key || '')];
}

function setSpeaking(key, speaking) {
  const id = String(key || '').trim();
  if (!id) return;
  const prev = !!speakingByKey.value[id];
  const nextSpeaking = !!speaking;
  if (!nextSpeaking) speakerTracker.remove(id);
  if (prev === nextSpeaking) return;
  const next = { ...speakingByKey.value };
  if (nextSpeaking) next[id] = true;
  else delete next[id];
  speakingByKey.value = next;
}

function updateSpeakingSnapshot() {
  const { speaking, active } = speakerTracker.snapshot(Date.now());
  if (JSON.stringify(speaking) !== JSON.stringify(speakingByKey.value)) speakingByKey.value = speaking;
  if (active && (!props.trainingPolicy || (active === 'local' ? props.trainingPolicy.proctor : trainingStreamPermission(availableStreams.get(active)).proctor))) lastSpeakerStreamId.value = active;
}

function attachSubscriberAudioLevel(sub, streamId) {
  const id = String(streamId || '').trim();
  if (!id || !sub?.on) return;
  let lastSpeakAt = 0;
  try {
    sub.on('audioLevelUpdated', (event) => {
      const now = Date.now();
      if (now - lastSpeakAt < 120) return;
      lastSpeakAt = now;
      const remote = remotes.value.find((r) => r.streamId === id);
      if (remote && !remote.hasAudio) {
        setSpeaking(id, false);
        return;
      }
      speakerTracker.update(id, Number(event?.audioLevel ?? 0), now);
    });
  } catch { /* ignore */ }
}

function micBarScale(barIndex) {
  const level = Number(localMicLevel.value || 0);
  const threshold = barIndex / 5;
  if (level <= threshold - 0.18) return 0.2;
  const active = Math.min(1, (level - (threshold - 0.18)) / 0.35);
  return 0.2 + active * 0.8;
}

function attachPublisherAudioLevel() {
  let lastAt = 0;
  try {
    publisher?.on?.('audioLevelUpdated', (event) => {
      const now = Date.now();
      if (now - lastAt < 80) return;
      lastAt = now;
      const level = Math.max(0, Math.min(1, Number(event?.audioLevel ?? 0)));
      if (!publishAudio.value) {
        setSpeaking('local', false);
        localMicLevel.value = 0;
        return;
      }
      speakerTracker.update('local', level, now);
      localMicLevel.value = Math.max(level, localMicLevel.value * 0.82);
    });
  } catch { /* ignore */ }
}

function reparentMediaElement(mediaEl, targetEl) {
  if (!mediaEl || !targetEl || mediaEl===targetEl || mediaEl.contains?.(targetEl)) return;
  if (mediaEl.parentNode === targetEl) return;
  targetEl.innerHTML = '';
  targetEl.appendChild(mediaEl);
  forceMediaFill(targetEl);
}

function reparentSubscriberMedia(streamId, targetEl) {
  const id = String(streamId || '').trim();
  const sub = subscribers.get(id);
  if (!sub || !targetEl) return;
  try {
    const mediaEl = mediaElement(sub);
    reparentMediaElement(mediaEl, targetEl);
  } catch { /* ignore */ }
}

async function syncLocalVideoPresentation() {
  await nextTick();
  let target = localPublisherHostEl.value;
  if (!hideSelfView.value && (!useSplitCamOffLayout.value || publishVideo.value)) {
    target = localMediaStageEl.value || target;
  }
  if (!publisher || !target) return;
  try {
    const mediaEl = mediaElement(publisher);
    reparentMediaElement(mediaEl, target);
    silenceLocalPublisherMedia(mediaEl);
    silenceLocalPublisherMedia(target);
  } catch { /* ignore */ }
}

async function syncRemotePresentation(streamId) {
  const id = String(streamId || '').trim();
  if (!id) return;
  await nextTick();
  const remote = remotes.value.find((r) => r.streamId === id);
  const el = remoteMediaEls.get(id);
  if (el) {
    reparentSubscriberMedia(id, el);
    forceMediaFill(el);
  }
  if (remote?.hasVideo) void refreshRemoteVideo(id, true);
}

function setRemoteMediaEl(streamId, el) {
  const id = String(streamId || '');
  if (!id) return;
  if (el) {
    if (remoteMediaEls.get(id) === el) return;
    remoteMediaEls.set(id, el);
    reparentSubscriberMedia(id, el);
    forceMediaFill(el);
    return;
  }
  // Vue may null the old tile after the new cam-off/stage tile already registered.
  const current = remoteMediaEls.get(id);
  if (current && typeof current.isConnected === 'boolean' && current.isConnected) return;
  remoteMediaEls.delete(id);
}

function onTileActivate(which, streamId = '') {
  if (!props.allowTileFocus) return;
  const alreadyFocused = !screenFocused.value && tileFocus.value === which
    && (which !== 'remote' || focusedRemoteStreamId.value === streamId);
  prioritizeScreen.value = false;
  if (which === 'remote') selectedRemoteStreamId.value = streamId;
  if (alreadyFocused) {
    setTileFocus('equal');
    return;
  }
  setTileFocus(which);
}

function requestLeave() {
  setVideoFullscreen(false);
  if (meetingViewport?.mini.value) void meetingViewport.restore();
  emit('leave-request');
}

function initialsFromLabel(label) {
  const parts = String(label || '')
    .replace(/^You\s*[·|]\s*/i, '')
    .replace(/^(Supervisor|Supervisee|Presenter|Guest)\s*[·|]\s*/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

/** Force Vonage OT media nodes to fill their tile (avoids tiny right-aligned insets). */
function forceMediaFill(container) {
  if (!container) return;
  const nodes = container.querySelectorAll('.OT_root, .OT_publisher, .OT_subscriber, .OT_widget-container, video');
  nodes.forEach((el) => {
    el.style.position = 'absolute';
    el.style.inset = '0';
    el.style.width = '100%';
    el.style.height = '100%';
    el.style.maxWidth = 'none';
    el.style.maxHeight = 'none';
    if (el.tagName === 'VIDEO') {
      el.style.objectFit = container === screenEl.value || container === screenPublisherHost || props.preserveVideoAspect ? 'contain' : 'cover';
    }
  });
}

const localInitials = computed(() => initialsFromLabel(props.localName));

let session = null;
let videoSdk = null;
let screenPublisher = null;
let screenPublisherHost = null;
let publisher = null;
let publisherAudioStream = null;
let publisherAudioTrack = null;
/** Prevent intentional credential handoffs/unmounts from looking like a dropped call. */
const intentionallyDisconnectedSessions = new WeakSet();
let OTApi = null;
const subscribers = new Map();
const blockedSubscribers = new Set();
const blockedAudioCount = ref(0);
const playbackError = ref('');
const playbackBusy = ref(false);
const audioResumeNeeded = ref(false);
let wasBackgrounded = false;
let audioResumeTimer = null;

function monitorMeetingAudio(sub, owner) {
  const update = (blocked) => {
    if (session !== owner) return;
    if (blocked) blockedSubscribers.add(sub);
    else blockedSubscribers.delete(sub);
    blockedAudioCount.value = blockedSubscribers.size;
    if (!blockedAudioCount.value) playbackError.value = '';
  };
  sub.on?.('audioBlocked', () => update(true));
  sub.on?.('audioUnblocked', () => update(false));
  sub.on?.('destroyed', () => update(false));
  update(sub.isAudioBlocked?.() === true);
}

async function enableMeetingAudio() {
  if (playbackBusy.value) return;
  playbackBusy.value = true;
  playbackError.value = '';
  try {
    // Must run directly from the click, before any await, for Safari autoplay.
    const playback = OTApi?.unblockAudio?.();
    // Autoplay recovery is local playback only. Keep every live subscription
    // and publisher intact, including training audio permissions.
    restoreListeningVolumes();
    const mediaPlayback = [...(stageEl.value?.querySelectorAll('video, audio') || [])]
      .filter(media => media.paused).map(media => media.play());
    await Promise.all([playback, ...mediaPlayback]);
    audioResumeNeeded.value = false;
    for (const sub of blockedSubscribers) {
      if (!sub.isAudioBlocked?.()) blockedSubscribers.delete(sub);
    }
    blockedAudioCount.value = blockedSubscribers.size;
    if (blockedAudioCount.value) playbackError.value = 'Meeting sound is still paused. Try enabling it again.';
  } catch {
    playbackError.value = 'Meeting sound could not start. Check your speaker output and try again.';
  } finally { playbackBusy.value = false; }
}
const pendingSubscriptions = new Map();
const availableStreams = new Map();
const subscriptionRetries = new Map();
function forgetStream(id) {
  availableStreams.delete(id);
  clearTimeout(subscriptionRetries.get(id)?.timer);
  subscriptionRetries.delete(id);
}
function retrySubscription(stream, owner) {
  const id = String(stream?.streamId || '');
  if (session !== owner || !availableStreams.has(id)) return;
  const previous = subscriptionRetries.get(id) || { attempts: 0 };
  if (previous.timer || previous.attempts >= 5) return;
  const attempts = previous.attempts + 1;
  const timer = setTimeout(() => {
    subscriptionRetries.set(id, { attempts });
    if (session !== owner || !availableStreams.has(id)) return;
    void subscribeToStream(stream);
  }, Math.min(1000 * 2 ** (attempts - 1), 10000));
  subscriptionRetries.set(id, { attempts, timer });
}
function reconcileSubscriptions() {
  for (const stream of availableStreams.values()) {
    if (!subscribers.has(String(stream.streamId)) && !isScreenStream(stream)) void subscribeToStream(stream);
  }
}
let screenSubscriber = null;
let pendingScreenStream = null;
let screenSubscriptionRevision = 0;
let pendingUnmuteAfterPublish = false;
let micToggleInFlight = false;

function releasePublisherAudioSource() {
  const tracks = new Set([
    ...(publisherAudioStream?.getTracks?.() || []),
    ...(publisherAudioTrack ? [publisherAudioTrack] : [])
  ]);
  for (const track of tracks) {
    try { track.stop(); } catch { /* ignore */ }
  }
  publisherAudioStream = null;
  publisherAudioTrack = null;
}

function isOwnStream(stream) {
  if (!session || !stream) return false;
  const localConn = session.connection?.connectionId;
  const streamConn = stream.connection?.connectionId;
  if (localConn && streamConn && localConn === streamConn) return true;
  // Fallback: publisher stream id when available
  try {
    if (publisher?.stream?.streamId && stream.streamId === publisher.stream.streamId) return true;
  } catch { /* ignore */ }
  return false;
}

function remoteMetaFromStream(stream) {
  let name = String(stream?.name || '').trim() || 'Participant';
  let profilePhotoUrl = '';
  let isInterviewCandidate = false;
  try {
    const data = stream.connection?.data;
    if (data) {
      const parsed = typeof data === 'string' ? JSON.parse(data) : (data || {});
      isInterviewCandidate = String(parsed.identity || '').startsWith('guest-iv-')
        || String(parsed.roleLabel || '').toLowerCase() === 'candidate';
      name = formatRemoteLabel(parsed);
      profilePhotoUrl = String(parsed.profilePhotoUrl || parsed.profile_photo_url || '').trim();
    }
  } catch { /* keep defaults */ }
  return {
    streamId: String(stream.streamId || ''),
    connectionId: connectionIdFrom(stream?.connection),
    participantKey: participantIdentity(stream?.connection).key,
    name,
    hasVideo: stream?.hasVideo !== false,
    hasAudio: stream?.hasAudio !== false,
    profilePhotoUrl,
    isInterviewCandidate
  };
}

function clearRemote() {
  subscribers.forEach((sub) => {
    try { session?.unsubscribe(sub); } catch { /* ignore */ }
  });
  subscribers.clear();
  remotes.value = [];
  remoteMediaEls.clear();
}

async function subscribeToStream(stream) {
  const streamId = String(stream?.streamId || '');
  const owner = session;
  if (!owner || !streamId || isOwnStream(stream) || pendingSubscriptions.has(streamId)) return;
  observeConnection(stream.connection, false);
  availableStreams.set(streamId, stream);
  pendingSubscriptions.set(streamId, owner);
  try {
    await subscribeStreamOnce(stream, owner);
  } catch (error) {
    console.warn('[VideoSessionRoom] subscription interrupted', error?.message);
    retrySubscription(stream, owner);
  } finally {
    if (pendingSubscriptions.get(streamId) === owner) pendingSubscriptions.delete(streamId);
  }
}

function trainingStreamPermission(stream) {
  if (!props.trainingPolicy) return {audio:true,video:true,proctor:true,primary:false};
  let metadata={};try{metadata=JSON.parse(stream?.connection?.data || '{}');}catch{}
  const id=Number(String(metadata.identity || '').replace(/^user-/,''));
  const proctor=(props.trainingPolicy.proctorIds || []).includes(id);
  return { proctor, primary:id===props.trainingPolicy.primaryId,
    audio:proctor || !props.trainingPolicy.muteAll || (props.trainingPolicy.approvedIds || []).includes(id),
    video:proctor || props.trainingPolicy.videoAllowed };
}
watch(()=>props.trainingPolicy, (policy, previous)=>{
  if (!policy) return;
  if (!policy.canUnmute && (previous?.canUnmute || publishAudio.value)) applyForceMuteLocal();
  if (!policy.proctor && !policy.videoAllowed && publishVideo.value) {
    publishVideo.value=false;try{publisher?.publishVideo(false);}catch{};broadcastCameraState(false);
  }
  for (const [id,sub] of subscribers) {
    const permission=trainingStreamPermission(availableStreams.get(id));
    try{
      if(sub.__trainingAudioAllowed!==permission.audio){sub.subscribeToAudio(permission.audio);sub.__trainingAudioAllowed=permission.audio;}
      if(sub.__trainingVideoAllowed!==permission.video){sub.subscribeToVideo(permission.video);sub.__trainingVideoAllowed=permission.video;}
    }catch{}
  }
}, {deep:true});

async function subscribeStreamOnce(stream, owner) {
  if (!session || !stream) return;
  if (isOwnStream(stream)) return;

  const screen = isScreenStream(stream);
  const streamId = String(stream.streamId || '');
  if (!streamId) return;

  if (screen) {
    if (props.trainingPolicy && !trainingStreamPermission(stream).proctor) return;
    if(props.screenShareHostRole&&isRestrictedScreenShare.value&&!isScreenShareHost(stream.connection)&&!shareGrantedFor(connectionIdFrom(stream.connection)))return;
    // Concurrent picker completions can race. Every client chooses the same
    // presenter, retaining the lead trainer's precedence over co-trainers.
    if (sharingScreen.value) {
      if (!screenStreamPrecedes(stream, localScreenStream())) return;
      stopScreenShare();
      showConnectionNotice('Another participant started sharing. Your screen share has stopped.');
    }
    const currentScreen = screenSubscriber?.stream || pendingScreenStream;
    if (currentScreen && !screenStreamPrecedes(stream, currentScreen)) return;
    pendingScreenStream = stream;
    const revision = ++screenSubscriptionRevision;
    if (screenSubscriber) {
      try { session.unsubscribe(screenSubscriber); } catch { /* ignore */ }
      screenSubscriber = null;
    }
    await nextTick();
    if (session !== owner || revision !== screenSubscriptionRevision || !availableStreams.has(streamId)) return;
    if (sharingScreen.value && !screenStreamPrecedes(stream, localScreenStream())) return;
    const targetEl = screenEl.value;
    if (!targetEl) return;
    targetEl.innerHTML = '';

    const doScreenSubscribe = () => {
      const sub = session.subscribe(
        stream,
        targetEl,
        {
          insertMode: 'append',
          width: '100%',
          height: '100%',
          fitMode: 'contain',
          subscribeToAudio: trainingStreamPermission(stream).audio,
          subscribeToVideo: trainingStreamPermission(stream).video,
          style: { buttonDisplayMode: 'off', nameDisplayMode: 'off' }
        },
        (err) => {
          if (session !== owner || !availableStreams.has(streamId)) return;
          if (err) {
            console.warn('[VideoSessionRoom] screen subscribe error', err?.message || err);
            screenSubscriber = null;
            try { owner.unsubscribe(sub); } catch { /* already gone */ }
            retrySubscription(stream, owner);
          } else {
            clearTimeout(subscriptionRetries.get(streamId)?.timer);
            subscriptionRetries.delete(streamId);
            forceMediaFill(targetEl);
          }
        }
      );
      screenSubscriber = sub;
      pendingScreenStream = null;
      monitorMeetingAudio(sub, owner);
    };
    doScreenSubscribe();
    hasScreenShare.value = true;
    screenShareLabel.value = String(stream?.name || 'Screen share');
    return;
  }

  // This app publishes one camera stream per connection. Replace any older
  // camera stream from that same connection so a rapid publisher handoff can
  // never leave two subscriber audio elements playing the same participant.
  const connectionId = connectionIdFrom(stream?.connection);
  const superseded = remotes.value.filter((remote) => (
    connectionId
    && remote.connectionId === connectionId
    && remote.streamId !== streamId
  ));
  for (const remote of superseded) {
    const oldSubscriber = subscribers.get(remote.streamId);
    if (oldSubscriber) {
      try { session.unsubscribe(oldSubscriber); } catch { /* ignore */ }
      subscribers.delete(remote.streamId);
    }
    forgetStream(remote.streamId);
    remoteMediaEls.delete(remote.streamId);
  }
  if (superseded.length) {
    const supersededIds = new Set(superseded.map((remote) => remote.streamId));
    remotes.value = remotes.value.filter((remote) => !supersededIds.has(remote.streamId));
  }

  if (subscribers.has(streamId)) return;

  // Add tile first so the media container exists and has real size.
  if (!remotes.value.some((r) => r.streamId === streamId)) {
    remotes.value = [...remotes.value, remoteMetaFromStream(stream)];
  } else {
    // Refresh mute/camera flags — streamCreated can race ahead of property events.
    setRemoteAudioState({
      streamId,
      connectionId: connectionIdFrom(stream?.connection),
      hasAudio: stream?.hasAudio !== false
    });
    setRemoteVideoState({
      streamId,
      connectionId: connectionIdFrom(stream?.connection),
      hasVideo: stream?.hasVideo !== false
    });
  }
  let targetEl = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop
    await nextTick();
    if (attempt > 0) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => requestAnimationFrame(() => r()));
    }
    targetEl = remoteMediaEls.get(streamId);
    if (targetEl) break;
  }
  if (!targetEl) {
    console.error('[VideoSessionRoom] remote media target missing', { streamId });
    retrySubscription(stream, owner);
    return;
  }

  if (session !== owner || subscribers.has(streamId) || !remotes.value.some((remote) => remote.streamId === streamId)) return;
  targetEl.innerHTML = '';
  const permission = trainingStreamPermission(stream);
  const sub = session.subscribe(
    stream,
    targetEl,
    {
      insertMode: 'append',
      width: '100%',
      height: '100%',
      fitMode: props.preserveVideoAspect ? 'contain' : 'cover',
      subscribeToAudio: permission.audio,
      subscribeToVideo: permission.video,
      audioVolume: remoteListeningVolume(remoteMetaFromStream(stream)),
      style: { buttonDisplayMode: 'off', nameDisplayMode: 'off' }
    },
    (err) => {
      if (err) {
        console.error('[VideoSessionRoom] subscribe error', err);
        if (session !== owner || !availableStreams.has(streamId)) return;
        const failed = subscribers.get(streamId);
        subscribers.delete(streamId);
        try { if (failed) owner.unsubscribe(failed); } catch { /* already gone */ }
        const remote = remotes.value.find(r => r.streamId === streamId);
        if (remote) remote.videoIssue = 'Reconnecting video…';
        retrySubscription(stream, owner);
        return;
      }
      if (session !== owner || !availableStreams.has(streamId)) return;
      clearTimeout(subscriptionRetries.get(streamId)?.timer);
      subscriptionRetries.delete(streamId);
      const remote = remotes.value.find(r => r.streamId === streamId);
      if (remote) remote.videoIssue = '';
      forceMediaFill(targetEl);
      try {
        sub.setAudioVolume?.(remoteListeningVolume(remoteMetaFromStream(stream)));
      } catch { /* ignore */ }
    }
  );

  sub.__trainingAudioAllowed = permission.audio;
  sub.__trainingVideoAllowed = permission.video;
  subscribers.set(streamId, sub);
  try { sub.setAudioVolume?.(remoteListeningVolume(remoteMetaFromStream(stream))); } catch { /* The SDK still owns playback. */ }
  monitorMeetingAudio(sub, owner);
  attachSubscriberAudioLevel(sub, streamId);
  // Authoritative snapshot after subscribe — don't wait for a later property event.
  setRemoteAudioState({
    streamId,
    connectionId: connectionIdFrom(stream?.connection),
    hasAudio: stream?.hasAudio !== false
  });
  sub.on?.('videoEnabled', () => {
    const remote = remotes.value.find(r => r.streamId === streamId);
    if (remote) remote.videoIssue = '';
    setRemoteVideoState({ streamId, hasVideo: true });
  });
  sub.on?.('videoDisabled', (event) => {
    // Quality fallback is local to this subscriber, not a camera-off event.
    if (!event?.reason || event.reason === 'publishVideo') {
      setRemoteVideoState({ streamId, hasVideo: false });
    } else {
      const remote = remotes.value.find(r => r.streamId === streamId);
      if (remote) remote.videoIssue = event.reason === 'codecNotSupported'
        ? 'Video format unavailable in this browser' : 'Video paused by connection quality; audio continues';
    }
  });
  sub.on?.('destroyed', () => {
    if (subscribers.get(streamId) !== sub) return;
    subscribers.delete(streamId);
    retrySubscription(stream, owner);
  });
  // Fallback: some SDK builds emit property changes instead of videoEnabled/Disabled.
  sub.on?.('streamPropertyChanged', (event) => {
    const changed = String(event?.changedProperty || event?.property || '').toLowerCase();
    if (changed === 'hasvideo' || changed === 'video') {
      const on = event?.newValue !== false && event?.newValue !== 0;
      setRemoteVideoState({ streamId, hasVideo: !!on });
    }
    if (changed === 'hasaudio' || changed === 'audio') {
      const on = event?.newValue !== false && event?.newValue !== 0;
      setRemoteAudioState({ streamId, hasAudio: !!on });
    }
  });
  sub.on?.('audioEnabled', () => {
    setRemoteAudioState({ streamId, hasAudio: true });
  });
  sub.on?.('audioDisabled', () => {
    setRemoteAudioState({ streamId, hasAudio: false });
  });
}

function clearScreenShareTile() {
  pendingScreenStream = null;
  ++screenSubscriptionRevision;
  hasScreenShare.value = false;
  screenShareLabel.value = '';

  if (screenSubscriber) {
    try { session?.unsubscribe(screenSubscriber); } catch { /* ignore */ }
    screenSubscriber = null;
  }
  if (screenEl.value) screenEl.value.innerHTML = '';
}

function isScreenStream(stream) {
  const vt = String(stream?.videoType || '').toLowerCase();
  if (vt === 'screen') return true;
  const name = String(stream?.name || '');
  return /\(screen\)/i.test(name);
}

function formatRemoteLabel(parsed = {}) {
  const roleRaw = String(parsed.roleLabel || parsed.role || '').trim().toLowerCase();
  let roleLabel = String(parsed.roleLabel || '').trim();
  if (!roleLabel) {
    if (roleRaw === 'supervisor') roleLabel = 'Supervisor';
    else if (roleRaw === 'supervisee' || roleRaw === 'participant') roleLabel = 'Supervisee';
    else if (roleRaw === 'presenter') roleLabel = 'Presenter';
    else if (roleRaw === 'guest') roleLabel = 'Guest';
  }
  const name = String(parsed.displayName || parsed.identity || '').trim() || 'Participant';
  if (roleLabel && name && roleLabel.toLowerCase() !== name.toLowerCase()) return `${roleLabel} · ${name}`;
  return name || roleLabel || 'Participant';
}

function looksLikeJwt(value) {
  return /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i.test(String(value || ''));
}

function stripSecrets(raw) {
  return String(raw || '')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9._-]+/gi, '[token]')
    .replace(/T1==[A-Za-z0-9+/=]+/gi, '[token]')
    .replace(/\bToken:\s*\S+/gi, 'Token: [redacted]');
}

function resolveProjectId() {
  const appId = String(props.applicationId || '').trim();
  const key = String(props.apiKey || '').trim();
  // Prefer Application ID (UUID). Reject account-style keys that are neither UUID nor numeric project keys.
  if (appId) return appId;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return key;
  if (/^[0-9]{6,12}$/.test(key)) return key;
  return '';
}

function isMicAccessError(err) {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  return name.includes('MEDIA_ACCESS') || ['NotAllowedError','NotFoundError','NotReadableError','OverconstrainedError','SecurityError'].includes(name)
    || /microphone|getUserMedia|NotAllowed|NotReadable|Could not start audio|failed to get access to your microphone/i.test(msg);
}

async function hasInterviewCamera() {
  try {
    const devices = await navigator.mediaDevices?.enumerateDevices?.();
    return devices ? devices.some(device => device.kind === 'videoinput') : true;
  } catch {
    return true; // Let Vonage check device availability if enumeration failed.
  }
}

function isInterviewCameraError(error) {
  // The interview captures audio separately, so only camera capture can fail here.
  return isMicAccessError(error)
    || ['OT_NO_VALID_CONSTRAINTS', 'OT_NO_DEVICES_FOUND', 'OT_HARDWARE_UNAVAILABLE'].includes(error?.name)
    || /video and audio was disabled|no video sources|requested device not found/i.test(error?.message || '');
}

function sanitizeVideoError(err) {
  if (err?.code === 'VIDEO_CONNECTION_WAIT_EXPIRED') return {message:err.message,kind:'timeout'};
  const name = String(err?.name || '');
  const code = err?.code != null ? Number(err.code) : null;
  const raw = stripSecrets(err?.message || err || 'Could not connect to the video session.');

  if (name === 'OT_AUTHENTICATION_ERROR' || code === 1004) {
    return {
      message:
        'Video authentication failed. The Application ID, session, and token must come from the same Vonage Application.',
      kind: 'auth'
    };
  }
  if (name === 'OT_INVALID_SESSION_ID' || code === 1005) {
    return {
      message: 'Video session ID is invalid. Try resetting the video room.',
      kind: 'session'
    };
  }
  if (looksLikeJwt(err?.message) || /Token:/i.test(String(err?.message || ''))) {
    return {
      message:
        'Video connection failed (credential mismatch). Confirm VONAGE_APPLICATION_ID matches the private key used to mint tokens.',
      kind: 'auth'
    };
  }
  if (isMicAccessError(err)) {
    return {
      message:
        'Could not access the microphone. Close other apps/tabs using the mic (or end an in-progress call), then tap Retry. You can also join muted.',
      kind: 'media'
    };
  }
  if (isPublishTimeoutError(err)) {
    return {
      message:
        'Could not start your camera and microphone in time. Tap Retry — this is usually a one-time stall on iPad.',
      kind: 'timeout'
    };
  }
  const cleaned = raw.length > 180 ? `${raw.slice(0, 180)}…` : raw;
  return { message: cleaned || 'Could not connect to the video session.', kind: 'other' };
}

const diagnosticHints = computed(() => {
  const hints = [];
  const d = props.diagnostics || {};
  const projectId = resolveProjectId();
  const token = String(props.token || '');

  if (!projectId) {
    hints.push('Missing Application ID from the server (check VONAGE_APPLICATION_ID).');
  } else if (!/^[0-9a-f-]{36}$/i.test(projectId) && !/^[0-9]+$/.test(projectId)) {
    hints.push(
      'Project ID does not look like an Application ID (UUID) or OpenTok project key — account API keys will not work.'
    );
  }
  if (d.applicationIdFormat === 'missing' || d.applicationIdPresent === false) {
    hints.push('Server reports VONAGE_APPLICATION_ID is not set.');
  }
  if (token && !token.startsWith('eyJ') && !token.startsWith('T1==')) {
    hints.push('Token format is unexpected (expected JWT for Vonage unified apps).');
  }
  if (d.tokenFormat === 'jwt' && projectId && !/^[0-9a-f-]{36}$/i.test(projectId)) {
    hints.push('JWT tokens require the Application ID (UUID), not the account API key.');
  }
  if (errorMeta.value?.kind === 'auth') {
    hints.push(
      'If you recently rotated Vonage keys or use a shared DB across environments, click “Reset video room”.'
    );
    hints.push(
      'In Vonage Dashboard → Applications: enable Video, and use that app’s ID + matching private key.'
    );
  }
  return hints.slice(0, 4);
});

async function connect() {
  disconnect(false);
  const attempt = createVideoConnectAttempt();
  connectAttempt = attempt;
  const current = () => connectAttempt === attempt && !attempt.canceled;
  aloneTimedOut.value = false;
  errorMessage.value = '';
  errorMeta.value = null;
  const projectId = resolveProjectId();
  if (!projectId || !props.sessionId || !props.token) {
    errorMessage.value = 'Video credentials are missing. Check that video is configured.';
    errorMeta.value = { kind: 'config' };
    emit('error', new Error(errorMessage.value));
    return;
  }

  connecting.value = true;
  try {
    const mod = await attempt.wait(() => import('@vonage/client-sdk-video'), 'Loading video');
    const OT = mod?.default || mod;
    videoSdk = OT;
    if (!OT?.initSession) {
      throw new Error('Vonage Video client SDK failed to load.');
    }
    OTApi = OT;
    connecting.value = true;
    // Vonage Video JWT tokens: first arg must be Application ID (not account API key).
    session = OT.initSession(projectId, props.sessionId);
    const connectingSession = session;
    const on = (event, handler) => connectingSession.on(event, (...args) => {
      if (current() && session === connectingSession) handler(...args);
    });

    on('connectionCreated', (event) => observeConnection(event.connection));
    on('connectionDestroyed', (event) => {
      const id = connectionIdFrom(event.connection);
      const previous = roomConnections.get(id);
      roomConnections.delete(id);
      updateAloneWait();
      if (previous && ![...roomConnections.values()].some(c => participantIdentity(c).key === participantIdentity(previous).key)) {
        const person = participantIdentity(previous);
        showConnectionNotice(`${person.name} left the meeting.`);
        playLeaveChime();
        emit('participant-left', { displayName: person.name, connectionId: id });
      }
    });
    on('streamCreated', (event) => {
      observeConnection(event.stream?.connection);
      void subscribeToStream(event.stream).then(() => {
        // New peer may have missed our earlier mic_state signal — nudge them.
        if (session === connectingSession && event.stream?.connection && !isOwnStream(event.stream)) {
          rebroadcastLocalMediaState(event.stream.connection);
        }
        emit('stream-created', event);
      });
    });

    // Authoritative camera/mic flips — more reliable than subscriber-only events across SDK builds.
    on('streamPropertyChanged', (event) => {
      const stream = event?.stream;
      if (!stream || isOwnStream(stream) || isScreenStream(stream)) return;
      const changed = String(event?.changedProperty || '').toLowerCase();
      const streamId = String(stream.streamId || '');
      const connectionId = connectionIdFrom(stream.connection);
      if (changed === 'hasvideo') {
        const on = event?.newValue !== false && event?.newValue !== 0;
        setRemoteVideoState({ streamId, connectionId, hasVideo: !!on });
      } else if (changed === 'hasaudio') {
        const on = event?.newValue !== false && event?.newValue !== 0;
        setRemoteAudioState({ streamId, connectionId, hasAudio: !!on });
      }
    });

    on('streamDestroyed', (event) => {
      const stream = event.stream;
      const streamId = String(stream?.streamId || '');
      forgetStream(streamId);
      screenShareEndWaiters.get(streamId)?.(true);
      // Ignored attendee/co-trainer shares can end while the lead trainer is still
      // presenting. Only clear the screen subscription that actually ended.
      if (screenSubscriber && String(screenSubscriber.stream?.streamId || '') === streamId) {
        clearScreenShareTile();
      } else if (streamId && !isScreenStream(stream)) {
        const sub = subscribers.get(streamId);
        if (sub) {
          try { session?.unsubscribe(sub); } catch { /* ignore */ }
          subscribers.delete(streamId);
        }
        const gone = remotes.value.find((r) => r.streamId === streamId);
        remotes.value = remotes.value.filter((r) => r.streamId !== streamId);
        remoteMediaEls.delete(streamId);
        if (gone?.connectionId) setHandState(gone.connectionId, false);

      }
      emit('stream-destroyed', event);
    });

    // Signals are refresh hints only; permissions still come from the API.
    on('signal:workspace_changed',()=>emit('workspace-changed'));
    on('signal:training_state_changed', () => {
      if (props.trainingPolicy) emit('training-state-changed');
    });

    on('sessionReconnecting', () => {
      emit('connection-status', { event: 'reconnecting' });
      showConnectionNotice('Connection interrupted. Trying to reconnect…');
    });
    on('sessionReconnected', () => {
      emit('connection-status', { event: 'reconnected' });
      showConnectionNotice('Connection restored.');
      reconcileSubscriptions();
      handleVisibilityResume();
    });
    const connectedSession = session;
    on('sessionDisconnected', (event) => {
      if (intentionallyDisconnectedSessions.has(connectedSession)) {
        intentionallyDisconnectedSessions.delete(connectedSession);
        return;
      }
      connecting.value = false;
      sessionReady.value = false;
      transportConnected.value = false;
      emit('disconnected', { reason: event?.reason || 'unknown' });
    });

    // Host/server broadcasts this when the meeting is marked completed.
    on('signal:meeting_ended', (event) => {
      // Clinical closure is enforced by the backend. A participant signal is not authority to end it.
      if (props.serverManagedEnd) return;
      let payload = null;
      try {
        payload = event?.data ? JSON.parse(event.data) : null;
      } catch {
        payload = { raw: event?.data || null };
      }
      emit('meeting-ended', payload);
      try {
        // Parent handles navigation via meeting-ended; avoid a second disconnected race.
        disconnect(false);
      } catch { /* ignore */ }
    });

    // Interviewers end guest access: interviewee is signaled/disconnected; hosts stay in.
    on('signal:interview_guest_ended', (event) => {
      let payload = null;
      try {
        payload = event?.data ? JSON.parse(event.data) : null;
      } catch {
        payload = { raw: event?.data || null };
      }
      emit('interview-guest-ended', payload);
    });

    on('signal:hand_raised', (event) => {
      let payload = {};
      try { payload = event?.data ? JSON.parse(event.data) : {}; } catch { /* ignore */ }
      const connId = String(payload.connectionId || event?.from?.connectionId || '').trim();
      if (!connId) return;
      const raised = !!payload.raised;
      setHandState(connId, raised, payload.displayName || '');
      if (connId === localConnectionId()) localHandRaised.value = raised;
    });

    on('signal:reaction', (event) => {
      if (!sessionReady.value) return;
      let payload = {};
      try { payload = event?.data ? JSON.parse(event.data) : {}; } catch { /* ignore */ }
      const fromSelf = String(event?.from?.connectionId || '') === localConnectionId();
      if (fromSelf) return;
      if (!payload.emoji) return;
      pushFloatingReaction({
        emoji: payload.emoji,
        displayName: payload.displayName || 'Someone'
      });
      emit('reaction', payload);
    });

    on('signal:screen_share_takeover', (event) => {
      // This request only stops this participant's current presentation. It
      // cannot turn media on, grant permissions, or end the meeting.
      let data;
      try { data = JSON.parse(event?.data || '{}'); } catch { return; }
      const from = connectionIdFrom(event?.from);
      const target = String(data.streamId || '');
      if (!from || from === localConnectionId() || !roomConnections.has(from)) return;
      if (!sharingScreen.value || target !== String(screenPublisher?.stream?.streamId || '')) return;
      if (props.trainingPolicy) {
        const permission = trainingStreamPermission({ connection: event.from });
        if (!permission.proctor || (props.trainingPolicy.userId === props.trainingPolicy.primaryId && !permission.primary)) return;
      } else if (isRestrictedScreenShare.value && !screenShareGrants.value[from]) {
        let metadata = {};
        try { metadata = JSON.parse(event.from.data || '{}'); } catch { return; }
        if (!/^(host|co-?host|supervisor|presenter|interviewer)$/i.test(String(metadata.roleLabel || ''))) return;
      }
      stopScreenShare();
      showConnectionNotice(`${cleanPersonName(participantIdentity(event.from).name) || 'Another participant'} is taking over screen sharing.`);
    });
    on('signal:screen_share_grant', (event) => {
      if (props.trainingPolicy) return;
      if(props.screenShareHostRole&&!isScreenShareHost(event.from))return;
      let data = {};
      try { data = JSON.parse(event?.data || '{}'); } catch { data = {}; }
      const target = String(data.connectionId || '').trim();
      const me = localConnectionId();
      if (target && me && target === me) {
        applyScreenShareGrantLocal(!!data.granted);
      }
      if (data.connectionId) {
        const next = { ...screenShareGrants.value };
        if (data.granted) next[String(data.connectionId)] = true;
        else delete next[String(data.connectionId)];
        screenShareGrants.value = next;
      }
    });
    on('signal:force_mute', (event) => {
      if (props.trainingPolicy) return;
      let payload = {};
      try { payload = event?.data ? JSON.parse(event.data) : {}; } catch { /* ignore */ }
      const target = String(payload.targetConnectionId || '').trim();
      const me = localConnectionId();
      if (target && me && target === me) applyForceMuteLocal();
    });

    on('signal:mic_state', (event) => {
      let payload = {};
      try { payload = event?.data ? JSON.parse(event.data) : {}; } catch { /* ignore */ }
      const connId = String(payload.connectionId || event?.from?.connectionId || '').trim();
      if (!connId || connId === localConnectionId()) return;
      if (typeof payload.hasAudio === 'boolean') {
        setRemoteAudioByConnection(connId, payload.hasAudio, payload.displayName || '');
      }
    });

    on('signal:mic_lock', () => {
      if (props.trainingPolicy) return;
      micLockedByHost.value = true;
      forceMutedByHost.value = false;
      if (publishAudio.value) {
        publishAudio.value = false;
        try { publisher?.publishAudio?.(false); } catch { /* ignore */ }
        broadcastMicState(false);
        setSpeaking('local', false);
        localMicLevel.value = 0;
      }
    });

    on('signal:mic_unlock', () => {
      if (props.trainingPolicy) return;
      micLockedByHost.value = false;
    });

    // Peer joined or missed a toggle — reply with our current mic/camera flags.
    on('signal:media_state_request', () => {
      rebroadcastLocalMediaState();
    });

    on('signal:camera_state', (event) => {
      let payload = {};
      try { payload = event?.data ? JSON.parse(event.data) : {}; } catch { /* ignore */ }
      const connId = String(payload.connectionId || event?.from?.connectionId || '').trim();
      if (!connId || connId === localConnectionId()) return;
      if (typeof payload.hasVideo === 'boolean') {
        setRemoteVideoByConnection(connId, payload.hasVideo);
      }
    });

    on('signal:transcript_control', (event) => {
      let payload = {};
      try { payload = event?.data ? JSON.parse(event.data) : {}; } catch { /* ignore */ }
      emit('transcript-control', payload);
    });

    on('signal:cohost_grant', (event) => {
      if (props.trainingPolicy) return;
      // Received by everyone; only act if it targets this connection.
      let payload = {};
      try { payload = event?.data ? JSON.parse(event.data) : {}; } catch { /* ignore */ }
      const myConnId = session?.connection?.connectionId;
      if (payload.connectionId && myConnId && payload.connectionId === myConnId) {
        emit('cohost-granted', { name: payload.name });
      }
    });

    await attempt.wait(() => new Promise((resolve, reject) => {
      connectingSession.connect(props.token, (err) => { if (current()) err ? reject(err) : resolve(); });
    }), 'Connecting to video');

    transportConnected.value = true;
    emit('connection-status',{event:'transport-connected'});
    await nextTick();
    const publisherMountEl = localMediaStageEl.value || localPublisherHostEl.value;
    if (publisherMountEl) publisherMountEl.innerHTML = '';
    voiceIsolationStatus.value = props.lobbyMode ? '' : 'processing';

    const buildPublisherOpts = (withAudio, captureAudio) => {
      const mainRoom = !props.lobbyMode;
      const audioProcessing = nativeAudioConstraints(navigator.mediaDevices, { autoGainControl: automaticMicLevel.value, noiseReduction: !basicMicrophoneAudio.value });
      const opts = {
        insertMode: 'append',
        width: '100%',
        height: '100%',
        // Camera previews use the same fill mode as remote camera tiles.
        fitMode: props.preserveVideoAspect ? 'contain' : 'cover',
        publishAudio: mainRoom && !!withAudio && !micLockedByHost.value,
        publishVideo: publishVideo.value && (!props.trainingPolicy || props.trainingPolicy.proctor || props.trainingPolicy.videoAllowed),
        name: props.localName,
        mirror: true,
        style: { buttonDisplayMode: 'off', nameDisplayMode: 'off' },
        disableAudioProcessing: false,
        ...audioProcessing
      };
      // Do not attach Vonage advancedNoiseSuppression at initPublisher — the
      // TfLite WASM model can exceed the SDK publish timeout and crash iPad.
      if (!captureAudio) opts.audioSource = null;
      return opts;
    };

    const createPublisher = async (withAudio, captureAudio, track, captureVideo = true) => {
      const options = buildPublisherOpts(withAudio, captureAudio);
      if (props.interviewRoom || props.renewCredentials) options.audioSource = track || null;
      if (!captureVideo) {
        options.videoSource = null;
        options.publishVideo = false;
      }
      const pub = await attempt.wait(() => new Promise((resolve, reject) => {
        let nextPublisher;
        nextPublisher = OT.initPublisher(
          publisherMountEl,
          options,
          (err) => { queueMicrotask(() => {
            if (!current()) return;
            if (err) {
              console.error('[VideoSessionRoom] publisher error', err);
              pendingConnectPublishers.delete(nextPublisher);
              try { nextPublisher.destroy(); } catch { /* ignore */ }
              reject(err);
              return;
            }
            forceMediaFill(publisherMountEl);
            silenceLocalPublisherMedia(publisherMountEl);
            resolve(nextPublisher);
          }); }
        );
        pendingConnectPublishers.add(nextPublisher);
      }), 'Starting camera and microphone', props.renewCredentials ? 15000 : undefined);
      if (!current()) return null;
      pub?.on?.('videoElementCreated', (event) => {
        silenceLocalPublisherMedia(event?.element || event?.videoElement || null);
        silenceLocalPublisherMedia(publisherMountEl);
      });
      try {
        silenceLocalPublisherMedia(mediaElement(pub));
        silenceLocalPublisherMedia(publisherMountEl);
      } catch { /* ignore */ }
      publisherAudioStream = null;
      publisherAudioTrack = captureAudio ? (pub?.getAudioSource?.() || null) : null;
      return pub;
    };

    const publishLocal = async (withAudio, { captureAudio = !props.lobbyMode } = {}) => {
      let capture;
      try {
        let track = null;
        if ((props.interviewRoom || props.renewCredentials) && captureAudio) {
          try {
            track = await attempt.wait(() => {
              capture = beginInterviewMicrophone();
              return capture.track;
            }, 'Starting microphone', props.renewCredentials ? 15000 : undefined);
          } catch (error) {
            if (!props.renewCredentials || (!isMicAccessError(error) && error.code !== 'VIDEO_CONNECTION_WAIT_EXPIRED')) throw error;
            discardInterviewMicrophone(capture);
            capture = null;
            publishAudio.value = false;
            audioProblem.value = 'Your microphone is off. Allow it in your browser, then choose Rejoin to connect audio. Your shared lesson is available.';
            return null;
          }
        }
        if (!current()) return null;
        let cameraAvailable = !(props.interviewRoom || props.renewCredentials) || await attempt.wait(hasInterviewCamera, 'Checking camera');
        if (!current()) return null;
        let pub;
        if (cameraAvailable) {
          try {
            pub = await createPublisher(withAudio, captureAudio, track);
          } catch (error) {
            if (!(props.interviewRoom || props.renewCredentials) || !isInterviewCameraError(error)) throw error;
            cameraAvailable = false;
          }
        }
        if (!current()) return null;
        if (!cameraAvailable) {
          interviewCameraUnavailable.value = true;
          publishVideo.value = false;
          // With no local sources, keep the connected session as a listener.
          if (!track) return null;
          pub = await createPublisher(withAudio, captureAudio, track, false);
        }
        if (!current()) return null;
        await attempt.wait(() => new Promise((resolve, reject) => {
          connectingSession.publish(pub, (err) => {
            if (!current()) return;
            if (err) {
              pendingConnectPublishers.delete(pub);
              try { pub.destroy(); } catch { /* ignore */ }
              releasePublisherAudioSource();
              reject(err);
              return;
            }
            resolve();
          });
        }), 'Joining with camera and microphone');
        if (!current()) return;
        if (capture) useInterviewMicrophone(capture);
        return pub;
      } catch (error) {
        if (capture) discardInterviewMicrophone(capture);
        throw error;
      }
    };

    try {
      const joinedPublisher = await publishLocal(publishAudio.value, { captureAudio: !props.lobbyMode });
      if (!current()) return;
      publisher = joinedPublisher;
      pendingConnectPublishers.delete(publisher);
      // A muted main-room publisher still owns one native mic track, so unmute
      // is a simple track enable and never needs a camera/publisher restart.
      needsAudioSourceAttach.value = !props.lobbyMode && !publisher?.getAudioSource?.();
    } catch (publishErr) {
      if (!current()) return;
      if (publishErr?.code === 'VIDEO_CONNECTION_WAIT_EXPIRED') throw publishErr;
      if (!props.lobbyMode && isPublishTimeoutError(publishErr)) {
        console.warn('[VideoSessionRoom] publish timed out; retrying without extra audio processing', publishErr?.message || publishErr);
        if (publisherMountEl) publisherMountEl.innerHTML = '';
        const retriedPublisher = await publishLocal(publishAudio.value, { captureAudio: !props.lobbyMode });
        if (!current()) return;
        publisher = retriedPublisher;
        pendingConnectPublishers.delete(publisher);
        needsAudioSourceAttach.value = !publisher?.getAudioSource?.();
        showMicHint('Joined after a slow media start. Tap the mic if you are still muted.');
      } else if (!props.lobbyMode && isMicAccessError(publishErr)) {
        // iOS often fails when another tab/app holds the mic — join muted instead of hard-failing.
        console.warn('[VideoSessionRoom] mic publish failed; retrying muted', publishErr?.message || publishErr);
        if (publisherMountEl) publisherMountEl.innerHTML = '';
        publishAudio.value = false;
        automuteNoticeVisible.value = false;
        needsAudioSourceAttach.value = true;
        const mutedPublisher = await publishLocal(false, { captureAudio: false });
        if (!current()) return;
        publisher = mutedPublisher;
        pendingConnectPublishers.delete(publisher);
        interviewMicUnavailable.value = props.interviewRoom;
        audioProblem.value = props.interviewRoom
          ? `${publisher ? 'Joined without a microphone.' : 'You joined in listen-only mode.'} ${INTERVIEW_MIC_REJOIN_HINT}`
          : 'Joined without a microphone. Check browser permission and your selected input, then unmute.';
      } else {
        throw publishErr;
      }
    }
    if (pendingUnmuteAfterPublish) {
      pendingUnmuteAfterPublish = false;
      if (!micLockedByHost.value && !interviewMicUnavailable.value) {
        publishAudio.value = true;
        automuteNoticeVisible.value = false;
        try {
          if (needsAudioSourceAttach.value) {
            await addPublisherAudioWithoutRestartingCamera();
          }
          publisher.publishAudio(true);
          broadcastMicState(true);
        } catch (e) {
          publishAudio.value = false;
          broadcastMicState(false);
          audioProblem.value = 'Could not start the microphone. Others cannot hear you.';
          console.warn('[VideoSessionRoom] pending unmute failed', e?.message || e);
        }
      }
    }
    monitorMicrophone();
    void refreshMicrophones();
    monitorPublisherMicrophone(publisher, session);
    publisher?.on?.('audioInputDeviceChanged', () => { monitorMicrophone(); void refreshMicrophones(); });
    attachPublisherAudioLevel();
    voiceIsolationStatus.value = props.lobbyMode ? '' : 'processing';
    if (!props.lobbyMode) {
      try { await attempt.wait(() => enhanceLocalPublisherAudio(), 'Preparing microphone audio'); }
      catch (error) { if (!current()) return; showMicHint('Joined with basic microphone audio.'); }
      // Keep the published track stable; processing is configured once per source.
    } else {
      refreshAudioEnhancementStatus(publisher);
    }
    await syncLocalVideoPresentation();
    if (!current()) return;
    // Catch streams that were already in the session before our listener ran.
    // Never subscribe to our own published stream (that caused “two of me”).
    try {
      const existing = session.streams;
      const list = [];
      if (existing && typeof existing.forEach === 'function') {
        existing.forEach((stream) => list.push(stream));
      } else if (existing && typeof existing === 'object') {
        list.push(...Object.values(existing));
      }
      for (const stream of list) {
        if (!isOwnStream(stream)) void subscribeToStream(stream);
      }
    } catch (e) {
      console.warn('[VideoSessionRoom] existing stream subscribe failed', e);
    }

    connecting.value = false;
    sessionReady.value = true;
    // Seed peers with our mic/camera state after we're fully connected.
    rebroadcastLocalMediaState();
    sendSessionSignal('media_state_request', { connectionId: localConnectionId() });
    setTimeout(() => rebroadcastLocalMediaState(), 400);
    setTimeout(() => rebroadcastLocalMediaState(), 1200);
    emit('connected');
  } catch (err) {
    if (!current()) return;
    console.error('[VideoSessionRoom] connect failed', {
      name: err?.name,
      code: err?.code,
      message: stripSecrets(err?.message)
    });
    connecting.value = false;
    sessionReady.value = false;
    disconnect(false);
    const sanitized = sanitizeVideoError(err);
    errorMessage.value = sanitized.message;
    errorMeta.value = sanitized;
    emit('connection-status',{event:'connection-error',message:sanitized.message});
    emit('error', err);
  }
}

function stopScreenShare() {
  ++screenShareAttempt;
  screenShareStarting.value = false;
  screenPublisherHost?.remove();
  screenPublisherHost = null;
  const stoppedPublisher = screenPublisher;
  const wasSharing = sharingScreen.value;
  // Clear ownership first: destroy() can synchronously fire mediaStopped.
  screenPublisher = null;
  sharingScreen.value = false;
  if (stoppedPublisher) {
    try { session?.unpublish(stoppedPublisher); } catch { /* already stopped */ }
    try { stoppedPublisher.destroy(); } catch { /* already stopped */ }
  }
  // A canceled picker must never remove someone else's active screen.
  if (wasSharing && !screenSubscriber) clearScreenShareTile();
}

function localScreenStream() {
  return { ...screenPublisher?.stream, connection: session?.connection, localScreen: true };
}
function screenStreamPrecedes(candidate, current) {
  if (props.trainingPolicy) {
    const primary = stream => stream.localScreen
      ? props.trainingPolicy.userId === props.trainingPolicy.primaryId
      : trainingStreamPermission(stream).primary;
    if (primary(candidate) !== primary(current)) return primary(candidate);
  }
  const id = stream => String(stream?.streamId || connectionIdFrom(stream?.connection));
  return id(candidate) < id(current);
}

function remoteScreenStreams() {
  return [...availableStreams.values()].filter(stream => isScreenStream(stream) && !isOwnStream(stream)
    && (!props.trainingPolicy || trainingStreamPermission(stream).proctor));
}

function waitForScreenShareEnd(stream, owner) {
  const id = String(stream.streamId || '');
  if (!availableStreams.has(id)) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = (ended) => {
      clearTimeout(timer);
      screenShareEndWaiters.delete(id);
      resolve(ended && session === owner);
    };
    const timer = setTimeout(() => finish(false), 6000);
    screenShareEndWaiters.set(id, finish);
    if (!sendSessionSignal('screen_share_takeover', { streamId: id }, stream.connection)) finish(false);
  });
}

async function toggleScreenShare() {
  if (!session || !sessionReady.value) {
    showConnectionNotice('Connect to the session before sharing your screen.');
    return;
  }
  if (screenShareStarting.value) return;
  if (sharingScreen.value) {
    stopScreenShare();
    return;
  }
  if (!effectiveCanShareScreen.value) {
    showConnectionNotice('Ask the host or co-host to allow you to share your screen.');
    return;
  }
  const existingScreens = remoteScreenStreams();
  if (props.trainingPolicy && props.trainingPolicy.userId !== props.trainingPolicy.primaryId
    && existingScreens.some(stream => trainingStreamPermission(stream).primary)) {
    showConnectionNotice('The lead trainer is sharing. Wait until they finish to share your screen.');
    return;
  }
  if (existingScreens.length && !window.confirm('End the other person’s screen share and share your screen?')) return;
  const confirmedIds = new Set(existingScreens.map(stream => String(stream.streamId)));
  const owner = session;
  const attempt = ++screenShareAttempt;
  screenShareStarting.value = true;
  try {
    // Safari needs capture to begin directly in the click handler. Confirm is
    // synchronous; do not await network requests before opening its picker.
    const OT = videoSdk;
    if (!OT) throw new Error('Reconnect to the session before sharing your screen.');
    const offscreen = document.createElement('div');
    screenPublisherHost = offscreen;
    offscreen.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;';
    document.body.appendChild(offscreen);
    await new Promise((resolve, reject) => {
      screenPublisher = OT.initPublisher(
        offscreen,
        {
          videoSource: 'screen',
          publishAudio: false,
          name: `${props.localName || 'You'} (screen)`,
          insertMode: 'append',
          width: '100%',
          height: '100%',
          fitMode: 'contain',
          style: { buttonDisplayMode: 'off', nameDisplayMode: 'off' }
        },
        (err) => (err ? reject(err) : resolve())
      );
    });
    if (attempt !== screenShareAttempt || session !== owner) return;
    screenPublisher.on('mediaStopped', () => { if (attempt === screenShareAttempt) stopScreenShare(); });
    const currentScreens = remoteScreenStreams();
    if (currentScreens.some(stream => !confirmedIds.has(String(stream.streamId)))) {
      throw new Error('Someone started sharing while you chose a screen. Click Share screen again to confirm taking over.');
    }
    // Do not interrupt the existing presenter if the picker is canceled. Once
    // capture is ready, wait for the SDK to confirm the prior stream has ended.
    const ended = await Promise.all(currentScreens.map(stream => waitForScreenShareEnd(stream, owner)));
    if (attempt !== screenShareAttempt || session !== owner) return;
    if (ended.some(value => !value) || remoteScreenStreams().length) {
      throw new Error('The other screen share has not ended. Ask the presenter to stop sharing, then try again.');
    }
    await new Promise((resolve, reject) => {
      owner.publish(screenPublisher, (err) => (err ? reject(err) : resolve()));
    });
    if (attempt !== screenShareAttempt || session !== owner) return;
    // A second publisher may appear during the publish acknowledgement. Pick
    // the same winner as every receiver, including the training lead priority.
    const concurrentScreens = remoteScreenStreams();
    const winner = concurrentScreens.find(stream => screenStreamPrecedes(stream, localScreenStream()));
    if (winner) {
      stopScreenShare();
      await subscribeToStream(winner);
      showConnectionNotice('Another participant started sharing first. Click Share screen to request taking over.');
      return;
    }
    if (screenSubscriber) {
      try { owner.unsubscribe(screenSubscriber); } catch { /* already gone */ }
      screenSubscriber = null;
    }
    pendingScreenStream = null;
    ++screenSubscriptionRevision;
    sharingScreen.value = true;
    hasScreenShare.value = true;
    screenShareLabel.value = `${props.localName || 'You'} (screen)`;
    await nextTick();
    reparentMediaElement(mediaElement(screenPublisher), screenEl.value);
    silenceLocalPublisherMedia(screenEl.value);
    screenPublisherHost?.remove();
    screenPublisherHost = null;
  } catch (err) {
    if (attempt !== screenShareAttempt || session !== owner) return;
    console.error('[VideoSessionRoom] screen share failed', err);
    stopScreenShare();
    const name = String(err?.name || '');
    const msg = String(err?.message || '');
    if (/InvalidAccess|InvalidState/.test(name)) {
      showConnectionNotice('Click Share screen again while this session tab is active.');
      return;
    }
    showConnectionNotice(name.includes('MEDIA_ACCESS') || /permission|denied|blocked|NotAllowed/i.test(msg)
      ? 'Screen share was blocked. Allow screen sharing in your browser, then try again.'
      : (msg || 'Could not share your screen.'));
  } finally {
    if (attempt === screenShareAttempt) screenShareStarting.value = false;
  }
}

function disconnect(emitEvent = true) {
  localShareGranted.value=false;screenShareGrants.value={};
  connectAttempt?.cancel();
  connectAttempt = null;
  for (const capture of pendingInterviewMicrophones) discardInterviewMicrophone(capture);
  interviewMicrophone?.stop();
  interviewMicrophone = null;
  for (const pub of pendingConnectPublishers) { try { pub?.destroy(); } catch {} }
  pendingConnectPublishers.clear();
  for (const finish of screenShareEndWaiters.values()) finish(false);
  blockedSubscribers.clear();
  blockedAudioCount.value = 0;
  audioResumeNeeded.value = false;
  clearTimeout(audioResumeTimer);
  playbackError.value = '';
  transportConnected.value = false;
  clearInterval(waitTimer);
  roomConnections.clear();
  waitPolicy.reset();
  aloneWait.value = { phase: 'inactive' };
  try {
    clearTimeout(microphoneRecoveryTimer);
    microphoneRecoveryTimer = null;
    microphoneRecoveryAttempts = 0;
    stopMonitoringMicrophone();
    monitoredAudioTrack = null;
    audioProblem.value = '';
    interviewCameraUnavailable.value = false;
    interviewMicUnavailable.value = false;
    clearFloatingReactions();
    resetStagePagination();
    stopScreenShare();
    clearScreenShareTile();
    sessionReady.value = false;
    if (publisher) {
      try {
        session?.unpublish(publisher);
      } catch {
        /* ignore */
      }
      try {
        publisher.destroy();
      } catch {
        /* ignore */
      }
      publisher = null;
    }
    releasePublisherAudioSource();
    subscribers.forEach((sub) => {
      try {
        session?.unsubscribe(sub);
      } catch {
        /* ignore */
      }
    });
    subscribers.clear();
    if (session) {
      try {
        intentionallyDisconnectedSessions.add(session);
        session.disconnect();
      } catch {
        /* ignore */
      }
      session = null;
    }
    if (localMediaStageEl.value) localMediaStageEl.value.innerHTML = '';
    if (localPublisherHostEl.value) localPublisherHostEl.value.innerHTML = '';
    clearRemote();
    pendingSubscriptions.clear();
    for (const id of availableStreams.keys()) forgetStream(id);
    speakingByKey.value = {};
    speakerTracker.clear();
    voiceIsolationStatus.value = '';
    needsAudioSourceAttach.value = false;
    forceMutedByHost.value = false;
    micLockedByHost.value = false;
    micActionHint.value = '';
    if (micHintTimer) {
      clearTimeout(micHintTimer);
      micHintTimer = null;
    }
    connectionNotice.value = '';
    if (connectionNoticeTimer) {
      clearTimeout(connectionNoticeTimer);
      connectionNoticeTimer = null;
    }
    for (const timer of camOffDebounceTimers.values()) clearTimeout(timer);
    camOffDebounceTimers.clear();
    micToggleInFlight = false;
  } finally {
    connecting.value = false;
    if (emitEvent) emit('disconnected');
  }
}

function dismissAutomuteNotice() {
  automuteNoticeVisible.value = false;
}

function dismissAutomuteAndUnmute() {
  automuteNoticeVisible.value = false;
  if (publishAudio.value) return;
  if (interviewMicUnavailable.value) {
    showMicHint(INTERVIEW_MIC_REJOIN_HINT);
    return;
  }
  if (!publisher) {
    pendingUnmuteAfterPublish = true;
    showMicHint('Unmuting as soon as the room is ready…');
    return;
  }
  void toggleMic();
}

function showMicHint(message) {
  micActionHint.value = String(message || '').trim();
  if (micHintTimer) clearTimeout(micHintTimer);
  if (!micActionHint.value) return;
  micHintTimer = setTimeout(() => {
    micActionHint.value = '';
    micHintTimer = null;
  }, 6000);
}

const microphoneDevices = ref([]);
const selectedMicrophoneId = ref('default');
const audioDeviceBusy = ref(false);
const audioProblem = ref('');
let monitoredAudioTrack = null;
let microphoneRecoveryTimer = null;
let microphoneRecoveryAttempts = 0;

function reportMicrophone(event, reason) {
  emit('connection-status', { event, reason, microphoneOn: !!publishAudio.value,
    processingMode: basicMicrophoneAudio.value ? 'basic' : 'enhanced' });
}

function monitorPublisherMicrophone(activePublisher, owner) {
  const current = () => publisher === activePublisher && session === owner;
  let interrupted = false;
  activePublisher?.on?.('audioAcquisitionProblem', () => {
    if (!current() || props.lobbyMode || !publishAudio.value || micLockedByHost.value) return;
    if (interrupted) return;
    interrupted = true;
    audioProblem.value = 'Your microphone stopped sending audio. Other participants may not hear you.';
    reportMicrophone('microphone-problem', 'capture-stalled');
    if (microphoneRecoveryTimer || microphoneRecoveryAttempts >= 1) return;
    // Give transient device switches time to settle. Only one automatic attempt
    // per publisher; persistent failures stay visible and require a user action.
    microphoneRecoveryTimer = setTimeout(() => {
      microphoneRecoveryTimer = null;
      if (!current() || !publishAudio.value || micLockedByHost.value || audioDeviceBusy.value || micToggleInFlight) return;
      microphoneRecoveryAttempts += 1;
      void changeMicrophone(selectedMicrophoneId.value, { automatic: true });
    }, 3000);
  });
  activePublisher?.on?.('audioAcquisitionProblemResolved', () => {
    if (!current() || !interrupted) return;
    interrupted = false;
    clearTimeout(microphoneRecoveryTimer);
    microphoneRecoveryTimer = null;
    if (audioProblem.value.startsWith('Your microphone stopped sending audio')) audioProblem.value = '';
    reportMicrophone('microphone-recovered', 'audio-flow-restored');
  });
}

async function useBasicMicrophoneAudio() {
  if (audioDeviceBusy.value || micToggleInFlight || micLockedByHost.value || !publisher) return;
  const previous = basicMicrophoneAudio.value;
  basicMicrophoneAudio.value = true;
  if (!await changeMicrophone(selectedMicrophoneId.value)) basicMicrophoneAudio.value = previous;
}

function onMicrophoneEnded() {
  needsAudioSourceAttach.value = true;
  publishAudio.value = false;
  localMicLevel.value = 0;
  broadcastMicState(false);
  audioProblem.value = 'Microphone disconnected — others cannot hear you.';
  reportMicrophone('microphone-problem', 'track-ended');
}
function onMicrophonePaused() {
  if (publishAudio.value && !props.lobbyMode) {
    audioProblem.value = 'Microphone input paused — check your device and browser permission.';
    reportMicrophone('microphone-problem', 'track-muted');
  }
}
function onMicrophoneResumed() {
  if (audioProblem.value.startsWith('Microphone input paused')) {
    audioProblem.value = '';
    reportMicrophone('microphone-recovered', 'audio-flow-restored');
  }
}
function stopMonitoringMicrophone() {
  monitoredAudioTrack?.removeEventListener?.('ended', onMicrophoneEnded);
  monitoredAudioTrack?.removeEventListener?.('mute', onMicrophonePaused);
  monitoredAudioTrack?.removeEventListener?.('unmute', onMicrophoneResumed);
}
function monitorMicrophone() {
  stopMonitoringMicrophone();
  monitoredAudioTrack = publisher?.getAudioSource?.() || null;
  monitoredAudioTrack?.addEventListener?.('ended', onMicrophoneEnded);
  monitoredAudioTrack?.addEventListener?.('mute', onMicrophonePaused);
  monitoredAudioTrack?.addEventListener?.('unmute', onMicrophoneResumed);
  if (monitoredAudioTrack?.readyState === 'ended' || (!props.lobbyMode && publisher && publishAudio.value && !monitoredAudioTrack)) onMicrophoneEnded();
}
async function refreshMicrophones() {
  if (!OTApi?.getDevices) return;
  try {
    const devices = await new Promise((resolve, reject) => OTApi.getDevices((error, list) => error ? reject(error) : resolve(list || [])));
    microphoneDevices.value = devices.filter(device => device.kind === 'audioInput' || device.kind === 'audioinput')
      .filter(device => device.deviceId !== 'default');
  } catch { /* Reconnect to system default remains available. */ }
}
function beginInterviewMicrophone(deviceId) {
  const capture = openInterviewMicrophone({
    deviceId,
    autoGainControl:automaticMicLevel.value,
    noiseReduction:!basicMicrophoneAudio.value
  });
  pendingInterviewMicrophones.add(capture);
  return capture;
}
function discardInterviewMicrophone(capture) {
  pendingInterviewMicrophones.delete(capture);
  capture.stop();
}
function useInterviewMicrophone(capture) {
  pendingInterviewMicrophones.delete(capture);
  interviewMicrophone?.stop();
  interviewMicrophone = capture;
}
async function addPublisherAudioWithoutRestartingCamera(deviceId = selectedMicrophoneId.value) {
  if (!publisher) throw new Error('Video session is not ready.');
  voiceIsolationStatus.value = 'processing';
  const activePublisher = publisher;
  const attempt = connectAttempt;
  if (props.interviewRoom && (!attempt || attempt.canceled)) throw new Error('The video session has ended.');
  // Vonage cannot set an audio source on a publisher created without one.
  if (props.interviewRoom && !activePublisher.getAudioSource?.()) throw new Error(INTERVIEW_MIC_REJOIN_HINT);
  let capture;
  stopMonitoringMicrophone();
  try {
    if (props.interviewRoom) {
      const track = await attempt.wait(() => {
        capture = beginInterviewMicrophone(deviceId);
        return capture.track;
      }, 'Starting microphone');
      await attempt.wait(() => attachPublisherAudioDevice(activePublisher, track), 'Switching microphone');
      if (publisher !== activePublisher || attempt.canceled) throw new Error('The video session has ended.');
      useInterviewMicrophone(capture);
    } else {
      await attachPublisherAudioDevice(activePublisher, deviceId || 'default');
    }
  } catch (error) {
    if (capture) discardInterviewMicrophone(capture);
    throw error;
  } finally { monitorMicrophone(); }
  if (publisher !== activePublisher) throw new Error('The video session has ended.');
  publisherAudioStream = null;
  publisherAudioTrack = publisher?.getAudioSource?.() || null;
  needsAudioSourceAttach.value = false;
  audioProblem.value = '';
  const enhancement = await enhanceLocalPublisherAudio();
  if (basicMicrophoneAudio.value && (!enhancement?.applied || enhancement.voiceIsolation || enhancement.settings?.noiseSuppression === true)) {
    throw Object.assign(new Error('This browser could not enable basic microphone audio. Try another input.'), { name: 'BasicMicrophoneAudioError' });
  }
  await syncLocalVideoPresentation();
}
async function changeMicrophone(deviceId, { automatic = false } = {}) {
  if (audioDeviceBusy.value || micToggleInFlight || micLockedByHost.value || !publisher) return false;
  const activePublisher = publisher;
  const owner = session;
  audioDeviceBusy.value = true;
  reportMicrophone('microphone-recovery-started', automatic ? 'automatic-reconnect' : 'manual-reconnect');
  try {
    await addPublisherAudioWithoutRestartingCamera(deviceId);
    if (publisher !== activePublisher || session !== owner) return false;
    selectedMicrophoneId.value = deviceId;
    // Switching inputs preserves mute, including a host mute received while waiting.
    publisher.publishAudio(publishAudio.value && !micLockedByHost.value);
    rebroadcastLocalMediaState();
    showMicHint(publishAudio.value ? 'Microphone reconnected. Speak and check the input level.' : 'Microphone reconnected. Unmute when ready.');
    reportMicrophone('microphone-source-reconnected', automatic ? 'automatic-reconnect' : 'manual-reconnect');
    return true;
  } catch (error) {
    if (publisher !== activePublisher || session !== owner) return false;
    audioProblem.value = error?.name === 'BasicMicrophoneAudioError'
      ? 'This browser could not enable basic microphone audio. Try another input.'
      : sanitizeVideoError(error).message || 'Could not connect to that microphone.';
    reportMicrophone('microphone-recovery-failed', automatic ? 'automatic-reconnect' : 'manual-reconnect');
    return false;
  } finally { audioDeviceBusy.value = false; }
}

async function toggleMic() {
  if (micToggleInFlight || audioDeviceBusy.value) {
    // Recovery must never prevent someone from muting while a device is opening.
    if (!props.lobbyMode && publishAudio.value) {
      publishAudio.value = false;
      localMicLevel.value = 0;
      try { publisher?.publishAudio(false); } catch { /* the source may have ended */ }
      broadcastMicState(false);
      setSpeaking('local', false);
    }
    return;
  }
  if (props.lobbyMode) {
    // Auto-muted participants may test/grant the mic in private, but a successful
    // test must not change the muted state they carry into the main room.
    if (props.startMuted) {
      try {
        if (!navigator?.mediaDevices?.getUserMedia) {
          throw new Error('Microphone testing is not supported in this browser.');
        }
        const testStream = await navigator.mediaDevices.getUserMedia({
          audio: nativeAudioConstraints(),
          video: false
        });
        const testTrack = testStream?.getAudioTracks?.()?.[0] || null;
        const testStatus = trackAudioEnhancementStatus(testTrack);
        for (const track of testStream?.getTracks?.() || []) {
          try { track.stop(); } catch { /* ignore */ }
        }
        lobbyMicTested.value = true;
        publishAudio.value = false;
        voiceIsolationStatus.value = testStatus || 'unavailable';
        showMicHint('Microphone tested — you will still join muted.');
      } catch (e) {
        lobbyMicTested.value = false;
        publishAudio.value = false;
        const friendly = sanitizeVideoError(e);
        showMicHint(friendly.message || 'Could not test the microphone. You will join muted.');
      }
      return;
    }
    const next = !publishAudio.value;
    if (!next) {
      publishAudio.value = false;
      showMicHint('You will join muted.');
      return;
    }
    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error('Microphone testing is not supported in this browser.');
      }
      // Test permission/device capture, then release immediately. The preference
      // is retained and the main-room publisher opens a fresh native-processed
      // track only after admission.
      const testStream = await navigator.mediaDevices.getUserMedia({
        audio: nativeAudioConstraints(),
        video: false
      });
      const testTrack = testStream?.getAudioTracks?.()?.[0] || null;
      const testStatus = trackAudioEnhancementStatus(testTrack);
      if (testStatus) voiceIsolationStatus.value = testStatus;
      for (const track of testStream?.getTracks?.() || []) {
        try { track.stop(); } catch { /* ignore */ }
      }
      publishAudio.value = true;
      lobbyMicTested.value = true;
      automuteNoticeVisible.value = false;
      voiceIsolationStatus.value = testStatus || 'unavailable';
      showMicHint('Microphone ready — you will join with it on.');
    } catch (e) {
      publishAudio.value = false;
      lobbyMicTested.value = false;
      const friendly = sanitizeVideoError(e);
      showMicHint(friendly.message || 'Could not test the microphone. You will join muted.');
    }
    return;
  }
  const next = !publishAudio.value;
  if (next && micLockedByHost.value) {
    showMicHint('Your microphone has been locked by the host.');
    return;
  }
  if (next && interviewMicUnavailable.value) {
    showMicHint(INTERVIEW_MIC_REJOIN_HINT);
    return;
  }
  if (next && forceMutedByHost.value) {
    // Soft-muted by host — participant can still choose to unmute themselves.
    forceMutedByHost.value = false;
  }
  if (!publisher && !needsAudioSourceAttach.value) {
    console.warn('[VideoSessionRoom] mic toggled before publisher ready');
    pendingUnmuteAfterPublish = !!next;
    showMicHint(next
      ? 'Unmuting as soon as the room is ready…'
      : 'Microphone is not ready yet. Wait a moment and try again.');
    return;
  }
  const prev = publishAudio.value;
  publishAudio.value = next;
  if (next) automuteNoticeVisible.value = false;
  micActionHint.value = '';
  micToggleInFlight = true;
  try {
    // Flip published audio immediately so mute/unmute never waits on noise
    // suppression or Voice Isolation. Attach a missing source first if needed.
    if (next && (needsAudioSourceAttach.value || !publisher?.getAudioSource?.() || publisher.getAudioSource().readyState === 'ended')) {
      await addPublisherAudioWithoutRestartingCamera();
    }
    if (next && (!publishAudio.value || micLockedByHost.value)) {
      publishAudio.value = false;
      publisher.publishAudio(false);
      return;
    }
    publisher.publishAudio(next);
    if (next) audioProblem.value = '';
    broadcastMicState(next);
    if (next) {
      void enhanceLocalPublisherAudio();
      setTimeout(() => rebroadcastLocalMediaState(), 250);
      setTimeout(() => rebroadcastLocalMediaState(), 900);
    } else {
      setSpeaking('local', false);
      localMicLevel.value = 0;
      setTimeout(() => rebroadcastLocalMediaState(), 250);
    }
  } catch (e) {
    console.error('[VideoSessionRoom] publishAudio failed', e);
    publishAudio.value = micLockedByHost.value ? false : prev;
    const friendly = sanitizeVideoError(e);
    showMicHint(
      next
        ? (friendly.kind === 'media'
          ? friendly.message
          : 'Could not unmute. Close other apps using the mic, then try again.')
        : (friendly.message || 'Could not mute microphone.')
    );
  } finally {
    micToggleInFlight = false;
  }
}

function toggleCamera() {
  if (interviewCameraUnavailable.value) return;
  if (props.trainingPolicy && !props.trainingPolicy.proctor && !props.trainingPolicy.videoAllowed) return;
  const next = !publishVideo.value;
  publishVideo.value = next;
  if (!publisher) {
    console.warn('[VideoSessionRoom] camera toggled before publisher ready');
    return;
  }
  try {
    publisher.publishVideo(next);
    broadcastCameraState(next);
    void syncLocalVideoPresentation();
  } catch (e) {
    console.error('[VideoSessionRoom] publishVideo failed', e);
    publishVideo.value = !next;
  }
}

const renewing = ref(false);
async function retryConnect() {
  if (!props.renewCredentials) return connect();
  if (renewing.value) return;
  renewing.value = true;
  try {
    await props.renewCredentials(); // The token watcher starts the new connection.
  } catch (error) {
    errorMessage.value = error.response?.data?.error?.message || 'Could not reconnect to this appointment. Check your connection and try again.';
  } finally {
    renewing.value = false;
  }
}

function retryWithNewRoom() {
  emit('request-recreate-room');
}

watch(
  () => props.lobbyMode,
  (inLobby, wasInLobby) => {
    if (!wasInLobby || inLobby) return;
    // Group attendees remain host-automuted even if they tested the microphone.
    // Other meetings retain the explicit pre-entry mic preference.
    if (props.startMuted) {
      publishAudio.value = false;
      automuteNoticeVisible.value = true;
    }
  },
  { flush: 'sync' }
);

watch(
  () => [props.applicationId, props.apiKey, props.sessionId, props.token],
  () => {
    if (props.autoConnect && props.token) connect();
  }
);

watch([publishVideo, hideSelfView, useSplitCamOffLayout], () => {
  void syncLocalVideoPresentation();
});

watch(
  [publishAudio, () => remotes.value.map((r) => `${r.streamId}:${r.hasAudio ? 1 : 0}`).join('|')],
  () => {
    emitAudioMapChange();
  }
);

function restoreMeetingPlayback() {
  if (!sessionReady.value || document.hidden) return;
  try { Promise.resolve(OTApi?.unblockAudio?.()).catch(() => { audioResumeNeeded.value = true; }); } catch { audioResumeNeeded.value = true; }
  restoreListeningVolumes();
  for (const media of stageEl.value?.querySelectorAll('video, audio') || []) {
    if (media.paused) {
      try { Promise.resolve(media.play()).catch(() => { audioResumeNeeded.value = true; }); } catch { audioResumeNeeded.value = true; }
    }
  }
}

function handleVisibilityResume() {
  updateAloneWait();
  if (document.hidden) { wasBackgrounded = true; return; }
  if (!sessionReady.value || !wasBackgrounded) return;
  try { Promise.resolve(joinToneCtx?.resume?.()).catch(() => {}); } catch { /* ignore */ }
  reconcileSubscriptions();
  for (const r of remotes.value) {
    if (r.hasVideo) void refreshRemoteVideo(r.streamId, true);
  }
  if (wasBackgrounded && (subscribers.size || screenSubscriber)) audioResumeNeeded.value = true;
  wasBackgrounded = false;
  restoreMeetingPlayback();
  clearTimeout(audioResumeTimer);
  // Phone-call audio focus can be released slightly after the visibility event.
  audioResumeTimer = setTimeout(restoreMeetingPlayback, 800);
}

onMounted(() => {
  speakerTimer = setInterval(updateSpeakingSnapshot, 200);
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshMicrophones);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityResume);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pageshow', handleVisibilityResume);
    window.addEventListener('focus', handleVisibilityResume);
  }
  if (props.autoConnect && props.token) connect();
});

onBeforeUnmount(() => {
  clearInterval(speakerTimer);
  navigator.mediaDevices?.removeEventListener?.('devicechange', refreshMicrophones);
  stageResizeObserver?.disconnect();
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityResume);
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('pageshow', handleVisibilityResume);
    window.removeEventListener('focus', handleVisibilityResume);
  }
  disconnect(false);
});

function signalTranscriptControl(payload) {
  return sendSessionSignal('transcript_control', payload || {});
}

function signalCohostGrant(connectionId, name) {
  return sendSessionSignal('cohost_grant', { connectionId, name });
}

function lockAllMics() {
  // Mute every unmuted participant and prevent self-unmute until host unlocks.
  muteAllExcept([]);
  sendSessionSignal('mic_lock', {});
}

function unlockAllMics() {
  sendSessionSignal('mic_unlock', {});
}

async function captureLocalCameraPhoto() {
  if (!publishVideo.value || !publisher || interviewCameraUnavailable.value || !props.interviewRoom) return null;
  const media = mediaElement(publisher);
  const video = media?.tagName === 'VIDEO' ? media : media?.querySelector('video');
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;

  const photo = document.createElement('canvas');
  const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
  photo.width = Math.max(1, Math.round(video.videoWidth * scale));
  photo.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = photo.getContext('2d');
  if (!context) return null;
  context.drawImage(video, 0, 0, photo.width, photo.height);
  return new Promise(resolve => photo.toBlob(resolve, 'image/jpeg', 0.86));
}

defineExpose({
  captureLocalCameraPhoto,
  getTranscriptionStream: () => {
    const track = publisher?.getAudioSource?.();
    return publishAudio.value && track?.readyState === 'live' ? new MediaStream([track]) : null;
  },
  connect,
  disconnect,
  toggleMic,
  toggleCamera,
  toggleScreenShare,
  grantScreenShare,
  shareGrantedFor,
  effectiveCanShareScreen,
  toggleRaiseHand,
  sendReaction,
  signalTranscriptControl,
  signalCohostGrant,
  lockAllMics,
  unlockAllMics,
  sendSessionSignal,
  publishAudio,
  publishVideo,
  sharingScreen,
  screenSharing: hasScreenShare,
  videoFullscreen,
  applyViewOption: (id) => applyLayoutOption(layoutMenuOptions.value.find(option => option.id === id)),
  hideSelfView,
  localHandRaised,
  handByConnection,
  muteAllExcept,
  get remotes() { return remotes.value; }
});
</script>

<style scoped>
.vsr {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0;
  min-height: 180px;
  height: 100%;
  background: #12151c;
  border-radius: 10px;
  color: #f2f4f8;
  overflow: hidden;
}
.vsr--compact {
  min-height: 120px;
}
.vsr--lobby {
  background: rgba(14, 17, 24, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.12);
  height: auto;
  min-height: 0;
}
.vsr--lobby .vsr__viewport {
  flex: 0 0 auto;
  width: 100%;
  aspect-ratio: 1;
  height: auto;
  min-height: 0;
  /* The parent bounds the width; lobby previews use square camera tiles. */
}
.vsr--lobby .vsr__stage {
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}
.vsr--lobby .vsr__tile--local { grid-area: 1 / 1 / -1 / -1; }
.vsr--lobby .vsr__stage--solo,
.vsr--lobby .vsr__tile--local {
  min-height: 0 !important;
  height: 100% !important;
}
/* Row-wrap instead of a full-height stacked column — the mic CTA stays prominent
   and full-width, but camera/raise-hand/reactions share a row so the preview
   above gets most of the vertical space instead of being squeezed by controls. */
.vsr--lobby .vsr__controls {
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  padding: 0.5rem;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(8, 10, 14, 0.96);
}
.vsr--lobby .vsr__ctrl--mic {
  flex: 1 1 100%;
  width: 100%;
}
.vsr--lobby .vsr__ctrl-mic-row {
  flex-direction: row;
  justify-content: center;
}
.vsr__lobby-preview-label {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 4;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #ecfdf5;
  background: rgba(0, 0, 0, 0.45);
  border-radius: 999px;
  padding: 4px 10px;
}
.vsr__ctrl-mic-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  width: 100%;
}
.vsr__mic-meter {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3px;
  height: 18px;
}
.vsr__mic-bar {
  width: 5px;
  height: 16px;
  border-radius: 3px;
  background: rgba(148, 163, 184, 0.45);
  transform-origin: bottom center;
  transition: transform 80ms linear;
}
.vsr__mic-meter--active .vsr__mic-bar {
  background: #4ade80;
}
.vsr__viewport {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  gap: 0.35rem;
}
.vsr__viewport--split .vsr__stage {
  flex: 1 1 0;
  min-height: 0;
}
.vsr__sr-only,
.vsr__publisher-host {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.vsr__cam-off-panel {
  flex: 0 0 auto;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  padding: 0.45rem 0.55rem;
}
.vsr__cam-off-panel-inner {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  align-items: stretch;
}
.vsr__cam-off-chip {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-width: min(100%, 220px);
  flex: 1 1 180px;
  padding: 0.45rem 0.55rem;
  border-radius: 10px;
  background: linear-gradient(160deg, #243044 0%, #151a24 100%);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-sizing: border-box;
}
.vsr__cam-off-chip--speaking {
  border-color: rgba(52, 211, 153, 0.75);
  box-shadow: 0 0 0 1px rgba(52, 211, 153, 0.35), 0 0 18px rgba(52, 211, 153, 0.18);
}
.vsr__cam-off-chip--muted {
  border-color: rgba(248, 113, 113, 0.8);
  box-shadow: 0 0 0 1px rgba(248, 113, 113, 0.35), 0 0 14px rgba(239, 68, 68, 0.15);
}
.vsr__cam-off-muted {
  font-size: 0.72rem;
  font-weight: 800;
  color: #fecaca;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}
.vsr__cam-off-media {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
.vsr__cam-off-avatar {
  flex-shrink: 0;
}
.vsr__cam-off-avatar-img,
.vsr__cam-off-avatar-initials {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  object-fit: cover;
  border: 2px solid rgba(255, 255, 255, 0.28);
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 0.95rem;
  background: rgba(30, 64, 120, 0.55);
  color: #f8fafc;
}
.vsr__cam-off-meta {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  min-width: 0;
  flex: 1;
}
.vsr__cam-off-name {
  font-size: 0.82rem;
  font-weight: 700;
  color: #f8fafc;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vsr__cam-off-speaking {
  font-size: 0.72rem;
  font-weight: 700;
  color: #6ee7b7;
  letter-spacing: 0.02em;
}
.vsr__cam-off-hand {
  flex-shrink: 0;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 1rem;
  background: rgba(234, 179, 8, 0.94);
  border: 2px solid rgba(255, 255, 255, 0.85);
}
.vsr__cam-off-mic-off {
  flex-shrink: 0;
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(185, 28, 28, 0.94);
  color: #fff;
  border: 2px solid rgba(255, 255, 255, 0.9);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
}
.vsr__cam-off-mute {
  flex-shrink: 0;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(0, 0, 0, 0.35);
  color: #fff;
  border-radius: 999px;
  padding: 0.12rem 0.45rem;
  font-size: 0.62rem;
  font-weight: 700;
  cursor: pointer;
}
.vsr__cam-off-mute:hover {
  background: rgba(185, 28, 28, 0.85);
}
.vsr__stage {
  box-sizing: border-box;
  position: relative;
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.35rem;
  flex: 1 1 0;
  min-height: 0;
  height: auto;
  padding: 0.35rem;
  overflow: hidden;
}
.vsr__stage--strip {
  grid-template-columns: 1fr 1fr;
  min-height: 100px;
  height: auto;
  flex: 0 0 auto;
}
.vsr__tile {
  position: relative;
  background: #1c2230;
  border-radius: 8px;
  overflow: hidden;
  min-height: 100px;
}
.vsr__stage--screen {
  grid-template-columns: 1fr;
  grid-template-rows: minmax(220px, 1fr) auto;
  min-height: 320px;
}
.vsr__tile--screen {
  min-height: 220px;
  background: #0b0e14;
}
.vsr__tile--pip {
  position: absolute !important;
  width: 22%;
  max-width: 140px;
  min-height: 80px;
  z-index: 3;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
}
.vsr__tile--remote.vsr__tile--pip {
  left: 0.75rem;
  bottom: 0.75rem;
  right: auto;
}
.vsr__tile--cam-off {
  background: linear-gradient(160deg, #243044 0%, #151a24 100%);
}
.vsr__avatar {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  z-index: 1;
  pointer-events: none;
}
.vsr__avatar-img,
.vsr__avatar-initials {
  width: auto;
  height: 62%;
  max-width: 62%;
  max-height: 220px;
  aspect-ratio: 1;
  border-radius: 50%;
  object-fit: cover;
  border: 3px solid rgba(255, 255, 255, 0.35);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.35);
}
.vsr__avatar-initials {
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: clamp(1.5rem, 6vw, 3rem);
  letter-spacing: 0.02em;
  background: rgba(30, 64, 120, 0.55);
  color: #f8fafc;
}
.vsr__mic-badge {
  position: absolute;
  top: 0.5rem;
  left: 0.5rem;
  z-index: 4;
  width: 2.35rem;
  height: 2.35rem;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: rgba(185, 28, 28, 0.96);
  color: #fff;
  border: 2px solid rgba(255, 255, 255, 0.92);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.42);
}
.vsr__mic-badge-icon {
  width: 1.15rem;
  height: 1.15rem;
}
.vsr__tile--muted {
  outline: 2px solid rgba(248, 113, 113, 0.75);
  outline-offset: -2px;
}
.vsr__muted-pill {
  position: absolute;
  bottom: 2.1rem;
  right: 0.45rem;
  z-index: 5;
  border-radius: 999px;
  padding: 0.2rem 0.55rem;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #fff;
  background: rgba(185, 28, 28, 0.92);
  border: 1px solid rgba(254, 202, 202, 0.65);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
}
.vsr__muted-pill--chip {
  position: static;
  bottom: auto;
  right: auto;
}
.vsr__automute-modal {
  position: absolute;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(7, 10, 16, 0.72);
}
.vsr__automute-card {
  width: min(100%, 360px);
  padding: 18px 18px 14px;
  border-radius: 14px;
  background: #121722;
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #e2e8f0;
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
  text-align: center;
}
.vsr__automute-card h3 {
  margin: 0 0 8px;
  font-size: 1.05rem;
  font-weight: 800;
  color: #fff;
}
.vsr__automute-card p {
  margin: 0 0 14px;
  font-size: 0.9rem;
  line-height: 1.4;
  color: #cbd5e1;
}
.vsr__automute-actions {
  display: flex;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}
.vsr__ctrl--primary {
  background: #059669 !important;
  border-color: #047857 !important;
  color: #fff !important;
}
.vsr__muted-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;
  margin: 0 0.35rem;
  padding: 0.55rem 0.75rem;
  border-radius: 10px;
  background: rgba(127, 29, 29, 0.92);
  border: 1px solid rgba(248, 113, 113, 0.55);
  color: #fecaca;
  font-size: 0.84rem;
  font-weight: 700;
  flex-shrink: 0;
}
.vsr__muted-banner-icon {
  display: grid;
  place-items: center;
  width: 1.65rem;
  height: 1.65rem;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  flex-shrink: 0;
}
.vsr__muted-banner-text {
  line-height: 1.25;
}
.vsr__mic-hint {
  margin: 0 0.35rem;
  padding: 0.45rem 0.7rem;
  border-radius: 10px;
  background: rgba(120, 53, 15, 0.92);
  border: 1px solid rgba(251, 191, 36, 0.55);
  color: #fef3c7;
  font-size: 0.8rem;
  font-weight: 650;
  line-height: 1.3;
  flex-shrink: 0;
}
.vsr__connection-hint {
  margin: 0 0.35rem;
  padding: 0.45rem 0.7rem;
  border-radius: 10px;
  background: rgba(30, 41, 59, 0.94);
  border: 1px solid rgba(148, 163, 184, 0.5);
  color: #e2e8f0;
  font-size: 0.8rem;
  font-weight: 650;
  line-height: 1.3;
  text-align: center;
  flex-shrink: 0;
}
.vsr__hand-badge {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  z-index: 4;
  width: 2.35rem;
  height: 2.35rem;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 1.35rem;
  line-height: 1;
  background: rgba(234, 179, 8, 0.94);
  color: #422006;
  border: 2px solid rgba(255, 255, 255, 0.92);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.42);
  animation: vsr-hand-pulse 1.8s ease-in-out infinite;
}
@keyframes vsr-hand-pulse {
  0%, 100% { transform: scale(1); box-shadow: 0 3px 12px rgba(0, 0, 0, 0.42); }
  50% { transform: scale(1.06); box-shadow: 0 4px 16px rgba(234, 179, 8, 0.55); }
}
.vsr__tile--hand {
  outline: 2px solid rgba(234, 179, 8, 0.65);
  outline-offset: -2px;
}
.vsr__mute-other {
  position: absolute;
  bottom: 2.1rem;
  right: 0.45rem;
  z-index: 5;
  border: 1px solid rgba(255, 255, 255, 0.25);
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  border-radius: 999px;
  padding: 0.15rem 0.5rem;
  font-size: 0.65rem;
  font-weight: 700;
  cursor: pointer;
  width: auto;
  height: auto;
  min-height: 32px;
  touch-action: manipulation;
}
.vsr__mute-other:hover {
  background: rgba(185, 28, 28, 0.85);
}
.vsr__share-grant {
  position: absolute;
  bottom: 3.6rem;
  right: 0.45rem;
  z-index: 5;
  border: 1px solid rgba(255, 255, 255, 0.25);
  background: rgba(15, 76, 129, 0.75);
  color: #fff;
  border-radius: 999px;
  padding: 0.15rem 0.5rem;
  font-size: 0.62rem;
  font-weight: 700;
  cursor: pointer;
  max-width: 6.5rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vsr__share-grant:hover {
  background: rgba(29, 78, 216, 0.9);
}
.vsr__share-grant--on {
  background: rgba(4, 120, 87, 0.85);
}
.vsr__reactions {
  pointer-events: none;
  position: absolute;
  inset: 0;
  z-index: 8;
  overflow: hidden;
}
.vsr__float-rx {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  animation-name: vsr-float-rx;
  animation-timing-function: ease-out;
  animation-fill-mode: forwards;
}
.vsr__float-rx-emoji {
  font-size: 2rem;
  line-height: 1;
  filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.35));
}
.vsr__float-rx-name {
  font-size: 0.72rem;
  font-weight: 700;
  color: #fff;
  background: rgba(0, 0, 0, 0.55);
  border-radius: 999px;
  padding: 0.15rem 0.5rem;
  white-space: nowrap;
}
@keyframes vsr-float-rx {
  0% { transform: translateY(0) scale(0.85); opacity: 0; }
  12% { opacity: 1; transform: translateY(-12px) scale(1); }
  100% { transform: translateY(-140px) translateX(24px) scale(1.05); opacity: 0; }
}
.vsr__react-group {
  display: inline-flex;
  gap: 0.15rem;
  align-items: center;
}
.vsr__react-btn {
  border: none;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  padding: 0.2rem 0.3rem;
  cursor: pointer;
  font-size: 1rem;
  line-height: 1;
}
.vsr__react-btn:hover {
  background: rgba(255, 255, 255, 0.18);
}
.vsr__ctrl--active {
  background: rgba(234, 179, 8, 0.35) !important;
  border-color: rgba(234, 179, 8, 0.55) !important;
}
.vsr__voice-iso--on {
  border-color: rgba(34, 197, 94, 0.55);
  color: #bbf7d0;
}
.vsr__tile--local {
  position: absolute;
  right: 0.75rem;
  bottom: 0.75rem;
  width: 28%;
  max-width: 160px;
  min-height: 90px;
  z-index: 2;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
}
.vsr__stage--solo {
  grid-template-columns: 1fr;
  grid-template-rows: 1fr;
  flex: 1 1 0;
  min-height: 0 !important;
  height: auto;
}
.vsr__stage--duo {
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr;
  flex: 1 1 0;
  min-height: 0 !important;
  height: auto;
  align-items: stretch;
}
/* Column count is derived from the chosen tile size (S/M/L), not hardcoded —
   auto-fit collapses any unused tracks so a handful of tiles still stretch to
   fill the row instead of leaving dead space next to them. */
.vsr__stage--grid {
  --vsr-tile-min: 240px;
  grid-template-columns: repeat(auto-fit, minmax(var(--vsr-tile-min), 1fr));
  grid-auto-rows: minmax(0, 1fr);
  flex: 1 1 0;
  min-height: 0 !important;
  height: auto;
  align-items: stretch;
}
.vsr--tile-size-s .vsr__stage--grid {
  --vsr-tile-min: 150px;
}
.vsr--tile-size-l .vsr__stage--grid {
  --vsr-tile-min: 340px;
}
.vsr__tile--paged-hidden {
  display: none !important;
}
.vsr__tile--speaking {
  outline: 3px solid #34d399;
  outline-offset: -3px;
  box-shadow: 0 0 0 3px #34d399, 0 4px 16px rgba(0, 0, 0, 0.35);
}
.vsr__grid-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0.3rem 0.5rem;
  flex: 0 0 auto;
}
.vsr__tile-size-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 8px;
  padding: 2px;
}
.vsr__tile-size-btn {
  min-width: 26px;
  height: 22px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #cbd5e1;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}
.vsr__tile-size-btn.on {
  background: #2563eb;
  color: #fff;
}
.vsr__show-more-btn {
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.08);
  color: #f2f4f8;
  border-radius: 999px;
  padding: 0.25rem 0.7rem;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}
.vsr__show-more-btn:hover {
  background: rgba(255, 255, 255, 0.16);
}
.vsr__media {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  z-index: 0;
}
.vsr__stage--solo .vsr__tile--local,
.vsr__stage--solo .vsr__tile--remote,
.vsr__tile--solo,
.vsr__stage--duo .vsr__tile--local,
.vsr__tile--duo,
.vsr__stage--grid .vsr__tile--local,
.vsr__tile--grid-local {
  position: relative !important;
  right: auto !important;
  bottom: auto !important;
  left: auto !important;
  top: auto !important;
  width: 100% !important;
  max-width: none !important;
  min-height: 0 !important;
  height: 100% !important;
  box-shadow: none !important;
  z-index: 1;
}
.vsr__stage--duo .vsr__tile--remote,
.vsr__stage--grid .vsr__tile--remote {
  position: relative !important;
  min-height: 0 !important;
  height: 100% !important;
  width: 100% !important;
}
.vsr__stage--grid .vsr__tile--empty {
  display: none;
}
.vsr__stage--focus-local,
.vsr__stage--focus-remote,
.vsr__stage--focus-speaker,
.vsr__stage--screen {
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  grid-template-rows: minmax(0, 1fr) 100px;
  grid-auto-rows: 100px;
  min-height: 0;
  overflow: auto;
}
.vsr__stage--focus-local > .vsr__tile,
.vsr__stage--focus-remote > .vsr__tile,
.vsr__stage--focus-speaker > .vsr__tile {
  grid-row: auto;
}
.vsr__stage--focus-local .vsr__tile--local.vsr__tile--featured,
.vsr__stage--focus-remote .vsr__tile--remote.vsr__tile--featured,
.vsr__stage--focus-remote .vsr__tile--local.vsr__tile--featured,
.vsr__stage--focus-speaker .vsr__tile--remote.vsr__tile--featured,
.vsr__stage--focus-speaker .vsr__tile--local.vsr__tile--featured,
.vsr__stage--screen .vsr__tile--screen {
  position: relative !important;
  inset: auto !important;
  width: 100% !important;
  max-width: none !important;
  min-height: 0;
  height: 100%;
  box-shadow: none !important;
  grid-area: 1 / 1 / 2 / -1;
}
.vsr__stage--focus-local .vsr__tile--remote.vsr__tile--pip,
.vsr__stage--focus-remote .vsr__tile--local.vsr__tile--pip,
.vsr__stage--focus-remote .vsr__tile--remote.vsr__tile--pip,
.vsr__stage--focus-speaker .vsr__tile--local.vsr__tile--pip,
.vsr__stage--focus-speaker .vsr__tile--remote.vsr__tile--pip,
.vsr__stage--screen .vsr__tile--pip {
  position: relative !important;
  inset: auto !important;
  width: 100%;
  max-width: none;
  min-height: 0;
  height: 100%;
  z-index: 1;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.vsr--fullscreen {
  position: fixed;
  inset: 0;
  z-index: 10200;
  background: #070a10;
  border-radius: 0;
  max-height: none;
  height: 100dvh;
  width: 100vw;
}
.vsr--fullscreen .vsr__viewport {
  flex: 1 1 auto;
  min-height: 0;
}
.vsr--fullscreen .vsr__stage {
  min-height: 0;
  height: 100%;
}
.vsr--fullscreen .vsr__stage--focus-local .vsr__tile--local.vsr__tile--featured,
.vsr--fullscreen .vsr__stage--focus-remote .vsr__tile--remote.vsr__tile--featured,
.vsr--fullscreen .vsr__stage--focus-speaker .vsr__tile--remote.vsr__tile--featured,
.vsr--fullscreen .vsr__stage--solo .vsr__tile,
.vsr--fullscreen .vsr__stage--duo .vsr__tile,
.vsr--fullscreen .vsr__stage--grid .vsr__tile {
  min-height: 0;
}
.vsr__layout-wrap {
  position: relative;
}
.vsr__layout-menu {
  /* Fixed to the viewport (position set inline from getBoundingClientRect) —
     see toggleLayoutMenu(). Escapes any ancestor's overflow:hidden instead of
     being clipped/hidden when this component is squeezed short by a sibling. */
  position: fixed;
  z-index: 10300;
  width: min(560px, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  overflow-y: auto;
  background: #111827;
  border: 1px solid #334155;
  border-radius: 10px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  padding: 6px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
}
@media (max-width: 599px) and (min-height: 540px) {
  .vsr__layout-menu { grid-template-columns: 1fr; }
}
.vsr__layout-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  border: 0;
  background: transparent;
  color: #e2e8f0;
  text-align: left;
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}
.vsr__layout-item:hover,
.vsr__layout-item.on {
  background: #1e293b;
}
.vsr__layout-check {
  color: #6ee7b7;
  font-weight: 800;
}
.vsr__fs-chrome {
  position: absolute;
  top: 10px;
  left: 10px;
  right: 10px;
  z-index: 50;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: flex-start;
  pointer-events: none;
}
.vsr__fs-exit,
.vsr__fs-hand,
.vsr__fs-notice {
  pointer-events: auto;
  border: 0;
  border-radius: 999px;
  padding: 8px 12px;
  font-size: 0.8rem;
  font-weight: 700;
}
.vsr__fs-exit {
  background: rgba(15, 23, 42, 0.85);
  color: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.45);
  cursor: pointer;
}
.vsr__fs-hand {
  background: rgba(245, 158, 11, 0.92);
  color: #422006;
}
.vsr__fs-notice {
  margin-left: auto;
  background: rgba(37, 99, 235, 0.95);
  color: #eff6ff;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  max-width: min(70vw, 280px);
  text-align: left;
}
.vsr__fs-notice-hint {
  font-size: 0.68rem;
  font-weight: 600;
  opacity: 0.9;
}
.vsr__stage--focus-collapsed {
  display: flex;
  flex: 0 0 auto;
  height: 104px;
  min-height: 104px !important;
  max-height: 104px;
  overflow-x: auto;
  overflow-y: hidden;
}
.vsr__stage--focus-collapsed .vsr__tile,
.vsr__tile--mini {
  position: relative !important;
  inset: auto !important;
  flex: 0 0 156px;
  width: 156px;
  max-width: none;
  min-height: 0 !important;
  height: 88px;
  cursor: pointer;
}
.vsr--focus-collapsed:not(.vsr--fullscreen) {
  height: auto;
  min-height: 0;
}
.vsr--focus-collapsed .vsr__viewport {
  flex: 0 0 auto;
  min-height: 104px;
}
.vsr__fs-leave { background: #b91c1c; color: #fff; }
.vsr__focus-btn {
  position: absolute;
  top: 0.45rem;
  right: 0.45rem;
  z-index: 5;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  border-radius: 999px;
  padding: 0.2rem 0.55rem;
  font-size: 0.68rem;
  font-weight: 700;
  cursor: pointer;
}
.vsr__focus-btn:hover {
  background: rgba(0, 0, 0, 0.75);
}
.vsr--hide-controls .vsr__controls {
  display: none;
}
.vsr__tile :deep(.OT_root),
.vsr__tile :deep(.OT_publisher),
.vsr__tile :deep(.OT_subscriber),
.vsr__tile :deep(.OT_widget-container) {
  position: absolute !important;
  inset: 0 !important;
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  max-height: none !important;
}
/* SDK media is a display surface. Only our explicit controls change audio.
   A real focus button above it also makes the same action available to keyboards. */
.vsr--tile-focus .vsr__media { pointer-events: none; }
.vsr__tile :deep(.OT_mute) { display: none !important; pointer-events: none !important; }
.vsr__tile-select {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: inherit;
  background: transparent;
  cursor: pointer;
  touch-action: manipulation;
}
.vsr__tile-select:focus-visible { outline: 3px solid #6ee7b7; outline-offset: -3px; }
/* Camera tiles fill the available height; shared documents stay uncropped. */
.vsr__tile :deep(video) {
  width: 100% !important;
  height: 100% !important;
  object-fit: cover !important;
  background: #0b0e14;
}
.vsr__tile--screen :deep(video) {
  object-fit: contain !important;
}
.vsr--preserve-aspect .vsr__tile :deep(video) {
  object-fit: contain !important;
}
.vsr__stage--strip .vsr__tile--local {
  position: relative;
  right: auto;
  bottom: auto;
  width: auto;
  max-width: none;
  min-height: 90px;
  box-shadow: none;
}
.vsr__tile--empty {
  display: flex;
  align-items: center;
  justify-content: center;
}
.vsr__waiting {
  color: #c5cddc;
  font-size: 0.9rem;
  padding: 1rem;
  text-align: center;
}
.vsr__label {
  position: absolute;
  left: 0.4rem;
  bottom: 0.35rem;
  font-size: 0.7rem;
  background: rgba(0, 0, 0, 0.55);
  color: #f8fafc;
  padding: 0.15rem 0.4rem;
  border-radius: 4px;
  z-index: 3;
  max-width: calc(100% - 0.8rem);
}
.vsr__label--with-status {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.1rem;
  padding: 0.2rem 0.45rem;
}
.vsr__label-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.vsr__label-status {
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  line-height: 1;
}
.vsr__label-status--muted {
  color: #fecaca;
}
.vsr__controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  padding: 0.5rem 0.65rem 0.65rem;
  background: #0e1118;
  position: relative;
  z-index: 30;
  flex: 0 0 auto;
  isolation: isolate;
}
.vsr__voice-iso {
  margin-left: 0.25rem;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  border-radius: 999px;
  padding: 0.35rem 0.65rem;
  border: 1px solid #475569;
  color: #cbd5e1;
  background: #1e293b;
  white-space: nowrap;
}
.vsr__voice-iso--on {
  border-color: #34d399;
  color: #a7f3d0;
  background: rgba(6, 95, 70, 0.45);
}
.vsr__voice-iso--off {
  border-color: #f59e0b;
  color: #fde68a;
  background: rgba(120, 53, 15, 0.4);
}
.vsr__ctrl,
.vsr__btn {
  border: 1px solid #3d4b63;
  background: #243044;
  color: #f8fafc;
  border-radius: 8px;
  padding: 0.45rem 0.75rem;
  min-height: 44px;
  font-size: 0.85rem;
  cursor: pointer;
}
.vsr__ctrl[aria-pressed='true'],
.vsr__ctrl--danger {
  background: #b91c1c !important;
  border-color: #f87171 !important;
  color: #fff !important;
  font-weight: 700;
}
.vsr__ctrl--mic-muted {
  box-shadow: 0 0 0 2px rgba(248, 113, 113, 0.45), 0 4px 14px rgba(185, 28, 28, 0.35);
  animation: vsr-mic-muted-pulse 2s ease-in-out infinite;
}
.vsr__ctrl--static {
  cursor: default;
  animation: none;
  opacity: 0.92;
}
@keyframes vsr-mic-muted-pulse {
  0%, 100% { box-shadow: 0 0 0 2px rgba(248, 113, 113, 0.45), 0 4px 14px rgba(185, 28, 28, 0.35); }
  50% { box-shadow: 0 0 0 3px rgba(248, 113, 113, 0.65), 0 4px 18px rgba(185, 28, 28, 0.5); }
}
.vsr__tile--parked {
  /* Keep a real layout box so OT can attach; visually parked until someone joins. */
  position: absolute !important;
  width: 8px !important;
  height: 8px !important;
  min-height: 8px !important;
  opacity: 0.01;
  pointer-events: none;
  overflow: hidden;
  right: 0;
  bottom: 0;
  z-index: 0;
}
.vsr__btn--ghost {
  background: transparent;
}
.vsr__btn--primary {
  background: #3b82f6;
  border-color: #60a5fa;
  color: #fff;
  font-weight: 600;
}
.vsr__connecting,
.vsr__error {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 1.5rem;
  text-align: center;
  min-height: 180px;
}
.vsr__connecting {
  position: absolute;
  inset: 0;
  z-index: 40;
  background: rgba(12, 16, 24, 0.94);
}
.vsr__error {
  background: #1a2333;
  color: #f8fafc;
  border: 1px solid #3d4b63;
  margin: 0.35rem;
  border-radius: 8px;
}
.vsr__error-title {
  margin: 0;
  color: #fff;
  font-size: 0.98rem;
  font-weight: 600;
  line-height: 1.45;
  max-width: 36rem;
}
.vsr__hints {
  margin: 0;
  padding: 0.65rem 0.85rem 0.65rem 1.4rem;
  text-align: left;
  color: #e2e8f0;
  background: #0f172a;
  border-radius: 8px;
  border: 1px solid #334155;
  font-size: 0.82rem;
  line-height: 1.45;
  max-width: 36rem;
}
.vsr__hints li + li {
  margin-top: 0.35rem;
}
.vsr__error-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  justify-content: center;
}
.vsr__pulse {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 3px solid #4a7cff;
  border-top-color: transparent;
  animation: vsr-spin 0.9s linear infinite;
}
@media (prefers-reduced-motion: reduce) {
  .vsr__pulse {
    animation: none;
    border-top-color: #4a7cff;
    opacity: 0.7;
  }
}
@keyframes vsr-spin {
  to {
    transform: rotate(360deg);
  }
}
.vsr .vsr__stage > .vsr__tile.vsr__tile--pip {
  width: var(--vsr-thumbnail-side, 100px) !important; height: var(--vsr-thumbnail-side, 100px) !important; max-width: 100% !important;
  aspect-ratio: 1; justify-self: center;
}
/* Camera geometry is independent of the available wide stage and parent sizing. */
.vsr:not(.vsr--lobby):not(.vsr--strip) .vsr__stage:not(.vsr__stage--screen):not(.vsr__stage--focus-collapsed) > .vsr__tile:not(.vsr__tile--pip) {
  width: var(--vsr-camera-side, 100%) !important;
  height: var(--vsr-camera-side, 100%) !important;
  max-width: 100% !important;
  min-height: 0 !important;
  aspect-ratio: 1;
  justify-self: center;
  align-self: center;
}
.vsr__audio-settings { padding: 8px 12px; background: #1c2230; font-size: .82rem; max-height: min(40vh, 320px); overflow-y: auto; flex-shrink: 0; }
.vsr__audio-settings[open] { position: absolute; top: 12px; right: 12px; z-index: 30; width: min(520px, calc(100% - 24px)); box-sizing: border-box; max-height: min(60dvh, 60%); border: 1px solid #526078; border-radius: 10px; box-shadow: 0 12px 32px #0006; }
.vsr__audio-settings summary { cursor: pointer; position: sticky; top: 0; background: #1c2230; padding: 4px 0; z-index: 1; }
.vsr__audio-settings[open] summary::after { content: 'Close'; float: right; color: #b9d5ff; }
.vsr__audio-settings label { display: flex; align-items: center; gap: 8px; margin: 8px 0; flex-wrap: wrap; }
.vsr__audio-settings select { max-width: 100%; padding: 6px; background: #12151c; color: white; }
.vsr__audio-settings meter { width: 130px; }
.vsr__listening-volumes { margin-top: 12px; border-top: 1px solid #394356; padding-top: 12px; }
.vsr__listening-volumes label > span { flex: 1 1 140px; overflow-wrap: anywhere; }
.vsr__listening-volumes input { flex: 1 1 100px; max-width: 220px; min-width: 70px; }
.vsr__listening-volumes output { min-width: 3.5em; text-align: right; }
.vsr__audio-problem { padding: 8px 12px; color: #fef3c7; background: #78350f; }
.vsr__connection-issue { position:absolute; inset:30% 4px auto; z-index:4; padding:6px; background:#101827dd; font-size:.75rem; border-radius:6px; text-align:center; }
.vsr__alone-prompt, .vsr__alone-ended { padding: 20px; background: #1a2334; color: #f8fafc; border: 1px solid #eab308; border-radius: 12px; z-index: 20; }
.vsr__alone-prompt { position: absolute; inset: 12px 12px auto; box-shadow: 0 8px 30px #0008; }
.vsr__alone-prompt h2 { font-size: 1rem; margin: 0 0 8px; }
.vsr__alone-prompt p, .vsr__alone-ended p { font-size: .875rem; line-height: 1.4; }
.vsr__alone-prompt button { margin: 4px; }
.vsr__alone-waiting { margin: 0; padding: 4px 10px; font-size: .8rem; color: #cbd5e1; }
/* Same mounted media and controls, moved by Teleport rather than reconnected. */
.vsr.vsr--mini-window {
  position: fixed !important;
  inset: auto 12px 12px auto;
  z-index: 8900;
  width: min(400px, calc(100vw - 24px));
  height: min(420px, 70dvh);
  min-height: 0;
  border: 1px solid #475569;
  box-shadow: 0 12px 40px #0008;
  box-sizing: border-box;
}
.vsr__mini-header { display: flex; align-items: center; gap: 6px; padding: 8px; flex: 0 0 auto; background: #182333; cursor: grab; touch-action: none; }
.vsr__mini-header > span { flex: 1; font-size: 0.75rem; }
.vsr__mini-header .vsr__ctrl { padding: 6px; font-size: 0.75rem; }
.vsr__mini-notice { margin: 0; padding: 4px 8px; font-size: 0.75rem; background: #18382f; }
.vsr--mini-window .vsr__viewport { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; }
.vsr--mini-window .vsr__stage { min-height: 0; height: auto; flex: 1 1 0; }
.vsr--mini-window .vsr__stage > .vsr__tile { min-height: 0 !important; }
.vsr--mini-window .vsr__cam-off-panel { max-height: 60px; overflow: auto; flex: 0 0 auto; }
.vsr--mini-window .vsr__audio-settings,
.vsr--mini-window .vsr__react-group,
.vsr--mini-window .vsr__layout-wrap,
.vsr--mini-window .vsr__grid-toolbar { display: none; }
.vsr--mini-window .vsr__controls { flex-wrap: nowrap; overflow-x: auto; }
.vsr--mini-window .vsr__controls > * { flex-shrink: 0; }
</style>

<style scoped>
.vsr__stage--side-left .vsr__tile--featured{grid-column:2!important;grid-row:1 / -1!important}.vsr__stage--side-right .vsr__tile--featured{grid-column:1!important;grid-row:1 / -1!important}.vsr__stage--side-left .vsr__tile--pip{grid-column:1!important}.vsr__stage--side-right .vsr__tile--pip{grid-column:2!important}.vsr__stage--side-left .vsr__tile--pip,.vsr__stage--side-right .vsr__tile--pip{min-height:0!important;max-height:none;align-self:center}
</style>

<style scoped>.vsr__screen-overlay{position:absolute;inset:0;z-index:5;pointer-events:none}.vsr__screen-overlay :deep(button),.vsr__screen-overlay :deep(input),.vsr__screen-overlay :deep(select),.vsr__screen-overlay :deep(textarea){pointer-events:auto}</style>
