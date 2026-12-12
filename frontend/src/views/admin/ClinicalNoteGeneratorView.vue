<template>
  <ClinicalWorkspaceFrame :enabled="canUseTool && clinicalWorkspaceBranding" :immersive="!isEmbedded" :compact="isEmbedded" :show-back="!isEmbedded" :tenant-id="supervisorReviewItem?.agencyId || noteAidAgencyId || currentAgencyId" :context-label="noteWorkspaceLabel" :tagline="!isEmbedded"  :return-label="noteIsOpen ? 'Back to Note Workspace' : 'Back to app'" @back="backFromClinicalWorkspace">
  <div class="na-app" :class="{ 'na-app--embedded': isEmbedded, 'na-app--supervisor-full': !!supervisorReviewItem && supervisorReviewFullPage }">
    <section v-if="contextError && !isTerminationAid && !showTreatmentPlanWorkspace && !intakePlanWork" role="status" class="na-status na-context-notice" aria-label="Service and billing setup">
      <strong>Service and billing setup</strong>
      <p>{{ contextError }}</p>
      <button type="button" class="na-btn-outline" :disabled="loadingContext" @click="loadContext">Retry setup</button>
      <p v-if="signedNoteViewerId || chartNoteReadOnly">This setup notice does not change the saved note. Ask the practice’s billing team to review the payer and coverage settings before preparing a claim.</p>
    </section>
    <section v-if="workspaceNavigationMessage" class="na-status" :role="workspaceNavigationSaving ? 'status' : 'alert'" data-testid="workspace-navigation-status">
      <p>{{ workspaceNavigationMessage }}</p>
      <template v-if="pendingWorkspaceNavigation && !workspaceNavigationSaving">
        <button ref="navigationKeepEditingButton" type="button" class="na-btn-outline" @click="keepEditingWorkspace">Keep editing</button>
        <button type="button" class="na-btn-outline" @click="retryWorkspaceNavigation">Try saving again</button>
        <button type="button" class="na-btn-outline" @click="discardWorkspaceChangesAndContinue">Discard unsaved note changes and continue</button>
      </template>
    </section>
    <p v-if="hasOpenNote && (isWorkspaceHydrating() || approvingNote)" class="na-status" role="status" data-testid="workspace-editing-paused">
      {{ isWorkspaceHydrating() ? 'Loading this note. Editing will be available when it is ready.' : 'Finishing your note. Editing will be available when this finishes.' }}
    </p>
    <header v-if="!isEmbedded" v-show="!supervisorReviewItem" class="na-topbar">
      <div class="na-brand">
        <img v-if="clinicalWorkspaceBranding" class="na-brand-mark" :src="AURICWELL_MARK_URL" alt="AuricWell" />
        <div>
          <div class="na-brand-title">Note Workspace</div>
          <div class="na-brand-sub">Powered by Narriva</div>
        </div>
      </div>
      <div class="na-topbar-actions">
      <router-link class="na-archive-btn na-nav-link" :to="orgTo('/my-schedule')">My Schedule</router-link>
      <router-link class="na-archive-btn na-nav-link" :to="orgTo('/tasks')">Tasks</router-link>
      <router-link v-if="therapyNotesWriterPath" class="na-archive-btn na-nav-link" :to="therapyNotesWriterPath">
        {{ THERAPY_NOTES_QUICK_COPY_TITLE }}
      </router-link>
      <div class="na-topbar-counts" aria-live="polite">
        <span v-if="workQueueTodoCount"><strong>{{ workQueueTodoCount }}</strong> to do</span>
        <span v-if="(workQueueTodoCount) && inProgressDraftCount" class="na-topbar-counts__sep" aria-hidden="true">·</span>
        <span v-if="inProgressDraftCount"><strong>{{ inProgressDraftCount }}</strong> in progress</span>
      </div>
      <button
        type="button"
        class="na-archive-btn"
        @click="libraryCollapsed = !libraryCollapsed"
      >
        {{ libraryCollapsed ? 'Show library' : 'Hide library' }}
      </button>
      <button
        type="button"
        class="na-archive-btn"
        @click="workQueueCollapsed = !workQueueCollapsed"
      >
        {{ workQueueCollapsed ? 'Show queue' : 'Hide queue' }}
      </button>
      <button type="button" class="na-archive-btn" @click="showContactWork = !showContactWork">Contact documentation<span v-if="contactDocumentationCount"> ({{ contactDocumentationCount }})</span></button>
      <button type="button" class="na-archive-btn" @click="showTerminationOutcomes = !showTerminationOutcomes">Termination outcomes</button>
      <button type="button" class="na-archive-btn" @click="refreshWorkspace">Refresh</button>
      <ClinicalWorkArchiveControl v-if="!demoPresentation" :agency-id="Number(noteAidAgencyId || currentAgencyId)" @changed="refreshWorkspace" />
      <button type="button" class="na-archive-btn" @click="focusArchivedShelf">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M3 7h18v13H3zM3 7l2-3h14l2 3" />
        </svg>
        Archive
      </button>
      </div>
    </header>

    <ContactDocumentationQueue v-if="showContactWork && canUseTool" :agency-id="Number(noteAidAgencyId || currentAgencyId) || null" @pending-count="contactDocumentationCount = $event" />

    <NoteAidTerminationOutcomes v-if="showTerminationOutcomes && canUseTool && !isEmbedded" :agency-id="Number(noteAidAgencyId || currentAgencyId) || null" />

    <div v-if="fromIndirectSession" class="na-indirect-banner" role="status">
      <span>
        You’re still clocked in on Log Time — {{ noteWorkspaceLabel }} (Tools &amp; Aids → AI Tools) counts on that session.
        Use the clock chip or Back to Log Time when you’re done.
      </span>
      <button type="button" class="na-indirect-back" @click="returnToLogTime">
        Back to Log Time
      </button>
    </div>

    <div v-if="!canUseTool" class="na-shell na-shell--empty">
      <div class="na-empty-card">
        <strong>Not available</strong>
        <p>
          This tool is not enabled for your current organization.
          Ask an admin to enable <strong>Clinical Note Generator</strong> or <strong>Note Workspace</strong> in Organization Settings.
        </p>
      </div>
    </div>

    <section v-else-if="routedPlanPending" class="na-context-notice" role="status" aria-live="polite" aria-label="Loading treatment plan">
      <h2>Opening treatment plan…</h2><p>Loading the saved plan and your working revision.</p>
    </section>
    <div
      v-else
      class="na-shell"
      :class="{
        'na-shell--library-collapsed': libraryCollapsed && !libraryExpanded,
        'na-shell--library-expanded': libraryExpanded && !libraryCollapsed,
        'na-shell--queue-collapsed': workQueueCollapsed || isEmbedded,
        'na-shell--note-focused': hasOpenNote && !isEmbedded,
        'na-shell--embedded': isEmbedded,
        'na-shell--supervisor-review': !!supervisorReviewItem,
        'na-shell--supervisor-full': !!supervisorReviewItem && supervisorReviewFullPage,
        'na-shell--treatment-plan': showTreatmentPlanWorkspace
      }"
    >
      <ClinicalNoteLibrarySidebar
        v-if="!isEmbedded"
        v-show="!showTreatmentPlanWorkspace && !(supervisorReviewItem && supervisorReviewFullPage)"
        :data-analytics-area="demoPresentation ? 'note-library' : undefined"
        title="Note Library"
        :allow-create="false"
        :drafts="recentDrafts"
        :work-queue-items="workQueueItems"
        :highlighted-note="highlightedWorkNote"
        @highlight-note="highlightedWorkNote = $event"
        :signed-sessions="signedNoteSessions"
        :loading="!workspaceReady || recentLoading || workQueueLoading"
        :error="recentError"
        :selected-id="draftId"
        :selected-work-queue-id="activeWorkQueueItemId"
        v-model:tab="sidebarTab"
        v-model:search="draftSearch"
        v-model:group-by="libraryGroupBy"
        v-model:date-order="libraryDateOrder"
        v-model:connection-filter="libraryConnectionFilter"
        v-model:tenant-filter="libraryTenantFilter"
        v-model:collapsed="libraryCollapsed"
        v-model:expanded="libraryExpanded"
        :type-label="draftNoteTypeLabel"
        @select="onLibrarySidebarSelect"
        @delete="onLibrarySidebarDelete"
      />

      <main
        ref="naMainEl"
        :data-analytics-area="demoPresentation ? (supervisorReviewItem ? 'co-sign' : 'note-editor') : undefined"
        v-show="(!!postSignatureNotice && !hasOpenNote) || !!supervisorReviewItem || showTreatmentPlanWorkspace || !libraryExpanded || libraryCollapsed"
        class="na-main"
        :class="{ 'na-main--start': showStartPage, 'na-main--library': showAidPicker }"
      >
        <p v-if="supervisorReviewNotice" class="na-sign-attest" role="status">{{ supervisorReviewNotice }}</p>
        <div v-if="postSignatureNotice && !hasOpenNote && !showTreatmentPlanWorkspace" class="na-sign-attest na-post-signature" role="status">
          <strong>{{ postSignatureNotice.message }}</strong>
          <button v-if="postSignatureNotice.nextPlan" type="button" class="na-btn-primary" @click="activateWorkQueueItem(postSignatureNotice.nextPlan)">Write treatment plan</button>
          <button v-if="postSignatureNotice.noteId" type="button" class="na-btn-outline" @click="openSignedClinicalNote(postSignatureNotice.noteId, { agencyId: postSignatureNotice.agencyId })">View chart note</button>
        </div>
        <ClinicalAppointmentAlertGate v-if="effectiveClientId && (noteAidAgencyId || currentAgencyId) && !supervisorReviewItem && !showTreatmentPlanWorkspace && !intakePlanWork && !isTerminationAid && !signedNoteViewerId"
          :agency-id="Number(noteAidAgencyId || currentAgencyId)" :client-id="Number(effectiveClientId)"
          :clinical-session-id="sessionClinicalSessionId || bookingContext.clinicalSessionId || null"
          :office-event-id="sessionOfficeEventId || bookingContext.officeEventId || null"
          :date-of-service="dateOfService || ''" :read-only="!!(chartNoteReadOnly || signedNoteViewerId)"
          @blocked="appointmentAlertBlocked = $event" />
        <section v-if="supervisorReviewItem?.treatmentPlanId" class="na-supervisor-review">
          <button type="button" class="na-btn-outline" @click="closeSupervisorReview">Back to my work</button>
          <SupervisionDocumentationPanel :key="supervisorReviewItem.id" mode="queue" :agency-id="supervisorReviewItem.agencyId"
            :provider-id="supervisorReviewItem.providerId" :initial-plan-id="supervisorReviewItem.treatmentPlanId"
            @plan-reviewed="closeSupervisorReview(); loadCosignQueue()" />
        </section>
        <ClinicalNoteSupervisorReview
          v-else-if="supervisorReviewItem"
          :key="`${supervisorReviewItem.agencyId}-${supervisorReviewItem.clinicalNoteId}`"
          :note-id="supervisorReviewItem.clinicalNoteId"
          :revision-id="supervisorReviewItem.clinicalRevisionId || null"
          :agency-id="supervisorReviewItem.agencyId"
          :provider-id="supervisorReviewItem.providerId || null"
          :client-name="supervisorReviewItem.clientName || ''"
          :full-page="supervisorReviewFullPage"
          :quick-sign-requested="supervisorReviewItem.quickSignRequested === true"
          class="na-supervisor-review"
          @signed="onSupervisorReviewCompleted"
          @returned="onSupervisorReviewReturned"
          @open-full="supervisorReviewFullPage = true"
          @close="closeSupervisorReview"
        />
        <section v-if="guidedPlanSignatureId && planReviewResume" class="na-session-card">
          <h2>Complete treatment plan signature</h2>
          <p v-if="approvalError" class="error" role="alert">{{ approvalError }}</p>
          <TreatmentPlanApprovalPanel :agency-id="chartAgencyIdForSave" :client-id="effectiveClientId"
            :plan-id="guidedPlanSignatureId" @updated="resumeAfterGuidedPlan" />
        </section>
        <NoteAidTreatmentPlanImportReview
          v-else-if="showTreatmentPlanWorkspace"
          full-page
          :client-label="intakePlanWork?.clientName || selectedClient?.full_name || selectedClient?.fullName || ''"
          :intake-date="intakePlanWork?.date || ''"
          :open="showPlanImportReview"
          :agency-id="intakePlanWork?.agencyId || chartAgencyIdForSave"
          :client-id="effectiveClientId"
          :credential-tier="derivedTier"
          :source-intake-note-id="intakePlanWork?.sourceIntakeNoteId || null"
          :signed-intake-href="signedPlanIntakeHref"
          :client-chart-href="clientProfileHref"
          :intake-status="chartTreatmentPlanIntakeStatus"
          :initial-text="pastedPlanText"
          :plan-id="planDraftEditorId"
          :mode="planImportReviewMode"
          :initial-plan="planDraftInitialPlan"
          :renewal-reason="planUpdaterRenewalReason"
          :progress-excerpt="planUpdaterProgressExcerpt"
          :return-to-chart="!!clientProfileHref && !embedded && !reviewingTransitionPlan"
          :guided-import-review="reviewingTransitionPlan"
          :guided-plan-update="reviewingTransitionPlan"
          @return-to-chart="returnToTreatmentPlanChart"
          @close="intakePlanWork ? closeNoteWorkspace() : closePlanDraftEditor()"
          @saved="onPlanImportSaved"
        />
        <div v-show="!supervisorReviewItem && !showTreatmentPlanWorkspace">
        <ClinicalNoteReviewRequests
          v-if="signedNoteViewerId && activeNoteReviewRequests.length"
          :requests="activeNoteReviewRequests"
          @acknowledged="loadNoteReviewWork(); signedNoteDetail?.refresh()"
          @correct="beginAmendmentFromSignedNote"
          @open-version="openRequestedNoteVersion"
        />
        <NoteAidIntakeDraftEditor
          v-if="showIntakeDraftEditor && effectiveClientId"
          :client-id="effectiveClientId"
          :intake-draft-id="intakeDraftEditorId"
          @close="closeIntakeDraftEditor"
          @open-plan="onIntakeEditorOpenPlan"
          @finalized="onIntakeDraftEditorFinalized"
        />

        <section v-if="archivedDraftOpen && !showIntakeDraftEditor" class="na-session-card" aria-label="Archived draft" data-testid="archived-draft">
          <h2>Archived draft</h2>
          <p>Review the saved text below. You can reopen this draft if the appointment still needs a note.</p>
          <p v-if="inputText" class="na-archived-text">{{ inputText }}</p>
          <template v-for="(value, section) in workspaceAuthoredText.sections" :key="section">
            <h3>{{ section }}</h3><p class="na-archived-text">{{ value }}</p>
          </template>
          <button class="na-btn-outline" type="button" :disabled="archivingDraft || workspaceHydrateDepth || !draftRevision" @click="reopenArchivedDraft">Reopen this draft for editing</button>
          <router-link :to="orgTo('/my-schedule')" target="_blank" rel="noopener">Open My Schedule in another tab</router-link>
          <p v-if="archiveMessage" role="alert">{{ archiveMessage }}</p>
        </section>

        <div v-if="!archivedDraftOpen" v-show="!showIntakeDraftEditor">

        <div v-if="draftSaveConflict" class="error" role="alert" data-testid="draft-save-conflict">
          <p>{{ draftSaveConflict }}</p>
          <p v-if="draftConflictReloadError">{{ draftConflictReloadError }}</p>
          <router-link v-if="draftEditingBlocked" :to="{path: noteAidPath({organizationSlug: route.params.organizationSlug}), query: {draftId: String(draftId), agencyId: String(noteAidAgencyId || currentAgencyId)}}" target="_blank" rel="noopener">Open saved draft in another tab</router-link>
          <button v-else type="button" class="na-btn-outline" :disabled="draftConflictReloading || generating" @click="reloadConflictedDraft">{{ draftConflictReloading ? 'Loading saved version…' : 'Reload saved version' }}</button>
        </div>

        <div v-if="therapyContext && hasOpenNote" class="na-context-strip">
          <strong>Therapy Notes context</strong>
          <span v-if="therapyContext.therapySummary">{{ therapyContext.therapySummary }}</span>
          <span v-if="therapyContext.therapyCalendarLabel"> · {{ therapyContext.therapyCalendarLabel }}</span>
        </div>

        <div v-if="viewingChartNote && hasOpenNote" class="na-context-strip" :class="viewingChartNote.standalone ? 'na-context-strip--warn' : 'na-context-strip--soft'">
          <strong>{{ viewingChartNote.standalone ? 'Standalone note' : 'Chart note' }}</strong>
          <span v-if="viewingChartNote.standalone">
            — copy sections for Therapy Notes. Not linked to a scheduled session or claim.
          </span>
          <span v-else> — {{ viewingChartNoteIsSigned ? 'opened from the clinical chart (read-only copy).' : 'opened from the clinical chart (unsigned).' }}</span>
          <span v-if="viewingChartNote.title"> · {{ viewingChartNote.title }}</span>
        </div>

        <div v-if="hasOpenNote" class="na-context-strip na-context-strip--soft">
          <span><strong>Credential:</strong> {{ loadingContext ? 'Loading…' : contextError ? 'Unavailable — retry setup' : (providerCredentialText || 'Not set') }}</span>
          <span v-if="dateOfService"><strong>Date of service</strong> {{ dateOfService }}</span>
          <span v-if="currentDraftCreatedAt"><strong>Created:</strong> {{ formatCreatedDisplay(currentDraftCreatedAt) }}</span>
          <span v-if="lastSavedAt"><strong>Last server save:</strong> {{ lastSavedAt }}</span>
          <span v-else-if="draftId" class="muted">Draft #{{ draftId }}</span>
          <button
            v-if="canDeleteCurrentDraft"
            type="button"
            class="na-link-btn na-link-btn--danger"
            :disabled="deletingCurrentDraft"
            @click="deleteCurrentDraft"
          >
            {{ deletingCurrentDraft ? 'Deleting…' : 'Delete draft' }}
          </button>
          <span v-if="approvalMessage" class="hint">{{ approvalMessage }}</span>
          <span v-if="approvalError" class="na-delete-err">{{ approvalError }}</span>
        </div>

        <section v-if="intakePlanWork" class="na-session-picker">
          <div class="na-aid-picker-head">
            <button type="button" class="na-aid-picker-back" @click="closeNoteWorkspace">← My Work</button>
            <strong>Initial treatment plan</strong>
          </div>
          <p>{{ intakePlanWork.clientName }} · Intake date {{ intakePlanWork.date }}</p>
          <a v-if="signedPlanIntakeHref" :href="signedPlanIntakeHref" target="_blank" rel="noopener" class="na-btn-outline">View signed intake (new tab)</a>
          <p v-if="loadingIntakePlan" role="status">Loading the signed intake…</p>
          <p v-if="approvalError" class="na-delete-err" role="alert">{{ approvalError }}</p>
          <template v-if="intakePlanWork.treatmentPlanPrepared && intakePlanWork.treatmentPlanId">
            <button v-if="clientProfileHref" type="button" class="na-btn-outline" @click="returnToTreatmentPlanChart">Review saved plan in chart</button>
            <TreatmentPlanApprovalPanel :agency-id="intakePlanWork.agencyId" :client-id="intakePlanWork.clientId"
              :plan-id="intakePlanWork.treatmentPlanId" @updated="onIntakePlanSigned" />
          </template>
          <button v-else-if="!loadingIntakePlan" type="button" class="na-btn-primary" @click="openIntakePlanWork(intakePlanWork)">
            {{ approvalError ? 'Retry loading plan' : 'Continue treatment plan' }}
          </button>
          <span v-if="approvalMessage" role="status">{{ approvalMessage }}</span>
        </section>

        <div v-else-if="openingInitialSelection"
          class="na-session-loading" role="status">Opening the saved note…</div>
        <template v-else-if="showStartPage">
        <p v-if="approvalError" class="na-delete-err" role="alert">{{ approvalError }}</p>
        <NoteAidStartPage
          :heading="demoPresentation?.heading || ''"
          :description="demoPresentation?.description || ''"
          :session-linked-only="demoLinkedWorkspace"
          :has-next-in-progress="!!nextInProgressRow"
          :has-next-in-queue="!!nextInQueueItem"
          @create="beginCreateNote"
          @next-in-progress="openNextInProgress"
          @next-in-queue="openNextInQueue"
        />
        <div v-if="individualSchedulingEnabled && quickWorkspaceAids.length" class="na-workspace-quick-aids" aria-label="Note tools">
          <button v-for="tool in quickWorkspaceAids" :key="tool.aid.id" type="button" class="na-archive-btn" @click="onLibrarySelect(tool)">
            {{ tool.aid.id === 'code_decider' ? 'Note Decider' : 'Diagnosis' }}
          </button>
        </div>
        </template>

        <section v-else-if="showActualSessionPicker || (needsActualProgressSession && !draftId)" class="na-session-picker" aria-label="Choose an actual session">
          <div class="na-aid-picker-head">
            <button type="button" class="na-aid-picker-back" @click="cancelActualSessionPicker">← Back</button>
            <strong>Start a note from an actual session</strong>
          </div>
          <p class="na-field-hint">Choose the correct appointment to start documenting.</p>
          <div v-if="unlinkedWorkItem" class="na-workspace-actions">
            <span>This task has no appointment or claim.</span>
            <button type="button" class="na-btn-outline" :disabled="removingWorkItem" @click="onWorkQueueDeleteDraft(unlinkedWorkItem)">Remove from My Work</button>
          </div>
          <p v-if="approvalError" class="na-delete-err" role="alert">{{ approvalError }}</p>
          <NoteAidDocumentationQueue
            :agency-id="noteAidAgencyId || currentAgencyId"
            :client-id="selectedClientId"
            :session-only="true"
            @select="onDocumentationQueueSelect"
          />
        </section>

        <NoteAidLibraryPanel
          v-else-if="showAidPicker"
          :categories="libraryCategories"
          :user-id="libraryUserId"
          @select="onLibrarySelect"
        >
          <template #before>
            <div class="na-aid-picker-head">
              <button type="button" class="na-aid-picker-back" @click="cancelAidPicker">← Back</button>
              <strong>Choose a note tool</strong>
            </div>
          </template>
        </NoteAidLibraryPanel>

        <div v-else-if="hasOpenNote" class="clinical-note-workspace" data-note-workspace :inert="isWorkspaceHydrating() || approvingNote ? '' : null" :aria-busy="isWorkspaceHydrating() || approvingNote">
        <header class="na-workspace-head">
          <button type="button" class="na-workspace-close" @click="closeNoteWorkspace">← Close</button>
          <div class="na-workspace-title">
            <strong>{{ workspaceTitle }}</strong>
            <span v-if="signedNoteViewerId && viewingChartNoteIsSigned" class="na-finalized-badge">{{ viewingChartNote?.needsSupervisorCosign ? 'Awaiting supervisor' : 'Signed' }}</span>
            <span v-else-if="signedNoteViewerId && viewingChartNoteReviewed" class="na-finalized-badge">Reviewed</span>
            <span v-else-if="signedNoteViewerId && viewingChartNote" class="na-draft-badge">Unsigned</span>
            <span v-else-if="signedNoteViewerId" class="na-draft-badge">Loading…</span>
            <span v-else-if="draftId" class="na-draft-badge">Draft</span>
          </div>
          <div class="na-workspace-actions">
            <span v-if="draftSaveStatus" class="na-autosave-hint" role="status" data-testid="draft-save-status">{{ draftSaveStatus }}</span>
          </div>
        </header>

        <ClinicalNoteNavigator v-if="!isTerminationAid" />

        <section data-note-field="planStatus" v-if="requiresProgressPlan && !chartNoteReadOnly && !signedNoteViewerId" class="na-session-card" :class="{ 'na-plan-warning': !loadingClientPlan && !progressPlanIsCurrent }" aria-label="Treatment plan for this session">
          <h2>Treatment plan for this session</h2>
          <p v-if="loadingClientPlan" role="status">Checking the plan for this session…</p>
          <template v-else>
            <p v-if="clientPlanError" role="alert">{{ clientPlanError }}</p>
            <p v-else-if="usingPendingTreatmentPlan" role="status">{{ activeNotePlan?.title || 'Treatment plan' }} · Awaiting supervisor approval. Its goals and objectives are available for this note.</p>
            <p v-else-if="planWithoutGoals" role="status">Treatment-plan exception acknowledged for this visit. Continue writing the note without plan goals.</p>
            <p v-else-if="!progressPlanIsCurrent" role="status">{{ encounterPlanBlockMessage }}</p>
            <p v-else>{{ activeNotePlan?.title || 'Treatment plan' }} · {{ treatmentPlanDate(activeNotePlan?.effective_date || activeNotePlan?.created_at) || 'Approved' }}</p>
            <p v-if="progressPlanIsCurrent && encounterPlanEligibility.message">{{ encounterPlanEligibility.message }}</p>
            <p v-if="!progressPlanIsCurrent && notePlanHistory.length">Choose an approved plan from this client’s chart to use for this visit.</p>
            <p v-if="defaultForEncounter">Active documentation plan for this visit: {{ defaultForEncounter.title }} · {{ treatmentPlanDate(defaultForEncounter.effective_date || defaultForEncounter.created_at) }}</p>
            <label v-if="notePlanHistory.length" class="na-label">Attach to this note only
              <select class="na-input" :value="requestedNotePlanId || ''" :disabled="loadingNotePlanHistory || generating || !!generatedPlanReference" @change="chooseNotePlan">
                <option value="">{{ progressPlanIsCurrent && !requestedNotePlanId ? 'My documentation plan' : 'Choose an approved plan' }}</option>
                <option v-if="usingPendingTreatmentPlan" :value="activeNotePlan.id">{{ activeNotePlan.title || 'Treatment plan' }} · Awaiting approval</option>
                <option v-for="plan in notePlanHistory" :key="plan.id" :value="plan.id">
                  {{ treatmentPlanDate(plan.effective_date || plan.created_at) }} · {{ plan.title || 'Treatment plan' }} · #{{ plan.id }}
                </option>
              </select>
            </label>
            <p v-if="notePlanHistoryError" role="alert">{{ notePlanHistoryError }}</p>
            <button v-if="requestedNotePlanId && notePlanOverride && notePlanOverride.status!=='draft' && !generatedPlanReference" type="button" class="na-btn-outline" :disabled="savingPlanDefault || loadingNotePlanHistory" @click="makeActiveAndAttach">Make active and attach to this note</button>
            <small v-if="requestedNotePlanId && !generatedPlanReference">Changing your default applies to future notes for this client.</small>
            <p v-if="planDefaultNotice" role="status">{{ planDefaultNotice }}</p>
            <label v-if="pendingPlanChoice && canAcknowledgePlanException" class="na-check na-plan-acknowledgment">
              <input type="checkbox" :checked="usingPendingTreatmentPlan" :disabled="loadingNotePlanHistory || generating || !!generatedPlanReference" @change="choosePendingPlan" />
              Use {{ pendingPlanChoice.title || 'this treatment plan' }} for this note while it awaits supervisor approval.
            </label>
            <label v-if="pendingPlanChoice && canAcknowledgePlanException && !usingPendingTreatmentPlan" class="na-check na-plan-acknowledgment">
              <input v-model="acknowledgePlanException" type="checkbox" />
              Continue without treatment plan goals for this visit.
            </label>
            <label v-if="!pendingPlanChoice && canAcknowledgePlanException" class="na-check na-plan-acknowledgment">
              <input v-model="acknowledgePlanException" type="checkbox" />
              I acknowledge that this visit has no eligible approved treatment plan, including any required supervisor cosignature.
            </label>
            <button v-if="pendingTransitionPlan && !clientPlanError" type="button" class="na-btn-primary" @click="openTransitionIntake">
              {{ chartIntakeNotes.some(note => note.records_import && note.status !== 'final') ? 'Review imported intake and treatment plan' : 'Review imported treatment plan' }}
            </button>
            <button v-if="!progressPlanIsCurrent && !planExceptionAccepted && !clientPlanError && !awaitingPlanSupervisor" type="button" class="na-btn-primary"
              @click="openEncounterTreatmentPlan">
              {{ planRenewalStatus.required ? 'Review and renew treatment plan' : planAwaitingReview?.status === 'draft' ? 'Continue treatment plan' : latestTreatmentPlan ? 'Review treatment plan' : 'Create treatment plan' }}
            </button>
            <button v-if="clientPlanError || awaitingPlanSupervisor" type="button" class="na-btn-outline" @click="loadClientTreatmentPlan(effectiveClientId)">Reload treatment plans</button>
          </template>
        </section>
        <details v-if="isProgressAid && !chartNoteReadOnly && !loadingClientPlan && chartIntakeSource
          && chartIntakeSource.clientId === Number(effectiveClientId) && chartIntakeSource.agencyId === Number(chartAgencyIdForSave)"
          class="na-progress-diagnoses">
          <summary>Diagnoses on file · {{ primaryChartDiagnosis?.icd10_code || 'No primary diagnosis' }}</summary>
          <dl v-if="chartDiagnoses.length">
            <template v-for="dx in chartDiagnoses" :key="dx.icd10_code">
              <dt><strong>{{ dx.icd10_code }}</strong> · {{ dx.description || 'Description unavailable' }}<span v-if="Number(dx.is_primary) === 1"> · Primary</span></dt>
              <dd>{{ dx.justification || 'No justification on file' }}</dd>
            </template>
          </dl>
          <p v-else>No current diagnoses on file.</p>
        </details>
        <div v-if="durationCodeMismatch && !chartNoteReadOnly && !isTerminationAid" class="na-duration-mismatch" role="status">
          <p>{{ durationCodeMismatch.minutes }} minutes is outside the range for {{ durationCodeMismatch.currentCode }}.</p>
          <button v-if="durationCodeMismatch.proposedCode" type="button" class="na-btn-primary"
            :disabled="narrivaServiceSaving || narrivaServiceLoading" @click="applyDurationServiceCode">
            Use {{ durationCodeMismatch.proposedLabel }} for {{ durationCodeMismatch.minutes }} minutes
          </button>
          <p v-else>Enter the actual duration or select an applicable service code.</p>
        </div>
        <section v-if="privacyProposal && !chartNoteReadOnly && !signedNoteViewerId && !workspaceHydrateDepth" ref="privacyReviewPanel" tabindex="-1" class="na-session-card" aria-label="Review privacy changes">
          <h3>Review privacy changes</h3>
          <p>Check that each replacement preserves who did what. You can revise the original wording before generating.</p>
          <details v-for="change in privacyProposal.changes" :key="change.key" open>
            <summary>{{ change.label }}</summary>
            <p><strong>Current</strong> · {{ change.before }}</p>
            <p><strong>Proposed</strong> · {{ change.after }}</p>
          </details>
          <button class="na-btn-outline" type="button" @click="applyPrivacyProposal">Use these replacements</button>
          <button class="na-link-btn" type="button" @click="privacyProposal = null">Keep editing</button>
        </section>
        <div v-if="workspaceHydrateDepth && !showAidPicker" class="na-session-loading" role="status">Loading the saved session and note…</div>
        <section v-if="!chartNoteReadOnly && !demoPresentation && !workspaceHydrateDepth" class="na-draft-continuity" aria-label="Draft saving and recovery">
          <p v-if="draftSaveFailure" role="alert">{{ draftSaveFailure }} <button type="button" class="na-btn-outline" :disabled="autosaveState === 'Saving…' || !!draftSaveConflict" @click="saveDraftNow">Try saving again</button></p>
          <p v-if="pendingTextRestore" role="status" data-testid="draft-restore-review">Restored text is open for review and has not been saved to the server. Review the note, then <button type="button" class="na-btn-outline" :disabled="autosaveState === 'Saving…'" @click="saveDraftNow">Save restored text</button>.</p>
          <p v-if="recoveryStatus" role="status" data-testid="draft-recovery-status">{{ recoveryStatus }}</p>
          <p v-if="recoveryError" role="alert" data-testid="draft-recovery-error"><strong>Device recovery</strong> · {{ recoveryError }}</p>
          <section v-if="recoveryEntries.length" class="na-recovery-offer" data-testid="draft-recovery-offer">
            <strong>Unsaved text is available from this browser</strong>
            <p>Connect and sign in to review a recovery copy. It is not a server-saved or signed note.</p>
            <ul><li v-for="record in recoveryEntries" :key="record.id">
              <span>{{ recoveryTimeLabel(record.createdAt) }}</span>
              <button type="button" class="na-btn-outline" :disabled="recoveryBusy || autosaveState === 'Saving…'" @click="reviewRecoveryCopy(record)">Review recovered text</button>
              <button type="button" class="na-link-btn" :disabled="recoveryBusy" @click="discardRecoveryCopy(record)">Discard this recovery copy</button>
            </li></ul>
          </section>
          <DraftTextComparison v-if="recoveryPreview" :current-text="workspaceAuthoredText" :selected-text="recoveryPreview.text"
            selected-label="Recovered text" :description="recoveryPreview.captureKind === 'unlinked' ? 'This text was captured before it was linked to an appointment. Confirm that it belongs in this note before using it.' : recoveryPreview.serverChanged ? 'The server draft has changed since this copy was recorded. Compare both versions before using recovered text.' : 'Compare recovered text with the current draft before choosing what to keep.'"
            :disabled="recoveryBusy || autosaveState === 'Saving…' || !!draftSaveConflict || narrivaServiceSaving || scrubbingIdentifiers" @choose="applyRecoveryCopy" @cancel="recoveryPreview = null" />
          <ClinicalDraftHistory v-if="draftId && !currentDraftArchivedAt" :draft-id="draftId" :agency-id="noteAidAgencyId || currentAgencyId"
            :scope-key="draftContinuityScopeKey" :current-text="workspaceAuthoredText" :disabled="autosaveState === 'Saving…' || generating || approvingNote || narrivaServiceSaving || scrubbingIdentifiers"
            :restore-blocked-reason="historyRestoreBlockedReason" @restore="applySavedDraftText" />
        </section>
        <div v-if="scheduledTimingDiffers && !chartNoteReadOnly && !signedNoteViewerId && !workspaceHydrateDepth && !showAidPicker" class="na-autosave-status na-scheduled-time" role="status">
          <span>Booked for {{ scheduledEncounterTiming.start }}–{{ scheduledEncounterTiming.end }} ({{ scheduledEncounterTiming.minutes }} min). The note has different documented times.</span>
          <button type="button" class="na-btn-outline" @click="restoreScheduledEncounterTiming">Use scheduled time</button>
        </div>
        <NoteAidQuickSessionBar
          data-note-section="Encounter details"
          v-if="!isTerminationAid && !showAidPicker && !workspaceHydrateDepth && !signedNoteViewerId"
          :client-label="noteSubjectLabel"
          :client-linked="!!effectiveClientId"
          :profile-href="clientProfileHref"
          :payer-label="sessionPayerLabel"
          v-model:date-of-service="dateOfService"
          :service-label="quickSessionServiceLabel"
          :service-code="quickSessionServiceCodeValue"
          :service-code-choices="quickSessionServiceCodeChoices"
          :all-service-code-choices="rawEligibleServiceCodes"
          :describe-service-code="serviceCodeDescription"
          :billing-primary-units="billingPrimaryUnits"
          v-model:participants="sessionParticipants"
          v-model:participants-detail="sessionParticipantsDetail"
          v-model:duration-minutes="sessionDurationMinutes"
          v-model:location-model="sessionLocationModel"
          :location-label="sessionLocationLabel"
          :location-choices="sessionLocationChoices"
          v-model:start-time="sessionStartTimeLocal"
          v-model:end-time="sessionEndTimeLocal"
          :clinician-label="sessionClinicianLabel"
          :participants-flag="sessionParticipantsFlag"
          :attendees-required="familyAttendeesRequired"
          :editable="!chartNoteReadOnly && !narrivaServiceSaving && !narrivaServiceLoading"
          :finalized="!!signedNoteViewerId"
          :duration-hint="sessionDurationHint"
          :billing-addons="billingAddons"
          :addon-menu-options="noteAidAddonMenuOptions"
          :include-interactive-complexity="includeInteractiveComplexity"
          :include-after-hours99051="includeAfterHours99051"
          @update:service-code="selectEncounterService"
          @toggle-addon-code="toggleManualAddonCode"
        >
          <template #service-information><ServiceInformation v-if="actualServiceCode" presentation="button" :service-code="actualServiceCode" :agency-id="noteAidAgencyId || currentAgencyId" /></template>
          <template #service-assist><NarrivaClinicalAssist v-if="effectiveClientId && !signedNoteViewerId && !finalizedNarriva" kind="service" :agency-id="noteAidAgencyId || currentAgencyId" :source-text="inputText" @apply="applyClinicalAssist" /></template>
          <template #assessment-type><div v-if="actualServiceCode === 'H0031'" class="na-quick-session__cell">
            <label class="na-assessment-type" data-note-field="assessmentKind">Assessment type<select v-model="assessmentKind" @change="assessmentKindConfirmed=false"><option value="initial">Initial assessment</option><option value="additional">Additional / collateral assessment</option></select></label>
            <label v-if="assessmentKind !== (assessmentContext?.automaticKind || 'initial')" class="na-sign-check"><input v-model="assessmentKindConfirmed" type="checkbox" /> I confirm this assessment type matches the service performed.</label>
          </div></template>
        </NoteAidQuickSessionBar>
        <section v-if="audioOnlyNote && !chartNoteReadOnly && !signedNoteViewerId" class="narriva-encounter-confirmation">
          <label for="note-audio-only-reason"><strong>Audio only</strong> · Why was this format used?</label>
          <textarea data-note-field="audioOnlyReason" id="note-audio-only-reason" ref="audioOnlyReasonField" v-model="audioOnlyReason" class="na-textarea"
            rows="2" maxlength="2000" required :aria-invalid="audioOnlyReasonMissing && !audioOnlyReason.trim()"
            :aria-describedby="audioOnlyReasonMissing && !audioOnlyReason.trim() ? 'note-audio-only-error' : undefined" />
          <p v-if="audioOnlyReasonMissing && !audioOnlyReason.trim()" id="note-audio-only-error" role="alert">Enter the reason before signing.</p>
        </section>
        <PriorIntakeNotice v-if="!signedNoteViewerId && ['90791', '90792', 'H0031'].includes(actualServiceCode)" :sessions="signedNoteSessions" :client-id="effectiveClientId" :clinical-session-id="sessionClinicalSessionId" />
        <DraftAppointmentRepair data-note-field="appointment" v-if="draftId && !signedNoteViewerId && !isClientChartAid && !isReviewOnlyAid && !isTerminationAid" :draft-id="draftId" :draft-revision="draftRevision" :before-link="prepareDraftAppointmentRepair" @linked="onDraftAppointmentRepaired" @context="onDraftAppointmentContext" />
        <p v-if="draftId && needsActualProgressSession && !narrivaServiceLoading" class="na-context-strip na-context-strip--warn" role="alert">This saved draft has no verified session. Its text is preserved. Link its matching appointment above before saving, generating, or signing.</p>

        <section
          v-if="needsClientAttachStep"
          class="na-client-attach-step"
          aria-label="Attach client"
        >
          <nav class="na-client-attach-steps" aria-label="Note setup steps">
            <span class="na-client-attach-step-pill is-done">1. Note type</span>
            <span class="na-client-attach-steps-line" aria-hidden="true" />
            <span class="na-client-attach-step-pill is-active">2. Client / initials</span>
          </nav>
          <div class="na-client-attach-card">
            <h2>Attach a client</h2>
            <p>
              Choose a chart client or enter initials before writing
              <strong>{{ selectedAid?.label || 'this note' }}</strong>.
            </p>
            <NoteAidClientPicker
              v-model="selectedClientId"
              :agency-id="noteAidAgencyId || currentAgencyId"
              :selected-client="selectedClient"
              :allow-clear="canClearLinkedClient"
              :profile-href="clientProfileHref"
              :search-all-tenants="true"
              @select="onClientPicked"
              @clear="onClientCleared"
              @create-request="openCreateClientModal"
            />
            <label v-if="!selectedClientId" class="na-label" for="na-attach-initials">
              Client initials
              <input
                id="na-attach-initials"
                v-model="initials"
                class="na-input"
                maxlength="16"
                placeholder="e.g., SB"
                autocomplete="off"
              />
            </label>
            <p v-else class="na-field-hint">Chart client linked — you can continue writing.</p>
            <button
              type="button"
              class="na-generate"
              :disabled="!canContinueToWriteStep"
              @click="dismissClientAttachStep"
            >
              Continue to write
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </section>

        <div v-if="!needsClientAttachStep" class="na-write-after-attach">
        <NarrivaModeChooser v-if="!signedNoteViewerId && !chartNoteReadOnly && !finalizedNarriva" v-model="noteWriterMode" :default-mode="narrivaDefaultMode" :allow-manual="canUseManualSkipAi" :allow-narriva="narrivaFeatures.writing !== false" :hide-smart="isTerminationAid" :document-label="isTerminationAid ? 'termination' : 'session'" :allow-smart="!isTerminationAid && showCsNoteBuildPathway && narrivaFeatures.writing !== false" :saving="narrivaPreferenceSaving" :error="narrivaPreferenceError" @save-default="saveNarrivaDefault" />
        <button v-if="encounterToolLocked && (isClientChartAid || therapyNotesWriterOnly) && !chartNoteReadOnly && !signedNoteViewerId" class="na-btn-outline" type="button" :disabled="savingDraftManual || needsActualProgressSession" @click="saveDraftNow">{{ savingDraftManual ? 'Saving…' : 'Save draft' }}</button>
        <div v-if="!encounterToolLocked && (isClientChartAid || therapyNotesWriterOnly)" class="na-aid-bar">
          <div class="na-aid-bar-copy">
            <span class="na-aid-kicker">{{ selectedCategoryLabel || 'Selected aid' }}</span>
            <strong>{{ selectedAid?.label || (outputObj?.meta?.source === 'session_recording' ? 'Session Recording' : 'Note aid') }}</strong>
            <p v-if="selectedAidGuidance">{{ selectedAidGuidance }}</p>
            <p v-if="forceAutoSelect" class="na-field-hint">
              A current credential and an explicit eligible service are required before this note can be generated.
            </p>
          </div>
          <div class="na-aid-bar-actions">
            <button
              v-if="!chartNoteReadOnly"
              type="button"
              class="na-btn-outline"
              :disabled="savingDraftManual || needsActualProgressSession"
              @click="saveDraftNow"
            >
              {{ savingDraftManual ? 'Saving…' : 'Save Draft' }}
            </button>
            <button v-if="!isTerminationAid" type="button" class="na-change-aid" @click="changeNoteAid">Change tool</button>
          </div>
        </div>

        <section v-if="!signedNoteViewerId && !chartNoteReadOnly && !isClientChartAid && (narrivaServicePending || narrivaServiceLoading || narrivaServiceSaving || narrivaServiceError || sessionOfficeEventId && !sessionClinicalSessionId)"
          id="encounter-service-confirmation" tabindex="-1" class="narriva-encounter-confirmation narriva-service-confirm">
          <p v-if="narrivaServiceLoading || narrivaServiceSaving" role="status">{{ narrivaServiceSaving ? 'Saving encounter service…' : 'Loading encounter service…' }}</p>
          <p v-if="narrivaServiceError" role="alert">{{ narrivaServiceError }}</p>
          <button v-if="!narrivaServiceSnapshot && !narrivaServiceLoading" type="button" class="na-btn-outline" @click="verifyNarrivaEncounter">Reload encounter service</button>
          <label v-if="narrivaNeedsExtendedReview && narrivaServicePending">
            <input v-model="narrivaExtendedUnitsReviewed" type="checkbox" @change="saveSelectedEncounterService" />
            I verified this payer permits two units of 90834 for this visit.
          </label>
          <template v-if="narrivaServicePending && !narrivaServiceSaving">
            <label v-if="actualServiceCode === '90839' && !narrivaPendingConfirmation">Crisis justification
              <textarea v-model="narrivaServiceReason" class="na-textarea" rows="3" maxlength="2000" />
            </label>
            <button v-if="!narrivaNeedsExtendedReview || narrivaExtendedUnitsReviewed" type="button" class="na-btn-primary"
              :disabled="narrivaNeedsExtendedReview && !narrivaExtendedUnitsReviewed || actualServiceCode === '90839' && !narrivaPendingConfirmation && narrivaServiceReason.trim().length < 5"
              @click="saveSelectedEncounterService">{{ narrivaPendingConfirmation || narrivaServiceError ? 'Retry service update' : 'Save selected service' }}</button>
          </template>
        </section>

        <p v-if="narrivaMappingError" class="error" role="alert">{{ narrivaMappingError }}</p>
        <p v-if="narrivaServiceSnapshot?.durationReview?.requiresReview" class="narriva-encounter-confirmation narriva-duration-review" role="status">{{ narrivaServiceSnapshot.durationReview.reason }}</p>
        <section v-if="isProBonoFundingCode(actualServiceCode)" class="narriva-encounter-confirmation narriva-underlying-service"><label for="narriva-underlying-service">Clinical service provided</label><div class="narriva-underlying-service__control"><select id="narriva-underlying-service" v-model="narrivaUnderlyingServiceCode" class="na-select" :disabled="chartNoteReadOnly || !!signedNoteViewerId"><option value="">Choose the clinical service provided</option><option v-if="narrivaUnderlyingServiceCode && !narrivaUnderlyingOptions.some(item => item.code === narrivaUnderlyingServiceCode)" :value="narrivaUnderlyingServiceCode" disabled>{{ narrivaUnderlyingServiceCode }} · Eligibility needs review</option><option v-for="item in narrivaUnderlyingOptions" :key="item.code" :value="item.code">{{ serviceCodeOptionLabel(item.code) }}</option></select><ServiceInformation presentation="button" :service-code="narrivaUnderlyingServiceCode" :agency-id="noteAidAgencyId || currentAgencyId" /></div><p>Pro Bono remains the funding arrangement. This identifies the clinical service for documentation review and does not change the scheduled or charged code.</p><p v-if="!narrivaUnderlyingServiceCode">Choose the clinical service to verify this note against its handbook requirements. Until then, the note remains unverified.</p></section>
        <div v-if="noteAidAgencyNeedsChoice" class="na-tenant-choice">
          <label>
            This client belongs to more than one tenant you can access. Choose which tenant this note belongs to:
            <select
              class="na-select"
              :value="noteAidAgencyChoiceId == null ? '' : String(noteAidAgencyChoiceId)"
              @change="noteAidAgencyChoiceId = Number($event.target.value) || null"
            >
              <option value="">Select tenant…</option>
              <option
                v-for="aid in noteAidAgencyCandidates"
                :key="aid"
                :value="String(aid)"
              >
                {{ agencyLookup[aid] || `Tenant #${aid}` }}
              </option>
            </select>
          </label>
        </div>
        <p v-else-if="noteAidAgencyId && selectedClient" class="na-tenant-hint muted">
          Agency: {{ agencyLookup[noteAidAgencyId] || selectedClient.agency_name || `Agency #${noteAidAgencyId}` }}
        </p>

        <header v-if="false" class="na-wizard-head">
          <div>
            <h2 class="na-wizard-title">Create Note</h2>
            <div class="na-wizard-tags">
              <span class="na-wizard-tag">{{ selectedAid?.label || selectedCategoryLabel || 'Note aid' }}</span>
              <span class="na-wizard-tag na-wizard-tag--muted">{{ draftId ? 'Draft' : 'New' }}</span>
            </div>
          </div>
          <div class="na-wizard-actions">
            <button
              type="button"
              class="na-btn-outline"
              :disabled="savingDraftManual || needsActualProgressSession"
              @click="saveDraftNow"
            >
              {{ savingDraftManual ? 'Saving…' : 'Save Draft' }}
            </button>
            <button
              v-if="noteWizardStep === 1"
              type="button"
              class="na-generate"
              :disabled="!canContinueToWriteStep"
              @click="goToWriteStep"
            >
              Continue
              <span aria-hidden="true">›</span>
            </button>
            <button
              v-else
              type="button"
              class="na-btn-outline"
              @click="noteWizardStep = 1"
            >
              ← Back to Step 1
            </button>
          </div>
        </header>

        <nav v-if="false" class="na-wizard-steps" aria-label="Note creation steps">
          <button
            type="button"
            class="na-wizard-step"
            :class="{ active: noteWizardStep === 1, done: noteWizardStep > 1 }"
            @click="noteWizardStep = 1"
          >
            <span class="na-wizard-step-num">1</span>
            Session Details
          </button>
          <span class="na-wizard-steps-line" aria-hidden="true" />
          <button
            type="button"
            class="na-wizard-step"
            :class="{ active: noteWizardStep === 2 }"
            :disabled="!canContinueToWriteStep"
            @click="goToWriteStep"
          >
            <span class="na-wizard-step-num">2</span>
            Write Note
          </button>
        </nav>

        <!-- STEP 1: Session details + client (no note writing) -->
        <div v-if="false && noteWizardStep === 1 && !isEmbedded" class="na-wizard-step1">
          <NoteAidDocumentationQueue
            v-if="needsSessionPicker && progressEntryMode === 'appointment'"
            :agency-id="noteAidAgencyId || currentAgencyId"
            :client-id="selectedClientId"
            :active="needsSessionPicker"
            @select="onDocumentationQueueSelect"
            @continue-unlinked="continueUnlinkedProgress"
            @client-first="pickClientFirstProgress"
          />

          <div class="na-step1-grid">
            <div class="na-step1-main">
              <section class="na-card">
                <h3 class="na-card-title">Session details</h3>
                <div class="na-card-fields">
                  <label class="na-label" for="na-dos">Date of Service <em>*</em></label>
                  <input
                    id="na-dos"
                    ref="dateOfServiceInputEl"
                    v-model="dateOfService"
                    type="date"
                    class="na-input"
                  />
                  <div class="na-field-meta">
                    <span v-if="currentDraftCreatedAt" class="na-field-hint">
                      Created {{ formatCreatedDisplay(currentDraftCreatedAt) }}
                    </span>
                    <span v-else-if="draftAutosaveHint" class="na-field-hint">{{ draftAutosaveHint }}</span>
                  </div>

                  <template v-if="showBillingCodePicker">
                    <span class="na-field-hint">Note / billing code</span>
                    <select
                      v-model="selectedServiceCode"
                      class="na-input"
                      :disabled="autoSelectCode || forceAutoSelect"
                    >
                      <option value="">Use aid default</option>
                      <option
                        v-for="opt in noteTypeOptions"
                        :key="opt.value"
                        :value="opt.value"
                      >{{ opt.label }}</option>
                      <option v-if="canUseOtherCode" value="__other__">Other (enter code)</option>
                    </select>
                    <input
                      v-if="selectedServiceCode === '__other__'"
                      v-model="otherServiceCode"
                      class="na-input"
                      placeholder="e.g., 90834"
                    />
                  </template>

                  <!-- Times / place only when linked to a scheduled event or clinical session -->
                  <template v-if="hasScheduledSessionContext">
                    <NoteAidSessionContextStrip
                      :visible="true"
                      :clinician-label="sessionClinicianLabel"
                      :patient-label="sessionPatientLabel"
                      :patient-dob="sessionPatientDob"
                      :date-time-label="sessionDateTimeLabel"
                      v-model:duration-minutes="sessionDurationMinutes"
                      :service-code="actualServiceCode"
                      :location-label="sessionLocationLabel"
                      v-model:participants="sessionParticipants"
                      :participants-flag="sessionParticipantsFlag"
                      :code-switch-banner="sessionCodeSwitchBanner"
                    />
                  </template>
                  <p v-else class="na-field-hint">
                    Start/end time and place of service appear when this note is linked to a scheduled appointment or billing session.
                  </p>

                  <label
                    v-if="showAutoSelectCodeOption"
                    class="na-check"
                  >
                    <input v-model="autoSelectCode" type="checkbox" :disabled="forceAutoSelect || selectedAidForcesAutoSelect" />
                    <span>Let AI choose the best code</span>
                  </label>
                  <div v-if="showProgramDropdown" class="na-options-block">
                    <span class="na-field-hint">Program (H2014 only)</span>
                    <select v-model="selectedProgramId" class="na-input">
                      <option value="">No program</option>
                      <option v-for="p in programs" :key="p.id" :value="String(p.id)">{{ formatProgramLabel(p) }}</option>
                    </select>
                  </div>
                </div>
              </section>

              <section class="na-card">
                <div class="na-card-head-row">
                  <h3 class="na-card-title">Client</h3>
                </div>
                <label v-if="!selectedClientId && progressEntryMode === 'unlinked'" class="na-label" for="na-initials">Client Initials</label>
                <input
                  v-if="!selectedClientId && progressEntryMode === 'unlinked'"
                  id="na-initials"
                  ref="initialsInputEl"
                  v-model="initials"
                  type="text"
                  class="na-input"
                  maxlength="16"
                  placeholder="e.g., A.M."
                />
                <p v-else-if="selectedClientId" class="na-field-hint">Client linked — initials come from the chart client, not manual entry.</p>
                <div
                  v-if="showInitialsCreateActions && !selectedClientId"
                  class="na-initials-match"
                >
                  <template v-if="initialsMatchSuggestions.length">
                    <p class="na-field-hint">Possible client match — link only if correct:</p>
                    <button
                      v-for="c in initialsMatchSuggestions"
                      :key="`${c.agencyId}-${c.id}`"
                      type="button"
                      class="na-initials-match-btn"
                      @click="onClientPicked(c)"
                    >
                      Link this note to <strong>{{ clientDisplayName(c) || c.initials }}</strong>
                      <em v-if="clientTenantLabel(c, agencyLookup)"> · {{ clientTenantLabel(c, agencyLookup) }}</em>?
                    </button>
                  </template>
                  <p v-else class="na-field-hint">
                    No existing client matched these initials.
                  </p>
                  <div class="na-initials-match-actions">
                    <button
                      v-if="initialsMatchSuggestions.length"
                      type="button"
                      class="na-link-btn na-link-btn--sm"
                      @click="initialsMatchDismissed = true; initialsMatchSuggestions = []"
                    >
                      Keep unlinked
                    </button>
                    <button type="button" class="na-link-btn na-link-btn--sm" @click="openCreateClientModal({ initials })">
                      Create client
                    </button>
                  </div>
                </div>
                <NoteAidClientPicker
                  v-model="selectedClientId"
                  :agency-id="noteAidAgencyId || currentAgencyId"
                  :selected-client="selectedClient"
                  :allow-clear="canClearLinkedClient"
                  :profile-href="clientProfileHref"
                  :search-all-tenants="true"
                  @select="onClientPicked"
                  @clear="onClientCleared"
                  @create-request="openCreateClientModal"
                />
                <p v-if="progressEntryMode === 'unlinked'" class="na-field-hint">
                  Library note — open a scheduled session to attach documentation to its chart.
                </p>
                <NoteAidClientContextPanel
                  v-if="effectiveClientId"
                  ref="clientContextPanelRef"
                  :client-id="effectiveClientId"
                  :client-name="selectedClient?.full_name || selectedClient?.name || ''"
                  :client-profile-href="clientProfileHref"
                  :demographics-on-file="demographicsOnFile"
                  :demographics-preview="demographicsPreviewRows"
                  :intake-on-file="intakeOnFile"
                  :clinical-intake-status="clinicalIntakeStatus"
                  :plan-on-file="planOnFile"
                  :goals="planWithoutGoals ? [] : activeTreatmentGoals"
                  :loading-plan="loadingClientPlan"
                  :plan-error="clientPlanError"
                  :loading-intake="loadingIntake || clinicalIntakeStatus === 'loading'"
                  :intake-error="intakeError"
                  :intake-summary="intakeSummary"
                  :intake-preview-label="intakePreviewLabel"
                  :enrollment-summary="enrollmentSummary"
                  :enrollment-error="enrollmentError"
                  :loading-enrollment="loadingIntake"
                  :primary-diagnosis="primaryChartDiagnosis"
                  :diagnoses="chartDiagnoses"
                  @open-updater="openTreatmentPlanUpdater"
                  @use-intake="useIntakeToInformPlan"
                  @open-chart-intake="openClientChartIntake"
                />
                <div v-if="canEditNoteSubject && draftId" class="na-subject-save-row">
                  <button
                    type="button"
                    class="na-btn-outline"
                    :disabled="savingDraftManual"
                    @click="saveNoteSubject"
                  >
                    {{ savingDraftManual ? 'Saving…' : 'Save client / initials' }}
                  </button>
                </div>
              </section>

              <section class="na-phi-banner na-phi-banner--compact" role="note">
                <strong>Privacy reminder</strong>
                <p>
                  Do not include PHI such as names, addresses, phone numbers, or dates of birth.
                  Use roles: client/patient, MOC, FOC, guardian, caregiver.
                </p>
              </section>
            </div>

            <aside class="na-step1-side">
              <section class="na-card">
                <h3 class="na-card-title">Before you write</h3>
                <ul class="na-checklist">
                  <li>
                    <span>Session details</span>
                    <em :class="dateOfService ? 'ok' : 'miss'">{{ dateOfService ? 'Complete' : 'Missing' }}</em>
                  </li>
                  <li>
                    <span>Client linked or initials</span>
                    <em :class="(effectiveClientId || initials) ? 'ok' : 'miss'">{{ (effectiveClientId || initials) ? 'Complete' : 'Missing' }}</em>
                  </li>
                  <li>
                    <span>Demographics</span>
                    <em :class="demographicsOnFile ? 'ok' : 'warn'">{{ demographicsOnFile ? 'Complete' : (effectiveClientId ? 'Missing' : '—') }}</em>
                  </li>
                  <li>
                    <button
                      type="button"
                      class="na-checklist-item"
                      :disabled="!effectiveClientId"
                      @click="openClientChartIntake"
                    >
                      <span>Clinical intake</span>
                      <em :class="intakeOnFile ? 'ok' : 'warn'">{{ effectiveClientId ? clinicalIntakeStatusText(clinicalIntakeStatus) : '—' }}</em>
                    </button>
                  </li>
                  <li>
                    <span>Diagnosis (from intake / plan)</span>
                    <em :class="primaryChartDiagnosis ? 'ok' : 'warn'">{{ primaryChartDiagnosis ? 'Complete' : (effectiveClientId ? 'Missing' : '—') }}</em>
                  </li>
                  <li>
                    <span>Treatment plan / goals</span>
                    <em :class="planOnFile && (!isProgressAid || progressPlanIsCurrent) ? 'ok' : 'warn'">
                      {{
                        !effectiveClientId
                          ? '—'
                          : !planOnFile
                            ? 'Required before progress notes'
                            : (isProgressAid && !progressPlanIsCurrent)
                              ? 'Plan not current for session'
                              : 'Complete'
                      }}
                    </em>
                  </li>
                  <li v-if="isProgressAid && effectiveClientId && !primaryChartDiagnosis">
                    <span>Diagnosis on note</span>
                    <em class="warn">Missing — will be flagged</em>
                  </li>
                </ul>
              </section>

              <section v-if="selectedClient || initials" class="na-card">
                <h3 class="na-card-title">Selected client snapshot</h3>
                <p class="na-snapshot-name">{{ noteSubjectLabel }}</p>
                <dl class="na-snapshot-dl">
                  <div>
                    <dt>Primary diagnosis</dt>
                    <dd>
                      <template v-if="primaryChartDiagnosis">
                        {{ primaryChartDiagnosis.icd10_code }} — {{ primaryChartDiagnosis.description || '' }}
                      </template>
                      <template v-else>—</template>
                    </dd>
                  </div>
                  <div>
                    <dt>Program / service</dt>
                    <dd>{{ noteTypeDisplayLabel || selectedAid?.label || '—' }}</dd>
                  </div>
                  <div>
                    <dt>Date of service</dt>
                    <dd>{{ dateOfService || '—' }}</dd>
                  </div>
                </dl>
              </section>

              <section class="na-card na-card--cta">
                <h3 class="na-card-title">Next step: Write note</h3>
                <p class="na-field-hint">
                  Once session details and client info are confirmed, continue to the note-writing screen.
                </p>
                <button
                  type="button"
                  class="na-generate"
                  :disabled="!canContinueToWriteStep"
                  @click="goToWriteStep"
                >
                  Continue to write
                  <span aria-hidden="true">›</span>
                </button>
              </section>
            </aside>
          </div>
        </div>

        <!-- STEP 2: Write / generate -->
        <div v-show="!requiresProgressPlan || chartNoteReadOnly || signedNoteViewerId || (!loadingClientPlan && (!progressPlanBlocksWriting || canAcknowledgePlanException))" class="na-wizard-step2">
          <aside class="na-write-overview">
            <div class="na-card na-card--tight">
              <div class="na-card-head-row">
                <h3 class="na-card-title">Session overview</h3>
                <button
                  v-if="!canEditNoteSubject"
                  type="button"
                  class="na-link-btn na-link-btn--sm"
                  @click="noteWizardStep = 1"
                >
                  Edit
                </button>
              </div>
              <template v-if="canEditNoteSubject">
                <div class="na-subject-edit">
                  <NoteAidClientPicker
                    v-model="selectedClientId"
                    :agency-id="noteAidAgencyId || currentAgencyId"
                    :selected-client="selectedClient"
                    :allow-clear="canClearLinkedClient"
                    :profile-href="clientProfileHref"
                    :search-all-tenants="true"
                    @select="onClientPicked"
                    @clear="onClientCleared"
                    @create-request="openCreateClientModal"
                  />
                  <label v-if="!selectedClientId" class="na-label na-label--compact" for="na-step2-initials">
                    Client initials
                    <input
                      id="na-step2-initials"
                      v-model="initials"
                      class="na-input"
                      maxlength="16"
                      placeholder="e.g., SB"
                    />
                  </label>
                  <p v-else class="na-field-hint">Chart client linked — initials come from the client record.</p>
                  <button
                    type="button"
                    class="na-btn-outline na-subject-save"
                    :disabled="savingDraftManual"
                    @click="saveNoteSubject"
                  >
                    {{ savingDraftManual ? 'Saving…' : 'Save client / initials' }}
                  </button>
                </div>
              </template>
              <dl v-else class="na-snapshot-dl">
                <div><dt>Client</dt><dd>{{ noteSubjectLabel }}</dd></div>
                <div><dt>Date</dt><dd>{{ dateOfService || '—' }}</dd></div>
                <div><dt>Service</dt><dd>{{ noteTypeDisplayLabel || selectedAid?.label || '—' }}</dd></div>
                <div v-if="hasScheduledSessionContext && sessionDurationMinutes"><dt>Duration</dt><dd>{{ sessionDurationMinutes }} min</dd></div>
              </dl>
              <dl v-if="canEditNoteSubject" class="na-snapshot-dl na-snapshot-dl--compact">
                <div><dt>Date</dt><dd>{{ dateOfService || '—' }}</dd></div>
                <div><dt>Service</dt><dd>{{ noteTypeDisplayLabel || selectedAid?.label || '—' }}</dd></div>
                <div v-if="hasScheduledSessionContext && sessionDurationMinutes"><dt>Duration</dt><dd>{{ sessionDurationMinutes }} min</dd></div>
              </dl>
            </div>
            <div class="na-phi-banner na-phi-banner--compact" role="note">
              <strong>Privacy</strong>
              <p>Use roles (client, MOC, FOC) — do not dictate names or other PHI.</p>
            </div>
          </aside>

          <div class="na-write-main" :inert="appointmentAlertBlocked">
        <NoteAidClientContextPanel
          v-if="effectiveClientId && !signedNoteViewerId && !chartNoteReadOnly && !isReviewOnlyAid && !isTerminationAid"
          ref="clientContextPanelRef"
          sources-only
          :client-id="effectiveClientId"
          :client-profile-href="clientProfileHref"
          :clinical-intake-status="clinicalIntakeStatus"
          :loading-intake="loadingIntake || clinicalIntakeStatus === 'loading'"
          :intake-error="intakeError"
          :intake-summary="intakeSummary"
          :intake-preview-label="intakePreviewLabel"
          :enrollment-summary="enrollmentSummary"
          :enrollment-error="enrollmentError"
          :loading-enrollment="loadingIntake"
          @open-chart-intake="openClientChartIntake"
        />
        <ClientClinicalContextEditor data-note-section="Presenting problem" v-if="effectiveClientId && !signedNoteViewerId && !chartNoteReadOnly"
          :agency-id="chartAgencyIdForSave" :client-id="effectiveClientId" :presenting-problem="chartPresentingProblem" :presenting-problem-override="sessionPresentingProblemOverride"
          :disabled="generating || preparingNarrivaCheck" :peer-save="clinicalContextPeerSave"
          @edit-problem="sessionPresentingProblemOverride = $event" @dirty="presentingProblemDirty = $event"
          @saved="onClinicalContextSaved($event, 'presentingProblem')" />
        <p v-if="generateError===objectiveReviewMessage" role="alert" class="error">{{objectiveReviewMessage}}</p>
        <NoteAidObjectiveRatings
          :key="activeNotePlan?.id"
          data-note-section="Treatment plan"
          v-if="showObjectiveRatings && (isTerminationAid || notePathway !== 'csNoteBuild') && !signedNoteViewerId"
          :goals="planWithoutGoals ? [] : activeTreatmentGoals"
          :previous-ratings="chartObjectiveRatings"
          :session-ratings="sessionObjectiveRatings"
          :disabled="generating"
          :date-of-service="dateOfService"
          :kiosk-share-enabled="!!Number(progressPlanIsCurrent && activeNotePlan?.kiosk_share_enabled || 0)"
          :client-name="selectedClient?.full_name || 'the client'"
          @update:ratings="sessionObjectiveRatings = $event"
          @improved="onObjectiveImproved"
          @all-rated="scrollToTypeSpeakPanel"
        />

        <details v-if="planAwaitingReview?.id && effectiveClientId && !signedNoteViewerId" :key="planAwaitingReview.id" class="na-review-disclosure">
          <summary>Treatment plan review</summary>
          <TreatmentPlanApprovalPanel :agency-id="Number(planAwaitingReview.agency_id || chartAgencyIdForSave || noteAidAgencyId || currentAgencyId)" :client-id="Number(planAwaitingReview.client_id || effectiveClientId)" :plan-id="Number(planAwaitingReview.id)" read-only @updated="loadClientTreatmentPlan(effectiveClientId)" />
        </details>
        <div v-if="isTerminationAid && !chartNoteReadOnly" class="na-plan-fields">
          <label for="na-termination-date">Termination date</label><input id="na-termination-date" v-model="dateOfService" type="date" class="na-input" />
          <label for="na-termination-reason">Reason for termination</label>
          <select data-note-field="terminationReason" id="na-termination-reason" v-model="terminationReason" class="na-input" @change="onTerminationReasonChange">
            <option value="">Select a reason</option>
            <option value="goals_achieved">Treatment goals achieved</option>
            <option value="client_choice">Client elected to end treatment</option>
            <option value="lost_contact">Lost contact / discontinued attendance</option>
            <option value="transfer">Transfer to another provider or level of care</option>
            <option value="client_exchange">Referred to the Client Exchange — keep client active</option>
            <option value="lack_of_progress">Lack of progress</option>
            <option value="other">Other</option>
          </select>
          <label for="na-termination-details">Reason details</label>
          <textarea data-note-field="terminationDetails" id="na-termination-details" v-model="terminationDetails" class="na-textarea" rows="2" />
          <label v-if="!outputObj" for="na-termination-initial-recommendation">Provider recommendation</label>
          <textarea v-if="!outputObj" id="na-termination-initial-recommendation" v-model="terminationRecommendation" class="na-textarea" rows="3" />
          <div class="na-termination-quick" aria-label="Termination narrative shortcuts">
            <p>Choose a reason above, then start with a narrative for this episode of care. Review and edit every section before completing the note. These options have no session-count requirement.</p>
            <button type="button" class="na-btn-outline" :disabled="!terminationReason || terminationReason==='other' && !terminationDetails.trim()" @click="applyTerminationQuickNote('before_services')">Terminated before services began</button>
            <button type="button" class="na-btn-outline" :disabled="!terminationReason || terminationReason==='other' && !terminationDetails.trim()" @click="applyTerminationQuickNote('before_progress')">Terminated before progress was identified</button>
          </div>
          <TerminationTreatmentHistory :agency-id="Number(noteAidAgencyId || currentAgencyId)" :client-id="Number(effectiveClientId)" :through-date="dateOfService" />
          <p class="hint">Generation loads all available signed chart notes, historical treatment plans, and objective ratings. Paste, type, or speak any missing therapy history below, including goals achieved or changed over time.</p>
          <p v-if="outputObj?.meta?.terminationHistory" class="hint">History loaded: {{ outputObj.meta.terminationHistory.notes }} notes, {{ outputObj.meta.terminationHistory.plans }} plans, {{ outputObj.meta.terminationHistory.ratings }} objective ratings.</p>
        </div>
        <p v-if="!isReviewOnlyAid && (bookingContext.clinicalSessionId || bookingContext.officeEventId || sessionClinicalSessionId || sessionOfficeEventId)" class="na-attendance-hint">
          Saving session content after the scheduled end confirms the session occurred and may collect its authorized copay today.
          Opening this workspace alone does not confirm attendance. If the session did not occur, use the appointment’s missed-session or cancellation flow.
        </p>
        <p v-if="draftAttendanceNotice" class="na-attendance-hint" role="status">{{ draftAttendanceNotice }}</p>
        <NoteAidCsNoteBuildPanel
          :current-user-role="authStore.user?.role"
          :mse-history="authorizedMseHistory"
          v-if="useCsNoteBuildPathway"
          ref="csNoteBuildPanelRef"
          v-model="csNoteBuildState"
          :goals="showObjectiveRatings ? activeTreatmentGoals : []"
          :previous-ratings="chartObjectiveRatings"
          :session-ratings="sessionObjectiveRatings"
          :date-of-service="dateOfService"
          @update:ratings="sessionObjectiveRatings = $event"
          :proposed-interventions="csProposedInterventions"
          :agency-id="noteAidAgencyId || currentAgencyId"
          :is-telehealth="csIsTelehealth"
          :proposing-plan="csProposingPlan"
          :skip-mse="skipMentalStatusExam"
          :client-present="sessionClientPresent !== false"
          @propose-plan="onCsProposePlan"
        />

        <div v-if="planRenewalStatus.flagged || planRenewalStatus.required" class="na-renew-banner" role="alert">
          <strong>{{ planRenewalStatus.required ? 'Treatment plan update required' : 'Treatment plan review due' }}</strong>
          <span>Plan age: {{ planRenewalStatus.ageDays }} days. Renewal interval: {{ treatmentPlanRenewalPolicy.renewAfterDays }} days.</span>
          <button type="button" class="na-btn-outline" @click="openTreatmentPlanUpdater({ renewalReason: 'Review every goal and objective for renewal.', preserveSession: true })">Update treatment plan</button>
        </div>
        <div v-if="suggestUpdateTreatmentPlan" class="na-renew-banner" role="status">
          <span>{{ renewalSuggestReason || 'An objective reached its target. A task will remind you to review and update it after signing this note.' }}</span>
        </div>

          <section v-if="noteWriterMode === 'manual' && !signedNoteViewerId && !chartNoteReadOnly && !isClientChartAid && !isReviewOnlyAid && !isTerminationAid" class="na-session-card">
            <h2>Session details</h2>
            <button v-if="effectiveClientId && displayPanels.length" type="button" class="na-btn-outline" :disabled="enrollmentLoading" @click="loadManualEnrollment">{{ enrollmentLoading ? 'Loading enrollment…' : 'Load enrollment information' }}</button>
            <p v-if="enrollmentNotice" role="status">{{ enrollmentNotice }}</p>
          </section>
          <section ref="noteAssessmentStart" tabindex="-1" class="na-assessment-start">
            <aside v-if="mseFirstHelper && !skipMentalStatusExam && !signedNoteViewerId" class="na-mse-helper" aria-label="Mental status exam reminder">
              <strong>Please fill out the mental status exam first.</strong>
              <button type="button" class="na-btn-outline" @click="dismissMseFirstHelper">Dismiss forever</button>
            </aside>
          <section v-if="canAddEncounterRisk" class="na-session-card" aria-label="Risk assessment choice">
            <button v-if="!narrivaRiskIncluded && !narrivaRiskRequired" type="button" class="na-btn-outline" @click="openNarrivaRisk">Add risk assessment</button>
            <button v-else-if="narrivaRiskIncluded && !narrivaRiskRequired" type="button" class="na-btn-outline" @click="removeOptionalRisk">Remove risk assessment</button>
          </section>
          <NoteAidStructuredChartPanel
            v-if="showStructuredChartPanel && !chartNoteReadOnly && !signedNoteViewerId && (!narrivaPreGenerationRequired || displayPanels.length || narrivaRiskIncluded || narrivaRiskRequired)"
            id="narriva-assessment"
            :assessment-todo="narrivaPreGenerationRequired"
            :include-risk="sessionClientPresent !== false && (narrivaRiskIncluded || narrivaRiskRequired)"
            :mse-history="authorizedMseHistory"
            :diagnoses="structuredChartDiagnoses"
            diagnosis-mode="none"
            v-model:diagnostic-justification="chartDiagnosticJustification"
            v-model:mse="chartMentalStatus"
            v-model:risk="chartRiskAssessment"
            v-model:medications="chartMedications"
            :show-medications="!effectiveClientId"
            :medications-source-hint="medicationsSourceHint"
            :skip-mse="skipMentalStatusExam"
            :mse-skip-label="mseSkipLabel"
            @mse-all-normal="onMseAllNormal"
            @mse-all-not-assessed="onMseAllNotAssessed"
          />
          </section>
          <ClientClinicalContextEditor v-if="effectiveClientId && showStructuredChartPanel && !chartNoteReadOnly && !signedNoteViewerId"
            mode="medications" data-note-section="Medications" :agency-id="chartAgencyIdForSave" :client-id="effectiveClientId"
            :disabled="generating || preparingNarrivaCheck" :peer-save="clinicalContextPeerSave" :medication-fallback="chartMedications" @dirty="medicationChartDirty = $event"
            @loaded="loadChartMedications" @saved="onClinicalContextSaved($event, 'medications')" />
          <section v-if="!signedNoteViewerId && !chartNoteReadOnly && !isClientChartAid && !isReviewOnlyAid && !isTerminationAid" class="na-session-card" aria-label="Consent to participate" data-note-section="Consent to participate">
            <h2>Consent to participate</h2>
            <NarrivaSessionConfirmations consent-only :client-present="sessionClientPresent" :location="sessionLocationModel" v-model:consent="narrivaConsentConfirmed" />
          </section>
          <label v-if="showStructuredChartPanel && (narrivaRiskIncluded || narrivaRiskRequired) && !chartNoteReadOnly && !signedNoteViewerId && (!narrivaPreGenerationRequired || displayPanels.length)" class="na-sign-check">
            <input data-note-field="riskConfirmation" v-model="narrivaRiskCompleted" type="checkbox" :disabled="!isRiskAssessmentComplete(chartRiskAssessment)" /> I completed and reviewed the risk assessment.
          </label>

        <label v-if="initialIntakeDocumentation && !signedNoteViewerId && !chartNoteReadOnly" class="na-sign-check">
          <input v-model="intakeDocumentationReviewed" type="checkbox" />
          I reviewed the disclosure agreement, my education and supervision status, informed consent, and practice policies with the attending participants.
        </label>
        <section v-if="!useCsNoteBuildPathway && !skipAiAid && !signedNoteViewerId && !finalizedNarriva" class="na-input-panel">
          <h2 class="narriva-narrative-label"><img :src="NARRIVA_BRAND.icon" alt="" />{{ isTerminationAid ? 'Course of care and termination details' : 'Session Narrative' }}</h2>
          <p class="narriva-privacy-hint" role="note">Please do not enter or speak names, birth dates, contact details, or other identifying information here. Use Client, Provider, parent, or guardian. {{ isTerminationAid ? 'Use Dictate termination history for spoken details.' : 'Use the session recorder for spoken content.' }}</p>
          <div v-if="narrativeIdentifierHits.length" class="na-phi-warn" role="alert">
            <p>Remove identifying details or replace names with roles.</p>
            <ul>
              <li v-for="hit in narrativeIdentifierHits" :key="hit.start">
                <button type="button" class="na-link-btn" @click="selectNarrativeIdentifier(hit)">{{ hit.label }} · character {{ hit.start + 1 }}</button>
              </li>
            </ul>
          </div>
          <p v-else-if="phiNameHits.length" class="na-phi-warn" role="alert">Identifying details will be replaced with roles or redacted when you submit.</p>
          <ClinicalDictationButton v-if="!chartNoteReadOnly" v-model="inputText" :agency-id="noteAidAgencyId || currentAgencyId"
            :label="isTerminationAid ? 'Dictate termination history' : 'Talk My Note'" :description="isTerminationAid ? 'Dictate course of care and termination details' : 'Dictate your own note'" :disabled="generating" :limit="narrativeLimit" />
          <textarea ref="narrativeInput" v-model="inputText" :aria-label="isTerminationAid ? 'Termination history' : 'Session Narrative'" class="na-textarea" rows="8" :maxlength="narrativeLimit" :placeholder="isTerminationAid ? 'Describe the reason for termination, treatment provided, outcomes, and any corrections to the documented history.' : isTreatmentSummaryAid ? 'Add clinically relevant participation, impressions and history using roles instead of names.' : 'Describe what occurred, interventions used, the response, progress, and the next plan…'" />
          <button v-if="route.query.recordingId && !chartNoteReadOnly && !currentDraftArchivedAt && ['narriva','smart_notes'].includes(noteWriterMode)" type="button"
            class="na-btn-outline" :disabled="narrivaTranscriptLoading || generating" @click="useFullRecordingTranscript">
            {{ narrivaTranscriptLoading ? 'Loading full transcript…' : inputText?.trim() ? 'Replace narrative with full session transcript' : 'Use full session transcript' }}
          </button>
          <p v-if="narrivaRecordingError" role="alert" class="error">{{ narrivaRecordingError }}</p><div v-if="narrivaRecordingText" class="narriva-privacy-hint"><p>A reviewed recording narrative is ready for this encounter.</p><button type="button" class="na-btn-outline" @click="applyNarrivaRecording(true)">Append recording narrative</button><button type="button" class="na-btn-outline" @click="applyNarrivaRecording(false)">Replace with recording narrative</button></div>

          <div class="na-input-footer">
            <span class="na-char-count">{{ String(inputText || '').length }} / {{ narrativeLimit }}</span>
            <label
              v-if="showInteractiveComplexityOption"
              class="na-toggle-row na-toggle-row--inline"
              title="90785 requires a documented qualifying communication difficulty and eligible accompanying service; not translation alone or an extended encounter. See Workplace Handbook eligibility."
            >
              <span>Interactive Complexity (90785)</span>
              <span class="na-switch" :class="{ on: includeInteractiveComplexity }">
                <input v-model="includeInteractiveComplexity" type="checkbox" @change="onInteractiveComplexityChange" />
                <span class="na-switch-thumb" />
              </span>
            </label>
            <small v-if="morning99051NeedsReview" class="muted">This session is before regular 9 a.m.–5 p.m. hours. Billing must confirm that the payer authorizes 99051 for a weekday morning before it is added.</small>
            <span
              v-for="addon in displayedBillingAddons"
              :key="addon.code + String(addon.units || 1)"
              class="na-tag na-tag--accent"
              :title="addon.code === '90840' ? 'Crisis add-on — auto from duration beyond 74 minutes' : addon.code"
            >
              +{{ addon.code }}{{ addon.units > 1 ? ` ×${addon.units}` : '' }}{{ addon.pending ? ' (auto)' : '' }}
            </span>
            <ClinicalActionButton action="generate" class="na-generate-action" :disabled="generateDisabled" :busy="generating" @click="generateNote({ backgroundReview: true })" />
          </div>
          <small v-if="generateBlockedReason && generateDisabled" class="hint na-generate-hint">{{ generateBlockedReason }}</small>
          <small v-if="serviceCodeChangedAfterGenerate && !signedNoteViewerId" class="hint na-generate-hint">
            Service code changed after the last generate — regenerate to replace the note with the new tool format before signing.
          </small>
          <small v-if="amendmentParentNoteId" class="hint na-generate-hint">
            This older amendment draft must be added to original note #{{ amendmentParentNoteId }} using its Addenda and amendments form. Open the signed note, describe the correction, and sign the new entry for supervisor approval.
          </small>
          <small v-if="billingRulesBanner" class="hint na-generate-hint">{{ billingRulesBanner }}</small>
          <p v-if="scrubbingIdentifiers" role="status">Checking and removing identifying details…</p>
          <p v-if="privacyNotice" role="status">{{ privacyNotice }}</p>
          <small v-if="generateError" class="error">{{ generateError }}</small>
        </section>

        <section v-else-if="useCsNoteBuildPathway && !signedNoteViewerId" class="na-input-panel na-input-panel--cs">
          <div class="na-input-footer">
            <span class="na-char-count na-smart-label"><img :src="NARRIVA_BRAND.learning" alt="" /> Smart Notes guided builder</span>
            <label
              v-if="showInteractiveComplexityOption"
              class="na-toggle-row na-toggle-row--inline"
            >
              <span>Interactive Complexity (90785)</span>
              <span class="na-switch" :class="{ on: includeInteractiveComplexity }">
                <input v-model="includeInteractiveComplexity" type="checkbox" @change="onInteractiveComplexityChange" />
                <span class="na-switch-thumb" />
              </span>
            </label>
            <small v-if="morning99051NeedsReview" class="muted">Weekday mornings are outside regular hours, but 99051 requires Billing to verify payer authorization.</small>
            <ClinicalActionButton action="generate" class="na-generate-action" :disabled="csGenerateDisabled" :busy="generating" @click="generateNote({ backgroundReview: true })" />
          </div>
          <p v-if="csGenerateDisabled && !generating" class="na-generate-hint" role="status">{{ csGenerateReason }}</p>
          <small v-if="generateError" class="error">{{ generateError }}</small>
        </section>

        <NarrivaSourceComparison v-if="!signedNoteViewerId && !chartNoteReadOnly && outputObj?.meta?.progressEvidence?.version === 1"
          :evidence="outputObj.meta.progressEvidence" :can-add="canAddInferredTechnique" @add="addInferredTechnique" />
        <p v-if="!needsActualProgressSession && !signedNoteViewerId && !isClientChartAid && !narrivaComplianceRequired && (inputText || displayPanels.length)" class="na-field-hint" role="status">Unlinked writing aid. You can generate, edit, save and copy this note. Narriva Compliance does not run on unlinked notes.</p>
        <details v-if="finalizedNarriva && !signedNoteViewerId && inputText" class="na-input-panel" open data-testid="generated-source-narrative">
          <summary>Session narrative used for this note</summary>
          <p class="na-field-hint">Your narrative stays available so you can compare it with the generated sections before signing.</p>
          <textarea :value="inputText" aria-label="Saved session narrative" class="na-textarea" rows="6" readonly />
        </details>
        <NarrivaEncounterPrompts v-if="!signedNoteViewerId && !chartNoteReadOnly && !isClientChartAid"
          :review="narrivaReview" :context="narrivaInlineContext" :location-choices="sessionLocationChoices"
          :resolve="resolveNarrivaFinding" :risk-included="narrivaRiskIncluded"
          @apply="applyNarrivaEncounterCorrection" @risk="openNarrivaRisk" />
        <div v-if="!signedNoteViewerId && !chartNoteReadOnly && !isClientChartAid && effectiveClientId && !showNarrivaAssessmentEvidence && !narrivaAssessmentEvidence.length" class="na-assessment-entry" data-note-section="Assessments">
          <button type="button" class="na-secondary-action" data-testid="open-assessment-evidence" aria-controls="narriva-assessment-evidence" @click="openNarrivaAssessmentEvidence">Assessment evidence</button>
        </div>
        <NarrivaAssessmentEvidence v-if="!signedNoteViewerId && !chartNoteReadOnly && (showNarrivaAssessmentEvidence || narrivaAssessmentEvidence.length)" id="narriva-assessment-evidence" data-note-section="Assessments" v-model="narrivaAssessmentEvidence" :agency-id="noteAidAgencyId || currentAgencyId" :client-id="effectiveClientId" :clinical-session-id="sessionClinicalSessionId" :draft-id="draftId" :api-client="api" />

        <section
          v-if="signedNoteViewerId"
          ref="naGeneratedOutputEl"
          class="na-output na-output--signed-view"
        >
          <div class="na-output-head">
            <div>
              <h2>{{ !viewingChartNote ? 'Clinical note' : viewingChartNoteIsSigned ? (viewingChartNote?.needsSupervisorCosign ? 'Note awaiting supervisor co-signature' : 'Signed note') : (viewingChartNoteReviewed ? 'Reviewed note' : 'Unsigned note') }}</h2>
              <span v-if="viewingChartNote && viewingChartNoteIsSigned" class="na-ready-badge na-ready-badge--signed">Signed · read only</span>
              <span v-else-if="viewingChartNote && viewingChartNoteReviewed" class="na-ready-badge">Review complete</span>
              <span v-else-if="viewingChartNote" class="na-ready-badge">Unsigned</span>
            </div>
            <button v-if="viewingChartNoteIsSigned" type="button" class="na-btn-outline" @click="beginAmendmentFromSignedNote">
              Amend or add entry
            </button>
          </div>
          <p v-if="viewingChartNoteIsSigned" class="na-field-hint">
            The original signed note remains on file. Use an addendum for new information, an amendment/correction
            for an error, or a late entry for omitted information. Each addition records its own author, signature and timestamp. Amendments follow the required review steps.
          </p>
          <p v-else-if="viewingChartNote && !viewingChartNoteReviewed" class="na-field-hint">
            This note is unsigned.
          </p>
          <p v-if="approvalError" class="na-delete-err">{{ approvalError }}</p>
          <ClinicalNoteDetailFetcher
            ref="signedNoteDetail"
            :linked-review-id="String(route.query.reviewRequest || '')"
            :note-id="signedNoteViewerId"
            :agency-id="signedNoteViewerAgencyId || noteAidAgencyId || currentAgencyId"
            @amended="loadNoteReviewWork"
          />
        </section>

        <section
          v-else-if="showGeneratedNotePanel"
          :inert="appointmentAlertBlocked"
          ref="naGeneratedOutputEl"
          class="na-output"
          :class="{ 'na-output--fresh': generatedOutputFresh }"
        >
          <div class="na-output-head">
            <div>
              <h2>{{ outputObj?.meta?.manualSections ? 'Clinician-authored note' : (noteTypeDisplayLabel.includes('Treatment') || noteTypeDisplayLabel.includes('Plan') ? 'Treatment plan draft' : 'Note draft') }}</h2>
              <span class="na-ready-badge">Ready for review</span>
            </div>
            <button type="button" class="na-link-btn" @click="collapseAllSections = !collapseAllSections">
              {{ collapseAllSections ? 'Expand All' : 'Collapse All' }}
            </button>
          </div>

          <div class="na-output-meta">
            <span><strong>Client</strong> {{ initials || '—' }}</span>
            <span><strong>Date of Service</strong> {{ dateOfService || '—' }}</span>
            <span><strong>Created</strong> {{ currentDraftCreatedLabel }}</span>
          </div>
          <div class="na-tags">
            <span class="na-tag">{{ noteTypeDisplayLabel }}</span>
            <span v-if="includeInteractiveComplexity && showInteractiveComplexityOption" class="na-tag na-tag--accent">Interactive Complexity</span>
          </div>

          <div v-if="showNoteMedicalNecessity" class="na-plan-fields" data-note-section="Medical necessity">
            <label for="na-medical-necessity">Medical necessity</label>
            <textarea id="na-medical-necessity" v-model="noteMedicalNecessity" class="na-textarea" rows="3"
              :readonly="chartNoteReadOnly" placeholder="Document the symptoms, functional impact, and clinical reason for this service." />
          </div>
          <div class="na-soap-list">
            <div v-for="panel in displayPanels" :key="panel.id" :data-note-section="noteSectionNavigationLabel(panel.title) || panel.title" class="na-soap-card" :class="{ 'na-soap-card--achieved': treatmentPanelAchieved(panel) }">
              <div class="na-soap-header">
                <button type="button" class="na-soap-title-btn" @click="togglePanelCollapsed(panel.id)">
                  <span class="na-soap-title">
                    <span v-if="panel.letter" class="na-soap-letter">{{ panel.letter }}</span>
                    {{ panel.title }}
                  </span>
                  <span class="na-chevron" :class="{ open: !isPanelCollapsed(panel.id) }">▾</span>
                </button>
                <span class="na-soap-actions">
                  <button
                    v-if="!skipAiAid && !chartNoteReadOnly && (!isTerminationAid || !['Reason for Termination', 'Recommendations'].includes(panel.id)) && (!finalizedNarriva || !isIntakeOutput || !structuredChartDiagnoses.length || !['Diagnosis', 'Diagnoses', 'Diagnostic Justification'].includes(panel.id))"
                    type="button"
                    class="na-mini-btn"
                    @click="toggleSectionEdit(panel.id)"
                  >
                    {{ sectionEditing[panel.id] ? 'Done' : 'Edit' }}
                  </button>
                  <button v-if="therapyNotesWriterOnly || therapyContext" type="button" class="na-mini-btn" :disabled="!panelText(panel)" @click="copyTherapySection(panel)">
                    {{ copiedTherapySection === panel.id ? 'Copied' : 'Copy' }}
                  </button>
                </span>
              </div>
              <div v-show="!isPanelCollapsed(panel.id)" class="na-soap-body">
                <label v-if="sectionEditing[panel.id] && panel.kind === 'projected_time'" class="na-label">
                  Completion timeframe
                  <select class="na-input" :aria-label="`${panel.title} completion timeframe`" :value="projectedDurationMonths(panelText(panel)) || ''" @change="setProjectedTime(panel, $event.target.value)">
                    <option value="" disabled>Select timeframe…</option>
                    <option v-for="months in DURATION_PRESETS" :key="months" :value="months">{{ durationLabel(months) }}</option>
                  </select>
                  <small>Updates this goal’s objective completion deadlines.</small>
                </label>
                <textarea
                  v-else-if="(skipAiAid && (isProgressAid || isIntakeOutput) || sectionEditing[panel.id]) && !chartNoteReadOnly"
                  :aria-label="panel.title"
                  :placeholder="skipAiAid ? 'Write this section…' : undefined"
                  :value="manualFieldValue(panel)" @input="sectionOverrides[panel.id] = $event.target.value"
                  class="na-textarea"
                  rows="6"
                />
                <pre v-else>{{ panelText(panel) }}</pre>
                <ClinicalDictationButton v-if="(skipAiAid && (isProgressAid || isIntakeOutput) || sectionEditing[panel.id]) && !chartNoteReadOnly" compact
                  v-model="sectionOverrides[panel.id]" :agency-id="noteAidAgencyId || currentAgencyId" :disabled="generating" />
                <NoteAidInterventionPicker v-if="skipAiAid && panel.id === 'Interventions' && effectiveClientId"
                  :agency-id="chartAgencyIdForSave" :options="csProposedInterventions"
                  :model-value="manualInterventions" :allow-recommendation="false"
                  @update:model-value="sectionOverrides.Interventions = $event.join(', ')" />
              </div>
            </div>
          </div>

          <NoteAidTreatmentSummaryPanel
            v-if="treatmentSummaryNoteId && isTreatmentSummaryAid"
            :note-id="treatmentSummaryNoteId"
            :agency-id="noteAidAgencyId || currentAgencyId"
            :provider-signed-at="treatmentSummaryProviderSignedAt"
            :supervisor-signed-at="treatmentSummarySupervisorSignedAt"
          />

          <div data-note-field="interactiveComplexity" v-if="interactiveComplexityPromptOpen && !chartNoteReadOnly" class="na-plan-fields" role="region" aria-label="Interactive complexity justification">
            <label for="na-ic-reason">Why are you using interactive complexity?</label>
            <textarea id="na-ic-reason" v-model="interactiveComplexityReason" class="na-textarea" rows="3" placeholder="Describe the communication complication and how it affected the session." />
            <button type="button" class="na-btn-outline" :disabled="addingInteractiveComplexity || !interactiveComplexityReason.trim()" @click="addInteractiveComplexitySentence">{{ addingInteractiveComplexity ? 'Writing justification…' : 'Write and add to Objective' }}</button>
            <button type="button" class="na-link-btn" :disabled="addingInteractiveComplexity" @click="cancelInteractiveComplexity">Cancel add-on</button>
            <p v-if="interactiveComplexityError" class="error">{{ interactiveComplexityError }}</p>
          </div>
          <div v-if="!chartNoteReadOnly && !skipAiAid && (!finalizedNarriva || isTerminationAid)" class="field na-revision-field">
            <label class="na-revision-label" for="na-revision">
              Add additional content / make changes / update instructions
            </label>
            <textarea
              id="na-revision"
              v-model="revisionInstruction"
              class="na-textarea na-textarea--compact"
              rows="2"
              placeholder="Tell Note Workspace what to add or revise while keeping the same transcript…"
            />
            <div class="na-revision-actions">
              <button
                type="button"
                class="na-btn-outline"
                :disabled="regenerateDisabled"
                @click="generateNote"
              >
                {{ isTerminationAid ? 'Update termination note with these instructions' : regenerateButtonLabel }}
              </button>
              <small v-if="generateError" class="error">{{ generateError }}</small>
            </div>
          </div>




          <div
            v-if="showProgressPlanFields && canApproveToClinicalRecord && !chartNoteReadOnly && !signedNoteViewerId"
            class="na-plan-fields"
          >
            <div class="na-plan-fields__rec">
              <span class="na-plan-fields__label">Recommendation:</span>
              <label class="na-plan-fields__radio">
                <input v-model="noteTreatmentRecommendation" type="radio" value="continue" />
                Continue current therapeutic focus
              </label>
              <label class="na-plan-fields__radio">
                <input v-model="noteTreatmentRecommendation" type="radio" value="change_goals" />
                Change treatment goals or objectives
              </label>
              <label class="na-plan-fields__radio">
                <input v-model="noteTreatmentRecommendation" type="radio" value="terminate" />
                Terminate treatment
              </label>
            </div>
            <div v-if="noteTreatmentRecommendation === 'terminate'" class="field">
              <label for="na-termination-next">Would you like to write the termination note?</label>
              <select data-note-field="terminationNextStep" id="na-termination-next" v-model="terminationNextStep" class="na-input" @change="onTerminationNextStepChange">
                <option value="">Choose next step</option>
                <option value="now">Yes — sign this progress note and open the termination note</option>
                <option value="after_progress">Yes — continue with the progress note first, then open termination after signing</option>
                <option value="later">No — add a to-do to write the termination note later</option>
              </select>
              <small class="hint">Selecting “No” saves a termination to-do now. Selecting “Yes” opens termination after you sign the completed progress note.</small>
            </div>
            <details v-if="noteTreatmentRecommendation !== 'terminate'" class="na-plan-fields__freq">
              <summary><strong>Prescribed frequency of treatment</strong> · {{ notePrescribedFrequency || 'No frequency on file' }}</summary>
              <p>To change the prescribed frequency, update the treatment plan.</p>
              <a v-if="notePlanUpdaterHref" :href="notePlanUpdaterHref" target="_blank" rel="noopener noreferrer">Update treatment plan (opens in a new window)</a>
              <p v-if="generatedPlanReference">This note uses the plan loaded at generation.</p>
              <button v-if="generatedPlanReference" type="button" class="na-btn-outline" :disabled="generating || approvingNote || autosaveState === 'Saving…'" @click="clearGeneratedNoteForPlan">Clear generated note and load the current plan</button>
            </details>
          </div>

          <div v-if="isTerminationAid && !chartNoteReadOnly" class="na-plan-fields">
            <label for="na-termination-recommendation">Provider recommendation</label>
            <textarea data-note-field="terminationRecommendation" id="na-termination-recommendation" v-model="terminationRecommendation" class="na-textarea" rows="3" placeholder="Recommendations tied to the reason for termination" />
            <small class="hint">Review or edit this recommendation before completing review. It is included in the completed termination note.</small>
          </div>
          <section v-if="showStructuredChartPanel && chartDiagnosisMode !== 'none' && !chartNoteReadOnly && !signedNoteViewerId && (!narrivaPreGenerationRequired || displayPanels.length)" class="na-session-card" data-note-section="Diagnoses">
            <label v-if="isProgressAid && encounterDiagnosisContext && !progressDiagnosisChange">Diagnosis set for this note
              <select :value="diagnosisSetSource?.setId===encounterDiagnosisContext.earlier.id ? 'encounter' : 'newer'" @change="chooseEncounterDiagnoses($event.target.value==='newer')">
                <option value="encounter">In effect on the service date · {{ encounterDiagnosisContext.earlier.effectiveDate }}</option>
                <option value="newer">Newer chart set · {{ encounterDiagnosisContext.source.documentedAt }}</option>
              </select>
            </label>
            <ClientClinicalContextEditor :key="diagnosisSetSource?.setId || diagnosisSetSource?.documentedAt" v-if="isProgressAid && effectiveClientId && canRecordProgressPrimaryDiagnosis"
              mode="diagnoses" note-scoped :staged="progressDiagnosisChange" :encounter-rows="encounterDiagnosisContext ? chartDiagnoses : null" @staged="stageProgressDiagnoses" :agency-id="chartAgencyIdForSave" :client-id="effectiveClientId"
              :date-of-service="dateOfService" :filter-diagnoses="canSelectProgressDiagnosis" :diagnosis-fallback="chartDiagnoses"
              :disabled="generating || preparingNarrivaCheck" :peer-save="clinicalContextPeerSave" @dirty="diagnosisChartDirty = $event"
              @saved="onClinicalContextSaved($event, 'diagnoses')" />
            <h2 v-else>Diagnoses and clinical justification</h2>
            <NarrivaClinicalAssist v-if="clinicalContextDiagnosisMode !== 'none' && !finalizedNarriva" :agency-id="noteAidAgencyId || currentAgencyId" :source-text="inputText" :diagnosis-mode="actualServiceCode === 'H0031' ? 'zr_only' : clinicalContextDiagnosisMode" :date-of-service="dateOfService" @apply="applyClinicalAssist" />
            <ExternalClinicalDiagnosis v-if="effectiveClientId" :agency-id="noteAidAgencyId || currentAgencyId" :client-id="effectiveClientId" :session-id="sessionClinicalSessionId" :date-of-service="dateOfService" @saved="recordOutsideDiagnosis" />
            <ClinicalDiagnosisSearch show-common v-if="isIntakeOutput && ['full','zr_only'].includes(clinicalContextDiagnosisMode)" v-model="diagnosisQuery" label="Add a diagnosis" :agency-id="noteAidAgencyId || currentAgencyId" :date-of-service="dateOfService" :filter-results="diagnosisAllowed" @select="addIntakeDiagnosis" />
            <ClinicalDiagnosisFields :allow-removal="isIntakeOutput && !chartNoteReadOnly && !signedNoteViewerId" :date-of-service="dateOfService" :criteria-context="{agencyId:noteAidAgencyId || currentAgencyId,draftId,ensureSaved:saveDraftNow,intakeClientId:isIntakeOutput && effectiveClientId,writing:!skipAiAid && !chartNoteReadOnly && !signedNoteViewerId,presentingProblem:chartPresentingProblem}" v-if="structuredChartDiagnoses.length && (!isProgressAid || !canRecordProgressPrimaryDiagnosis || canRecordProgressEventMonth)" :model-value="structuredChartDiagnoses" :event-month-editable="canRecordProgressEventMonth" :disabled="!isIntakeOutput || !['full','zr_only'].includes(clinicalContextDiagnosisMode)" @update:model-value="updateNoteDiagnosisFields" />
            <p v-else-if="!isProgressAid || !canRecordProgressPrimaryDiagnosis">No chart diagnoses on file.</p>
            <div v-if="missingProgressPrimaryDiagnosis && !canRecordProgressPrimaryDiagnosis" class="na-plan-fields">
              <p>Ask the assigned clinician or supervisor to document the primary diagnosis and its justification in the chart.</p>
              <button type="button" class="na-btn-outline" @click="reloadProgressDiagnoses">Reload chart diagnoses</button>
            </div>
            <label v-if="assessmentContext?.requiresDiagnosisConfirmation" class="na-sign-check"><input data-note-field="diagnosesConfirmation" v-model="diagnosesConfirmed" type="checkbox" /> I reviewed and confirm the diagnoses and clinical justifications carried from the client’s file, including any updates.</label>
            <p v-if="chartDiagnosticJustification && !structuredChartDiagnoses.some(d => d.justification)">{{ chartDiagnosticJustification }}</p>
            <button v-if="intakeDiagnosesPending && intakeDiagnosisRecommendations.some(diagnosis => /^F(?:84|90)\./.test(diagnosis.icd10_code) && !diagnosis.id)" type="button" class="na-btn-outline" :disabled="applyingIntakeDiagnoses" @click="reviewAndApplyIntakeDiagnoses">
              {{ applyingIntakeDiagnoses ? 'Saving diagnoses…' : 'Save diagnoses for evidence review' }}
            </button>
            <ClinicalDiagnosisReviewPanel v-if="effectiveClientId && (chartAgencyIdForSave || noteAidAgencyId)" embedded :provider-user-id="authStore.user?.id" :client-id="effectiveClientId" :agency-id="chartAgencyIdForSave || noteAidAgencyId" @changed="reloadProgressDiagnoses" />
          </section>
          <div v-if="canApproveToClinicalRecord && !chartNoteReadOnly" class="na-sign-attest" data-note-section="Signature">
            <p class="na-sign-attest-lead">
              <template v-if="isReviewOnlyAid">
                Completing this review saves the note to the client chart with your name and review date. No signature is required; this note is nonbillable.
              </template>
              <template v-else-if="isTreatmentSummaryAid">
                Saving writes the Treatment Summary to the client chart as a printable document (packet footer, no cover/version). Provider and clinical supervisor both sign.
              </template>
              <template v-else>
                Signing writes this note to the chart. Generating a draft does not sign.
              </template>
            </p>
            <p v-if="hasUnsavedChartEdits" role="status">Save or cancel the chart edits above before signing.</p>
            <p v-if="showSupervisorCosignNotice" class="na-sign-supervisor" role="status">
              After you sign, this note will be submitted to clinical supervisor
              <strong>{{ clinicalCosignSupervisorLabel }}</strong> for cosignature.
            </p>
            <label
              v-if="!skipMentalStatusExam && showStructuredChartPanel"
              class="na-sign-status"
              :class="{ ok: mseRiskComplete }"
            >
              <span class="na-sign-status-dot" aria-hidden="true" />
              {{
                mseRiskComplete
                  ? 'Clinical assessment complete'
                  : 'Complete the required clinical assessment above before signing'
              }}
            </label>
            <IntakeEventWarning v-model="intakeUnknownAcknowledged" :codes="intakeUnknownCodes" can-focus @enter="focusDiagnosisEventMonth" />
            <label class="na-sign-check">
              <input v-model="attestAccurateAndComplete" type="checkbox" />
              I reviewed every section of this final note and approve it as accurate and complete.
            </label>
            <label v-if="isReviewOnlyAid" class="na-sign-check">
              <input v-model="attestMedicallyNecessary" type="checkbox" />
              I confirm content Review is complete (clinical content only).
            </label>
            <label v-else-if="isTreatmentSummaryAid" class="na-sign-check">
              <input v-model="attestMedicallyNecessary" type="checkbox" />
              I confirm this Treatment Summary is accurate for print, digital share, and provider/supervisor signature.
            </label>
            <label v-else class="na-sign-check">
              <input v-model="attestMedicallyNecessary" type="checkbox" />
              I declare that this service was medically necessary.
            </label>
            <label v-if="requiresAiReviewAttestation" class="na-sign-check">
              <input v-model="attestAiContentReviewed" type="checkbox" />
              I have reviewed this AI-generated content and confirm it is accurate.
            </label>
            <button
              v-if="!bothAttestationsChecked"
              type="button"
              class="na-btn-outline na-mark-both-attest"
              @click="markBothAttestations"
            >
              {{ markBothAttestationsLabel }}
            </button>
            <p v-if="sessionParticipantsHint && !participantsPresenceDismissed" class="na-sign-attest-warn">
              Note language may suggest others attended. Update <strong>Participants</strong> in session
              details (Step 1), or confirm client-only below if family was only discussed.
            </p>
            <label
              v-if="sessionParticipantsHint"
              class="na-sign-check na-sign-check--override"
            >
              <input v-model="participantsPresenceDismissed" type="checkbox" />
              Confirm client only — family or others discussed but not present in this session.
            </label>
            <p v-if="sessionParticipantsFlag && participantsPresenceDismissed" class="error" role="alert">The narrative explicitly says another person attended. Correct the narrative or Participants before signing; the client-only confirmation does not change the note text.</p>
            <aside v-if="!approvingNote && noteSigningIssues.length" class="na-signing-issues" role="alert" aria-label="Items to resolve before signing" data-testid="signing-issues">
              <strong>{{ noteSigningIssues.length }} {{ noteSigningIssues.length === 1 ? 'item' : 'items' }} to resolve before signing</strong>
              <ul><li v-for="(issue,index) in noteSigningIssues" :key="`${issue.code}:${index}`">
                <span>{{ issue.message }}</span>
                <button type="button" class="na-link-btn" @click="goToSigningIssue(issue)">{{ issue.field === 'retryDiagnosisCheck' ? 'Retry diagnosis check' : `Go to ${issue.section}` }}</button>
                <a v-if="issue.field==='coverage' && clientInsuranceHref" :href="clientInsuranceHref" target="_blank" rel="noopener noreferrer">Review insurance (opens in a new window)</a>
              </li></ul>
            </aside>
            <p v-else-if="!approvingNote && displayPanels.length && !isReviewOnlyAid" class="hint">Pre-sign checks complete. Your signature requires your attestations.</p>
          </div>

          <p v-if="approvingNote" class="na-sign-progress" role="status">{{ isReviewOnlyAid ? 'Saving your clinical review…' : 'Signing and saving to the chart…' }}</p>
          <div class="na-output-actions" :aria-busy="approvingNote">
            <ClinicalNoteChartPreview v-if="canApproveToClinicalRecord && !chartNoteReadOnly && !signedNoteViewerId && displayPanels.length"
              :sections="chartRecordSections" :encounter="{ 'Date of service': dateOfService, Service: actualServiceCode, Participants: [sessionParticipants, sessionParticipantsDetail].filter(Boolean).join(' · '), Location: sessionLocationLabel, Clinician: authStore.user?.displayName || [authStore.user?.firstName, authStore.user?.lastName].filter(Boolean).join(' ') }" />
            <button
              v-if="canSaveTreatmentPlanToChart"
              type="button"
              class="na-btn-outline"
              :disabled="!displayPanels.length"
              @click="saveTreatmentPlanToChart"
            >
              Review &amp; save generated treatment plan
            </button>
            <template v-if="canApproveToClinicalRecord">
              <button
                type="button"
                class="na-btn-primary"
                :disabled="!displayPanels.length || approvingNote || !canConfirmAndSign || !bothAttestationsChecked"
                @click="approveNoteOutput({
                  afterSign: 'close'
                })"
              >
                {{ (isReviewOnlyAid
                    ? (isTerminationAid ? 'Complete termination review' : 'Complete review')
                    : (isTreatmentSummaryAid ? 'Save document' : 'Sign')) }}
              </button>
              <button
                v-if="nextInQueueItem || canOfferInitialPlan"
                type="button"
                class="na-btn-outline"
                :disabled="!displayPanels.length || approvingNote || !canConfirmAndSign || !bothAttestationsChecked"
                @click="approveNoteOutput({ afterSign: 'queue' })"
              >
                {{ (isReviewOnlyAid
                    ? 'Complete review & open next in queue'
                    : (isTreatmentSummaryAid
                      ? 'Save & open next in queue'
                      : 'Sign and open next in queue')) }}
              </button>
              <button
                v-if="nextInProgressRow"
                type="button"
                class="na-btn-outline"
                :disabled="!displayPanels.length || approvingNote || !canConfirmAndSign || !bothAttestationsChecked"
                @click="approveNoteOutput({ afterSign: 'progress' })"
              >
                {{ (isReviewOnlyAid
                    ? 'Complete review & open next in progress'
                    : (isTreatmentSummaryAid
                      ? 'Save & open next in progress'
                      : 'Sign and open next in progress')) }}
              </button>
              <button
                v-if="hasSameClientNext || canOfferInitialPlan"
                type="button"
                class="na-btn-outline"
                :disabled="!displayPanels.length || approvingNote || !canConfirmAndSign || !bothAttestationsChecked"
                @click="approveNoteOutput({ afterSign: 'same_client' })"
              >
                {{ (isReviewOnlyAid
                    ? 'Complete review & open next for this client'
                    : (isTreatmentSummaryAid
                      ? 'Save & open next for this client'
                      : 'Sign and open next for this client')) }}
              </button>
            </template>
          </div>
          <div class="na-feedback">
            <span v-if="approvalMessage" class="hint">{{ approvalMessage }}</span>
            <span v-if="approvalError" class="error" role="alert">{{ approvalError }}</span>
            <button v-if="approvalError && missingDiagnosisEventMonth" type="button" class="na-btn-outline" @click="focusDiagnosisEventMonth">Enter event month and year</button>
            <button v-if="missingProgressPrimaryDiagnosis && /primary diagnosis/i.test(approvalError)" type="button" class="na-btn-outline" @click="scrollToDiagnosisSection">Review diagnoses</button>
          </div>
          <p class="na-gen-summary">{{ generationLogicSummary }}</p>
        </section>

        <div v-if="sessionClinicalSessionId && !signedNoteViewerId && !isClientChartAid && !isReviewOnlyAid && !isTerminationAid" class="na-addendums" data-note-section="Confidential addendums">
          <SessionSupportingMaterials :key="sessionClinicalSessionId" :clinical-session-id="sessionClinicalSessionId" />
          <ConfidentialClinicalEntries attached :agency-id="noteAidAgencyId || currentAgencyId" :client-id="effectiveClientId" :session-id="sessionClinicalSessionId" :draft-id="draftId" :ensure-draft="ensureConfidentialDraft" />
        </div>
        <ClinicalArtifactRetentionPanel
          v-if="false"
          :agencyId="Number(currentAgencyId || 0)"
          :clientId="Number(retentionClientId || 0)"
          :officeEventId="Number(retentionOfficeEventId || 0)"
        />
          </div>
        </div>
        </div>
        </div>
        </div>
        </div>
      </main>

      <NoteAidWorkQueuePanel
        v-show="!showTreatmentPlanWorkspace && !(supervisorReviewItem && supervisorReviewFullPage)"
        :reports-url="['admin','agency_admin','super_admin'].includes(authStore.user?.role) ? `${route.params.organizationSlug ? '/'+encodeURIComponent(route.params.organizationSlug) : ''}/admin/narriva-compliance` : ''"
        :data-analytics-area="demoPresentation ? 'my-work' : undefined"
        v-if="canUseTool && !isEmbedded && !(libraryExpanded && !libraryCollapsed)"
        :items="myWorkItems"
        :filter-user-id="authStore.user?.id"
        :highlighted-note="highlightedWorkNote"
        :loading="(workQueueLoading || recentLoading) && !myWorkItems.length"
        :error="!myWorkItems.length ? (workQueueLoadError || recentError) : ''"
        @highlight-note="highlightedWorkNote = $event"
        :active-id="activeWorkQueueItemId"
        :collapsed="workQueueCollapsed"
        :sort-by="workQueueSortBy"
        :sort-dir="workQueueSortDir"
        :show-cosign-mode="canSuperviseCosign"
        :cosign-items="cosignQueueItems"
        :cosign-loading="cosignQueueLoading"
        :active-cosign-id="activeCosignQueueId"
        :review-items="noteReviewQueueItems"
        :review-error="noteReviewWorkError"
        :cosign-error="cosignQueueError"
        :mode="supervisorReviewItem || route.query.launchIntent === 'cosign' ? 'cosign' : ''"
        @select="activateWorkQueueItem"
        @select-cosign="activateCosignQueueItem"
        @quick-sign="activateCosignQueueItem({ ...$event, quickSignRequested:true })"
        @select-review="activateNoteReviewItem"
        @refresh-review="loadNoteReviewWork"
        @delete="onWorkQueueDeleteDraft"
        @refresh-cosign="loadCosignQueue"
        @cosign-order="cosignVisibleOrder = $event"
        @update:collapsed="workQueueCollapsed = $event"
        @update:sort-by="workQueueSortBy = $event"
        @update:sort-dir="workQueueSortDir = $event"
      />
    </div>

    <div
      v-if="canUseTool && hasOpenNote && !isEmbedded && !supervisorReviewItem && !showTreatmentPlanWorkspace"
      class="na-fab-wrap"
      @keydown.escape="newNoteMenuOpen = false"
    >
      <div v-if="newNoteMenuOpen" class="na-fab-menu" role="menu" aria-label="Start a new note">
        <button type="button" role="menuitem" @click="startNewNoteSameDate">
          <strong>Same date</strong>
          <span>Keep date &amp; service — choose client initials</span>
        </button>
        <button type="button" role="menuitem" @click="startNewNoteSameClient">
          <strong>Same client</strong>
          <span>Keep client &amp; service — choose a new date</span>
        </button>
        <button type="button" role="menuitem" @click="startNewNoteDifferentService">
          <strong>Different service</strong>
          <span>Keep date &amp; client — pick a new note aid</span>
        </button>
      </div>
      <button
        type="button"
        class="na-fab"
        :aria-expanded="newNoteMenuOpen ? 'true' : 'false'"
        aria-haspopup="menu"
        :title="newNoteMenuOpen ? 'Close new note options' : 'Start new note'"
        @click="newNoteMenuOpen = !newNoteMenuOpen"
      >
        <span aria-hidden="true">{{ newNoteMenuOpen ? '×' : '+' }}</span>
        <span class="sr-only">{{ newNoteMenuOpen ? 'Close' : 'Start new note' }}</span>
      </button>
    </div>

    <p v-if="screeningLaunchBusy" role="status">Opening or updating the H0002 review…</p>
    <section v-if="unpreparedScreeningTask" class="na-session-card" aria-label="H0002 review needs attention" data-testid="unprepared-screening">
      <h2>H0002 review needs attention</h2>
      <p class="error" role="alert">{{ screeningLaunchError }}</p>
      <button type="button" class="na-btn-outline" :disabled="screeningLaunchBusy" @click="activateWorkQueueItem(unpreparedScreeningTask)">Retry opening review</button>
      <details><summary>Cannot perform this screening?</summary>
        <p>Close this item without a screening signature or billing. The source and saved work stay on file. The server checks that the reason matches the source.</p>
        <label>Reason<select v-model="screeningCloseReason"><option value="">Choose a reason</option><option value="medicaid_not_confirmed">Medicaid coverage is not confirmed</option><option value="roi_only">The source is only a Release of Information</option><option value="incomplete_source">The source screening answers are incomplete</option></select></label>
        <button type="button" class="na-btn-outline" :disabled="!screeningCloseReason || screeningLaunchBusy" @click="closeUnpreparedScreening">Close item without screening</button>
      </details>
    </section>
    <p v-else-if="screeningLaunchError" class="error" role="alert">{{ screeningLaunchError }}</p>
    <H0002ScreeningReview v-if="activeScreeningReview" :key="activeScreeningReview.clinicalSessionId" :has-next-in-queue="!!nextAfterScreening" :session-id="Number(activeScreeningReview.clinicalSessionId)" :agency-id="Number(activeScreeningReview.agencyId)" @close="activeScreeningReview = null" @saved="onScreeningReviewSaved" @forwarded="refreshWorkspace" @signed="onScreeningReviewSigned" />

    <NoteAidCreateClientModal
      :open="showCreateClientModal"
      :default-agency-id="createClientDefaults.agencyId"
      :default-initials="createClientDefaults.initials"
      :default-name="createClientDefaults.name"
      @close="showCreateClientModal = false"
      @created="onMinimalClientCreated"
    />
    <NoteAidDiagnosisWriterModal
      :open="showDiagnosisWriterModal"
      :agency-id="noteAidAgencyId || currentAgencyId"
      @close="showDiagnosisWriterModal = false"
      @saved="onStandaloneDraftSaved"
    />
    <NoteAidTreatmentPlanStandaloneModal
      v-if="showTreatmentPlanWriterModal && !effectiveClientId && !showTreatmentPlanWorkspace && !intakePlanWork"
      :open="true"
      :agency-id="noteAidAgencyId || currentAgencyId"
      :clients="standaloneModalClients"
      :credential-tier="derivedTier"
      @close="showTreatmentPlanWriterModal = false"
      @saved="onStandaloneDraftSaved"
      @applied="onStandalonePlanApplied"
    />

  </div>
  <ClientAlertDialog :client-id="selectedClientId" :disabled="!!demoPresentation" />
  </ClinicalWorkspaceFrame>
</template>

<script setup>
import {orderedDiagnosisCodes} from '../../utils/diagnosisContent.js';
import { mentalStatusOmissionReason } from '../../utils/clinicalEncounterRequirements.js';
import { documentedTreatmentWindow } from '../../utils/narrivaActualTreatmentTime.js';
import NarrivaClinicalAssist from '../../components/clinical/NarrivaClinicalAssist.vue';
import ExternalClinicalDiagnosis from '../../components/clinical/ExternalClinicalDiagnosis.vue';
import ClinicalActionButton from '../../components/clinical/ClinicalActionButton.vue';
import { clinicalReturnPath } from '../../utils/clinicalWorkspace';
import {clinicalClientPresent,clinicalServiceRequirements,clinicalLocationIssues,isDocumentedLocation} from '../../utils/clinicalEncounterRequirements.js';
import {encounterConsentStatement,progressContextSections} from '../../utils/narrivaProgressContext.js';
import { THERAPY_NOTES_QUICK_COPY_TITLE, therapyNotesQuickGeneratorPath } from '../../config/therapyNotesQuickGenerator.js';
import SupervisionDocumentationPanel from '../../components/supervision/SupervisionDocumentationPanel.vue';
import ClinicalNoteSupervisorReview from '../../components/clinical/ClinicalNoteSupervisorReview.vue';
import ClientAlertDialog from '../../components/clients/ClientAlertDialog.vue';
import ClinicalNoteReviewRequests from '../../components/clinical/ClinicalNoteReviewRequests.vue';
import { groupNoteReviewWork } from '../../utils/noteReviewWork.js';
import { isMentalHealthWorkspace } from '../../utils/clinicalWorkspace.js';
import { noteDraftAttendanceNotice } from '../../utils/noteDraftAttendance.js';
import { AURICWELL_MARK_URL } from '../../constants/auricwellBrand';
import { noteAidWorkspaceLabel } from '../../config/noteAidAccess.js';
import ClinicalWorkspaceFrame from '../../components/clinicalWorkspace/ClinicalWorkspaceFrame.vue';
import PriorIntakeNotice from '../../components/clinical/PriorIntakeNotice.vue';
import DraftAppointmentRepair from '../../components/clinical/DraftAppointmentRepair.vue';
import ClinicalWorkArchiveControl from '../../components/clinical/ClinicalWorkArchiveControl.vue';
import ConfidentialClinicalEntries from '../../components/clinical/ConfidentialClinicalEntries.vue';
import ClinicalDiagnosisSearch from '../../components/clinical/ClinicalDiagnosisSearch.vue';
import SessionSupportingMaterials from '../../components/clinical/SessionSupportingMaterials.vue';
import { privateSpeechRecognition } from '../../utils/privateSpeechRecognition.js';
import ClinicalDraftHistory from '../../components/clinical/ClinicalDraftHistory.vue';
import DraftTextComparison from '../../components/clinical/DraftTextComparison.vue';
import { createClinicalDraftRecovery } from '../../utils/clinicalDraftRecovery.js';
import { DURATION_PRESETS, durationLabel, projectedDurationMonths, setObjectiveCompletionTime } from '../../utils/treatmentPlanDuration';
import NarrivaSourceComparison from '../../components/clinical/NarrivaSourceComparison.vue';
import { narrivaIdentifierMatches } from '../../utils/narrivaIdentifierMatches.js';
import IntakeEventWarning from '../../components/clinical/IntakeEventWarning.vue';
import {unknownIntakeEventCodes} from '../../utils/intakeEventAcknowledgment.js';
import { diagnosisEventMonth, diagnosesMissingEventMonth, intakeSection, intakeDiagnoses, intakeAssessments, mergeGeneratedAssessment, generatedTreatmentPlan, intakeSectionsForRecord } from '../../utils/noteAidIntakeIntegration';
import { splitTreatmentPlanSections } from '../../utils/treatmentPlanSections.js';
import { DEFAULT_RENEWAL_POLICY, treatmentPlanRenewalStatus } from '../../utils/treatmentPlanRenewal.js';
import TerminationTreatmentHistory from '../../components/clinical/TerminationTreatmentHistory.vue';
import {terminationQuickSections} from '../../utils/terminationNarratives.js';
import NoteAidTerminationOutcomes from '../../components/clinical/NoteAidTerminationOutcomes.vue';
import NoteAidStartPage from '../../components/clinical/NoteAidStartPage.vue';
import NoteAidQuickSessionBar from '../../components/clinical/NoteAidQuickSessionBar.vue';
import NoteAidClientPicker from '../../components/clinical/NoteAidClientPicker.vue';
import ClinicalNoteNavigator from '../../components/clinical/ClinicalNoteNavigator.vue';
import { noteSectionNavigationLabel } from '../../utils/clinicalNoteNavigation.js';
import ClinicalNoteChartPreview from '../../components/clinical/ClinicalNoteChartPreview.vue';
import { applyIntakeDocumentationReview, clinicalNoteRecordSections, noteSectionKind, orderClinicalNoteSections, initialAssessmentDocumentationApplies } from '../../utils/clinicalNoteRecordSections.js';
import NarrivaEncounterPrompts from '../../components/clinical/NarrivaEncounterPrompts.vue';
import NarrivaSessionConfirmations from '../../components/clinical/NarrivaSessionConfirmations.vue';
import { planObjectiveReview, objectiveReviewMessage } from '../../utils/narrivaObjectiveReview.js';
import ClientClinicalContextEditor from '../../components/clinical/ClientClinicalContextEditor.vue';
import NoteAidObjectiveRatings from '../../components/clinical/NoteAidObjectiveRatings.vue';
import NoteAidClientContextPanel from '../../components/clinical/NoteAidClientContextPanel.vue';
import { clinicalIntakeRecordStatus, clinicalIntakeStatusText, clinicalIntakeSummaryFromDraft, enrollmentSummaryFromCopyBlocks, intakePresentingProblem } from '../../utils/clinicalIntakeSource.js';
import ClinicalDictationButton from '../../components/clinical/ClinicalDictationButton.vue';
import NoteAidCsNoteBuildPanel from '../../components/clinical/NoteAidCsNoteBuildPanel.vue';
import NarrivaModeChooser from '../../components/clinical/NarrivaModeChooser.vue';
import ServiceInformation from '../../components/notes/ServiceInformation.vue';
import { isProBonoFundingCode, underlyingClinicalServiceOptions } from '../../utils/clinicalServiceReference.js';
import TreatmentPlanApprovalPanel from '../../components/clinical/TreatmentPlanApprovalPanel.vue';
import { mergeSessionDiagnosis, sessionDiagnosisEntryMode, canSelectSessionDiagnosis } from '../../utils/narrivaClinicalContext.js';
import { compareTreatmentPlanVersions, evaluateTreatmentPlanForEncounter, isEncounterPlanReference, pendingPlanForEncounter, treatmentPlanDate } from '../../utils/treatmentPlanEncounterEligibility.js';
import { resolveNarrivaToolForService } from '../../utils/narrivaGeneratorMappings.js';
import { normalizeHistoricalMse } from '../../utils/noteAidMseHistory.js';
import { objectiveTargetReached } from '../../utils/treatmentGoalAchievement.js';
import NarrivaAssessmentEvidence from '../../components/clinical/NarrivaAssessmentEvidence.vue';
import { useNarrivaReview } from '../../composables/useNarrivaReview.js';
import { NARRIVA_BRAND } from '../../config/narrivaBrand.js';
import NoteAidCreateClientModal from '../../components/clinical/NoteAidCreateClientModal.vue';
import NoteAidDocumentationQueue from '../../components/clinical/NoteAidDocumentationQueue.vue';
import NoteAidTreatmentPlanImportReview from '../../components/clinical/NoteAidTreatmentPlanImportReview.vue';
import NoteAidIntakeDraftEditor from '../../components/clinical/NoteAidIntakeDraftEditor.vue';
import ContactDocumentationQueue from '../../components/clinical/ContactDocumentationQueue.vue';
import H0002ScreeningReview from '../../components/clinical/H0002ScreeningReview.vue';
import NoteAidWorkQueuePanel from '../../components/clinical/NoteAidWorkQueuePanel.vue';
import { useNoteAidWorkQueue } from '../../composables/useNoteAidWorkQueue.js';
import { normalizeCosignQueueItems } from '../../utils/noteAidCosignQueue.js';
import AppointmentBillingPanel from '../../components/schedule/AppointmentBillingPanel.vue';
import NoteAidDiagnosisWriterModal from '../../components/clinical/NoteAidDiagnosisWriterModal.vue';
import NoteAidTreatmentPlanStandaloneModal from '../../components/clinical/NoteAidTreatmentPlanStandaloneModal.vue';
import NoteAidSessionContextStrip from '../../components/clinical/NoteAidSessionContextStrip.vue';
import NoteAidInterventionPicker from '../../components/clinical/NoteAidInterventionPicker.vue';
import NoteAidStructuredChartPanel from '../../components/clinical/NoteAidStructuredChartPanel.vue';
import ClinicalAppointmentAlertGate from '../../components/clinical/ClinicalAppointmentAlertGate.vue';
import ClinicalDiagnosisFields from '../../components/clinical/ClinicalDiagnosisFields.vue';
import ClinicalDiagnosisReviewPanel from '../../components/clinical/ClinicalDiagnosisReviewPanel.vue';
import {
  loadWorkQueue,
  saveWorkQueue,
  clearAllWorkQueues,
  fetchWorkQueueFromApi,
  syncWorkQueueToApi,
  appendWorkQueueToApi,
  removeWorkQueueItemFromApi,
  clearWorkQueueOnApi,
  matchTodoClientFromSearchRows,
  namesLikelySamePerson,
  toWorkQueueDateOnly,
  timeLabelToHhMm,
  scheduledStartFromQueueDateAndTime
} from '../../utils/noteAidWorkQueue.js';
import {
  DOC_STATUS,
  buildMyWorkItems,
  myWorkCounts,
  buildLeftLibraryRows,
  deriveWorkQueueDocStatus,
  draftMatchesWorkQueueItem,
  indexSignedEncounters,
  filterWorkQueueForRightPanel,
  normalizeDocStatus,
  sessionDedupeKey,
  workQueueSessionKey as queueItemSessionKey,
  isUnlinkedWorkQueueItem,
  sortWorkQueueItems
} from '../../utils/noteAidDocumentationStatus.js';
import { hasAuthoredDraftPayload, hasAuthoredStructuredChart } from '../../utils/noteDraftContent.js';
import {
  consumeNoteAidWorkQueueStash,
  scrubLegacyWorkQueueSessionStash,
  suggestPsychotherapyCodeForDuration,
  defaultDurationMinutesForServiceCode,
  EXTENDED_ENCOUNTER_CODE,
  isExtendedEncounterCode,
  normalizePsychotherapyServiceCode,
  participantsLikelyIncludeOthers,
  participantsExplicitlyIncludeOthers,
  defaultMentalStatusExam,
  defaultRiskAssessment,
  defaultMedicationsBlock,
  taskToWorkQueueItem,
  MSE_DOMAINS
} from '../../utils/noteAidSessionQueue.js';
import {
  buildAllNormalMse,
  buildAllNotAssessedMse,
  isMentalStatusExamComplete,
  isDomainCellComplete,
  RISK_DOMAIN_KEYS,
  isRiskAssessmentComplete
} from '../../utils/noteAidMseCatalog.js';
import {
  INTAKE_SECTION_TITLES,
  buildDisplaySections,
  extractSections,
  formatDraftListDate,
  formatDraftListTime,
  formatFullNoteCopy,
  todayIsoDate,
  medicationsFromClinicalSections
} from '../../utils/noteAidUiHelpers';
import {
  activePlanGoals,
  buildObjectiveRatingsContextText,
  buildTreatmentPlanContextText,
  buildUpdaterPrefillDocument,
  buildIntakeInformedPlanText,
  buildTreatmentSummaryContextDocument,
  isTreatmentPlanOnFileForSetup,
  isTreatmentPlanCurrentForProgressNotes,
  clientDisplayInitials,
  clientDisplayName,
  clientTenantLabel,
  initialsLikelyMatch,
  normalizeNoteAidClientRow,
  noteAidPrefersLearningSponsor,
  resolveNoteAidAgencyId
} from '../../utils/noteAidTreatmentHelpers.js';
import { buildNoteAidQuery, noteAidPath, openedDraftRouteQuery, planReviewResumeQuery, savedNoteRouteQuery, toDateOfService, treatmentPlanUpdaterQuery } from '../../utils/noteAidLaunch.js';
import { clinicalDraftConflictMessage, isClinicalDraftRevisionError } from '../../utils/clinicalDraftConcurrency.js';
import { ensureHourlySessionForNoteAid } from '../../utils/noteAidIndirectSession.js';
import {
  PHI_PRIVACY_BANNER,
  PHI_ROLE_HINTS,
  collectFrontendPhiNames,
  detectKnownNamesInText
} from '../../utils/noteAidPhiGuard.js';
import {
  createEmptyCsNoteBuildState,
  serializeCsNoteBuildForGenerate,
  csNoteBuildCompletionCount,
  csContactMinutes
} from '../../utils/csNoteBuild.js';
import {
  HIDDEN_NOTE_AID_CODES,
  NOTE_AID_CATEGORIES,
  NOTE_TYPE_CODE_GROUPS,
  RETIRED_NOTE_AID_IDS,
  aidAllowsInteractiveComplexity,
  aidAttachesToClientChart,
  aidAttachesQuestionnaires,
  aidDiagnosisMode,
  aidIsVisibleForTiers,
  aidKind,
  aidRequiresProviderSupervisorSign,
  aidSkipsMentalStatusExam,
  aidUsesContentReview,
  aidUsesFreeformCsPathway,
  findNoteAidById,
  findNoteAidByToolOrCode,
  isSocialDeterminantCode,
  mergeAgencyCatalogIntoCategories,
  orderNoteAidCategoriesForHcbs,
  resolveTreatmentPlanAidId
} from '../../config/noteAidWorkspace.js';
import {
  CRISIS_90839_SERVICE_DESCRIPTION,
  mergeScheduleSeededAddons,
  resolveNoteAidBillingCodes,
  shouldSuggest99051,
  restoreBillingPrimaryUnits
} from '../../utils/noteAidBillingAddons.js';
import { evaluate99051Schedule } from '../../utils/clinicalAfterHoursPolicy.js';
import {linkedServiceRelationship} from '../../utils/linkedServiceBilling.js';
import { rememberRecentAid, saveNoteLibraryUiPrefs } from '../../utils/noteAidLibraryPrefs.js';
import { isClinicalChartEnabled, parseAgencyFeatureFlags } from '../../config/medicalBillingAccess.js';
import { useAgencyStore } from '../../store/agency';
import { useAuthStore } from '../../store/auth';
import { useRoute, useRouter } from 'vue-router';
import api from '../../services/api';
import ClinicalArtifactRetentionPanel from '../../components/clinical/ClinicalArtifactRetentionPanel.vue';
import NoteAidLibraryPanel from '../../components/clinical/NoteAidLibraryPanel.vue';
import ClinicalNoteLibrarySidebar from '../../components/clinical/ClinicalNoteLibrarySidebar.vue';
import { readTerminationWorkflow } from '../../utils/terminationWorkflowRead.js';
import ClinicalNoteDetailFetcher from '../../components/clinical/ClinicalNoteDetailFetcher.vue';
import NoteAidTreatmentSummaryPanel from '../../components/clinical/NoteAidTreatmentSummaryPanel.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';

const agencyStore = useAgencyStore();
const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();

const props = defineProps({
  /** Presentation and action isolation for the public fictional demo only. */
  demoPresentation: { type: Object, default: null },
  embedded: { type: Boolean, default: false },
  embedDraftId: { type: [Number, String], default: null },
  embedClinicalNoteId: { type: [Number, String], default: null },
  embedClientId: { type: [Number, String], default: null },
  embedAgencyId: { type: [Number, String], default: null },
  /** When false, embedded new notes do not auto-open the aid library. */
  embedOpenLibrary: { type: Boolean, default: true },
  /** Prefers Note Workspace library filter to this kind (progress, intake, termination, …). */
  embedInitialKind: { type: String, default: '' },
  /** Optional launch intent (e.g. update_treatment_plan). */
  embedLaunchIntent: { type: String, default: '' },
  embedOfficeEventId: { type: [Number, String], default: null },
  embedClinicalSessionId: { type: [Number, String], default: null },
  embedDateOfService: { type: String, default: '' },
  embedServiceCode: { type: String, default: '' }
});
const emit = defineEmits(['open-session-recorder']);
const isEmbedded = computed(() => !!props.embedded);
const isAuricWell = computed(() => route.meta?.auricwellPreview === true);
const noteWorkspaceLabel = computed(() => noteAidWorkspaceLabel({
  role: authStore.user?.role,
  tenant: agencyStore.currentAgency,
  auricwell: isAuricWell.value
}));

const orgTo = (path) => {
  const slug = route.params.organizationSlug;
  if (typeof slug === 'string' && slug) return `/${slug}${path}`;
  return path;
};

const fromIndirectSession = computed(() => {
  const v = String(route.query?.fromIndirectSession || route.query?.from_indirect_session || '').trim();
  return v === '1' || v.toLowerCase() === 'true';
});

function returnToLogTime() {
  router.push({ path: orgTo('/dashboard'), query: { tab: 'log_time' } }).catch(() => {});
}

const contactDocumentationCount = ref(0);
const demoLinkedWorkspace = computed(() => Number(agencyStore.currentAgency?.id) === 450 && agencyStore.currentAgency?.slug === 'auricwell-qa-demo');
const currentAgencyId = computed(() => agencyStore.currentAgency?.id || null);
const bookingContext = computed(() => {
  const officeEventId = Number(route.query?.officeEventId || route.query?.office_event_id || 0) || null;
  const clientId = Number(route.query?.clientId || route.query?.client_id || 0) || null;
  const clinicalSessionId = Number(route.query?.clinicalSessionId || route.query?.clinical_session_id || 0) || null;
  const appointmentId = Number(route.query?.appointmentId || 0) || null;
  const billingEncounterId = Number(route.query?.billingEncounterId || 0) || null;
  const noteType = String(route.query?.noteType || route.query?.note_type || 'PROGRESS_NOTE').trim() || 'PROGRESS_NOTE';
  const templateVersion = String(route.query?.templateVersion || route.query?.template_version || 'v1').trim() || 'v1';
  const serviceCode = String(route.query?.serviceCode || route.query?.service_code || '').trim().toUpperCase();
  return {
    officeEventId,
    clientId,
    clinicalSessionId,
    appointmentId,
    billingEncounterId,
    sourceTimezone: String(route.query?.sourceTimezone || ''),
    scheduledStart: String(route.query?.scheduledStart || ''),
    scheduledEnd: String(route.query?.scheduledEnd || ''),
    noteType,
    templateVersion,
    serviceCode
  };
});

/** Therapy Notes / ICS launch — no office booking; copy-only (no Approve to clinical record). */
const therapyContext = computed(() => {
  const src = String(route.query?.therapySource || route.query?.therapy_source || '').trim().toLowerCase();
  if (src !== 'therapy_notes') return null;
  return {
    therapyStartAt: String(route.query?.therapyStartAt || route.query?.therapy_start_at || '').trim(),
    therapyEndAt: String(route.query?.therapyEndAt || route.query?.therapy_end_at || '').trim(),
    therapySummary: String(route.query?.therapySummary || route.query?.therapy_summary || '').trim(),
    therapyCalendarLabel: String(route.query?.therapyCalendarLabel || route.query?.therapy_calendar_label || '').trim()
  };
});

const canApproveToClinicalRecord = computed(
  () => !chartNoteReadOnly.value && !!(
    bookingContext.value?.clientId
    || sessionOfficeEventId.value
    || sessionClinicalSessionId.value
    || effectiveClientId.value
  )
);
const retentionClientId = computed(
  () => Number(selectedClientId.value || bookingContext.value?.clientId || 0) || null
);
const effectiveClientId = computed(
  () => Number(selectedClientId.value || 0) || null
);
const activeNotePlan = computed(() => {
  const reference = generatedPlanReference.value;
  if (!reference) return notePlanOverride.value || latestTreatmentPlan.value;
  return [notePlanOverride.value, latestTreatmentPlan.value].find(plan => plan && Number(plan.id) === Number(reference.id)) || null;
});
const activeTreatmentGoals = computed(() => activePlanGoals(activeNotePlan.value));
const primaryChartDiagnosis = computed(() => {
  if (isIntakeOutput.value && (intakeDiagnosisSelectionReviewed.value || intakeDiagnosisRecommendations.value.length)) return intakeDiagnosisRecommendations.value[0] || null;
  const activeDiagnoses = (chartDiagnoses.value || []).filter(d => d && (d.is_active == null || Number(d.is_active) === 1));
  const primary = activeDiagnoses.find(d => Number(d.is_primary) === 1);
  if (primary) return primary;

  const plan = latestTreatmentPlan.value;
  const planDxId = Number(plan?.primary_diagnosis_id || plan?.primaryDiagnosisId || 0);
  const fromPlan = activeDiagnoses.find(d => Number(d.id) === planDxId);
  if (fromPlan) return { ...fromPlan, is_primary: 1, justification: fromPlan.justification || plan.diagnostic_justification || plan.diagnosticJustification || null };
  return activeDiagnoses[0] || null;
});

const sessionPresentingProblemOverride = ref(null);
const currentChartPresentingProblem = ref(null);
const clinicalContextPeerSave = ref(null);
const presentingProblemDirty = ref(false), diagnosisChartDirty = ref(false), medicationChartDirty = ref(false);
const hasUnsavedChartEdits = computed(() => presentingProblemDirty.value || diagnosisChartDirty.value || medicationChartDirty.value);
function loadChartMedications(context) {
  const list = context.medications;
  if (!list && (chartMedications.value.items?.length || chartMedications.value.noneCurrently)) return;
  chartMedications.value = list ? { ...list, noneOnFile: !list.items?.length }
    : { ...defaultMedicationsBlock(), noneOnFile: true };
}
function onClinicalContextSaved(context, field) {
  clinicalContextPeerSave.value = { field, revision: context.revision };
  if (field === 'presentingProblem') {
    currentChartPresentingProblem.value = context.presentingProblem;
    sessionPresentingProblemOverride.value = context.presentingProblem;
  }
  if (field === 'diagnoses') {
    chartDiagnoses.value = context.diagnoses;
    diagnosisChartDirty.value = false;
    diagnosesConfirmed.value = false;
    chartDiagnosticJustification.value = context.diagnoses.find(d=>Number(d.is_primary)===1)?.justification || '';
  }
  if (field === 'medications') {
    loadChartMedications(context);
    medicationChartDirty.value = false;
  }
  scheduleAutosave(600);
}
const chartIntakeContext = ref(null);
const chartPresentingProblem = computed(() => sessionPresentingProblemOverride.value ?? (currentChartPresentingProblem.value || (isIntakeOutput.value && intakePresentingProblem(currentClinicalIntakeDraft.value, actualServiceCode.value)) || splitTreatmentPlanSections(latestTreatmentPlan.value || {}).presentingProblem || chartIntakeContext.value?.presentingProblem || ''));
const chartPrescribedFrequency = computed(() => splitTreatmentPlanSections(latestTreatmentPlan.value || {}).prescribedFrequency);

const chartIntakeNotes = ref([]);
const chartTreatmentPlanIntakeStatus = ref('');
const chartIntakeSource = ref(null);
const noteTreatmentRecommendation = ref('');
const terminationNextStep = ref('');
const terminationTodoKey = ref('');
const terminationReason = ref('');
const terminationDetails = ref('');
const terminationRecommendation = ref('');
const terminationReturnRecommendation = 'Re-engage in services if the presenting problem returns.';
function onTerminationReasonChange() {
  if (terminationRecommendation.value === terminationReturnRecommendation) terminationRecommendation.value = '';
}
async function onTerminationNextStepChange() {
  if (terminationNextStep.value !== 'later') return;
  const clientId = Number(effectiveClientId.value || 0);
  const agencyId = Number(noteAidAgencyId.value || currentAgencyId.value || 0);
  if (!clientId || !agencyId) return;
  const key = terminationTodoKey.value || `termination_for_${agencyId}_${clientId}_${draftId.value || dateOfService.value || todayIsoDate()}`;
  const seq = workQueueActivateSeq;
  try {
    const { merged } = await appendWorkQueueToApi(authStore.user?.id, [{
      id: key, clientKey: key, clientId, agencyId, noteKind: 'termination',
      clientName: selectedClient.value?.full_name || '',
      action: 'Write and review termination note', status: 'not_started',
      date: dateOfService.value || todayIsoDate()
    }]);
    workQueueItems.value = merged.map(normalizeWorkQueueItemStatus);
    if (seq !== workQueueActivateSeq) return;
    terminationTodoKey.value = key;
    approvalMessage.value = 'A termination note to-do has been added. Continue with this progress note when ready.';
    await autosave();
  } catch (e) {
    if (seq === workQueueActivateSeq) approvalError.value = e.response?.data?.error?.message || 'Could not save the termination to-do. Retry your selection.';
  }
}
function applyTerminationQuickNote(kind) {
  const labels={goals_achieved:'treatment goals achieved',client_choice:'the client’s decision to end treatment',lost_contact:'discontinued attendance and loss of contact',transfer:'transfer to another provider or level of care',client_exchange:'referral for continuing care',lack_of_progress:'lack of progress',other:terminationDetails.value};
  const sections=terminationQuickSections({kind,reason:labels[terminationReason.value],details:terminationReason.value==='other'?'':terminationDetails.value,recommendation:terminationRecommendation.value});
  noteWriterMode.value='manual';
  outputObj.value={sections,meta:{toolId:'clinical_termination',manualSections:true,terminationNarrativeKind:kind,termination:terminationMetadata()}};
  for(const key of Object.keys(sectionOverrides))delete sectionOverrides[key];
  for(const key of Object.keys(sections))sectionEditing[key]=!['Reason for Termination','Recommendations'].includes(key);
  inputText.value=Object.values(sections).filter(Boolean).join('\n\n');
}
const terminationMetadata = () => ({ reason: terminationReason.value, details: terminationDetails.value, recommendation: terminationRecommendation.value });

const generatedPlanReference = computed(() => outputObj.value?.meta?.generatedPlanReference || null);
const notePrescribedFrequency = computed(() => generatedPlanReference.value?.prescribedFrequency
  ?? splitTreatmentPlanSections(activeNotePlan.value || {}).prescribedFrequency);
const notePlanUpdaterHref = computed(() => {
  if (!effectiveClientId.value || !chartAgencyIdForSave.value) return '';
  const slug = agencyStore.userAgencies?.find(agency => Number(agency.id) === Number(chartAgencyIdForSave.value))?.slug
    || route.params.organizationSlug || agencyStore.currentAgency?.slug;
  const query = treatmentPlanUpdaterQuery(effectiveClientId.value, {
    agencyId: chartAgencyIdForSave.value, planId: latestTreatmentPlan.value?.id
  });
  if (latestTreatmentPlan.value?.id) query.revision = '1';
  return router.resolve({ path: noteAidPath({ organizationSlug: slug }), query }).href;
});
const clinicalCosignSupervisor = ref(null);

const narrativeInput = ref(null);
const scrubbingIdentifiers = ref(false);
const privacyNotice = ref('');
let lastPrivacySnapshot = '';
const privacyProposal = ref(null);
const privacyReviewPanel = ref(null);
function applyPrivacyProposal() {
  const proposal = privacyProposal.value;
  privacyProposal.value = null;
  if (!proposal || !proposal.current()) {
    generateError.value = 'The draft changed. Run the privacy check again.';
    return false;
  }
  proposal.apply();
  generateError.value = '';
  privacyNotice.value = 'The reviewed details were replaced. Continue with your current note.';
  return true;
}
async function scrubCurrentNoteText() {
  if (scrubbingIdentifiers.value) return false;
  const bindings = [];
  const add = (key, read, write) => { if (String(read() || '').trim()) bindings.push({key, read, write}); };
  add('narrative', () => inputText.value, value => inputText.value = value);
  add('transcript', () => liveTranscript.value, value => liveTranscript.value = value);
  add('revision', () => revisionInstruction.value, value => revisionInstruction.value = value);
  add('presentingProblem', () => chartPresentingProblem.value, value => sessionPresentingProblemOverride.value = value);
  add('justification', () => chartDiagnosticJustification.value, value => chartDiagnosticJustification.value = value);
  chartDiagnoses.value.forEach((diagnosis,index) => add(`diagnosis-${index}`, () => diagnosis.justification, value => diagnosis.justification = value));
  for (const [key] of mergedSectionEntries.value || []) add(`section-${key}`,
    () => (mergedSectionEntries.value || []).find(([title]) => title === key)?.[1], value => sectionOverrides[key] = value);
  const read = () => Object.fromEntries(bindings.map(field => [field.key, String(field.read() || '')]));
  const fields = read(), clientId = Number(effectiveClientId.value), agencyId = Number(noteAidAgencyId.value || currentAgencyId.value);
  const source = JSON.stringify([draftId.value, sessionClinicalSessionId.value]);
  const load = draftLoadSeq, activation = workQueueActivateSeq;
  const isCurrent = () => !workspaceDisposed && load === draftLoadSeq && activation === workQueueActivateSeq
    && Number(effectiveClientId.value) === clientId && Number(noteAidAgencyId.value || currentAgencyId.value) === agencyId
    && source === JSON.stringify([draftId.value, sessionClinicalSessionId.value]);
  const snapshot = JSON.stringify([clientId, agencyId, source, fields]);
  if (!clientId || snapshot === lastPrivacySnapshot || !Object.keys(fields).length) return true;
  scrubbingIdentifiers.value = true;
  try {
    const {data} = await api.post('/clinical-notes/scrub-input', {agencyId,clientId,fields}, {skipGlobalLoading:true});
    if (!isCurrent()) return false;
    if (JSON.stringify(fields) !== JSON.stringify(read())) {
      generateError.value = 'The note changed during privacy inspection. Submit the current text again.';
      return false;
    }
    if (!data?.fields || bindings.some(field => typeof data.fields[field.key] !== 'string')) throw new Error('Privacy inspection returned incomplete text. Retry submission.');
    const editVersion = narrivaEditVersion;
    const changed = bindings.filter(field => fields[field.key] !== data.fields[field.key]);
    if (changed.length) {
      const labels = { narrative: 'Session Narrative', transcript: 'Transcript', revision: 'Revision instruction', presentingProblem: 'Presenting problem', justification: 'Diagnostic justification' };
      privacyProposal.value = {
        changes: changed.map(({ key }) => ({ key, label: labels[key] || key.replace(/^section-/, ''), before: fields[key], after: data.fields[key] })),
        current: () => isCurrent() && narrivaEditVersion === editVersion && !currentDraftArchivedAt.value && JSON.stringify(read()) === JSON.stringify(fields) && !chartNoteReadOnly.value && !signedNoteViewerId.value && !draftSaveConflict.value,
        apply: () => {
          for (const field of changed) field.write(data.fields[field.key]);
          lastPrivacySnapshot = JSON.stringify([clientId, agencyId, source, data.fields]);
        }
      };
      generateError.value = 'Review the proposed privacy changes before continuing.';
      await nextTick();
      if (isCurrent() && privacyProposal.value) {
        privacyReviewPanel.value?.scrollIntoView?.({ block: 'center' });
        privacyReviewPanel.value?.focus({ preventScroll: true });
      }
      return false;
    }
    privacyProposal.value = null;
    lastPrivacySnapshot = snapshot;
    privacyNotice.value = '';
    generateError.value = '';
    return true;
  } catch (error) {
    if (!isCurrent()) return false;
    generateError.value = error.response?.data?.error?.message || error.message || 'Privacy inspection is unavailable. Retry with your saved text.';
    return false;
  } finally { scrubbingIdentifiers.value = false; }
}
const narrativeIdentifierHits = computed(() => narrivaIdentifierMatches(inputText.value, phiExtraNames.value));
function selectNarrativeIdentifier(match) {
  narrativeInput.value?.focus();
  narrativeInput.value?.setSelectionRange(match.start, match.end);
}

const phiExtraNames = computed(() =>
  collectFrontendPhiNames(selectedClient.value, clientGuardianNames.value)
);

const phiNameHits = computed(() => {
  if (dismissPhiNameWarn.value) return [];
  const text = [inputText.value, liveTranscript.value, revisionInstruction.value]
    .map((t) => String(t || ''))
    .join('\n');
  return detectKnownNamesInText(text, phiExtraNames.value);
});

const clientProfileHref = computed(() => {
  const cid = Number(effectiveClientId.value || 0);
  if (!cid) return '';
  if (isAuricWell.value) return `${router.options.history.base}/${route.params.organizationSlug}/clients?clientId=${cid}`;
  const slug = agencyStore.currentAgency?.slug || agencyStore.currentAgency?.organization_slug || route.params?.organizationSlug;
  return slug ? `/${slug}/admin/clients/${cid}` : `/admin/clients/${cid}`;
});

const clientInsuranceHref=computed(()=>{
  if(!clientProfileHref.value) return '';
  const url=new URL(clientProfileHref.value,window.location.origin);
  url.searchParams.set('tab','billing-settings');
  url.searchParams.set('agencyId',chartAgencyIdForSave.value || currentAgencyId.value);
  return url.pathname+url.search;
});

function returnToTreatmentPlanChart() {
  if (!clientProfileHref.value) return;
  const target = new URL(clientProfileHref.value, window.location.origin);
  const query = { ...Object.fromEntries(target.searchParams), tab: 'treatment-plans', agencyId: chartAgencyIdForSave.value };
  showPlanImportReview.value = false;
  const path = isAuricWell.value ? `/${route.params.organizationSlug}/clients` : target.pathname;
  return router.push({ path, query });
}

const demographicsOnFile = computed(() => {
  const c = selectedClient.value;
  if (!c) return false;
  if (c.demographics_on_file === true || c.demographicsOnFile === true) return true;
  const enc = c.demographics_phi_enc ?? c.demographicsPhiEnc;
  if (enc && enc !== false && enc !== 'false' && enc !== 'null') return true;
  const hasDob = !!(c.date_of_birth || c.dateOfBirth);
  const hasContact = !!(c.contact_phone || c.email || c.address_street || c.addressStreet);
  return hasDob && hasContact;
});

const demographicsPreviewRows = computed(() => {
  const c = selectedClient.value;
  if (!c) return [];
  const rows = [];
  const name = clientDisplayName(c);
  if (name) rows.push({ label: 'Name', value: name });
  const dob = c.date_of_birth || c.dateOfBirth;
  if (dob) rows.push({ label: 'DOB', value: String(dob).slice(0, 10) });
  const phone = c.contact_phone || c.contactPhone;
  if (phone) rows.push({ label: 'Phone', value: phone });
  const email = c.email;
  if (email) rows.push({ label: 'Email', value: email });
  const city = [c.address_city || c.addressCity, c.address_state || c.addressState].filter(Boolean).join(', ');
  if (city) rows.push({ label: 'City', value: city });
  return rows;
});

const currentChartIntakeSource = computed(() => {
  const source = chartIntakeSource.value;
  return source && source.clientId === Number(effectiveClientId.value)
    && source.agencyId === Number(chartAgencyIdForSave.value) ? source : null;
});
const clinicalIntakeStatus = computed(() => {
  const source = currentChartIntakeSource.value;
  // Only the current encounter agency's explicit chart status establishes this
  // indicator. Enrollment text, document titles and optimistic flags do not.
  if (source && ['signed', 'imported_available', 'draft', 'none'].includes(source.status)) {
    return clinicalIntakeRecordStatus({ chartStatus: source.status });
  }
  return loadingClientPlan.value ? 'loading' : 'unavailable';
});
const intakeOnFile = computed(() => ['signed', 'imported_available'].includes(clinicalIntakeStatus.value));

const planOnFile = computed(() =>
  isTreatmentPlanOnFileForSetup({
    planImportedOnce: planImportedOnce.value,
    latestPlan: latestTreatmentPlan.value,
    activeGoals: activeTreatmentGoals.value
  })
);
const treatmentPlanMaxAgeDays = ref(90);
const reviewingTransitionPlan = ref(false);
const canReviewTransitionPlan = computed(() => !planExceptionAccepted.value && !props.demoPresentation && !!effectiveClientId.value && isProgressAid.value
  && !chartNoteReadOnly.value && !supervisorReviewItem.value && !intakePlanWork.value
  && clinicalServiceRequirements({ serviceCode: actualServiceCode.value, assessmentKind: assessmentKind.value }).requireExistingGoals);
const pendingTransitionPlan = computed(() => {
  if (!canReviewTransitionPlan.value) return null;
  const scopedPlans = chartTreatmentPlans.value.filter(plan =>
    Number(plan.agency_id) === Number(chartAgencyIdForSave.value)
    && Number(plan.client_id) === Number(effectiveClientId.value));
  const imported = scopedPlans.filter(plan => plan.status === 'draft'
    && !plan.providerApproved
    && String(plan.source_tool_id || '').startsWith('client_records_import:'))
    .sort((a, b) => Number(b.id) - Number(a.id))[0];
  return imported && !scopedPlans.some(plan => (['active', 'final'].includes(plan.status) || plan.providerApproved)
    && Number(plan.id) >= Number(imported.id)) ? imported : null;
});

const guidedPlanSignatureId = ref(null);
const planReviewResume = computed(() => route.query.launchIntent === 'update_treatment_plan' && planReviewResumeQuery(route.query, {
  clientId: route.query.clientId, agencyId: route.query.agencyId
}));
async function openTransitionIntake() {
  if (!pendingTransitionPlan.value || !clientProfileHref.value) return;
  if (String(inputText.value || '').trim()) {
    const saved = await saveDraftNow();
    if (!saved || approvalError.value || !draftId.value) return;
  }
  const target = new URL(clientProfileHref.value, window.location.origin);
  const agencyId = chartAgencyIdForSave.value;
  const resume = buildNoteAidQuery({
    launchIntent: 'progress_note',
    agencyId,
    clientId: effectiveClientId.value,
    draftId: draftId.value,
    clinicalSessionId: sessionClinicalSessionId.value || bookingContext.value.clinicalSessionId,
    officeEventId: sessionOfficeEventId.value || bookingContext.value.officeEventId,
    dateOfService: dateOfService.value,
    serviceCode: actualServiceCode.value
  });
  if (!planReviewResumeQuery({ resumeSession: JSON.stringify(resume) }, { clientId: effectiveClientId.value, agencyId })) return;
  if (!chartIntakeNotes.value.some(note => note.records_import && ['draft','ready','diagnosis_pending'].includes(note.status))) {
    return router.push({path:route.path,query:{clientId:String(effectiveClientId.value),agencyId:String(agencyId),
      planId:String(pendingTransitionPlan.value.id),launchIntent:'update_treatment_plan',resumeSession:JSON.stringify(resume)}});
  }
  const query = { ...Object.fromEntries(target.searchParams), agencyId: String(agencyId), tab: 'intake-note',
    planReview: 'intake', reviewPlanId: String(pendingTransitionPlan.value.id), resumeSession: JSON.stringify(resume) };
  if (isAuricWell.value) {
    // The preview chart exposes read-only records. Continue in the full chart editor.
    const slug = String(route.params.organizationSlug || '');
    return router.push({ path: `${slug ? '/' + slug : ''}/admin/clients/${effectiveClientId.value}`, query });
  }
  await router.push({ path: target.pathname, query });
}
const treatmentPlanRenewalPolicy = ref({ ...DEFAULT_RENEWAL_POLICY });
const chartTreatmentPlans = ref([]);
const documentationPlanKeys = ref(null);
const notePlanOverride = ref(null);
const requestedNotePlanId = ref(null);
const loadingNotePlanHistory = ref(false);
const notePlanHistoryError = ref('');
const encounterPlans = computed(() => chartTreatmentPlans.value.filter(plan =>
  Number(plan.agency_id) === Number(chartAgencyIdForSave.value) && Number(plan.client_id) === effectiveClientId.value));
const automaticEncounterPlans = computed(() => encounterPlans.value.filter(plan => documentationPlanKeys.value === null || documentationPlanKeys.value.has(`${plan.agency_id}:${plan.client_id}:${plan.id}`)));
const pendingPlanChoice = computed(() => {
  if (progressPlanIsCurrent.value) return null;
  return automaticEncounterPlans.value
    .filter(plan => Number(plan.created_by_user_id) === Number(authStore.user?.id)
      && pendingPlanForEncounter(plan, dateOfService.value, treatmentPlanRenewalPolicy.value))
    .sort(compareTreatmentPlanVersions)[0] || null;
});
const notePlanHistory = computed(() => encounterPlans.value.filter(plan =>
  isEncounterPlanReference(plan, dateOfService.value)).sort(compareTreatmentPlanVersions));
let historyRequest = 0;
let selectedPlanClientId = null;
async function loadNotePlanHistorySelection(id) {
  const request = ++historyRequest;
  const pending = Number(id) > 0 && Number(pendingPlanChoice.value?.id) === Number(id)
    ? pendingPlanChoice.value : null;
  const plan = pending || notePlanHistory.value.find(row => Number(row.id) === Number(id));
  notePlanHistoryError.value = '';
  loadingNotePlanHistory.value = !!plan;
  if (!plan) { notePlanOverride.value = null; return false; }
  try {
    const { data } = Array.isArray(plan.goals) ? { data: { plan } } : await api.get(`/medical-billing/treatment-plans/${plan.id}`, {
      params: { agencyId: plan.agency_id, clientId: plan.client_id }, skipGlobalLoading: true
    });
    if (request !== historyRequest) return false;
    if (Number(data?.plan?.agency_id) !== Number(chartAgencyIdForSave.value) || Number(data?.plan?.client_id) !== Number(effectiveClientId.value)) {
      throw new Error('This plan is unavailable for the current chart.');
    }
    if (!activePlanGoals(data?.plan).length) throw new Error('This version has no usable objectives.');
    const selected = { ...plan, ...data.plan };
    const pendingReference = pending && pendingPlanForEncounter(selected, dateOfService.value, treatmentPlanRenewalPolicy.value);
    const eligibility = evaluateTreatmentPlanForEncounter({ plans: [selected], selectedPlanId:selected.id, dateOfService: dateOfService.value, policy: treatmentPlanRenewalPolicy.value });
    if (!eligibility.eligible && !pendingReference) throw new Error(eligibility.message);
    notePlanOverride.value = selected;
    return true;
  } catch (error) {
    if (request === historyRequest) notePlanHistoryError.value = error.response?.data?.error?.message || error.message;
    return false;
  } finally {
    if (request === historyRequest) loadingNotePlanHistory.value = false;
  }
}
async function choosePendingPlan(event) {
  const use = event.target.checked;
  event.target.checked = usingPendingTreatmentPlan.value;
  await selectNotePlan(use ? pendingPlanChoice.value?.id : null);
}
async function chooseNotePlan(event) {
  const id = Number(event.target.value) || null;
  event.target.value = requestedNotePlanId.value || '';
  const newer = notePlanHistory.value[0];
  if (id && newer && Number(newer.id)!==id && !window.confirm('A newer plan is on file: '+(newer.title || 'Treatment plan')+' ('+treatmentPlanDate(newer.effective_date || newer.created_at)+'). Attach the older plan to this note only?')) return;
  await selectNotePlan(id);
}
const savingPlanDefault=ref(false);
const planDefaultNotice=ref('');
const defaultForEncounter=computed(()=>automaticEncounterPlans.value.filter(p=>p.status!=='draft' && (p.status!=='superseded' || p.documentationDefault===true) && isEncounterPlanReference(p,dateOfService.value)).sort(compareTreatmentPlanVersions)[0]);

async function makeActiveAndAttach() {
  const selected=notePlanOverride.value, clientId=Number(effectiveClientId.value), agencyId=Number(chartAgencyIdForSave.value);
  if (!selected || savingPlanDefault.value || generatedPlanReference.value || selected.status==='draft') return;
  if (!window.confirm('Use this plan for this note and make it your default for future notes for this client?')) return;
  savingPlanDefault.value=true;
  planDefaultNotice.value='';
  try {
    const saved = await saveDraftNow();
    if (!saved || approvalError.value || !draftId.value || clientId!==Number(effectiveClientId.value) || agencyId!==Number(chartAgencyIdForSave.value) || selected.id!==notePlanOverride.value?.id) return;
    await api.put('/medical-billing/clients/'+clientId+'/provider-treatment-plans',{agencyId,providerUserId:Number(authStore.user.id),planId:selected.id});
    if(clientId===Number(effectiveClientId.value) && agencyId===Number(chartAgencyIdForSave.value)){
      planDefaultNotice.value='Attached to this note and set as your default for future notes.';
      await loadClientTreatmentPlan(clientId);
    }
  } catch(error){if(clientId===Number(effectiveClientId.value))notePlanHistoryError.value=error.response?.data?.error?.message || 'The default could not be confirmed. Refresh before retrying.';}
  finally {savingPlanDefault.value=false;}
}
async function selectNotePlan(id) {
  if (generatedPlanReference.value) return;
  if (id && !await loadNotePlanHistorySelection(id)) return;
  if (!id) await loadNotePlanHistorySelection(null);
  requestedNotePlanId.value = id;
  acknowledgePlanException.value = !!id && notePlanOverride.value?.status === 'draft';
  const objectiveIds = new Set(activeTreatmentGoals.value.flatMap(goal => goal.objectives).map(objective => Number(objective.id)));
  sessionObjectiveRatings.value = sessionObjectiveRatings.value.filter(rating => objectiveIds.has(Number(rating.objectiveId)));
  scheduleAutosave(600);
}
async function clearGeneratedNoteForPlan() {
  if (!generatedPlanReference.value || generating.value || approvingNote.value || autosaveBusy) return;
  if (!window.confirm('Clear the generated note and its section edits? The session narrative will stay available.')) return;
  const savedOutput = outputObj.value;
  const savedOverrides = { ...sectionOverrides };
  const savedSelection = requestedNotePlanId.value;
  const savedPlan = notePlanOverride.value;
  const savedRatings = sessionObjectiveRatings.value;
  const savedReviewFlag = acknowledgePlanException.value;
  const savedInstructions = revisionInstruction.value;
  cancelPendingAutosave();
  outputObj.value = null;
  for (const section of Object.keys(sectionOverrides)) delete sectionOverrides[section];
  revisionInstruction.value = '';
  requestedNotePlanId.value = null;
  notePlanOverride.value = null;
  sessionObjectiveRatings.value = [];
  acknowledgePlanException.value = false;
  if (draftId.value && !await autosave()) {
    outputObj.value = savedOutput;
    Object.assign(sectionOverrides, savedOverrides);
    requestedNotePlanId.value = savedSelection;
    notePlanOverride.value = savedPlan;
    sessionObjectiveRatings.value = savedRatings;
    acknowledgePlanException.value = savedReviewFlag;
    revisionInstruction.value = savedInstructions;
    return;
  }
  aiContentGenerated.value = false;
  narrivaReviewPhase.value = 'pre_generation';
  attestAiContentReviewed.value = false;
  attestAccurateAndComplete.value = false;
  attestMedicallyNecessary.value = false;
  invalidateNarrivaReview();
  await loadClientTreatmentPlan(effectiveClientId.value);
}

const encounterPlanEligibility = computed(() => {
  const options = { dateOfService: dateOfService.value, policy: treatmentPlanRenewalPolicy.value };
  const automatic = evaluateTreatmentPlanForEncounter({ ...options, plans: automaticEncounterPlans.value });
  if (notePlanOverride.value) {
    const selected = evaluateTreatmentPlanForEncounter({ ...options, plans: [notePlanOverride.value], selectedPlanId:notePlanOverride.value.id });
    if (selected.eligible) return selected;
  }
  return automatic;
});
const planAwaitingReview = computed(() => {
  const eligibleId = Number(encounterPlanEligibility.value.planId);
  if (encounterPlanEligibility.value.eligible && eligibleId) {
    return chartTreatmentPlans.value.find(plan => Number(plan.id) === eligibleId) || latestTreatmentPlan.value;
  }
  const agencyId = Number(chartAgencyIdForSave.value || noteAidAgencyId.value || currentAgencyId.value);
  const pending = chartTreatmentPlans.value.filter(plan => plan.status === 'draft'
    && Number(plan.agency_id) === agencyId
    && Number(plan.client_id) === Number(effectiveClientId.value)
    && String(plan.source_tool_id || '') !== 'intake_packet_bootstrap');
  return pending.find(plan => plan.providerApproved)
    || pending.find(plan => Number(plan.id) === Number(planDraftEditorId.value))
    || pending[0] || latestTreatmentPlan.value || null;
});
const planRenewalStatus = computed(() => {
  const selected = chartTreatmentPlans.value.find(plan => Number(plan.id) === Number(encounterPlanEligibility.value.planId)) || latestTreatmentPlan.value;
  const normal = treatmentPlanRenewalStatus(selected, treatmentPlanRenewalPolicy.value, dateOfService.value || todayIsoDate());
  return { ...normal, required: !encounterPlanEligibility.value.eligible && encounterPlanEligibility.value.code === 'treatment_plan_expired', expired: encounterPlanEligibility.value.code === 'treatment_plan_expired' };
});
const progressPlanIsCurrent = computed(() => !!encounterPlanEligibility.value.eligible);
const awaitingPlanSupervisor = computed(() => planAwaitingReview.value?.status === 'draft' && planAwaitingReview.value?.providerApproved && planAwaitingReview.value?.supervisorRequired !== false && !progressPlanIsCurrent.value);
const encounterPlanBlockMessage = computed(() => awaitingPlanSupervisor.value
  ? 'The treatment plan is signed by the provider and is awaiting supervisor approval.'
  : canAcknowledgePlanException.value
    ? 'No eligible approved treatment plan is on file for this visit.'
    : encounterPlanEligibility.value.message);

let draftLoadSeq = 0;
let chartPlanLoadSeq = 0;
let intakeLoadSeq = 0;
function openEncounterTreatmentPlan() {
  const renewalReason = planRenewalStatus.value.required
    ? `Required renewal: this treatment plan is ${planRenewalStatus.value.ageDays} days old. Review progress on every goal and objective.`
    : '';
  return openTreatmentPlanUpdater({ renewalReason, preserveSession: true });
}
const showObjectiveRatings = computed(() => {
  if (!effectiveClientId.value || loadingClientPlan.value || !activeTreatmentGoals.value.length) return false;
  if (isTerminationAid.value) return true;
  if (planWithoutGoals.value || (requiresProgressPlan.value && !progressPlanIsCurrent.value && !usingPendingTreatmentPlan.value)) return false;
  if (!clinicalServiceRequirements({serviceCode:actualServiceCode.value,assessmentKind:assessmentKind.value}).requireExistingGoals) return false;
  const kind = aidKind(selectedAid.value);
  // Progress notes require ratings; also show before an aid is chosen so clinicians can rate first.
  return !selectedAid.value || kind === 'progress' || kind === 'crisis';
});
const retentionOfficeEventId = computed(() => Number(bookingContext.value?.officeEventId || 0) || null);
const launchIntent = computed(() => String(route.query?.launchIntent || route.query?.launch_intent || '').trim().toLowerCase());
const isRecordSessionIntent = computed(() => launchIntent.value === 'record_session' || launchIntent.value === 'record');

const parseFeatureFlags = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw || {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) || {}; } catch { return {}; }
  }
  return {};
};
const isTruthyFlag = (v) => {
  if (v === true || v === 1) return true;
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
};
const clinicalNoteGeneratorEnabled = computed(() => {
  const flags = parseFeatureFlags(agencyStore.currentAgency?.feature_flags);
  if (flags?.noteAidEnabled === false && flags?.clinicalNoteGeneratorEnabled === false) return false;
  return true;
});
const canUseTool = computed(() => !!currentAgencyId.value && clinicalNoteGeneratorEnabled.value);

// Context (credential + eligible codes)
const loadingContext = ref(false);
const contextError = ref('');
const providerCredentialText = ref('');
const derivedTier = ref('unknown');
const planPathways = ref(null);
const hcbsCategory = ref(null);
const eligibleServiceCodes = ref(null); // array|null
const restrictedServiceCodes = ref(['H0002']);
const grantedServiceCodes = ref([]);
const audioAgreementTemplates = ref([]);

// Programs (for H2014)
const programs = ref([]);
const selectedProgram = computed(() => {
  const id = String(selectedProgramId.value || '');
  return programs.value.find((p) => String(p?.id) === id) || null;
});
const isH2014ProgramName = (name) => {
  const s = String(name || '').toLowerCase();
  if (!s) return false;
  return s.includes('pcp') || s.includes('tpt') || s.includes('skill builder') || s.includes('skillbuilder') || s.includes('h2014');
};
const formatProgramLabel = (program) => {
  const name = program?.name || `Program #${program?.id}`;
  return isH2014ProgramName(name) ? `${name} (H2014)` : name;
};

// Form state
const selectedNoteCategory = ref('');
const selectedAidId = ref('');
const agencyNoteAidCatalog = ref({
  settings: [],
  assignments: [],
  customAids: [],
  peopleScopedCatalogIds: [],
  peopleScopedCustomIds: []
});
/** Must be declared before any computed that reads selectedAid / noteAidCategories (avoids TDZ white screen). */
const noteAidCategories = computed(() =>
  mergeAgencyCatalogIntoCategories(NOTE_AID_CATEGORIES, agencyNoteAidCatalog.value, derivedTier.value)
);
const selectedAid = computed(() => {
  const id = String(selectedAidId.value || '');
  if (!id) return null;
  const hit = findNoteAidById(id);
  if (hit?.aid) return hit.aid;
  for (const cat of noteAidCategories.value || []) {
    const aid = (cat.aids || []).find((a) => a.id === id);
    if (aid) return aid;
  }
  return null;
});
const selectedServiceCode = ref('');
const otherServiceCode = ref('');
const selectedProgramId = ref('');
const dateOfService = ref('');
const initials = ref('');
const selectedClientId = ref(null);
const selectedClient = ref(null);
const clientContextPanelRef = ref(null);
const selectedQueueAgencyId = ref(null);
const showProgressSessionPicker = ref(true);
const showActualSessionPicker = ref(false);
const progressEntryMode = ref('appointment'); // appointment | client | unlinked
const showCreateClientModal = ref(false);
const showPlanImportReview = ref(false);
const showTreatmentPlanWorkspace = computed(() => showPlanImportReview.value && !!effectiveClientId.value && !!chartAgencyIdForSave.value);
watch(showPlanImportReview, open => {
  if (!open) reviewingTransitionPlan.value = false;
}, { flush: 'sync' });
const planDraftEditorId = ref(null);
const planDraftEditorMode = ref('import');
const planDraftInitialPlan = ref(null);
const planUpdaterRenewalReason = ref('');
const planUpdaterProgressExcerpt = ref('');
const planImportReviewMode = computed(() => {
  if (planDraftEditorMode.value === 'generated') return 'generated';
  if (planDraftEditorMode.value === 'update') return 'update';
  if (planDraftEditorId.value || planDraftEditorMode.value === 'draft') return 'draft';
  return 'import';
});
const showIntakeDraftEditor = ref(false);
const intakeDraftEditorId = ref(null);
const noteBillingExpanded = ref(false);
/** Last Add ToDo List batch — used by Undo on the work queue panel. */
const showDiagnosisWriterModal = ref(false);
const showTreatmentPlanWriterModal = ref(false);
const standaloneModalClients = computed(() => {
  if (selectedClient.value?.id) return [selectedClient.value];
  return [];
});

async function onStandaloneDraftSaved() {
  showDiagnosisWriterModal.value = false;
  approvalMessage.value = 'Saved to Done without a client attachment.';
  await loadRecent();
  sidebarTab.value = DOC_STATUS.COMPLETED;
}

async function onStandalonePlanApplied() {
  approvalMessage.value = 'Treatment plan applied to client.';
  if (effectiveClientId.value) await loadClientTreatmentPlan(effectiveClientId.value);
  await loadRecent();
}
const workQueueItems = useNoteAidWorkQueue(() => authStore.user?.id);
const intakePlanWork = computed(() => workQueueItems.value.find(item => item.sourceIntakeNoteId && item.id === activeWorkQueueItemId.value) || null);
const signedPlanIntakeHref = computed(() => {
  const item = intakePlanWork.value;
  return item?.agencyId ? router.resolve({ path: route.path, query: {
    agencyId: item.agencyId, noteId: item.sourceIntakeNoteId
  } }).href : '';
});
const unlinkedWorkItem = ref(null);
const removingWorkItem = ref(false);
const loadingIntakePlan = ref(false);
let intakePlanLoadSequence = 0;
const highlightedWorkNote = ref(null);
const workQueueLoading = ref(false);
const workQueueLoadError = ref('');
let workQueueRequest;
function loadWorkspaceQueue() {
  if (workQueueRequest) return workQueueRequest;
  workQueueLoading.value = true;
  workQueueLoadError.value = '';
  workQueueRequest = fetchWorkQueueFromApi(authStore.user?.id, { readOnly: true }).catch(() => {
    workQueueLoadError.value = 'Could not load My Work. Use Refresh to try again.';
    return loadWorkQueue(authStore.user?.id);
  }).finally(() => {
    workQueueRequest = null;
    workQueueLoading.value = false;
  });
  return workQueueRequest;
}
function refreshVisibleWorkQueue() {
  if (!isEmbedded.value && canUseTool.value && document.visibilityState !== 'hidden') void loadWorkspaceQueue();
}
let workQueueTimer;

const workspaceReady = ref(false);
const directNoteRoute = computed(() => Boolean(route.query.draftId || route.query.draft_id || route.query.noteId || route.query.clinicalNoteId || route.query.clinical_note_id || route.query.clinicalSessionId || route.query.clinical_session_id || route.query.officeEventId || route.query.office_event_id));
const openingInitialSelection = ref(Boolean(directNoteRoute.value || route.query.workQueueId));

const showTerminationOutcomes = ref(false);
const showContactWork = ref(false);
async function refreshWorkspace() {
  // An explicit worklist refresh may discover new scheduled tasks.
  await fetchWorkQueueFromApi(authStore.user?.id);
  await loadRecent();
  await Promise.all([loadNoteReviewWork(), canSuperviseCosign.value ? loadCosignQueue() : Promise.resolve()]);
}
const workQueueSortBy = ref('');
const workQueueSortDir = ref('');
const activeScreeningReview = ref(null);
const screeningLaunchError = ref('');
const unpreparedScreeningTask=ref(null),screeningCloseReason=ref(''),screeningLaunchBusy=ref(false);
const nextAfterScreening = computed(() => sortedWorkQueueItems.value.find(item =>
  Number(item.clinicalSessionId || 0) !== Number(activeScreeningReview.value?.clinicalSessionId || 0)
  || !item.clinicalSessionId
));
async function closeUnpreparedScreening() {
  const item=unpreparedScreeningTask.value;
  if(!item?.taskId || !screeningCloseReason.value || screeningLaunchBusy.value) return;
  screeningLaunchBusy.value=true;
  try {
    const {data}=await api.post(`/medical-billing/screening-tasks/${item.taskId}/close`,{reason:screeningCloseReason.value},{skipGlobalLoading:true});
    unpreparedScreeningTask.value=null;screeningLaunchError.value='';screeningCloseReason.value='';
    await onScreeningReviewSaved(data);
  } catch(error) {screeningLaunchError.value=error.response?.data?.error?.message || 'The item could not be closed. Refresh its source and retry.';}
  finally {screeningLaunchBusy.value=false;}
}
async function onScreeningReviewSaved(result) {
  if(result?.disposition) {
    activeScreeningReview.value=null;activeWorkQueueItemId.value=null;
    const query={...route.query};
    for(const key of ['workQueueId','clinicalSessionId','launchIntent']) delete query[key];
    await router.replace({query}).catch(()=>{});
    approvalMessage.value='Task closed without a screening signature or billing. The source and saved work remain on file.';
  }
  await refreshWorkspace();
}
async function onScreeningReviewSigned(_result, { openNext = false } = {}) {
  const signedSessionId = Number(activeScreeningReview.value?.clinicalSessionId || 0);
  activeScreeningReview.value = null;
  approvalMessage.value = 'Screening signed and sent to your billing supervisor for cosign. Claim submission remains subject to billing readiness.';
  approvalError.value = '';
  // Consume the signed note's deep link so refresh cannot reopen it as pending work.
  const query = { ...route.query };
  for (const key of ['workQueueId', 'clinicalSessionId', 'launchIntent']) delete query[key];
  await router.replace({ query }).catch(() => {});
  try {
    await refreshWorkspace();
    if (!openNext) return;
    const next = sortedWorkQueueItems.value.find(item => !item.clinicalSessionId || Number(item.clinicalSessionId) !== signedSessionId);
    if (next) await activateWorkQueueItem(next);
    else approvalMessage.value += ' No unfinished items remain in your queue.';
  } catch {
    approvalError.value = 'The screening was signed, but the next item could not be opened. Refresh the work queue to continue.';
  }
}

const cosignQueueItems = ref([]);
const cosignQueueLoading = ref(true);
const cosignQueueError = ref('');
const supervisorReviewItem = ref(null);
const supervisorReviewNotice = ref('');
const supervisorReviewFullPage = ref(false);
let supervisorReviewSelectionSeq = 0;
const cosignVisibleOrder = ref([]);
const noteReviewWork = ref([]);
const noteReviewWorkError = ref('');
const noteReviewQueueItems = computed(() => groupNoteReviewWork(noteReviewWork.value));
const activeNoteReviewRequests = computed(() => noteReviewWork.value.filter(item =>
  Number(item.clinicalNoteId) === Number(signedNoteViewerId.value)
  && Number(item.agencyId) === Number(signedNoteViewerAgencyId.value || noteAidAgencyId.value || currentAgencyId.value)
));
const activeCosignQueueId = ref(null);
const canSuperviseCosign = ref(false);
/** Session preference: after signing, open the next not-started queue item (default on). */
const skipAiAid = ref(true);
const noteAidAllowManualWrite = ref(true);
const noteAidAutosignAfterReview = ref(false);

const isMissedAppointmentAid = computed(() => /missed|no[_ -]?show/i.test([aidKind(selectedAid.value),selectedAid.value?.toolId,selectedAid.value?.label,bookingContext.value?.noteType].filter(Boolean).join(' ')));
const isReviewOnlyAid = computed(() => aidUsesContentReview(selectedAid.value) || isMissedAppointmentAid.value);
const isClientChartAid = computed(() => aidAttachesToClientChart(selectedAid.value));
const isTerminationAid = computed(() => aidKind(selectedAid.value) === 'termination');
const isTreatmentSummaryAid = computed(() => aidRequiresProviderSupervisorSign(selectedAid.value));
const canUseManualSkipAi = computed(() => !!noteAidAllowManualWrite.value && !chartNoteReadOnly.value);
const manualWriteDisabledByProfile = computed(() => !noteAidAllowManualWrite.value);
const treatmentSummaryNoteId = ref(null);
const treatmentSummaryProviderSignedAt = ref(null);
const treatmentSummarySupervisorSignedAt = ref(null);
const chartSessions = ref([]);
const chartNotesMeta = ref([]);
const chartMseHistory = ref([]);
const authorizedMseHistory = computed(() => chartMseHistory.value.filter(row => !dateOfService.value || String(row.sourceDate || '').slice(0, 10) <= dateOfService.value));

async function loadNoteAidWriterPrefs() {
  const uid = Number(authStore.user?.id || 0);
  if (!uid) return;
  try {
    const resp = await api.get(`/users/${uid}/preferences`, { skipGlobalLoading: true });
    const data = resp?.data?.preferences || resp?.data || {};
    noteAidAllowManualWrite.value = data.note_aid_allow_manual_write !== 0
      && data.note_aid_allow_manual_write !== false
      && data.note_aid_allow_manual_write !== '0';
    noteAidAutosignAfterReview.value = !!(
      data.note_aid_autosign_after_review === true
      || data.note_aid_autosign_after_review === 1
      || data.note_aid_autosign_after_review === '1'
    );
    if (!noteAidAllowManualWrite.value) skipAiAid.value = false;
  } catch {
    // defaults
  }
}

const enrollmentLoading = ref(false);
const enrollmentNotice = ref('');
async function loadManualEnrollment() {
  const agencyId = noteAidAgencyId.value || currentAgencyId.value;
  const clientId = effectiveClientId.value;
  const session = sessionClinicalSessionId.value;
  const output = outputObj.value;
  if (!clientId || !output || enrollmentLoading.value) return;
  enrollmentLoading.value = true;
  enrollmentNotice.value = '';
  try {
    const { data } = await api.get('/clinical-notes/clients/' + clientId + '/enrollment-sections', { params: { agencyId } });
    if (output !== outputObj.value || session !== sessionClinicalSessionId.value || clientId !== effectiveClientId.value || noteWriterMode.value !== 'manual') return;
    const sections = Object.fromEntries(mergedSectionEntries.value);
    let added = 0;
    for (const [source, text] of Object.entries(data.sections || {})) {
      const title = Object.hasOwn(sections, source) ? source : source === 'Presenting Problem' && Object.hasOwn(sections,'Subjective') ? 'Subjective' : null;
      if (!title || !text || String(sections[title]).includes(text)) continue;
      const original = sections[title] === 'Write this section…' ? '' : sections[title];
      sectionOverrides[title] = [original, text].filter(Boolean).join('\n\n');
      added++;
    }
    enrollmentNotice.value = added ? 'Enrollment information added. Review each section before signing.' : 'No additional enrollment information matched these sections.';
    if (added) scheduleAutosave(200);
  } catch (error) {
    if (session === sessionClinicalSessionId.value && clientId === effectiveClientId.value) enrollmentNotice.value = error.response?.data?.error?.message || 'Enrollment information could not be loaded.';
  } finally { enrollmentLoading.value = false; }
}
async function seedManualEmptySections() {
  const freeform = usesFreeformCsPathway.value || isReviewOnlyAid.value;
  const placeholder = 'Write this section…';
  const aid = selectedAid.value;
  const toolId = String(aid?.toolId || '');
  const isH0031Additional = toolId === 'clinical_h0031_additional'
    || (String(aid?.id || '') === 'h0031_additional');
  const isIntakeManual =
    aidKind(aid) === 'intake'
    || toolId === 'clinical_h0031_intake'
    || toolId === 'clinical_90791_intake_plan';

  let sections;
  if (aidKind(aid) === 'termination') {
    sections = { 'Reason for Termination': placeholder, 'Treatment Modality and Interventions': placeholder, 'Treatment Goals and Outcome': placeholder, Recommendations: placeholder };
  } else if (isH0031Additional || (freeform && !isIntakeManual)) {
    // H0031 additional (and other Colorado freeform aids): one narrative block — not SOIP.
    sections = {
      'Session information': placeholder
    };
  } else if (isIntakeManual) {
    sections = Object.fromEntries(INTAKE_SECTION_TITLES.filter(title => !skipMentalStatusExam.value || !/mental status|^mse$/i.test(title)).map((title) => [title, placeholder]));
  } else {
    sections = {
      Subjective: placeholder,
      Objective: placeholder,
      Interventions: placeholder,
      Plan: placeholder
    };
  }
  // Preserve existing generated content and unsaved clinician edits.
  const existing = !outputObj.value?.meta?.toolId || outputObj.value.meta.toolId === toolId
    ? Object.fromEntries(mergedSectionEntries.value || [])
    : {};
  sections = { ...sections, ...existing };
  outputObj.value = {
    sections,
    meta: {
      ...(outputObj.value?.meta || {}),
      toolId: selectedAid.value?.toolId || outputObj.value?.meta?.toolId || null,
      manualSections: true,
      model: outputObj.value?.meta?.model || null
    }
  };
  await nextTick();
  if (!skipAiAid.value) return;
  Object.keys(sections).forEach((title) => {
    sectionOverrides[title] = sections[title];
    sectionEditing[title] = aidKind(aid) !== 'termination' || !['Reason for Termination', 'Recommendations'].includes(title);
  });
}
const sessionOfficeEventId = ref(null);
const sessionClinicalSessionId = ref(null);
const sessionDurationMinutes = ref(null);
const durationCodeMismatch = computed(() => {
  const code = String(actualServiceCode.value || '').toUpperCase();
  const minutes = Number(sessionDurationMinutes.value);
  if (!['90832','90834','90837'].includes(code) || !(minutes > 0)) return null;
  const proposedCode = suggestPsychotherapyCodeForDuration(minutes);
  const extended = code === '90834' && Number(billingPrimaryUnits.value) >= 2;
  return !proposedCode || normalizePsychotherapyServiceCode(proposedCode) !== code || isExtendedEncounterCode(proposedCode) !== extended
    ? {minutes,currentCode:extended ? '90834 × 2' : code,proposedCode,proposedLabel:isExtendedEncounterCode(proposedCode) ? '90834 × 2' : proposedCode} : null;
});

const sessionLocationLabel = ref('');
const sessionLocationChoices = ref([]);
const sessionParticipants = ref('Client Only');
const sessionParticipantsDetail = ref('');
const sessionStartTimeLocal = ref('');
const sessionEndTimeLocal = ref('');
let sessionTimingSyncLock = false;

function parseLocalTimeToMinutes(value) {
  const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function formatMinutesToLocalTime(totalMinutes) {
  const day = 24 * 60;
  let m = Number(totalMinutes);
  if (!Number.isFinite(m)) return '';
  m = ((m % day) + day) % day;
  const h = Math.floor(m / 60);
  const min = m % 60;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function syncEndFromStartAndDuration() {
  const start = parseLocalTimeToMinutes(sessionStartTimeLocal.value);
  const dur = Number(sessionDurationMinutes.value);
  if (start == null || !Number.isFinite(dur) || dur <= 0) return;
  sessionTimingSyncLock = true;
  sessionEndTimeLocal.value = formatMinutesToLocalTime(start + dur);
  nextTick(() => { sessionTimingSyncLock = false; });
}

/** End time changed: keep start fixed and derive duration (then code can follow duration). */
function syncDurationFromStartAndEnd() {
  const start = parseLocalTimeToMinutes(sessionStartTimeLocal.value);
  const end = parseLocalTimeToMinutes(sessionEndTimeLocal.value);
  if (start == null || end == null) return;
  let dur = end - start;
  if (dur <= 0) dur += 24 * 60;
  if (dur <= 0 || dur > 24 * 60) return;
  sessionTimingSyncLock = true;
  sessionDurationMinutes.value = dur;
  nextTick(() => { sessionTimingSyncLock = false; });
}

/** After start or duration is known, fill the missing end (duration stays sticky). */
function ensureSessionEndFromDuration() {
  if (sessionTimingSyncLock || sessionEndTimeLocal.value) return;
  if (!sessionStartTimeLocal.value) return;
  if (sessionDurationMinutes.value == null || sessionDurationMinutes.value === '') return;
  syncEndFromStartAndDuration();
}

let sessionLocationRequest = 0;
function sessionLocationMetadata() {
  const saved=outputObj.value?.meta?.sessionContext;
  const choice = sessionLocationChoices.value.find(c => c.value === sessionLocationLabel.value) || (saved?.locationLabel===sessionLocationLabel.value?{...saved,address:saved.serviceAddress}:null);
  const delivery = audioOnlyNote.value ? { modality: 'phone', audioOnlyReason: audioOnlyReason.value.trim() } : {};
  if (!sessionLocationLabel.value && sessionLocationEdited.value) return { ...delivery, locationCleared: true };
  return choice ? {
    serviceLocationId: choice.serviceLocationId || null,
    billingOfficeLocationId: choice.billingOfficeLocationId || null,
    schoolOrganizationId: choice.schoolOrganizationId || null,
    placeOfService: choice.placeOfService || null,
    serviceAddress: choice.address || null,
    billingAddress: choice.billingAddress || null,
    defaultModifiers: choice.defaultModifiers || null,
    modality: ['02','10'].includes(String(choice.placeOfService)) ? (narrivaModality.value || choice.modality || 'telehealth') : choice.modality || (choice.placeOfService ? 'in_person' : ''),
    ...delivery
  } : delivery;
}
async function loadSessionLocationChoices(agencyId = null) {
  const request = ++sessionLocationRequest;
  const aid = Number(agencyId || noteAidAgencyId.value || currentAgencyId.value || 0);
  sessionLocationChoices.value = [];
  if (!aid) return;
  try {
    const res = await api.get('/medical-billing/service-locations', {
      params: { agencyId: aid, forNoteAid: 1 }, skipGlobalLoading: true
    });
    if (request !== sessionLocationRequest) return;
    const choices = (Array.isArray(res?.data?.choices) ? res.data.choices : []).map(c => ({ ...c, value: c.label }));
    const current = String(sessionLocationLabel.value || '').trim();
    if (current && !choices.some(c => c.value === current)) {
      const matches = choices.filter(c => (c.aliases || []).some(alias => String(alias).toLowerCase() === current.toLowerCase()));
      if (matches.length === 1) sessionLocationLabel.value = matches[0].value;
      else choices.unshift({ ...(outputObj.value?.meta?.sessionContext?.locationLabel===current?outputObj.value.meta.sessionContext:{}), value: current, label: `${current} — saved session location`, detail: 'Saved location; select a configured location to confirm its billing details.' });
    }
    sessionLocationChoices.value = choices;
    inheritScheduledLocation(narrivaServiceSnapshot.value);
  } catch {
    if (request === sessionLocationRequest) sessionLocationChoices.value = [];
  }
}
/** Clinician confirmed client-only despite a soft presence hint (no re-check until participants changes). */
const participantsPresenceDismissed = ref(false);

watch(sessionParticipants, (val) => {
  if (val !== 'Client Only') participantsPresenceDismissed.value = false;
  else if (!familyAttendeesRequired.value) sessionParticipantsDetail.value = '';
});

function normalizeParticipantsLabel(raw) {
  const v = String(raw || '').trim();
  if (!v) return 'Client Only';
  if (/^client\s*only$/i.test(v)) return 'Client Only';
  if (/others?\s*\(?\s*client\s+not\s+present/i.test(v) || /^collateral$/i.test(v)) {
    return 'Others (client not present)';
  }
  if (/client\s*(and|\+)\s*(others?|family|other)/i.test(v)) return 'Client and Others';
  return v;
}

function applyParticipantsDefaultForServiceCode(code) {
  const c = String(code || '').toUpperCase();
  if (c === '90847') {
    sessionParticipants.value = 'Client and Others';
  } else if (c === '90846') {
    sessionParticipants.value = 'Others (client not present)';
  }
}
const sessionPatientDob = ref('');
const sessionScheduledStart = ref(null);
const sessionScheduledEnd = ref(null);
const sessionSourceTimezone = ref('');
const sessionAppointmentId = ref(null);
const sessionBillingEncounterId = ref(null);
let saveAfterAppointmentRepair = false;
const recordedTreatmentTime = ref(null);
function inheritActualSessionSource(context) {
  const sessionId = Number(context?.clinicalSessionId || context?.id);
  if (!sessionId || sessionId !== Number(sessionClinicalSessionId.value)) return;
  if (Object.hasOwn(context, 'appointmentId')) sessionAppointmentId.value = Number(context.appointmentId) || null;
  if (Object.hasOwn(context, 'billingEncounterId')) sessionBillingEncounterId.value = Number(context.billingEncounterId) || null;
  if (Object.hasOwn(context, 'officeEventId')) sessionOfficeEventId.value = Number(context.officeEventId) || null;
  if (context.sourceTimezone) sessionSourceTimezone.value = context.sourceTimezone;
  const actual = context.actualTreatmentTime;
  if (actual && !chartNoteReadOnly.value && !signedNoteViewerId.value && (recordedTreatmentTime.value?.sessionId !== sessionId || recordedTreatmentTime.value?.recordedAt !== actual.recordedAt)) {
    recordedTreatmentTime.value = { ...actual, sessionId };
    applySessionTimingDefaults({ force: true });
  }
}
const sessionCodeSwitchBanner = ref('');
const chartDiagnosticJustification = ref('');
const chartMentalStatus = ref(defaultMentalStatusExam());
const chartRiskAssessment = ref(defaultRiskAssessment());
const chartMedications = ref(defaultMedicationsBlock());
const medicationsSourceHint = ref('');
const medicationsPrefillClientId = ref(null);
const createClientDefaults = reactive({ initials: '', name: '', agencyId: null });
const initialsMatchSuggestions = ref([]);
const initialsMatchDismissed = ref(false);
const initialsMatchSearched = ref(false);
let initialsMatchTimer = null;
const showInitialsCreateActions = computed(() => {
  const typed = String(initials.value || '').trim();
  return !selectedClientId.value
    && progressEntryMode.value === 'unlinked'
    && !initialsMatchDismissed.value
    && typed.length >= 2
    && initialsMatchSearched.value;
});
const latestTreatmentPlan = ref(null);
watch(() => [encounterPlanEligibility.value.planId, dateOfService.value], () => {
  const selected = chartTreatmentPlans.value.find(plan => Number(plan.id) === Number(encounterPlanEligibility.value.planId));
  if (selected && String(selected.status || '').toLowerCase() !== 'draft' && Number(latestTreatmentPlan.value?.id) !== Number(selected.id)) latestTreatmentPlan.value = selected;
});
const chartDiagnoses = ref([]);
const missingProgressPrimaryDiagnosis = computed(() =>
  isProgressAid.value && !!effectiveClientId.value && !chartDiagnoses.value.some(row =>
    Number(row.is_primary) === 1 && (row.is_active == null || Number(row.is_active) === 1) && String(row.justification || '').trim())
);
const canRecordProgressPrimaryDiagnosis = computed(() => ['full','zr_only'].includes(sessionDiagnosisEntryMode('full', derivedTier.value)));
const canSelectProgressDiagnosis = row => canRecordProgressPrimaryDiagnosis.value && canSelectSessionDiagnosis(sessionDiagnosisEntryMode('full', derivedTier.value), row);
function scrollToDiagnosisSection() {
  document.querySelector('[data-note-section="Diagnoses"]')?.scrollIntoView?.({ block: 'start' });
}
async function reloadProgressDiagnoses() {
  if (effectiveClientId.value) await loadClientTreatmentPlan(effectiveClientId.value);
  await nextTick(); await checkSigningDiagnoses();
}
const intakeDiagnosisRecommendations = ref([]);
const intakeDiagnosisSelectionReviewed = ref(false);
const diagnosisQuery = ref('');
const diagnosisAllowed = row => canSelectSessionDiagnosis(clinicalContextDiagnosisMode.value, row);
function updateIntakeDiagnoses(rows) {
  intakeDiagnosisSelectionReviewed.value = true;
  intakeDiagnosisRecommendations.value = rows.map((row, index) => ({ ...row, is_primary: index === 0 ? 1 : 0 }));
  chartDiagnosticJustification.value = rows[0]?.justification || '';
  diagnosesConfirmed.value = false;
  scheduleAutosave(600);
}
function addIntakeDiagnosis(row) {
  if (!isIntakeOutput.value || !diagnosisAllowed(row)) return;
  const code = row.icd10_code || row.code || row.icd10Code;
  const existing = structuredChartDiagnoses.value;
  if (!existing.some(d => (d.icd10_code || d.code) === code)) {
    updateIntakeDiagnoses([...existing, { icd10_code:code, description:row.description, justification:'', is_primary:existing.length ? 0 : 1 }]);
  }
  diagnosisQuery.value = '';
}
const intakeDiagnosisAppliedFingerprint = ref('');
const intakeAssessmentSnapshot = ref(null);
const applyingIntakeDiagnoses = ref(false);
const isIntakeOutput = computed(() => aidKind(selectedAid.value) === 'intake');
const previewNeedsEventMonth = computed(() => isIntakeOutput.value
  && diagnosesMissingEventMonth(intakeDiagnoses(narrivaReview.value?.draftPreviewSections), dateOfService.value).some(draft =>
    !intakeDiagnosisRecommendations.value.some(current => current.icd10_code === draft.icd10_code
      && !diagnosesMissingEventMonth([current], dateOfService.value).length)));

const intakeDiagnosisFingerprint = computed(() => JSON.stringify([intakeDiagnosisRecommendations.value.map((d) => [d.icd10_code, d.description, d.justification, d.stressorEventMonth]), chartDiagnosticJustification.value]));
const intakeDiagnosesPending = computed(() => isIntakeOutput.value && intakeDiagnosisRecommendations.value.length > 0 && intakeDiagnosisAppliedFingerprint.value !== intakeDiagnosisFingerprint.value);

function synchronizeIntakeFields() {
  if (!isIntakeOutput.value || !outputObj.value || chartNoteReadOnly.value || signedNoteViewerId.value) return;
  const sections = Object.fromEntries(mergedSectionEntries.value || []);
  const diagnoses = intakeDiagnoses(sections).filter((d) => chartDiagnosisMode.value !== 'none' && (chartDiagnosisMode.value !== 'zr_only' || isSocialDeterminantCode(d.icd10_code)));
  if (!intakeDiagnosisSelectionReviewed.value) {
    const carried = intakeDiagnosisRecommendations.value.filter(row => row.generatedJustification === undefined);
    const suggestions = diagnoses.filter(row => !carried.some(existing => existing.icd10_code === row.icd10_code));
    intakeDiagnosisRecommendations.value = [...carried, ...suggestions.map(row => ({...row, generatedJustification:row.justification}))]
      .map((row,index) => ({...row, is_primary:index === 0 ? 1 : 0}));
  }
  if (diagnoses.length && !intakeDiagnosisSelectionReviewed.value) chartDiagnosticJustification.value = intakeSection(sections, 'Diagnostic Justification');
  const next = intakeAssessments(sections);
  chartMentalStatus.value = mergeGeneratedAssessment(chartMentalStatus.value, intakeAssessmentSnapshot.value?.mentalStatusExam, next.mentalStatusExam);
  chartRiskAssessment.value = mergeGeneratedAssessment(chartRiskAssessment.value, intakeAssessmentSnapshot.value?.riskAssessment, next.riskAssessment);
  intakeAssessmentSnapshot.value = next;
}

function recordDiagnosticJustification() {
  if (isIntakeOutput.value && intakeDiagnosisSelectionReviewed.value) return structuredChartDiagnoses.value[0]?.justification || null;
  return (isIntakeOutput.value ? primaryChartDiagnosis.value?.justification : '') || chartDiagnosticJustification.value || null;
}

function draftStructuredChart() {
  return {
    clientId: effectiveClientId.value,
    mentalStatusExam: skipMentalStatusExam.value ? null : chartMentalStatus.value,
    riskAssessment: chartRiskAssessment.value,
    medications: chartMedications.value,
    presentingProblem: chartPresentingProblem.value,
    diagnosticJustification: recordDiagnosticJustification(),
    diagnoses: structuredChartDiagnoses.value,
    ...(isProgressAid.value && progressDiagnosisChange.value ? {diagnosisChange:progressDiagnosisChange.value} : {}),
    intakeDiagnoses: intakeDiagnosisRecommendations.value,
    ...(initialIntakeDocumentation.value && currentClinicalIntakeDraft.value?.intakeSubmissionId &&
        currentClinicalIntakeDraft.value.serviceCode === actualServiceCode.value
      ? {packetIntakeDraftId: currentClinicalIntakeDraft.value.id} : {}),
    intakeDiagnosisSelectionReviewed: intakeDiagnosisSelectionReviewed.value,
    diagnosisSetSource:diagnosisSetSource.value,
    intakeDiagnosisAppliedFingerprint: intakeDiagnosisAppliedFingerprint.value,
    intakeAssessmentSnapshot: intakeAssessmentSnapshot.value
  };
}

async function applyIntakeDiagnosesToChart() {
  if (applyingIntakeDiagnoses.value) throw new Error('The diagnoses are still saving. Please wait before signing.');
  if (!intakeDiagnosesPending.value) return;
  const clientId = Number(effectiveClientId.value);
  const agencyId = Number(chartAgencyIdForSave.value || noteAidAgencyId.value);
  if (!clientId || !agencyId) throw new Error('Link a client before applying diagnoses.');
  const fingerprint = intakeDiagnosisFingerprint.value;
  const recommendations = intakeDiagnosisRecommendations.value.map((d) => ({ ...d }));
  const justification = chartDiagnosticJustification.value;
  if(recommendations.some(d => !String(d.justification || '').trim())) throw new Error('Every diagnosis requires its own clinical justification.');
  applyingIntakeDiagnoses.value = true;
  try {
    for (const d of recommendations) {
      const res = await api.post('/medical-billing/diagnoses', {
        agencyId, clientId, icd10Code: d.icd10_code, description: d.description,
        justification: d.justification || '', isPrimary: !!d.is_primary, clinicalSessionId: sessionClinicalSessionId.value || null
      });
      if (!res?.data?.id) throw new Error('The chart did not confirm that the diagnosis was saved. Please retry.');
      d.id = res.data.id;
    }
    if (clientId !== Number(effectiveClientId.value) || fingerprint !== intakeDiagnosisFingerprint.value) throw new Error('The intake changed while diagnoses were saving. Review the current note before signing.');
    intakeDiagnosisRecommendations.value = recommendations;
    intakeDiagnosisAppliedFingerprint.value = fingerprint;
    const codes = new Set(recommendations.map((d) => d.icd10_code));
    chartDiagnoses.value = [...recommendations, ...chartDiagnoses.value.filter((d) => !codes.has(d.icd10_code)).map((d) => ({ ...d, is_primary: 0 }))];
    approvalMessage.value = 'Reviewed diagnoses and justification saved to the chart.';
    await autosave();
  } finally {
    applyingIntakeDiagnoses.value = false;
  }
}

async function reviewAndApplyIntakeDiagnoses() {
  approvalError.value = '';
  try { await applyIntakeDiagnosesToChart(); }
  catch (e) { approvalError.value = e.response?.data?.error?.message || e.message || 'Could not save diagnoses.'; }
}
const clientGuardianNames = ref([]);
const dismissPhiNameWarn = ref(false);
const phiPrivacyBanner = PHI_PRIVACY_BANNER;
const phiRoleHints = PHI_ROLE_HINTS;
const chartObjectiveRatings = ref([]);
const lastProgressNoteExcerpt = ref('');
const loadingClientPlan = ref(false);
const clientPlanError = ref('');
const pastedPlanText = ref('');
const intakeImportedOnce = ref(false);
const intakeDraftFinalized = ref(false);
const planImportedOnce = ref(false);
const savingDraftManual = ref(false);
const deletingCurrentDraft = ref(false);
const sessionObjectiveRatings = ref([]);
const suggestUpdateTreatmentPlan = ref(false);
const renewalSuggestReason = ref('');
const loadingIntake = ref(false);
const intakeError = ref('');
const clinicalIntakeDraftSource = ref(null);
const enrollmentSummary = ref('');
const enrollmentError = ref('');
const currentClinicalIntakeDraft = computed(() => {
  const source = clinicalIntakeDraftSource.value;
  const chart = currentChartIntakeSource.value;
  if (!source || !chart || source.clientId !== chart.clientId || source.agencyId !== chart.agencyId
    || ['none', 'loading', 'unavailable'].includes(clinicalIntakeStatus.value)) return null;
  // The dedicated endpoint resolves the client's primary agency and omits scope
  // fields. Bind its record ID, service and status to the exact active chart.
  const draft = source.draft;
  const row = (chart.intakeNotes || []).find(note => Number(note.id) === Number(draft?.id)
    && String(note.service_code || note.serviceCode || '').toUpperCase() === String(draft?.serviceCode || '').toUpperCase()
    && note.status === draft?.status);
  return row ? draft : null;
});
const intakeSummary = computed(() => clinicalIntakeSummaryFromDraft(currentClinicalIntakeDraft.value));
const intakePreviewLabel = computed(() => {
  const draft = currentClinicalIntakeDraft.value;
  if (!draft) return '';
  return draft.status === 'final' ? 'Finalized clinical intake'
    : draft.recordsImport === true ? 'Imported clinical intake' : 'Clinical intake draft';
});

/** Tenant context for the selected client (may differ from workspace agency). */
const clientAgencyMembershipIds = ref([]);
const learningSponsorAgencyIds = ref([]);
const noteAidAgencyChoiceId = ref(null);

const selectedAidCategoryId = computed(() => {
  const aidId = String(selectedAidId.value || '');
  if (!aidId) return '';
  for (const cat of noteAidCategories.value || []) {
    if ((cat.aids || []).some((a) => a.id === aidId)) return cat.id;
  }
  for (const cat of NOTE_AID_CATEGORIES || []) {
    if ((cat.aids || []).some((a) => a.id === aidId)) return cat.id;
  }
  return '';
});

const preferLearningSponsorForAid = computed(() =>
  noteAidPrefersLearningSponsor(findNoteAidById(selectedAidId.value), {
    categoryId: selectedAidCategoryId.value
  })
);

const providerAgencyIdsForNote = computed(() =>
  (agencyStore.userAgencies || []).map((a) => Number(a?.id || 0)).filter((n) => n > 0)
);

const noteAidAgencyResolution = computed(() =>
  resolveNoteAidAgencyId({
    clientAgencyId: selectedClient.value?.agency_id || selectedClient.value?.agencyId || null,
    clientAgencyIds: clientAgencyMembershipIds.value,
    providerAgencyIds: providerAgencyIdsForNote.value,
    preferredAgencyId: noteAidAgencyChoiceId.value
      || selectedQueueAgencyId.value
      || null,
    preferLearningSponsor: preferLearningSponsorForAid.value,
    learningSponsorAgencyIds: learningSponsorAgencyIds.value
  })
);

const noteAidAgencyNeedsChoice = computed(() => !!noteAidAgencyResolution.value?.needsChoice);
const noteAidAgencyCandidates = computed(() => noteAidAgencyResolution.value?.candidates || []);

const noteAidAgencyId = computed(() => {
  const resolved = noteAidAgencyResolution.value;
  if (resolved?.agencyId) return resolved.agencyId;
  if (!selectedClient.value) {
    return Number(selectedQueueAgencyId.value || currentAgencyId.value || 0) || null;
  }
  return null;
});

const clinicalWorkspaceBranding = computed(() => isMentalHealthWorkspace({
  client: selectedClient.value || (selectedClientId.value ? { client_type: 'unknown' } : null),
  practiceCategory: route.query?.practiceCategory || (selectedAidId.value && !preferLearningSponsorForAid.value ? 'mental_health' : ''),
  learningAid: preferLearningSponsorForAid.value,
  tenant: agencyStore.currentAgency,
  auricwell: isAuricWell.value
}));

/** Tenant id for chart saves (plan import) — never null when client + workspace exist. */
const chartAgencyIdForSave = computed(() => {
  const resolved = Number(noteAidAgencyId.value || 0)
    || Number(selectedClient.value?.agency_id || selectedClient.value?.agencyId || 0)
    || Number(selectedQueueAgencyId.value || 0)
    || Number(currentAgencyId.value || 0);
  return resolved || null;
});

watch([effectiveClientId, dateOfService, chartAgencyIdForSave], () => {
  planDefaultNotice.value='';
  if (!notePlanOverride.value || Number(pendingPlanChoice.value?.id) === Number(notePlanOverride.value.id)
    || notePlanHistory.value.some(plan => Number(plan.id) === Number(notePlanOverride.value.id))) return;
  requestedNotePlanId.value = null;
  void loadNotePlanHistorySelection(null);
});
function chartAgencyCandidates() {
  if (isAuricWell.value) return [Number(currentAgencyId.value)];
  return [...new Set(
    [
      Number(noteAidAgencyId.value || 0),
      Number(chartAgencyIdForSave.value || 0),
      Number(selectedQueueAgencyId.value || 0),
      Number(currentAgencyId.value || 0),
      Number(selectedClient.value?.agency_id || selectedClient.value?.agencyId || 0),
      ...(clientAgencyMembershipIds.value || [])
    ].filter((n) => Number.isInteger(n) && n > 0)
  )];
}

function scoreChartPlan(plan) {
  if (!plan) return -1;
  const status = String(plan.status || '').toLowerCase();
  if (status === 'superseded' || status === 'inactive' || status === 'discarded') return -1;
  const goals = activePlanGoals(plan);
  const recency = Number(plan.id || 0);
  const imported = ['note_aid_plan_import', 'note_aid_intake_generated', 'note_aid_generated_plan'].includes(String(plan.source_tool_id || plan.sourceToolId || ''));
  const intakeAuto = /^Intake Treatment Plan/i.test(String(plan.title || ''));
  // Imported treatment plans always outrank intake auto-drafts for chart display.
  if (imported && status === 'active') return 50_000 + recency;
  if (imported) return 40_000 + recency;
  if (intakeAuto) return recency;
  if (status === 'draft') return 5_000 + recency;
  return goals.length ? 10_000 + recency : recency;
}
const agencyLookup = computed(() => {
  const map = {};
  for (const a of agencyStore.userAgencies || []) {
    const id = Number(a?.id || 0);
    if (id) map[id] = a.name || a.organization_name || `Tenant #${id}`;
  }
  return map;
});
const isProgressAid = computed(() => aidKind(selectedAid.value) === 'progress');
const hasActualSessionContext = computed(() => !!(
  Number(sessionOfficeEventId.value || bookingContext.value?.officeEventId || 0)
  || Number(sessionClinicalSessionId.value || bookingContext.value?.clinicalSessionId || 0)
    && (Number(sessionAppointmentId.value || bookingContext.value?.appointmentId || 0)
      || Number(sessionBillingEncounterId.value || bookingContext.value?.billingEncounterId || 0))
));
const needsActualProgressSession = computed(() => !signedNoteViewerId.value && !viewingChartNote.value && !chartNoteReadOnly.value
  && (isProgressAid.value || aidKind(selectedAid.value) === 'crisis') && !hasActualSessionContext.value);
// Chart treatment-plan requirements apply only when this note is linked to a client.
const requiresProgressPlan = computed(() => !!effectiveClientId.value && isProgressAid.value &&
  clinicalServiceRequirements({ serviceCode: actualServiceCode.value, assessmentKind: assessmentKind.value }).requireExistingGoals);
const acknowledgePlanException = ref(false);
const canAcknowledgePlanException = computed(() => requiresProgressPlan.value
  && !loadingClientPlan.value && !clientPlanError.value && !progressPlanIsCurrent.value
  && ['treatment_plan_required', 'treatment_plan_expired'].includes(encounterPlanEligibility.value.code)
  && treatmentPlanRenewalPolicy.value.requireApprovedPlanForNotes === false);
const usingPendingTreatmentPlan = computed(() => canAcknowledgePlanException.value && acknowledgePlanException.value
  && Number(pendingPlanChoice.value?.id) > 0
  && Number(notePlanOverride.value?.id) === Number(pendingPlanChoice.value.id)
  && Number(requestedNotePlanId.value) === Number(pendingPlanChoice.value.id));
const planExceptionAccepted = computed(() => canAcknowledgePlanException.value && acknowledgePlanException.value
  && (notePlanOverride.value?.status !== 'draft' || usingPendingTreatmentPlan.value));
const planWithoutGoals = computed(() => planExceptionAccepted.value && !usingPendingTreatmentPlan.value);
const progressPlanBlocksWriting = computed(() => requiresProgressPlan.value
  && (loadingClientPlan.value || (!progressPlanIsCurrent.value && !planExceptionAccepted.value)));
const usesFreeformCsPathway = computed(() => aidUsesFreeformCsPathway(selectedAid.value));
const pathwayStandardLabel = computed(() =>
  usesFreeformCsPathway.value ? 'Freeform' : 'SOAP / freeform'
);


const showCsNoteBuildPathway = computed(() => {
  // Smart Notes is enabled for supported clinical note types in every agency.
  if (usesFreeformCsPathway.value) return true;
  return isProgressAid.value;
});

const useCsNoteBuildPathway = computed(
  () => showCsNoteBuildPathway.value && notePathway.value === 'csNoteBuild'
);

const csIsTelehealth = computed(() => {
  const loc = String(sessionLocationLabel.value || '').toLowerCase();
  return /tele|video|virtual/.test(loc);
});

function toggleManualIntervention(name, checked) {
  const current = String(sectionOverrides.Interventions || '').replace('Write this section…', '').split(',').map((v) => v.trim()).filter(Boolean);
  sectionOverrides.Interventions = (checked ? [...new Set([...current, name])] : current.filter((v) => v !== name)).join(', ');
}

const csProposedInterventions = computed(() => {
  const fromGoals = [];
  for (const g of activeTreatmentGoals.value || []) {
    for (const o of g.objectives || []) {
      const listed = Array.isArray(o.interventions) ? o.interventions : [];
      for (const name of listed) {
        const t = String(name || '').trim();
        if (t) fromGoals.push(t);
      }
    }
  }
  return [...new Set(fromGoals)];
});

const csGenerateReason = computed(() => {
  if (needsActualProgressSession.value) return 'Choose a session from the client’s to-do list.';
  if (narrivaServicePending.value) return 'Save the selected service in Encounter details.';
  if (appointmentAlertBlocked.value) return 'Review the appointment alert before continuing.';
  if (narrivaMappingsLoaded.value && actualServiceCode.value && !isClientChartAid.value && !mappedNarrivaTool.value) return 'Choose a mapped note tool for this service.';
  if (!canUseTool.value) return 'Your profile needs access to this writing tool.';
  if (generating.value) return 'Generating…';
  if (noteAidAgencyNeedsChoice.value && !noteAidAgencyId.value) return 'Choose the agency for this note.';
  const { firstMissing } = csNoteBuildCompletionCount(csNoteBuildState.value, {
    isTelehealth: csIsTelehealth.value,
    objectivesComplete: !showObjectiveRatings.value || !planObjectiveReview(activeTreatmentGoals.value, sessionObjectiveRatings.value).missing.length,
    skipMse: skipMentalStatusExam.value,
    clientPresent: sessionClientPresent.value !== false
  });
  return firstMissing || '';
});
const csGenerateDisabled = computed(() => Boolean(csGenerateReason.value));

const activeWorkQueueItemId = ref(null);
const activeWorkQueueItem = computed(
  () => (workQueueItems.value || []).find((i) => i.id === activeWorkQueueItemId.value) || null
);
const showSessionContextStrip = computed(() =>
  !!(
    sessionOfficeEventId.value
    || bookingContext.value?.officeEventId
    || activeWorkQueueItem.value?.officeEventId
  )
);
/** Times / place of service only when linked to a scheduled event or clinical/billing session. */
const hasScheduledSessionContext = computed(() =>
  !!(
    showSessionContextStrip.value
    || bookingContext.value?.clinicalSessionId
    || sessionClinicalSessionId.value
    || canApproveToClinicalRecord.value
  )
);
const appointmentAlertBlocked = ref(false);
const noteWizardStep = ref(1);
const canContinueToWriteStep = computed(() => {
  if (needsActualProgressSession.value) return false;
  if (appointmentAlertBlocked.value) return false;
  const basics = !!(String(dateOfService.value || '').trim() && (effectiveClientId.value || String(initials.value || '').trim()));
  if (!basics) return false;
  return !progressPlanBlocksWriting.value || canAcknowledgePlanException.value;
});

/** After choosing a note tool, require client or initials before writing. */
const needsClientAttachStep = computed(() => {
  if (showAidPicker.value) return false;
  if (draftId.value && needsActualProgressSession.value) return false;
  if (signedNoteViewerId.value || viewingChartNote.value) return false;
  if (isSessionlessAid.value) return false;
  if (!String(selectedAidId.value || '').trim() && !draftId.value) return false;
  if (effectiveClientId.value) return false;
  if (String(initials.value || '').trim()) return false;
  return true;
});

function dismissClientAttachStep() {
  if (!canContinueToWriteStep.value) return;
  noteWizardStep.value = 2;
  scheduleAutosave(200);
}

function goToWriteStep() {
  if (!canContinueToWriteStep.value) return;
  if (effectiveClientId.value) void loadClientTreatmentPlan(effectiveClientId.value);
  noteWizardStep.value = 2;
}
const sessionClientPresent=computed(()=>clinicalClientPresent({sessionContext:{participants:sessionParticipants.value}}));
const skipMentalStatusExam = computed(() =>
  sessionClientPresent.value===false || aidSkipsMentalStatusExam(selectedAid.value, actualServiceCode.value)
);
/** Diagnose-capable credential tiers (intern_plus+) may attach full chart diagnoses on H0031. */
const chartDiagnosisMode = computed(() =>
  aidDiagnosisMode(selectedAid.value, { credentialTier: derivedTier.value })
);
const clinicalContextDiagnosisMode = computed(() => sessionDiagnosisEntryMode(chartDiagnosisMode.value, derivedTier.value));
const displayedBillingAddons = computed(() => {
  const list = (billingAddons.value || [])
    .filter((a) => a.code !== '90785' || includeInteractiveComplexity.value)
    .map((a) => ({ ...a, pending: false }));
  const primary = String(actualServiceCode.value || '').toUpperCase();
  if (primary === '90839' && !list.some((a) => String(a.code || '').toUpperCase() === '90840')) {
    list.push({ code: '90840', units: 0, pending: true });
  }
  return list;
});
const mseSkipLabel = computed(() => {
  const code = String(actualServiceCode.value || selectedAid.value?.serviceCode || '').toUpperCase();
  if (code === 'H0004') return 'Mental status exam is not used for H0004.';
  if (code === 'H0031') return 'Mental status exam is not used for H0031.';
  if (code === 'H0023') return 'Mental status exam is not used for H0023 outreach.';
  return 'Mental status exam skipped for this service.';
});
const progressDiagnosisChange=ref(null);
const savedProgressDiagnoses=ref(null);
const encounterDiagnosisContext=ref(null), diagnosisSetSource=ref(null);
function chooseEncounterDiagnoses(useNewer) {
  const context=encounterDiagnosisContext.value;
  if (!context || progressDiagnosisChange.value) return;
  chartDiagnoses.value=useNewer ? context.newer : context.earlier.diagnoses;
  diagnosisSetSource.value=useNewer ? context.source : {kind:'chart',setId:context.earlier.id,documentedAt:context.earlier.effectiveDate};
  savedProgressDiagnoses.value=chartDiagnoses.value;
  progressEventMonths.value={};
  diagnosesConfirmed.value=false;
  scheduleAutosave(600);
}
function stageProgressDiagnoses(change) {
  progressDiagnosisChange.value=change; chartDiagnoses.value=change.rows;
  savedProgressDiagnoses.value=change.rows; progressEventMonths.value={};
  diagnosisChartDirty.value=false; diagnosesConfirmed.value=false;
  chartDiagnosticJustification.value=change.rows[0]?.justification || '';
  scheduleAutosave(600);
}
const progressEventMonths = ref({});
watch([effectiveClientId, chartAgencyIdForSave, sessionClinicalSessionId, sessionOfficeEventId], () => {
  progressEventMonths.value = {}; savedProgressDiagnoses.value=null; progressDiagnosisChange.value=null; encounterDiagnosisContext.value=null; diagnosisSetSource.value=null;
}, { flush: 'sync' });
const structuredChartDiagnoses = computed(() => {
  const list = isIntakeOutput.value && (intakeDiagnosisSelectionReviewed.value || intakeDiagnosisRecommendations.value.length)
    ? intakeDiagnosisRecommendations.value
    : (isProgressAid.value && progressDiagnosisChange.value ? progressDiagnosisChange.value.rows : chartDiagnoses.value).map(row => {
      const code = row.icd10_code || row.icd10Code || row.code;
      return Object.hasOwn(progressEventMonths.value, code)
        ? { ...row, stressorEventMonth: progressEventMonths.value[code] } : row;
    });
  const mode = chartDiagnosisMode.value;
  if (mode === 'none') return [];
  if (mode === 'zr_only') {
    return list.filter((d) => isSocialDeterminantCode(d?.icd10_code || d?.code || d?.icd10Code) || chartDiagnoses.value.some(existing=>existing.id && existing.id===d.id));
  }
  return list;
});
const canRecordProgressEventMonth = computed(() => isProgressAid.value && !!effectiveClientId.value
  && !chartNoteReadOnly.value && !signedNoteViewerId.value);
const intakeUnknownAcknowledged = ref(false);
const intakeUnknownCodes = computed(() => isIntakeOutput.value ? unknownIntakeEventCodes(structuredChartDiagnoses.value) : []);
const unresolvedEventMonths = computed(() => diagnosesMissingEventMonth(structuredChartDiagnoses.value,dateOfService.value)
  .filter(row => !(isIntakeOutput.value && intakeUnknownAcknowledged.value && !diagnosisEventMonth(row))));
const missingDiagnosisEventMonth = computed(() => (isIntakeOutput.value || canRecordProgressEventMonth.value)
  && unresolvedEventMonths.value.length > 0);
function updateNoteDiagnosisFields(rows) {
  if (isIntakeOutput.value) return updateIntakeDiagnoses(rows);
  if (!canRecordProgressEventMonth.value) return;
  progressEventMonths.value = Object.fromEntries(rows.filter(row => row.stressorEventMonth !== undefined)
    .map(row => [row.icd10_code || row.icd10Code || row.code, row.stressorEventMonth]));
  scheduleAutosave(600);
  if (!missingDiagnosisEventMonth.value && /precipitating event/i.test(approvalError.value)) approvalError.value = '';
}
async function focusDiagnosisEventMonth() {
  await nextTick();
  const field = naMainEl.value?.querySelector('.diagnosis-timing input[aria-invalid="true"]');
  if (!field) return scrollToDiagnosisSection();
  field.scrollIntoView?.({ block: 'center' });
  field.focus({ preventScroll: true });
}
/** Chart MSE/risk only when a client is linked — never for sessionless tools or orphan drafts. */
const isSessionlessAid = computed(() => !!selectedAid.value?.sessionless || !!selectedAid.value?.standaloneModal);
const showStructuredChartPanel = computed(() => {
  if (isSessionlessAid.value) return false;
  // H0023 outreach: no chart MSE/dx strip (Colorado freeform note only).
  if (chartDiagnosisMode.value === 'none' && skipMentalStatusExam.value && !narrivaRiskIncluded.value && !narrivaRiskRequired.value) return false;
  return !!effectiveClientId.value;
});
const mseRiskComplete = computed(() => {
  if (skipMentalStatusExam.value || !showStructuredChartPanel.value) return true;
  const mse = chartMentalStatus.value || {};
  const risk = chartRiskAssessment.value || {};
  return isMentalStatusExamComplete(mse, MSE_DOMAINS) && (!(narrivaRiskIncluded.value || narrivaRiskRequired.value) || (isRiskAssessmentComplete(risk) && narrivaRiskCompleted.value));
});
const familyAttendeesRequired = computed(() => {
  const code = String(actualServiceCode.value || '').toUpperCase();
  if (code !== '90846' && code !== '90847') return false;
  return sessionParticipants.value !== 'Client Only';
});
const quickSessionServiceCodeChoices = computed(() => {
  const aid = selectedAid.value;
  if (!aid) return [];
  if (aid.codeGroupId) {
    const g = NOTE_TYPE_GROUPS.find((x) => x.id === aid.codeGroupId);
    return Array.isArray(g?.codes) ? [...g.codes] : [];
  }
  const code = String(aid.serviceCode || '').trim().toUpperCase();
  return code ? [code] : [];
});
const quickSessionServiceCodeValue = computed(() => {
  const code = String(actualServiceCode.value || '').toUpperCase();
  if (code === '90834' && Number(billingPrimaryUnits.value) >= 2) return EXTENDED_ENCOUNTER_CODE;
  return code;
});
const sessionPayerLabel = ref('');
function onQuickSessionServiceCode(code, minutes = null) {
  const raw = String(code || '').trim().toUpperCase();
  if (!raw) return;
  const extended = isExtendedEncounterCode(raw);
  const next = normalizePsychotherapyServiceCode(raw);
  selectedServiceCode.value = next;
  otherServiceCode.value = '';
  applyParticipantsDefaultForServiceCode(next);
  // Autoselect matching Note Workspace when the clinician changes the service code.
  let hit = findNoteAidByToolOrCode({ serviceCode: next === '90834' && extended ? '90837' : next });
  if (hit?.aid && !aidIsEligible(hit.aid)) {
    hit = ['90832', '90834', '90837', EXTENDED_ENCOUNTER_CODE].includes(raw)
      ? findNoteAidById('psychotherapy')
      : null;
  }
  if (hit?.aid && aidIsEligible(hit.aid) && hit.aid.id !== selectedAidId.value) {
    selectedAidId.value = hit.aid.id;
    selectedNoteCategory.value = hit.category?.id || selectedNoteCategory.value;
    if (hit.aid.autoSelect) autoSelectCode.value = false;
  }
  if (lastGeneratedServiceCode.value && lastGeneratedServiceCode.value !== next) {
    serviceCodeChangedAfterGenerate.value = true;
  }
  // Code → duration → end time (always, so claim units stay aligned).
  sessionDurationMinutes.value = minutes ?? defaultDurationMinutesForServiceCode(extended ? EXTENDED_ENCOUNTER_CODE : next);
  if (extended) billingPrimaryUnits.value = 2;
  ensureSessionEndFromDuration();
  applyBillingRulesForCurrentSession({ announce: true });
  if (extended) {
    billingPrimaryUnits.value = 2;
    sessionCodeSwitchBanner.value =
      'EXTENDED ENCOUNTER selected — default 75 minutes; claim bills 90834 × 2.';
  }
}
const sessionClinicianLabel = computed(() => {
  const u = authStore.user || {};
  const name = [u.first_name || u.firstName, u.last_name || u.lastName].filter(Boolean).join(' ').trim()
    || String(u.full_name || u.name || '').trim();
  const cred = u.credentials || u.license_type || u.credential || u.credential_letters || '';
  if (name && cred) return `${name}, ${cred}`;
  return name || 'Clinician';
});
const sessionPatientLabel = computed(
  () =>
    selectedClient.value?.full_name
    || activeWorkQueueItem.value?.clientName
    || initials.value
    || 'Patient'
);
const sessionDateTimeLabel = computed(() => {
  const start = sessionScheduledStart.value || activeWorkQueueItem.value?.scheduledStart;
  const end = sessionScheduledEnd.value || activeWorkQueueItem.value?.scheduledEnd;
  if (!start) return dateOfService.value || '';
  try {
    const s = new Date(start);
    const e = end ? new Date(end) : null;
    const datePart = s.toLocaleDateString([], { timeZone: sessionSourceTimezone.value || undefined });
    const timePart = e
      ? `${s.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: sessionSourceTimezone.value || undefined })}–${e.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: sessionSourceTimezone.value || undefined })}`
      : s.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: sessionSourceTimezone.value || undefined });
    return `${datePart} · ${timePart}${sessionSourceTimezone.value ? ` (${sessionSourceTimezone.value})` : ''}`;
  } catch {
    return String(start);
  }
});
const sessionParticipantsHint = computed(() => {
  if (sessionParticipants.value !== 'Client Only') return false;
  const panelBlob = (displayPanels.value || []).map((p) => panelText(p)).join('\n').trim();
  const blob = panelBlob
    ? [panelBlob, revisionInstruction.value].filter(Boolean).join('\n')
    : [inputText.value, revisionInstruction.value].filter(Boolean).join('\n');
  return participantsLikelyIncludeOthers(blob);
});
const sessionParticipantsFlag = computed(
  () => sessionParticipants.value === 'Client Only' && (
    participantsExplicitlyIncludeOthers((displayPanels.value || []).map(panel => panelText(panel)).join('\n').trim() || inputText.value)
    || (sessionParticipantsHint.value && !participantsPresenceDismissed.value))
);
const showProgressPlanFields = computed(() => {
  if (isReviewOnlyAid.value || isTreatmentSummaryAid.value || isClientChartAid.value || !clinicalServiceRequirements({serviceCode:actualServiceCode.value,assessmentKind:assessmentKind.value}).requireExistingGoals) return false;
  const kind = aidKind(selectedAid.value);
  return kind === 'progress' || (!selectedAid.value && !!outputObj.value);
});

const diagnosisSigningIssues = ref([]);
const diagnosisCheckBusy = ref(false);
const diagnosisCheckError = ref('');
let diagnosisCheckSequence = 0, diagnosisCheckTimer = null;
const diagnosisCheckKey = computed(() => JSON.stringify([
  effectiveClientId.value, chartAgencyIdForSave.value, actualServiceCode.value, dateOfService.value,
  structuredChartDiagnoses.value, chartDiagnosticJustification.value
]));
async function checkSigningDiagnoses() {
  const sequence = ++diagnosisCheckSequence, key = diagnosisCheckKey.value;
  diagnosisCheckError.value = '';
  if (!effectiveClientId.value || !actualServiceCode.value || !displayPanels.value.length || isClientChartAid.value || isReviewOnlyAid.value || isTreatmentSummaryAid.value || chartDiagnosisMode.value === 'none') {
    diagnosisSigningIssues.value = []; diagnosisCheckBusy.value = false; return;
  }
  diagnosisCheckBusy.value = true;
  try {
    const {data} = await api.post('/medical-billing/diagnoses/check-note', {
      agencyId: Number(chartAgencyIdForSave.value || noteAidAgencyId.value || currentAgencyId.value), clientId: Number(effectiveClientId.value),
      serviceCode: actualServiceCode.value, dateOfService: dateOfService.value,
      diagnoses: structuredChartDiagnoses.value.map((row,index) => ({...row, justification:row.justification || (index===0 ? recordDiagnosticJustification() : '')}))
    }, {skipGlobalLoading:true});
    if (sequence !== diagnosisCheckSequence || key !== diagnosisCheckKey.value) return;
    if (typeof data?.ready !== 'boolean') throw new Error('Diagnosis checks could not be completed.');
    diagnosisSigningIssues.value = data.issues || (data.blockers || []).map(message => ({message,section:'Diagnoses'}));
  } catch(error) {
    if (sequence === diagnosisCheckSequence) diagnosisCheckError.value = 'Diagnosis checks could not be completed. Retry the check before signing; your draft is preserved.';
  } finally { if (sequence === diagnosisCheckSequence) diagnosisCheckBusy.value = false; }
}


const noteSigningIssues = computed(() => {
  const issues=[];
  const add=(code,message,section,field,extra={})=>issues.push({code,message,section,field,...extra});
  if (draftSaveConflict.value) add('draft_conflict', draftSaveConflict.value, 'Encounter details');
  if (progressPlanBlocksWriting.value) add('plan',canAcknowledgePlanException.value ? 'Acknowledge the treatment plan status, or review the eligible plan, before signing.' : encounterPlanBlockMessage.value,'Encounter details','planStatus');
  if (presentingProblemDirty.value) add('problem_unsaved','Save or cancel the presenting problem changes.','Presenting problem');
  if (diagnosisChartDirty.value) add('diagnoses_unsaved','Save or cancel the diagnosis changes to the client file.','Diagnoses');
  if (medicationChartDirty.value) add('medications_unsaved','Save or cancel the medication changes.','Medications');
  if (assessmentContext.value?.requiresDiagnosisConfirmation && !diagnosesConfirmed.value) add('diagnoses_confirmation','Confirm that you reviewed the diagnoses and clinical justifications carried from the client file.','Diagnoses','diagnosesConfirmation');
  if(actualServiceCode.value==='H0031' && assessmentKind.value!==(assessmentContext.value?.automaticKind || 'initial') && !assessmentKindConfirmed.value) add('assessment_kind','Confirm the selected assessment type matches the service performed.','Encounter details','assessmentKind');
  if (needsActualProgressSession.value) add('actual_session','Link the actual appointment to this draft before signing.','Encounter details','appointment');
  if (narrivaServicePending.value) add('service_pending','Save the selected service in Encounter details before signing.','Encounter details','service');
  if (durationCodeMismatch.value) add('duration','Review the duration and service code; they do not match.','Encounter details','duration');
  if (audioOnlyNote.value && !audioOnlyReason.value.trim()) add('audio_reason','Enter why the session used audio only.','Encounter details','audioOnlyReason');
  if (skipAiAid.value && (outputObj.value?.meta?.manualSections || Object.keys(manualSectionDefaults.value).length) && !mergedSectionEntries.value.some(([,text]) => String(text || '').trim() && !/^Write this section/i.test(text))) add('manual_content','Write the note content in the manual sections before signing.',noteSectionNavigationLabel(displayPanels.value[0]?.title) || displayPanels.value[0]?.title || 'Encounter details');
  if (isIntakeOutput.value) intakeDiagnosisRecommendations.value.forEach((row,index)=>{
    if(!String(row.justification || '').trim()) add('intake_justification',`${row.icd10_code || row.code || `Diagnosis ${index+1}`}: add the clinical justification.`,'Diagnoses','justification',{icd10Code:row.icd10_code || row.code,diagnosisIndex:index});
  });
  if (missingDiagnosisEventMonth.value) unresolvedEventMonths.value.forEach(row=>add('event_month',`${row.icd10_code || row.code}: enter the precipitating event month and year.`,'Diagnoses','stressorEventMonth',{icd10Code:row.icd10_code || row.code}));
  if (!isClientChartAid.value && !isReviewOnlyAid.value && !isTreatmentSummaryAid.value && actualServiceCode.value) {
    issues.push(...clinicalLocationIssues({ ...sessionLocationModel.value, clientPresent: sessionClientPresent.value }));
  }
  if (applyingIntakeDiagnoses.value) add('diagnoses_saving','Wait for the diagnoses to finish saving.','Diagnoses');
  if (narrivaComplianceRequired.value && !isClientChartAid.value && !isReviewOnlyAid.value && !narrivaConsentConfirmed.value) add('consent','Confirm consent to participate and privacy for this session.','Consent to participate');
  if (sessionClientPresent.value!==false && (narrivaRiskIncluded.value || narrivaRiskRequired.value)) {
    if (!isRiskAssessmentComplete(chartRiskAssessment.value)) {
      const missing=RISK_DOMAIN_KEYS.filter(key=>!isDomainCellComplete(chartRiskAssessment.value?.items?.[key]));
      add('risk_fields',`Complete the risk assessment${missing.length ? ': '+missing.join(', ') : '.'}`,'Risk assessment',null,{riskDomain:missing[0]});
    }
    if (!narrivaRiskCompleted.value) add('risk_confirmation','Check “I completed and reviewed the risk assessment” after completing the assessment.','Risk assessment','riskConfirmation');
  }
  if (interactiveComplexityPromptOpen.value || addingInteractiveComplexity.value) add('complexity','Complete the interactive complexity justification or cancel the add-on.','Interventions','interactiveComplexity');
  if (isTerminationAid.value) {
    if (!terminationReason.value) add('termination_reason','Select the reason for termination.','Reason for Termination','terminationReason');
    if (terminationReason.value==='other' && !terminationDetails.value.trim()) add('termination_details','Explain the selected “Other” reason for termination.','Reason for Termination','terminationDetails');
    if (!terminationRecommendation.value.trim()) add('termination_recommendation','Enter the recommendation for continuing care.','Plan','terminationRecommendation');
    for (const title of ['Treatment Modality and Interventions','Treatment Goals and Outcome']) {
      const text=String((title in sectionOverrides) ? sectionOverrides[title] : outputObj.value?.sections?.[title] || '').trim();
      if(!text || /^Write this section/i.test(text)) add('termination_section_'+title,`Complete ${title}.`,noteSectionNavigationLabel(title) || title);
    }
  } else if (!isClientChartAid.value) {
    if (noteTreatmentRecommendation.value==='terminate' && !terminationNextStep.value) add('termination_next','Choose when to complete the termination note.','Plan','terminationNextStep');
    if (sessionParticipantsFlag.value) add('participants','The note says another person attended. Correct Participants or the narrative before signing.','Encounter details','participants');
    if (familyAttendeesRequired.value && !String(sessionParticipantsDetail.value || '').trim()) add('attendees','Enter the names or roles of the other participants.','Encounter details','attendees');
    if (!skipMentalStatusExam.value && showStructuredChartPanel.value && !isMentalStatusExamComplete(chartMentalStatus.value,MSE_DOMAINS)) {
      const missing=MSE_DOMAINS.filter(key=>!isDomainCellComplete(chartMentalStatus.value?.domains?.[key]));
      add('mse','Complete the mental status exam: '+missing.join(', ')+'.','Mental status',null,{mseDomain:missing[0]});
    }
  }
  issues.push(...diagnosisSigningIssues.value);
  if(diagnosisCheckError.value) add('diagnosis_check',diagnosisCheckError.value,'Diagnoses','retryDiagnosisCheck');
  if(diagnosisCheckBusy.value) add('diagnosis_check_busy','Checking diagnosis codes, coverage and provider restrictions…','Diagnoses');
  return issues;
});
const canConfirmAndSign = computed(() => noteSigningIssues.value.length===0);

async function goToSigningIssue(issue) {
  if(issue.field==='retryDiagnosisCheck') { await checkSigningDiagnoses(); return; }
  showAidPicker.value=false;
  await nextTick();
  const root=naMainEl.value;
  if(!root) return;
  let target;
  if(issue.field) target=[...root.querySelectorAll('[data-note-field]')].find(el=>el.dataset.noteField===issue.field);
  if(issue.icd10Code) {
    const rows=[...root.querySelectorAll('[data-diagnosis-code]')].filter(el=>el.dataset.diagnosisCode===issue.icd10Code);
    const row=rows.find(el=>el.closest('.clinical-context')) || rows[0];
    if(row && !['supervisorPermission','evidence','retryDiagnosisCheck'].includes(issue.field)) target=issue.field==='stressorEventMonth' ? rows.map(el=>el.querySelector('.diagnosis-timing input[aria-invalid="true"]')).find(Boolean) : issue.field==='justification' ? row.querySelector('textarea') : row;
  }
  if(issue.mseDomain) target=[...root.querySelectorAll('[data-mse-domain]')].find(el=>el.dataset.mseDomain===issue.mseDomain);
  if(issue.riskDomain) target=[...root.querySelectorAll('[data-risk-domain]')].find(el=>el.dataset.riskDomain===issue.riskDomain);
  target ||= [...root.querySelectorAll('[data-note-section]')].find(el=>el.dataset.noteSection===issue.section);
  if(!target) return;
  for(let el=target;el && el!==root;el=el.parentElement) if(el.tagName==='DETAILS') el.open=true;
  if(issue.field==='evidence' || issue.field==='supervisorPermission') target.querySelectorAll('details').forEach(el=>{el.open=true;});
  root.querySelectorAll('[data-signing-attention]').forEach(el=>el.removeAttribute('data-signing-attention'));
  target.setAttribute('data-signing-attention','true');
  target.scrollIntoView?.({block:'center'});
  const control=target.matches('input,textarea,select,button,summary') ? target : target.querySelector('input:not(:disabled),textarea:not(:disabled),select:not(:disabled),button:not(:disabled),summary');
  const focus=control || target;
  if(!control) focus.setAttribute('tabindex','-1');
  focus.focus?.({preventScroll:true});
}

const clinicalCosignSupervisorLabel = computed(() => {
  const s = clinicalCosignSupervisor.value;
  if (!s) return '';
  const name = [s.supervisor_first_name || s.first_name, s.supervisor_last_name || s.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || s.supervisor_email || s.email || 'assigned supervisor';
});

const showSupervisorCosignNotice = computed(() => {
  if (!clinicalCosignSupervisor.value) return false;
  if (isReviewOnlyAid.value || isClientChartAid.value) return false;
  return canApproveToClinicalRecord.value && !chartNoteReadOnly.value;
});
const attestAccurateAndComplete = ref(false);
const attestMedicallyNecessary = ref(false);
const requiresAiReviewAttestation = computed(() => {
  if (skipAiAid.value) return false;
  if (outputObj.value?.meta?.manualSections) return false;
  return !!aiContentGenerated.value || !!outputObj.value?.meta?.aiGenerated || !!outputObj.value?.meta?.model;
});
const bothAttestationsChecked = computed(() => {
  if (!attestAccurateAndComplete.value || !attestMedicallyNecessary.value) return false;
  if (requiresAiReviewAttestation.value && !attestAiContentReviewed.value) return false;
  return true;
});
const markBothAttestationsLabel = computed(() => {
  if (isReviewOnlyAid.value) {
    return 'Mark as accurate and complete and confirm content review';
  }
  if (isTreatmentSummaryAid.value) {
    return 'Mark as accurate and complete and confirm this Treatment Summary';
  }
  return 'Mark as accurate and complete and declare this service medically necessary';
});
function markBothAttestations() {
  attestAccurateAndComplete.value = true;
  attestMedicallyNecessary.value = true;
  if (requiresAiReviewAttestation.value) attestAiContentReviewed.value = true;
  approvalError.value = '';
}
const canSubmitSignature = computed(
  () => canConfirmAndSign.value
    && attestAccurateAndComplete.value
    && attestMedicallyNecessary.value
    && (!requiresAiReviewAttestation.value || !!attestAiContentReviewed.value)
);
const naMainEl = ref(null);
const postSignatureNotice = ref(null);
watch(showTreatmentPlanWorkspace, async open => {
  if (!open) return;
  await nextTick();
  naMainEl.value?.scrollTo?.({ top: 0 });
});
const showGeneratedNotePanel = computed(() => !signedNoteViewerId.value && !!displayPanels.value.length
  && (skipAiAid.value || !narrivaPreGenerationRequired.value || aiContentGenerated.value || !!outputObj.value?.meta?.model));
const noteAssessmentStart = ref(null);
const mseFirstHelper = ref(false);
const mseHelperPreferenceKey = () => `note-workspace:mse-first-dismissed:${authStore.user?.id || 'local'}`;
function dismissMseFirstHelper() {
  mseFirstHelper.value = false;
  try { window.localStorage.setItem(mseHelperPreferenceKey(), '1'); } catch { /* Current page dismissal still applies. */ }
}
async function focusGeneratedAssessment() {
  try { mseFirstHelper.value = window.localStorage.getItem(mseHelperPreferenceKey()) !== '1'; }
  catch { mseFirstHelper.value = true; }
  await nextTick();
  noteAssessmentStart.value?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  noteAssessmentStart.value?.focus({ preventScroll: true });
}
const naGeneratedOutputEl = ref(null);
const generatedOutputFresh = ref(false);
let generatedOutputFreshTimer = null;

watch(() => [currentAgencyId.value, effectiveClientId.value], ([agency, client]) => {
  const notice = postSignatureNotice.value;
  if (notice && ((agency && notice.agencyId && Number(agency) !== Number(notice.agencyId)) ||
    (client && notice.clientId && Number(client) !== Number(notice.clientId)))) postSignatureNotice.value = null;
});

async function scrollNoteMainToTop() {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const main = naMainEl.value;
  if (main && typeof main.scrollTo === 'function') {
    main.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function scrollGeneratedOutputIntoView() {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  generatedOutputFresh.value = true;
  if (generatedOutputFreshTimer) window.clearTimeout(generatedOutputFreshTimer);
  generatedOutputFreshTimer = window.setTimeout(() => {
    generatedOutputFresh.value = false;
    generatedOutputFreshTimer = null;
  }, 1800);
  const el = naGeneratedOutputEl.value;
  if (el && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function scrollToTypeSpeakPanel() {
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const root = naMainEl.value;
  const el = root?.querySelector?.('.na-input-panel')
    || document.querySelector('.na-write-main .na-input-panel');
  if (el && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
const needsSessionPicker = computed(() => {
  if (!isProgressAid.value) return false;
  if (!showProgressSessionPicker.value) return false;
  if (draftId.value) return false;
  if (activeWorkQueueItemId.value) return false;
  if (bookingContext.value?.clinicalSessionId || bookingContext.value?.officeEventId) return false;
  if (sessionOfficeEventId.value) return false;
  if (progressEntryMode.value === 'unlinked') return false;
  return true;
});

/** Client can be cleared only when the note is not tied to a booked session. */
const isNoteSessionLocked = computed(() => {
  if (sessionOfficeEventId.value || sessionClinicalSessionId.value) return true;
  if (bookingContext.value?.officeEventId || bookingContext.value?.clinicalSessionId) return true;
  const draftRow = (recentDrafts.value || []).find((d) => String(d.id) === String(draftId.value));
  if (draftRow?.office_event_id || draftRow?.clinical_session_id) return true;
  return false;
});

const canEditNoteSubject = computed(() => !isNoteSessionLocked.value);

// A writing-aid draft without a client/encounter remains available outside the
// EHR workflow. A mode toggle must never exempt an already linked chart note.
const narrivaComplianceRequired = computed(() => !!(
  effectiveClientId.value || isNoteSessionLocked.value || activeWorkQueueItem.value?.clientId
  || (recentDrafts.value || []).find(d => String(d.id) === String(draftId.value))?.client_id
));

const canClearLinkedClient = computed(() => canEditNoteSubject.value);

const noteSubjectLabel = computed(() => {
  if (selectedClient.value) return clientDisplayName(selectedClient.value);
  return String(initials.value || '').trim() || '—';
});

function resolveDraftClientIdForSave() {
  if (isNoteSessionLocked.value) {
    return Number(selectedClientId.value || bookingContext.value?.clientId || 0) || null;
  }
  return Number(selectedClientId.value || 0) || null;
}

/**
 * Trust the stored chart client. Compact codes like COLPRA do not match
 * display initials ("C. P."); treating that as an orphan unlinked the
 * client and autosaved the unlink onto the draft.
 */
function resolveDraftClientIdOnLoad(d) {
  return Number(d?.client_id || d?.clientId || 0) || null;
}

function syncRouteNoteClient(clientId, sessionContext = null) {
  const nextQuery = { ...route.query };
  const cid = Number(clientId || 0);
  if (cid) {
    nextQuery.clientId = String(cid);
    delete nextQuery.client_id;
  } else {
    delete nextQuery.clientId;
    delete nextQuery.client_id;
  }
  if (sessionContext) {
    for (const key of ['clinicalSessionId', 'clinical_session_id', 'officeEventId', 'office_event_id', 'appointmentId', 'billingEncounterId', 'sourceTimezone', 'scheduledStart', 'scheduledEnd', 'noteId', 'clinicalNoteId', 'clinical_note_id', 'draftId', 'draft_id']) delete nextQuery[key];
    if (sessionContext.clinicalSessionId) nextQuery.clinicalSessionId = String(sessionContext.clinicalSessionId);
    if (sessionContext.officeEventId) nextQuery.officeEventId = String(sessionContext.officeEventId);
    if (sessionContext.appointmentId) nextQuery.appointmentId = String(sessionContext.appointmentId);
    if (sessionContext.billingEncounterId) nextQuery.billingEncounterId = String(sessionContext.billingEncounterId);
    if (sessionContext.draftId) nextQuery.draftId = String(sessionContext.draftId);
  }
  router.replace({ query: nextQuery }).catch(() => {});
}
const inputText = ref('');
const includeInteractiveComplexity = ref(false);
const interactiveComplexityPromptOpen = ref(false);
const interactiveComplexityReason = ref('');
const interactiveComplexityError = ref('');
const addingInteractiveComplexity = ref(false);
function onInteractiveComplexityChange() {
  applyBillingRulesForCurrentSession({ announce: true });
  interactiveComplexityPromptOpen.value = !narrivaPreGenerationRequired.value && !!includeInteractiveComplexity.value && !!outputObj.value;
  interactiveComplexityError.value = '';
  if (interactiveComplexityPromptOpen.value) nextTick(() => {
    const field = document.getElementById('na-ic-reason');
    field?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    field?.focus();
  });
}
function cancelInteractiveComplexity() {
  includeInteractiveComplexity.value = false;
  interactiveComplexityPromptOpen.value = false;
  applyBillingRulesForCurrentSession();
}
async function addInteractiveComplexitySentence() {
  if (addingInteractiveComplexity.value || !interactiveComplexityReason.value.trim()) return;
  const workspaceSeq = workQueueActivateSeq;
  const sourceOutput = outputObj.value;
  addingInteractiveComplexity.value = true;
  interactiveComplexityError.value = '';
  try {
    const res = await api.post('/clinical-notes/interactive-complexity', {
      agencyId: noteAidAgencyId.value || currentAgencyId.value,
      clientId: effectiveClientId.value || null,
      reason: interactiveComplexityReason.value
    }, { skipGlobalLoading: true });
    if (workspaceSeq !== workQueueActivateSeq || sourceOutput !== outputObj.value || !includeInteractiveComplexity.value) return;
    const objective = displayPanels.value.find((p) => /^(Objective|Objective Content|O - Objective)$/i.test(p.id));
    if (!objective) throw new Error('An Objective section is required before adding this justification.');
    const sentence = String(res.data?.sentence || '').trim();
    if (!sentence) throw new Error('No justification was returned. Please retry.');
    sectionOverrides[objective.id] = `${panelText(objective).trim()} ${sentence}`.trim();
    outputObj.value.meta = { ...(outputObj.value.meta || {}), includeInteractiveComplexity: true };
    aiContentGenerated.value = true;
    attestAiContentReviewed.value = false;
    attestAccurateAndComplete.value = false;
    interactiveComplexityPromptOpen.value = false;
    await autosave();
  } catch (e) {
    interactiveComplexityError.value = e.response?.data?.error?.message || e.message;
  } finally { addingInteractiveComplexity.value = false; }
}

const notePathway = ref('standard'); // Retained identifiers keep older drafts compatible.
const narrivaDefaultMode = ref('manual');
const defaultNarrivaFeatures = {writing:true,compliance:true,quickSign:true,recording:true};
const narrivaFeatures = ref({...defaultNarrivaFeatures});
const narrivaPreferenceSaving = ref(false), narrivaPreferenceError = ref('');
let narrivaModeTouched = false;
const narrivaConsentConfirmed = ref(false), narrivaModality = ref('');
const audioOnlyReason = ref('');
const audioOnlyReasonField = ref(null);
const audioOnlyReasonMissing = ref(false);
const audioOnlyNote = computed(() => !isClientChartAid.value && !isReviewOnlyAid.value
  && (narrivaModality.value || narrivaServiceSnapshot.value?.modality) === 'phone');
const narrivaClientLocationDescription = ref('');
const therapyNotesWriterPolicy = ref(null);
const therapyNotesWriterAvailable = computed(() => (
  canUseTool.value && therapyNotesWriterPolicy.value?.agencyId === currentAgencyId.value
));
const therapyNotesWriterOnly = computed(() => therapyNotesWriterAvailable.value && therapyNotesWriterPolicy.value?.writerOnly);
const therapyNotesWriterPath = computed(() => {
  if (props.demoPresentation || demoLinkedWorkspace.value || !therapyNotesWriterAvailable.value) return '';
  return therapyNotesQuickGeneratorPath(route.params.organizationSlug);
});
const individualSchedulingEnabled = ref(null);
const narrivaGeneratorMappings = ref({}), narrivaMappingsLoaded = ref(false), narrivaMappingError = ref('');
let narrivaMappingRequest = 0;
const mappedNarrivaTool = computed(() => resolveNarrivaToolForService({ serviceCode: actualServiceCode.value, underlyingServiceCode: narrivaUnderlyingCode.value,assessmentKind:assessmentKind.value, programId: selectedProgramId.value }, narrivaGeneratorMappings.value));
let narrivaEditVersion=0;
let pendingChartSignature=null;
const narrivaReviewPhase = ref('pre_generation');
const narrivaDraftApproval = ref(null);
const narrivaDraftApproved = computed(() => !!narrivaDraftApproval.value?.token && narrivaDraftApproval.value.token === narrivaReview.value?.draftApprovalToken);
const narrivaPreGenerationRequired = computed(() => noteWriterMode.value === 'narriva' && !isClientChartAid.value && !isReviewOnlyAid.value && aidKind(selectedAid.value) !== 'plan' && narrivaComplianceRequired.value && !!sessionClinicalSessionId.value);
const preparingNarrivaCheck = ref(false);
const narrivaChecksSubmitted = ref(false);
const narrivaCheckDisabled = computed(() => preparingNarrivaCheck.value || generating.value || narrivaReviewBusy.value || appointmentAlertBlocked.value || needsActualProgressSession.value || progressPlanBlocksWriting.value || !String(inputText.value || '').trim());
const narrivaPreflightReady = computed(() => narrivaReview.value?.phase === 'pre_generation' && ['passed', 'bypassed'].includes(narrivaReview.value?.status));
const narrivaInlineContext = computed(() => ({ clientId: effectiveClientId.value, clinicalSessionId: sessionClinicalSessionId.value, officeEventId: sessionOfficeEventId.value, agencyId: Number(noteAidAgencyId.value || currentAgencyId.value), credentialTier: derivedTier.value, diagnosisMode: clinicalContextDiagnosisMode.value, diagnoses: structuredChartDiagnoses.value, diagnosticJustification: chartDiagnosticJustification.value, presentingProblem: chartPresentingProblem.value, consentConfirmed: narrivaConsentConfirmed.value, participants: sessionParticipants.value, participantsDetail: sessionParticipantsDetail.value, dateOfService: dateOfService.value, startTime: sessionStartTimeLocal.value, endTime: sessionEndTimeLocal.value, durationMinutes: sessionDurationMinutes.value, serviceCode: actualServiceCode.value, location: sessionLocationModel.value, clientLocationDescription: narrivaClientLocationDescription.value }));
const sessionLocationEdited=ref(false);
watch(sessionClinicalSessionId,()=>{sessionLocationEdited.value=false;});
const sessionLocationModel=computed({get:()=>({locationLabel:sessionLocationLabel.value,...sessionLocationMetadata(),clientLocationDescription:narrivaClientLocationDescription.value,modality:sessionLocationMetadata().modality || narrivaModality.value}),set:value=>{
 sessionLocationEdited.value=true;
 narrivaClientLocationDescription.value=value.clientLocationDescription || '';
 const site=sessionLocationChoices.value.find(choice=>choice.value===value.locationSelection);
 const suffix=['02','10'].includes(value.placeOfService)?value.placeOfService==='10'?' — client at home':' — client elsewhere':'';
 const label=site?.value || (value.locationLabel==='Telehealth'?`${value.modality==='phone'?'Audio only':value.modality==='video'?'Telehealth (video)':'Telehealth'}${suffix}`:value.locationLabel);
 if(!label){sessionLocationLabel.value='';narrivaModality.value='';return;}
 const choice={...site,...value,value:label,label,name:value.locationLabel};
 sessionLocationChoices.value=[choice,...sessionLocationChoices.value.filter(item=>item.value!==label)];
 sessionLocationLabel.value=label;narrivaModality.value=value.modality;
}});
function inheritScheduledLocation(scheduled) {
  if (!scheduled || sessionLocationEdited.value || outputObj.value?.meta?.sessionContext?.locationCleared && !sessionLocationLabel.value) return;
  const saved = outputObj.value?.meta?.sessionContext;
  const remote = ['02', '10'].includes(String(scheduled.placeOfService));
  const incompleteTelehealth = remote && !saved?.placeOfService &&
    /^(?:telehealth|online|virtual|audio only)(?:$|[ (—-])/i.test(saved?.locationLabel || '');
  if (isDocumentedLocation(saved?.locationLabel) && !incompleteTelehealth) return;

  const site = sessionLocationChoices.value.find(choice =>
    (!scheduled.placeOfService || String(choice.placeOfService) === String(scheduled.placeOfService)) &&
    (scheduled.serviceLocationId && Number(choice.serviceLocationId) === Number(scheduled.serviceLocationId))
  );
  const bookedLabel = isDocumentedLocation(scheduled.locationLabel) ? scheduled.locationLabel : '';
  if (site && (!bookedLabel || [site.name, site.value, site.label].includes(bookedLabel))) sessionLocationLabel.value = site.value;
  else if ((!isDocumentedLocation(sessionLocationLabel.value) || remote || site) && bookedLabel) {
    const label = scheduled.locationLabel;
    const choice = sessionLocationChoices.value.find(item => item.value === label);
    sessionLocationChoices.value = [
      { ...choice, ...scheduled, value: label, label, name: label },
      ...sessionLocationChoices.value.filter(item => item.value !== label)
    ];
    sessionLocationLabel.value = label;
  }
  if (!narrivaModality.value && scheduled.modality) narrivaModality.value = scheduled.modality;
}

const narrivaAssessmentEvidence=ref([]),showNarrivaAssessmentEvidence=ref(false);
function openNarrivaAssessmentEvidence() {
  if (!effectiveClientId.value || signedNoteViewerId.value || chartNoteReadOnly.value || isClientChartAid.value) return;
  showNarrivaAssessmentEvidence.value = true;
  nextTick(() => document.getElementById('narriva-assessment-evidence')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }));
}
const narrivaUnderlyingServiceCode=ref('');
const narrivaUnderlyingCode=computed(()=>isProBonoFundingCode(actualServiceCode.value)?narrivaUnderlyingServiceCode.value:'');
const narrivaUnderlyingOptions=computed(()=>underlyingClinicalServiceOptions(Array.isArray(eligibleServiceCodes.value)?rawEligibleServiceCodes.value:[]));
const narrivaServiceSnapshot=ref(null),narrivaServiceLoading=ref(false),narrivaServiceSaving=ref(false),narrivaServiceError=ref(''),narrivaServiceReason=ref(''),narrivaPendingConfirmation=ref(null);let narrivaServiceRequest=0;
const narrivaExtendedUnitsReviewed = ref(false);
const narrivaNeedsExtendedReview = computed(() => (narrivaPendingConfirmation.value?.serviceCode || actualServiceCode.value) === '90834'
  && Number(sessionDurationMinutes.value) >= 75 && (!narrivaServiceSnapshot.value?.extendedUnitsReviewed
    || Number(narrivaServiceSnapshot.value.durationMinutes) !== Number(sessionDurationMinutes.value)));
const narrivaServicePending=computed(()=>!isClientChartAid.value && !!narrivaServiceSnapshot.value && (narrivaNeedsExtendedReview.value || !!narrivaServiceSnapshot.value.pendingServiceChange || !!narrivaPendingConfirmation.value || !!actualServiceCode.value && String(actualServiceCode.value).toUpperCase()!==String(narrivaServiceSnapshot.value.serviceCode || '').toUpperCase()));
const narrivaRecordingText=ref(''),narrivaRecordingError=ref(''),narrivaTranscriptLoading=ref(false);let narrivaRecordingRequest=0;
const assessmentContext=ref(null),assessmentKind=ref('initial'),assessmentKindConfirmed=ref(false),diagnosesConfirmed=ref(false);
const intakeDocumentationReviewed = ref(null);
const initialIntakeDocumentation = computed(() => initialAssessmentDocumentationApplies(actualServiceCode.value, assessmentKind.value));
let assessmentContextRequest=0;
async function loadAssessmentContext(){
 const clientId=Number(effectiveClientId.value),agencyId=Number(noteAidAgencyId.value || currentAgencyId.value),serviceCode=actualServiceCode.value;
 const request=++assessmentContextRequest;
 if(!clientId || !agencyId || !['H0031','90791'].includes(serviceCode)){assessmentContext.value=null;return;}
 try {
  const {data}=await api.get('/narriva/clients/'+clientId+'/assessment-context',{params:{agencyId,serviceCode,dateOfService:dateOfService.value,clinicalSessionId:sessionClinicalSessionId.value},skipGlobalLoading:true});
  if(request!==assessmentContextRequest)return;
  assessmentContext.value=data;
  if(!assessmentKindConfirmed.value)assessmentKind.value=data.automaticKind || 'initial';
 }catch{if(request===assessmentContextRequest)assessmentContext.value=null;}
}
const narrivaRiskIncluded = ref(false), narrivaRiskCompleted = ref(false), narrivaRiskRequired = ref(false);
const { review: narrivaReview, busy: narrivaReviewBusy, error: narrivaReviewError, runReview: startNarrivaReview, observeReview: observeNarrivaReview, resolveFinding: resolveNarrivaFinding, invalidate: invalidateNarrivaReview } = useNarrivaReview({ agencyId: computed(() => noteAidAgencyId.value || currentAgencyId.value), apiClient:api });
const noteWriterMode = computed({
  get: () => skipAiAid.value ? 'manual' : notePathway.value === 'csNoteBuild' ? 'smart_notes' : 'narriva',
  set: mode => {
    narrivaModeTouched = true;
    applyNarrivaMode(mode);
    if (draftId.value && !isWorkspaceHydrating()) scheduleAutosave(600);
  }
});
function applyNarrivaMode(mode) {
  const target = ['manual','narriva','smart_notes'].includes(mode) ? mode : 'manual';
  skipAiAid.value = target === 'manual' && noteAidAllowManualWrite.value;
  notePathway.value = target === 'smart_notes' && showCsNoteBuildPathway.value ? 'csNoteBuild' : 'standard';
  invalidateNarrivaReview();
}
let narrivaPreferenceRequest = 0;
async function loadNarrivaDefault() {
  const request = ++narrivaPreferenceRequest;
  const agencyId = Number(noteAidAgencyId.value || currentAgencyId.value);
  if (!agencyId) return;
  narrivaPreferenceError.value = '';
  try {
    const { data } = await api.get('/narriva/preferences', { params: { agencyId }, skipGlobalLoading:true });
    if (request !== narrivaPreferenceRequest || agencyId !== Number(noteAidAgencyId.value || currentAgencyId.value)) return;
    narrivaFeatures.value={...defaultNarrivaFeatures,...(data.features || data.preferences?.features || {})};
    const mode = data?.defaultMode || data?.preferences?.defaultMode;
    narrivaDefaultMode.value = ['manual','narriva','smart_notes'].includes(mode) ? mode : 'manual';
    if (!narrivaModeTouched && !draftId.value && !String(inputText.value || '').trim() && !Object.values(outputObj.value?.sections || {}).some(value=>String(value || '').trim() && !/^Write this section/.test(String(value)))) applyNarrivaMode(narrivaDefaultMode.value);
  } catch {
    if (request === narrivaPreferenceRequest && agencyId === Number(noteAidAgencyId.value || currentAgencyId.value)) {
      narrivaPreferenceError.value = 'Your saved default could not be loaded. You can still choose a writing method.';
    }
  }
}
async function saveNarrivaDefault(mode) {
  if (narrivaPreferenceSaving.value) return;
  narrivaPreferenceSaving.value = true; narrivaPreferenceError.value = '';
  try { const { data } = await api.patch('/narriva/preferences', { agencyId:Number(noteAidAgencyId.value || currentAgencyId.value), defaultMode:mode }, { skipGlobalLoading:true }); narrivaDefaultMode.value = data?.defaultMode || data?.preferences?.defaultMode || mode; }
  catch { narrivaPreferenceError.value = 'Your default could not be saved. Your current note is unchanged.'; }
  finally { narrivaPreferenceSaving.value = false; }
}
function narrivaContext() {
  const context = { ...(outputObj.value?.meta?.narrivaContext || {}), assessmentKind:assessmentKind.value,assessmentKindConfirmed:assessmentKindConfirmed.value,diagnosesConfirmed:diagnosesConfirmed.value, underlyingServiceCode: narrivaUnderlyingCode.value || null, assessmentEvidence: narrivaAssessmentEvidence.value, presentingProblem: chartPresentingProblem.value || '', presentingProblemOverride: sessionPresentingProblemOverride.value, writerMode: noteWriterMode.value, consentConfirmed: narrivaConsentConfirmed.value, modality: sessionLocationModel.value.modality, interactiveComplexitySelected: includeInteractiveComplexity.value && showInteractiveComplexityOption.value, riskAssessmentIncluded: narrivaRiskIncluded.value, clientLocationDescription: narrivaClientLocationDescription.value, riskAssessmentCompleted: narrivaRiskCompleted.value };
  delete context.riskAssessmentRequired;
  if (!initialIntakeDocumentation.value) delete context.intakeDocumentationReviewed;
  if (initialIntakeDocumentation.value && (intakeDocumentationReviewed.value !== null || !finalizedNarriva.value)) {
    context.intakeDocumentationReviewed = intakeDocumentationReviewed.value === true;
  }
  return context;
}

async function runNarrivaChecks({ phase = narrivaReviewPhase.value, forSigning = false } = {}) {
  if (approvingNote.value && !forSigning) return;
  if (finalizedNarriva.value) phase = 'output';
  if(actualServiceCode.value==='H0031' && assessmentKind.value!==(assessmentContext.value?.automaticKind || 'initial') && !assessmentKindConfirmed.value){generateError.value='Confirm the selected assessment type before submitting.';return;}
  if (!narrivaComplianceRequired.value || preparingNarrivaCheck.value || narrivaReviewBusy.value || signedNoteViewerId.value) return;
  if (phase !== 'pre_generation' && !outputObj.value) return;
  if (narrivaFeatures.value.compliance === false) { narrivaReviewError.value = 'Narriva checks are not enabled for this workspace. Your note is preserved.'; return; }
  if (phase === 'pre_generation' && !String(inputText.value || '').trim()) { narrivaReviewError.value = 'Add the session narrative before submitting it for compliance check.'; return; }
  if (phase === 'pre_generation' && showObjectiveRatings.value && planObjectiveReview(activeTreatmentGoals.value, sessionObjectiveRatings.value).missing.length) {
    generateError.value = objectiveReviewMessage;
    narrivaReviewError.value = objectiveReviewMessage;
    document.querySelector('.na-obj-ratings')?.scrollIntoView?.({ block: 'center' });
    return;
  }
  generateError.value = '';
  narrivaReviewPhase.value = phase;
  narrivaEditVersion++;
  narrivaChecksSubmitted.value=true;
  preparingNarrivaCheck.value=true;
  try {
    if (!await scrubCurrentNoteText()) return;
    if (phase==='pre_generation') {
      await nextTick();
      document.querySelector('.narriva-review-workspace')?.scrollIntoView?.({block:'center'});
    }
    cancelPendingAutosave();
    const sourceClient = effectiveClientId.value, sourceDraft = draftId.value;
    const deadline = Date.now() + 10000;
    while (autosaveBusy && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
    if (autosaveBusy) { narrivaReviewError.value = 'Your draft is still saving. Try the checks again when it finishes.'; return; }
    const saved = await autosave({ forApproval: forSigning });
    if (!saved || !draftId.value || !lastSavedAt.value || sourceClient !== effectiveClientId.value || sourceDraft && String(sourceDraft) !== String(draftId.value)) { narrivaReviewError.value = approvalError.value || 'Save the current draft before running Narriva checks.'; return; }
    if (phase==='pre_generation' && showObjectiveRatings.value) {
      const version=narrivaEditVersion, id=draftId.value;
      try { await persistSessionObjectiveRatings({ beforeCheck:true }); }
      catch { narrivaReviewError.value='Your draft is saved. Retry to record the objective ratings in the chart before checking the note.'; return; }
      if (id!==draftId.value || version!==narrivaEditVersion) return;
    }
    narrivaReviewError.value = '';
    await startNarrivaReview({ draftId: Number(draftId.value), phase, backgroundQuality: phase === 'pre_generation' });
  } finally { preparingNarrivaCheck.value=false; }
}
function recordOutsideDiagnosis(diagnosis){chartDiagnoses.value=mergeSessionDiagnosis(chartDiagnoses.value,diagnosis);diagnosesConfirmed.value=false;scheduleAutosave(300);}
async function applyClinicalAssist(patch){
 try {
  if(patch.diagnosis){const {data}=await api.post('/medical-billing/diagnoses',{agencyId:Number(noteAidAgencyId.value || currentAgencyId.value),clientId:Number(effectiveClientId.value),clinicalSessionId:sessionClinicalSessionId.value,icd10Code:patch.diagnosis.code || patch.diagnosis.icd10_code,description:patch.diagnosis.description,justification:patch.diagnosis.justification},{skipGlobalLoading:true});patch.diagnosis={...patch.diagnosis,id:data.id};}
  await applyNarrivaInlineUpdate(patch);
 }catch(e){generateError.value=e.response?.data?.error?.message || 'The confirmed recommendation could not be applied.';}
}
async function applyNarrivaInlineUpdate(patch) {
  if (narrivaReview.value && narrivaReview.value.phase !== 'pre_generation') narrivaReview.value = { ...narrivaReview.value, phase: 'pre_generation', status: 'stale', quickSignEligible: false };
  narrivaReviewPhase.value = 'pre_generation';
  if (patch.serviceCode && patch.serviceCode !== actualServiceCode.value) {
    onQuickSessionServiceCode(patch.serviceCode);
    narrivaServiceReason.value = patch.serviceReason || '';
    await nextTick();
    await saveSelectedEncounterService();
  }
  if ('interactiveComplexitySelected' in patch) { includeInteractiveComplexity.value = patch.interactiveComplexitySelected; onInteractiveComplexityChange(); }
  if (typeof patch.presentingProblem === 'string' && patch.presentingProblem.trim()) sessionPresentingProblemOverride.value = patch.presentingProblem.trim();
  if (patch.diagnosis && canSelectSessionDiagnosis(clinicalContextDiagnosisMode.value, patch.diagnosis)) {
    const merged = mergeSessionDiagnosis(chartDiagnoses.value, patch.diagnosis);
    if (merged !== chartDiagnoses.value) { chartDiagnoses.value = merged; chartDiagnosticJustification.value = patch.diagnosis.justification.trim(); }
  }
  if ('consentConfirmed' in patch) narrivaConsentConfirmed.value = patch.consentConfirmed;
  if ('participants' in patch) { sessionParticipants.value = patch.participants; sessionParticipantsDetail.value = patch.participantsDetail || ''; participantsPresenceDismissed.value = patch.participants === 'Client Only'; }
  if (patch.dateOfService) dateOfService.value = patch.dateOfService;
  if (patch.startTime) sessionStartTimeLocal.value = patch.startTime;
  if (patch.endTime) sessionEndTimeLocal.value = patch.endTime;
  if (patch.durationMinutes) sessionDurationMinutes.value = patch.durationMinutes;
  if (patch.location) sessionLocationModel.value = patch.location;
  if ('clientLocationDescription' in patch) narrivaClientLocationDescription.value = patch.clientLocationDescription;
  if (patch.riskAssessmentIncluded) narrivaRiskIncluded.value = true;
  if (patch.clarification) inputText.value = [String(inputText.value || '').trim(), 'Clinician-confirmed clarification: ' + patch.clarification].filter(Boolean).join('\n\n');
  scheduleAutosave(300);
}
async function applyNarrivaEncounterCorrection(patch) {
  const id = Number(draftId.value);
  await applyNarrivaInlineUpdate(patch);
  await nextTick();
  if (!id || id !== Number(draftId.value)) return;
  cancelPendingAutosave();
  const saved = await autosave();
  if (saved && id === Number(draftId.value)) {
    narrivaReviewPhase.value = 'output';
    void startNarrivaReview({ draftId: id, phase: 'output', backgroundQuality: true });
  }
}
async function loadNarrivaEncounterService(){const sessionId=Number(sessionClinicalSessionId.value),agencyId=Number(noteAidAgencyId.value || currentAgencyId.value),request=++narrivaServiceRequest;narrivaServiceSnapshot.value=null;narrivaPendingConfirmation.value=null;narrivaServiceError.value='';narrivaServiceReason.value='';narrivaExtendedUnitsReviewed.value=false;if(!sessionId || !agencyId || signedNoteViewerId.value || isClientChartAid.value)return;narrivaServiceLoading.value=true;try{const {data}=await api.get(`/narriva/sessions/${sessionId}/service`,{params:{agencyId},skipGlobalLoading:true});if(request===narrivaServiceRequest && (data.session || data.serviceCode)){narrivaServiceSnapshot.value={...(data.session || {}),id:sessionId,pendingServiceChange:data.pendingServiceChange || data.session?.pendingServiceChange,serviceCode:data.serviceCode || data.session?.serviceCode || ''};inheritScheduledLocation(narrivaServiceSnapshot.value);inheritActualSessionSource(narrivaServiceSnapshot.value);narrivaPendingConfirmation.value=data.pendingConfirmation || data.session?.pendingConfirmation || null;if(narrivaPendingConfirmation.value){selectedServiceCode.value=narrivaPendingConfirmation.value.serviceCode;otherServiceCode.value='';narrivaServiceReason.value=narrivaPendingConfirmation.value.justification;narrivaExtendedUnitsReviewed.value=narrivaPendingConfirmation.value.extendedUnitsReviewed===true;}}}catch{if(request===narrivaServiceRequest)narrivaServiceError.value='The encounter service could not be verified. Reload its current service before changing it.';}finally{if(request===narrivaServiceRequest)narrivaServiceLoading.value=false;}}
async function verifyNarrivaEncounter(){try{await ensureClinicalSessionForApproval();await loadNarrivaEncounterService();}catch(e){narrivaServiceError.value=e.response?.data?.error?.message || 'The scheduled encounter could not be linked.';}}

async function persistNarrivaActualTime() {
  const snapshot=narrivaServiceSnapshot.value;
  const sessionId=Number(sessionClinicalSessionId.value);
  if(!snapshot || !sessionAppointmentId.value || chartNoteReadOnly.value || signedNoteViewerId.value)return;
  const window=documentedTreatmentWindow({date:dateOfService.value,start:sessionStartTimeLocal.value,end:sessionEndTimeLocal.value,
    timeZone:sessionSourceTimezone.value || snapshot.sourceTimezone || 'America/Denver',durationMinutes:sessionDurationMinutes.value});
  if(!window)throw new Error('Review the documented start, end, and duration in Encounter details.');
  const prior=snapshot.actualTreatmentTime;
  const originalStart=prior?.startAt || snapshot.scheduledStartAt || sessionScheduledStart.value;
  const originalEnd=prior?.endAt || snapshot.scheduledEndAt || sessionScheduledEnd.value;
  if(Date.parse(window.startAt)===Date.parse(originalStart) && Date.parse(window.endAt)===Date.parse(originalEnd))return;
  const {data}=await api.patch(`/narriva/sessions/${sessionClinicalSessionId.value}/actual-time`,{
    agencyId:Number(noteAidAgencyId.value || currentAgencyId.value),appointmentId:Number(sessionAppointmentId.value),
    clientId:Number(effectiveClientId.value),startAt:window.startAt,endAt:window.endAt,expectedRecordedAt:prior?.recordedAt ?? null
  },{skipGlobalLoading:true});
  if(Number(sessionClinicalSessionId.value)!==sessionId)throw new Error('The prior visit’s treatment time was saved. Review the visit now open before continuing.');
  narrivaServiceSnapshot.value={...snapshot,...data};
  recordedTreatmentTime.value={...data.actualTreatmentTime,sessionId:Number(sessionClinicalSessionId.value)};
}
async function selectEncounterService(code, minutes = null) {
  if (chartNoteReadOnly.value || narrivaServiceSaving.value || narrivaServiceLoading.value) return;
  const clientId = effectiveClientId.value;
  onQuickSessionServiceCode(code, minutes);
  await nextTick();
  if (clientId !== effectiveClientId.value) return;
  await saveSelectedEncounterService();
}

async function saveSelectedEncounterService() {
  if (!narrivaServiceSnapshot.value && (sessionClinicalSessionId.value || sessionOfficeEventId.value)) {
    await verifyNarrivaEncounter();
  }
  await confirmNarrivaService();
}

async function confirmNarrivaService(){
  if (draftSaveConflict.value) { narrivaServiceError.value = draftSaveConflict.value; return; }
  if (!narrivaServicePending.value || narrivaNeedsExtendedReview.value && !narrivaExtendedUnitsReviewed.value
    || narrivaServiceSaving.value || chartNoteReadOnly.value || signedNoteViewerId.value || durationCodeMismatch.value) return;
  if (narrivaServiceSnapshot.value?.pendingServiceChange && !narrivaPendingConfirmation.value) {
    narrivaServiceError.value = 'The provider who started this service update must finish it.';
    return;
  }
  const justification = narrivaPendingConfirmation.value?.justification || narrivaServiceReason.value.trim()
    || (actualServiceCode.value === '90839' ? '' : 'Clinician selected the service code in Encounter details.');
  if (justification.length < 5) return;
  narrivaServiceSaving.value=true;narrivaServiceError.value='';
  const sessionAtConfirmation=Number(sessionClinicalSessionId.value);
  const draftAtConfirmation = draftId.value;
  const agencyAtConfirmation = noteAidAgencyId.value || currentAgencyId.value;
  const activationAtConfirmation = workQueueActivateSeq;
  const loadAtConfirmation = draftLoadSeq;
  const isCurrentConfirmation = () => !workspaceDisposed && Number(sessionClinicalSessionId.value) === sessionAtConfirmation
    && String(draftId.value || '') === String(draftAtConfirmation || '') && activationAtConfirmation === workQueueActivateSeq
    && loadAtConfirmation === draftLoadSeq
    && agencyAtConfirmation === (noteAidAgencyId.value || currentAgencyId.value);
  try{
    await persistNarrivaActualTime();
    if (!isCurrentConfirmation()) return;
    cancelPendingAutosave();
    const deadline = Date.now() + 10000;
    while (autosaveBusy && Date.now() < deadline && isCurrentConfirmation()) await new Promise(resolve => setTimeout(resolve, 50));
    if (!isCurrentConfirmation()) return;
    if (autosaveBusy) throw new Error('Wait for the draft to finish saving before changing its service.');
    const {data}=await api.post(`/narriva/sessions/${sessionAtConfirmation}/service`,{
      agencyId:Number(noteAidAgencyId.value || currentAgencyId.value),serviceCode:narrivaPendingConfirmation.value?.serviceCode || actualServiceCode.value,
      ...(draftAtConfirmation ? { draftId: draftAtConfirmation, expectedDraftRevision: draftRevision.value } : {}),
      expectedOldServiceCode:narrivaPendingConfirmation.value?.expectedOldServiceCode || narrivaServiceSnapshot.value.serviceCode,
      confirmed:true,extendedUnitsReviewed:narrivaNeedsExtendedReview.value && narrivaExtendedUnitsReviewed.value,
      justification,
      durationMinutes:Number(sessionDurationMinutes.value),modality:narrivaModality.value
    },{skipGlobalLoading:true});
    if (!isCurrentConfirmation()) return;
    if (draftAtConfirmation) rememberDraftRevision(data);
    narrivaServiceSnapshot.value={...narrivaServiceSnapshot.value,...data.session,serviceCode:data.serviceCode || data.session?.serviceCode || actualServiceCode.value};
    selectedServiceCode.value=data.serviceCode || data.session?.serviceCode || actualServiceCode.value;
    narrivaPendingConfirmation.value=null;narrivaServiceSnapshot.value.pendingServiceChange=false;
    narrivaServiceReason.value='';approvalError.value='';invalidateNarrivaReview();await autosave();
  }catch(e){
    if (!isCurrentConfirmation()) return;
    pauseRejectedDraft(e);
    narrivaServiceError.value=draftSaveConflict.value || e.response?.data?.error?.message || e.message || 'The encounter service was not changed. Your note and selection are preserved.';
  }
  finally{narrivaServiceSaving.value=false;}
}

function recordingSourceContext() {
  return [route.query.recordingId, authStore.user?.id, noteAidAgencyId.value || currentAgencyId.value,
    effectiveClientId.value, sessionClinicalSessionId.value, sessionOfficeEventId.value, !!(chartNoteReadOnly.value || currentDraftArchivedAt.value)];
}
async function readRecordingSource(fullTranscript) {
  const request = ++narrivaRecordingRequest;
  const scope = recordingSourceContext();
  const [recordingId, userId, agencyId, clientId, clinicalSessionId, officeEventId, readOnly] = scope;
  const current = () => request === narrivaRecordingRequest && scope.every((value,i) => value === recordingSourceContext()[i]);
  narrivaRecordingError.value = '';
  narrivaRecordingText.value = '';
  narrivaTranscriptLoading.value = false;
  if (!recordingId || !userId || !agencyId || !clientId || (!clinicalSessionId && !officeEventId) || readOnly) return;
  const previous = inputText.value;
  const editVersion = narrivaEditVersion;
  narrivaTranscriptLoading.value = fullTranscript;
  try {
    const {data} = await api.get(`/session-recordings/session/${recordingId}/narrative`, {
      params:{agencyId,clientId,clinicalSessionId:clinicalSessionId || undefined,officeEventId:officeEventId || undefined,
        ...(fullTranscript ? {source:'transcript'} : {})},skipGlobalLoading:true
    });
    if (!current()) return;
    if (fullTranscript && (data.source !== 'transcript' || Number(data.recordingId) !== Number(recordingId)
      || !['narriva','smart_notes'].includes(noteWriterMode.value))) throw Error('Source changed.');
    const text = data.narrative || '';
    if (fullTranscript) {
      if (typeof text !== 'string' || !text.trim() || text.length > narrativeLimit.value) throw Error('Invalid transcript.');
      if (inputText.value !== previous || narrivaEditVersion !== editVersion) {
        narrivaRecordingError.value = 'Your narrative changed while the transcript loaded. Select the full transcript again to replace your current text.';
        return;
      }
      inputText.value = text;
    } else if (!String(inputText.value || '').trim()) inputText.value = text;
    else narrivaRecordingText.value = text;
  } catch (error) {
    if (current()) narrivaRecordingError.value = error.response?.data?.error?.message || 'The recording source could not be loaded for this encounter. Your current narrative is preserved.';
  } finally { if (current()) narrivaTranscriptLoading.value = false; }
}
const loadNarrivaRecording = () => readRecordingSource(false);
const useFullRecordingTranscript = () => readRecordingSource(true);
function applyNarrivaRecording(append){inputText.value=append && String(inputText.value || '').trim()?`${inputText.value}\n\n${narrivaRecordingText.value}`:narrivaRecordingText.value;narrivaRecordingText.value='';}
const canAddEncounterRisk = computed(() => !!effectiveClientId.value && !signedNoteViewerId.value && !chartNoteReadOnly.value
  && sessionClientPresent.value !== false && !isTerminationAid.value && !isReviewOnlyAid.value && !isClientChartAid.value && !isSessionlessAid.value);
function removeOptionalRisk() {
  if (narrivaRiskRequired.value) return;
  narrivaRiskIncluded.value = false;
  narrivaRiskCompleted.value = false;
  chartRiskAssessment.value = defaultRiskAssessment();
}
function openNarrivaRisk() { narrivaRiskIncluded.value = true; nextTick(() => document.getElementById('narriva-assessment')?.scrollIntoView?.({block:'start',behavior:'smooth'})); }
function onNarrivaFindingAction({checkId,finding}) {
  if(finding?.action==='clinical_service'){configExpanded.value=true;noteWizardStep.value=1;nextTick(()=>{const field=document.getElementById('narriva-underlying-service');field?.scrollIntoView?.({block:'center',behavior:'smooth'});field?.focus();});return;}
  if(finding?.action==='assessment'){openNarrivaAssessmentEvidence();return;}
  if (checkId === 'risk_safety') { openNarrivaRisk(); return; }
  configExpanded.value = true; noteWizardStep.value = 1;
  nextTick(() => document.querySelector(checkId === 'service_code' ? '.na-session-context' : '.na-input-panel')?.scrollIntoView?.({block:'start',behavior:'smooth'}));
}
async function openNarrivaSession() {
  await saveDraftNow();
  if(approvalError.value)return;
  const query = {agencyId:String(noteAidAgencyId.value || currentAgencyId.value),clientId:String(effectiveClientId.value || '')};
  if (sessionClinicalSessionId.value) query.clinicalSessionId = String(sessionClinicalSessionId.value);
  if (sessionOfficeEventId.value) query.officeEventId = String(sessionOfficeEventId.value);
  if (dateOfService.value) query.dateOfService = dateOfService.value;
  if (draftId.value) query.draftId=String(draftId.value);
  if (actualServiceCode.value) query.serviceCode=actualServiceCode.value;
  emit('open-session-recorder', {agencyId:Number(noteAidAgencyId.value || currentAgencyId.value),clientId:Number(effectiveClientId.value),clinicalSessionId:Number(sessionClinicalSessionId.value)||null,officeEventId:Number(sessionOfficeEventId.value)||null});
  if (!isEmbedded.value) router.push({ path:orgTo('/admin/session-recording'), query });
}
const csNoteBuildState = ref(createEmptyCsNoteBuildState());
const csNoteBuildPanelRef = ref(null);
// Keep encounter details shared between the header and the guided builder.
watch([useCsNoteBuildPathway, sessionStartTimeLocal, sessionEndTimeLocal, sessionParticipants, sessionParticipantsDetail],
  ([enabled, startTime, endTime, participantsMode, participantsDetail]) => {
    if (!enabled) return;
    const current = csNoteBuildState.value;
    csNoteBuildState.value = {
      ...current, startTime, endTime, participantsMode, participantsDetail,
      startConfirmed: current.startTime === startTime && current.startConfirmed,
      endConfirmed: current.endTime === endTime && current.endConfirmed,
      participantsConfirmed: current.participantsMode === participantsMode && current.participantsDetail === participantsDetail && current.participantsConfirmed
    };
  });
watch(csNoteBuildState, state => {
  if (!useCsNoteBuildPathway.value || isWorkspaceHydrating()) return;
  sessionStartTimeLocal.value = state.startTime;
  sessionEndTimeLocal.value = state.endTime;
  if (state.participantsMode) sessionParticipants.value = state.participantsMode;
  sessionParticipantsDetail.value = state.participantsDetail;
  scheduleAutosave(600);
});
const csProposingPlan = ref(false);
const inputMode = ref('type'); // type | speak
const sidebarTab = ref('started'); // started | completed | signed
const draftSearch = ref('');
const libraryGroupBy = ref('status');
const libraryDateOrder = ref('newest');
const libraryConnectionFilter = ref('');
const libraryTenantFilter = ref('');
const libraryCollapsed = ref(false);
const workQueueCollapsed = ref(false);
const libraryExpanded = ref(false);

watch(libraryCollapsed, (collapsed) => {
  // Do not auto-collapse the work queue when opening the library.
  void collapsed;
});

watch([libraryCollapsed, libraryExpanded], ([collapsed, expanded]) => {
  if (expanded && collapsed) {
    libraryCollapsed.value = false;
    return;
  }
  saveNoteLibraryUiPrefs(authStore.user?.id, {
    collapsed: libraryCollapsed.value,
    expanded: libraryExpanded.value
  });
});
const openDateGroups = ref({});
const collapseAllSections = ref(false);
const collapsedPanels = reactive({});
const archivingDraft = ref(false);
const archiveMessage = ref('');
const currentDraftArchivedAt = ref(null);
const currentDraftCreatedAt = ref(null);
const autoSelectCode = ref(false);
const forceAutoSelect = computed(() => false); // Narriva always uses an explicit, server-eligible service.
const bookingPrefillApplied = ref(false);
const therapyPrefillApplied = ref(false);
const clientPresentInRecording = ref(true);
const clientConsentOnFile = ref('');
const clientConsentTaskId = ref(null);
const additionalParticipantPresent = ref(false);
const additionalParticipantConsentOnFile = ref('');
const additionalParticipantConsentTaskId = ref(null);
const selectedAudioAgreementTemplateId = ref('');
const recordingConsentError = ref('');
const downloadingAudioAgreementTemplate = ref(false);
const recordingPurpose = ref('dictation');
/** Session capture lives in Session Recording tool; Note Workspace speak mode is dictation-only. */
const isSessionRecording = computed(() => false);
const recordSessionModalOpen = ref(false);
const recordSessionIntentHandled = ref(false);
const consentSessionLaunching = ref(false);
const consentSessionError = ref('');
const canLaunchConsentSession = computed(() =>
  !!String(selectedAudioAgreementTemplateId.value || '').trim() && !!currentAgencyId.value
);

// Draft state
const draftId = ref(null);
const draftRevision = ref(null);
const draftSaveConflict = ref('');
const draftEditingBlocked = ref(false);
const draftSourceUnreadable = ref(false);
const draftConflictReloading = ref(false);
const draftConflictReloadError = ref('');
let workspaceDisposed = false;
watch(draftId, () => {
  draftRevision.value = null;
  currentDraftArchivedAt.value = null;
  draftEditingBlocked.value = false;
  draftSaveConflict.value = '';
  draftSourceUnreadable.value = false;
  draftConflictReloadError.value = '';
}, { flush: 'sync' });
function rememberDraftRevision(draft) {
  if (draft && String(draft.id || draft.draftId || '') === String(draftId.value || '')) {
    draftRevision.value = draft.draftRevision || null;
  }
}
function pauseRejectedDraft(error) {
  const code = error?.response?.data?.error?.code;
  const blocked = code === 'CLINICAL_DRAFT_NOT_EDITABLE' || code === 'CLINICAL_WORK_ARCHIVED';
  if (!blocked && !isClinicalDraftRevisionError(error)) return false;
  draftEditingBlocked.value = blocked;
  draftSaveConflict.value = blocked
    ? [error.response.data.error.message || 'This draft is no longer editable in this tab.',
      'Keep this tab open for your unsaved work. Open the saved draft in another tab and compare before continuing.'].join(' ')
    : clinicalDraftConflictMessage;
  autosaveRequested = false;
  cancelPendingAutosave();
  return true;
}
async function reloadConflictedDraft() {
  if (!draftSaveConflict.value || draftEditingBlocked.value || !draftId.value || draftConflictReloading.value || generating.value || autosaveBusy) return;
  if (!window.confirm('Reload the saved version and discard these local changes? Copy any changes you want to keep first.')) return;
  const id = draftId.value, activation = workQueueActivateSeq, load = draftLoadSeq;
  const agencyId = noteAidAgencyId.value || currentAgencyId.value;
  const isCurrent = () => !workspaceDisposed && String(id) === String(draftId.value) && activation === workQueueActivateSeq
    && load === draftLoadSeq && agencyId === (noteAidAgencyId.value || currentAgencyId.value);
  draftConflictReloading.value = true;
  draftConflictReloadError.value = '';
  try {
    const saved = await fetchWorkspaceDraft(id, agencyId);
    if (!isCurrent()) return;
    if (!saved) throw new Error('The saved version is unavailable. Your text is still here.');
    await loadDraftIntoWorkspace(saved, { preserveWorkQueueItemId: !!activeWorkQueueItemId.value, expectedClientId: effectiveClientId.value });
  } catch (error) {
    if (isCurrent()) draftConflictReloadError.value = error?.response?.data?.error?.message || error.message || 'The saved version could not be loaded. Your text is still here.';
  } finally { draftConflictReloading.value = false; }
}
// Once a draft is open, its persisted relationship owns the encounter context.
// Old launch parameters must never fill a missing or different draft link.
const workspaceClinicalSessionId = computed(() => Number(sessionClinicalSessionId.value
  || (!draftId.value && bookingContext.value?.clinicalSessionId) || 0) || null);
const workspaceOfficeEventId = computed(() => Number(sessionOfficeEventId.value
  || (!draftId.value && bookingContext.value?.officeEventId) || 0) || null);
/** Chart clinical_notes row opened for read-only section copy. */
const viewingChartNote = ref(null);
/** Chart note id for read-only signed / chart copy view (independent of draft outputObj). */
const signedNoteDetail = ref(null);
const signedNoteViewerId = ref(null);
let payerLabelRequest=0;
watch([effectiveClientId,dateOfService,signedNoteViewerId],async ([clientId,serviceDate,signedId])=>{
  const request=++payerLabelRequest;
  sessionPayerLabel.value='';
  if(!clientId || !serviceDate || signedId)return;
  try {
    const {data}=await api.get(`/clients/${clientId}/care-insurance-labels`,{params:{serviceDate},skipGlobalLoading:true});
    if(request===payerLabelRequest)sessionPayerLabel.value=data.primaryPayer || 'No primary payer confirmed for this date';
  }catch{if(request===payerLabelRequest)sessionPayerLabel.value='Payer unavailable for this date';}
},{immediate:true});
const signedNoteViewerAgencyId = ref(null);
const viewingChartNoteIsSigned = computed(() => Boolean(
  viewingChartNote.value?.providerSignedAt
  || String(viewingChartNote.value?.status || '').toUpperCase() === 'SIGNED'
));
const viewingChartNoteReviewed = computed(() => Boolean(
  !viewingChartNoteIsSigned.value && viewingChartNote.value?.providerReview
));
const archivedDraftOpen = computed(() => !!draftId.value && !!currentDraftArchivedAt.value && !signedNoteViewerId.value);
const chartNoteReadOnly = computed(() => !!viewingChartNote.value || !!signedNoteViewerId.value || archivedDraftOpen.value);

function clearSignedNoteViewer() {
  signedNoteViewerId.value = null;
  signedNoteViewerAgencyId.value = null;
  // A consumed co-sign link must not reopen the old note when the user changes clients.
  if (route.query?.noteId || route.query?.clinicalNoteId || route.query?.clinical_note_id) {
    const query = { ...route.query };
    delete query.noteId;
    delete query.clinicalNoteId;
    delete query.clinical_note_id;
    if (query.launchIntent === 'cosign') delete query.launchIntent;
    router.replace({ query }).catch(() => {});
  }
}

async function openSignedClinicalNote(noteId, { agencyId = null, preserveWorkQueueId = null, navigationApproval = null } = {}) {
  if (!consumeWorkspaceRouteApproval(navigationApproval) && !isWorkspaceHydrating()
    && !await prepareWorkspaceNavigation(`signed:${noteId}`, () => openSignedClinicalNote(noteId, { agencyId, preserveWorkQueueId }))) return false;
  closeSupervisorReview();
  const nid = Number(noteId || 0);
  if (!nid) return false;
  libraryExpanded.value = false;
  showAidPicker.value = false;
  showActualSessionPicker.value = false;
  collapseSidebarsForNote();
  signedNoteViewerId.value = nid;
  props.demoPresentation?.onSelection?.({kind:'signed',id:nid});
  signedNoteViewerAgencyId.value = Number(agencyId || 0) || null;
  noteWizardStep.value = 2;
  configExpanded.value = false;
  approvalError.value = '';
  await loadClinicalNoteIntoWorkspace(nid, { agencyId, preserveWorkQueueId });
  return true;
}
const lastSavedAt = ref('');
const draftAttendanceNotice = ref('');
let autosaveTimer = null;
let autosaveBusy = false;
let autosaveRequested = false;
let autosaveQueuedAt = 0;
const autosaveState = ref('');
let workQueueActivateSeq = 0;
let clientHydrateSeq = 0;
let autosaveDebounceTimer = null;
const workspaceHydrateDepth = ref(0);
let persistClientUnlink = false;
let lastSavedAttendanceInput = '';
let lastSavedDraftFingerprint = '';
let lastSavedDraftId = null;
let lastSavedDraftPayload = null;
const draftSaveReceiptVersion = ref(0);
const draftSaveFailure = ref('');
const workspaceOnline = ref(typeof navigator === 'undefined' || navigator.onLine !== false);
const pendingTextRestore = ref(null);
let applyingDraftText = false;
let recoveryMounted = false;
let recoveryCaptureSequence = 0;
let recoveryLoadSequence = 0;
let lastRecoveryCapture = null;
const recoveryVault = createClinicalDraftRecovery({ api });
const recoveryEntries = ref([]), recoveryPreview = ref(null), recoveryStatus = ref(''), recoveryError = ref(''), recoveryBusy = ref(false);

function draftContinuityScope() {
  const userId = Number(authStore.user?.id || 0), agencyId = Number(noteAidAgencyId.value || currentAgencyId.value || 0);
  if (!userId || !agencyId) return null;
  return { userId, agencyId, clientId: Number(effectiveClientId.value || 0) || null,
    draftId: Number(draftId.value || 0) || null, clinicalSessionId: workspaceClinicalSessionId.value,
    officeEventId: workspaceOfficeEventId.value, toolId: String(selectedAid.value?.toolId || selectedAid.value?.id || '') || null };
}
const draftContinuityScopeKey = computed(() => JSON.stringify(draftContinuityScope()));
const recoveryGuidedExcluded = new Set(['startTime', 'endTime', 'startConfirmed', 'endConfirmed', 'participantsMode',
  'participantsDetail', 'participantsConfirmed', 'telehealthRequired', 'telehealthVerification', 'planAccepted',
  'interventionsProposed', 'planProposed', 'goalProgress']);
function authoredGuidedAnswers() {
  if (!useCsNoteBuildPathway.value) return undefined;
  return Object.fromEntries(Object.entries(csNoteBuildState.value || {}).filter(([key]) =>
    Object.hasOwn(createEmptyCsNoteBuildState(), key) && !recoveryGuidedExcluded.has(key)));
}
function cleanDraftText(value, { guided = false } = {}) {
  if (!value || typeof value.inputText !== 'string' || !value.sections || typeof value.sections !== 'object' || Array.isArray(value.sections)
    || Object.values(value.sections).some(text => typeof text !== 'string')) return null;
  const sections = Object.fromEntries(Object.entries(value.sections).filter(([key]) => !['__proto__', 'prototype', 'constructor'].includes(key)));
  const text = { inputText: value.inputText, sections };
  if (guided && value.smartNotes && typeof value.smartNotes === 'object' && !Array.isArray(value.smartNotes)) {
    text.smartNotes = Object.fromEntries(Object.entries(value.smartNotes).filter(([key]) =>
      Object.hasOwn(createEmptyCsNoteBuildState(), key) && !recoveryGuidedExcluded.has(key)));
  }
  return JSON.parse(JSON.stringify(text));
}
const workspaceAuthoredText = computed(() => ({ inputText: String(inputText.value || ''),
  sections: Object.fromEntries(Object.entries({ ...(outputObj.value?.sections || {}), ...sectionOverrides })
    .filter(([key, value]) => typeof value === 'string' && !['__proto__', 'prototype', 'constructor'].includes(key))),
  ...(useCsNoteBuildPathway.value ? { smartNotes: authoredGuidedAnswers() } : {}) }));
const workspaceDraftDirty = computed(() => { draftSaveReceiptVersion.value; return hasUnsavedWorkspaceDraft(); });
const draftSaveStatus = computed(() => {
  if (chartNoteReadOnly.value || props.demoPresentation || isWorkspaceHydrating()) return '';
  if (draftSourceUnreadable.value) return 'Saving paused — saved text could not be opened';
  if (draftSaveConflict.value) return 'Saving paused — review the saved version';
  if (autosaveState.value === 'Saving…') return 'Saving to server…';
  if (pendingTextRestore.value) return 'Restored text — review before saving';
  if (draftSaveFailure.value) return workspaceOnline.value ? 'Changes not saved to server' : 'Offline — changes not saved to server';
  if (workspaceDraftDirty.value) return workspaceOnline.value ? 'Changes waiting to save' : 'Offline — changes not saved to server';
  return lastSavedAt.value ? 'Saved to server' : '';
});
const historyRestoreBlockedReason = computed(() => {
  if (draftSourceUnreadable.value) return 'The current saved text could not be opened. Reload it before restoring a version.';
  if (draftSaveConflict.value) return 'Resolve the current save conflict before restoring a saved version.';
  if (pendingTextRestore.value) return 'Review and save the restored text before choosing another saved version.';
  if (narrivaServiceSaving.value || scrubbingIdentifiers.value) return 'Wait for the current note operation to finish before restoring text.';
  if (workspaceDraftDirty.value || hasUnsavedChartEdits.value) return 'Save your current changes before restoring a saved version.';
  return '';
});
const recoveryTimeLabel = value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Recovery copy';
};
function canCaptureWorkspaceRecovery() {
  return recoveryMounted && !workspaceDisposed && !props.demoPresentation && !isWorkspaceHydrating()
    && !chartNoteReadOnly.value && !draftSourceUnreadable.value && !currentDraftArchivedAt.value && !treatmentSummaryProviderSignedAt.value
    && !!draftContinuityScope() && ((draftId.value && hasUnsavedWorkspaceDraft()) || hasAuthoredWorkspaceDraft(draftSavePayload().payload) || hasUnpersistedSmartNotesAnswers());
}
async function captureWorkspaceRecovery() {
  if (!canCaptureWorkspaceRecovery()) return null;
  const scope = draftContinuityScope(), scopeKey = JSON.stringify(scope), text = cleanDraftText(workspaceAuthoredText.value, { guided: true });
  const baseRevision = draftRevision.value, fingerprint = JSON.stringify(text);
  if (!text) return null;
  if (lastRecoveryCapture?.scopeKey === scopeKey && lastRecoveryCapture.fingerprint === fingerprint) return lastRecoveryCapture.promise;
  const sequence = ++recoveryCaptureSequence;
  recoveryStatus.value = 'Saving text recovery on this device…';
  const promise = (async () => {
    try {
      await recoveryVault.prepare(scope);
      if (workspaceDisposed || scopeKey !== draftContinuityScopeKey.value || sequence !== recoveryCaptureSequence) return null;
      const record = await recoveryVault.save(scope, text, { baseRevision });
      if (!record || record.superseded) return null;
      if (!workspaceDisposed && scopeKey === draftContinuityScopeKey.value && sequence === recoveryCaptureSequence) {
        recoveryStatus.value = 'Text recovery saved on this device. Server save status is shown separately.';
        recoveryError.value = '';
      }
      return { record, scope, textFingerprint: fingerprint };
    } catch (error) {
      if (!workspaceDisposed && scopeKey === draftContinuityScopeKey.value && sequence === recoveryCaptureSequence) {
        recoveryStatus.value = '';
        recoveryError.value = error?.message || 'This browser could not keep a recovery copy. Keep the note open until the server save succeeds.';
      }
      if (lastRecoveryCapture?.promise === promise) lastRecoveryCapture = null;
      return null;
    }
  })();
  lastRecoveryCapture = { scopeKey, fingerprint, promise };
  return promise;
}
async function acknowledgeWorkspaceRecovery(capture, recoverySource = null) {
  const saved = await capture;
  if (!saved?.record?.id) return;
  try {
    await recoveryVault.acknowledge(saved.scope, saved.record.id);
    if (recoverySource?.record?.id && recoverySource.snapshotFingerprint
      && recoverySource.snapshotFingerprint === saved.record.snapshotFingerprint) {
      await recoveryVault.acknowledge(recoverySource.scope, recoverySource.record.id);
      if (!workspaceDisposed) recoveryEntries.value = recoveryEntries.value.filter(record => record.id !== recoverySource.record.id);
    }
    if (lastRecoveryCapture?.scopeKey === JSON.stringify(saved.scope) && lastRecoveryCapture.fingerprint === saved.textFingerprint) lastRecoveryCapture = null;
    if (JSON.stringify(saved.scope) === draftContinuityScopeKey.value && !workspaceDisposed) {
      recoveryEntries.value = recoveryEntries.value.filter(record => record.id !== saved.record.id);
      if (!workspaceDraftDirty.value) recoveryStatus.value = '';
    }
  } catch {
    // A local cleanup failure never changes a successful server receipt.
    if (!workspaceDisposed && JSON.stringify(saved.scope) === draftContinuityScopeKey.value) recoveryError.value = 'Your server save succeeded. A recovery copy remains on this device and can be reviewed or discarded.';
  }
}
async function loadWorkspaceRecovery() {
  if (!recoveryMounted || workspaceDisposed || props.demoPresentation || isWorkspaceHydrating() || chartNoteReadOnly.value) return;
  const scope = draftContinuityScope(), scopeKey = JSON.stringify(scope), request = ++recoveryLoadSequence;
  if (!scope) return;
  try {
    const records = await recoveryVault.list(scope);
    if (request !== recoveryLoadSequence || scopeKey !== draftContinuityScopeKey.value || workspaceDisposed) return;
    recoveryEntries.value = records || [];
    await recoveryVault.prepare(scope);
  } catch (error) {
    if (request === recoveryLoadSequence && scopeKey === draftContinuityScopeKey.value && !workspaceDisposed) recoveryError.value = error?.message || 'Browser recovery is unavailable. Server saving remains available.';
  }
}
async function reviewRecoveryCopy(record) {
  if (recoveryBusy.value || !workspaceOnline.value || isWorkspaceHydrating() || chartNoteReadOnly.value) {
    if (!workspaceOnline.value) recoveryError.value = 'Connect to the internet and sign in to unlock recovered text.';
    return;
  }
  const scope = draftContinuityScope(), scopeKey = JSON.stringify(scope), fingerprint = JSON.stringify(workspaceAuthoredText.value);
  recoveryBusy.value = true; recoveryError.value = ''; recoveryPreview.value = null;
  try {
    const result = await recoveryVault.unlock(scope, record);
    if (workspaceDisposed || scopeKey !== draftContinuityScopeKey.value) return;
    const text = cleanDraftText(result?.snapshot, { guided: true });
    if (!text) throw new Error('This recovery copy could not be verified. Your current text is unchanged.');
    recoveryPreview.value = { text, scopeKey, record, scope, snapshotFingerprint: result.snapshotFingerprint || null,
      captureKind: result.captureKind || record.captureKind || 'exact', serverChanged: result.serverChanged === true || result.baseRevision !== draftRevision.value, requestedFingerprint: fingerprint };
  } catch (error) {
    if (!workspaceDisposed && scopeKey === draftContinuityScopeKey.value) recoveryError.value = error?.response?.data?.error?.message || error?.message || 'Recovered text could not be unlocked. Your current note is unchanged.';
  } finally { if (scopeKey === draftContinuityScopeKey.value) recoveryBusy.value = false; }
}
async function discardRecoveryCopy(record) {
  if (recoveryBusy.value || !window.confirm('Permanently discard this browser recovery copy? This does not change the current or server-saved draft.')) return;
  const scope = draftContinuityScope(), scopeKey = JSON.stringify(scope);
  recoveryBusy.value = true;
  try {
    await recoveryVault.discard(scope, record);
    if (scopeKey !== draftContinuityScopeKey.value || workspaceDisposed) return;
    recoveryEntries.value = recoveryEntries.value.filter(item => item.id !== record.id);
    if (recoveryPreview.value?.record?.id === record.id) recoveryPreview.value = null;
  } catch (error) { if (scopeKey === draftContinuityScopeKey.value) recoveryError.value = error?.message || 'This recovery copy could not be discarded.'; }
  finally { if (scopeKey === draftContinuityScopeKey.value) recoveryBusy.value = false; }
}
async function useDraftText(text, { historyId = null, scopeKey, comparisonFingerprint, recoverySource = null } = {}) {
  if (scopeKey !== draftContinuityScopeKey.value || comparisonFingerprint !== JSON.stringify(workspaceAuthoredText.value)
    || chartNoteReadOnly.value || draftSourceUnreadable.value || currentDraftArchivedAt.value || isWorkspaceHydrating() || autosaveBusy || generating.value || approvingNote.value
    || narrivaServiceSaving.value || scrubbingIdentifiers.value
    || treatmentSummaryProviderSignedAt.value || draftSaveConflict.value || hasUnsavedChartEdits.value) return false;
  const clean = cleanDraftText(text, { guided: !historyId });
  if (!clean || (historyId && historyRestoreBlockedReason.value)) return false;
  const basePayload = JSON.parse(JSON.stringify(lastSavedDraftPayload || draftSavePayload().payload));
  cancelPendingAutosave(); autosaveRequested = false; applyingDraftText = true;
  pendingTextRestore.value = { historyId, scopeKey, basePayload, recoverySource };
  inputText.value = clean.inputText;
  const meta = { ...(outputObj.value?.meta || {}) };
  for (const key of Object.keys(meta)) if (/progressEvidence|generationReceipt|reviewToken|reviewId|reviewReceipt|quickSign|complianceReview|approvedReview|sectionOverrides|draftApproval|approvalToken|narrivaReview|narrivaPreflight/i.test(key)) delete meta[key];
  outputObj.value = { ...(outputObj.value || {}), meta, sections: clean.sections };
  if (clean.smartNotes && useCsNoteBuildPathway.value) csNoteBuildState.value = { ...csNoteBuildState.value, ...clean.smartNotes,
    startConfirmed: false, endConfirmed: false, participantsConfirmed: false, planAccepted: false };
  narrivaDraftApproval.value = null; pendingChartSignature = null; invalidateNarrivaReview();
  attestAccurateAndComplete.value = false; attestAiContentReviewed.value = false;
  draftSaveFailure.value = ''; approvalMessage.value = ''; approvalError.value = '';
  recoveryPreview.value = null;
  await nextTick(); applyingDraftText = false; cancelPendingAutosave();
  if (scopeKey === draftContinuityScopeKey.value) void captureWorkspaceRecovery();
  return true;
}
async function applySavedDraftText(value) { return useDraftText(value.text, value); }
async function applyRecoveryCopy({ comparisonFingerprint }) {
  const selected = recoveryPreview.value;
  if (!selected) return false;
  return useDraftText(selected.text, { scopeKey: selected.scopeKey, comparisonFingerprint, recoverySource: { record: selected.record, scope: selected.scope, snapshotFingerprint: selected.snapshotFingerprint } });
}
function onWorkspaceConnectivity() {
  workspaceOnline.value = navigator.onLine !== false;
  if (workspaceOnline.value && !isWorkspaceHydrating() && !pendingTextRestore.value) scheduleAutosave(0);
}


function isWorkspaceHydrating() {
  return workspaceHydrateDepth.value > 0;
}

function beginWorkspaceHydration() {
  cancelPendingAutosave();
  workspaceHydrateDepth.value += 1;
  draftAttendanceNotice.value = '';
}

function endWorkspaceHydration() {
  workspaceHydrateDepth.value = Math.max(0, workspaceHydrateDepth.value - 1);
  if (!workspaceHydrateDepth.value) {
    lastSavedAttendanceInput = String(inputText.value || '');
    lastSavedDraftId = draftId.value;
    lastSavedDraftPayload = JSON.parse(JSON.stringify(draftSavePayload().payload));
    lastSavedDraftFingerprint = draftPayloadFingerprint(lastSavedDraftPayload);
    draftSaveReceiptVersion.value++;
    draftSaveFailure.value = '';
    if (recoveryMounted) void loadWorkspaceRecovery();
    if (draftId.value && !lastSavedAt.value) lastSavedAt.value = 'Previously saved';
    if (signatureNavigationAllowed && signatureNavigationScope !== workspaceNavigationScope()) {
      // The signature belongs to the editor we just left. The next editor can
      // accept new typing while its review-status request is still in flight.
      signatureNavigationAllowed = false;
      signatureNavigationScope = '';
    }
  }
  cancelPendingAutosave();
}

function scheduleAutosave(delayMs = 600) {
  if (recoveryMounted && !applyingDraftText) void captureWorkspaceRecovery();
  if (pendingTextRestore.value || applyingDraftText) return;
  if (!canUseTool.value || isWorkspaceHydrating() || approvingNote.value || treatmentSummaryProviderSignedAt.value || draftSaveConflict.value || workspaceDisposed) return;
  if (autosaveDebounceTimer) clearTimeout(autosaveDebounceTimer);
  if(!autosaveQueuedAt)autosaveQueuedAt=Date.now();
  const waitMs=Date.now()-autosaveQueuedAt>=3000?0:delayMs;
  const seq = workQueueActivateSeq;
  const saveDraftId = draftId.value;
  autosaveDebounceTimer = setTimeout(() => {
    autosaveDebounceTimer = null;
    autosaveQueuedAt=0;
    if (isWorkspaceHydrating()) return;
    if (seq !== workQueueActivateSeq) return;
    if (saveDraftId && String(draftId.value || '') !== String(saveDraftId)) return;
    autosave();
  }, waitMs);
}

function cancelPendingAutosave() {
  autosaveQueuedAt=0;
  if (autosaveDebounceTimer) {
    clearTimeout(autosaveDebounceTimer);
    autosaveDebounceTimer = null;
  }
}

// Navigation must not invalidate a save's owner before its result is known.
// Browser recovery checkpoints are separate from an acknowledged server save.
const workspaceNavigationMessage = ref('');
const workspaceNavigationSaving = ref(false);
const pendingWorkspaceNavigation = ref(null);
const navigationKeepEditingButton = ref(null);
let workspaceDiscardPermit = null;
let signatureNavigationAllowed = false;
let signatureNavigationScope = '';
let approvedWorkspaceRoute = null;
const workspaceNavigationScope = () => JSON.stringify([
  draftLoadSeq, workQueueActivateSeq, effectiveClientId.value,
  noteAidAgencyId.value || currentAgencyId.value, authStore.user?.id
]);

function workspaceRouteApproval(fullPath) {
  return { fullPath, scope: workspaceNavigationScope(), fingerprint: workspaceNavigationFingerprint(), used: false };
}

function workspaceNavigationFingerprint() {
  return JSON.stringify({ draft: draftPayloadFingerprint(draftSavePayload().payload),
    guidedAnswers: useCsNoteBuildPathway.value ? csNoteBuildState.value : null });
}

function consumeWorkspaceRouteApproval(approval) {
  if (!approval || approval.used || approval.fullPath !== route.fullPath
    || hasUnsavedChartEdits.value || generating.value || scrubbingIdentifiers.value || narrivaServiceSaving.value
    || approval.scope !== workspaceNavigationScope()
    || approval.fingerprint !== workspaceNavigationFingerprint()) return false;
  approval.used = true;
  return true;
}

function hasAuthoredWorkspaceDraft(payload) {
  // Compose/render helpers add display-only text such as an empty risk summary.
  // Only the actual source sections/overrides establish new-note authorship.
  return hasAuthoredDraftPayload({ ...payload, outputJson: {
    ...payload.outputJson, sections: { ...(outputObj.value?.sections || {}), ...sectionOverrides }
  } });
}

function hasUnpersistedSmartNotesAnswers() {
  if (draftId.value || !useCsNoteBuildPathway.value) return false;
  const empty = createEmptyCsNoteBuildState();
  // Shared encounter values and suggestions may be populated without typing.
  const automaticFields = new Set(['startTime', 'endTime', 'participantsMode', 'participantsDetail',
    'telehealthRequired', 'interventionsProposed', 'planProposed']);
  return Object.entries(csNoteBuildState.value || {}).some(([key, value]) =>
    !automaticFields.has(key) && JSON.stringify(value) !== JSON.stringify(empty[key]));
}

function hasUnsavedWorkspaceDraft() {
  if (workspaceDisposed || isWorkspaceHydrating() || chartNoteReadOnly.value || props.demoPresentation) return false;
  if (signatureNavigationAllowed && approvingNote.value) return false;
  if (draftSaveConflict.value) return true;
  const { payload } = draftSavePayload();
  if (draftId.value && String(lastSavedDraftId) === String(draftId.value)) {
    return draftPayloadFingerprint(payload) !== lastSavedDraftFingerprint;
  }
  return hasAuthoredWorkspaceDraft(payload) || hasUnpersistedSmartNotesAnswers();
}

function keepEditingWorkspace() {
  pendingWorkspaceNavigation.value = null;
  workspaceNavigationMessage.value = '';
  workspaceDiscardPermit = null;
}

async function retryWorkspaceNavigation() {
  const pending = pendingWorkspaceNavigation.value;
  if (!pending || workspaceNavigationSaving.value || pending.scope !== workspaceNavigationScope()) return;
  pendingWorkspaceNavigation.value = null;
  if (pendingTextRestore.value) {
    await saveDraftNow();
    if (pendingTextRestore.value) { pendingWorkspaceNavigation.value = pending; return; }
  }
  await pending.resume();
}

async function discardWorkspaceChangesAndContinue() {
  const pending = pendingWorkspaceNavigation.value;
  if (!pending || workspaceNavigationSaving.value || autosaveBusy || generating.value || approvingNote.value
    || hasUnsavedChartEdits.value || pending.scope !== workspaceNavigationScope()) return;
  // The explicit button authorizes this one transition from this editor. Do not
  // change the saved fingerprint, fetch a revision, or mark local content saved.
  workspaceDiscardPermit = { key: pending.key, scope: pending.scope };
  pendingWorkspaceNavigation.value = null;
  workspaceNavigationMessage.value = '';
  cancelPendingAutosave();
  autosaveRequested = false;
  try { await pending.resume(); }
  finally { workspaceDiscardPermit = null; }
}

async function prepareWorkspaceNavigation(key, resume) {
  if (workspaceDisposed) return false;
  const scope = workspaceNavigationScope();
  if (workspaceDiscardPermit?.key === key && workspaceDiscardPermit.scope === scope) {
    workspaceDiscardPermit = null;
    return true;
  }
  if (signatureNavigationAllowed && approvingNote.value) return true;
  if (hasUnsavedChartEdits.value) {
    pendingWorkspaceNavigation.value = null;
    workspaceNavigationMessage.value = 'Save or cancel the presenting problem, diagnosis, or medication edits before leaving this note. Draft autosave does not save those chart changes.';
    return false;
  }
  if (generating.value || approvingNote.value || scrubbingIdentifiers.value || narrivaServiceSaving.value) {
    pendingWorkspaceNavigation.value = null;
    workspaceNavigationMessage.value = 'Wait for the current note operation to finish before leaving. Your note is still open.';
    return false;
  }
  if (workspaceNavigationSaving.value) return false;
  if (!hasUnsavedWorkspaceDraft() && !autosaveBusy) { cancelPendingAutosave(); keepEditingWorkspace(); return true; }
  workspaceNavigationSaving.value = true;
  pendingWorkspaceNavigation.value = null;
  workspaceNavigationMessage.value = 'Saving your latest note changes before continuing…';
  cancelPendingAutosave();
  autosaveRequested = false;
  const deadline = Date.now() + 10000;
  try {
    // A newer edit during a save must itself be acknowledged before navigation.
    // Bound retries so continuous typing or a missing save receipt cannot spin.
    for (let attempt = 0; attempt < 3; attempt++) {
      while (autosaveBusy && Date.now() < deadline && scope === workspaceNavigationScope()) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      if (scope !== workspaceNavigationScope() || workspaceDisposed) return false;
      if (autosaveBusy) {
        workspaceNavigationMessage.value = 'The draft is still saving. Keep this note open and try again after saving finishes.';
        return false;
      }
      if (!hasUnsavedWorkspaceDraft()) { keepEditingWorkspace(); return true; }
      if (draftSaveConflict.value) break;
      let timeout;
      const saved = await Promise.race([
        autosave(),
        new Promise(resolve => { timeout = setTimeout(() => resolve(false), Math.max(0, deadline - Date.now())); })
      ]).finally(() => clearTimeout(timeout));
      if (scope !== workspaceNavigationScope() || workspaceDisposed) return false;
      if (autosaveBusy) {
        workspaceNavigationMessage.value = 'The draft is still saving. Keep this note open and try again after saving finishes.';
        return false;
      }
      if (!saved) break;
    }
    if (!hasUnsavedWorkspaceDraft()) { keepEditingWorkspace(); return true; }
    workspaceNavigationMessage.value = (draftSaveConflict.value || approvalError.value
      || 'Your latest note changes have not been saved.')
      + ' You are still in this note. Keep editing, try saving again, or explicitly discard the unsaved note changes to continue.';
    pendingWorkspaceNavigation.value = { key, scope, resume };
    workspaceNavigationSaving.value = false;
    await nextTick();
    navigationKeepEditingButton.value?.focus();
    return false;
  } finally {
    workspaceNavigationSaving.value = false;
  }
}

function warnBeforeWorkspaceUnload(event) {
  if (workspaceDisposed || props.demoPresentation || signatureNavigationAllowed) return;
  if (!hasUnsavedChartEdits.value && !hasUnsavedWorkspaceDraft() && !autosaveBusy && !generating.value) return;
  event.preventDefault();
  event.returnValue = '';
}

function dropMissingDraftFromUi(goneId) {
  const gone = String(goneId || '');
  if (!gone) return;
  recentDrafts.value = (recentDrafts.value || []).filter((d) => String(d.id) !== gone);
  if (String(draftId.value || '') === gone) draftId.value = null;
  workQueueItems.value = (workQueueItems.value || []).map((row) =>
    String(row.draftId || '') === gone ? { ...row, draftId: null } : row
  );
  persistWorkQueue();
}

const looksEncryptedEnvelope = (raw) => {
  try {
    const parsed = JSON.parse(String(raw || ''));
    return !!(parsed && parsed._enc === true);
  } catch {
    return false;
  }
};

const unwrapDraftText = (raw) => {
  if (raw == null) return '';
  const s = String(raw);
  if (!looksEncryptedEnvelope(s)) return s;
  // Encrypted empty / failed-decrypt envelopes should never appear in the editor.
  try {
    const parsed = JSON.parse(s);
    if (!parsed?.ciphertext) return '';
  } catch {
    return '';
  }
  return '';
};

// Recording state
const recording = ref(false);
const recordingBusy = ref(false);
const audioBlob = ref(null);
const audioMimeType = ref('');
const audioDurationSeconds = ref(0);
let mediaRecorder = null;
let mediaStream = null;
let audioChunks = [];
let speechRecognition = null;
const speechSupported = ref(false);
const transcribing = ref(false);
const liveTranscript = ref('');

const speakVisualizerCanvasEl = ref(null);
const recordingStartedAt = ref(null);
const speakRecordingSeconds = ref(0);
let audioAnalyser = null;
let audioAnalyserContext = null;
let visualizerRafId = 0;
let visualizerData = null;
let visualizerTick = 0;

const speakRecordingTimeLabel = computed(() => {
  const total = Math.max(0, speakRecordingSeconds.value);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
});

function stopVisualizerLoop() {
  if (visualizerRafId) {
    cancelAnimationFrame(visualizerRafId);
    visualizerRafId = 0;
  }
}

function stopSpeakAudioAnalyser() {
  recordingStartedAt.value = null;
  speakRecordingSeconds.value = 0;
  teardownSpeakAudioAnalyserOnly();
}

function teardownSpeakAudioAnalyserOnly() {
  try {
    if (audioAnalyserContext && audioAnalyserContext.state !== 'closed') {
      audioAnalyserContext.close();
    }
  } catch {
    // ignore
  }
  audioAnalyserContext = null;
  audioAnalyser = null;
  visualizerData = null;
}

function stopSpeakVisualizer() {
  stopVisualizerLoop();
  stopSpeakAudioAnalyser();
}

function resizeSpeakCanvas(canvas) {
  const host = canvas.parentElement;
  if (!host) return;
  const rect = host.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(rect.width * dpr));
  const height = Math.max(1, Math.floor(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
  }
}

function drawSpeakVisualizer() {
  const canvas = speakVisualizerCanvasEl.value;
  if (!canvas) {
    visualizerRafId = 0;
    return;
  }
  if (inputMode.value !== 'speak' && !recording.value) {
    visualizerRafId = 0;
    return;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    visualizerRafId = 0;
    return;
  }

  resizeSpeakCanvas(canvas);
  const w = canvas.width;
  const h = canvas.height;
  const dpr = window.devicePixelRatio || 1;
  ctx.clearRect(0, 0, w, h);

  if (recordingStartedAt.value) {
    speakRecordingSeconds.value = Math.floor((Date.now() - recordingStartedAt.value) / 1000);
  }

  const barCount = 42;
  const gap = 3 * dpr;
  const barWidth = Math.max(2 * dpr, (w - gap * (barCount - 1)) / barCount);
  visualizerTick += recording.value ? 0.12 : 0.05;

  if (recording.value && audioAnalyser && visualizerData) {
    audioAnalyser.getByteFrequencyData(visualizerData);
  }

  for (let i = 0; i < barCount; i += 1) {
    let amplitude = 0.1;
    if (recording.value && visualizerData) {
      const idx = Math.min(visualizerData.length - 1, Math.floor((i / barCount) * visualizerData.length));
      amplitude = Math.max(0.08, visualizerData[idx] / 255);
    } else {
      amplitude = 0.08 + 0.07 * Math.sin(visualizerTick + i * 0.32);
    }

    const barH = Math.max(6 * dpr, amplitude * h * 0.62);
    const x = i * (barWidth + gap);
    const y = (h - barH) / 2;
    const gradient = ctx.createLinearGradient(0, y, 0, y + barH);
    gradient.addColorStop(0, recording.value ? '#99f6e4' : '#a7f3d0');
    gradient.addColorStop(1, recording.value ? '#0f766e' : '#14b8a6');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
    } else {
      ctx.rect(x, y, barWidth, barH);
    }
    ctx.fill();
  }

  visualizerRafId = requestAnimationFrame(drawSpeakVisualizer);
}

function startSpeakVisualizerIdle() {
  stopVisualizerLoop();
  if (inputMode.value !== 'speak') return;
  visualizerRafId = requestAnimationFrame(drawSpeakVisualizer);
}

function startSpeakVisualizer(stream) {
  teardownSpeakAudioAnalyserOnly();
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && stream) {
      audioAnalyserContext = new AudioCtx();
      const source = audioAnalyserContext.createMediaStreamSource(stream);
      audioAnalyser = audioAnalyserContext.createAnalyser();
      audioAnalyser.fftSize = 128;
      audioAnalyser.smoothingTimeConstant = 0.78;
      visualizerData = new Uint8Array(audioAnalyser.frequencyBinCount);
      source.connect(audioAnalyser);
    }
  } catch {
    // Visualizer falls back to idle animation if analyser setup fails.
  }
  startSpeakVisualizerIdle();
}

// Output state
const generating = ref(false);
const generateError = ref('');
const outputObj = ref(null);
const finalizedNarriva = computed(() => noteWriterMode.value === 'narriva'
  && !!sessionClinicalSessionId.value && !!outputObj.value?.meta?.generationReceipt);
const revisionInstruction = ref('');
const newNoteMenuOpen = ref(false);
const configExpanded = ref(true); // kept for draft load compatibility; wizard uses noteWizardStep
const dateOfServiceInputEl = ref(null);
const initialsInputEl = ref(null);
const approvalMessage = ref('');
const approvalError = ref('');
const approvingNote = ref(false);
const medicalBillingFlags = computed(() => {
  const aid = Number(noteAidAgencyId.value || 0);
  const list = [
    ...(agencyStore.userAgencies || []),
    ...(agencyStore.agencies || [])
  ];
  const match = aid ? list.find((a) => Number(a?.id) === aid) : null;
  const agency = match || agencyStore.currentAgency;
  return parseAgencyFeatureFlags(agency?.feature_flags || agency?.featureFlags);
});
const serverTranscribing = ref(false);
const serverTranscribeError = ref('');
const SERVER_TRANSCRIBE_MIN_SECONDS = 75;

// Recent drafts (sidebar)
const showRecent = ref(true);
const recentLoading = ref(false);
const recentError = ref('');
const recentDrafts = ref([]);
const signedNoteSessions = ref([]);
const selectedDraftIds = ref([]);
const deletingDrafts = ref(false);

const STATIC_COMMON_CODES = [
  // QBHA
  'H0023',
  'H0025',
  'H2014',
  'H2015',
  'H2016',
  'H2017',
  'H2018',
  'H2021',
  'H2022',
  'S9454',
  '97535',
  // Bachelor+
  'H0004',
  'H0031',
  'H0032',
  'H2033',
  'T1017',
  // Common psychotherapy/intake codes in your agent set
  'H0002',
  '90791',
  '90832',
  '90834',
  '90837',
  '90839',
  '90846',
  '90847',
  // Supervision accrual codes used elsewhere in the system
  '99414',
  '99416'
];

const HIDDEN_ADDON_CODES = HIDDEN_NOTE_AID_CODES;
const NOTE_TYPE_GROUPS = NOTE_TYPE_CODE_GROUPS;

const includeAfterHours99051 = ref(false);
/** Once the clinician clears 99051, do not re-force it from weekend/after-hours heuristics. */
const afterHours99051UserDismissed = ref(false);
const billingAddons = ref([]);
const billingPrimaryUnits = ref(1);
const billingRulesBanner = ref('');
const serviceCodeChangedAfterGenerate = ref(false);
const lastGeneratedServiceCode = ref('');
/** Add-on codes seeded from the schedule appointment / office event (e.g. 99051). */
const scheduleSeededAddonCodes = ref([]);
/** True after AI generate produced output that must be reviewed before sign. */
const aiContentGenerated = ref(false);
const attestAiContentReviewed = ref(false);

const morning99051NeedsReview=computed(()=>evaluate99051Schedule({startAt:sessionScheduledStart.value,timeZone:sessionSourceTimezone.value}).reason==='weekday_morning_start');
const afterHoursScheduleEligible=computed(()=>shouldSuggest99051(sessionScheduledStart.value,{timeZone:sessionSourceTimezone.value,primaryCode:actualServiceCode.value,metadata:outputObj.value?.meta}));
const noteAidAddonMenuOptions = computed(() => [{ code: '90785', label: '90785 — Interactive complexity' }]);

function onAfterHours99051Change() {
  if(!afterHoursScheduleEligible.value)includeAfterHours99051.value=false;
  if (!includeAfterHours99051.value) afterHours99051UserDismissed.value = true;
  else afterHours99051UserDismissed.value = false;
  applyBillingRulesForCurrentSession({ announce: true });
}

function maybeSuggestAfterHours99051() {
  if (!afterHoursScheduleEligible.value || afterHours99051UserDismissed.value || includeAfterHours99051.value) return;
  // Only auto-include when the schedule booking explicitly seeded 99051.
  // Weekend/after-hours is a suggestion via the toggle/menu — do not force onto every claim.
  if (scheduleSeededAddonCodes.value.includes('99051')) {
    includeAfterHours99051.value = true;
  }
}

function toggleManualAddonCode(codeRaw) {
  const code = String(codeRaw || '').trim().toUpperCase();
  if (!code) return;
  if(linkedServiceRelationship(code)?.isAddon){applyBillingRulesForCurrentSession({announce:true});return;}
  if (code === '90785') {
    includeInteractiveComplexity.value = !includeInteractiveComplexity.value;
    onInteractiveComplexityChange();
    return;
  }
  if (code === '99051') {
    return;
  }
  const exists = billingAddons.value.some((a) => String(a.code || '').toUpperCase() === code);
  if (exists) {
    billingAddons.value = billingAddons.value.filter((a) => String(a.code || '').toUpperCase() !== code);
  } else {
    billingAddons.value = [...billingAddons.value, { code, units: 1 }];
  }
  applyBillingRulesForCurrentSession({ announce: true });
}

function applyBillingRulesForCurrentSession({ announce = false } = {}) {
  const primary = String(actualServiceCode.value || selectedServiceCode.value || '').trim().toUpperCase();
  if (!primary || primary === '__OTHER__') return;
  if(!afterHoursScheduleEligible.value)includeAfterHours99051.value=false;
  maybeSuggestAfterHours99051();
  const resolved = resolveNoteAidBillingCodes({
    primaryCode: primary,
    durationMinutes: sessionDurationMinutes.value,
    includeInteractiveComplexity: includeInteractiveComplexity.value,
    includeAfterHours99051: includeAfterHours99051.value,
    sessionStartAt: sessionScheduledStart.value || null,
    timeZone:sessionSourceTimezone.value || null,
    metadata:outputObj.value?.meta
  });
  includeAfterHours99051.value = (resolved.addons || []).some(addon => addon.code === '99051');
  billingAddons.value = mergeScheduleSeededAddons(
    resolved.addons || [],
    scheduleSeededAddonCodes.value.filter((c) => {
      // Seeded 99051 only sticks when after-hours is opted in (or not dismissed yet / suggested).
      if (c === '99051') return afterHoursScheduleEligible.value;
      return true;
    })
  );
  billingPrimaryUnits.value = Number.isFinite(resolved.primaryUnits) ? resolved.primaryUnits : 1;
  if (primary === '90839' && resolved.switchedFrom && resolved.primaryCode !== primary) {
    selectedServiceCode.value = resolved.primaryCode;
    otherServiceCode.value = '';
  }
  if (!resolved.allow90785 && includeInteractiveComplexity.value) {
    includeInteractiveComplexity.value = false;
  }
  const warnings = (resolved.warnings || []).filter(Boolean);
  if ((announce || resolved.billingReviewRequired) && warnings.length) {
    billingRulesBanner.value = warnings.join(' ');
    sessionCodeSwitchBanner.value = warnings[0] || sessionCodeSwitchBanner.value;
  } else if (!warnings.length) {
    billingRulesBanner.value = '';
  }
}

function seedScheduleAddonCodes(codes = []) {
  const next = (Array.isArray(codes) ? codes : [])
    .map((c) => String(c || '').trim().toUpperCase())
    .filter(Boolean);
  scheduleSeededAddonCodes.value = [...new Set(next)];
  afterHours99051UserDismissed.value = false;
  if (scheduleSeededAddonCodes.value.includes('99051') && afterHoursScheduleEligible.value) {
    includeAfterHours99051.value = true;
  }
  applyBillingRulesForCurrentSession({ announce: false });
}

async function loadAgencyNoteAidCatalog() {
  const agencyId = Number(noteAidAgencyId.value || currentAgencyId.value || agencyStore.currentAgencyId || 0);
  if (!agencyId) {
    agencyNoteAidCatalog.value = {
      settings: [],
      assignments: [],
      customAids: [],
      peopleScopedCatalogIds: [],
      peopleScopedCustomIds: []
    };
    return;
  }
  try {
    const { data } = await api.get('/note-aid/catalog', {
      params: { agencyId },
      skipGlobalLoading: true
    });
    agencyNoteAidCatalog.value = {
      settings: data?.settings || [],
      assignments: data?.assignments || [],
      customAids: data?.customAids || [],
      peopleScopedCatalogIds: data?.peopleScopedCatalogIds || [],
      peopleScopedCustomIds: data?.peopleScopedCustomIds || []
    };
  } catch {
    // Catalog settings are optional; fall back to built-in defaults.
  }
}

const SERVICE_CODE_DESCRIPTIONS = {
  '90791': 'Psychiatric diagnostic intake/assessment.',
  '90832': 'Individual therapy, 16-37 minutes.',
  '90834': 'Individual therapy, 38-52 minutes.',
  '90837': 'Individual therapy, 53+ minutes.',
  '90839': 'Crisis psychotherapy.',
  '90846': 'Family therapy without client present.',
  '90847': 'Family/couples therapy with client present.',
  'H0002': 'Behavioral health screening.',
  'H0004': 'Individual counseling/therapy tied to plan goals.',
  'H0023': 'Behavioral health outreach and engagement.',
  'H0025': 'Behavioral health prevention education.',
  'H0031': 'Clinical assessment and treatment recommendations.',
  'H0032': 'Treatment/service plan development and updates.',
  'H2014': 'Skills training/development and community support.',
  'H2015': 'Comprehensive community support (children/adolescents).',
  'H2016': 'H2015 extended/day-format variant.',
  'H2017': 'Psychosocial rehab/add-on support (per policy/catalog).',
  'H2018': 'Psychosocial rehab extended support (per policy/catalog).',
  'H2021': 'Wrap-around/community-based support services.',
  'H2022': 'H2021 extended/day-format variant.',
  'H2033': 'Intensive home/family/community treatment.',
  'T1017': 'Case management and care coordination.',
  'S9454': 'Stress management education class.',
  '97535': 'Self-care/home-management training.',
  '99414': 'Supervision accrual/support code.',
  '99416': 'Supervision accrual/support code (extended).'
};

// Allow manual entry if a code isn't listed; backend still enforces eligibility.
const canUseOtherCode = computed(() => !selectedClientId.value);

function serviceCodeVisible(code) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return true;
  const restricted = new Set((restrictedServiceCodes.value || []).map((item) => String(item || '').toUpperCase()));
  const granted = new Set((grantedServiceCodes.value || []).map((item) => String(item || '').toUpperCase()));
  return !restricted.has(normalized) || granted.has(normalized);
}

const rawEligibleServiceCodes = computed(() => {
  const raw = eligibleServiceCodes.value;
  const list = Array.isArray(raw) ? raw : STATIC_COMMON_CODES;
  const granted = new Set((grantedServiceCodes.value || []).map((item) => String(item || '').trim().toUpperCase()).filter(Boolean));
  const visible = list
    .map((code) => String(code || '').trim().toUpperCase())
    .filter((code) => code && !linkedServiceRelationship(code)?.isAddon && serviceCodeVisible(code));
  granted.forEach((code) => {
    if (!selectedClientId.value && code && !visible.includes(code)) visible.push(code);
  });
  return Array.from(new Set(visible)).sort();
});

/** @deprecated use noteTypeOptions — kept for any legacy references */
const serviceCodeOptions = computed(() => rawEligibleServiceCodes.value);

const serviceCodeDescription = (code) => SERVICE_CODE_DESCRIPTIONS[String(code || '').trim().toUpperCase()] || '';
const serviceCodeOptionLabel = (code) => {
  const normalized = String(code || '').trim().toUpperCase();
  const desc = serviceCodeDescription(normalized);
  return desc ? `${normalized} — ${desc}` : normalized;
};

const noteTypeOptions = computed(() => {
  const available = new Set(rawEligibleServiceCodes.value);
  const used = new Set();
  const options = [];

  for (const g of NOTE_TYPE_GROUPS) {
    const present = g.codes.filter((c) => available.has(c));
    if (!present.length) continue;
    present.forEach((c) => used.add(c));
    const primary = present.includes(g.primary) ? g.primary : present[0];
    options.push({
      value: g.id,
      label: g.label,
      codes: present,
      primary
    });
  }

  for (const code of rawEligibleServiceCodes.value) {
    if (used.has(code) || HIDDEN_ADDON_CODES.has(code)) continue;
    options.push({
      value: code,
      label: serviceCodeOptionLabel(code),
      codes: [code],
      primary: code
    });
  }
  return options;
});

const noteTypePrimaryCode = (selection) => {
  const v = String(selection || '').trim();
  if (!v || v === '__other__') return '';
  const opt = (noteTypeOptions.value || []).find((o) => o.value === v);
  if (opt?.primary) return opt.primary;
  const group = NOTE_TYPE_GROUPS.find((g) => g.id === v);
  if (group) return group.primary;
  return v.toUpperCase();
};

/** Declared before any watch/computed that reads it (avoids TDZ white screen). */
const actualServiceCode = computed(() => {
  if(isTerminationAid.value)return '';
  if (selectedServiceCode.value === '__other__') return String(otherServiceCode.value || '').trim().toUpperCase();
  const fromPicker = noteTypePrimaryCode(selectedServiceCode.value);
  if (fromPicker) return fromPicker;
  const aidCode = String(selectedAid.value?.serviceCode || '').trim().toUpperCase();
  if (aidCode) return aidCode;
  if (selectedAid.value?.codeGroupId) {
    const g = NOTE_TYPE_GROUPS.find((x) => x.id === selectedAid.value.codeGroupId);
    if (g?.primary) return g.primary;
  }
  return '';
});

function aidIsEligible(aid) {
  if (!aid || RETIRED_NOTE_AID_IDS.has(aid.id)) return false;
  if (Array.isArray(planPathways.value) && ['psychotherapy_plan','h0004_plan','tpt_plan'].includes(aid.id)
    && !planPathways.value.some(pathway => pathway.id === aid.id)) return false;
  if (!aidIsVisibleForTiers(aid, derivedTier.value)) return false;
  const available = new Set(rawEligibleServiceCodes.value);
  const code = String(aid.serviceCode || '').toUpperCase();
  if (!code) return true;
  if (!serviceCodeVisible(code)) return false;
  if (HIDDEN_ADDON_CODES.has(code)) return false;
  if (!Array.isArray(eligibleServiceCodes.value)) return true;
  if (!available.size) return !selectedClientId.value;
  if (available.has(code)) return true;
  if (aid.codeGroupId) {
    const g = NOTE_TYPE_GROUPS.find((x) => x.id === aid.codeGroupId);
    return !!(g && g.codes.some((c) => available.has(c)));
  }
  return !selectedClientId.value;
}

const aidsForSelectedCategory = computed(() => {
  const cat = noteAidCategories.value.find((c) => c.id === selectedNoteCategory.value);
  if (!cat) return [];
  return (cat.aids || []).filter((aid) => aidIsEligible(aid));
});

const selectedAidGuidance = computed(() => String(selectedAid.value?.guidance || '').trim());
const selectedAidForcesAutoSelect = computed(() => false); // Legacy aid IDs remain readable without automatic billing changes.
const selectedCategoryLabel = computed(() => {
  const cat = noteAidCategories.value.find((c) => c.id === selectedNoteCategory.value);
  return cat?.label || '';
});
/** Show aid library when user is picking a tool (create new or change tool). */
const showAidPicker = ref(false);
const amendmentParentNoteId = ref(null);

const hasOpenNote = computed(() => {
  if (isEmbedded.value) return true;
  return !!(
    draftId.value
    || String(selectedAidId.value || '').trim()
    || activeWorkQueueItemId.value
    || signedNoteViewerId.value
    || viewingChartNote.value
  );
});

const showStartPage = computed(() => !isEmbedded.value && !hasOpenNote.value && !showAidPicker.value && !showActualSessionPicker.value);

/** @deprecated use showAidPicker */
const showLibraryPanel = computed(() => showAidPicker.value);
const minimalClientChartReady = computed(() =>
  !!effectiveClientId.value && !loadingClientPlan.value && !loadingIntake.value
  && (planOnFile.value || (demographicsOnFile.value && intakeOnFile.value && !!primaryChartDiagnosis.value))
);

/** Avoid re-POSTing setup-complete for the same client in one session. */
const noteAidSetupPromotedIds = new Set();

async function promoteNoteAidClientIfSetupComplete() {
  if (props.demoPresentation) return;
  const cid = Number(effectiveClientId.value || 0);
  if (!cid || !minimalClientChartReady.value || signedNoteViewerId.value || chartNoteReadOnly.value || openingInitialSelection.value) return;
  const source = String(selectedClient.value?.source || '').toUpperCase();
  if (source !== 'NOTE_AID_MINIMAL') return;
  if (noteAidSetupPromotedIds.has(cid)) return;
  noteAidSetupPromotedIds.add(cid);
  try {
    const res = await api.post(`/clients/${cid}/note-aid-setup-complete`, {}, { skipGlobalLoading: true });
    const client = res?.data?.client;
    if (client && Number(selectedClient.value?.id) === cid) {
      selectedClient.value = {
        ...selectedClient.value,
        ...normalizeNoteAidClientRow(client, agencyLookup.value),
        status: client.status || selectedClient.value.status,
        client_status_key: client.client_status_key || client.status_key || selectedClient.value.client_status_key
      };
    }
  } catch (e) {
    noteAidSetupPromotedIds.delete(cid);
    console.warn('Note Workspace setup promote failed:', e?.response?.data?.error?.message || e.message);
  }
}

watch(
  [minimalClientChartReady, effectiveClientId],
  ([complete]) => {
    if (complete) promoteNoteAidClientIfSetupComplete();
  },
  { flush: 'post' }
);

const startPageClientLabel = computed(() => {
  if (selectedClient.value?.full_name || selectedClient.value?.name) {
    return selectedClient.value.full_name || selectedClient.value.name;
  }
  return 'none selected';
});

const workspaceTitle = computed(() =>
  selectedAid.value?.label
  || (outputObj.value?.meta?.source === 'session_recording' ? 'Session Recording' : 'Note')
);

const quickSessionServiceLabel = computed(() => actualServiceCode.value || '—');

const sessionDurationHint = computed(() => {
  if (chartNoteReadOnly.value) return '';
  const code = actualServiceCode.value || '';
  if (code === 'H0002') return 'Record the screening date and determination of fit for services. No therapy appointment or default session duration is required.';
  const def = defaultDurationMinutesForServiceCode(code);
  if (showSessionContextStrip.value || sessionScheduledStart.value || sessionScheduledEnd.value) {
    return 'Confirm the documented start time, end time, and duration.';
  }
  return `Default ${def} min${code ? ` for ${code}` : ''}. Start and end are optional when no appointment is linked.`;
});

function noteSessionInstant(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(+value) ? null : value.toISOString();
  const raw = String(value).replace(' ', 'T');
  return /(?:Z|[+-]\d\d:\d\d)$/.test(raw) ? raw : `${raw}Z`;
}

function isoToLocalTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-GB', { timeZone: sessionSourceTimezone.value || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  } catch {
    return '';
  }
}

function applySessionTimingDefaults({ force = false } = {}) {
  // Calendar times are defaults for a new note. An authored draft's documented
  // duration and local times remain its own metadata when it is reopened.
  const actual = recordedTreatmentTime.value?.sessionId === Number(sessionClinicalSessionId.value) ? recordedTreatmentTime.value : null;
  if (actual && (force || !sessionStartTimeLocal.value || !sessionDurationMinutes.value)) {
    sessionStartTimeLocal.value = isoToLocalTime(actual.startAt);
    sessionEndTimeLocal.value = isoToLocalTime(actual.endAt);
    sessionDurationMinutes.value = actual.durationMinutes;
    return;
  }
  if (sessionScheduledStart.value && (force || !sessionStartTimeLocal.value)) {
    sessionStartTimeLocal.value = isoToLocalTime(sessionScheduledStart.value);
  }
  if (force || sessionDurationMinutes.value == null || sessionDurationMinutes.value === '') {
    const a = new Date(sessionScheduledStart.value || '');
    const b = new Date(sessionScheduledEnd.value || '');
    const minutes = Math.round((b.getTime() - a.getTime()) / 60000);
    sessionDurationMinutes.value = Number.isFinite(minutes) && minutes > 0
      ? minutes : sessionClinicalSessionId.value ? null : defaultDurationMinutesForServiceCode(actualServiceCode.value);
  }
  if (force && scheduledEncounterTiming.value) sessionEndTimeLocal.value = scheduledEncounterTiming.value.end;
  ensureSessionEndFromDuration();
}

const scheduledEncounterTiming = computed(() => {
  const start = isoToLocalTime(sessionScheduledStart.value);
  const end = isoToLocalTime(sessionScheduledEnd.value);
  const minutes = Math.round((new Date(sessionScheduledEnd.value || '') - new Date(sessionScheduledStart.value || '')) / 60000);
  return start && end && minutes > 0 ? { start, end, minutes } : null;
});
const scheduledTimingDiffers = computed(() => {
  const timing = scheduledEncounterTiming.value;
  return timing && sessionStartTimeLocal.value && sessionEndTimeLocal.value
    && (timing.start !== sessionStartTimeLocal.value || timing.end !== sessionEndTimeLocal.value || timing.minutes !== Number(sessionDurationMinutes.value));
});
function restoreScheduledEncounterTiming() {
  applySessionTimingDefaults({ force: true });
  scheduleAutosave(250);
}

function collapseSidebarsForNote() {
  libraryExpanded.value = false;
  if (props.demoPresentation?.keepSidebarsOpen) return;
  libraryCollapsed.value = true;
  workQueueCollapsed.value = true;
}

watch(hasOpenNote, (open) => {
  if (open && !isEmbedded.value) {
    collapseSidebarsForNote();
    if (!signedNoteViewerId.value) noteWizardStep.value = 2;
    nextTick(() => applySessionTimingDefaults({ force: sessionDurationMinutes.value == null }));
  }
});

async function beginCreateNote() {
  if (!await startNewNote()) return;
  showAidPicker.value = false;
  showActualSessionPicker.value = true;
  const query = { ...route.query };
  for (const key of ['clientId', 'client_id', 'clinicalSessionId', 'clinical_session_id', 'officeEventId', 'office_event_id', 'appointmentId', 'billingEncounterId', 'sourceTimezone', 'scheduledStart', 'scheduledEnd', 'workQueueId', 'draftId', 'draft_id', 'noteId', 'clinicalNoteId', 'clinical_note_id', 'serviceCode', 'service_code', 'dateOfService', 'launchIntent']) delete query[key];
  await router.replace({ query }).catch(() => {});
}

function cancelActualSessionPicker() {
  showActualSessionPicker.value = false;
  if (needsActualProgressSession.value) {
    selectedAidId.value = '';
    selectedNoteCategory.value = '';
    selectedServiceCode.value = '';
    otherServiceCode.value = '';
  }
}

function cancelAidPicker() {
  showAidPicker.value = false;
}

const workspaceOrigin = typeof window !== 'undefined' ? window.history.state?.back : null;
const noteIsOpen = computed(() => !!(draftId.value || selectedAidId.value || activeWorkQueueItemId.value || signedNoteViewerId.value || intakePlanWork.value));
async function backFromClinicalWorkspace() {
  if (noteIsOpen.value) {
    if (!await closeNoteWorkspace()) return;
    await router.replace({ path: route.path, query: {} });
    return;
  }
  await router.push(clinicalReturnPath({ previous: workspaceOrigin, current: route.fullPath, slug: route.params.organizationSlug }));
}

async function closeNoteWorkspace() {
  if (!await prepareWorkspaceNavigation('close', closeNoteWorkspace)) return false;
  draftLoadSeq += 1;
  const closingIntakePlan = !!intakePlanWork.value;
  showTreatmentPlanWriterModal.value = false;
  showActualSessionPicker.value = false;
  unlinkedWorkItem.value = null;
  showPlanImportReview.value = false;
  closeSupervisorReview();
  cancelPendingAutosave();
  amendmentParentNoteId.value = null;
  draftId.value = null;
  viewingChartNote.value = null;
  clearSignedNoteViewer();
  selectedAidId.value = '';
  selectedNoteCategory.value = '';
  activeWorkQueueItemId.value = null;
  csNoteBuildState.value = createEmptyCsNoteBuildState();
  outputObj.value = null;
  inputText.value = '';
  revisionInstruction.value = '';
  approvalMessage.value = '';
  approvalError.value = '';
  archiveMessage.value = '';
  generateError.value = '';
  participantsPresenceDismissed.value = false;
  sessionParticipantsDetail.value = '';
  sessionStartTimeLocal.value = '';
  sessionEndTimeLocal.value = '';
  sessionDurationMinutes.value = null;
  attestAccurateAndComplete.value = false;
  attestMedicallyNecessary.value = false;
  showAidPicker.value = false;
  noteWizardStep.value = 1;
  sidebarTab.value = DOC_STATUS.STARTED;
  selectedClientId.value = null;
  selectedClient.value = null;
  resetClientClinicalContext();
  if (closingIntakePlan) {
    const query = { ...route.query };
    for (const key of ['workQueueId', 'clientId', 'dateOfService', 'launchIntent']) delete query[key];
    await router.replace({ query }).catch(() => {});
  } else {
    await clearDraftFromRouteQuery();
    syncRouteNoteClient(null);
  }
  return true;
}

const libraryUserId = computed(() => authStore.user?.id || null);

async function openRequestedNoteVersion(request) {
  if (Number(request?.clinicalNoteId) !== Number(signedNoteViewerId.value)) return;
  await signedNoteDetail.value?.openRevision(request.revisionId);
  scrollToSignedNoteVersions();
}
async function beginAmendmentFromSignedNote() {
  await signedNoteDetail.value?.openCorrection();
  scrollToSignedNoteVersions();
}
function scrollToSignedNoteVersions() {
  if (!signedNoteViewerId.value) return;
  const section = document.getElementById(`immutable-note-versions-${signedNoteViewerId.value}`);
  section?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
}
const showInteractiveComplexityOption = computed(() => {
  if (!aidAllowsInteractiveComplexity(selectedAid.value)) return false;
  const code = String(actualServiceCode.value || '').toUpperCase();
  const resolved = resolveNoteAidBillingCodes({
    primaryCode: code,
    durationMinutes: sessionDurationMinutes.value,
    includeInteractiveComplexity: true,
    includeAfterHours99051: includeAfterHours99051.value,
    sessionStartAt: sessionScheduledStart.value || null,
    timeZone:sessionSourceTimezone.value || null,
    metadata:outputObj.value?.meta
  });
  return !!resolved.allow90785;
});
const showAfterHours99051Option = computed(() => {
  const code = String(actualServiceCode.value || selectedServiceCode.value || '').toUpperCase();
  if (!code || HIDDEN_NOTE_AID_CODES.has(code)) return false;
  // Offer toggle whenever a billable progress/intake session is being documented.
  return afterHoursScheduleEligible.value && !!selectedAid.value && aidKind(selectedAid.value) !== 'plan';
});
const libraryCategories = computed(() => {
  let filtered = (noteAidCategories.value || []).map((cat) => ({
    ...cat,
    aids: (cat.aids || []).filter((aid) => aidIsEligible(aid))
  })).filter((cat) => cat.aids.length);
  const kindGate = String(props.embedInitialKind || '').trim().toLowerCase();
  if (kindGate) {
    filtered = filtered
      .map((cat) => ({
        ...cat,
        aids: (cat.aids || []).filter((aid) => {
          const k = String(aidKind(aid) || aid?.kind || '').toLowerCase();
          if (kindGate === 'missed_appointment') {
            return k.includes('miss') || k.includes('no_show') || /missed|no-show/i.test(String(aid?.label || ''));
          }
          if (kindGate === 'treatment_summary') {
            return k.includes('summary') || k === 'treatment_summary';
          }
          if (kindGate === 'treatment_plan' || kindGate === 'plan') {
            return k === 'plan' || k.includes('treatment_plan') || k.includes('plan');
          }
          return k === kindGate || k.includes(kindGate);
        })
      }))
      .filter((cat) => cat.aids.length);
  }
  return orderNoteAidCategoriesForHcbs(filtered, hcbsCategory.value);
});
const quickWorkspaceAids = computed(() => libraryCategories.value.flatMap(category => category.aids
  .filter(aid => ['code_decider', 'diagnosis'].includes(aid.id))
  .map(aid => ({ aid, categoryId: category.id }))));
/** Explicit gem/tool from the Aid picker — this is how we reuse the working Gemini Gem prompts in-app. */
const selectedToolId = computed(() => {
  if (forceAutoSelect.value || selectedAidForcesAutoSelect.value || autoSelectCode.value) {
    return 'clinical_code_decider';
  }
  return String(selectedAid.value?.toolId || '').trim();
});

/** Tool id used to gate + run generation — falls back to billing code when aid metadata is thin. */
const resolveGenerateToolId = computed(() => {
  if (isTerminationAid.value) return 'clinical_termination';
  if (narrivaMappingsLoaded.value && actualServiceCode.value && !isClientChartAid.value) return mappedNarrivaTool.value || '';
  if (forceAutoSelect.value || selectedAidForcesAutoSelect.value || autoSelectCode.value) {
    return 'clinical_code_decider';
  }
  const fromAid = String(selectedAid.value?.toolId || '').trim();
  if (fromAid) return fromAid;
  const code = String(
    actualServiceCode.value || outputObj.value?.meta?.serviceCode || ''
  ).trim().toUpperCase();
  if (!code) return '';
  const hit = findNoteAidByToolOrCode({ serviceCode: code });
  return String(hit?.aid?.toolId || '').trim();
});
const showBillingCodePicker = computed(() => {
  if (forceAutoSelect.value) return false;
  if (selectedAidForcesAutoSelect.value) return false;
  if (selectedAid.value?.autoSelect || selectedAid.value?.serviceCode || selectedAid.value?.codeGroupId) return true;
  // After Change tool (or thin draft metadata): billing code on Step 1 still resolves Generate.
  if (!selectedAid.value && (draftId.value || effectiveClientId.value)) return true;
  return false;
});
const showAutoSelectCodeOption = computed(() => false);

const resolveNoteTypeSelection = (raw) => {
  const v = String(raw || '').trim();
  if (!v || v === '__other__') return v;
  const upper = v.toUpperCase();
  const byId = NOTE_TYPE_GROUPS.find((g) => g.id === v);
  if (byId) return byId.id;
  // A concrete booked CPT must stay concrete; the group's primary may differ.
  return upper;
};

watch(selectedNoteCategory, () => {
  if(isWorkspaceHydrating())return;
  const aids = aidsForSelectedCategory.value;
  if (selectedAidId.value && !aids.some((a) => a.id === selectedAidId.value)) {
    selectedAidId.value = '';
  }
});

watch(showInteractiveComplexityOption, (allowed) => {
  if (!allowed) includeInteractiveComplexity.value = false;
});

function onLibrarySelect({ aid, categoryId }) {
  selectedNoteCategory.value = categoryId || findNoteAidById(aid?.id)?.category?.id || '';
  if (aid?.standaloneModal === 'diagnosis') {
    selectedAidId.value = '';
    showAidPicker.value = false;
    showDiagnosisWriterModal.value = true;
    return;
  }
  if (aid?.standaloneModal === 'treatment_plan') {
    selectedAidId.value = '';
    showAidPicker.value = false;
    if (effectiveClientId.value) void openTreatmentPlanUpdater();
    else showTreatmentPlanWriterModal.value = true;
    return;
  }
  selectedAidId.value = aid?.id || '';
  showAidPicker.value = false;
  showActualSessionPicker.value = (aidKind(aid) === 'progress' || aidKind(aid) === 'crisis') && !hasActualSessionContext.value && !draftId.value;
  noteWizardStep.value = 2;
  collapseSidebarsForNote();
  nextTick(() => applySessionTimingDefaults({ force: sessionDurationMinutes.value == null }));
  if (draftId.value && (String(inputText.value || '').trim() || outputObj.value)) {
    noteWizardStep.value = 2;
  }
}

const encounterToolLocked = computed(() => hasActualSessionContext.value || !!(effectiveClientId.value && actualServiceCode.value));
function changeNoteAid() {
  if (encounterToolLocked.value) return;
  selectedAidId.value = '';
  selectedNoteCategory.value = '';
  showAidPicker.value = true;
  noteWizardStep.value = 1;
  approvalMessage.value = 'Choose a note tool from the library below.';
}

watch(selectedAidId, (aidId) => {
  const aid = selectedAid.value || findNoteAidById(aidId)?.aid;
  if (aidKind(aid) === 'progress' || aidUsesFreeformCsPathway(aid)) {
    const hasSession = !!(bookingContext.value?.clinicalSessionId || bookingContext.value?.officeEventId);
    const lockedByDraftOrQueue = !!(draftId.value || activeWorkQueueItemId.value);
    showProgressSessionPicker.value =
      !hasSession && progressEntryMode.value === 'appointment' && !lockedByDraftOrQueue;
  } else {
    showProgressSessionPicker.value = false;
  }
  if (!aid) return;
  if (aid.autoSelect) {
    autoSelectCode.value = false;
    return;
  }
  // Leaving Code Decider (or switching gems): clear AI-choose unless still on a code-capable family.
  if (
    autoSelectCode.value
    && (selectedNoteCategory.value === 'universal'
      || selectedNoteCategory.value === 'psychotherapy'
      || selectedNoteCategory.value === 'additional')
  ) {
    // keep checkbox if user still wants it
  } else {
    autoSelectCode.value = false;
  }
  if (aid.serviceCode || aid.codeGroupId) {
    if (aid.codeGroupId) {
      const g = NOTE_TYPE_GROUPS.find((x) => x.id === aid.codeGroupId);
      const current = String(selectedServiceCode.value || otherServiceCode.value || '').trim().toUpperCase();
      // Keep concrete CPT already set from ToDo/draft/appointment (e.g. 90832).
      // Do not collapse the psychotherapy group to its primary (90837).
      if (g?.codes?.includes(current)) {
        selectedServiceCode.value = current;
      } else {
        selectedServiceCode.value = g?.primary || aid.serviceCode || '';
      }
    } else {
      selectedServiceCode.value = aid.serviceCode;
    }
    otherServiceCode.value = '';
    applyParticipantsDefaultForServiceCode(selectedServiceCode.value);
    if (!isWorkspaceHydrating()) {
      applyBillingRulesForCurrentSession({ announce: false });
    }
  } else {
    selectedServiceCode.value = '';
    otherServiceCode.value = '';
  }
});

const formatTherapyRangeLine = (startRaw, endRaw) => {
  try {
    const a = startRaw ? new Date(startRaw) : null;
    const b = endRaw ? new Date(endRaw) : null;
    if (a && !Number.isNaN(a.getTime()) && b && !Number.isNaN(b.getTime())) {
      return `${a.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} – ${b.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
    }
    if (a && !Number.isNaN(a.getTime())) return a.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    // ignore
  }
  return '';
};

const applyTherapyContextPrefill = () => {
  if (therapyPrefillApplied.value) return;
  const t = therapyContext.value;
  if (!t) {
    therapyPrefillApplied.value = true;
    return;
  }
  const start = t.therapyStartAt;
  if (start) {
    try {
      const d = new Date(start);
      if (!Number.isNaN(d.getTime())) {
        dateOfService.value = d.toISOString().slice(0, 10);
      }
    } catch {
      // ignore
    }
  }
  const summary = t.therapySummary || '';
  if (summary) {
    const forTherapy = summary.match(/^([^\s]+)\s+for\s+therapy/i);
    const initialsMatch = forTherapy ? forTherapy[1] : summary.match(/^([A-Za-z]{2,8})\b/);
    if (initialsMatch && String(initialsMatch[1]).length <= 16) {
      initials.value = String(initialsMatch[1]).slice(0, 16);
    }
  }
  const rangeLine = formatTherapyRangeLine(t.therapyStartAt, t.therapyEndAt);
  const lines = [];
  if (summary) lines.push(`Therapy Notes session: ${summary}`);
  if (rangeLine) lines.push(`When: ${rangeLine}`);
  if (t.therapyCalendarLabel) lines.push(`Calendar: ${t.therapyCalendarLabel}`);
  if (lines.length && !String(inputText.value || '').trim()) {
    inputText.value = lines.join('\n');
  }
  therapyPrefillApplied.value = true;
  if (String(dateOfService.value || '').trim() && String(initials.value || '').trim()) {
    configExpanded.value = false;
    noteWizardStep.value = 2;
  }
};

const applyBookingContextPrefill = () => {
  if (bookingPrefillApplied.value) return;
  if (bookingContext.value?.clinicalSessionId || bookingContext.value?.officeEventId) {
    sessionClinicalSessionId.value = bookingContext.value.clinicalSessionId;
    sessionOfficeEventId.value = bookingContext.value.officeEventId;
    sessionAppointmentId.value = bookingContext.value.appointmentId;
    sessionBillingEncounterId.value = bookingContext.value.billingEncounterId;
    if (bookingContext.value.sourceTimezone) sessionSourceTimezone.value = bookingContext.value.sourceTimezone;
    if (bookingContext.value.scheduledStart) sessionScheduledStart.value = bookingContext.value.scheduledStart;
    if (bookingContext.value.scheduledEnd) sessionScheduledEnd.value = bookingContext.value.scheduledEnd;
  }
  const prefilledCode = String(bookingContext.value?.serviceCode || '').trim().toUpperCase();
  if (!prefilledCode) {
    bookingPrefillApplied.value = true;
    return;
  }
  if (forceAutoSelect.value) return;
  if (HIDDEN_ADDON_CODES.has(prefilledCode)) {
    bookingPrefillApplied.value = true;
    return;
  }
  const resolved = resolveNoteTypeSelection(prefilledCode);
  const known = (noteTypeOptions.value || []).some((o) => o.value === resolved || o.codes.includes(prefilledCode));
  if (known) {
    selectedServiceCode.value = resolved;
    otherServiceCode.value = '';
  } else {
    selectedServiceCode.value = '__other__';
    otherServiceCode.value = prefilledCode;
  }
  autoSelectCode.value = false;
  bookingPrefillApplied.value = true;
};

const showProgramDropdown = computed(
  () => !!selectedAid.value?.needsProgram || actualServiceCode.value === 'H2014'
);
const requiresConsentTemplateSelection = computed(
  () => (
    (clientPresentInRecording.value && clientConsentOnFile.value === 'no')
      || (additionalParticipantPresent.value && additionalParticipantConsentOnFile.value === 'no')
  )
    && Array.isArray(audioAgreementTemplates.value)
    && audioAgreementTemplates.value.length > 0
);
const canServerTranscribe = computed(() => {
  if (!audioBlob.value) return false;
  if (recording.value || serverTranscribing.value) return false;
  if (Number(audioDurationSeconds.value || 0) < SERVER_TRANSCRIBE_MIN_SECONDS) return false;
  return true;
});
const serverTranscribeDisabledReason = computed(() => {
  if (!audioBlob.value) return 'Record audio first.';
  if (recording.value) return 'Stop recording before server transcription.';
  if (serverTranscribing.value) return 'Server transcription is in progress.';
  const secs = Number(audioDurationSeconds.value || 0);
  if (secs < SERVER_TRANSCRIBE_MIN_SECONDS) {
    return `Server transcription is enabled for longer clips (${SERVER_TRANSCRIBE_MIN_SECONDS}s+). Current clip: ${Math.max(0, Math.round(secs))}s.`;
  }
  return '';
});
const audioDurationLabel = computed(() => {
  const total = Math.max(0, Math.round(Number(audioDurationSeconds.value || 0)));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
});

watch(showProgramDropdown, (on) => {
  if (!on) selectedProgramId.value = '';
});
watch(inputMode, async (mode) => {
  stopSpeakVisualizer();
  if (mode === 'speak') {
    await nextTick();
    startSpeakVisualizerIdle();
  }
});
watch(autoSelectCode, (on) => {
  if (on) {
    selectedServiceCode.value = '';
    otherServiceCode.value = '';
    selectedProgramId.value = '';
  }
});
watch(forceAutoSelect, (on) => {
  if (on) {
    autoSelectCode.value = false;
    selectedServiceCode.value = '';
    otherServiceCode.value = '';
    selectedProgramId.value = '';
  }
});
watch(clientPresentInRecording, (on) => {
  if (!on) {
    clientConsentOnFile.value = '';
    clientConsentTaskId.value = null;
  }
});
watch(clientConsentOnFile, (v) => {
  if (v !== 'no') {
    clientConsentTaskId.value = null;
    return;
  }
  if (v === 'no' && canLaunchConsentSession.value && !clientConsentTaskId.value && !consentSessionLaunching.value) {
    launchConsentSigningSession('client');
  }
});
watch(additionalParticipantPresent, (on) => {
  if (!on) {
    additionalParticipantConsentOnFile.value = '';
    additionalParticipantConsentTaskId.value = null;
    selectedAudioAgreementTemplateId.value = '';
  }
});
watch(additionalParticipantConsentOnFile, (v) => {
  if (v !== 'no') {
    additionalParticipantConsentTaskId.value = null;
    return;
  }
  if (v === 'no' && canLaunchConsentSession.value && !additionalParticipantConsentTaskId.value && !consentSessionLaunching.value) {
    launchConsentSigningSession('additional');
  }
});
watch(selectedAudioAgreementTemplateId, () => {
  consentSessionError.value = '';
  clientConsentTaskId.value = null;
  additionalParticipantConsentTaskId.value = null;
  if (clientConsentOnFile.value === 'no' && canLaunchConsentSession.value && !consentSessionLaunching.value) {
    launchConsentSigningSession('client');
    return;
  }
  if (
    additionalParticipantPresent.value
    && additionalParticipantConsentOnFile.value === 'no'
    && canLaunchConsentSession.value
    && !consentSessionLaunching.value
  ) {
    launchConsentSigningSession('additional');
  }
});
watch(recordingPurpose, (mode) => {
  recordingConsentError.value = '';
  consentSessionError.value = '';
  if (mode !== 'session') {
    // Session-specific fields are irrelevant in dictation-only mode.
    clientPresentInRecording.value = true;
    clientConsentOnFile.value = '';
    clientConsentTaskId.value = null;
    additionalParticipantPresent.value = false;
    additionalParticipantConsentOnFile.value = '';
    additionalParticipantConsentTaskId.value = null;
    selectedAudioAgreementTemplateId.value = '';
  }
});

const eligibleCodesLabel = computed(() => {
  if (Array.isArray(eligibleServiceCodes.value)) return `${eligibleServiceCodes.value.length}`;
  if (String(derivedTier.value || '').toLowerCase() === 'intern_plus') return 'All codes (enter manually if not listed)';
  return '';
});

const generateDisabled = computed(() => {
  if (needsActualProgressSession.value) return true;
  if(narrivaServicePending.value)return true;
  if (appointmentAlertBlocked.value) return true;
  if (selectedAid.value?.autoSelect && !actualServiceCode.value) return true;
  if(selectedClientId.value && actualServiceCode.value && Array.isArray(eligibleServiceCodes.value) && !eligibleServiceCodes.value.includes(actualServiceCode.value))return true;
  if (!isTerminationAid.value && (durationCodeMismatch.value)) return true;
  if (skipAiAid.value) return true;
  if (generating.value) return true;
  if (recording.value || recordingBusy.value) return true;
  if (noteAidAgencyNeedsChoice.value && !noteAidAgencyId.value) return true;
  if (progressPlanBlocksWriting.value) return true;
  if (familyAttendeesRequired.value && !String(sessionParticipantsDetail.value || '').trim()) return true;
  const hasText = !!String(inputText.value || '').trim();
  const hasAudio = !!audioBlob.value;
  // Treatment summary can generate from chart attendance/progress alone (+ optional clinician blurb).
  if (isTerminationAid.value) {
    return !effectiveClientId.value || !terminationReason.value || !terminationRecommendation.value.trim()
      || (terminationReason.value === 'other' && !terminationDetails.value.trim());
  }
  if (isTreatmentSummaryAid.value && effectiveClientId.value) {
    if (!forceAutoSelect.value && !resolveGenerateToolId.value) return true;
    return false;
  }
  if (!hasText && !hasAudio) return true;
  if (!forceAutoSelect.value && !resolveGenerateToolId.value) return true;
  return false;
});

const generateBlockedReason = computed(() => {
  if (needsActualProgressSession.value) return 'Choose an actual session from the client’s to-do list before writing a progress note.';
  if(narrivaServicePending.value)return 'Save the selected service in Encounter details before generating.';
  if (appointmentAlertBlocked.value) return 'Review the appointment alert above before continuing.';
  if (durationCodeMismatch.value) return 'Resolve the service duration and code in Encounter details.';
  if (isTerminationAid.value && terminationReason.value === 'other' && !terminationDetails.value.trim()) return 'Describe the termination reason.';
  if (narrivaMappingError.value) return narrivaMappingError.value;
  if (selectedAid.value?.autoSelect && !actualServiceCode.value) return 'Select the actual encounter service before generating. Narriva does not choose or change billed codes automatically.';
  if(selectedClientId.value && actualServiceCode.value && Array.isArray(eligibleServiceCodes.value) && !eligibleServiceCodes.value.includes(actualServiceCode.value))return contextError.value || 'Choose a service allowed for this client’s coverage and provider.';
  if (isTerminationAid.value && (!effectiveClientId.value || !terminationReason.value || !terminationRecommendation.value.trim())) return 'Select a client, termination reason, and provider recommendation.';
  if (skipAiAid.value) return 'Manual writer is selected — edit the sections below.';
  if (generating.value) return 'Generating…';
  if (recording.value) return 'Stop recording before generating.';
  if (recordingBusy.value) return 'Finishing recording…';
  if (progressPlanBlocksWriting.value) {
    return canAcknowledgePlanException.value ? 'Acknowledge the treatment plan status above.' : encounterPlanBlockMessage.value || 'Complete a treatment plan for this session before writing its progress note.';
  }
  if (noteAidAgencyNeedsChoice.value && !noteAidAgencyId.value) {
    return 'Choose which agency this note belongs to (above).';
  }
  if (familyAttendeesRequired.value && !String(sessionParticipantsDetail.value || '').trim()) {
    return 'Name who attended (participants detail is required for family/couples codes).';
  }
  if (isTreatmentSummaryAid.value && !effectiveClientId.value) {
    return 'Link a client so attendance, progress, and scaled objectives can be loaded.';
  }
  if (isTreatmentSummaryAid.value && effectiveClientId.value) return '';
  const hasText = !!String(inputText.value || '').trim();
  const hasAudio = !!audioBlob.value;
  if (!hasText && !hasAudio) return 'Add session notes in the box above or record dictation.';
  if (!forceAutoSelect.value && !resolveGenerateToolId.value) {
    if (!selectedAidId.value) {
      return 'No note tool selected — use Change tool and pick an aid from the library, or set a billing code on Step 1.';
    }
    return 'Set a billing code on Step 1, or pick a note tool that matches this session.';
  }
  return '';
});

const getAudioBlobDurationSeconds = async (blob) => {
  if (!blob) return 0;
  return await new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(blob);
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        const d = Number(audio.duration || 0);
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(d) && d > 0 ? d : 0);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0);
      };
      audio.src = url;
    } catch {
      resolve(0);
    }
  });
};

const compactCodeDeciderRationale = (raw, chosenCode) => {
  const text = String(raw || '').trim();
  if (!text) return '';
  const lines = text.split('\n');
  const isCodeHeader = (line) => /^code\s*:/i.test(String(line || '').trim());
  const normalizedChosen = String(chosenCode || '').trim().toUpperCase();
  const firstCodeIdx = lines.findIndex((line) => isCodeHeader(line));
  if (firstCodeIdx < 0) return text;

  // Preserve any brief leading context before code-by-code blocks.
  const preface = lines.slice(0, firstCodeIdx).join('\n').trim();

  const pickBlockFrom = (startIdx) => {
    let endIdx = lines.length;
    for (let i = startIdx + 1; i < lines.length; i += 1) {
      if (isCodeHeader(lines[i])) {
        endIdx = i;
        break;
      }
    }
    return lines.slice(startIdx, endIdx).join('\n').trim();
  };

  let chosenBlock = '';
  if (normalizedChosen) {
    const chosenIdx = lines.findIndex((line) => {
      const m = String(line || '').match(/^code\s*:\s*([A-Za-z0-9_-]+)/i);
      return String(m?.[1] || '').toUpperCase() === normalizedChosen;
    });
    if (chosenIdx >= 0) chosenBlock = pickBlockFrom(chosenIdx);
  }
  if (!chosenBlock) chosenBlock = pickBlockFrom(firstCodeIdx);

  if (!preface) return chosenBlock || text;
  if (!chosenBlock) return preface;
  return `${preface}\n\n${chosenBlock}`.trim();
};

const sectionEntries = computed(() => {
  const stored = extractSections(outputObj.value);
  const confirmed = outputObj.value?.meta?.narrivaPreflight?.clinicalContext;
  const sections = confirmed && !signedNoteViewerId.value && Object.keys(stored).length
    ? {...progressContextSections(confirmed),...stored} : stored;
  const toolId = String(outputObj.value?.meta?.toolId || '').trim().toLowerCase();
  const chosenCode = String(sections?.Code || '').trim();
  const entries = Object.entries(sections);
  if (toolId !== 'clinical_code_decider') return entries;
  return entries.map(([title, text]) => {
    if (!/rationale/i.test(String(title || ''))) return [title, text];
    const compacted = compactCodeDeciderRationale(text, chosenCode);
    return [title, compacted || text];
  });
});

const sectionOverrides = reactive({});
const sectionEditing = reactive({});
const showNoteMedicalNecessity = computed(() => (isProgressAid.value || isIntakeOutput.value)
  && !isReviewOnlyAid.value && !isClientChartAid.value);
const noteMedicalNecessity = computed({
  get: () => sectionOverrides['Medical Necessity']
    ?? sectionEntries.value.find(([title]) => noteSectionKind(title) === 'necessity')?.[1] ?? '',
  set: value => { sectionOverrides['Medical Necessity'] = value; }
});

const manualSectionPlaceholder = 'Write this section…';
const manualProgressSections = { Subjective: manualSectionPlaceholder, Objective: manualSectionPlaceholder, Interventions: manualSectionPlaceholder, Plan: manualSectionPlaceholder };
const manualSectionDefaults = computed(() => {
  if (isIntakeOutput.value) return Object.fromEntries(INTAKE_SECTION_TITLES
    .filter(title => !skipMentalStatusExam.value || !/mental status|^mse$/i.test(title))
    .map(title => [title, manualSectionPlaceholder]));
  return isProgressAid.value && !usesFreeformCsPathway.value ? manualProgressSections : {};
});
const mergedSectionEntries = computed(() => Object.entries({
  ...(skipAiAid.value ? manualSectionDefaults.value : {}),
  ...Object.fromEntries(sectionEntries.value)
}).map(([title, base]) => [title, sectionOverrides[title] ?? base]));

function manualFieldValue(panel) {
  const value = sectionOverrides[panel.id] ?? panelText(panel);
  return skipAiAid.value && value === manualSectionPlaceholder ? '' : value;
}
const manualInterventions = computed(() => String(sectionOverrides.Interventions ?? outputObj.value?.sections?.Interventions ?? '')
  .split(',').map(value => value.trim()).filter(value => value && value !== manualProgressSections.Interventions));
const displayPanels = computed(() => {
  const sections = Object.fromEntries(mergedSectionEntries.value || []);
  for (const title of Object.keys(manualSectionDefaults.value)) {
    if (skipAiAid.value && !String(sections[title] || '').trim()) sections[title] = manualSectionPlaceholder;
  }
  const hasStructuredDiagnosis = structuredChartDiagnoses.value.length > 0;
  for (const title of Object.keys(sections)) {
    const kind = noteSectionKind(title);
    if ((isProgressAid.value && (kind === 'plan' || (kind === 'presenting' && effectiveClientId.value))) || (showNoteMedicalNecessity.value && kind === 'necessity')
      || (showStructuredChartPanel.value && ['mse', 'consent'].includes(kind))
      || ((hasStructuredDiagnosis || (isIntakeOutput.value && effectiveClientId.value)) && ['diagnosis', 'justification'].includes(kind))) delete sections[title];
  }
  if (isTerminationAid.value && Object.keys(sections).length) {
    const labels = { goals_achieved: 'Treatment goals achieved', client_choice: 'Client elected to end treatment', lost_contact: 'Lost contact / discontinued attendance', transfer: 'Transfer to another provider or level of care', client_exchange: 'Referred to the Client Exchange for a new provider', lack_of_progress: 'Lack of progress', other: 'Other' };
    if (terminationReason.value) sections['Reason for Termination'] = outputObj.value?.meta?.terminationNarrativeKind
      ? terminationQuickSections({kind:outputObj.value.meta.terminationNarrativeKind,reason:labels[terminationReason.value],details:terminationDetails.value})['Reason for Termination']
      : [labels[terminationReason.value], terminationDetails.value].filter(Boolean).join('. ');
    if (terminationRecommendation.value.trim()) if (!String(sections.Recommendations || '').trim() || /^Write this section[.…]*$/i.test(String(sections.Recommendations).trim())) sections.Recommendations = terminationRecommendation.value.trim();
  }
  const preferTreatmentPlan = isSessionlessAid.value
    || aidKind(selectedAid.value) === 'plan'
    || ['update_treatment_plan', 'psychotherapy_plan', 'treatment_plan', 'new_treatment_plan'].includes(
      String(launchIntent.value || '')
    );
  return buildDisplaySections(sections, { preferTreatmentPlan, preferIntake: aidKind(selectedAid.value) === 'intake' });
});

watch(outputObj, () => {
  if (!isWorkspaceHydrating() && !applyingDraftText) synchronizeIntakeFields();
}, { flush: 'post' });

const canSaveTreatmentPlanToChart = computed(() => {
  if (!isClinicalChartEnabled(medicalBillingFlags.value)) return false;
  if (!effectiveClientId.value) return false;
  const panels = displayPanels.value || [];
  return panels.some((p) => p.isTreatmentPlan || /^Goal\s*\d+/i.test(p.id || ''));
});

const noteTypeDisplayLabel = computed(() => {
  const planIntent = isSessionlessAid.value
    || aidKind(selectedAid.value) === 'plan'
    || ['update_treatment_plan', 'psychotherapy_plan', 'treatment_plan', 'new_treatment_plan'].includes(
      String(launchIntent.value || '')
    );
  if (planIntent) return selectedAid.value?.label || 'Treatment Plan';
  // Always show the active code only — never the full group list (90832 / 90834 / …).
  const code = String(
    actualServiceCode.value
    || (selectedServiceCode.value && selectedServiceCode.value !== '__other__' ? selectedServiceCode.value : '')
    || outputObj.value?.meta?.serviceCode
    || ''
  ).trim().toUpperCase();
  if (code) return code;
  return selectedAid.value?.label || 'Progress Note';
});


const configReadyForCollapse = computed(() => {
  return !!(String(dateOfService.value || '').trim() && String(initials.value || '').trim());
});

const showConfigSummary = computed(() => configReadyForCollapse.value && !configExpanded.value);

const configOptionsSummary = computed(() => {
  const bits = [];
  if (includeInteractiveComplexity.value && showInteractiveComplexityOption.value) {
    bits.push('Interactive Complexity');
  }
  if (autoSelectCode.value || forceAutoSelect.value || selectedAidForcesAutoSelect.value) {
    bits.push('AI code');
  } else if (noteTypeDisplayLabel.value) {
    bits.push(noteTypeDisplayLabel.value);
  }
  return bits.length ? bits.join(' · ') : 'Options';
});

const hasRevisionAdditions = computed(() => !!String(revisionInstruction.value || '').trim());

const canRegenerateFromDraft = computed(() => {
  if (generating.value) return false;
  if (hasRevisionAdditions.value) return true;
  if (isTerminationAid.value && effectiveClientId.value && terminationReason.value && terminationRecommendation.value.trim()) return true;
  if (String(inputText.value || '').trim()) return true;
  if (audioBlob.value) return true;
  return !!outputObj.value;
});

const regenerateDisabled = computed(() => appointmentAlertBlocked.value || !canRegenerateFromDraft.value);

const regenerateButtonLabel = computed(() => {
  if (generating.value) return 'Regenerating…';
  if (amendmentParentNoteId.value) return 'Regenerate as amendment format';
  if (serviceCodeChangedAfterGenerate.value) return 'Regenerate with new service code format';
  if (hasRevisionAdditions.value) return 'Regenerate with new additions';
  return 'Regenerate note';
});

function isCurrentLibraryRow(row) {
  if (!row) return false;
  if (draftId.value && row.draftId && String(row.draftId) === String(draftId.value)) return true;
  if (activeWorkQueueItemId.value && row.workQueueId && String(row.workQueueId) === String(activeWorkQueueItemId.value)) {
    return true;
  }
  if (activeWorkQueueItemId.value && row.source === 'work_queue' && row.raw?.id === activeWorkQueueItemId.value) {
    return true;
  }
  return false;
}

const nextInProgressRow = computed(() => {
  const rows = buildLeftLibraryRows({
    drafts: recentDrafts.value,
    workQueueItems: workQueueItems.value
  }).filter(
    (r) => normalizeDocStatus(r.docStatus) === DOC_STATUS.STARTED && !isCurrentLibraryRow(r)
  );
  return rows[0] || null;
});

const nextSameClientInProgressRow = computed(() => {
  const cid = Number(effectiveClientId.value || 0);
  if (!cid) return null;
  const rows = buildLeftLibraryRows({
    drafts: recentDrafts.value,
    workQueueItems: workQueueItems.value
  }).filter(
    (r) => normalizeDocStatus(r.docStatus) === DOC_STATUS.STARTED
      && !isCurrentLibraryRow(r)
      && Number(r.clientId || 0) === cid
  );
  return rows[0] || null;
});

const myWorkItems = computed(() => buildMyWorkItems({ drafts: recentDrafts.value, workQueueItems: workQueueItems.value, signedSessions: signedNoteSessions.value }));
const workspaceWorkCounts = computed(() => myWorkCounts(myWorkItems.value));
const sortedWorkQueueItems = computed(() => sortWorkQueueItems(myWorkItems.value, workQueueSortBy.value, workQueueSortDir.value));
const workQueueTodoCount = computed(() => workspaceWorkCounts.value.notStarted);
const inProgressDraftCount = computed(() => workspaceWorkCounts.value.inProgress);

const nextInQueueItem = computed(() =>
  sortedWorkQueueItems.value.find(
    (i) => deriveWorkQueueDocStatus(i) === DOC_STATUS.NOT_STARTED
      && i.id !== activeWorkQueueItemId.value
  ) || sortedWorkQueueItems.value.find(
    (i) => deriveWorkQueueDocStatus(i) === DOC_STATUS.NOT_STARTED
  ) || null
);

const nextSameClientInQueueItem = computed(() => {
  const cid = Number(effectiveClientId.value || 0);
  if (!cid) return null;
  return sortedWorkQueueItems.value.find(
    (i) => deriveWorkQueueDocStatus(i) === DOC_STATUS.NOT_STARTED
      && Number(i.clientId || 0) === cid
      && i.id !== activeWorkQueueItemId.value
  ) || sortedWorkQueueItems.value.find(
    (i) => deriveWorkQueueDocStatus(i) === DOC_STATUS.NOT_STARTED
      && Number(i.clientId || 0) === cid
  ) || null;
});

const canOfferInitialPlan = computed(() => isIntakeOutput.value && assessmentKind.value !== 'additional' && !planOnFile.value);

const hasSameClientNext = computed(
  () => !!(nextSameClientInProgressRow.value || nextSameClientInQueueItem.value)
);

const filteredSidebarDrafts = computed(() => {
  const q = String(draftSearch.value || '').trim().toLowerCase();
  let list = Array.isArray(recentDrafts.value) ? recentDrafts.value : [];
  if (sidebarTab.value === 'active') {
    list = list.filter((d) => !d?.archived_at);
  } else {
    list = list.filter((d) => !!d?.archived_at);
  }
  if (!q) return list;
  return list.filter((d) => {
    const hay = [
      d?.initials,
      d?.service_code,
      d?.date_of_service,
      d?.id,
      d?.input_text
    ]
      .map((x) => String(x || '').toLowerCase())
      .join(' ');
    return hay.includes(q);
  });
});

const draftCreatedKey = (raw) => {
  try {
    if (!raw) return 'unknown';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return 'unknown';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return 'unknown';
  }
};

const draftCreatedDayLabel = (raw) => {
  try {
    if (!raw) return 'Unknown date';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return 'Unknown date';
    const today = todayIsoDate();
    const key = draftCreatedKey(raw);
    if (key === today) return 'Today';
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yKey = draftCreatedKey(yesterday.toISOString());
    if (key === yKey) return 'Yesterday';
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Unknown date';
  }
};

const sidebarDateGroups = computed(() => {
  const map = new Map();
  for (const d of filteredSidebarDrafts.value) {
    const key = draftCreatedKey(d?.created_at);
    if (!map.has(key)) {
      const parts = formatDraftListDate(d?.created_at);
      map.set(key, {
        key,
        month: parts.month || '—',
        day: parts.day || '—',
        label: draftCreatedDayLabel(d?.created_at),
        sortKey: key === 'unknown' ? '0000-00-00' : key,
        drafts: []
      });
    }
    map.get(key).drafts.push(d);
  }
  return Array.from(map.values())
    .map((g) => ({
      ...g,
      drafts: [...g.drafts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    }))
    .sort((a, b) => String(b.sortKey).localeCompare(String(a.sortKey)));
});

const currentDraftCreatedLabel = computed(() => {
  const raw = currentDraftCreatedAt.value || (draftId.value
    ? recentDrafts.value.find((d) => String(d.id) === String(draftId.value))?.created_at
    : null);
  if (raw) {
    try {
      return new Date(raw).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return String(raw).slice(0, 16);
    }
  }
  return 'Not saved yet';
});

const effectiveCreatedDate = computed(() => {
  const raw = currentDraftCreatedAt.value || (draftId.value
    ? recentDrafts.value.find((d) => String(d.id) === String(draftId.value))?.created_at
    : null);
  if (raw) {
    try {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    } catch {
      // fall through
    }
  }
  return todayIsoDate();
});

const isDateGroupOpen = (key) => {
  if (Object.prototype.hasOwnProperty.call(openDateGroups.value, key)) {
    return !!openDateGroups.value[key];
  }
  // Default: open today, or the group containing the selected draft, or the newest group.
  if (key === todayIsoDate()) return true;
  if (draftId.value) {
    const selected = recentDrafts.value.find((d) => String(d.id) === String(draftId.value));
    if (selected && draftCreatedKey(selected.created_at) === key) return true;
  }
  if (sidebarDateGroups.value[0]?.key === key) return true;
  return false;
};

const toggleDateGroup = (key) => {
  const next = { ...openDateGroups.value };
  next[key] = !isDateGroupOpen(key);
  openDateGroups.value = next;
};

const draftDateParts = (raw) => formatDraftListDate(raw);
const draftTimeLabel = (raw) => formatDraftListTime(raw);
const draftNoteTypeLabel = (d) => {
  const parsed = (() => {
    try {
      const raw = d?.output_json;
      if (!raw) return null;
      return typeof raw === 'object' ? raw : JSON.parse(raw);
    } catch {
      return null;
    }
  })();
  if (String(parsed?.meta?.source || '') === 'session_recording') return 'Session Recording';
  const kind = String(d?.note_kind || d?.noteKind || parsed?.meta?.noteKind || '').toLowerCase();
  const toolId = String(parsed?.meta?.toolId || d?.tool_id || '').toLowerCase();
  const code = singleServiceCodeLabel(d?.service_code || d?.serviceCode || parsed?.meta?.serviceCode || '');
  if (code === 'H0031' && /additional/i.test(toolId)) return 'Additional assessment (H0031)';
  if (kind.includes('intake') || ['90791', '90792', 'H0031'].includes(code) || /(?:^|_)intake(?:_|$)/.test(toolId)) {
    return code ? `Intake (${code})` : 'Intake';
  }
  if (kind.includes('treatment') || toolId.includes('plan') || kind === 'plan') return 'Treatment plan';
  if (!code) return 'Progress Note';
  if (kind.includes('termination')) return 'Termination note';
  return `Progress (${code})`;
};

/** Prefer one CPT/HCPCS — never the slash-joined psychotherapy group label. */
function singleServiceCodeLabel(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (isExtendedEncounterCode(s)) return EXTENDED_ENCOUNTER_CODE;
  if (/^[A-Z]?\d{4,5}[A-Z]?$/.test(s)) return s;
  const m = s.match(/\b((?:90\d{3}|H\d{4}|T\d{4}|G\d{4}|99\d{3}))\b/);
  return m ? m[1] : '';
}

watch(outputObj, () => {
  Object.keys(sectionOverrides).forEach((k) => delete sectionOverrides[k]);
  Object.keys(sectionEditing).forEach((k) => delete sectionEditing[k]);
  Object.keys(collapsedPanels).forEach((k) => delete collapsedPanels[k]);
  if (outputObj.value?.meta?.includeInteractiveComplexity != null) {
    includeInteractiveComplexity.value =
      !!outputObj.value.meta.includeInteractiveComplexity && aidAllowsInteractiveComplexity(selectedAid.value);
  }
});

const copiedTherapySection = ref('');
async function copyTherapySection(panel) {
  try {
    await navigator.clipboard.writeText(panelText(panel));
    copiedTherapySection.value = panel.id;
  } catch {
    approvalError.value = 'The browser could not copy this section.';
  }
}

const toggleSectionEdit = (title) => {
  const t = String(title || '');
  const next = !sectionEditing[t];
  sectionEditing[t] = next;
  if (next) {
    const panel = displayPanels.value.find((p) => p.id === t);
    const base = panel?.text ?? sectionEntries.value.find(([x]) => x === t)?.[1] ?? '';
    if (!Object.prototype.hasOwnProperty.call(sectionOverrides, t)) {
      sectionOverrides[t] = base;
    }
  }
};

function treatmentPanelAchieved(panel) {
  const match = /^(Goal|Objective)\s+(\d+)(?:\.(\d+))?/i.exec(String(panel.title || panel.id || ''));
  if (!match) return false;
  const goal = activeTreatmentGoals.value.find(item => Number(item.goal_index || item.goalIndex) === Number(match[2]));
  if (!goal) return false;
  const reached = objective => {
    const rating = sessionObjectiveRatings.value.find(item => Number(item.objectiveId) === Number(objective.id) && (!item.raterKind || item.raterKind === 'clinician'));
    return objectiveTargetReached({ status: objective.status, value: rating?.disposition === 'rated' ? rating.scaleValue : null, target: objective.scale_target ?? objective.scaleTarget, direction: objective.scale_direction || objective.scaleDirection, baseline: objective.scale_start ?? objective.scaleStart });
  };
  if (match[1].toLowerCase() === 'objective') { const objective = goal.objectives?.find(item => Number(item.objective_index || item.objectiveIndex) === Number(match[3] || 1)); return !!objective && reached(objective); }
  return !!goal.objectives?.length && goal.objectives.every(reached);
}
const panelText = (panel) => {
  const id = panel?.id;
  if (isTerminationAid.value && ['Reason for Termination', 'Recommendations'].includes(id)) return panel?.text || '';
  if (id && Object.prototype.hasOwnProperty.call(sectionOverrides, id)) {
    return sectionOverrides[id];
  }
  return panel?.text || '';
};

function canAddInferredTechnique(item) {
  if (!item?.label || !outputObj.value?.meta?.progressEvidence?.suggestions?.includes(item)
      || chartNoteReadOnly.value || signedNoteViewerId.value || currentDraftArchivedAt.value || draftSaveConflict.value
      || workspaceHydrateDepth.value || generating.value || approvingNote.value || pendingTextRestore.value) return false;
  const current = sectionOverrides.Interventions ?? outputObj.value.sections?.Interventions ?? '';
  return !current.split(/[,;\n]/).some(s => s.trim().toLowerCase() === item.label.trim().toLowerCase());
}
function addInferredTechnique(item) {
  if (!canAddInferredTechnique(item)) return;
  const current = sectionOverrides.Interventions ?? outputObj.value.sections?.Interventions ?? '';
  sectionOverrides.Interventions = [current.trim(), item.label.trim()].filter(Boolean).join(', ');
}

function setProjectedTime(panel, value) {
  const months = Number(value);
  if (!DURATION_PRESETS.includes(months) || chartNoteReadOnly.value) return;
  const label = durationLabel(months);
  sectionOverrides[panel.sourceKey || panel.id] = label;
  sectionOverrides[panel.id] = label;
  for (const objective of displayPanels.value.filter((p) => p.kind === 'objective' && p.index === panel.index)) {
    const text = setObjectiveCompletionTime(panelText(objective), months);
    sectionOverrides[objective.sourceKey || objective.id] = text;
    sectionOverrides[objective.id] = text;
  }
  scheduleAutosave(600);
}

const isPanelCollapsed = (id) => {
  if (collapseAllSections.value) return true;
  return !!collapsedPanels[id];
};

const togglePanelCollapsed = (id) => {
  collapsedPanels[id] = !collapsedPanels[id];
};

const generationLogicSummary = computed(() => {
  const meta = outputObj.value?.meta || {};
  const toolId = String(meta?.toolId || '').trim();
  const model = String(meta?.model || '').trim();
  const sections = extractSections(outputObj.value);
  const chosenCode = String(sections?.Code || '').trim();
  const base = toolId
    ? `Generator: ${toolId}`
    : 'Generator: not available yet';
  const codePart = chosenCode ? ` • Chosen code: ${chosenCode}` : '';
  const modelPart = model ? ` • Model: ${model}` : '';
  return `${base}${codePart}${modelPart}`;
});

let contextRequestSequence=0,payerRequestSequence=0,credentialContextCodes=null;
const eligibilityScope = () => ({
  clientId: Number(selectedClientId.value || 0),
  agencyId: Number(narrivaServiceSnapshot.value?.agencyId || narrivaServiceSnapshot.value?.agency_id || bookingContext.value?.agencyId || noteAidAgencyId.value || currentAgencyId.value),
  clinicalSessionId: Number(sessionClinicalSessionId.value || bookingContext.value?.clinicalSessionId || 0) || undefined,
  officeEventId: Number(sessionOfficeEventId.value || bookingContext.value?.officeEventId || 0) || undefined,
  dateOfService: dateOfService.value
});
const refreshPayerServiceChoices = async () => {
  const sequence = ++payerRequestSequence, params = eligibilityScope(), key = JSON.stringify(params);
  if (!params.clientId) { eligibleServiceCodes.value = credentialContextCodes; contextError.value = ''; return; }
  eligibleServiceCodes.value = [];
  try {
    const { data } = await api.get('/medical-billing/service-code-eligibility', { params, skipGlobalLoading: true, timeout: 15000 });
    if (sequence !== payerRequestSequence || key !== JSON.stringify(eligibilityScope())) return;
    if (Number(data.agencyId) > 0 && params.clinicalSessionId && Number(data.agencyId) !== Number(noteAidAgencyId.value)) {
      noteAidAgencyChoiceId.value = Number(data.agencyId);
      selectedQueueAgencyId.value = Number(data.agencyId);
    }
    const allowed = [...(data.serviceCodes || []), ...(data.documentationCode ? [data.documentationCode] : [])];
    eligibleServiceCodes.value = credentialContextCodes === null ? allowed : credentialContextCodes.filter(code => allowed.includes(code));
    contextError.value = data.documentationCode || data.billingBasisUnrecorded ? '' : data.message || '';
  } catch (error) {
    if (sequence === payerRequestSequence && key === JSON.stringify(eligibilityScope())) {
      eligibleServiceCodes.value = [];
      contextError.value = error.response?.data?.error?.message || 'Could not verify this session’s available services. Retry the session check.';
    }
  }
};
async function loadNarrivaGeneratorMappings() {
  const agencyId = Number(noteAidAgencyId.value || currentAgencyId.value), request = ++narrivaMappingRequest;
  if (!agencyId) return;
  try {
    const { data } = await api.get('/note-aid/generator-mappings', { params: { agencyId }, skipGlobalLoading: true });
    if (request !== narrivaMappingRequest || agencyId !== Number(noteAidAgencyId.value || currentAgencyId.value)) return;
    if (!data?.mappings || typeof data.mappings !== 'object') return;
    narrivaGeneratorMappings.value = data.mappings; narrivaMappingsLoaded.value = true; narrivaMappingError.value = '';
    syncMappedNarrivaTool();
  } catch (error) { if (request === narrivaMappingRequest) narrivaMappingError.value = error.response?.data?.error?.message || 'The service’s generator mapping could not be loaded. Retry the session check.'; }
}
function syncMappedNarrivaTool() {
  if (!narrivaMappingsLoaded.value || isClientChartAid.value || !actualServiceCode.value) return;
  if (!mappedNarrivaTool.value) { narrivaMappingError.value = 'This service has no Narriva generator. A platform administrator can link it in Narriva settings.'; return; }
  const hit = findNoteAidByToolOrCode({ toolId: mappedNarrivaTool.value, serviceCode: actualServiceCode.value });
  if (hit?.aid && aidIsEligible(hit.aid)) { selectedAidId.value = hit.aid.id; selectedNoteCategory.value = hit.category?.id || selectedNoteCategory.value; autoSelectCode.value = false; }
  narrivaMappingError.value = '';
}
let pendingContextRead = null;
async function readWriterContext(agencyId) {
  if (pendingContextRead?.agencyId === agencyId) return pendingContextRead.promise;
  const request = {agencyId,promise:null};
  request.promise = (async () => {
    for (let attempt=0;attempt<2;attempt++) {
      try { return await api.get('/clinical-notes/context',{params:{agencyId},skipGlobalLoading:true,timeout:15000}); }
      catch (error) {
        if (attempt || error.response?.status && error.response.status < 500 && ![408,429].includes(error.response.status)) throw error;
      }
    }
  })();
  pendingContextRead=request;
  try{return await request.promise;}finally{if(pendingContextRead===request)pendingContextRead=null;}
}
const loadContext = async () => {
  const requestId=++contextRequestSequence;
  const agencyId=currentAgencyId.value;
  const clientId=Number(selectedClientId.value || 0);
  if(clientId) eligibleServiceCodes.value=[];
  try {
    if (!canUseTool.value) return;
    loadingContext.value = true;
    contextError.value = '';
    const res = await readWriterContext(agencyId);
    if(requestId!==contextRequestSequence || agencyId!==currentAgencyId.value)return;
    therapyNotesWriterPolicy.value = res?.data?.therapyNotesQuickCopyEnabled === true
      ? { agencyId, writerOnly: res.data.therapyNotesWriterOnly === true }
      : null;
    individualSchedulingEnabled.value = res?.data?.individualSchedulingEnabled === true;
    providerCredentialText.value = String(res?.data?.providerCredentialText || '');
    derivedTier.value = String(res?.data?.derivedTier || 'unknown');
    planPathways.value = res?.data?.treatmentPlanPathways || null;
    hcbsCategory.value = res?.data?.hcbsCategory ?? null;
    credentialContextCodes=res?.data?.eligibleServiceCodes ?? null;
    eligibleServiceCodes.value=credentialContextCodes;
    restrictedServiceCodes.value = Array.isArray(res?.data?.restrictedServiceCodes) ? res.data.restrictedServiceCodes : ['H0002'];
    grantedServiceCodes.value = Array.isArray(res?.data?.grantedServiceCodes) ? res.data.grantedServiceCodes : [];
    audioAgreementTemplates.value = Array.isArray(res?.data?.audioAgreementTemplates) ? res.data.audioAgreementTemplates : [];
    await refreshPayerServiceChoices();
    await loadNarrivaGeneratorMappings();
  } catch (e) {
    if(requestId!==contextRequestSequence || agencyId!==currentAgencyId.value)return;
    therapyNotesWriterPolicy.value = null;
    contextError.value = e.response?.data?.error?.message || 'Could not load your clinical permissions. Retry service and billing setup.';
    providerCredentialText.value = '';
    derivedTier.value = 'unknown';
    planPathways.value = null;
    hcbsCategory.value = null;
    eligibleServiceCodes.value = clientId ? [] : null;
    restrictedServiceCodes.value = ['H0002'];
    grantedServiceCodes.value = [];
    audioAgreementTemplates.value = [];
  } finally {
    if(requestId===contextRequestSequence)loadingContext.value = false;
  }
};

const loadPrograms = async () => {
  try {
    if (!canUseTool.value) return;
    const res = await api.get('/clinical-notes/programs', {
      params: { agencyId: currentAgencyId.value },
      skipGlobalLoading: true,
      timeout: 15000
    });
    const rows = Array.isArray(res?.data?.programs) ? res.data.programs : [];
    // H2014 program picker — exclude school-typed orgs if they appear in user_programs.
    programs.value = rows.filter((p) => {
      const t = String(p?.organization_type || p?.organizationType || p?.type || '').toLowerCase();
      if (t === 'school') return false;
      const name = String(p?.name || '').toLowerCase();
      if (/\(school\)\s*$/.test(name) || /\bschool\b/.test(t)) return false;
      return true;
    });
  } catch {
    programs.value = [];
  }
};

const programLabel = (programId) => {
  if (!programId) return '—';
  const match = programs.value.find((p) => String(p?.id) === String(programId));
  return match?.name ? `${match.name} (#${match.id})` : `#${programId}`;
};

function draftSavePayload() {
  const targetDraftId = draftId.value;
  let rawInput = String(inputText.value || '');
  // Never persist ciphertext envelopes back into the form field.
  if (rawInput && looksEncryptedEnvelope(rawInput)) {
    rawInput = '';
  }

  const linkedClientId = resolveDraftClientIdForSave();
  const sessionContext = {
    sourceTimezone: sessionSourceTimezone.value || null,
    locationLabel: sessionLocationLabel.value || null,
    ...sessionLocationMetadata(),
    durationMinutes: sessionDurationMinutes.value != null ? Number(sessionDurationMinutes.value) : null,
    startTimeLocal: sessionStartTimeLocal.value || null,
    endTimeLocal: sessionEndTimeLocal.value || null,
    participants: sessionParticipants.value || null,
    participantsDetail: sessionParticipantsDetail.value || null,
    serviceCode: autoSelectCode.value ? null : actualServiceCode.value || null
  };
  const payload = {
    toolId: selectedAid.value?.toolId || null,
    agencyId: noteAidAgencyId.value || currentAgencyId.value,
    preferLearningSponsor: preferLearningSponsorForAid.value,
    recordingPurpose: String(recordingPurpose.value || 'dictation'),
    serviceCode: autoSelectCode.value ? null : actualServiceCode.value || null,
    programId:
      showProgramDropdown.value && selectedProgram.value && !selectedProgram.value?.isCustom
        ? Number(selectedProgramId.value)
        : null,
    programLabel:
      showProgramDropdown.value && selectedProgram.value?.isCustom
        ? String(selectedProgram.value?.name || '').trim()
        : null,
    dateOfService: dateOfService.value ? String(dateOfService.value) : null,
    initials: initials.value ? String(initials.value) : null,
    officeEventId: workspaceOfficeEventId.value,
    clinicalSessionId: workspaceClinicalSessionId.value
  };
  // Persist session context (location, duration, times) into draft output_json.meta.
  if (targetDraftId || outputObj.value || requestedNotePlanId.value || planExceptionAccepted.value || (skipAiAid.value && Object.keys(manualSectionDefaults.value).length)
    || rawInput.trim() || hasUnpersistedSmartNotesAnswers() || sessionObjectiveRatings.value.length || hasAuthoredStructuredChart(draftStructuredChart())) {
    payload.outputJson = {
      ...(outputObj.value && typeof outputObj.value === 'object' ? outputObj.value : {}),
      meta: {
        ...(outputObj.value?.meta && typeof outputObj.value.meta === 'object' ? outputObj.value.meta : {}),
        toolId: outputObj.value?.meta?.toolId || selectedAid.value?.toolId || null,
        aidId: outputObj.value?.meta?.aidId || selectedAid.value?.id || null,
        sessionContext,
        underlyingServiceCode:narrivaUnderlyingCode.value || null,
        narrivaContext: narrivaContext(),
        objectiveRatings: sessionObjectiveRatings.value,
        selectedTreatmentPlanId: (generatedPlanReference.value ? generatedPlanReference.value.id : requestedNotePlanId.value),
        acknowledgePlanException: planExceptionAccepted.value,
        writerMode: noteWriterMode.value,
        manualSections: skipAiAid.value,
        smartNotes: useCsNoteBuildPathway.value ? csNoteBuildState.value : undefined,
        structuredChart: draftStructuredChart(),
        termination: isTerminationAid.value ? terminationMetadata() : null,
        terminationNextStep: terminationNextStep.value,
        terminationTodoKey: terminationTodoKey.value || null,
        treatmentRecommendation: noteTreatmentRecommendation.value,
        prescribedFrequency: notePrescribedFrequency.value,
        billingPrimaryUnits: billingPrimaryUnits.value,
        includeInteractiveComplexity: includeInteractiveComplexity.value,
        interactiveComplexityPending: interactiveComplexityPromptOpen.value,
        interactiveComplexityReason: interactiveComplexityReason.value
      },
      sections: finalizedNarriva.value ? chartRecordSections.value : outputObj.value ? currentRecordSections()
        : Object.fromEntries(mergedSectionEntries.value || [])
    };
  } else if (sessionLocationLabel.value || sessionDurationMinutes.value != null) {
    payload.outputJson = {
      sections: {},
      meta: { sessionContext, underlyingServiceCode:narrivaUnderlyingCode.value || null, narrivaContext:narrivaContext(), writerMode:noteWriterMode.value, structuredChart: draftStructuredChart(), toolId: selectedAid.value?.toolId || null }
    };
  }
  if (linkedClientId) {
    payload.clientId = linkedClientId;
  } else if (persistClientUnlink) {
    payload.clientId = null;
    payload.unlinkClient = true;
  }

  // A deliberate clear is an authored change protected by the current revision.
  if (targetDraftId || rawInput.trim()) {
    payload.inputText = rawInput;
    if (rawInput.trim() && rawInput !== lastSavedAttendanceInput && !isReviewOnlyAid.value) {
      payload.attendanceIntent = 'authored_session_draft';
    }
  } else if (!targetDraftId) {
    payload.inputText = null;
  }

  // Existing draft relationships change only through the dedicated, confirmed
  // appointment-link operation. Saving narrative must not relink or unlink it.
  if (targetDraftId) {
    delete payload.clinicalSessionId;
    delete payload.officeEventId;
    payload.expectedRevision = draftRevision.value;
  }
  return { payload, rawInput };
}
function draftPayloadFingerprint(payload) {
  const { attendanceIntent, expectedRevision, ...content } = payload;
  if (Object.hasOwn(content, 'inputText')) content.inputText = String(content.inputText || '');
  return JSON.stringify(content);
}

const autosave = async ({ forApproval = false, forGeneration = false, confirmRestoredText = false } = {}) => {
  if (workspaceDisposed || draftSaveConflict.value) return false;
  if (draftSourceUnreadable.value || looksEncryptedEnvelope(inputText.value)) {
    draftSaveFailure.value = approvalError.value = 'Saved draft text could not be opened. Saving is paused to preserve it. Reload the saved draft before editing.';
    return false;
  }
  if (pendingTextRestore.value && !confirmRestoredText) return false;
  if (generating.value && !forGeneration) return;
  if ((approvingNote.value && !forApproval) || treatmentSummaryProviderSignedAt.value) return;
  if (needsActualProgressSession.value) return;
  if(narrivaServicePending.value)return;
  // The public demo never persists authored content, including interval autosaves.
  if (props.demoPresentation) return;
  if (autosaveBusy) { autosaveRequested = true; return; }
  if (!canUseTool.value || chartNoteReadOnly.value || durationCodeMismatch.value || isWorkspaceHydrating()) return;
  const seq = workQueueActivateSeq;
  const loadSeq = draftLoadSeq;
  const targetDraftId = draftId.value;
  let savedDraftId = targetDraftId;
  const clientId = effectiveClientId.value;
  const actorId = authStore.user?.id;
  const agencyId = noteAidAgencyId.value || currentAgencyId.value;
  const isCurrentSave = () => !workspaceDisposed && seq === workQueueActivateSeq && loadSeq === draftLoadSeq
    && actorId === authStore.user?.id && clientId === effectiveClientId.value && agencyId === (noteAidAgencyId.value || currentAgencyId.value)
    && String(savedDraftId || '') === String(draftId.value || '');

  const { payload: currentPayload, rawInput } = draftSavePayload();
  // A nested field can change while this request is pending. Keep both the
  // transmitted content and its acknowledgment fingerprint bound to one snapshot.
  const payload = JSON.parse(JSON.stringify(currentPayload));
  const fingerprint = draftPayloadFingerprint(payload);
  if (targetDraftId && String(lastSavedDraftId) === String(targetDraftId) && lastSavedDraftFingerprint === fingerprint) return true;

  // Create only after the clinician writes or dictates — client/initials/DOS
  // from a work-queue click must not spawn a new empty draft each time.
  const hasNoteBody = hasAuthoredDraftPayload(payload) || hasUnpersistedSmartNotesAnswers();
  if (!targetDraftId && !hasNoteBody) return;
  if (seq !== workQueueActivateSeq) return;

  const restoreAtSave = pendingTextRestore.value;
  const capture = captureWorkspaceRecovery();
  autosaveBusy = true;
  autosaveState.value='Saving…';
  let acknowledgedDraft = null;
  try {
    if (!targetDraftId) {
      const createPayload = restoreAtSave?.recoverySource ? { ...payload, restoreSource: 'device',
        restoredText: { inputText: rawInput, sections: payload.outputJson?.sections || {},
          ...(useCsNoteBuildPathway.value ? { smartNotes: JSON.parse(JSON.stringify(authoredGuidedAnswers())) } : {}) } } : payload;
      const res = await api.post('/clinical-notes/drafts', createPayload, { skipGlobalLoading: true });
      if (!isCurrentSave() || isWorkspaceHydrating()) return;
      if (payload.attendanceIntent) draftAttendanceNotice.value = noteDraftAttendanceNotice(res?.data?.attendance);
      const created = res?.data?.draft || null;
      if (!created?.id || !created.draftRevision) throw new Error('The server did not confirm this draft save. Your text is still here.');
      acknowledgedDraft = created;
      draftId.value = created?.id || null;
      savedDraftId = draftId.value;
      currentDraftCreatedAt.value = created?.created_at || new Date().toISOString();
      if (created?.id) {
        recentDrafts.value = [
          created,
          ...recentDrafts.value.filter((d) => String(d.id) !== String(created.id))
        ];
        rememberOpenDraftRoute(created.id);
        if (res?.data?.draftCreated === false || rawInput.trim() && Object.hasOwn(created, 'input_text') && String(created.input_text || '') !== rawInput) {
          draftSaveConflict.value = clinicalDraftConflictMessage;
          approvalError.value = 'An existing saved draft was found. ' + clinicalDraftConflictMessage;
          autosaveRequested = false;
          cancelPendingAutosave();
          lastSavedAt.value = '';
          return false;
        }
        rememberDraftRevision(created);
        const dayKey = draftCreatedKey(currentDraftCreatedAt.value);
        openDateGroups.value = { ...openDateGroups.value, [dayKey]: true };
        if (activeWorkQueueItemId.value) {
          workQueueItems.value = (workQueueItems.value || []).map((row) =>
            String(row.id) === String(activeWorkQueueItemId.value)
              ? {
                  ...row,
                  draftId: created.id,
                  status: DOC_STATUS.STARTED,
                  docStatus: DOC_STATUS.STARTED
                }
              : row
          );
          persistWorkQueue();
        }
      }
    } else {
      if (String(draftId.value || '') !== String(targetDraftId)) return;
      const requestPayload = restoreAtSave ? { agencyId, expectedRevision: payload.expectedRevision,
        ...(restoreAtSave.historyId ? { restoredFromHistoryId: restoreAtSave.historyId } : { restoreSource: 'device' }),
        restoredText: { inputText: rawInput, sections: payload.outputJson?.sections || {},
          ...(!restoreAtSave.historyId && useCsNoteBuildPathway.value ? { smartNotes: authoredGuidedAnswers() } : {}) } } : payload;
      const res = await api.patch(`/clinical-notes/drafts/${targetDraftId}`, JSON.parse(JSON.stringify(requestPayload)), { skipGlobalLoading: true });
      if (!isCurrentSave()) return;
      acknowledgedDraft = res?.data?.draft;
      if (String(acknowledgedDraft?.id || '') !== String(targetDraftId) || !acknowledgedDraft?.draftRevision) {
        throw new Error('The server did not confirm this draft save. Your text is still here.');
      }
      rememberDraftRevision(acknowledgedDraft);
      if (payload.attendanceIntent) draftAttendanceNotice.value = noteDraftAttendanceNotice(res?.data?.attendance);
      recentDrafts.value = (recentDrafts.value || []).map((d) =>
        String(d.id) === String(targetDraftId)
          ? {
              ...d,
              ...res.data?.draft,
              output_json: res.data?.draft?.output_json ?? (payload.outputJson === undefined ? d.output_json : JSON.stringify(payload.outputJson)),
              date_of_service: payload.dateOfService || d.date_of_service,
              initials: payload.initials ?? d.initials,
              client_id: Object.prototype.hasOwnProperty.call(payload, 'clientId')
                ? payload.clientId
                : d.client_id,
              client_full_name: payload.clientId
                ? d.client_full_name
                : (Object.prototype.hasOwnProperty.call(payload, 'clientId') ? null : d.client_full_name),
              service_code: payload.serviceCode ?? d.service_code,
              input_text: payload.inputText !== undefined ? payload.inputText : d.input_text
            }
          : d
      );
    }
    lastSavedAttendanceInput = rawInput;
    lastSavedDraftId = draftId.value;
    const persistedPayload = { ...payload };
    delete persistedPayload.clinicalSessionId;
    delete persistedPayload.officeEventId;
    if (persistedPayload.unlinkClient) { delete persistedPayload.unlinkClient; delete persistedPayload.clientId; }
    // History restoration deliberately writes only text. Other edits made after
    // choosing that version must remain dirty and take the ordinary save path.
    if (restoreAtSave && targetDraftId) {
      const restoredPayload = JSON.parse(JSON.stringify(restoreAtSave.basePayload));
      restoredPayload.inputText = rawInput;
      restoredPayload.outputJson = { ...(restoredPayload.outputJson || {}),
        sections: JSON.parse(JSON.stringify(payload.outputJson?.sections || {})) };
      if (!restoreAtSave.historyId && payload.outputJson?.meta?.smartNotes) {
        restoredPayload.outputJson.meta ||= {};
        const answers = Object.fromEntries(Object.entries(payload.outputJson.meta.smartNotes).filter(([key]) =>
          Object.hasOwn(createEmptyCsNoteBuildState(), key) && !recoveryGuidedExcluded.has(key)));
        restoredPayload.outputJson.meta.smartNotes = { ...(restoredPayload.outputJson.meta.smartNotes || {}), ...answers,
          startConfirmed: false, endConfirmed: false, participantsConfirmed: false, planAccepted: false };
      }
      for (const key of Object.keys(restoredPayload.outputJson.meta || {})) {
        if (/progressEvidence|generationReceipt|reviewToken|reviewId|reviewReceipt|quickSign|complianceReview|approvedReview|sectionOverrides|draftApproval|approvalToken|narrivaReview|narrivaPreflight/i.test(key)) delete restoredPayload.outputJson.meta[key];
      }
      lastSavedDraftPayload = restoredPayload;
      lastSavedDraftFingerprint = draftPayloadFingerprint(restoredPayload);
    } else {
      lastSavedDraftPayload = JSON.parse(JSON.stringify(persistedPayload));
      lastSavedDraftFingerprint = draftPayloadFingerprint(persistedPayload);
    }
    if (pendingTextRestore.value === restoreAtSave) pendingTextRestore.value = null;
    persistClientUnlink = false;
    lastSavedAt.value = new Date().toLocaleString();
    draftSaveFailure.value = ''; approvalError.value = '';
    draftSaveReceiptVersion.value++;
    void acknowledgeWorkspaceRecovery(capture, restoreAtSave?.recoverySource);
    if (hasUnsavedWorkspaceDraft()) autosaveRequested = true;
    return true;
  } catch (e) {
    if (!isCurrentSave()) return;
    const status = Number(e?.response?.status || 0);
    if (status === 404 && targetDraftId) {
      dropMissingDraftFromUi(targetDraftId);
    }
    pauseRejectedDraft(e);
    approvalError.value = draftSaveConflict.value || e?.response?.data?.error?.message || e?.message || 'Draft could not be saved. Keep this page open and retry.';
    draftSaveFailure.value = approvalError.value;
  } finally {
    autosaveBusy = false;
    if (isCurrentSave()) autosaveState.value = draftSaveConflict.value ? 'Saving paused' : draftSaveFailure.value ? 'Not saved' : hasUnsavedWorkspaceDraft() ? 'Changes waiting to save' : lastSavedAt.value ? 'Saved to server' : '';
    if (autosaveRequested && isCurrentSave() && !draftSaveConflict.value) { autosaveRequested=false; scheduleAutosave(0); }
  }
};

async function ensureConfidentialDraft() {
  const session = sessionClinicalSessionId.value;
  const client = effectiveClientId.value;
  await saveDraftNow();
  return session === sessionClinicalSessionId.value && client === effectiveClientId.value ? draftId.value : null;
}

async function saveDraftNow() {
  if (needsActualProgressSession.value) { approvalError.value = 'Choose an actual session from the client’s to-do list before starting a progress note.'; return; }
  if(narrivaServicePending.value){approvalError.value='Save the selected service in Encounter details.';document.getElementById('encounter-service-confirmation')?.focus();return;}
  if (savingDraftManual.value || isWorkspaceHydrating()) return;
  savingDraftManual.value = true;
  approvalError.value = '';
  try {
    await persistNarrivaActualTime();
    const saved = await autosave({ confirmRestoredText: !!pendingTextRestore.value });
    if (saved && draftId.value && lastSavedAt.value && !hasUnsavedWorkspaceDraft()) {
      approvalMessage.value = `Draft saved (${lastSavedAt.value}).`;
    } else if (!draftId.value) {
      approvalMessage.value =
        'Add a client, initials, or note text, then Save — date of service alone won’t create a draft.';
    }
    return Boolean(saved && draftId.value && !hasUnsavedWorkspaceDraft());
  } catch(error) { approvalError.value=error.response?.data?.error?.message || error.message || 'Treatment time could not be saved.';
  } finally {
    savingDraftManual.value = false;
  }
}

async function prepareDraftAppointmentRepair(){
  if(durationCodeMismatch.value || isWorkspaceHydrating())throw new Error('Finish reviewing the service code and duration before linking this draft.');
  cancelPendingAutosave();
  const deadline=Date.now()+10000;
  while(autosaveBusy && Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
  if(autosaveBusy)throw new Error('The source text is still saving. Wait for Draft saved and try again.');
  if (needsActualProgressSession.value) {
    // The relationship repair is permitted before authoring. Keep any local
    // edits until the confirmed real session can accept the normal draft save.
    saveAfterAppointmentRepair = true;
    return;
  }
  const saved = await autosave();
  if(!saved)throw new Error(approvalError.value || 'Save the draft before linking its appointment.');
}
function onDraftAppointmentContext(context) {
  if (Number(context.draftId) !== Number(draftId.value) || Number(context.clinicalSessionId) !== Number(sessionClinicalSessionId.value)) return;
  const instant = value => {
    if (!value) return null;
    const text = String(value).replace(' ', 'T');
    return /(?:Z|[+-]\d\d:\d\d)$/.test(text) ? text : `${text}Z`;
  };
  sessionSourceTimezone.value = context.sourceTimezone || '';
  sessionAppointmentId.value = Number(context.appointmentId) || null;
  sessionBillingEncounterId.value = Number(context.billingEncounterId) || null;
  sessionOfficeEventId.value = Number(context.officeEventId) || sessionOfficeEventId.value || null;
  sessionScheduledStart.value = instant(context.startAt);
  sessionScheduledEnd.value = instant(context.endAt);
  if (!sessionLocationLabel.value && !sessionLocationEdited.value && !outputObj.value?.meta?.sessionContext?.locationCleared && context.locationLabel) sessionLocationLabel.value = context.locationLabel;
  // Existing documented times and duration take precedence over calendar defaults.
  applySessionTimingDefaults();
  if (saveAfterAppointmentRepair && hasActualSessionContext.value) {
    saveAfterAppointmentRepair = false;
    scheduleAutosave(200);
  }
}
async function onDraftAppointmentRepaired(draft){
  if (Number(draft?.id) !== Number(draftId.value)) return;
  rememberDraftRevision(draft);
  sessionClinicalSessionId.value=Number(draft.clinical_session_id)||null;
  sessionOfficeEventId.value=Number(draft.office_event_id)||null;
  recentDrafts.value=recentDrafts.value.map(row=>Number(row.id)===Number(draft.id)?draft:row);
  const query={...route.query,clinicalSessionId:String(draft.clinical_session_id)};
  delete query.clinical_session_id;delete query.office_event_id;
  if(draft.office_event_id)query.officeEventId=String(draft.office_event_id);else delete query.officeEventId;
  await router.replace({query});
  approvalMessage.value='Draft linked to the selected appointment. Review the normal intake, treatment-plan and signing requirements.';
}

function onDateOfServiceChanged() {
  // Persist DOS immediately when the clinician changes it (existing draft or enough context).
  saveDraftNow();
}

watch(dateOfService, (next, prev) => {
  if (prev === undefined) return;
  if (isWorkspaceHydrating()) return;
  if (String(next || '') === String(prev || '')) return;
  // Auto-persist DOS once a draft exists (Save still creates new drafts).
  if (!draftId.value) return;
  onDateOfServiceChanged();
});

function formatCreatedDisplay(raw) {
  try {
    if (!raw) return '—';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
    return d.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return String(raw || '—');
  }
}

const canDeleteCurrentDraft = computed(() => {
  if (!draftId.value) return false;
  // Note Workspace drafts are never provider-signed clinical notes; signed session notes live elsewhere.
  const row = (recentDrafts.value || []).find((d) => String(d.id) === String(draftId.value));
  if (row?.provider_signed_at || row?.signed_at || row?.content_review_source === 'provider_review') return false;
  return true;
});

async function clearDraftFromRouteQuery() {
  if (isEmbedded.value) return;
  if (route.query?.draftId == null && route.query?.draft_id == null) return;
  const q = { ...route.query };
  delete q.draftId;
  delete q.draft_id;
  await router.replace({ query: q }).catch(() => {});
}

function agencyIdForDraftDelete(row = null) {
  return Number(
    row?.agency_id
    || row?.agencyId
    || selectedClient.value?.agency_id
    || selectedClient.value?.agencyId
    || noteAidAgencyId.value
    || currentAgencyId.value
    || 0
  ) || null;
}

async function deleteCurrentDraft() {
  if (!canDeleteCurrentDraft.value || deletingCurrentDraft.value) return;
  if (!window.confirm('Delete this draft note? This cannot be undone.')) return;
  deletingCurrentDraft.value = true;
  approvalError.value = '';
  try {
    const row = (recentDrafts.value || []).find((d) => String(d.id) === String(draftId.value));
    const res = await api.post(
      '/clinical-notes/drafts/delete',
      {
        agencyId: agencyIdForDraftDelete(row),
        draftIds: [Number(draftId.value)]
      },
      { skipGlobalLoading: true }
    );
    if (!Number(res?.data?.deletedCount || 0)) {
      approvalError.value = 'Draft was not deleted. Try again, or open it from the client chart.';
      return;
    }
    const id = draftId.value;
    if (autosaveDebounceTimer) {
      clearTimeout(autosaveDebounceTimer);
      autosaveDebounceTimer = null;
    }
    draftId.value = null;
    currentDraftCreatedAt.value = null;
    outputObj.value = null;
    inputText.value = '';
    recentDrafts.value = (recentDrafts.value || []).filter((d) => String(d.id) !== String(id));
    approvalMessage.value = 'Draft deleted.';
    await clearDraftFromRouteQuery();
    await fetchWorkQueueFromApi(authStore.user?.id);
    await loadRecent();
    closeNoteWorkspace();
  } catch (e) {
    approvalError.value = e.response?.data?.error?.message || e.message || 'Failed to delete draft';
  } finally {
    deletingCurrentDraft.value = false;
  }
}

async function onLibrarySidebarDelete(row) {
  if (!row) return;
  // Left library never removes a work-queue ToDo. Only the work-queue panel removes queue items.
  // Deleting a draft resets any linked ToDo to not started (session stays queued).
  const draftIdToDelete = Number(row.draftId || row.raw?.id || 0) || null;
  const isDraftRow = row.source === 'draft' || (draftIdToDelete && row.source !== 'signed_note');
  const linkedWorkQueueId = row.workQueueId || (row.source === 'work_queue' ? row.raw?.id : null);

  if (row.source === 'work_queue' && !draftIdToDelete) {
    // Pure ToDo shell in the left list — keep it queued; do not remove.
    approvalMessage.value = 'This session stays in the work queue. Remove it from the work queue panel if you no longer need the ToDo.';
    return;
  }

  if (row.docStatus === 'signed' || row.raw?.provider_signed_at || row.source === 'signed_note') {
    approvalError.value = 'Signed notes cannot be deleted.';
    return;
  }

  if (!isDraftRow || !draftIdToDelete) return;
  if (!window.confirm('Delete this draft note? The session stays in the work queue as not started.')) return;

  try {
    const res = await api.post(
      '/clinical-notes/drafts/delete',
      {
        agencyId: agencyIdForDraftDelete(row.raw),
        draftIds: [Number(draftIdToDelete)]
      },
      { skipGlobalLoading: true }
    );
    if (!Number(res?.data?.deletedCount || 0)) {
      approvalError.value = 'Draft was not deleted.';
      return;
    }
    if (String(draftId.value) === String(draftIdToDelete)) {
      if (autosaveDebounceTimer) {
        clearTimeout(autosaveDebounceTimer);
        autosaveDebounceTimer = null;
      }
      draftId.value = null;
      currentDraftCreatedAt.value = null;
      outputObj.value = null;
      inputText.value = '';
      await clearDraftFromRouteQuery();
    }
    // Reset linked ToDo(s) to not started — never remove from work queue here.
    workQueueItems.value = (workQueueItems.value || []).map((item) => {
      const matchById = linkedWorkQueueId && String(item.id) === String(linkedWorkQueueId);
      const matchByDraft = String(item.draftId || '') === String(draftIdToDelete);
      if (!matchById && !matchByDraft) return item;
      return {
        ...item,
        draftId: null,
        status: DOC_STATUS.NOT_STARTED,
        docStatus: DOC_STATUS.NOT_STARTED
      };
    });
    if (linkedWorkQueueId && activeWorkQueueItemId.value === linkedWorkQueueId) {
      activeWorkQueueItemId.value = null;
    }
    persistWorkQueue();
    await loadRecent();
    await fetchWorkQueueFromApi(authStore.user?.id);
    if (!draftId.value) {
      const session = (workQueueItems.value || []).find(item => (linkedWorkQueueId && String(item.id) === String(linkedWorkQueueId)) || Number(item.clinicalSessionId || 0) > 0 && Number(item.clinicalSessionId) === Number(row.raw?.clinical_session_id || row.clinicalSessionId || 0));
      if (session) await activateWorkQueueItem(session);
      else closeNoteWorkspace();
    }
    approvalMessage.value = 'Draft deleted. The session is ready to start again in My Work.';
  } catch (e) {
    approvalError.value = e.response?.data?.error?.message || e.message || 'Failed to delete draft';
  }
}

const toggleRecording = async () => {
  const recordingOwnerSeq = draftLoadSeq;
  if (recordingBusy.value) return;
  recordingConsentError.value = '';
  if (recording.value) {
    try {
      recordingBusy.value = true;
      mediaRecorder?.stop?.();
      stopTranscription();
      window.setTimeout(() => {
        if (recordingBusy.value && !recording.value) {
          recordingBusy.value = false;
        }
      }, 2500);
    } catch {
      recording.value = false;
      recordingBusy.value = false;
    }
    return;
  }

  try {
    if (isSessionRecording.value) {
      consentSessionError.value = '';
      if (clientPresentInRecording.value && !clientConsentOnFile.value) {
        recordingConsentError.value = 'Select whether client consent is already on file.';
        return;
      }
      if (clientPresentInRecording.value && clientConsentOnFile.value === 'no' && !clientConsentTaskId.value) {
        recordingConsentError.value = 'Launch and complete the client consent signing session before recording.';
        return;
      }
      if (clientPresentInRecording.value && clientConsentOnFile.value === 'no') {
        const clientDone = await isConsentTaskFinalized(clientConsentTaskId.value);
        if (!clientDone) {
          recordingConsentError.value = 'Client consent signing is not finalized yet.';
          openConsentSigningSession(clientConsentTaskId.value);
          return;
        }
      }
      if (additionalParticipantPresent.value && !additionalParticipantConsentOnFile.value) {
        recordingConsentError.value = 'Select whether additional-participant consent is already on file.';
        return;
      }
      if (
        additionalParticipantPresent.value
        && additionalParticipantConsentOnFile.value === 'no'
        && !additionalParticipantConsentTaskId.value
      ) {
        recordingConsentError.value = 'Launch and complete the additional-person signing session before recording.';
        return;
      }
      if (
        additionalParticipantPresent.value
        && additionalParticipantConsentOnFile.value === 'no'
      ) {
        const additionalDone = await isConsentTaskFinalized(additionalParticipantConsentTaskId.value);
        if (!additionalDone) {
          recordingConsentError.value = 'Additional-participant consent signing is not finalized yet.';
          openConsentSigningSession(additionalParticipantConsentTaskId.value);
          return;
        }
      }
      if (requiresConsentTemplateSelection.value && !String(selectedAudioAgreementTemplateId.value || '').trim()) {
        recordingConsentError.value = 'Select an audio recording agreement template for this session.';
        return;
      }
    }
    recordingBusy.value = true;
    audioChunks = [];
    const acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (recordingOwnerSeq !== draftLoadSeq) { acquiredStream.getTracks().forEach((track) => track.stop()); return; }
    mediaStream = acquiredStream;
    const mr = new MediaRecorder(mediaStream);
    mediaRecorder = mr;
    audioMimeType.value = mr.mimeType || '';
    mr.ondataavailable = (e) => {
      if (e?.data && e.data.size > 0) audioChunks.push(e.data);
    };
    mr.onstop = () => {
      (async () => {
        try {
          const blob = new Blob(audioChunks, { type: mr.mimeType || 'audio/webm' });
          const hasTranscriptText = transcriptSource.value === 'audio' && !!String(inputText.value || '').trim();
          if (hasTranscriptText) {
            // Privacy-first: if we already have transcript text, don't retain local audio.
            audioBlob.value = null;
            audioDurationSeconds.value = 0;
          } else {
            audioBlob.value = blob.size > 0 ? blob : null;
            audioDurationSeconds.value = audioBlob.value ? await getAudioBlobDurationSeconds(audioBlob.value) : 0;
          }
        } catch {
          audioBlob.value = null;
          audioDurationSeconds.value = 0;
        }
        try {
          mediaStream?.getTracks?.().forEach((t) => t.stop());
        } catch {
          // ignore
        }
        mediaStream = null;
        mediaRecorder = null;
        audioChunks = [];
        recording.value = false;
        recordingBusy.value = false;
        stopSpeakAudioAnalyser();
        stopTranscription();
        scheduleAutosave(400);
        if (inputMode.value === 'speak') {
          await nextTick();
          startSpeakVisualizerIdle();
        }
      })();
    };
    mr.onerror = () => {
      try {
        mediaStream?.getTracks?.().forEach((t) => t.stop());
      } catch {
        // ignore
      }
      mediaStream = null;
      mediaRecorder = null;
      audioChunks = [];
      recording.value = false;
      recordingBusy.value = false;
      stopSpeakAudioAnalyser();
      stopTranscription();
      void nextTick().then(() => {
        if (inputMode.value === 'speak') startSpeakVisualizerIdle();
      });
    };
    mr.start();
    startTranscription();
    recording.value = true;
    recordingStartedAt.value = Date.now();
    speakRecordingSeconds.value = 0;
    recordingBusy.value = false;
    await nextTick();
    startSpeakVisualizer(mediaStream);
  } catch {
    recording.value = false;
    recordingBusy.value = false;
    stopSpeakVisualizer();
    stopTranscription();
  }
};

function resetWorkspaceAudio() {
  liveTranscript.value = '';
  stopTranscription();
  if (mediaRecorder) {
    mediaRecorder.onstop = null;
    mediaRecorder.ondataavailable = null;
    mediaRecorder.onerror = null;
    try { mediaRecorder.stop(); } catch { /* already stopped */ }
  }
  mediaStream?.getTracks?.().forEach((track) => track.stop());
  mediaRecorder = null;
  mediaStream = null;
  audioChunks = [];
  recording.value = false;
  recordingBusy.value = false;
  stopSpeakAudioAnalyser();
  clearAudio();
}

const clearAudio = () => {
  audioBlob.value = null;
  audioMimeType.value = '';
  audioDurationSeconds.value = 0;
};

const openRecordSessionModal = () => {
  recordSessionModalOpen.value = true;
  recordingPurpose.value = 'session';
  recordingConsentError.value = '';
};

const closeRecordSessionModal = () => {
  recordSessionModalOpen.value = false;
};

const startRecordingFromModal = async () => {
  recordingPurpose.value = 'session';
  await toggleRecording();
};

const transcribeAudioServer = async () => {
  if (!canServerTranscribe.value) return;
  if (!currentAgencyId.value) return;
  const requestClientId = effectiveClientId.value;
  const requestDraftId = draftId.value;
  const requestSeq = draftLoadSeq;
  try {
    serverTranscribing.value = true;
    serverTranscribeError.value = '';
    const fd = new FormData();
    fd.append('agencyId', String(currentAgencyId.value));
    fd.append('recordingPurpose', String(recordingPurpose.value || 'dictation'));
    fd.append('writerMode', noteWriterMode.value);
    const name = `audio.${(audioBlob.value.type || '').includes('webm') ? 'webm' : 'blob'}`;
    fd.append('audio', audioBlob.value, name);
    const res = await api.post('/clinical-notes/transcribe', fd, { skipGlobalLoading: true });
    if (requestSeq !== draftLoadSeq || requestClientId !== effectiveClientId.value || requestDraftId !== draftId.value) return;
    const transcript = String(res?.data?.transcriptText || '').trim();
    if (transcript) {
      appendTranscript(transcript);
      transcriptSource.value = 'audio';
      clearAudio();
    } else {
      serverTranscribeError.value = 'No transcript returned.';
    }
  } catch (e) {
    serverTranscribeError.value = e.response?.data?.error?.message || 'Failed to transcribe audio';
  } finally {
    serverTranscribing.value = false;
  }
};

const downloadAudioAgreementTemplate = async () => {
  const id = String(selectedAudioAgreementTemplateId.value || '').trim();
  if (!id) return;
  try {
    downloadingAudioAgreementTemplate.value = true;
    recordingConsentError.value = '';
    const resp = await api.get(`/document-templates/${id}/preview`, { responseType: 'blob' });
    const blob = resp?.data;
    if (!blob) throw new Error('No file returned');
    const selected = (audioAgreementTemplates.value || []).find((t) => String(t?.id) === id);
    const safeName = String(selected?.name || `audio-agreement-${id}`).replace(/[^a-zA-Z0-9._-]+/g, '_');
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  } catch (e) {
    recordingConsentError.value = e.response?.data?.error?.message || e.message || 'Failed to download agreement template';
  } finally {
    downloadingAudioAgreementTemplate.value = false;
  }
};

const openConsentSigningSession = (taskId) => {
  try {
    const id = Number(taskId || 0);
    if (!id) return;
    const url = orgTo(`/tasks/documents/${id}/sign`);
    window.open(url, '_blank', 'noopener,noreferrer');
  } catch {
    // ignore
  }
};

const launchConsentSigningSession = async (target) => {
  if (!canLaunchConsentSession.value) {
    consentSessionError.value = 'Select a consent/agreement template first.';
    return;
  }
  if (!currentAgencyId.value) return;
  const userId = Number(authStore.user?.id || 0);
  if (!userId) {
    consentSessionError.value = 'Could not determine current user for signing task.';
    return;
  }
  try {
    consentSessionLaunching.value = true;
    consentSessionError.value = '';
    const templateId = Number(selectedAudioAgreementTemplateId.value || 0);
    const selected = (audioAgreementTemplates.value || []).find((t) => Number(t?.id) === templateId);
    const consentLabel = target === 'additional' ? 'Additional-participant consent' : 'Client consent';
    const title = `${consentLabel} — ${selected?.name || 'Recording Agreement'}`;
    const payload = {
      agencyId: Number(currentAgencyId.value),
      templateId,
      title
    };
    const cid = retentionClientId.value;
    if (cid) payload.clientId = cid;
    const res = await api.post('/clinical-notes/consent-task', payload);
    const taskId = Number(res?.data?.id || 0) || null;
    if (!taskId) throw new Error('Task creation did not return an ID');
    if (target === 'additional') additionalParticipantConsentTaskId.value = taskId;
    else clientConsentTaskId.value = taskId;
    openConsentSigningSession(taskId);
  } catch (e) {
    consentSessionError.value = e.response?.data?.error?.message || e.message || 'Failed to launch consent signing session';
  } finally {
    consentSessionLaunching.value = false;
  }
};

const isConsentTaskFinalized = async (taskId) => {
  const id = Number(taskId || 0);
  if (!id) return false;
  try {
    const res = await api.get(`/document-signing/${id}`);
    return !!String(res?.data?.signedDocument?.signed_pdf_path || '').trim();
  } catch {
    return false;
  }
};

const transcriptSource = ref('');

const narrativeLimit = computed(() => isTerminationAid.value ? 1500000 : ['narriva','smart_notes'].includes(noteWriterMode.value) ? 150000 : 12000);
const appendTranscript = (text) => {
  const trimmed = String(text || '').trim();
  if (!trimmed) return;
  const current = String(inputText.value || '');
  const combined = `${current}${current && !current.endsWith(' ') ? ' ' : ''}${trimmed}`.trim();
  inputText.value = combined;
  if (combined.length > narrativeLimit.value) generateError.value = `This transcript exceeds the ${narrativeLimit.value.toLocaleString()}-character generation limit. Review the complete text before generating.`;
  scheduleAutosave(800);
};

const startTranscription = () => {
  liveTranscript.value = '';
  transcribing.value = false;
  const SpeechRec = privateSpeechRecognition();
  if (!SpeechRec) return;
  try {
    speechRecognition = new SpeechRec();
    speechRecognition.continuous = true;
    speechRecognition.interimResults = true;
    speechRecognition.lang = navigator?.language || 'en-US';
    const recognition = speechRecognition;
    const recordingClientId = effectiveClientId.value;
    const recordingDraftId = draftId.value;
    speechRecognition.onresult = (event) => {
      if (recognition !== speechRecognition || recordingClientId !== effectiveClientId.value || recordingDraftId !== draftId.value) return;
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = String(res?.[0]?.transcript || '').trim();
        if (!transcript) continue;
        if (res.isFinal) finalText += `${transcript} `;
        else interim += `${transcript} `;
      }
      liveTranscript.value = interim.trim();
      if (finalText.trim()) {
        appendTranscript(finalText);
        transcriptSource.value = 'audio';
        liveTranscript.value = '';
      }
      if (String(inputText.value || '').length >= (isTerminationAid.value ? 1499800 : 11800)) {
        stopTranscription();
      }
    };
    speechRecognition.onerror = () => {
      stopTranscription();
    };
    speechRecognition.onend = () => {
      transcribing.value = false;
    };
    speechRecognition.start();
    transcribing.value = true;
  } catch {
    stopTranscription();
  }
};

const stopTranscription = () => {
  if (String(liveTranscript.value || '').trim()) {
    appendTranscript(liveTranscript.value);
    transcriptSource.value = 'audio';
  }
  try {
    speechRecognition?.stop?.();
  } catch {
    // ignore
  }
  speechRecognition = null;
  transcribing.value = false;
  liveTranscript.value = '';
};

const generateNote = async ({ backgroundReview = false } = {}) => {
  if (finalizedNarriva.value && !isTerminationAid.value || generating.value) return;
  if (draftSaveConflict.value) { generateError.value = draftSaveConflict.value; return; }
  if (actualServiceCode.value === 'H0031' && assessmentKind.value !== (assessmentContext.value?.automaticKind || 'initial') && !assessmentKindConfirmed.value) {
    generateError.value = 'Confirm the selected assessment type before generating.';
    return;
  }
  const directDraft = backgroundReview && !isClientChartAid.value && !isReviewOnlyAid.value
    && !!(sessionClinicalSessionId.value || sessionOfficeEventId.value);
  const preflightReviewId = !directDraft && narrivaPreGenerationRequired.value ? narrivaReview.value?.id : null;
  if (preflightReviewId && !narrivaDraftApproved.value) { generateError.value = 'Review and approve each draft section before finalizing.'; return; }
  if (!directDraft && narrivaPreGenerationRequired.value && !narrivaPreflightReady.value) { generateError.value = 'Submit the current session narrative for compliance check, resolve the prompts here, then generate the note.'; return; }
  if (needsActualProgressSession.value) { generateError.value = 'Choose an actual session from the client’s to-do list before generating a progress note.'; return; }
  if(narrivaServicePending.value){generateError.value='Save the selected service in Encounter details before generating.';return;}
  if(narrivaFeatures.value.writing===false){generateError.value='Narriva writing is not enabled for this workspace. Your text is preserved.';return;}
  if (appointmentAlertBlocked.value) { generateError.value = 'Review the appointment alert above before continuing.'; return; }
  if (!isTerminationAid.value && (durationCodeMismatch.value)) return;
  if (progressPlanBlocksWriting.value) {
    generateError.value = encounterPlanBlockMessage.value || 'A treatment plan must be on file for this session before writing a progress note.';
    return;
  }
  const isRevisionPass = !!outputObj.value && (
    !!String(revisionInstruction.value || '').trim()
    || !!String(inputText.value || '').trim()
    || !!audioBlob.value
  );
  if (useCsNoteBuildPathway.value) {
    if (csGenerateDisabled.value && !isRevisionPass) return;
  } else if (generateDisabled.value && !isRevisionPass) {
    return;
  }
  if (!canUseTool.value) return;

  if (noteAidAgencyNeedsChoice.value && !noteAidAgencyId.value) {
    generateError.value = 'Choose which tenant this note belongs to before generating.';
    return;
  }

  if (useCsNoteBuildPathway.value) {
    const serialized = serializeCsNoteBuildForGenerate(csNoteBuildState.value, {
      dateOfService: dateOfService.value,
      serviceCode: actualServiceCode.value,
      locationLabel: sessionLocationLabel.value,
      clientInitials: initials.value,
      isTelehealth: csIsTelehealth.value,
      skipMse: skipMentalStatusExam.value
    });
    inputText.value = serialized;
    if (!skipMentalStatusExam.value) chartMentalStatus.value = { ...normalizeHistoricalMse(csNoteBuildState.value.mse), source: csNoteBuildState.value.mseSource || null };
    const mins = csContactMinutes(csNoteBuildState.value.startTime, csNoteBuildState.value.endTime);
    if (mins != null) sessionDurationMinutes.value = mins;
    if (csNoteBuildState.value.participantsMode) {
      sessionParticipants.value = csNoteBuildState.value.participantsMode;
    }
  }

  if (!await scrubCurrentNoteText()) return;

  if (showObjectiveRatings.value && (directDraft || !useCsNoteBuildPathway.value && !isRevisionPass)) {
    const needed = [];
    for (const g of activeTreatmentGoals.value) {
      for (const o of g.objectives || []) needed.push(String(o.id));
    }
    const rated = new Set(
      (sessionObjectiveRatings.value || [])
        .filter((r) => !r.raterKind || r.raterKind === 'clinician')
        .map((r) => String(r.objectiveId))
    );
    const missing = needed.filter((id) => !rated.has(id));
    if (missing.length) {
      generateError.value =
        'Rate each treatment objective (or choose Deferred / On hold / Not addressed) before generating.';
      return;
    }
  }

  const generationClientId = effectiveClientId.value;
  const generationAgencyId = noteAidAgencyId.value || currentAgencyId.value;
  const generationDraftSeq = draftLoadSeq;
  const generationQueueSeq = workQueueActivateSeq;
  const isCurrentGeneration = () => !workspaceDisposed && generationClientId === effectiveClientId.value
    && generationAgencyId === (noteAidAgencyId.value || currentAgencyId.value)
    && generationDraftSeq === draftLoadSeq && generationQueueSeq === workQueueActivateSeq;
  try {
    generating.value = true;
    generateError.value = '';
    const completingQueueItemId = activeWorkQueueItemId.value;
    if (directDraft && !sessionClinicalSessionId.value) await ensureClinicalSessionForApproval();
    if (!isCurrentGeneration()) return;
    cancelPendingAutosave();
    const deadline = Date.now() + 10000;
    while (autosaveBusy && Date.now() < deadline && isCurrentGeneration()) await new Promise(resolve => setTimeout(resolve, 50));
    if (!isCurrentGeneration()) return;
    if (autosaveBusy) { generateError.value = 'Wait for the draft to save, then try again.'; return; }
    if (directDraft || draftId.value) {
      const saved = await autosave({ forGeneration: true });
      if (!isCurrentGeneration()) return;
      if (!saved || !draftId.value) {
        generateError.value = approvalError.value || 'Wait for the draft to save, then try again.';
        return;
      }
    }

    const generationSourceFingerprint = () => JSON.stringify({
      planId: activeNotePlan.value?.id || null, prescribedFrequency: notePrescribedFrequency.value,
      inputText: inputText.value, revisionInstruction: revisionInstruction.value, writerMode: noteWriterMode.value,
      aidId: selectedAidId.value, serviceCode: actualServiceCode.value, dateOfService: dateOfService.value,
      initials: initials.value, draftId: draftId.value, durationMinutes: sessionDurationMinutes.value,
      clinicalSessionId: workspaceClinicalSessionId.value, officeEventId: workspaceOfficeEventId.value,
      startTime: sessionStartTimeLocal.value, endTime: sessionEndTimeLocal.value,
      participants: sessionParticipants.value, participantsDetail: sessionParticipantsDetail.value,
      location: sessionLocationModel.value, confirmations: narrivaContext(), structuredChart: draftStructuredChart(),
      objectiveRatings: sessionObjectiveRatings.value, interactiveComplexity: includeInteractiveComplexity.value,
      smartNotes: useCsNoteBuildPathway.value ? csNoteBuildState.value : null, sectionOverrides: { ...sectionOverrides }
    });
    const preparingSourceFingerprint = generationSourceFingerprint();
    const preparingAudio = audioBlob.value;
    const fd = new FormData();
    if (directDraft) fd.append('backgroundReview', 'true');
    if (preflightReviewId) {
      fd.append('preflightReviewId', String(preflightReviewId));
      fd.append('draftApproval', JSON.stringify(narrivaDraftApproval.value));
    }
    fd.append('agencyId', String(noteAidAgencyId.value || currentAgencyId.value));
    if (preferLearningSponsorForAid.value) fd.append('preferLearningSponsor', '1');
    fd.append('recordingPurpose', String(recordingPurpose.value || 'dictation'));
    fd.append('writerMode', noteWriterMode.value);
    if(narrivaUnderlyingCode.value)fd.append('underlyingServiceCode',narrivaUnderlyingCode.value);
    // Do NOT treat "no billing code" as auto-select — plans/termination/diagnosis use toolId only.
    const shouldAutoSelectCode = false; // Narriva never substitutes the actual encounter service automatically.
    if (!isTerminationAid.value && !shouldAutoSelectCode && actualServiceCode.value) {
      fd.append('serviceCode', actualServiceCode.value);
    }
    fd.append('autoSelectCode', String(shouldAutoSelectCode));
    if (!shouldAutoSelectCode && resolveGenerateToolId.value && !selectedAid.value?.autoSelect) {
      fd.append('toolId', useCsNoteBuildPathway.value ? 'clinical_cs_note_build' : (actualServiceCode.value==='H2011' && !/^custom_/.test(String(outputObj.value?.meta?.aidId || selectedAidId.value || '')) ? 'clinical_h2011_note' : String(resolveGenerateToolId.value)));
    } else if (useCsNoteBuildPathway.value) {
      fd.append('toolId', 'clinical_cs_note_build');
    }
    if (selectedProgram.value?.isCustom && selectedProgram.value?.name) {
      fd.append('programLabel', String(selectedProgram.value.name));
    } else if (showProgramDropdown.value && selectedProgramId.value) {
      fd.append('programId', String(selectedProgramId.value));
    }
    if (transcriptSource.value) fd.append('transcriptSource', transcriptSource.value);
    if (dateOfService.value) fd.append('dateOfService', String(dateOfService.value));
    if (requestedNotePlanId.value) fd.append('selectedTreatmentPlanId', String(requestedNotePlanId.value));
    if (planExceptionAccepted.value) fd.append('acknowledgePlanException', 'true');
    fd.append('dateWritten', String(effectiveCreatedDate.value));
    if (initials.value) fd.append('initials', String(initials.value));
    if (effectiveClientId.value) fd.append('clientId', String(effectiveClientId.value));
    const oeId = Number(workspaceOfficeEventId.value || 0);
    const csId = Number(workspaceClinicalSessionId.value || 0);
    if (oeId) fd.append('officeEventId', String(oeId));
    if (csId) fd.append('clinicalSessionId', String(csId));
    const planBits = [];
    const planCtx = planWithoutGoals.value ? '' : buildTreatmentPlanContextText(activeNotePlan.value, pastedPlanText.value);
    if (planCtx) planBits.push(planCtx);
    const dxLines = (chartDiagnoses.value || [])
      .filter((d) => d && (d.is_active == null || Number(d.is_active) === 1))
      .map((d) => `${d.icd10_code || ''}: ${d.description || ''}`.trim())
      .filter(Boolean);
    if (dxLines.length) {
      planBits.push(`Diagnosis on file:\n${dxLines.map((l) => `- ${l}`).join('\n')}`);
    }

    // Treatment Summary: auto-assemble attendance + scale history + plan; clinician text is additional info.
    let treatmentSummaryAssembled = '';
    if (isTreatmentSummaryAid.value && effectiveClientId.value) {
      if (!chartSessions.value.length && !chartObjectiveRatings.value.length) {
        await loadClientTreatmentPlan(effectiveClientId.value);
        if (!isCurrentGeneration()) return;
      }
      const progressExcerpts = [];
      const signedProgress = (chartNotesMeta.value || [])
        .filter((n) => n?.provider_signed_at)
        .filter((n) => {
          const t = String(n.note_type || n.title || '').toLowerCase();
          return t.includes('progress') || /^90\d{3}/.test(String(n.session_service_code || n.service_code || ''));
        })
        .slice(0, 5);
      for (const n of signedProgress) {
        try {
          const nr = await api.get(`/medical-billing/notes/${n.id}`, {
            params: { agencyId: noteAidAgencyId.value || currentAgencyId.value },
            skipGlobalLoading: true
          });
          if (!isCurrentGeneration()) return;
          const sections = nr?.data?.note?.outputJson?.sections || {};
          const bits = Object.entries(sections)
            .map(([k, v]) => `${k}: ${String(v || '').trim()}`)
            .filter((line) => line.length > 12)
            .slice(0, 6);
          if (bits.length) {
            progressExcerpts.push(
              `Note #${n.id} (${n.session_service_code || n.service_code || n.note_type || 'progress'} · ${String(n.created_at || '').slice(0, 10)}):\n${bits.join('\n').slice(0, 1200)}`
            );
          }
        } catch {
          // best-effort excerpts
        }
        if (!isCurrentGeneration()) return;
      }
      treatmentSummaryAssembled = buildTreatmentSummaryContextDocument({
        sessions: chartSessions.value,
        notes: chartNotesMeta.value,
        latestPlan: latestTreatmentPlan.value,
        pastedPlanText: pastedPlanText.value,
        diagnoses: chartDiagnoses.value,
        objectiveRatings: chartObjectiveRatings.value,
        progressNoteExcerpts: progressExcerpts,
        clinicianAdditionalText: inputText.value,
        clientStatus: selectedClient.value?.status || selectedClient.value?.lifecycle_status || ''
      });
    }

    const participantsLine = sessionParticipantsDetail.value
      ? `${sessionParticipants.value || 'Client Only'} (${sessionParticipantsDetail.value})`
      : (sessionParticipants.value || 'Client Only');
    const sessionBits = [
      'Session documentation context (clinician-confirmed):',
      `Participants: ${participantsLine}`,
      sessionDurationMinutes.value != null ? `Duration minutes: ${sessionDurationMinutes.value}` : null,
      sessionStartTimeLocal.value ? `Start: ${sessionStartTimeLocal.value}` : null,
      sessionEndTimeLocal.value ? `End: ${sessionEndTimeLocal.value}` : null,
      actualServiceCode.value ? `Service code: ${actualServiceCode.value}` : null,
      sessionLocationLabel.value ? `Location: ${sessionLocationLabel.value}` : null
    ].filter(Boolean);
    if (!skipMentalStatusExam.value && isMentalStatusExamComplete(chartMentalStatus.value, MSE_DOMAINS)) {
      sessionBits.push('Mental status exam recorded (structured).');
    }
    if (chartRiskAssessment.value?.patientDeniesAll) {
      sessionBits.push('Risk assessment: patient denies all areas of risk.');
    }
    planBits.push(sessionBits.join('\n'));
    // Ordinary individual progress notes already have the reviewed chart plan,
    // diagnoses, encounter header and clinician ratings on the server.
    const useReviewedContext = preflightReviewId && ['90832','90834','90837','H0004'].includes(actualServiceCode.value)
      && !String(selectedAidId.value).startsWith('custom_') && !includeInteractiveComplexity.value
      && !selectedProgram.value && !pastedPlanText.value.trim()
      && sessionParticipants.value === 'Client Only' && !sessionParticipantsDetail.value
      && !isMentalStatusExamComplete(chartMentalStatus.value, MSE_DOMAINS)
      && !chartRiskAssessment.value?.patientDeniesAll
      && !sessionObjectiveRatings.value.some(row => row.raterKind && row.raterKind !== 'clinician');
    if (planBits.length && !useReviewedContext) {
      fd.append('treatmentPlanContext', planBits.join('\n\n').slice(0, 8000));
    }
    const ratingsCtx = planWithoutGoals.value ? '' : buildObjectiveRatingsContextText(sessionObjectiveRatings.value);
    if (ratingsCtx && !useReviewedContext) fd.append('objectiveRatingsContext', ratingsCtx);
    if (selectedAidId.value) rememberRecentAid(libraryUserId.value, selectedAidId.value);
    fd.append(
      'includeInteractiveComplexity',
      String(!!includeInteractiveComplexity.value && showInteractiveComplexityOption.value)
    );
    let generateInput = String(inputText.value || '').trim();
    if (treatmentSummaryAssembled) {
      generateInput = treatmentSummaryAssembled;
    } else if (!generateInput && outputObj.value && !isTerminationAid.value) {
      const sections = Object.fromEntries(
        (displayPanels.value || []).map((p) => [p.id, panelText(p)])
      );
      generateInput = formatFullNoteCopy({
        sections,
        meta: outputObj.value?.meta || {},
        initials: initials.value,
        dateOfService: dateOfService.value,
        dateWritten: effectiveCreatedDate.value,
        noteTypeLabel: noteTypeDisplayLabel.value,
        includeInteractiveComplexity: includeInteractiveComplexity.value && showInteractiveComplexityOption.value
      });
    }
    if (!directDraft && !narrivaPreGenerationRequired.value && selectedAid.value?.isCustom && (selectedAid.value.systemPrompt || selectedAid.value.trainingNotes)) {
      const customBits = [
        'Custom Note Workspace training directions for this organization:',
        selectedAid.value.systemPrompt || '',
        selectedAid.value.trainingNotes || ''
      ].filter(Boolean).join('\n');
      generateInput = `${customBits}\n\n${generateInput}`;
    }
    if (!directDraft && !narrivaPreGenerationRequired.value && String(actualServiceCode.value || '').toUpperCase() === '90839') {
      generateInput = `${CRISIS_90839_SERVICE_DESCRIPTION}\n\n${generateInput}`;
    }
    if (isTerminationAid.value) fd.append('termination', JSON.stringify(terminationMetadata()));
    if (sessionDurationMinutes.value != null) fd.append('durationMinutes', String(sessionDurationMinutes.value));
    fd.append('inputText', generateInput);
    if (outputObj.value?.meta?.aidId || selectedAidId.value) fd.append('aidId', String(outputObj.value?.meta?.aidId || selectedAidId.value));
    if (String(revisionInstruction.value || '').trim()) {
      fd.append('revisionInstruction', String(revisionInstruction.value || '').trim());
    }
    if (draftId.value) {
      fd.append('draftId', String(draftId.value));
      if (draftRevision.value) fd.append('expectedRevision', draftRevision.value);
    }
    if (audioBlob.value) {
      const name = `audio.${(audioBlob.value.type || '').includes('webm') ? 'webm' : 'blob'}`;
      fd.append('audio', audioBlob.value, name);
    }

    const submittingPlan = activeNotePlan.value;

    const submittedSourceFingerprint = generationSourceFingerprint();
    const submittedAudio = audioBlob.value;
    if (!isCurrentGeneration()) return;
    if (preparingSourceFingerprint !== submittedSourceFingerprint || preparingAudio !== submittedAudio) {
      invalidateNarrivaReview();
      generateError.value = 'The note changed while its context was loading. Your text is preserved. Generate again with the current content.';
      return;
    }
    const res = await api.post('/clinical-notes/generate', fd, { skipGlobalLoading: true });
    if (!isCurrentGeneration()) return;
    if (submittedSourceFingerprint !== generationSourceFingerprint() || submittedAudio !== audioBlob.value) {
      invalidateNarrivaReview();
      if (narrivaPreGenerationRequired.value) narrivaReviewPhase.value = 'pre_generation';
      draftSaveConflict.value = clinicalDraftConflictMessage;
      cancelPendingAutosave();
      generateError.value = `The session content changed while generating. Your current text and prior note are preserved. ${draftSaveConflict.value}`;
      return;
    }
    outputObj.value = res?.data?.outputJson || null;
    if (outputObj.value && showProgressPlanFields.value) {
      const meta = outputObj.value.meta ||= {};
      meta.generatedPlanReference ||= {
        id: submittingPlan?.id || null, prescribedFrequency: splitTreatmentPlanSections(submittingPlan || {}).prescribedFrequency
      };
      if (submittingPlan && Number(submittingPlan.id) === Number(meta.generatedPlanReference.id)) notePlanOverride.value = submittingPlan;
      requestedNotePlanId.value = Number(meta.generatedPlanReference.id) || null;
    }
    aiContentGenerated.value = true;
    attestAiContentReviewed.value = false;
    lastGeneratedServiceCode.value = String(actualServiceCode.value || '').toUpperCase();
    serviceCodeChangedAfterGenerate.value = false;
    if (amendmentParentNoteId.value) {
      approvalMessage.value =
        `Regenerated with the new format — signing will save a new signed amendment copy of note #${amendmentParentNoteId.value} (original retained).`;
    }
    if (res?.data?.draftId) {
      draftId.value = res.data.draftId;
      rememberDraftRevision(res.data);
      if (!currentDraftCreatedAt.value) currentDraftCreatedAt.value = new Date().toISOString();
    }
    currentDraftArchivedAt.value = null;
    approvalMessage.value = '';
    archiveMessage.value = '';
    if (configReadyForCollapse.value) {
      configExpanded.value = false;
      noteWizardStep.value = 2;
    }

    // Capture a short progress-note excerpt for treatment-plan renewal suggestions.
    if (aidKind(selectedAid.value) === 'progress' && outputObj.value) {
      try {
        const sections = extractSections(outputObj.value) || {};
        const bits = ['Subjective', 'Objective', 'Assessment', 'Plan', 'Interventions']
          .map((k) => sections[k])
          .filter((t) => String(t || '').trim())
          .map((t) => String(t).trim());
        lastProgressNoteExcerpt.value = bits.join('\n\n').slice(0, 2500);
        // Soft suggest: progress notes may inform goal additions even without "improved".
        if (effectiveClientId.value && activeTreatmentGoals.value.length) {
          suggestUpdateTreatmentPlan.value = sessionObjectiveRatings.value.some(r => r.targetAchieved === true);
        }
      } catch {
        // ignore excerpt parse failures
      }
    }

    await nextTick();
    if (!isCurrentGeneration()) return;
    if (!preflightReviewId) await persistSessionObjectiveRatings();
    if (!isCurrentGeneration()) return;
    await autosave({ forGeneration: true });
    if (!isCurrentGeneration()) return;
    if (draftSaveConflict.value) { generateError.value = draftSaveConflict.value; return; }
    const needsSignature = !!(effectiveClientId.value && canApproveToClinicalRecord.value);
    if (completingQueueItemId) {
      if (needsSignature) {
        patchActiveWorkQueueStatus(DOC_STATUS.STARTED, {
          draftId: draftId.value || null
        }, completingQueueItemId);
      } else {
        markActiveWorkQueueItemCompleted(completingQueueItemId);
      }
    }
    await loadRecent();
    if (!isCurrentGeneration()) return;
    if (outputObj.value) {
      if (finalizedNarriva.value) {
        narrivaChecksSubmitted.value=false;
        invalidateNarrivaReview();
      }
      if (noteWriterMode.value === 'narriva' && !skipMentalStatusExam.value && showStructuredChartPanel.value) await focusGeneratedAssessment();
      else await scrollGeneratedOutputIntoView();
      if (directDraft && noteWriterMode.value === 'narriva' && narrivaComplianceRequired.value && narrivaFeatures.value.compliance !== false) {
        narrivaReviewPhase.value = 'output';
        void startNarrivaReview({ draftId: Number(draftId.value), phase: 'output', backgroundQuality: true });
      }
    }
  } catch (e) {
    if (!isCurrentGeneration()) return;
    const base = e.response?.data?.error?.message || e.message || 'Failed to generate note';
    const details = e.response?.data?.error?.details;
    generateError.value = details ? `${base} (${details})` : base;
    if (pauseRejectedDraft(e)) {
      generateError.value = draftSaveConflict.value;
      cancelPendingAutosave();
      autosaveRequested = false;
    }
    if (['NARRIVA_PREFLIGHT_STALE', 'NARRIVA_GENERATION_SOURCE_CHANGED'].includes(e.response?.data?.error?.code)) {
      invalidateNarrivaReview({ preserve: true });
    }
  } finally {
    generating.value = false;
  }
};

async function onCsProposePlan(state) {
  if (csProposingPlan.value) return;
  const clientId = Number(effectiveClientId.value), clinicalSessionId = Number(sessionClinicalSessionId.value), owner = workQueueActivateSeq;
  if (!clientId || !clinicalSessionId) { generateError.value = 'Open the scheduled session before requesting a plan proposal.'; return; }
  csProposingPlan.value = true;
  try {
    const inputText = serializeCsNoteBuildForGenerate({ ...csNoteBuildState.value, ...state }, { dateOfService: dateOfService.value, serviceCode: actualServiceCode.value, locationLabel: sessionLocationLabel.value, isTelehealth: csIsTelehealth.value, skipMse: skipMentalStatusExam.value });
    const { data } = await api.post('/note-aid/section-draft', { agencyId: Number(noteAidAgencyId.value || currentAgencyId.value), clientId, clinicalSessionId, serviceCode: actualServiceCode.value, selectedTreatmentPlanId: requestedNotePlanId.value || undefined, section: 'Plan', inputText, ...(planExceptionAccepted.value ? { acknowledgePlanException: true } : {}) }, { skipGlobalLoading: true });
    if (owner !== workQueueActivateSeq || clientId !== Number(effectiveClientId.value) || clinicalSessionId !== Number(sessionClinicalSessionId.value)) return;
    if (!String(data?.text || '').trim()) throw new Error('The writer did not return a plan proposal.');
    csNoteBuildState.value = { ...csNoteBuildState.value, ...state, planProposed: data.text, planEdited: data.text };
    csNoteBuildPanelRef.value?.setProposedPlan?.(data.text);
  } catch (error) { if (owner === workQueueActivateSeq) generateError.value = error.response?.data?.error?.message || error.message || 'The plan proposal could not be generated. Your entries are preserved.'; }
  finally { csProposingPlan.value = false; }
}

watch(isProgressAid, (ok) => {
  if (!ok && !usesFreeformCsPathway.value) notePathway.value = 'standard';
});

watch(showCsNoteBuildPathway, (ok) => {
  if (!ok) notePathway.value = 'standard';
});

watch(usesFreeformCsPathway, (freeformCs) => {
  // Never leave a freeform_cs aid on a SOAP-labeled mental model — standard = Freeform.
  if (freeformCs && notePathway.value !== 'csNoteBuild') notePathway.value = 'standard';
});

watch([isTerminationAid,noteWriterMode],([termination,mode])=>{if(termination){appointmentAlertBlocked.value=false;if(mode==='smart_notes')noteWriterMode.value='narriva';}});
watch(skipAiAid, (on) => {
  if (!on) {
    if (!outputObj.value?.meta?.manualSections) return;
    const sections = Object.fromEntries((mergedSectionEntries.value || []).filter(([, value]) => {
      const text = String(value || '').trim();
      return text && text !== 'Write this section…';
    }));
    outputObj.value = Object.keys(sections).length
      ? { ...outputObj.value, sections, meta: { ...outputObj.value.meta, manualSections: false } }
      : null;
    return;
  }
  if (!noteAidAllowManualWrite.value) {
    skipAiAid.value = false;
    return;
  }
  if (!isWorkspaceHydrating()) seedManualEmptySections();
});

watch(noteAidAllowManualWrite, (ok) => {
  if (!ok) skipAiAid.value = false;
});

watch(
  () => selectedAidId.value,
  () => {
    if (notePathway.value === 'soap') notePathway.value = 'standard';
    if (!isWorkspaceHydrating() && !draftId.value && !String(inputText.value || '').trim() && !outputObj.value) applyNarrivaMode(narrivaDefaultMode.value);
    if (!isWorkspaceHydrating() && skipAiAid.value && noteAidAllowManualWrite.value) {
      seedManualEmptySections();
    }
  }
);

function currentRecordSections() {
  let sections = Object.fromEntries(mergedSectionEntries.value || []);
  if ((narrivaComplianceRequired.value || noteWriterMode.value === 'manual') && !isClientChartAid.value && !isReviewOnlyAid.value) {
    delete sections['Consent for services'];
    if (narrivaConsentConfirmed.value) sections['Consent for services'] = encounterConsentStatement({
      ...sessionLocationModel.value, consentConfirmed: true, clientPresent: sessionClientPresent.value
    });
  }
  if (showNoteMedicalNecessity.value) {
    for (const title of Object.keys(sections)) if (noteSectionKind(title) === 'necessity') delete sections[title];
    if (noteMedicalNecessity.value.trim()) sections['Medical Necessity'] = noteMedicalNecessity.value.trim();
  }
  if (isProgressAid.value) {
    for (const title of Object.keys(sections)) if (noteSectionKind(title) === 'plan') delete sections[title];
    if (notePrescribedFrequency.value && noteTreatmentRecommendation.value !== 'terminate') sections['Prescribed Frequency of Treatment'] = notePrescribedFrequency.value;
    const hasRiskSection = Object.entries(sections).some(([title, value]) => /^risk assessment$/i.test(title) && String(value || '').trim());
    if (effectiveClientId.value && !narrivaRiskIncluded.value && !narrivaRiskRequired.value && !hasRiskSection) {
      sections['Risk Assessment'] = 'No risk assessment or contraindications documented.';
    }
    const context = progressContextSections({ ...narrivaInlineContext.value, diagnosesReferenceOnly: chartDiagnosisMode.value === 'chart' });
    for (const title of Object.keys(sections)) {
      const kind = noteSectionKind(title);
      if (Object.keys(context).some(key => noteSectionKind(key) === kind)) delete sections[title];
    }
    Object.assign(sections, context);
  }
  if (isIntakeOutput.value) {
    const problem = sections['Presenting Problem'];
    if (sessionPresentingProblemOverride.value !== null || !problem || problem === 'Write this section…') {
      sections['Presenting Problem'] = chartPresentingProblem.value;
    }
  }
  if (isIntakeOutput.value || showStructuredChartPanel.value) sections = intakeSectionsForRecord(sections, {
    mentalStatusExam: skipMentalStatusExam.value ? null : chartMentalStatus.value, skipMse: skipMentalStatusExam.value, riskAssessment: chartRiskAssessment.value,
    ...(isIntakeOutput.value ? { diagnoses: structuredChartDiagnoses.value, diagnosticJustification: chartDiagnosticJustification.value } : {})
  });
  if (isTerminationAid.value) {
    const labels = { goals_achieved: 'Treatment goals achieved', client_choice: 'Client elected to end treatment', lost_contact: 'Lost contact / discontinued attendance', transfer: 'Transfer to another provider or level of care', client_exchange: 'Referred to the Client Exchange for a new provider', lack_of_progress: 'Lack of progress', other: 'Other' };
    sections['Reason for Termination'] = [labels[terminationReason.value], terminationDetails.value].filter(Boolean).join('. ');
    if (!String(sections.Recommendations || '').trim() || /^Write this section[.…]*$/i.test(String(sections.Recommendations).trim())) sections.Recommendations = terminationRecommendation.value.trim();
  }
  return sections;
}

const chartRecordSections = computed(() => {
  let sections = clinicalNoteRecordSections(currentRecordSections());
  if (initialIntakeDocumentation.value) {
    sections = applyIntakeDocumentationReview(sections, {
      reviewed: intakeDocumentationReviewed.value, supervised: !!clinicalCosignSupervisor.value?.supervisor_id
    });
  }
  if (audioOnlyNote.value && audioOnlyReason.value.trim()) sections['Reason for Audio Only'] = audioOnlyReason.value.trim();
  return orderClinicalNoteSections(sections);
});
const buildApprovedPayloadText = () => Object.keys(chartRecordSections.value).length
  ? JSON.stringify({ sections: chartRecordSections.value }, null, 2) : '';

const ensureClinicalSessionForApproval = async () => {
  if (needsActualProgressSession.value) throw new Error('Link the actual session before saving or signing this progress note. Your draft text is preserved.');
  const existingSessionId = Number(
    workspaceClinicalSessionId.value || 0
  );
  if (existingSessionId) return existingSessionId;

  const agencyId = Number(noteAidAgencyId.value || currentAgencyId.value || 0);
  const officeEventId = Number(
    workspaceOfficeEventId.value || 0
  );
  const clientId = Number(
    effectiveClientId.value || 0
  );
  if (!agencyId || !clientId) {
    throw new Error('Link a client before saving this note to the clinical record.');
  }

  if (!officeEventId && !isClientChartAid.value && (isProgressAid.value || aidKind(selectedAid.value) === 'crisis')) {
    throw new Error('Choose the actual session from the client’s to-do list before saving a progress note to the clinical record.');
  }

  if (!officeEventId || isClientChartAid.value) {
    const res = await api.post('/clinical-data/sessions/bootstrap', {
      agencyId,
      clientId,
      noteOnly: true,
      serviceDate: dateOfService.value ? String(dateOfService.value).slice(0, 10) : null,
      serviceCode: isClientChartAid.value ? null : (actualServiceCode.value || null),
      noteType: isReviewOnlyAid.value
        ? (isTerminationAid.value ? 'TERMINATION' : (isMissedAppointmentAid.value ? 'MISSED_APPOINTMENT' : 'CONTACT_NOTE'))
        : (isTreatmentSummaryAid.value
          ? 'TREATMENT_SUMMARY'
          : (bookingContext.value?.noteType || 'PROGRESS_NOTE')),
      sourceTimezone: sessionSourceTimezone.value || agencyStore.currentAgency?.timezone || authStore.user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    });
    const sessionId = Number(res?.data?.session?.id || 0) || null;
    if (!sessionId) throw new Error('Could not create a chart session for this note.');
    sessionClinicalSessionId.value = sessionId;
    return sessionId;
  }

  const res = await api.post('/clinical-data/sessions/bootstrap', {
    agencyId,
    clientId,
    officeEventId,
    sourceTimezone: sessionSourceTimezone.value || agencyStore.currentAgency?.timezone || authStore.user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  });
  const sessionId = Number(res?.data?.session?.id || 0) || null;
  if (!sessionId) throw new Error('Could not resolve clinical session context.');
  sessionClinicalSessionId.value = sessionId;
  return sessionId;
};

const approveNoteOutput = async ({ silent = false, afterSign = 'queue' } = {}) => {
  if (progressPlanBlocksWriting.value) {
    approvalError.value = canAcknowledgePlanException.value
      ? 'Acknowledge the treatment plan status before signing.'
      : encounterPlanBlockMessage.value;
    return;
  }
  if (audioOnlyNote.value && !audioOnlyReason.value.trim()) {
    audioOnlyReasonMissing.value = true;
    showAidPicker.value = false;
    await nextTick();
    audioOnlyReasonField.value?.scrollIntoView?.({ block: 'center' });
    audioOnlyReasonField.value?.focus({ preventScroll: true });
    return;
  }
  if (needsActualProgressSession.value) { approvalError.value = 'Link the actual session before signing this progress note. Your draft text is preserved.'; return; }
  if(narrivaServicePending.value){approvalError.value='Save the selected service in Encounter details before signing.';return;}
  if (durationCodeMismatch.value) { approvalError.value = 'Review the duration and service code before signing.'; return; }
  if (silent) return;
  if (missingDiagnosisEventMonth.value) {
    approvalError.value = 'Enter the precipitating event month and year in Diagnoses before signing.';
    await focusDiagnosisEventMonth();
    return;
  }
  if (!mergedSectionEntries.value.length) return;
  if (approvingNote.value) return;
  if (!attestAccurateAndComplete.value || !attestMedicallyNecessary.value) {
    approvalError.value = isReviewOnlyAid.value
      ? 'Check both attestations (accurate & complete, and content review) before saving.'
      : 'Check both attestations (accurate & complete, and medically necessary) before signing.';
    return;
  }
  if (requiresAiReviewAttestation.value && !attestAiContentReviewed.value) {
    approvalError.value = 'Confirm you have reviewed the AI-generated content before signing.';
    return;
  }
  if (!canConfirmAndSign.value) {
    approvalError.value=noteSigningIssues.value.map(issue=>issue.message).join(' ');
    await goToSigningIssue(noteSigningIssues.value[0]);
    return;
  }
  try {
    approvingNote.value = true;
    cancelPendingAutosave();
    autosaveRequested = false;
    const deadline = Date.now() + 10000;
    while (autosaveBusy && Date.now() < deadline) await new Promise(resolve=>setTimeout(resolve,50));
    if (autosaveBusy) throw new Error('The draft is still saving. Try signing after it finishes.');
    approvalError.value = '';
    approvalMessage.value = '';
    const checkedEncounter=narrivaPreGenerationRequired.value && !!outputObj.value?.meta?.generationReceipt;
    const signingVersion=narrivaEditVersion;
    const clientId = Number(effectiveClientId.value || 0);
    const agencyId = Number(noteAidAgencyId.value || currentAgencyId.value || 0);
    const sessionId = await ensureClinicalSessionForApproval();
    const approvedPayload = buildApprovedPayloadText();
    if (!approvedPayload) throw new Error('No approved note content available to persist.');
    const serviceCodeForMetadata = isClientChartAid.value ? null : (actualServiceCode.value || null);
    const noteType = isReviewOnlyAid.value
      ? (isTerminationAid.value ? 'TERMINATION' : (isMissedAppointmentAid.value ? 'MISSED_APPOINTMENT' : 'CONTACT_NOTE'))
      : (isTreatmentSummaryAid.value
        ? 'TREATMENT_SUMMARY'
        : (isIntakeOutput.value ? 'INTAKE' : (bookingContext.value?.noteType || 'PROGRESS_NOTE')));
    const dos = dateOfService.value ? String(dateOfService.value).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const title = isReviewOnlyAid.value
      ? `${isTerminationAid.value ? 'Termination note' : (isMissedAppointmentAid.value ? 'Missed appointment' : 'Contact note')} ${dos}`.trim()
      : (isTreatmentSummaryAid.value
        ? `Treatment Summary ${dos}`.trim()
        : `${String(noteType).replace(/_/g, ' ')} ${serviceCodeForMetadata ? `(${serviceCodeForMetadata}) ` : ''}${dos}`.trim());
    const approvedDiagnosticJustification = recordDiagnosticJustification();
    const structuredChart = {
      ...draftStructuredChart(),
      intakeDiagnoses: isIntakeOutput.value ? intakeDiagnosisRecommendations.value : undefined,
      participants: sessionParticipantsDetail.value
        ? `${sessionParticipants.value} (${sessionParticipantsDetail.value})`
        : sessionParticipants.value,
      participantsMode: sessionParticipants.value,
      participantsDetail: sessionParticipantsDetail.value || null,
      durationMinutes: sessionDurationMinutes.value,
      startTime: sessionStartTimeLocal.value || null,
      endTime: sessionEndTimeLocal.value || null,
      locationLabel: sessionLocationLabel.value || null,
      ...sessionLocationMetadata(),
      treatmentRecommendation: noteTreatmentRecommendation.value || null,
      prescribedFrequency: !isTerminationAid.value && noteTreatmentRecommendation.value !== 'terminate' ? (String(notePrescribedFrequency.value || '').trim() || null) : null,
      patientPresent: sessionClientPresent.value,
      skippedMseReason: skipMentalStatusExam.value ? mentalStatusOmissionReason({serviceCode:actualServiceCode.value || selectedAid.value?.serviceCode,clientPresent:sessionClientPresent.value,skipped:true}) : null
    };
    const manualSections = !!skipAiAid.value || !!outputObj.value?.meta?.manualSections;
    const attachment = {
      title,
      notePayload: approvedPayload,
      noteType,
      templateVersion: bookingContext.value?.templateVersion || 'v1',
      serviceCode: serviceCodeForMetadata,
      modifiers: (billingAddons.value || []).map((a) => a.code),
      officeEventId: isClientChartAid.value
        ? undefined
        : (workspaceOfficeEventId.value || undefined),
      source: workspaceOfficeEventId.value && !isClientChartAid.value
        ? 'note_aid_approval'
        : 'note_aid_note_only',
      primaryDiagnosisId: isClientChartAid.value ? null : (primaryChartDiagnosis.value?.id || null),
      diagnosticJustification: isClientChartAid.value
        ? null
        : (approvedDiagnosticJustification || primaryChartDiagnosis.value?.justification || null),
      metadata: {
        generatedBy: 'clinical_note_generator',
        diagnosisCodes: orderedDiagnosisCodes(structuredChartDiagnoses.value),
        aiGenerated: !manualSections,
        manualSections,
        writerMode:noteWriterMode.value,
        narrivaPreflight: outputObj.value?.meta?.narrivaPreflight || null,
        underlyingServiceCode:narrivaUnderlyingCode.value || null,
        narrivaContext:narrivaContext(),
        presentingProblem:chartPresentingProblem.value || '',
        sessionContext:{...sessionLocationMetadata(),sourceTimezone:sessionSourceTimezone.value || null,locationLabel:sessionLocationLabel.value || null,durationMinutes:sessionDurationMinutes.value,startTimeLocal:sessionStartTimeLocal.value || null,endTimeLocal:sessionEndTimeLocal.value || null,participants:sessionParticipants.value,participantsDetail:sessionParticipantsDetail.value || null,serviceCode:serviceCodeForMetadata},
        objectiveRatings:sessionObjectiveRatings.value,
        treatmentPlanId: progressPlanIsCurrent.value || usingPendingTreatmentPlan.value ? activeNotePlan.value?.id || null : null,
        selectedTreatmentPlanId: (generatedPlanReference.value ? generatedPlanReference.value.id : requestedNotePlanId.value),
        model: manualSections ? null : (outputObj.value?.meta?.model || null),
        toolId: outputObj.value?.meta?.toolId || selectedAid.value?.toolId || null,
        aidId: outputObj.value?.meta?.aidId || selectedAid.value?.id || null,
        draftId: draftId.value || null,
        amendmentOfNoteId: amendmentParentNoteId.value || null,
        billingAddons: billingAddons.value || [],
        billingPrimaryUnits: billingPrimaryUnits.value || 1,
        includeInteractiveComplexity: !!includeInteractiveComplexity.value,
        interactiveComplexityPending: !!interactiveComplexityPromptOpen.value,
        includeAfterHours99051: !!includeAfterHours99051.value,
        questionnaireInstruments: Array.isArray(outputObj.value?.meta?.questionnaireInstruments)
          ? outputObj.value.meta.questionnaireInstruments
          : undefined,
        claimResubmittable: false,
        approvedAt: new Date().toISOString(),
        primaryDiagnosisId: isClientChartAid.value ? null : (primaryChartDiagnosis.value?.id || null),
        dateOfService: dos,
        officeEventId: isClientChartAid.value
          ? null
          : (workspaceOfficeEventId.value || null),
        missingCalendarAttachment: isClientChartAid.value
          || !(workspaceOfficeEventId.value || sessionAppointmentId.value),
        documentationFlow: isReviewOnlyAid.value
          ? 'review'
          : (isTreatmentSummaryAid.value ? 'provider_supervisor_sign' : undefined),
        skipSupervisorCosign: isReviewOnlyAid.value || (!isTreatmentSummaryAid.value && noteAidAutosignAfterReview.value),
        requiresSupervisorCosign: isTreatmentSummaryAid.value
          || !(isReviewOnlyAid.value || noteAidAutosignAfterReview.value),
        autosignAfterReview: !isTreatmentSummaryAid.value && !!noteAidAutosignAfterReview.value,
        printableDocument: !!isTreatmentSummaryAid.value,
        attachMode: isClientChartAid.value ? 'client_chart' : undefined,
        structuredChart: isClientChartAid.value ? null : structuredChart,
        smartNotes: useCsNoteBuildPathway.value ? csNoteBuildState.value : undefined,
        termination: isTerminationAid.value ? terminationMetadata() : null,
        terminationNextStep: noteTreatmentRecommendation.value === 'terminate' ? terminationNextStep.value : null,
        terminationTodoKey: noteTreatmentRecommendation.value === 'terminate' ? terminationTodoKey.value || null : null,
        treatmentRecommendation: noteTreatmentRecommendation.value || null,
        prescribedFrequency: !isTerminationAid.value && noteTreatmentRecommendation.value !== 'terminate' ? (String(notePrescribedFrequency.value || '').trim() || null) : null,
        clinicalCosignSupervisorId: clinicalCosignSupervisor.value?.supervisor_id || null,
        clinicalCosignSupervisorName: clinicalCosignSupervisorLabel.value || null,
        attestation: {
          accurateAndComplete: true,
          medicallyNecessary: !isReviewOnlyAid.value,
          contentReviewConfirmed: !!isReviewOnlyAid.value,
          aiContentReviewed: requiresAiReviewAttestation.value ? !!attestAiContentReviewed.value : null,
          attestedAt: new Date().toISOString()
        }
      }
    };
    // A transient signing failure must retry the same attached chart record.
    // Exclude only the new click timestamps from this in-memory comparison.
    const attachmentKey = checkedEncounter ? JSON.stringify([authStore.user?.id,sessionId,signingVersion,{
      ...attachment,metadata:{...attachment.metadata,approvedAt:undefined,
        attestation:{...attachment.metadata.attestation,attestedAt:undefined}}
    }]) : null;
    const retry = attachmentKey && pendingChartSignature?.key === attachmentKey ? pendingChartSignature : null;
    const createdNote = retry?.note || (await api.post(`/clinical-data/sessions/${sessionId}/notes`, attachment)).data?.note;
    const noteId = Number(createdNote?.id || 0);
    if (!noteId) throw new Error('The chart did not confirm the saved note. Your draft is preserved.');
    if (attachmentKey && !retry) pendingChartSignature={key:attachmentKey,note:createdNote};
    const reviewStatus = createdNote?.content_review_status || null;
    let reviewPassed = String(reviewStatus || '').toLowerCase() === 'passed';
    if (!reviewPassed && !manualSections && isReviewOnlyAid.value) reviewPassed = true;
    // Review-only without autosign: chart shows Review (no provider signature required).
    // Treatment summary: always provider-sign now; supervisor cosigns separately via panel / notes-to-sign.
    // Autosign after review / normal progress notes: apply provider signature.
    const shouldAutosign = noteId && (
      isReviewOnlyAid.value
        ? false
        : true
    );
    if (noteId && (isTerminationAid.value || isMissedAppointmentAid.value)) {
      const digest=await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(approvedPayload));
      const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
      await api.post(`/medical-billing/notes/${noteId}/review`,{agencyId:Number(noteAidAgencyId.value||currentAgencyId.value),contentReviewConfirmed:true,contentHash:hash},{skipGlobalLoading:true});
    }
    let terminationTodo = null;
    let intakePlanTodo = null;
    let providerSignatureAt = null;
    let awaitsCosign = false;
    const openTerminationAfterSign = ['now', 'after_progress'].includes(terminationNextStep.value);
    if (shouldAutosign && createdNote?.provider_signed_at) {
      providerSignatureAt = createdNote.provider_signed_at;
      awaitsCosign = createdNote.needsSupervisorCosign === true;
      pendingChartSignature = null;
    } else if (shouldAutosign) {
      if (checkedEncounter && signingVersion!==narrivaEditVersion) throw new Error('The note changed while saving. Review the updated note before signing.');
      try {
        const signRes = await api.post(
          `/medical-billing/notes/${noteId}/sign`,
          {
            agencyId: Number(noteAidAgencyId.value || currentAgencyId.value || 0),
            signingToken: createdNote?.signingToken,
            acknowledgedEventMonths: intakeUnknownAcknowledged.value ? intakeUnknownCodes.value : [],
            confirmDiagnosisUpdate: isProgressAid.value && progressDiagnosisChange.value?.publish===true,
            accurateAndComplete: true,
            ...(planExceptionAccepted.value ? { acknowledgePlanException: true } : {}),
            medicalNecessityAttested: !isReviewOnlyAid.value && !isTreatmentSummaryAid.value,
            contentReviewConfirmed: isReviewOnlyAid.value || isTreatmentSummaryAid.value
          },
          { skipGlobalLoading: true }
        );
        if (!signRes?.data?.signedAt) throw new Error('The server did not confirm the provider signature. Reload the saved note before continuing.');
        providerSignatureAt = signRes.data.signedAt;
        awaitsCosign = signRes.data.needsSupervisorCosign === true;
        pendingChartSignature=null;
        terminationTodo = signRes?.data?.terminationTodo || null;
        intakePlanTodo = signRes?.data?.intakePlanTodo || null;
        if (terminationTodo) {
          workQueueItems.value = [...workQueueItems.value.filter((row) => row.id !== terminationTodo.id), normalizeWorkQueueItemStatus(terminationTodo)];
          saveWorkQueue(authStore.user?.id, workQueueItems.value);
        }
      } catch (signErr) {
        throw new Error(signErr?.response?.data?.error?.message || signErr?.message || 'The note was saved, but signing failed. Review and retry the signature.');
      }
    }

    const chartSignatureMessage = awaitsCosign
      ? 'Note signed and submitted for supervisor co-signature.'
      : 'Note signed and saved to the chart.';

    if (isTreatmentSummaryAid.value && noteId) {
      treatmentSummaryNoteId.value = noteId;
      treatmentSummaryProviderSignedAt.value = providerSignatureAt;
      treatmentSummarySupervisorSignedAt.value = null;
    }

    inputText.value = '';
    transcriptSource.value = '';
    liveTranscript.value = '';
    clearAudio();
    revisionInstruction.value = '';
    attestAccurateAndComplete.value = false;
    attestMedicallyNecessary.value = false;
    attestAiContentReviewed.value = false;
    aiContentGenerated.value = false;
    const signedMsg = terminationTodo && !openTerminationAfterSign
      ? 'Progress note signed. A termination note to-do has been added.'
      : isTerminationAid.value ? (terminationReason.value === 'client_exchange' ? 'Review completed. Client remains active for Client Exchange reassignment.' : 'Termination review completed. Client is now inactive.')
      : isReviewOnlyAid.value
      ? (shouldAutosign
        ? 'Review complete — note saved to client chart and signed.'
        : 'Review complete — note saved to client chart.')
      : (isTreatmentSummaryAid.value
        ? 'Treatment Summary saved. Download/print PDF, then complete provider and clinical supervisor signatures.'
        : chartSignatureMessage);
    if (intakePlanTodo) {
      workQueueItems.value = [...workQueueItems.value.filter(row => row.id !== intakePlanTodo.id), normalizeWorkQueueItemStatus(intakePlanTodo)];
    }
    const nextQueue = intakePlanTodo || nextInQueueItem.value;
    const nextProgress = nextInProgressRow.value;
    const nextSameClientProgress = nextSameClientInProgressRow.value;
    const nextSameClientQueue = nextSameClientInQueueItem.value;
    markActiveWorkQueueItemSigned(providerSignatureAt);
    signatureNavigationAllowed = true;
    signatureNavigationScope = workspaceNavigationScope();
    // Refreshing the library can retire the signed draft. Drop its handle before
    // any close/next-note path runs and keep autosave suspended through navigation.
    cancelPendingAutosave();
    draftId.value = null;
    invalidateNarrivaReview();
    await loadRecent();

    const mode = afterSign === 'progress'
      || afterSign === 'queue'
      || afterSign === 'close'
      || afterSign === 'same_client'
      ? afterSign
      : 'close';

    if (terminationTodo && openTerminationAfterSign) {
      await activateWorkQueueItem(terminationTodo);
      approvalMessage.value = 'Progress note signed. Complete the termination review.';
      return;
    }
    if (terminationTodo) approvalMessage.value = 'Progress note signed. A termination note to-do has been added.';

    if (mode === 'same_client' && intakePlanTodo) {
      await activateWorkQueueItem(intakePlanTodo);
      return;
    }
    if (mode === 'same_client' && (nextSameClientProgress || nextSameClientQueue)) {
      approvalMessage.value = signedMsg;
      if (nextSameClientProgress) {
        await onLibrarySidebarSelect(nextSameClientProgress);
      } else {
        await activateWorkQueueItem(nextSameClientQueue);
      }
      sidebarTab.value = DOC_STATUS.STARTED;
      await scrollNoteMainToTop();
    } else if (mode === 'progress' && nextProgress) {
      approvalMessage.value = signedMsg;
      await onLibrarySidebarSelect(nextProgress);
      sidebarTab.value = DOC_STATUS.STARTED;
      await scrollNoteMainToTop();
    } else if (mode === 'queue' && nextQueue && !intakePlanTodo && !isTreatmentSummaryAid.value) {
      approvalMessage.value = signedMsg;
      await activateWorkQueueItem(nextQueue);
      sidebarTab.value = DOC_STATUS.STARTED;
      await scrollNoteMainToTop();
    } else if (isTreatmentSummaryAid.value && treatmentSummaryNoteId.value) {
      approvalMessage.value = signedMsg;
      // Stay on document so print / share / sign panel remains available.
    } else {
      const signedAgencyId = Number(noteAidAgencyId.value || currentAgencyId.value);
      const signedClientId = effectiveClientId.value;
      activeWorkQueueItemId.value = null;
      await closeNoteWorkspace();
      approvalMessage.value = signedMsg;
      postSignatureNotice.value = {
        message: shouldAutosign && !isReviewOnlyAid.value && !isTreatmentSummaryAid.value ? chartSignatureMessage : signedMsg,
        noteId, agencyId: signedAgencyId, clientId: signedClientId, nextPlan: intakePlanTodo
      };
      await scrollNoteMainToTop();
    }
  } catch (e) {
    approvalError.value = e.response?.data?.error?.message || e.message || 'Failed to persist approved note';
    const diagnosisError=e.response?.data?.error;
    if(diagnosisError?.code==='DIAGNOSIS_REVIEW_REQUIRED' || /ICD-10-CM|primary diagnosis|diagnos[ei]s.*(?:justification|supervisor|coverage)|precipitating event/i.test(approvalError.value)) {
      diagnosisSigningIssues.value=diagnosisError.issues?.length ? diagnosisError.issues : [{message:approvalError.value,section:'Diagnoses'}];
      await goToSigningIssue(diagnosisSigningIssues.value[0]);
    }
  } finally {
    approvingNote.value = false;
    signatureNavigationAllowed = false;
    signatureNavigationScope = '';
  }
};

const saveTreatmentPlanToChart = async () => {
  if (!canSaveTreatmentPlanToChart.value) return;
  const sections = Object.fromEntries(mergedSectionEntries.value || []);
  const plan = generatedTreatmentPlan(sections, {
    effectiveDate: dateOfService.value || new Date().toISOString().slice(0, 10),
    diagnoses: structuredChartDiagnoses.value,
    diagnosticJustification: chartDiagnosticJustification.value
  });
  if (!plan.goals.length) { approvalError.value = 'No goals were found in the generated plan.'; return; }
  plan.title = isIntakeOutput.value ? 'Intake-generated Treatment Plan' : 'Updated Treatment Plan';
  plan.sourceToolId = isIntakeOutput.value ? 'note_aid_intake_generated' : 'note_aid_generated_plan';
  plan.aiGenerated = aiContentGenerated.value || (!!outputObj.value && !outputObj.value?.meta?.manualSections);
  planDraftEditorId.value = null;
  planDraftEditorMode.value = 'generated';
  planDraftInitialPlan.value = plan;
  planUpdaterRenewalReason.value = '';
  planUpdaterProgressExcerpt.value = '';
  showPlanImportReview.value = true;
};

const formatDateTime = (raw) => {
  try {
    if (!raw) return '';
    return new Date(raw).toLocaleString();
  } catch {
    return String(raw || '');
  }
};

async function fetchWorkspaceDraft(id, agency = null) {
  const agencyId = Number(agency || noteAidAgencyId.value || currentAgencyId.value);
  if (!agencyId || !Number(id)) return null;
  const { data } = await api.get('/clinical-notes/recent', {
    params: { agencyId, draftId: id, days: 2555, archiveStatus: 'all' },
    skipGlobalLoading: true
  });
  return data?.drafts?.find(row => String(row.id) === String(id)) || null;
}

let recentLoadSequence = 0;
const loadRecent = async ({ retry = true } = {}) => {
  const request = ++recentLoadSequence;
  if (!canUseTool.value) return;
  try {
    recentLoading.value = true;
    recentError.value = '';
    const queueClientIds = [...new Set(
      [
        ...(workQueueItems.value || []).map((i) => Number(i.clientId || 0)),
        Number(selectedClientId.value || 0),
        Number(effectiveClientId.value || 0),
        Number(route.query?.clientId || route.query?.client_id || 0)
      ].filter((n) => n > 0)
    )];
    const res = await api.get('/clinical-notes/recent', {
      params: {
        agencyId: Number(route.query?.agencyId || route.query?.agency_id || 0) || currentAgencyId.value,
        allAccessible: isAuricWell.value ? '0' : '1',
        days: 2555,
        archiveStatus: 'all',
        clientIds: queueClientIds.join(',')
      },
      skipGlobalLoading: true,
      timeout: 15000
    });
    if (request !== recentLoadSequence) return;
    recentDrafts.value = Array.isArray(res?.data?.drafts) ? res.data.drafts : [];
    signedNoteSessions.value = Array.isArray(res?.data?.signedSessions) ? res.data.signedSessions : [];
    selectedDraftIds.value = selectedDraftIds.value.filter((id) =>
      recentDrafts.value.some((d) => String(d.id) === String(id))
    );
    applySignedSessionsToQueue(signedNoteSessions.value);
  } catch (e) {
    if (request !== recentLoadSequence) return;
    const msg = e.response?.data?.error?.message || e.message || 'Failed to load recent drafts';
    const isConn = /connection lost|econnreset|protocol|timeout|network/i.test(String(msg));
    if (isConn && retry) {
      await new Promise((r) => window.setTimeout(r, 400));
      return loadRecent({ retry: false });
    }
    // Connection drops (Cloud SQL proxy / idle pool) should not block the workspace.
    if (isConn) {
      recentError.value = 'Draft list temporarily unavailable. You can still write and generate notes.';
    } else {
      recentError.value = msg;
    }
    recentDrafts.value = [];
    signedNoteSessions.value = [];
    selectedDraftIds.value = [];
  } finally {
    if (request === recentLoadSequence) recentLoading.value = false;
  }
};

let bootstrapSeq = 0;
const bootstrapWorkspace = async ({ resetForm = false } = {}) => {
  if (!canUseTool.value) return;
  const seq = ++bootstrapSeq;
  if (resetForm) {
    providerCredentialText.value = '';
    derivedTier.value = 'unknown';
    planPathways.value = null;
    hcbsCategory.value = null;
    eligibleServiceCodes.value = null;
    restrictedServiceCodes.value = ['H0002'];
    grantedServiceCodes.value = [];
    audioAgreementTemplates.value = [];
    programs.value = [];
    draftId.value = null;
    lastSavedAt.value = '';
    recentDrafts.value = [];
    recentError.value = '';
    contextError.value = '';
    generateError.value = '';
    revisionInstruction.value = '';
    approvalMessage.value = '';
    approvalError.value = '';
    recordingConsentError.value = '';
    consentSessionError.value = '';
    recordingPurpose.value = 'dictation';
    clientPresentInRecording.value = true;
    clientConsentOnFile.value = '';
    clientConsentTaskId.value = null;
    selectedAudioAgreementTemplateId.value = '';
    additionalParticipantPresent.value = false;
    additionalParticipantConsentOnFile.value = '';
    additionalParticipantConsentTaskId.value = null;
    downloadingAudioAgreementTemplate.value = false;
    audioDurationSeconds.value = 0;
    outputObj.value = null;
    bookingPrefillApplied.value = false;
    therapyPrefillApplied.value = false;
    recordSessionModalOpen.value = false;
    recordSessionIntentHandled.value = false;
    currentDraftArchivedAt.value = null;
    archiveMessage.value = '';
    includeInteractiveComplexity.value = false;
  }

  // Critical path in parallel; draft list is soft and must not block the form.
  await Promise.all([loadContext(), loadPrograms(), loadAgencyNoteAidCatalog()]);
  if (seq !== bootstrapSeq) return;
  applyBookingContextPrefill();
  applyTherapyContextPrefill();
  const bookingClientId = Number(bookingContext.value?.clientId || 0);
  if (bookingClientId && !selectedClientId.value) {
    selectedClientId.value = bookingClientId;
    selectedClient.value = { id: bookingClientId };
    await hydrateSelectedClient(bookingClientId);
    loadClientTreatmentPlan(bookingClientId);
    loadClientIntakeSummary(bookingClientId);
  }

  const launchIntentQ = String(route.query?.launchIntent || route.query?.launch_intent || '')
    .trim()
    .toLowerCase();
  if (launchIntentQ === 'intake_draft') {
    const qClient = Number(route.query?.clientId || route.query?.client_id || 0);
    const qDraft = Number(route.query?.intakeDraftId || route.query?.intake_draft_id || 0);
    if (qClient) {
      selectedClientId.value = qClient;
      selectedClient.value = { id: qClient };
      await hydrateSelectedClient(qClient);
      await loadClientTreatmentPlan(qClient);
      await loadClientIntakeSummary(qClient);
    }
    showIntakeDraftEditor.value = true;
    intakeDraftEditorId.value = qDraft || null;
  }

  // Route selection must wait for the draft it is about to open.
  await loadRecent();
};

const setSidebarTab = async (tab) => {
  sidebarTab.value = tab === 'archived' || tab === 'signed' ? DOC_STATUS.SIGNED : DOC_STATUS.STARTED;
  openDateGroups.value = {};
  await loadRecent();
};

const focusArchivedShelf = async () => {
  await setSidebarTab('archived');
};

const resetClientClinicalContext = () => {
  clinicalContextPeerSave.value = null;
  presentingProblemDirty.value = false;
  diagnosisChartDirty.value = false;
  medicationChartDirty.value = false;
  chartIntakeContext.value = null;
  sessionPresentingProblemOverride.value = null;
  narrivaChecksSubmitted.value=false;
  mseFirstHelper.value = false;
  narrivaUnderlyingServiceCode.value='';narrivaConsentConfirmed.value=false;intakeDocumentationReviewed.value=null;narrivaModality.value='';audioOnlyReason.value='';audioOnlyReasonMissing.value=false;narrivaRiskIncluded.value=false;narrivaRiskRequired.value=false;narrivaRiskCompleted.value=false;narrivaAssessmentEvidence.value=[];showNarrivaAssessmentEvidence.value=false;invalidateNarrivaReview();
  chartPlanLoadSeq += 1;
  intakeLoadSeq += 1;
  acknowledgePlanException.value = false;
  progressEventMonths.value = {}; savedProgressDiagnoses.value=null; progressDiagnosisChange.value=null; diagnosisSetSource.value=null;
  treatmentPlanRenewalPolicy.value = { ...DEFAULT_RENEWAL_POLICY };
  latestTreatmentPlan.value = null;
  chartDiagnoses.value = [];
  intakeDiagnosisRecommendations.value = [];
  intakeDiagnosisSelectionReviewed.value = false;
  intakeDiagnosisAppliedFingerprint.value = '';
  intakeAssessmentSnapshot.value = null;
  showPlanImportReview.value = false;
  planDraftInitialPlan.value = null;
  planDraftEditorId.value = null;
  planDraftEditorMode.value = 'import';
  chartObjectiveRatings.value = [];
  chartIntakeNotes.value = [];
  chartTreatmentPlanIntakeStatus.value = '';
  chartIntakeSource.value = null;
  chartDiagnosticJustification.value = '';
  chartMentalStatus.value = defaultMentalStatusExam();
  chartRiskAssessment.value = defaultRiskAssessment();
  chartMedications.value = defaultMedicationsBlock();
  medicationsSourceHint.value = '';
  medicationsPrefillClientId.value = null;
  clientGuardianNames.value = [];
  dismissPhiNameWarn.value = false;
  clientPlanError.value = '';
  pastedPlanText.value = '';
  intakeImportedOnce.value = false;
  intakeDraftFinalized.value = false;
  planImportedOnce.value = false;
  sessionObjectiveRatings.value = [];
  suggestUpdateTreatmentPlan.value = false;
  renewalSuggestReason.value = '';
  lastProgressNoteExcerpt.value = '';
  clinicalIntakeDraftSource.value = null;
  enrollmentSummary.value = '';
  enrollmentError.value = '';
  intakeError.value = '';
  noteTreatmentRecommendation.value = '';
  terminationNextStep.value = '';
  terminationTodoKey.value = '';
  terminationReason.value = '';
  terminationDetails.value = '';
  terminationRecommendation.value = '';
  interactiveComplexityPromptOpen.value = false;
  interactiveComplexityReason.value = '';
  interactiveComplexityError.value = '';
};

const loadClientTreatmentPlan = async (clientId) => {
  const requestSeq = ++chartPlanLoadSeq;
  const cid = Number(clientId || 0);
  const activeAgencyId = Number(chartAgencyIdForSave.value || 0);
  const currentRequest = () => requestSeq === chartPlanLoadSeq && Number(effectiveClientId.value) === cid
    && Number(chartAgencyIdForSave.value || 0) === activeAgencyId;
  chartTreatmentPlans.value = [];
  latestTreatmentPlan.value = null;
  if (!cid || selectedPlanClientId !== cid) requestedNotePlanId.value = null;
  selectedPlanClientId = cid;
  void loadNotePlanHistorySelection(null);
  chartMseHistory.value = [];
  chartIntakeContext.value = null;
  currentChartPresentingProblem.value = null;
  chartIntakeNotes.value = [];
  chartTreatmentPlanIntakeStatus.value = '';
  chartIntakeSource.value = null;
  if (!cid) {
    latestTreatmentPlan.value = null;
    chartDiagnoses.value = [];
    chartObjectiveRatings.value = [];
    chartSessions.value = [];
    chartNotesMeta.value = [];
    return;
  }
  const agencies = chartAgencyCandidates();
  if (!agencies.length) {
    latestTreatmentPlan.value = null;
    chartDiagnoses.value = [];
    chartObjectiveRatings.value = [];
    chartSessions.value = [];
    chartNotesMeta.value = [];
    return;
  }
  loadingClientPlan.value = true;
  clientPlanError.value = '';
  try {
    let bestScore = -Infinity;
    let bestDiagnoses = [];
    let bestRatings = [];
    let bestSessions = [];
    let bestNotes = [];
    let bestIntakeNotes = [];
    let encounterIntakeNotes = null;
    let encounterDiagnoses = null;
    let encounterIntakeStatus = '';
    let encounterIntakeContext = null;
    let lastError = null;
    let encounterChartLoaded = false;
    const allPlans = new Map();
    const defaultKeys = new Set();

    for (const aid of agencies) {
      try {
        const res = await api.get(`/medical-billing/clients/${cid}/chart`, {
          params: { agencyId: aid, dateOfService:dateOfService.value || undefined, encounterDiagnosisSet:isProgressAid.value?'1':undefined },
          skipGlobalLoading: true
        });
        if (!currentRequest()) return;
        if (Number(aid) === activeAgencyId) {
          encounterChartLoaded = true;
          currentChartPresentingProblem.value = res.data?.presentingProblem ?? null;
          if (res.data?.currentClinicalContext) loadChartMedications(res.data.currentClinicalContext);
          encounterDiagnoses = Array.isArray(res.data?.diagnoses) ? res.data.diagnoses : [];
          const earlier=res.data?.encounterDiagnosisSet;
          encounterDiagnosisContext.value=earlier ? {earlier,newer:encounterDiagnoses,source:res.data.diagnosisSource} : null;
          if (!progressDiagnosisChange.value && savedProgressDiagnoses.value === null) {
            diagnosisSetSource.value=res.data?.diagnosisSource || null;
            if (earlier) {
              encounterDiagnoses=earlier.diagnoses;
              diagnosisSetSource.value={kind:'chart',setId:earlier.id,documentedAt:earlier.effectiveDate};
            }
          }
          encounterIntakeNotes = Array.isArray(res.data?.intakeNotes) ? res.data.intakeNotes : [];
          encounterIntakeStatus = res.data?.treatmentPlanIntakeStatus || '';
          encounterIntakeContext = res.data?.intakeContext || null;
          treatmentPlanRenewalPolicy.value = res.data?.treatmentPlanRenewalPolicy || {
            ...DEFAULT_RENEWAL_POLICY, renewAfterDays: Number(res.data?.treatmentPlanMaxAgeDays) || 90
          };
          treatmentPlanMaxAgeDays.value = Number(res.data?.treatmentPlanMaxAgeDays) || 90;
        }
        const plan = res?.data?.latestPlan || null;
        for (const row of (res.data?.documentationPlans ?? res.data?.plans ?? [])) defaultKeys.add(`${row.agency_id || aid}:${row.client_id || cid}:${row.id}`);
        for (const row of [...(res.data?.plans ?? res.data?.documentationPlans ?? []), ...(plan ? [plan] : [])]) {
          const scoped = { ...row, documentationDefault:res.data?.documentationPlans?.some(p=>Number(p.id)===Number(row.id) && p.documentationDefault===true), agency_id: row.agency_id || aid, client_id: row.client_id || cid };
          const key = `${scoped.agency_id}:${scoped.client_id}:${scoped.id}`;
          if (!allPlans.has(key) || scoped.goals) allPlans.set(key, scoped);
        }
        const score = scoreChartPlan(plan) + (res.data?.intakeContext?.presentingProblem || res.data?.presentingProblem ? 0.002 : 0) + (res.data?.diagnoses?.length ? 0.001 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestDiagnoses = Array.isArray(res?.data?.diagnoses) ? res.data.diagnoses : [];
          bestRatings = Array.isArray(res?.data?.objectiveRatings)
            ? res.data.objectiveRatings
            : [];
          bestSessions = Array.isArray(res?.data?.sessions) ? res.data.sessions : [];
          bestNotes = Array.isArray(res?.data?.notes) ? res.data.notes : [];
          bestIntakeNotes = Array.isArray(res?.data?.intakeNotes) ? res.data.intakeNotes : [];
        }
      } catch (e) {
        lastError = e;
      }
    }

    if (!currentRequest()) return;
    const rows = [...allPlans.values()];
    const cutoff = dateOfService.value ? new Date(`${dateOfService.value}T12:00:00Z`) : new Date();
    cutoff.setUTCDate(cutoff.getUTCDate() + 7);
    const candidates = rows.filter(plan => {
      const effective = treatmentPlanDate(plan.effective_date || plan.created_at);
      return effective && effective <= cutoff.toISOString().slice(0, 10);
    }).sort(compareTreatmentPlanVersions);
    const scoped = plan => Number(plan.agency_id) === Number(chartAgencyIdForSave.value);
    const needed = [...candidates.filter(plan => scoped(plan) && defaultKeys.has(`${plan.agency_id}:${plan.client_id}:${plan.id}`) && plan.status !== 'draft').slice(0, 5),
      ...candidates.filter(plan => scoped(plan) && plan.status !== 'draft').slice(0, 5),
      ...rows.filter(plan => scoped(plan) && plan.status === 'draft').sort(compareTreatmentPlanVersions).slice(0, 3),
      ...rows.filter(plan => scoped(plan) && pendingPlanForEncounter(plan, dateOfService.value, treatmentPlanRenewalPolicy.value))];
    await Promise.all([...new Map(needed.map(plan=>[`${plan.agency_id}:${plan.client_id}:${plan.id}`,plan])).values()].filter(plan => !Array.isArray(plan.goals)).map(async plan => {
      try {
        const { data } = await api.get(`/medical-billing/treatment-plans/${plan.id}`, { params: { agencyId: plan.agency_id, clientId: plan.client_id }, skipGlobalLoading: true });
        if (data?.plan) allPlans.set(`${plan.agency_id}:${plan.client_id}:${plan.id}`, { ...plan, ...data.plan });
      } catch { /* The server remains authoritative when an older full plan is unavailable. */ }
    }));
    if (!currentRequest()) return;
    documentationPlanKeys.value = defaultKeys;
    chartTreatmentPlans.value = [...allPlans.values()];
    const eligibility = evaluateTreatmentPlanForEncounter({ plans: automaticEncounterPlans.value, dateOfService: dateOfService.value, policy: treatmentPlanRenewalPolicy.value });
    const approved = chartTreatmentPlans.value.find(plan => Number(plan.id) === Number(eligibility.planId) && plan.status !== 'draft');
    latestTreatmentPlan.value = approved || encounterPlans.value.filter(plan =>
      ['active', 'final', 'finalized'].includes(plan.status) && Array.isArray(plan.goals)).sort(compareTreatmentPlanVersions)[0] || null;
    if (requestedNotePlanId.value && Number(notePlanOverride.value?.id) !== requestedNotePlanId.value && !await loadNotePlanHistorySelection(requestedNotePlanId.value)) {
      if (!generatedPlanReference.value) requestedNotePlanId.value = null;
      notePlanOverride.value = null;
    }
    if (!currentRequest()) return;
    chartDiagnoses.value = progressDiagnosisChange.value?.rows ?? savedProgressDiagnoses.value ?? encounterDiagnoses ?? (encounterChartLoaded ? [] : bestDiagnoses);
    if (isIntakeOutput.value && !intakeDiagnosisSelectionReviewed.value && !draftId.value && !intakeDiagnosisRecommendations.value.length && encounterDiagnoses?.length) intakeDiagnosisRecommendations.value=encounterDiagnoses.map(row=>({...row}));
    chartObjectiveRatings.value = bestRatings;
    chartSessions.value = bestSessions;
    chartNotesMeta.value = bestNotes;
    const histories = await Promise.all(agencies.map(async agencyId => {
      try { const { data } = await api.get(`/medical-billing/clients/${cid}/mse-history`, { params: { agencyId, dateOfService: dateOfService.value || undefined }, skipGlobalLoading: true }); return data?.history || []; }
      catch { return []; }
    }));
    if (!currentRequest()) return;
    chartMseHistory.value = [...new Map(histories.flat().map(row => [String(row.noteId), row])).values()];
    chartIntakeContext.value = encounterIntakeContext;
    chartIntakeNotes.value = encounterIntakeNotes ?? bestIntakeNotes;
    chartTreatmentPlanIntakeStatus.value = encounterIntakeStatus;
    chartIntakeSource.value = encounterChartLoaded ? {
      clientId: cid, agencyId: activeAgencyId, status: encounterIntakeStatus,
      intakeNotes: encounterIntakeNotes || []
    } : null;
    if (chartIntakeNotes.value.some((n) => {
      const st = String(n.status || '').toLowerCase();
      return st === 'final' || !!n.finalized_at || !!n.finalizedAt;
    })) {
      intakeDraftFinalized.value = true;
      intakeImportedOnce.value = true;
    }

    if (!isIntakeOutput.value || !intakeDiagnosisRecommendations.value.length) {
      chartDiagnosticJustification.value = primaryChartDiagnosis.value?.justification || '';
    }
    if (!encounterChartLoaded && lastError) {
      clientPlanError.value =
        lastError.response?.data?.error?.message || lastError.message || 'Could not load treatment plan';
    }
  } catch (e) {
    if (!currentRequest()) return;
    latestTreatmentPlan.value = null;
    chartDiagnoses.value = savedProgressDiagnoses.value ?? [];
    chartObjectiveRatings.value = [];
    clientPlanError.value =
      e.response?.data?.error?.message || e.message || 'Could not load treatment plan';
  } finally {
    if (requestSeq === chartPlanLoadSeq) loadingClientPlan.value = false;
  }
};

watch(dateOfService, (date, previous) => {
  if (date !== previous && /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) && effectiveClientId.value) void loadClientTreatmentPlan(effectiveClientId.value);
});

const loadClientIntakeSummary = async (clientId) => {
  const requestSeq = ++intakeLoadSeq;
  const intakeService = String(actualServiceCode.value || route.query?.serviceCode || route.query?.service_code || '').toUpperCase();
  const cid = Number(clientId || 0);
  const activeAgencyId = Number(chartAgencyIdForSave.value || 0);
  const currentRequest = () => requestSeq === intakeLoadSeq && Number(effectiveClientId.value) === cid
    && Number(chartAgencyIdForSave.value || 0) === activeAgencyId;
  clinicalIntakeDraftSource.value = null;
  enrollmentSummary.value = '';
  enrollmentError.value = '';
  intakeError.value = '';
  if (!cid) {
    loadingIntake.value = false;
    return;
  }
  loadingIntake.value = true;
  try {
    const [blocksResult, draftResult, clinicalResult] = await Promise.allSettled([
      api.get(`/clients/${cid}/records-copy-blocks`, { skipGlobalLoading: true }),
      api.get(`/clients/${cid}/intake-note`, {
        skipGlobalLoading: true,
        params: ['90791', 'H0031'].includes(intakeService)
          ? { serviceCode: intakeService }
          : {}
      }),
      api.get(`/clients/${cid}/clinical-responses`, { skipGlobalLoading: true })
    ]);
    if (!currentRequest()) return;
    if (blocksResult.status === 'fulfilled') {
      enrollmentSummary.value = enrollmentSummaryFromCopyBlocks(blocksResult.value?.data);
    } else {
      enrollmentError.value = 'Enrollment information could not be loaded. Open the client chart to review the saved paperwork.';
    }
    if (draftResult.status === 'fulfilled') {
      clinicalIntakeDraftSource.value = {
        clientId: cid, agencyId: activeAgencyId, draft: draftResult.value?.data?.draft || null
      };
    } else {
      intakeError.value = 'The clinical intake preview could not be loaded. Open the client chart to review the record.';
    }
    applyIntakeMedicationsPrefill(cid, clinicalResult.status === 'fulfilled' ? clinicalResult.value?.data?.sections || [] : []);
  } catch (e) {
    if (!currentRequest()) return;
    clinicalIntakeDraftSource.value = null;
    intakeError.value = 'Clinical context could not be loaded. Open the client chart to review the records.';
  } finally {
    if (requestSeq === intakeLoadSeq) loadingIntake.value = false;
  }
};

function applyIntakeMedicationsPrefill(clientId, sections) {
  const cid = Number(clientId || 0);
  if (!cid) return;
  const switchingClient = medicationsPrefillClientId.value != null && medicationsPrefillClientId.value !== cid;
  if (switchingClient) chartMedications.value = defaultMedicationsBlock();
  medicationsPrefillClientId.value = cid;
  medicationsSourceHint.value = medicationsFromClinicalSections(sections)
    ? 'Enrollment paperwork contains medication information. Review it and enter the current assessment; nothing is assumed for this visit.' : '';
}

const onClientPicked = async (client) => {
  const normalized = normalizeNoteAidClientRow(client, agencyLookup.value) || client;
  selectedClient.value = normalized || null;
  selectedClientId.value = Number(normalized?.id || 0) || null;
  noteAidAgencyChoiceId.value = null;
  selectedQueueAgencyId.value = Number(normalized?.agency_id || normalized?.agencyId || 0) || null;
  initials.value = '';
  initialsMatchSuggestions.value = [];
  initialsMatchDismissed.value = true;
  dismissPhiNameWarn.value = false;
  resetClientClinicalContext();
  if (activeWorkQueueItemId.value && selectedClientId.value) {
    workQueueItems.value = (workQueueItems.value || []).map((row) =>
      row.id === activeWorkQueueItemId.value
        ? {
            ...row,
            clientId: selectedClientId.value,
            clientName: clientDisplayName(normalized) || row.clientName,
            agencyId: selectedQueueAgencyId.value || row.agencyId
          }
        : row
    );
    persistWorkQueue();
  }
  syncRouteNoteClient(selectedClientId.value);
  await hydrateSelectedClient(selectedClientId.value);
  await loadClientAgencyContext(selectedClientId.value);
  await Promise.all([
    loadClientTreatmentPlan(selectedClientId.value),
    loadClientIntakeSummary(selectedClientId.value),
    loadClientGuardianNames(selectedClientId.value)
  ]);
  scheduleAutosave(400);
};

async function loadClientGuardianNames(clientId) {
  const cid = Number(clientId || 0);
  clientGuardianNames.value = [];
  if (!cid) return;
  try {
    const r = await api.get(`/clients/${cid}/guardians`, { skipGlobalLoading: true });
    clientGuardianNames.value = Array.isArray(r.data) ? r.data : (r.data?.guardians || []);
  } catch {
    clientGuardianNames.value = [];
  }
}

async function loadClientAgencyContext(clientId) {
  const cid = Number(clientId || 0);
  clientAgencyMembershipIds.value = [];
  learningSponsorAgencyIds.value = [];
  if (!cid) return;
  if (isAuricWell.value) { clientAgencyMembershipIds.value = [Number(currentAgencyId.value)]; return; }

  const primary = Number(selectedClient.value?.agency_id || selectedClient.value?.agencyId || 0) || null;
  const memberships = primary ? [primary] : [];

  try {
    const r = await api.get(`/clients/${cid}/agency-affiliations`, { skipGlobalLoading: true });
    for (const row of Array.isArray(r.data) ? r.data : []) {
      const id = Number(row?.agency_id || 0);
      if (id) memberships.push(id);
    }
  } catch {
    // Providers may lack assignment edit access; primary agency is enough.
  }
  if (Number(effectiveClientId.value) !== cid) return;
  clientAgencyMembershipIds.value = [...new Set(memberships.filter(Boolean))];

  // Tenants that sponsor a learning org the client is affiliated with.
  const learningOrgIds = new Set();
  try {
    const aff = await api.get(`/clients/${cid}/affiliations`, { skipGlobalLoading: true });
    for (const row of Array.isArray(aff.data) ? aff.data : []) {
      if (String(row?.organization_type || '').toLowerCase() === 'learning') {
        const oid = Number(row?.organization_id || 0);
        if (oid) learningOrgIds.add(oid);
      }
    }
  } catch {
    // ignore
  }
  if (Number(effectiveClientId.value) !== cid) return;
  if (String(selectedClient.value?.organization_type || '').toLowerCase() === 'learning') {
    const oid = Number(selectedClient.value?.organization_id || 0);
    if (oid) learningOrgIds.add(oid);
  }

  const sponsors = new Set();
  for (const agencyId of clientAgencyMembershipIds.value) {
    try {
      const r = await api.get(`/agencies/${agencyId}/affiliated-organizations`, { skipGlobalLoading: true });
      const orgs = Array.isArray(r.data) ? r.data : [];
      const hit = orgs.some((o) => {
        const id = Number(o?.id || o?.organization_id || 0);
        const type = String(o?.organization_type || '').toLowerCase();
        return (id && learningOrgIds.has(id)) || (type === 'learning' && learningOrgIds.has(id));
      });
      if (hit || learningOrgIds.has(agencyId)) sponsors.add(agencyId);
    } catch {
      // ignore
    }
  }
  if (Number(effectiveClientId.value) !== cid) return;
  learningSponsorAgencyIds.value = [...sponsors];
}

async function hydrateSelectedClient(clientId) {
  const cid = Number(clientId || 0);
  if (!cid) return;
  const seq = ++clientHydrateSeq;
  try {
    const res = await api.get(`/clients/${cid}`, { skipGlobalLoading: true });
    if (seq !== clientHydrateSeq) return;
    const raw = res?.data?.client || res?.data;
    const row = normalizeNoteAidClientRow(raw, agencyLookup.value);
    if (row) {
      const enc = raw?.demographics_phi_enc || row.demographics_phi_enc;
      const onFile = raw?.demographics_on_file === true || raw?.demographicsOnFile === true;
      selectedClient.value = {
        ...row,
        demographics_on_file: onFile || !!enc,
        demographics_phi_enc: enc || (onFile ? { encrypted: true } : row.demographics_phi_enc || null),
        date_of_birth: row.date_of_birth || raw?.date_of_birth,
        contact_phone: row.contact_phone || raw?.contact_phone,
        email: row.email || raw?.email,
        address_street: row.address_street || raw?.address_street,
        address_city: row.address_city || raw?.address_city,
        address_state: row.address_state || raw?.address_state,
        primary_insurer_name: raw?.primary_insurer_name || row.primary_insurer_name || null,
        insurance_type_label: raw?.insurance_type_label || row.insurance_type_label || null,
        insurance_member_id: raw?.insurance_member_id || row.insurance_member_id || null,
        payer_name: raw?.payer_name || row.payer_name || null
      };
      // Library / output header use initials — fill from chart when empty.
      if (!String(initials.value || '').trim()) {
        const fromClient = clientDisplayInitials(selectedClient.value)
          || deriveInitialsFromNameSafe(clientDisplayName(selectedClient.value));
        if (fromClient) initials.value = fromClient;
      }
    }
  } catch {
    // keep partial row
  }
}

const onClientCleared = () => {
  selectedClient.value = null;
  selectedClientId.value = null;
  selectedQueueAgencyId.value = null;
  noteAidAgencyChoiceId.value = null;
  clientAgencyMembershipIds.value = [];
  learningSponsorAgencyIds.value = [];
  participantsPresenceDismissed.value = false;
  resetClientClinicalContext();
  syncRouteNoteClient(null);
  persistClientUnlink = true;
  scheduleAutosave(400);
};

async function saveNoteSubject() {
  await saveDraftNow();
  if (draftId.value && lastSavedAt.value) {
    approvalMessage.value = `Client / initials saved (${lastSavedAt.value}).`;
  }
}

const openCreateClientModal = (opts = {}) => {
  createClientDefaults.initials = String(opts.initials || initials.value || '').trim();
  createClientDefaults.name = String(opts.name || opts.query || '').trim();
  createClientDefaults.agencyId = Number(opts.agencyId || noteAidAgencyId.value || currentAgencyId.value || 0) || null;
  showCreateClientModal.value = true;
};

const onMinimalClientCreated = async (client) => {
  showCreateClientModal.value = false;
  await onClientPicked(client);
};

const onDocumentationQueueSelect = async (row) => {
  if (!row) return;
  if (!(Number(row.clinicalSessionId) > 0 && Number(row.appointmentId || row.officeEventId || row.billingEncounterId) > 0)) return;
  if (row.providerUserId && Number(row.providerUserId) !== Number(authStore.user?.id)) return;
  showActualSessionPicker.value = false;
  const code = String(row.serviceCode || '').toUpperCase();
  const item = {
    ...row,
    id: row.id || `documentation_session_${row.clinicalSessionId || row.officeEventId}`,
    date: row.dateOfService || row.date,
    scheduledStart: noteSessionInstant(row.scheduledStartAt || row.scheduledStart),
    scheduledEnd: noteSessionInstant(row.scheduledEndAt || row.scheduledEnd),
    sourceTimezone: row.sourceTimezone || '',
    noteKind: row.noteKind || (['90791', '90792'].includes(code) ? 'intake' : 'progress'),
    status: row.noteStatus === 'signed' ? DOC_STATUS.SIGNED : row.noteStatus === 'draft' ? DOC_STATUS.STARTED : 'not_started'
  };
  await activateWorkQueueItem(item);
};

const continueUnlinkedProgress = () => {
  progressEntryMode.value = 'unlinked';
  showProgressSessionPicker.value = false;
};

const pickClientFirstProgress = () => {
  progressEntryMode.value = 'client';
  showProgressSessionPicker.value = false;
};

async function searchInitialsMatches() {
  const typed = String(initials.value || '').trim();
  if (
    selectedClientId.value
    || progressEntryMode.value !== 'unlinked'
    || initialsMatchDismissed.value
    || typed.length < 2
  ) {
    initialsMatchSuggestions.value = [];
    initialsMatchSearched.value = false;
    return;
  }
  try {
    const res = await api.get('/clients', {
      params: {
        search: typed,
        per_page: 12,
        page: 1,
        ...(Number(noteAidAgencyId.value || currentAgencyId.value || 0)
          ? { agency_id: Number(noteAidAgencyId.value || currentAgencyId.value) }
          : {})
      },
      skipGlobalLoading: true
    });
    const rows = Array.isArray(res?.data)
      ? res.data
      : res?.data?.clients || res?.data?.items || [];
    initialsMatchSuggestions.value = rows
      .map((r) => normalizeNoteAidClientRow(r, agencyLookup.value))
      .filter((c) => c && initialsLikelyMatch(typed, c))
      .slice(0, 5);
  } catch {
    initialsMatchSuggestions.value = [];
  } finally {
    initialsMatchSearched.value = true;
  }
}

watch(initials, () => {
  if (isWorkspaceHydrating()) return;
  initialsMatchDismissed.value = false;
  initialsMatchSearched.value = false;
  if (initialsMatchTimer) clearTimeout(initialsMatchTimer);
  initialsMatchTimer = setTimeout(searchInitialsMatches, 280);
  if (draftId.value && !selectedClientId.value) scheduleAutosave(800);
});

watch(selectedClientId, () => {
  if (isWorkspaceHydrating()) return;
  if (draftId.value) scheduleAutosave(800);
});

watch([selectedClientId,dateOfService,sessionClinicalSessionId,sessionOfficeEventId,noteAidAgencyId],(next,previous)=>{ if((Number(next[0]) || Number(previous?.[0])) && canUseTool.value && currentAgencyId.value)refreshPayerServiceChoices(); });

function planSignedMessage(approval) {
  if (approval.ready && approval.supervisorRequired === false) return 'Treatment plan signed and approved. Ready to share for client acknowledgment.';
  return approval.supervisorUserId === null && !approval.supervisorApproved
    ? 'Treatment plan signed. Your practice needs to assign a clinical supervisor to review this plan.'
    : 'Treatment plan signed. Supervisor review is next.';
}

async function resumeAfterGuidedPlan(approval) {
  if (!approval?.providerApproved || !planReviewResume.value) return;
  const resume = planReviewResume.value;
  await router.replace({ path: route.path, query: resume });
  guidedPlanSignatureId.value = null;
  showPlanImportReview.value = false;
  if (effectiveClientId.value) void loadClientTreatmentPlan(effectiveClientId.value);
  if (approval.ready === false) approvalMessage.value = planSignedMessage(approval);
}

const onPlanImportSaved = async (plan, { finalized = false, approval = null, approvalError: signatureError = null } = {}) => {
  if (intakePlanWork.value && plan?.id) {
    patchActiveWorkQueueStatus(DOC_STATUS.STARTED, { treatmentPlanId: plan.id, treatmentPlanPrepared: finalized });
    showPlanImportReview.value = false;
    if (approval?.providerApproved) {
      await onIntakePlanSigned(approval);
      return;
    }
    approvalError.value = signatureError || '';
    approvalMessage.value = finalized ? 'Treatment plan ready for provider signature.' : 'Treatment plan draft saved.';
    return;
  }
  // Saving creates a new retained plan version. Reopening the original planId
  // from the launch URL showed the old text even though the save succeeded.
  const planLaunch = String(route.query?.noteAid || route.query?.note_aid || '') === 'psychotherapy_plan'
    || String(route.query?.launchIntent || route.query?.launch_intent || '') === 'update_treatment_plan';
  if (plan?.id && planReviewResume.value) {
    if (approval?.providerApproved) {
      await resumeAfterGuidedPlan(approval);
      return;
    }
    if (finalized) {
      guidedPlanSignatureId.value = plan.id;
      approvalError.value = signatureError || '';
    } else approvalMessage.value = 'Treatment plan draft saved.';
    return;
  }
  if (plan?.id && planLaunch && route.query.revision === '1' && !planReviewResume.value) {
    await returnToTreatmentPlanChart();
    return;
  }
  if (plan?.id && planLaunch) {
    const query={...route.query,planId:String(plan.id)};
    delete query.plan_id;
    await router.replace({path:route.path,query});
  }
  showPlanImportReview.value = false;
  planDraftEditorId.value = null;
  planDraftEditorMode.value = 'import';
  planDraftInitialPlan.value = null;
  planUpdaterRenewalReason.value = '';
  planUpdaterProgressExcerpt.value = '';
  pastedPlanText.value = '';
  if (plan?.id) {
    planImportedOnce.value = true;
  }
  if (effectiveClientId.value) await loadClientTreatmentPlan(effectiveClientId.value);
  if (!plan) {
    approvalMessage.value = 'Treatment plan draft discarded.';
  } else if (approval?.providerApproved) {
    approvalMessage.value = planSignedMessage(approval);
  } else if (finalized && signatureError) {
    approvalMessage.value = 'Treatment plan saved for signature.';
    approvalError.value = signatureError;
  } else if (String(plan.status || '').toLowerCase() === 'draft') {
    approvalMessage.value = `Treatment plan draft #${plan.id} saved. Reopen this saved version to continue editing.`;
  } else if (plan?.id) {
    approvalMessage.value = 'Treatment plan saved to chart.';
    approvalError.value = signatureError || '';
  } else {
    approvalMessage.value = 'Treatment plan import completed.';
  }
};

const closePlanDraftEditor = async () => {
  // Closing the editor keeps the current draft available for later review.
  showPlanImportReview.value = false;
  planDraftEditorId.value = null;
  planDraftEditorMode.value = 'import';
  planDraftInitialPlan.value = null;
  const cid = Number(effectiveClientId.value || 0);
  if (cid) {
    try {
      await loadClientTreatmentPlan(cid);
    } catch {
      // best-effort refresh
    }
  }
  if (route.query.revision === '1' && !props.embedded) {
    await returnToTreatmentPlanChart();
    return;
  }
};

const openPlanImportReview = () => {
  planDraftEditorId.value = null;
  planDraftEditorMode.value = 'import';
  planDraftInitialPlan.value = null;
  showPlanImportReview.value = true;
};

function returnToGuidedIntakeChart(tab = 'intake-note') {
  const resume = planReviewResumeQuery(route.query, { clientId: effectiveClientId.value, agencyId: route.query.agencyId });
  if (!resume || !Number(route.query.reviewPlanId) || !clientProfileHref.value) return false;
  const target = new URL(clientProfileHref.value, window.location.origin);
  const query = {
    ...Object.fromEntries(target.searchParams), agencyId: resume.agencyId, tab,
    planReview: tab === 'intake-note' ? 'intake' : 'plan', reviewPlanId: route.query.reviewPlanId,
    resumeSession: route.query.resumeSession
  };
  void router.push({ path: target.pathname, query });
  return true;
}
const closeIntakeDraftEditor = () => {
  if (returnToGuidedIntakeChart()) return;
  showIntakeDraftEditor.value = false;
  intakeDraftEditorId.value = null;
};

const onIntakeDraftEditorFinalized = async (payload) => {
  if (returnToGuidedIntakeChart('treatment-plans')) return;
  intakeImportedOnce.value = true;
  intakeDraftFinalized.value = true;
  if (payload?.treatmentPlan?.id) {
    planDraftInitialPlan.value = payload.treatmentPlan;
  }
  if (effectiveClientId.value) {
    await Promise.all([
      loadClientTreatmentPlan(effectiveClientId.value),
      loadClientIntakeSummary(effectiveClientId.value)
    ]);
  }
  clientContextPanelRef.value?.switchTab?.('goals');
  const draftId = Number(latestTreatmentPlan.value?.id || 0);
  const isDraft = String(latestTreatmentPlan.value?.status || '').toLowerCase() === 'draft';
  if (draftId && isDraft && !planImportedOnce.value && !planOnFile.value) {
    planDraftEditorId.value = draftId;
    planDraftEditorMode.value = 'draft';
    planDraftInitialPlan.value = latestTreatmentPlan.value;
    showPlanImportReview.value = true;
  }
  approvalMessage.value = 'Intake note finalized.';
};

const onIntakeEditorOpenPlan = async ({ planId } = {}) => {
  if (returnToGuidedIntakeChart('treatment-plans')) return;
  showIntakeDraftEditor.value = false;
  const pid = Number(planId || latestTreatmentPlan.value?.id || 0);
  planDraftEditorId.value = pid || null;
  planDraftEditorMode.value = 'draft';
  planDraftInitialPlan.value =
    pid && Number(latestTreatmentPlan.value?.id) === pid ? latestTreatmentPlan.value : null;
  if (effectiveClientId.value) {
    await loadClientTreatmentPlan(effectiveClientId.value);
    if (pid && Number(latestTreatmentPlan.value?.id) === pid) {
      planDraftInitialPlan.value = latestTreatmentPlan.value;
    }
  }
  showPlanImportReview.value = true;
};

let workQueueSyncSeq = 0;

function persistWorkQueue() {
  const uid = authStore.user?.id;
  saveWorkQueue(uid, workQueueItems.value);
  if (props.demoPresentation) return;
  const seq = ++workQueueSyncSeq;
  const snapshot = (workQueueItems.value || []).map((row) => ({ ...row }));
  syncWorkQueueToApi(uid, snapshot).then((saved) => {
    if (seq !== workQueueSyncSeq) return;
    if (!Array.isArray(saved)) return;
    const active = activeWorkQueueItemId.value;
    const activeKey = String(
      snapshot.find((i) => i.id === active)?.clientKey || active || ''
    );
    workQueueItems.value = saved.map(normalizeWorkQueueItemStatus);
    if (active) {
      const match = workQueueItems.value.find(
        (i) => i.id === active
          || String(i.clientKey) === activeKey
          || String(i.serverId) === String(active)
      );
      if (match) activeWorkQueueItemId.value = match.id;
    }
  }).catch((e) => {
    if (seq !== workQueueSyncSeq) return;
    console.warn('Work queue sync failed:', e?.response?.data?.error?.message || e.message);
  });
}

/** Resolve chart clinical_notes.id for a signed library row or work-queue item. */
function resolveSignedClinicalNoteId(itemOrRow = {}) {
  const direct = Number(
    itemOrRow.clinicalNoteId
    || itemOrRow.noteId
    || itemOrRow.raw?.noteId
    || 0
  );
  if (direct) return direct;
  if (itemOrRow.serverId && isUnlinkedWorkQueueItem(itemOrRow)) return null;
  const rowId = String(itemOrRow.id || '');
  const signedRowMatch = rowId.match(/^signed_(\d+)$/);
  if (signedRowMatch) return Number(signedRowMatch[1]);
  const findSignedEncounter = indexSignedEncounters(signedNoteSessions.value);
  const match = findSignedEncounter({ ...itemOrRow.raw, ...itemOrRow }, itemOrRow.draftId || itemOrRow.raw?.draftId);
  return match ? Number(match.noteId) : null;
}

function applySignedSessionsToQueue(signedSessions = []) {
  const findSignedEncounter = indexSignedEncounters(signedSessions);
  if (signedSessions.length) {
    workQueueItems.value = (workQueueItems.value || []).map(item => {
      if (item.sourceIntakeNoteId || isUnlinkedWorkQueueItem(item)) return item;
      const match = findSignedEncounter(item);
      if (!match) return item;
      return {
        ...item,
        draftId: null,
        clinicalNoteId: match.noteId,
        status: DOC_STATUS.SIGNED,
        docStatus: DOC_STATUS.SIGNED,
        signedAt: item.signedAt || match.signedAt || null
      };
    });
  }
  // Project signed status in memory. Reading the library cannot replace the stored queue.
}

async function onWorkQueueDeleteDraft(item) {
  if (!item) return;
  const status = deriveWorkQueueDocStatus(item);
  if (status === DOC_STATUS.SIGNED) return;

  // Not-started shell: remove entirely (wrong tenant / mistaken import).
  if (status === DOC_STATUS.NOT_STARTED && isUnlinkedWorkQueueItem(item)) {
    if (removingWorkItem.value || !window.confirm('Remove this ToDo from the work queue?')) return;
    removingWorkItem.value = true;
    approvalError.value = '';
    try {
      const key = String(item.clientKey || item.id);
      ++workQueueSyncSeq;
      await removeWorkQueueItemFromApi(authStore.user?.id, item);
      ++workQueueSyncSeq;
      workQueueItems.value = workQueueItems.value.filter(row => String(row.clientKey || row.id) !== key);
      if (activeWorkQueueItemId.value === item.id || unlinkedWorkItem.value?.id === item.id) await closeNoteWorkspace();
      approvalMessage.value = 'Removed from My Work.';
    } catch (error) {
      approvalError.value = error.response?.data?.error?.message || 'The task could not be removed. Try again.';
    } finally {
      removingWorkItem.value = false;
    }
    return;
  }

  if (item.draftId) {
    const prompt = item.draftOnly ? 'Delete this draft? This cannot be undone.'
      : 'Delete this draft? The appointment stays in My Work as not started.';
    if (!window.confirm(prompt)) return;
    try {
      await api.post(
        '/clinical-notes/drafts/delete',
        {
          agencyId: agencyIdForDraftDelete(item),
          draftIds: [Number(item.draftId)]
        },
        { skipGlobalLoading: true }
      );
    } catch (e) {
      approvalError.value = e.response?.data?.error?.message || 'Failed to delete draft';
      return;
    }
    if (String(draftId.value) === String(item.draftId)) {
      draftId.value = null;
      outputObj.value = null;
      inputText.value = '';
      await clearDraftFromRouteQuery();
    }
    await loadRecent();
  }
  workQueueItems.value = (workQueueItems.value || []).map((row) => {
    if (String(row.id) !== String(item.id)) return row;
    return {
      ...row,
      draftId: null,
      status: DOC_STATUS.NOT_STARTED,
      docStatus: DOC_STATUS.NOT_STARTED
    };
  });
  if (String(activeWorkQueueItemId.value) === String(item.id)) activeWorkQueueItemId.value = null;
  persistWorkQueue();
  approvalMessage.value = item.draftOnly ? 'Draft deleted.'
    : item.draftId ? 'Draft deleted. The appointment is ready to start again.' : 'Reset to not started.';
}

function normalizeWorkQueueItemStatus(item) {
  if (!item) return item;
  const docStatus = deriveWorkQueueDocStatus(item);
  return { ...item, status: docStatus, docStatus };
}

function patchActiveWorkQueueStatus(status, extra = {}, itemId = null) {
  const id = itemId || activeWorkQueueItemId.value;
  if (!id) return;
  workQueueItems.value = (workQueueItems.value || []).map((item) =>
    item.id === id
      ? {
          ...item,
          status,
          docStatus: status,
          draftId: extra.draftId !== undefined ? extra.draftId : (draftId.value || item.draftId || null),
          updatedAt: new Date().toISOString(),
          ...extra
        }
      : item
  );
  persistWorkQueue();
}

function markActiveWorkQueueItemCompleted(itemId = null) {
  patchActiveWorkQueueStatus(DOC_STATUS.COMPLETED, {
    completedAt: new Date().toISOString()
  }, itemId);
}

function markActiveWorkQueueItemSigned(signedAt = null) {
  patchActiveWorkQueueStatus(DOC_STATUS.SIGNED, {
    signedAt: signedAt || new Date().toISOString()
  });
}

/** @deprecated use markActiveWorkQueueItemSigned */
function markActiveWorkQueueItemDone() {
  markActiveWorkQueueItemSigned();
}

function clearWorkQueue() {
  workQueueItems.value = [];
  activeWorkQueueItemId.value = null;
  clearWorkQueueOnApi(authStore.user?.id).catch((e) => {
    console.warn('Work queue clear failed:', e?.response?.data?.error?.message || e.message);
  });
}

let cosignQueueLoadSeq = 0;
async function loadCosignQueue() {
  const seq = ++cosignQueueLoadSeq;
  cosignQueueLoading.value = true;
  cosignQueueError.value = '';
  try {
    const { data } = await api.get('/me/notes-to-sign', { params:{includePlans:true}, skipGlobalLoading: true });
    if (seq !== cosignQueueLoadSeq) return;
    const notes = Array.isArray(data?.notes) ? data.notes : [];
    if (data?.isSupervisor != null) canSuperviseCosign.value = !!data.isSupervisor;
    else if (notes.length) canSuperviseCosign.value = true;
    cosignQueueItems.value = [...normalizeCosignQueueItems(notes), ...(data?.plans || [])];
  } catch (e) {
    if (seq === cosignQueueLoadSeq) cosignQueueError.value = e.response?.data?.error?.message || 'Could not refresh notes to cosign. Refresh to retry.';
  } finally {
    if (seq === cosignQueueLoadSeq) cosignQueueLoading.value = false;
  }
}

let noteReviewWorkSeq = 0;
async function loadNoteReviewWork() {
  const seq = ++noteReviewWorkSeq;
  noteReviewWorkError.value = '';
  try {
    const { data } = await api.get('/medical-billing/notes/review-work', { skipGlobalLoading: true });
    if (seq === noteReviewWorkSeq) noteReviewWork.value = Array.isArray(data?.items) ? data.items : [];
  } catch (e) {
    if (seq === noteReviewWorkSeq) noteReviewWorkError.value = e.response?.data?.error?.message || 'Could not load note review requests.';
  }
}

async function activateNoteReviewItem(item) {
  closeSupervisorReview();
  await openSignedClinicalNote(item.clinicalNoteId, { agencyId: item.agencyId });
  await nextTick();
  if (Number(signedNoteViewerId.value) === Number(item.clinicalNoteId) && !supervisorReviewItem.value) workQueueCollapsed.value = false;
}

function activateCosignQueueItem(item, { fullPage = false } = {}) {
  if ((!item?.clinicalNoteId && !item?.treatmentPlanId) || !item.agencyId) return;
  supervisorReviewSelectionSeq++;
  clientHydrateSeq++;
  activeCosignQueueId.value = item.id;
  supervisorReviewItem.value = { ...item };
  props.demoPresentation?.onSelection?.({kind:'cosign',id:item.clinicalNoteId});
  supervisorReviewFullPage.value = fullPage;
  libraryExpanded.value = false;
  libraryCollapsed.value = true;
  workQueueCollapsed.value = false;
}

function closeSupervisorReview() {
  supervisorReviewSelectionSeq++;
  clientHydrateSeq++;
  supervisorReviewItem.value = null;
  supervisorReviewFullPage.value = false;
  activeCosignQueueId.value = null;
  if (String(route.query?.launchIntent || '') === 'cosign') {
    const query = { ...route.query };
    for (const key of ['noteId', 'clinicalNoteId', 'clinical_note_id', 'launchIntent', 'treatmentPlanId']) delete query[key];
    router.replace({ query }).catch(() => {});
  }
}

function matchesSupervisorSelection(result) {
  if (!supervisorReviewItem.value) return false;
  return (!result?.noteId || Number(result.noteId) === Number(supervisorReviewItem.value.clinicalNoteId))
    && (!result?.agencyId || Number(result.agencyId) === Number(supervisorReviewItem.value.agencyId));
}

async function onSupervisorReviewCompleted(result) {
  if (!matchesSupervisorSelection(result)) return;
  if (result?.message) supervisorReviewNotice.value = result.message;
  const completedId = activeCosignQueueId.value;
  const ids = cosignVisibleOrder.value.length ? cosignVisibleOrder.value : cosignQueueItems.value.map(item => item.id);
  const position = ids.indexOf(completedId);
  const nextIds = [...ids.slice(position + 1), ...ids.slice(0, Math.max(0, position))];
  // Close the signed version immediately. Do not interrupt later user navigation.
  closeSupervisorReview();
  const seq = supervisorReviewSelectionSeq;
  await loadCosignQueue();
  if (seq !== supervisorReviewSelectionSeq || cosignQueueError.value) return;
  const next = nextIds.map(id => cosignQueueItems.value.find(item => item.id === id)).find(Boolean)
    || cosignQueueItems.value.find(item => item.id !== completedId);
  if (next) activateCosignQueueItem(next);
}

async function onSupervisorReviewReturned(result) {
  if (!matchesSupervisorSelection(result)) return;
  supervisorReviewNotice.value = result?.message || '';
  // Author inbox refresh is independent of selection and must not delay advancement.
  void loadNoteReviewWork();
  if (result?.claimOnHold || result?.action === 'changes_needed' || result?.status === 'changes_needed') await onSupervisorReviewCompleted(result);
  else await loadCosignQueue();
}

async function advanceWorkQueue() {
  const id = activeWorkQueueItemId.value;
  if (id) {
    const current = (workQueueItems.value || []).find((i) => i.id === id);
    const cur = current ? deriveWorkQueueDocStatus(current) : null;
    if (outputObj.value || cur === DOC_STATUS.COMPLETED || cur === DOC_STATUS.SIGNED) {
      markActiveWorkQueueItemCompleted();
    }
  }
  const next = sortedWorkQueueItems.value.find(
    (i) => i.id !== id && deriveWorkQueueDocStatus(i) === DOC_STATUS.NOT_STARTED
  );
  if (next) await activateWorkQueueItem(next);
  else activeWorkQueueItemId.value = null;
}

function advanceWorkQueueAfterSign() {
  markActiveWorkQueueItemSigned();
  activeWorkQueueItemId.value = null;
}

function openNextInProgress() {
  const row = nextInProgressRow.value;
  if (!row) return;
  onLibrarySidebarSelect(row);
  sidebarTab.value = DOC_STATUS.STARTED;
}

async function openNextInQueue() {
  const next = nextInQueueItem.value;
  if (!next) return;
  await activateWorkQueueItem(next);
  sidebarTab.value = DOC_STATUS.STARTED;
}

async function onLibrarySidebarSelect(row) {
  if (!row) return;
  if (row.source === 'draft' && draftId.value && String(row.raw?.id || row.id) === String(draftId.value)
    && !chartNoteReadOnly.value && normalizeDocStatus(row.docStatus) !== DOC_STATUS.SIGNED && !resolveSignedClinicalNoteId(row)) {
    // Selecting the already open row is not a reload/restore instruction. A
    // sidebar snapshot captured before saving must not replace current edits.
    keepEditingWorkspace();
    collapseSidebarsForNote();
    return true;
  }
  if (row.source === 'work_queue' && row.raw) return activateWorkQueueItem(row.raw);
  const signedSelection = resolveSignedClinicalNoteId(row);
  if (signedSelection && (row.source === 'signed_note' || normalizeDocStatus(row.docStatus) === DOC_STATUS.SIGNED)) {
    if (await openSignedClinicalNote(signedSelection, { agencyId: Number(row.agency_id || row.raw?.agencyId || 0) || null, preserveWorkQueueId: row.workQueueId || null })) sidebarTab.value = DOC_STATUS.SIGNED;
    return;
  }
  if (!await prepareWorkspaceNavigation(`library:${row.raw?.id || row.id}`, () => onLibrarySidebarSelect(row))) return false;
  closeSupervisorReview();
  libraryExpanded.value = false;
  collapseSidebarsForNote();
  showAidPicker.value = false;
  cancelPendingAutosave();
  const selection = ++workQueueActivateSeq;
  clientHydrateSeq += 1;
  const draft = row.raw || row;
  if (draft?.id && row.source !== 'work_queue') {
    await loadDraftIntoWorkspace(draft, {
      expectedClientId: Number(row.clientId || draft.client_id || draft.clientId || 0) || null,
      preserveWorkQueueItemId: !!row.workQueueId
    });
    if (selection !== workQueueActivateSeq) return;
    if (row.workQueueId) activeWorkQueueItemId.value = row.workQueueId;
    rememberOpenDraftRoute(draft.id);
    const st = row.docStatus || DOC_STATUS.STARTED;
    if (st === DOC_STATUS.SIGNED) sidebarTab.value = DOC_STATUS.SIGNED;
    else if (st === DOC_STATUS.COMPLETED) sidebarTab.value = DOC_STATUS.COMPLETED;
    else sidebarTab.value = DOC_STATUS.STARTED;
  }
}

async function activateWorkQueueItem(item, { navigationApproval = null } = {}) {
  if (!item) return;
  if (item.draftOnly && draftId.value && String(item.rawDraft?.id || '') === String(draftId.value)
    && !chartNoteReadOnly.value && deriveWorkQueueDocStatus(item) !== DOC_STATUS.SIGNED && !resolveSignedClinicalNoteId(item)) {
    keepEditingWorkspace();
    collapseSidebarsForNote();
    return true;
  }
  if (!consumeWorkspaceRouteApproval(navigationApproval)
    && !await prepareWorkspaceNavigation(`queue:${item.id}`, () => activateWorkQueueItem(item))) return false;
  closeSupervisorReview();
  const activationRequest=++workQueueActivateSeq;
  screeningLaunchBusy.value=false;unpreparedScreeningTask.value=null;screeningLaunchError.value='';
  showTreatmentPlanWriterModal.value = false;
  showPlanImportReview.value = false;
  if (item.draftOnly && item.rawDraft) { await loadDraftIntoWorkspace(item.rawDraft); return; }
  showActualSessionPicker.value = false;
  unlinkedWorkItem.value = null;
  const incomingStatus = deriveWorkQueueDocStatus(item);
  const isFinished = incomingStatus === DOC_STATUS.SIGNED || incomingStatus === DOC_STATUS.COMPLETED;
  const existingSignedId = resolveSignedClinicalNoteId(item);
  const signedEncounter = indexSignedEncounters(signedNoteSessions.value)({...item.raw, ...item}, item.draftId);
  const signedSelection = !item.sourceIntakeNoteId && item.noteKind !== 'h0002_screening'
    && (incomingStatus === DOC_STATUS.SIGNED || signedEncounter?.noteId);
  if (signedSelection) {
    if (!existingSignedId) {
      approvalError.value = 'Could not open this signed note. Refresh the library and try again.';
      return;
    }
    beginWorkspaceHydration();
    try {
      sidebarTab.value = DOC_STATUS.SIGNED;
      activeWorkQueueItemId.value = item.id;
      await openSignedClinicalNote(existingSignedId, { agencyId: item.agencyId, preserveWorkQueueId: item.id });
    } finally { endWorkspaceHydration(); }
    return;
  }
  if (item.sourceIntakeNoteId) {
    beginWorkspaceHydration();
    try {
      resetNewNoteWorkspace();
      collapseSidebarsForNote();
      showAidPicker.value = false;
      showProgressSessionPicker.value = false;
      activeWorkQueueItemId.value = item.id;
      sidebarTab.value = incomingStatus;
      selectedQueueAgencyId.value = Number(item.agencyId);
      selectedClientId.value = Number(item.clientId);
      selectedClient.value = { id: Number(item.clientId), agency_id: Number(item.agencyId), full_name: item.clientName };
      dateOfService.value = toWorkQueueDateOnly(item.date) || '';
      await syncWorkQueueRouteQuery(item);
      if (activationRequest === workQueueActivateSeq && !item.treatmentPlanPrepared) await openIntakePlanWork(item);
    } finally { endWorkspaceHydration(); }
    return;
  }
  const isNewProgress = !item.draftId && !isFinished && !resolveSignedClinicalNoteId(item) && !props.demoPresentation
    && (!item.noteKind || ['progress', 'crisis'].includes(item.noteKind))
    && !['90791', '90792'].includes(String(item.serviceCode || '').toUpperCase());
  if (isNewProgress && !(Number(item.clinicalSessionId) > 0 || Number(item.officeEventId) > 0)) {
    resetNewNoteWorkspace();
    selectedQueueAgencyId.value = Number(item.agencyId || 0) || null;
    selectedClientId.value = Number(item.clientId || 0) || null;
    showActualSessionPicker.value = true;
    if (isUnlinkedWorkQueueItem(item)) unlinkedWorkItem.value = item;
    approvalMessage.value = 'Choose the actual session from the client’s to-do list before starting this progress note.';
    return;
  }
  if (item.noteKind === 'h0002_screening') {
    screeningLaunchError.value='';unpreparedScreeningTask.value=null;screeningLaunchBusy.value=true;
    try {
      let screening=item;
      if(!item.clinicalSessionId) {
        const {data}=await api.post(`/medical-billing/screening-tasks/${Number(item.taskId)}/open`,{},{skipGlobalLoading:true});
        if(activationRequest!==workQueueActivateSeq) return;
        if(!Number(data?.sessionId)) throw new Error('The server did not confirm a screening review. Retry this task.');
        screening={...item,clinicalSessionId:Number(data.sessionId),clinicalNoteId:Number(data.noteId),agencyId:Number(data.agencyId || item.agencyId)};
        await fetchWorkQueueFromApi(authStore.user?.id);
      }
      if(activationRequest!==workQueueActivateSeq) return;
      activeWorkQueueItemId.value=item.id || null;activeScreeningReview.value=screening;
    } catch(error) {if(activationRequest===workQueueActivateSeq){unpreparedScreeningTask.value=item;screeningLaunchError.value=error.response?.data?.error?.message || error.message || 'The screening could not be opened. Retry this item.';}}
    finally {if(activationRequest===workQueueActivateSeq)screeningLaunchBusy.value=false;}
    return;
  }
  collapseSidebarsForNote();
  showAidPicker.value = false;
  beginWorkspaceHydration();
  try {
  cancelPendingAutosave();
  const seq = activationRequest;
  await syncWorkQueueRouteQuery(item);
  if (seq !== workQueueActivateSeq) return;
  draftLoadSeq += 1;
  resetWorkspaceAudio();
  csNoteBuildState.value = createEmptyCsNoteBuildState();
  liveTranscript.value = '';
  inputText.value = '';
  revisionInstruction.value = '';
  afterHours99051UserDismissed.value = false;
  includeAfterHours99051.value = false;
  // Clear prior note timing/billing so "sign + open next" cannot leak duration/code.
  sessionStartTimeLocal.value = '';
  sessionEndTimeLocal.value = '';
  sessionDurationMinutes.value = null;
  sessionScheduledStart.value = null;
  sessionScheduledEnd.value = null;
  sessionCodeSwitchBanner.value = '';
  billingAddons.value = [];
  billingPrimaryUnits.value = 1;
  includeInteractiveComplexity.value = false;
  noteTreatmentRecommendation.value = '';
  terminationNextStep.value = '';
  terminationTodoKey.value = '';
  terminationReason.value = '';
  terminationDetails.value = '';
  terminationRecommendation.value = '';
  interactiveComplexityPromptOpen.value = false;
  interactiveComplexityReason.value = '';
  interactiveComplexityError.value = '';
  clientHydrateSeq += 1;
  const preResolvedSignedNoteId =
    incomingStatus === DOC_STATUS.SIGNED ? resolveSignedClinicalNoteId(item) : null;
  if (preResolvedSignedNoteId) {
    signedNoteViewerId.value = preResolvedSignedNoteId;
    signedNoteViewerAgencyId.value = Number(item.agencyId || item.raw?.agencyId || 0) || null;
    noteWizardStep.value = 2;
    configExpanded.value = false;
  } else if (!isFinished) {
    clearSignedNoteViewer();
  }
  if (!isFinished) {
    workQueueItems.value = (workQueueItems.value || []).map((row) => {
      if (String(row.id) !== String(item.id)) return row;
      return {
        ...row,
        status: DOC_STATUS.STARTED,
        docStatus: DOC_STATUS.STARTED,
        startedAt: row.startedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
    });
  }
  activeWorkQueueItemId.value = item.id;
  sidebarTab.value = isFinished ? incomingStatus : DOC_STATUS.STARTED;
  persistWorkQueue();

  showProgressSessionPicker.value = false;
  progressEntryMode.value = item.officeEventId ? 'appointment' : 'client';
  const dosIso = toWorkQueueDateOnly(item.date) || todayIsoDate();
  dateOfService.value = dosIso;
  sessionOfficeEventId.value = item.officeEventId || null;
  sessionClinicalSessionId.value = item.clinicalSessionId || null;
  sessionDurationMinutes.value = item.durationMinutes || null;
  sessionLocationLabel.value = item.locationLabel || '';
  sessionParticipants.value = normalizeParticipantsLabel(item.participantsSummary || 'Client Only');
  sessionParticipantsDetail.value = item.participantsDetail || '';
  sessionPatientDob.value = item.clientDob ? String(item.clientDob).slice(0, 10) : '';
  let scheduledStart = noteSessionInstant(item.scheduledStart);
  let scheduledEnd = noteSessionInstant(item.scheduledEnd);
  if (!scheduledStart && item.timeLabel) {
    scheduledStart = scheduledStartFromQueueDateAndTime(dosIso, item.timeLabel);
  }
  sessionSourceTimezone.value = item.sourceTimezone || '';
  sessionAppointmentId.value = item.appointmentId || null;
  sessionBillingEncounterId.value = item.billingEncounterId || null;
  sessionScheduledStart.value = scheduledStart;
  sessionScheduledEnd.value = scheduledEnd;
  sessionCodeSwitchBanner.value = '';
  applySessionTimingDefaults({ force: !!(scheduledStart && scheduledEnd) || sessionDurationMinutes.value == null });
  if (!sessionStartTimeLocal.value && item.timeLabel) {
    const hhmm = timeLabelToHhMm(item.timeLabel);
    if (hhmm) sessionStartTimeLocal.value = hhmm;
  }
  ensureSessionEndFromDuration();
  await loadSessionLocationChoices(item.agencyId || noteAidAgencyId.value);
  if (seq !== workQueueActivateSeq) return;
  // Prefer queue location after choices load (do not let Main Office overwrite).
  if (item.locationLabel) sessionLocationLabel.value = item.locationLabel;
  chartMentalStatus.value = defaultMentalStatusExam();
  chartRiskAssessment.value = defaultRiskAssessment();
  chartMedications.value = defaultMedicationsBlock();
  if (!preResolvedSignedNoteId) {
    draftId.value = null;
    outputObj.value = null;
  }
  inputText.value = '';
  let clientId = Number(item.clientId || 0) || null;
  if (clientId) {
    resetClientClinicalContext();
    selectedClientId.value = clientId;
    selectedClient.value = {
      id: clientId,
      full_name: item.clientName,
      agency_id: item.agencyId,
      initials: deriveInitialsFromNameSafe(item.clientName)
    };
    initials.value = deriveInitialsFromNameSafe(item.clientName);
    await hydrateSelectedClient(clientId);
    if (seq !== workQueueActivateSeq) return;
    if (
      item.clientName
      && selectedClient.value?.full_name
      && !namesLikelySamePerson(item.clientName, selectedClient.value.full_name)
    ) {
      const repaired = await resolveQueueClientByName(item);
      if (seq !== workQueueActivateSeq) return;
      if (repaired?.clientId) {
        clientId = repaired.clientId;
        item = { ...item, clientId, clientName: repaired.clientName || item.clientName };
        workQueueItems.value = (workQueueItems.value || []).map((row) =>
          row.id === item.id ? { ...row, clientId, clientName: item.clientName } : row
        );
        persistWorkQueue();
        selectedClientId.value = clientId;
        await hydrateSelectedClient(clientId);
        if (seq !== workQueueActivateSeq) return;
      }
    }
    if (selectedClient.value && item.clientName && !selectedClient.value.full_name) {
      selectedClient.value = { ...selectedClient.value, full_name: item.clientName };
    }
    await loadClientAgencyContext(clientId);
    if (seq !== workQueueActivateSeq) return;
    await Promise.all([
      loadClientTreatmentPlan(clientId),
      loadClientIntakeSummary(clientId),
      loadClientGuardianNames(clientId)
    ]);
    if (seq !== workQueueActivateSeq) return;
    chartDiagnosticJustification.value = primaryChartDiagnosis.value?.justification || '';
  } else {
    const repaired = await resolveQueueClientByName(item);
    if (seq !== workQueueActivateSeq) return;
    if (repaired?.clientId) {
      clientId = repaired.clientId;
      item = { ...item, clientId, clientName: repaired.clientName || item.clientName };
      workQueueItems.value = (workQueueItems.value || []).map((row) =>
        row.id === item.id ? { ...row, clientId, clientName: item.clientName } : row
      );
      persistWorkQueue();
      selectedClientId.value = clientId;
      selectedClient.value = {
        id: clientId,
        full_name: item.clientName,
        agency_id: item.agencyId
      };
      initials.value = deriveInitialsFromNameSafe(item.clientName);
      await hydrateSelectedClient(clientId);
      if (seq !== workQueueActivateSeq) return;
      await loadClientAgencyContext(clientId);
      if (seq !== workQueueActivateSeq) return;
      await Promise.all([
        loadClientTreatmentPlan(clientId),
        loadClientIntakeSummary(clientId),
        loadClientGuardianNames(clientId)
      ]);
      if (seq !== workQueueActivateSeq) return;
    } else {
      selectedClientId.value = null;
      selectedClient.value = null;
      resetClientClinicalContext();
      initials.value = deriveInitialsFromNameSafe(item.clientName || item.initials);
    }
  }

  if (item.noteKind === 'intake') {
    const hit = findNoteAidByToolOrCode({ serviceCode: item.serviceCode || '90791' });
    if (hit) {
      selectedNoteCategory.value = hit.category.id;
      selectedAidId.value = hit.aid.id;
    }
    selectedServiceCode.value = item.serviceCode || '90791';
  } else if (item.noteKind === 'treatment_plan') {
    const hit = findNoteAidByToolOrCode({ toolId: 'clinical_h0032_plan_development', serviceCode: 'H0032' });
    if (hit) {
      selectedNoteCategory.value = hit.category.id;
      selectedAidId.value = hit.aid.id;
    }
    showPlanImportReview.value = false;
  } else if (item.noteKind === 'termination') {
    { // Reuse a pre-existing termination task as well as newly initiated work.
      try {
        const data=await readTerminationWorkflow({clientId,agencyId:item.agencyId || currentAgencyId.value,isCurrent:()=>seq===workQueueActivateSeq});
        if(!data)return;
        const transition=data.workflows.find(w=>w.workQueueKey===String(item.clientKey || item.id));
        if(transition){terminationReason.value=transition.destination==='end_care'?'other':'transfer';terminationDetails.value=[transition.reason,transition.transferNote ? 'Advisory transfer comment: '+transition.transferNote : ''].filter(Boolean).join('\n');}
      } catch { if(seq===workQueueActivateSeq)approvalError.value='The saved termination details could not be loaded. Retry this termination task before generating the note.';return; }
    }
    const hit = findNoteAidById('termination')
      || findNoteAidByToolOrCode({ toolId: 'clinical_termination' });
    if (hit) {
      selectedNoteCategory.value = hit.category.id;
      selectedAidId.value = hit.aid.id;
    }
  } else {
    const rawCode = String(item.serviceCode || '90837').trim().toUpperCase();
    const code = normalizePsychotherapyServiceCode(rawCode);
    if (isExtendedEncounterCode(rawCode)) {
      sessionDurationMinutes.value = Math.max(Number(item.durationMinutes) || 0, 75);
      billingPrimaryUnits.value = 2;
    }
    selectedServiceCode.value = code;
    otherServiceCode.value = '';
    // H0031 from ToDo/consultation is additional assessment (progress), not initial intake.
    let hit = null;
    if (code === 'H0004') {
      hit = findNoteAidById('h0004_note');
    } else if (code === 'H0031' && String(item.noteKind || '') !== 'intake') {
      hit = findNoteAidById('h0031_additional')
        || findNoteAidByToolOrCode({ toolId: 'clinical_h0031_additional', serviceCode: 'H0031' });
    } else {
      hit = findNoteAidByToolOrCode({ serviceCode: code });
    }
    if (hit) {
      selectedNoteCategory.value = hit.category.id;
      selectedAidId.value = hit.aid.id;
    }
    selectedServiceCode.value = code;
  }

  syncWorkQueueRouteQuery(item);

  await loadRecent();
  if (seq !== workQueueActivateSeq) return;

  if (incomingStatus === DOC_STATUS.SIGNED) {
    const freshItem = (workQueueItems.value || []).find((r) => r.id === item.id) || item;
    const clinicalNoteId = resolveSignedClinicalNoteId(freshItem);
    if (clinicalNoteId) {
      await openSignedClinicalNote(clinicalNoteId, {
        agencyId: Number(freshItem.agencyId || item.agencyId || 0) || null,
        preserveWorkQueueId: item.id
      });
      if (seq !== workQueueActivateSeq) return;
      sidebarTab.value = DOC_STATUS.SIGNED;
      return;
    }
    approvalError.value = 'Could not open this signed note. Try again after the library refreshes.';
  }

  configExpanded.value = true;
  noteWizardStep.value = 1;
  if (!isFinished) sidebarTab.value = DOC_STATUS.STARTED;

  let reuse = item.draftId ? null : findReusableLocalDraft(item);
  if (item.draftId) {
    try {
      const saved = await fetchWorkspaceDraft(item.draftId, item.agencyId);
      if (saved && draftMatchesWorkQueueItem(saved, item)) reuse = saved;
    } catch {
      if (seq === workQueueActivateSeq) approvalError.value = 'The saved draft could not be loaded. Reopen this work item to retry.';
      return;
    }
    if (seq !== workQueueActivateSeq) return;
    if (!reuse) {
      const signed = signedNoteSessions.value.find(note => Number(note.draftId) === Number(item.draftId)
        && Number(note.agencyId) === Number(item.agencyId) && Number(note.clientId) === clientId);
      if (signed?.noteId) {
        await openSignedClinicalNote(signed.noteId, { agencyId: signed.agencyId, preserveWorkQueueId: item.id });
      } else {
        approvalError.value = 'The linked draft could not be loaded. Reopen the encounter to see its current note.';
      }
      return;
    }
  }
  if (reuse) {
    await loadDraftIntoWorkspace(reuse, {
      preserveWorkQueueItemId: true,
      expectedClientId: clientId,
      preferredServiceCode: item.serviceCode || null,
      preferredClinicalSessionId: item.clinicalSessionId || null,
      preferredDateOfService: toWorkQueueDateOnly(item.date),
      preferredStartTimeLabel: item.timeLabel || null,
      preferredScheduledStart: item.scheduledStart || null,
      preferredScheduledEnd: item.scheduledEnd || null,
      preferredLocationLabel: item.locationLabel || null
    });
    if (seq !== workQueueActivateSeq) return;
    activeWorkQueueItemId.value = item.id;
    if (reuse.archived_at) return;
    const dosIso = dateOfService.value;
    if (!sessionStartTimeLocal.value && item.timeLabel) {
      const hhmm = timeLabelToHhMm(item.timeLabel);
      if (hhmm) sessionStartTimeLocal.value = hhmm;
    }
    ensureSessionEndFromDuration();
    progressEntryMode.value = item.officeEventId ? 'appointment' : 'client';
    workQueueItems.value = (workQueueItems.value || []).map((row) =>
      String(row.id) === String(item.id)
        ? {
            ...row,
            draftId: reuse.id,
            status: DOC_STATUS.STARTED,
            docStatus: DOC_STATUS.STARTED,
            serviceCode: item.serviceCode || row.serviceCode,
            date: dosIso || row.date
          }
        : row
    );
    persistWorkQueue();
    rememberOpenDraftRoute(reuse.id);
    if (isFinished) sidebarTab.value = incomingStatus;
    return;
  }

  if (isFinished) {
    sidebarTab.value = incomingStatus;
    return;
  }

  seedScheduleAddonCodes(item.addonServiceCodes || item.addon_service_codes || []);
  if (
    !scheduleSeededAddonCodes.value.length
    && item.officeEventId && !item.clinicalSessionId
  ) {
    try {
      const boot = await api.post('/clinical-data/sessions/bootstrap', {
        agencyId: Number(item.agencyId || noteAidAgencyId.value || currentAgencyId.value || 0),
        clientId: Number(item.clientId || selectedClientId.value || 0) || undefined,
        officeEventId: Number(item.officeEventId || 0) || undefined,
        sourceTimezone: sessionSourceTimezone.value || agencyStore.currentAgency?.timezone || authStore.user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      }, { skipGlobalLoading: true });
      if (seq !== workQueueActivateSeq) return;
      if (Array.isArray(boot?.data?.addonServiceCodes) && boot.data.addonServiceCodes.length) {
        seedScheduleAddonCodes(boot.data.addonServiceCodes);
      }
      const sid = Number(boot?.data?.session?.id || 0);
      if (sid) sessionClinicalSessionId.value = sid;
    } catch {
      // best-effort schedule seed
    }
  }

  await ensureWorkQueueDraft(item);
  if (seq !== workQueueActivateSeq) return;
  await loadRecent();
  } finally {
    endWorkspaceHydration();
    void scrollNoteMainToTop();
  }
}

async function openIntakePlanWork(item) {
  if (!item?.sourceIntakeNoteId) return;
  const request = ++intakePlanLoadSequence;
  loadingIntakePlan.value = true;
  approvalError.value = '';
  try {
    let initialPlan = null;
    if (!item.treatmentPlanId) {
      const { data } = await api.get(`/medical-billing/notes/${item.sourceIntakeNoteId}`, {
        params: { agencyId: item.agencyId }, skipGlobalLoading: true
      });
      if (request !== intakePlanLoadSequence || activeWorkQueueItemId.value !== item.id) return;
      const note = data?.note;
      if (!note?.providerSignedAt || Number(note.clientId) !== Number(item.clientId) || Number(note.agencyId) !== Number(item.agencyId)) {
        throw new Error('The signed intake is unavailable for this treatment plan.');
      }
      const chart = note.structuredChart || note.metadata?.structuredChart || {};
      const sections = extractSections(note.outputJson);
      const diagnoses = (Array.isArray(chart.diagnoses) && (chart.intakeDiagnosisSelectionReviewed || chart.diagnoses.length) ? chart.diagnoses : intakeDiagnoses(sections)).map(diagnosis => ({
        ...diagnosis, icd10_code: diagnosis.icd10_code || diagnosis.code || diagnosis.icd10Code,
        is_primary: diagnosis.is_primary ?? diagnosis.isPrimary
      }));
      const seed = generatedTreatmentPlan(sections, {
        effectiveDate: toWorkQueueDateOnly(note.dateOfService || item.date),
        diagnoses, diagnosticJustification: chart.diagnosticJustification || diagnoses.find(dx => dx.is_primary)?.justification || ''
      });
      initialPlan = {
        ...seed, aiGenerated: seed.goals.length > 0 && Boolean(note.metadata?.aiGenerated || note.metadata?.model || note.metadata?.toolId) && !note.metadata?.manualSections,
        title: 'Initial treatment plan', sourceToolId: 'note_aid_intake_generated'
      };
    }
    planDraftInitialPlan.value = initialPlan;
    planDraftEditorId.value = item.treatmentPlanId || null;
    planDraftEditorMode.value = item.treatmentPlanId ? 'draft' : 'generated';
    planUpdaterRenewalReason.value = '';
    planUpdaterProgressExcerpt.value = '';
    pastedPlanText.value = '';
    showPlanImportReview.value = true;
  } catch (error) {
    if (request === intakePlanLoadSequence && activeWorkQueueItemId.value === item.id) approvalError.value = error.response?.data?.error?.message || error.message || 'The signed intake could not be loaded.';
  } finally {
    if (request === intakePlanLoadSequence) loadingIntakePlan.value = false;
  }
}

async function onIntakePlanSigned(approval) {
  if (!approval?.providerApproved || !intakePlanWork.value) return;
  markActiveWorkQueueItemCompleted();
  await closeNoteWorkspace();
  postSignatureNotice.value = { message: planSignedMessage(approval) };
}

async function ensureWorkQueueDraft(item) {
  if (!item || item.draftId) return; // Explicit links are loaded by activateWorkQueueItem.
  if (!hasActualSessionContext.value && (isProgressAid.value || aidKind(selectedAid.value) === 'crisis')) return;
  const requestSeq = workQueueActivateSeq;
  if (draftId.value) {
    const current = (recentDrafts.value || []).find((d) => String(d.id) === String(draftId.value));
    if (current && draftMatchesWorkQueueItem(current, item)) return;
    draftId.value = null;
  }
  const agencyId = Number(item.agencyId || noteAidAgencyId.value || currentAgencyId.value || 0);
  const clientId = Number(item.clientId || selectedClientId.value || 0) || null;
  if (!agencyId) return;
  try {
    const res = await api.post('/clinical-notes/drafts', {
      agencyId,
      clientId,
      officeEventId: Number(item.officeEventId || 0) || null,
      clinicalSessionId: Number(item.clinicalSessionId || 0) || null,
      dateOfService: item.date ? (toWorkQueueDateOnly(item.date) || null) : dateOfService.value,
      serviceCode: item.serviceCode || null,
      initials: initials.value || deriveInitialsFromNameSafe(item.clientName),
      inputText: null
    }, { skipGlobalLoading: true });
    const created = res?.data?.draft || null;
    if (requestSeq !== workQueueActivateSeq || String(activeWorkQueueItemId.value) !== String(item.id)) return;
    if (!created?.id) return;
    draftId.value = created.id;
    rememberDraftRevision(created);
    currentDraftCreatedAt.value = created.created_at || new Date().toISOString();
    recentDrafts.value = [
      created,
      ...(recentDrafts.value || []).filter((d) => String(d.id) !== String(created.id))
    ];
    workQueueItems.value = (workQueueItems.value || []).map((row) =>
      String(row.id) === String(item.id)
        ? {
            ...row,
            draftId: created.id,
            status: DOC_STATUS.STARTED,
            docStatus: DOC_STATUS.STARTED
          }
        : row
    );
    persistWorkQueue();
    if (created.input_text || created.output_json) {
      await loadDraftIntoWorkspace(created, { preserveWorkQueueItemId: true, expectedClientId: clientId });
    }
    if (requestSeq === workQueueActivateSeq) rememberOpenDraftRoute(created.id);
  } catch {
    // Left library can still fill once the clinician types.
  }
}

function findReusableLocalDraft(item) {
  if (!item) return null;
  const list = recentDrafts.value || [];
  const key = sessionDedupeKey({
    officeEventId: item.officeEventId,
    clinicalSessionId: item.clinicalSessionId,
    clientId: item.clientId,
    date_of_service: item.date,
    service_code: item.serviceCode
  });
  if (!key) return null;
  const matches = list.filter(d => sessionDedupeKey(d) === key && draftMatchesWorkQueueItem(d, item));
  return matches.find(d => !d.archived_at) || matches[0] || null;
}

function rememberOpenDraftRoute(id) {
  if (!id || isEmbedded.value || props.demoPresentation || signedNoteViewerId.value) return;
  const query = openedDraftRouteQuery(route.query, {
    draftId: id, agencyId: noteAidAgencyId.value || currentAgencyId.value, clientId: effectiveClientId.value,
    clinicalSessionId: sessionClinicalSessionId.value, officeEventId: sessionOfficeEventId.value,
    appointmentId: sessionAppointmentId.value, billingEncounterId: sessionBillingEncounterId.value,
    workQueueId: activeWorkQueueItemId.value
  });
  if (JSON.stringify(query) !== JSON.stringify(route.query)) {
    void router.replace({ query }).catch(() => {});
  }
}

function syncWorkQueueRouteQuery(item) {
  const nextQuery = { ...route.query, launchIntent: 'work_queue' };
  delete nextQuery.practiceCategory;
  delete nextQuery.workQueueId;
  delete nextQuery.noteId;
  delete nextQuery.draftId;
  delete nextQuery.draft_id;
  delete nextQuery.clinicalNoteId;
  delete nextQuery.clinical_note_id;
  delete nextQuery.officeEventId;
  delete nextQuery.office_event_id;
  delete nextQuery.clinicalSessionId;
  delete nextQuery.clinical_session_id;
  for (const key of ['appointmentId', 'billingEncounterId', 'sourceTimezone', 'scheduledStart', 'scheduledEnd', 'serviceCode', 'service_code', 'dateOfService']) delete nextQuery[key];
  if (item?.agencyId) nextQuery.agencyId = String(item.agencyId);
  if (item?.clientId) {
    nextQuery.clientId = String(item.clientId);
    delete nextQuery.client_id;
  } else {
    delete nextQuery.clientId;
    delete nextQuery.client_id;
  }
  if (item?.sourceIntakeNoteId) {
    nextQuery.workQueueId = item.id;
    return router.replace({ query: nextQuery }).catch(() => {});
  }
  if (item?.draftId && !resolveSignedClinicalNoteId(item)) nextQuery.draftId = String(item.draftId);
  if (item?.officeEventId) nextQuery.officeEventId = String(item.officeEventId);
  if (item?.clinicalSessionId) nextQuery.clinicalSessionId = String(item.clinicalSessionId);
  if (item?.appointmentId) nextQuery.appointmentId = String(item.appointmentId);
  if (item?.billingEncounterId) nextQuery.billingEncounterId = String(item.billingEncounterId);
  if (nextQuery.draftId) return router.replace({ query: savedNoteRouteQuery(nextQuery) }).catch(() => {});
  if (item?.sourceTimezone) nextQuery.sourceTimezone = String(item.sourceTimezone);
  if (item?.scheduledStart) nextQuery.scheduledStart = noteSessionInstant(item.scheduledStart);
  if (item?.scheduledEnd) nextQuery.scheduledEnd = noteSessionInstant(item.scheduledEnd);
  if (item?.serviceCode) nextQuery.serviceCode = String(item.serviceCode);
  if (item?.date) nextQuery.dateOfService = String(item.date).slice(0, 10);
  return router.replace({ query: nextQuery }).catch(() => {});
}

async function resolveQueueClientByName(item) {
  const name = String(item?.clientName || '').trim();
  const agencyId = Number(item?.agencyId || noteAidAgencyId.value || currentAgencyId.value || 0);
  if (!name || !agencyId) return null;
  try {
    const searchRes = await api.get('/clients', {
      params: { agency_id: agencyId, search: name, limit: 20 },
      skipGlobalLoading: true
    });
    const rows = searchRes?.data?.clients || searchRes?.data || [];
    const match = matchTodoClientFromSearchRows(name, rows);
    if (!match?.id) return null;
    return { clientId: Number(match.id), clientName: match.full_name || name };
  } catch {
    return null;
  }
}

function deriveInitialsFromNameSafe(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const a = parts[0].replace(/[^A-Za-z]/g, '');
    const b = parts[parts.length - 1].replace(/[^A-Za-z]/g, '');
    if (a.length >= 3 && b.length >= 3) return `${a.slice(0, 3)}${b.slice(0, 3)}`.toUpperCase();
    return `${a.charAt(0)}${b.charAt(0)}`.toUpperCase();
  }
  return String(name || 'TBD').replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase() || 'TBD';
}

const onObjectiveImproved = achieved => {
  suggestUpdateTreatmentPlan.value = achieved;
  renewalSuggestReason.value =
    'An objective reached its target. A follow-up task will remain in Tasks after the note is signed until the objective is updated.';
};

const openTreatmentPlanUpdater = async ({
  renewalReason = '',
  progressExcerpt = '',
  preserveSession = false
} = {}) => {
  showTreatmentPlanWriterModal.value = false;
  // Treatment plan writer is sessionless and must never open as a billable progress note (90837).
  if (!preserveSession) {
    selectedServiceCode.value = '';
    actualServiceCode.value = '';
  }
  showAidPicker.value = false;

  const cid = Number(effectiveClientId.value || 0);
  if (cid && !latestTreatmentPlan.value && !loadingClientPlan.value) {
    await loadClientTreatmentPlan(cid);
  }

  const plan = preserveSession ? planAwaitingReview.value || latestTreatmentPlan.value : latestTreatmentPlan.value;
  const planStatus = String(plan?.status || '').toLowerCase();
  const usablePlan = plan?.id
    && planStatus !== 'superseded'
    && planStatus !== 'inactive'
    && planStatus !== 'discarded';

  if (usablePlan) {
    planDraftEditorId.value = Number(plan.id);
    planDraftEditorMode.value = planStatus === 'draft' ? 'draft' : 'update';
    planDraftInitialPlan.value = {
      ...plan,
      diagnoses: plan.diagnoses?.length ? plan.diagnoses : chartDiagnoses.value.filter(diagnosis =>
        diagnosis && (diagnosis.is_active == null || Number(diagnosis.is_active) === 1))
    };
    planUpdaterRenewalReason.value = String(renewalReason || '').trim();
    planUpdaterProgressExcerpt.value = String(progressExcerpt || '').trim();
    showPlanImportReview.value = true;
    return;
  }

  if (cid && pastedPlanText.value.trim()) {
    openPlanImportReview();
    return;
  }

  if (cid && chartAgencyIdForSave.value) {
    planDraftEditorId.value = null;
    planDraftEditorMode.value = 'generated';
    planDraftInitialPlan.value = {
      title: 'Treatment plan',
      sourceIntakeNoteId: chartIntakeContext.value?.sourceIntakeNoteId || null,
      diagnosticJustification: primaryChartDiagnosis.value?.justification || '',
      diagnoses: chartDiagnoses.value.filter(diagnosis => diagnosis && (diagnosis.is_active == null || Number(diagnosis.is_active) === 1)),
      presentingProblem: String(chartPresentingProblem.value || ''),
      goals: []
    };
    planUpdaterRenewalReason.value = '';
    planUpdaterProgressExcerpt.value = '';
    showPlanImportReview.value = true;
    return;
  }
  approvalError.value = 'Open the client’s chart in its agency to continue with the treatment plan.';
};

const useIntakeToInformPlan = async () => {
  const intakeText = String(intakeSummary.value || '').trim();
  const dxSource = (chartDiagnoses.value?.length ? chartDiagnoses.value : [])
    .concat(primaryChartDiagnosis.value ? [primaryChartDiagnosis.value] : []);
  pastedPlanText.value = buildIntakeInformedPlanText({
    intakeText,
    diagnoses: dxSource,
    diagnosticJustification:
      chartDiagnosticJustification.value
      || primaryChartDiagnosis.value?.justification
      || '',
    presentingProblem: chartPresentingProblem.value || ''
  });
  clientContextPanelRef.value?.switchTab?.('goals');
  await openTreatmentPlanUpdater({
    renewalReason: intakeText
      ? 'Build or update treatment plan from intake and chart diagnoses.'
      : 'Build treatment plan from chart diagnoses.'
  });
};

const openClientChartIntake = () => {
  const cid = Number(effectiveClientId.value || 0);
  if (!cid) return;
  const slug = agencyStore.currentAgency?.slug || agencyStore.currentAgency?.organization_slug;
  const query = { tab: 'intake-note', agencyId: chartAgencyIdForSave.value };
  if (slug) router.push({ path: `/${slug}/admin/clients/${cid}`, query });
  else router.push({ path: `/admin/clients/${cid}`, query });
};

const persistSessionObjectiveRatings = async ({beforeCheck=false}={}) => {
  if (planExceptionAccepted.value) return;
  const cid = Number(effectiveClientId.value || 0);
  const aid = Number(noteAidAgencyId.value || currentAgencyId.value || 0);
  const objectiveIds = new Set(activeTreatmentGoals.value.flatMap(goal => goal.objectives).map(objective => Number(objective.id)));
  const ratings = sessionObjectiveRatings.value.filter(rating => objectiveIds.has(Number(rating.objectiveId)));
  if (!ratings.length) return;
  if (!cid || !aid) { if(beforeCheck) throw new Error('Missing rating context'); return; }
  const sourceDraftId=draftId.value, sourceDate=dateOfService.value;
  let anyImproved = false;
  for (const r of ratings) {
    try {
      const res = await api.post(
        `/medical-billing/objectives/${r.objectiveId}/ratings`,
        {
          agencyId: aid,
          clientId: cid,
          disposition: r.disposition || 'rated',
          notes: r.notes || null,
          scaleValue: r.scaleValue,
          scaleTarget: r.scaleTarget,
          previousScaleValue: r.previousScaleValue,
          raterKind: r.raterKind || 'clinician',
          raterLabel: r.raterLabel || null,
          draftId: sourceDraftId || null,
          dateOfService: sourceDate || null
        },
        { skipGlobalLoading: true }
      );
      if (res?.data?.suggestUpdateTreatmentPlan || res?.data?.progressLabel === 'improved') {
        anyImproved = true;
      }
    } catch (error) {
      if (beforeCheck) throw error;
    }
  }
  if (effectiveClientId.value == cid && draftId.value === sourceDraftId) {
    suggestUpdateTreatmentPlan.value = anyImproved;
    renewalSuggestReason.value =
      'An objective reached its target. A follow-up task will remain in Tasks after the note is signed until the objective is updated.';

  }
};

const startNewNote = async () => {
  if (!await prepareWorkspaceNavigation('new-note', startNewNote)) return false;
  resetNewNoteWorkspace();
  return true;
};

function resetNewNoteWorkspace() {
  noteTreatmentRecommendation.value = '';
  draftLoadSeq += 1;
  cancelPendingAutosave();
  csNoteBuildState.value = createEmptyCsNoteBuildState();
  closeSupervisorReview();
  showActualSessionPicker.value = false;
  sessionClinicalSessionId.value = null;
  sessionOfficeEventId.value = null;
  sessionAppointmentId.value = null;
  sessionBillingEncounterId.value = null;
  saveAfterAppointmentRepair = false;
  sessionScheduledStart.value = null;
  sessionScheduledEnd.value = null;
  draftId.value = null;
  viewingChartNote.value = null;
  clearSignedNoteViewer();
  currentDraftArchivedAt.value = null;
  currentDraftCreatedAt.value = null;
  lastSavedAt.value = '';
  selectedNoteCategory.value = '';
  selectedAidId.value = '';
  selectedServiceCode.value = '';
  otherServiceCode.value = '';
  selectedProgramId.value = '';
  autoSelectCode.value = false;
  dateOfService.value = todayIsoDate();
  initials.value = '';
  selectedClientId.value = null;
  selectedClient.value = null;
  resetClientClinicalContext();
  sessionParticipants.value = 'Client Only';
  sessionParticipantsDetail.value = '';
  inputText.value = '';
  includeInteractiveComplexity.value = false;
  inputMode.value = 'type';
  outputObj.value = null;
  revisionInstruction.value = '';
  clearAudio();
  transcriptSource.value = '';
  liveTranscript.value = '';
  approvalMessage.value = '';
  approvalError.value = '';
  archiveMessage.value = '';
  generateError.value = '';
  participantsPresenceDismissed.value = false;
  sidebarTab.value = DOC_STATUS.STARTED;
  openDateGroups.value = { [todayIsoDate()]: true };
  configExpanded.value = true;
  noteWizardStep.value = 1;
  newNoteMenuOpen.value = false;
  activeWorkQueueItemId.value = null;
  showProgressSessionPicker.value = true;
  progressEntryMode.value = 'appointment';
};

const clearGeneratedWorkspace = () => {
  noteTreatmentRecommendation.value = '';
  draftLoadSeq += 1;
  cancelPendingAutosave();
  csNoteBuildState.value = createEmptyCsNoteBuildState();
  draftId.value = null;
  currentDraftArchivedAt.value = null;
  currentDraftCreatedAt.value = null;
  lastSavedAt.value = '';
  inputText.value = '';
  outputObj.value = null;
  revisionInstruction.value = '';
  clearAudio();
  transcriptSource.value = '';
  liveTranscript.value = '';
  approvalMessage.value = '';
  approvalError.value = '';
  archiveMessage.value = '';
  generateError.value = '';
  inputMode.value = 'type';
  sidebarTab.value = DOC_STATUS.STARTED;
};

const focusConfigField = async (which) => {
  configExpanded.value = true;
  noteWizardStep.value = 1;
  await nextTick();
  const el = which === 'date' ? dateOfServiceInputEl.value : initialsInputEl.value;
  if (el && typeof el.focus === 'function') el.focus();
};

/** Keep date + service; user picks client initials. */
const startNewNoteSameDate = async () => {
  if (!await prepareWorkspaceNavigation('new-same-date', startNewNoteSameDate)) return false;
  const keepDate = String(dateOfService.value || '').trim() || todayIsoDate();
  clearGeneratedWorkspace();
  dateOfService.value = keepDate;
  initials.value = '';
  selectedClientId.value = null;
  selectedClient.value = null;
  resetClientClinicalContext();
  sessionObjectiveRatings.value = [];
  newNoteMenuOpen.value = false;
  await focusConfigField('initials');
};

/** Keep client + service; user picks a new date. */
const startNewNoteSameClient = async () => {
  if (!await prepareWorkspaceNavigation('new-same-client', startNewNoteSameClient)) return false;
  const keepInitials = String(initials.value || '').trim();
  const keepClientId = selectedClientId.value;
  const keepClient = selectedClient.value;
  clearGeneratedWorkspace();
  initials.value = keepInitials;
  selectedClientId.value = keepClientId;
  selectedClient.value = keepClient;
  dateOfService.value = '';
  sessionObjectiveRatings.value = [];
  newNoteMenuOpen.value = false;
  await focusConfigField('date');
};

/** Keep date + client; return to service / note-aid chooser. */
const startNewNoteDifferentService = async () => {
  if (!await prepareWorkspaceNavigation('new-service', startNewNoteDifferentService)) return false;
  const keepDate = String(dateOfService.value || '').trim() || todayIsoDate();
  const keepInitials = String(initials.value || '').trim();
  clearGeneratedWorkspace();
  dateOfService.value = keepDate;
  initials.value = keepInitials;
  selectedAidId.value = '';
  selectedNoteCategory.value = '';
  selectedServiceCode.value = '';
  otherServiceCode.value = '';
  selectedProgramId.value = '';
  autoSelectCode.value = false;
  includeInteractiveComplexity.value = false;
  configExpanded.value = true;
  noteWizardStep.value = 1;
  newNoteMenuOpen.value = false;
};

const loadDraftIntoWorkspace = async (d, options = {}) => {
  collapseSidebarsForNote();
  if (!d) return;
  const preserveWorkQueue = !!options.preserveWorkQueueItemId;
  const expectedClientId = Number(options.expectedClientId || 0) || null;
  const draftStampClientId = Number(d.client_id || d.clientId || 0) || null;
  if (expectedClientId && draftStampClientId && expectedClientId !== draftStampClientId) {
    return;
  }
  collapseSidebarsForNote();
  const loadSeq = ++draftLoadSeq;
  const activationSeq = workQueueActivateSeq;
  const isCurrentLoad = () => loadSeq === draftLoadSeq && activationSeq === workQueueActivateSeq;
  approvalError.value = '';
  cancelPendingAutosave();
  resetWorkspaceAudio();
  liveTranscript.value = '';
  inputText.value = '';
  revisionInstruction.value = '';
  outputObj.value = null;
  beginWorkspaceHydration();
  try {
  try {
    const raw = typeof d.output_json === 'object' ? d.output_json : (unwrapDraftText(d.output_json) || d.output_json);
    if (!raw) {
      outputObj.value = null;
    } else if (typeof raw === 'object') {
      outputObj.value = raw;
    } else if (looksEncryptedEnvelope(raw)) {
      outputObj.value = null;
    } else {
      outputObj.value = JSON.parse(raw);
    }
  } catch {
    outputObj.value = null;
  }
  const savedMeta = outputObj.value?.meta || {};
  const loadedMode = savedMeta.writerMode || savedMeta.narrivaContext?.writerMode || (savedMeta.manualSections ? 'manual' : savedMeta.toolId === 'clinical_cs_note_build' ? 'smart_notes' : 'narriva');
  // Apply after hydration so switching a saved draft never reseeds its body.
  csNoteBuildState.value = savedMeta.smartNotes || createEmptyCsNoteBuildState();
  invalidateNarrivaReview();
  sessionDurationMinutes.value = null;
  sessionStartTimeLocal.value = '';
  sessionEndTimeLocal.value = '';
  billingPrimaryUnits.value = restoreBillingPrimaryUnits(savedMeta.billingPrimaryUnits);
  const persistedSession = savedMeta.sessionContext || {};
  sessionSourceTimezone.value = persistedSession.sourceTimezone || '';
  sessionAppointmentId.value = null;
  sessionBillingEncounterId.value = null;
  saveAfterAppointmentRepair = false;
  sessionLocationLabel.value = '';
  if (Number(persistedSession.durationMinutes) > 0) sessionDurationMinutes.value = Number(persistedSession.durationMinutes);
  sessionStartTimeLocal.value = String(persistedSession.startTimeLocal || '');
  sessionEndTimeLocal.value = String(persistedSession.endTimeLocal || '');
  if (!preserveWorkQueue) {
    sessionScheduledStart.value = null;
    sessionScheduledEnd.value = null;
  }
  resetClientClinicalContext();
  viewingChartNote.value = null;
  clearSignedNoteViewer();
  draftId.value = d.id || null;
  draftSourceUnreadable.value = looksEncryptedEnvelope(d.input_text) || (typeof d.output_json === 'object' ? d.output_json?._enc === true : looksEncryptedEnvelope(d.output_json));
  draftSaveConflict.value = '';
  draftEditingBlocked.value = false;
  rememberDraftRevision(d);
  props.demoPresentation?.onSelection?.({kind:'draft',id:draftId.value});
  sessionClinicalSessionId.value = Number(d.clinical_session_id || d.clinicalSessionId || 0) || null;
  sessionOfficeEventId.value = Number(d.office_event_id || d.officeEventId || 0) || null;
  const loadedSessionContext = preserveWorkQueue ? null : {
    clinicalSessionId: sessionClinicalSessionId.value,
    officeEventId: sessionOfficeEventId.value,
    draftId: draftId.value
  };
  sessionObjectiveRatings.value = [];
  noteAidAgencyChoiceId.value = null;
  currentDraftArchivedAt.value = d.archived_at || null;
  currentDraftCreatedAt.value = d.created_at || null;
  lastSavedAt.value = d.updated_at ? new Date(d.updated_at).toLocaleString() : 'Previously saved';
  const storedDraftCode = singleServiceCodeLabel(d.service_code || d.serviceCode || persistedSession.serviceCode);
  const linkedSessionCode = Number(options.preferredClinicalSessionId) > 0
    && Number(options.preferredClinicalSessionId) === Number(sessionClinicalSessionId.value)
    ? singleServiceCodeLabel(options.preferredServiceCode)
    : '';
  const hasWrittenSections = Object.values(outputObj.value?.sections || {}).some(section => String(section || '').trim());
  const draftCode = (hasWrittenSections ? storedDraftCode : linkedSessionCode)
    || storedDraftCode || singleServiceCodeLabel(options.preferredServiceCode);
  otherServiceCode.value = '';
  if (isExtendedEncounterCode(draftCode)) {
    selectedServiceCode.value = '90834';
    if (sessionDurationMinutes.value == null) sessionDurationMinutes.value = 75;
    billingPrimaryUnits.value = 2;
  } else if (!draftCode) {
    selectedServiceCode.value = '';
  } else if (HIDDEN_ADDON_CODES.has(draftCode)) {
    selectedServiceCode.value = '__other__';
    otherServiceCode.value = draftCode;
  } else {
    // Keep the concrete CPT (e.g. 90832). Do not collapse to the psychotherapy
    // group id — that would make actualServiceCode jump to the group primary (90837).
    const known = (noteTypeOptions.value || []).some(
      (o) => o.value === draftCode || (o.codes || []).includes(draftCode)
    );
    if (known || NOTE_TYPE_GROUPS.some((g) => g.codes.includes(draftCode))) {
      selectedServiceCode.value = draftCode;
    } else {
      selectedServiceCode.value = '__other__';
      otherServiceCode.value = draftCode;
    }
  }
  selectedProgramId.value = d.program_id ? String(d.program_id) : '';
  inputText.value = unwrapDraftText(d.input_text);
  const preferredDos = toWorkQueueDateOnly(options.preferredDateOfService);
  const draftDos = toWorkQueueDateOnly(d.date_of_service || d.dateOfService);
  dateOfService.value = draftDos || preferredDos || todayIsoDate();
  if (options.preferredScheduledStart || options.preferredStartTimeLabel) {
    const startIso = options.preferredScheduledStart
      || scheduledStartFromQueueDateAndTime(dateOfService.value, options.preferredStartTimeLabel);
    if (startIso) sessionScheduledStart.value = startIso;
    if (options.preferredScheduledEnd) sessionScheduledEnd.value = options.preferredScheduledEnd;
    applySessionTimingDefaults({ force: sessionDurationMinutes.value == null });
    if (!sessionStartTimeLocal.value && options.preferredStartTimeLabel) {
      const hhmm = timeLabelToHhMm(options.preferredStartTimeLabel);
      if (hhmm) sessionStartTimeLocal.value = hhmm;
    }
  }
  initials.value = d.initials || '';
  let draftClientId = expectedClientId || resolveDraftClientIdOnLoad(d);
  if (expectedClientId) draftClientId = expectedClientId;
  if (draftClientId) {
    selectedClientId.value = draftClientId;
    selectedClient.value = {
      ...(selectedClient.value && Number(selectedClient.value.id) === draftClientId ? selectedClient.value : {}),
      id: draftClientId,
      agency_id: d.client_agency_id || d.agency_id || null,
      agency_name: d.agency_name || null,
      initials: d.initials || '',
      full_name: d.client_full_name || null
    };
    await hydrateSelectedClient(draftClientId);
    if (!isCurrentLoad()) return;
    syncRouteNoteClient(draftClientId, loadedSessionContext);
    await loadClientAgencyContext(draftClientId);
    if (!isCurrentLoad()) return;
    await Promise.all([
      loadClientTreatmentPlan(draftClientId),
      loadClientIntakeSummary(draftClientId)
    ]);
    if (!isCurrentLoad()) return;
  } else {
    // Initials-only / unlinked draft — drop any client left from a prior note in this workspace.
    selectedClientId.value = null;
    selectedClient.value = null;
    clientAgencyMembershipIds.value = [];
    learningSponsorAgencyIds.value = [];
    resetClientClinicalContext();
    if (!expectedClientId) syncRouteNoteClient(null, loadedSessionContext);
  }

  // Prefer client-owned tenant over a workspace-misattributed draft stamp.
  const draftAgency = Number(d.agency_id || d.agencyId || 0) || null;
  const clientPrimary = Number(selectedClient.value?.agency_id || selectedClient.value?.agencyId || 0) || null;
  const memberships = clientAgencyMembershipIds.value || [];
  if (draftAgency && memberships.includes(draftAgency)) {
    selectedQueueAgencyId.value = draftAgency;
  } else if (clientPrimary) {
    selectedQueueAgencyId.value = clientPrimary;
  } else {
    selectedQueueAgencyId.value = draftAgency;
  }

  inputText.value = unwrapDraftText(d.input_text);
  terminationReason.value = savedMeta.termination?.reason || '';
  terminationDetails.value = savedMeta.termination?.details || '';
  terminationRecommendation.value = savedMeta.termination?.recommendation || '';
  terminationNextStep.value = savedMeta.terminationNextStep || '';
  terminationTodoKey.value = savedMeta.terminationTodoKey || '';
  noteTreatmentRecommendation.value = savedMeta.treatmentRecommendation || '';
  interactiveComplexityPromptOpen.value = !!savedMeta.interactiveComplexityPending;
  interactiveComplexityReason.value = savedMeta.interactiveComplexityReason || '';
  if (Number(savedMeta.billingPrimaryUnits) >= 2 && draftCode === '90834') {
    sessionDurationMinutes.value = Math.max(Number(savedMeta.sessionContext?.durationMinutes || sessionDurationMinutes.value) || 0, 75);
    billingPrimaryUnits.value = 2;
  }
  const draftToolId = String(outputObj.value?.meta?.toolId || d.tool_id || '').trim();
  const aidHit = findNoteAidByToolOrCode({ toolId: draftCode === storedDraftCode ? draftToolId : null, serviceCode: draftCode });
  if (aidHit) {
    selectedNoteCategory.value = aidHit.category.id;
    selectedAidId.value = aidHit.aid.id;
    if (aidHit.aid.autoSelect) autoSelectCode.value = false;
  } else {
    const fallbackCode = draftCode
      || (String(d.note_kind || d.noteKind || '').includes('intake') ? '90791' : '90837');
    const fallback = findNoteAidByToolOrCode({ serviceCode: fallbackCode });
    if (fallback) {
      selectedNoteCategory.value = fallback.category.id;
      selectedAidId.value = fallback.aid.id;
    }
  }
  if (outputObj.value?.meta?.includeInteractiveComplexity != null) {
    includeInteractiveComplexity.value =
      !!outputObj.value.meta.includeInteractiveComplexity && aidAllowsInteractiveComplexity(aidHit?.aid || selectedAid.value);
  }
  skipAiAid.value = loadedMode === 'manual' && noteAidAllowManualWrite.value;
  notePathway.value = loadedMode === 'smart_notes' && showCsNoteBuildPathway.value ? 'csNoteBuild' : 'standard';
  narrivaUnderlyingServiceCode.value = savedMeta.underlyingServiceCode || savedMeta.narrivaContext?.underlyingServiceCode || '';
  const legacyPlanId = savedMeta.selectedTreatmentPlanId || savedMeta.treatmentPlanEligibility?.pendingPlanId || savedMeta.treatmentPlanEligibility?.planId;
  requestedNotePlanId.value = Number(savedMeta.generatedPlanReference ? savedMeta.generatedPlanReference.id : legacyPlanId) || null;
  if (!savedMeta.generatedPlanReference && outputObj.value && (savedMeta.model || savedMeta.generationReceipt) && isProgressAid.value && (requestedNotePlanId.value || savedMeta.prescribedFrequency)) {
    outputObj.value.meta.generatedPlanReference = { id: requestedNotePlanId.value, prescribedFrequency: savedMeta.prescribedFrequency || savedMeta.treatmentPlanEligibility?.prescribedFrequency };
  }
  acknowledgePlanException.value = savedMeta.acknowledgePlanException === true;
  if (requestedNotePlanId.value && !loadingClientPlan.value) {
    await loadNotePlanHistorySelection(requestedNotePlanId.value);
    if (!isCurrentLoad()) return;
  }
  sessionObjectiveRatings.value = Array.isArray(savedMeta.objectiveRatings) ? savedMeta.objectiveRatings : [];
  narrivaConsentConfirmed.value = savedMeta.narrivaContext?.consentConfirmed === true;
  intakeDocumentationReviewed.value = savedMeta.narrivaContext?.intakeDocumentationReviewed ?? null;
  assessmentKind.value=savedMeta.narrivaContext?.assessmentKind || 'initial';assessmentKindConfirmed.value=savedMeta.narrivaContext?.assessmentKindConfirmed===true;diagnosesConfirmed.value=savedMeta.narrivaContext?.diagnosesConfirmed===true;
  sessionPresentingProblemOverride.value = typeof savedMeta.narrivaContext?.presentingProblemOverride === 'string' ? savedMeta.narrivaContext.presentingProblemOverride : null;
  narrivaModality.value = savedMeta.sessionContext?.modality || savedMeta.narrivaContext?.modality || '';
  audioOnlyReason.value = savedMeta.sessionContext?.audioOnlyReason || '';
  narrivaClientLocationDescription.value = savedMeta.narrivaContext?.clientLocationDescription || '';
  narrivaRiskIncluded.value = savedMeta.narrivaContext?.riskAssessmentIncluded === true;
  narrivaRiskRequired.value = savedMeta.narrivaContext?.riskAssessmentRequired === true;
  narrivaRiskCompleted.value = savedMeta.narrivaContext?.riskAssessmentCompleted === true;
  narrivaAssessmentEvidence.value=savedMeta.narrivaContext?.assessmentEvidence || [];
  const savedChart = savedMeta.structuredChart;
  if (savedChart && effectiveClientId.value
    && Number(savedChart.clientId || draftStampClientId) === Number(effectiveClientId.value)) {
    chartMentalStatus.value = savedChart.mentalStatusExam || defaultMentalStatusExam();
    chartRiskAssessment.value = savedChart.riskAssessment || defaultRiskAssessment();
    chartMedications.value = savedChart.medications || defaultMedicationsBlock();
    chartDiagnosticJustification.value = savedChart.diagnosticJustification || '';
    if (isProgressAid.value && Array.isArray(savedChart.diagnoses)) {
      savedProgressDiagnoses.value=savedChart.diagnoses;
      chartDiagnoses.value=savedChart.diagnoses;
      diagnosisSetSource.value=savedChart.diagnosisSetSource || null;
      progressDiagnosisChange.value=Number(savedChart.diagnosisChange?.clientId)===Number(effectiveClientId.value)
        ? {...savedChart.diagnosisChange,rows:savedChart.diagnoses} : null;
    } else for (const diagnosis of savedChart.diagnoses || []) chartDiagnoses.value = mergeSessionDiagnosis(chartDiagnoses.value, diagnosis);
    if (!isIntakeOutput.value) progressEventMonths.value = Object.fromEntries(
      (savedChart.diagnoses || []).filter(row => row.stressorEventMonth !== undefined)
        .map(row => [row.icd10_code || row.icd10Code || row.code, row.stressorEventMonth])
    );
    intakeDiagnosisRecommendations.value = savedChart.intakeDiagnoses || [];
    intakeDiagnosisSelectionReviewed.value = savedChart.intakeDiagnosisSelectionReviewed === true;
    intakeDiagnosisAppliedFingerprint.value = savedChart.intakeDiagnosisAppliedFingerprint || '';
    intakeAssessmentSnapshot.value = savedChart.intakeAssessmentSnapshot || null;
  } else {
    await nextTick();
    if (!isCurrentLoad()) return;
    synchronizeIntakeFields();
  }
  // Restore session context (location / duration / times) persisted on the draft.
  const savedCtx = outputObj.value?.meta?.sessionContext;
  if (savedCtx && typeof savedCtx === 'object') {
    if (savedCtx.locationCleared) {
      sessionLocationLabel.value = '';
      sessionLocationEdited.value = true;
    } else if (savedCtx.locationLabel) {
      sessionLocationLabel.value = String(savedCtx.locationLabel);
    }
    if (savedCtx.durationMinutes != null && sessionDurationMinutes.value == null) {
      sessionDurationMinutes.value = Number(savedCtx.durationMinutes);
    }
    if (savedCtx.startTimeLocal && !sessionStartTimeLocal.value) {
      sessionStartTimeLocal.value = String(savedCtx.startTimeLocal);
    }
    if (savedCtx.endTimeLocal && !sessionEndTimeLocal.value) {
      sessionEndTimeLocal.value = String(savedCtx.endTimeLocal);
    }
    if (savedCtx.participants) {
      sessionParticipants.value = normalizeParticipantsLabel(savedCtx.participants);
    }
    if (savedCtx.participantsDetail != null) {
      sessionParticipantsDetail.value = String(savedCtx.participantsDetail || '');
    }
  }
  if (options.preferredLocationLabel && !savedCtx?.locationLabel && !savedCtx?.locationCleared) {
    sessionLocationLabel.value = String(options.preferredLocationLabel);
  }
  await loadSessionLocationChoices(
    Number(d.agency_id || d.agencyId || noteAidAgencyId.value || currentAgencyId.value || 0) || null
  );
  if (!isCurrentLoad()) return;
  const dayKey = draftCreatedKey(d.created_at);
  openDateGroups.value = { ...openDateGroups.value, [dayKey]: true };
  archiveMessage.value = '';
  configExpanded.value = !(
    String(dateOfService.value || '').trim() && String(initials.value || '').trim()
  );
  noteWizardStep.value = (outputObj.value || isEmbedded.value) ? 2 : 1;
  newNoteMenuOpen.value = false;
  if (!preserveWorkQueue) {
    showProgressSessionPicker.value = false;
    progressEntryMode.value = 'client';
    activeWorkQueueItemId.value = null;
  }
  applySessionTimingDefaults({ force: sessionDurationMinutes.value == null });
  if(actualServiceCode.value==='H0004')applyBillingRulesForCurrentSession();
  } finally {
    await nextTick();
    endWorkspaceHydration();
  }
  if (isCurrentLoad()) { rememberOpenDraftRoute(draftId.value); void loadWorkspaceRecovery(); }
  if (isCurrentLoad() && narrivaPreGenerationRequired.value && draftId.value) {
    const version=narrivaEditVersion, id=draftId.value;
    try {
      const {data}=await api.get(`/narriva/drafts/${id}/status`,{params:{agencyId:noteAidAgencyId.value || currentAgencyId.value,clinicalSessionId:sessionClinicalSessionId.value},skipGlobalLoading:true});
      if(isCurrentLoad() && id===draftId.value && version===narrivaEditVersion && !narrivaReviewBusy.value && data?.review?.id){
        narrivaReviewPhase.value=finalizedNarriva.value?'output':data.review.phase;
        void observeNarrivaReview(data.review);
      }
    } catch { /* The draft remains editable if review restoration is unavailable. */ }
  }
};

const loadClinicalNoteIntoWorkspace = async (
  noteId,
  { agencyId: preferredAgencyId = null, preserveWorkQueueId = null } = {}
) => {
  collapseSidebarsForNote();
  const nid = Number(noteId || 0);
  if (!nid) return;
  const loadSeq = ++draftLoadSeq;
  const activationSeq = workQueueActivateSeq;
  const reviewSeq = supervisorReviewSelectionSeq;
  const isCurrentLoad = () => loadSeq === draftLoadSeq && activationSeq === workQueueActivateSeq
    && reviewSeq === supervisorReviewSelectionSeq && Number(signedNoteViewerId.value) === nid;
  cancelPendingAutosave();
  signedNoteViewerId.value = nid;
  props.demoPresentation?.onSelection?.({kind:'signed',id:nid});
  if (preferredAgencyId) {
    signedNoteViewerAgencyId.value = Number(preferredAgencyId) || null;
  }
  noteWizardStep.value = 2;
  configExpanded.value = false;
  const agencyCandidates = [...new Set(
    [
      preferredAgencyId,
      noteAidAgencyId.value,
      selectedClient.value?.agency_id,
      selectedClient.value?.agencyId,
      currentAgencyId.value
    ].map((x) => Number(x || 0)).filter((n) => n > 0)
  )];
  try {
    let note = null;
    let lastErr = null;
    const attempts = agencyCandidates.length ? [...agencyCandidates, null] : [null];
    for (const aid of attempts) {
      try {
        const res = await api.get(`/medical-billing/notes/${nid}`, {
          params: aid ? { agencyId: aid } : undefined,
          skipGlobalLoading: true
        });
        if (!isCurrentLoad()) return;
        note = res?.data?.note;
        if (note) break;
      } catch (e) {
        if (!isCurrentLoad()) return;
        lastErr = e;
      }
    }
    if (!isCurrentLoad()) return;
    if (!note) {
      throw lastErr || new Error('Clinical note not found.');
    }
    if (!signedNoteViewerAgencyId.value && note.agencyId) {
      signedNoteViewerAgencyId.value = Number(note.agencyId) || null;
    }
    viewingChartNote.value = {
      id: note.id,
      title: note.title || '',
      standalone: !!note.standalone,
      noteType: note.noteType || null,
      status: note.status || null,
      providerSignedAt: note.providerSignedAt || null,
      supervisorCosignedAt: note.supervisorCosignedAt || null,
      providerReview: note.providerReview || null,
      needsSupervisorCosign: note.needsSupervisorCosign === true
    };
    csNoteBuildState.value = createEmptyCsNoteBuildState();
    draftId.value = null;
    activeWorkQueueItemId.value = preserveWorkQueueId || null;
    currentDraftArchivedAt.value = null;
    currentDraftCreatedAt.value = note.createdAt || null;
    dateOfService.value = note.dateOfService
      ? String(note.dateOfService).slice(0, 10)
      : todayIsoDate();
    const cid = Number(note.clientId || 0) || null;
    if (cid) {
      selectedClientId.value = cid;
      selectedClient.value = { id: cid, initials: '' };
      await hydrateSelectedClient(cid);
      if (!isCurrentLoad()) return;
    } else {
      selectedClientId.value = null;
      selectedClient.value = null;
      resetClientClinicalContext();
    }
    const code = String(note.serviceCode || '').trim().toUpperCase();
    otherServiceCode.value = '';
    if (!code) {
      selectedServiceCode.value = '';
    } else if (HIDDEN_ADDON_CODES.has(code)) {
      selectedServiceCode.value = '__other__';
      otherServiceCode.value = code;
    } else {
      const resolved = resolveNoteTypeSelection(code);
      const known = (noteTypeOptions.value || []).some(
        (o) => o.value === resolved || o.codes.includes(code)
      );
      if (known) selectedServiceCode.value = resolved;
      else {
        selectedServiceCode.value = '__other__';
        otherServiceCode.value = code;
      }
    }
    inputText.value = '';
    outputObj.value = note.outputJson && typeof note.outputJson === 'object'
      ? note.outputJson
      : (note.outputJson ? { sections: { Narrative: String(note.outputJson) }, meta: {} } : null);
    if (String(note.noteType || '').toUpperCase() === 'TERMINATION') {
      const hit = findNoteAidById('termination');
      if (hit) { selectedAidId.value = hit.aid.id; selectedNoteCategory.value = hit.category.id; }
      selectedServiceCode.value = '';
      const termination = outputObj.value?.meta?.termination || {};
      terminationReason.value = termination.reason || '';
      terminationDetails.value = termination.details || '';
      terminationRecommendation.value = termination.recommendation || outputObj.value?.sections?.Recommendations || '';
    }
    Object.keys(sectionOverrides).forEach((k) => delete sectionOverrides[k]);
    Object.keys(sectionEditing).forEach((k) => delete sectionEditing[k]);
    configExpanded.value = false;
    noteWizardStep.value = 2;
    newNoteMenuOpen.value = false;
    approvalMessage.value = '';
    approvalError.value = '';
  } catch (e) {
    if (!isCurrentLoad()) return;
    viewingChartNote.value = null;
    // Keep signedNoteViewerId so ClinicalNoteDetailFetcher can still load / retry.
    approvalError.value =
      e.response?.data?.error?.message || e.message || 'Could not load clinical note.';
  }
};

async function reopenArchivedDraft() {
  if (!archivedDraftOpen.value || !draftRevision.value || archivingDraft.value || isWorkspaceHydrating()) return;
  const id = draftId.value, revision = draftRevision.value, load = draftLoadSeq, activation = workQueueActivateSeq;
  const agencyId = noteAidAgencyId.value || currentAgencyId.value;
  const current = () => !workspaceDisposed && id === draftId.value && load === draftLoadSeq
    && activation === workQueueActivateSeq && agencyId === (noteAidAgencyId.value || currentAgencyId.value);
  archivingDraft.value = true;
  archiveMessage.value = '';
  try {
    const { data } = await api.post(`/clinical-notes/drafts/${id}/archive`, { agencyId, archived: false, expectedRevision: revision }, { skipGlobalLoading: true });
    if (!current()) return;
    if (String(data?.draft?.id) !== String(id) || data.draft.archived_at || !data.draft.draftRevision) {
      throw Error('Reopening could not be confirmed. Open the saved draft in another tab to check its status.');
    }
    await loadDraftIntoWorkspace(data.draft, { preserveWorkQueueItemId: !!activeWorkQueueItemId.value, expectedClientId: effectiveClientId.value });
  } catch (error) {
    if (!current()) return;
    archiveMessage.value = error?.response?.data?.error?.message || error.message || 'Could not reopen this draft.';
    if (error?.response?.data?.error?.code === 'CLINICAL_DRAFT_CONFLICT') {
      try {
        const latest = await fetchWorkspaceDraft(id, agencyId);
        if (!current()) return;
        if (!latest) {
          archiveMessage.value = 'This draft is no longer available. Open the appointment from My Schedule.';
          return;
        }
        // This preview is read-only. A changed revision must be shown before any further write.
        await loadDraftIntoWorkspace(latest, { preserveWorkQueueItemId: !!activeWorkQueueItemId.value, expectedClientId: effectiveClientId.value });
      } catch {
        if (current()) archiveMessage.value = 'The saved draft could not be checked. Open the appointment from My Schedule.';
      }
    }
  } finally { archivingDraft.value = false; }
}

const toggleRecent = async () => {
  showRecent.value = !showRecent.value;
  if (showRecent.value) await loadRecent();
};

const allRecentSelected = computed(() => {
  if (!recentDrafts.value.length) return false;
  return recentDrafts.value.every((d) => selectedDraftIds.value.includes(String(d.id)));
});

const toggleDraftSelection = (draftId) => {
  const id = String(draftId);
  if (selectedDraftIds.value.includes(id)) {
    selectedDraftIds.value = selectedDraftIds.value.filter((v) => v !== id);
  } else {
    selectedDraftIds.value = [...selectedDraftIds.value, id];
  }
};

const toggleSelectAllRecent = () => {
  if (allRecentSelected.value) {
    selectedDraftIds.value = [];
  } else {
    selectedDraftIds.value = recentDrafts.value.map((d) => String(d.id));
  }
};

const deleteSelectedDrafts = async () => {
  if (!currentAgencyId.value || deletingDrafts.value) return;
  if (!selectedDraftIds.value.length) return;
  if (!window.confirm(`Delete ${selectedDraftIds.value.length} draft(s)? This cannot be undone.`)) return;
  try {
    deletingDrafts.value = true;
    await api.post('/clinical-notes/drafts/delete', {
      agencyId: currentAgencyId.value,
      draftIds: selectedDraftIds.value.map((id) => parseInt(id, 10))
    }, { skipGlobalLoading: true });
    await loadRecent();
    selectedDraftIds.value = [];
  } catch (e) {
    recentError.value = e.response?.data?.error?.message || 'Failed to delete drafts';
  } finally {
    deletingDrafts.value = false;
  }
};

const deleteAllRecentDrafts = async () => {
  if (!recentDrafts.value.length) return;
  selectedDraftIds.value = recentDrafts.value.map((d) => String(d.id));
  await deleteSelectedDrafts();
};

const draftSections = (draftRow) => {
  try {
    const raw = draftRow?.output_json;
    if (!raw) return [];
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Object.entries(extractSections(obj));
  } catch {
    return [];
  }
};

onMounted(async () => {
  speechSupported.value = !!(privateSpeechRecognition());
  // Scrub any pre-fix PHI left in browser storage from older Note Workspace builds.
  scrubLegacyWorkQueueSessionStash();
  // Always open library + work queue when Note Workspace loads (user can still hide).
  libraryCollapsed.value = false;
  libraryExpanded.value = false;
  workQueueCollapsed.value = false;
  saveNoteLibraryUiPrefs(authStore.user?.id, { collapsed: false, expanded: false });
  const resetQueue = String(route.query?.noteAidReset || '') === '1';
  const routeAgency = Number(route.query.agencyId || route.query.agency_id);
  if (routeAgency > 0 && !isEmbedded.value) selectedQueueAgencyId.value = routeAgency;
  const queueFirst = canUseTool.value && !isEmbedded.value && !resetQueue ? loadWorkspaceQueue() : null;
  if (!isEmbedded.value && !props.demoPresentation) {
    window.addEventListener('appointment-schedule-saved', refreshVisibleWorkQueue);
    window.addEventListener('focus', refreshVisibleWorkQueue);
    workQueueTimer = window.setInterval(refreshVisibleWorkQueue, 30_000);
  }
  await Promise.all([loadNoteAidWriterPrefs(), loadClinicalCosignSupervisor()]);
  // One request establishes capability and rows together; no false empty interval.
  void loadCosignQueue();
  void loadNoteReviewWork();

  if (String(route.query?.noteAidReset || '') === '1') {
    await clearWorkQueueOnApi(authStore.user?.id).catch(() => clearAllWorkQueues(authStore.user?.id));
    workQueueItems.value = [];
    activeWorkQueueItemId.value = null;
    draftId.value = null;
    recentDrafts.value = [];
    selectedDraftIds.value = [];
    const nextQuery = { ...route.query };
    delete nextQuery.noteAidReset;
    router.replace({ query: nextQuery }).catch(() => {});
  }

  const queryDos = toDateOfService(route.query?.dateOfService || route.query?.date_of_service);
  if (queryDos) dateOfService.value = queryDos;
  else if (!dateOfService.value) dateOfService.value = todayIsoDate();
  if (String(route.query?.new || '') === '1' || String(route.query?.newNote || '') === '1') {
    await startNewNote();
  }

  // Direct entry (bookmark / quick nav): hourly workers not clocked in get offered a Log Time start.
  // Launchers (Tools & Aids / nav) already prompt; skipPrompt when already linked to a session.
  // Treatment-plan / intake / sessionless writers must NOT be forced into a billable progress note.
  if (!isAuricWell.value && !isEmbedded.value && !fromIndirectSession.value) {
    const launchIntent = String(route.query?.launchIntent || route.query?.intent || '').toLowerCase();
    const isPlanOrIntakeIntent = [
      'update_treatment_plan',
      'psychotherapy_plan',
      'treatment_plan',
      'intake_draft',
      'intake'
    ].includes(launchIntent)
      || String(route.query?.aidId || '').toLowerCase().includes('plan')
      || String(route.query?.planId || '').trim() !== '';
    const { fromIndirectSession: linked } = await ensureHourlySessionForNoteAid({
      skipPrompt: isPlanOrIntakeIntent
    });
    if (linked && !isPlanOrIntakeIntent) {
      const nextQuery = { ...route.query, fromIndirectSession: '1', launchIntent: route.query.launchIntent || 'note' };
      router.replace({ query: nextQuery }).catch(() => {});
    } else if (linked && isPlanOrIntakeIntent) {
      const nextQuery = { ...route.query, fromIndirectSession: '1' };
      // Preserve launchIntent — never overwrite with 'note'
      router.replace({ query: nextQuery }).catch(() => {});
    }
  }

  if (canUseTool.value) {
    if (props.demoPresentation && queueFirst) await queueFirst;
    await bootstrapWorkspace();
    if (isEmbedded.value) {
      const qAgency = Number(props.embedAgencyId || 0) || null;
      if (qAgency) selectedQueueAgencyId.value = qAgency;
      const embedCid = Number(props.embedClientId || 0) || null;
      if (embedCid) {
        selectedClientId.value = embedCid;
        selectedClient.value = { id: embedCid, initials: '' };
        await hydrateSelectedClient(embedCid);
        await loadClientAgencyContext(embedCid);
        await Promise.all([
          loadClientTreatmentPlan(embedCid),
          loadClientIntakeSummary(embedCid),
          loadClientGuardianNames(embedCid)
        ]);
      }
      if (props.embedDraftId) {
        const draft = recentDrafts.value.find(row => String(row.id) === String(props.embedDraftId))
          || await fetchWorkspaceDraft(props.embedDraftId, qAgency).catch(() => null);
        if (draft) await loadDraftIntoWorkspace(draft, { expectedClientId: embedCid });
        else approvalError.value = 'The saved draft could not be loaded. Reopen the encounter to see its current note.';
        showAidPicker.value = false;
      } else if (props.embedClinicalNoteId) {
        await loadClinicalNoteIntoWorkspace(props.embedClinicalNoteId, { agencyId: qAgency });
      } else if (props.embedOpenLibrary !== false) {
        // New note from client profile — pick a tool with the client already attached.
        showAidPicker.value = true;
        noteWizardStep.value = 1;
      } else {
        showAidPicker.value = false;
        noteWizardStep.value = 1;
      }
      if (props.embedClinicalNoteId || props.embedDraftId) {
        noteWizardStep.value = 2;
      }
    } else {
      const openBeforeQueue = directNoteRoute.value && !route.query.workQueueId;
      if (openBeforeQueue) {
        workspaceReady.value = true;
        try { await openWorkspaceRouteSelection(); } finally { openingInitialSelection.value = false; }
      }
      const loaded = await (queueFirst || loadWorkspaceQueue());
      const openedRow = openBeforeQueue && workQueueItems.value.find(item => item.id === activeWorkQueueItemId.value);
      const stashed = directNoteRoute.value || route.query.workQueueId ? null : consumeNoteAidWorkQueueStash();
      if (stashed?.length) {
        try {
          const { merged } = await appendWorkQueueToApi(authStore.user?.id, stashed.map(normalizeWorkQueueItemStatus));
          workQueueItems.value = (merged || []).map(normalizeWorkQueueItemStatus);
        } catch (e) {
          console.warn('Work queue stash merge failed:', e?.response?.data?.error?.message || e.message);
          const incoming = stashed.map(normalizeWorkQueueItemStatus);
          const byKey = new Map((loaded || []).map((i) => [String(i.clientKey || i.id), i]));
          for (const row of incoming) byKey.set(String(row.clientKey || row.id), row);
          workQueueItems.value = Array.from(byKey.values());
          persistWorkQueue();
        }
      } else {
        workQueueItems.value = (loaded || []).map(normalizeWorkQueueItemStatus);
      }
      if (openedRow && !workQueueItems.value.some(item => item.id === openedRow.id)) workQueueItems.value.unshift(openedRow);
      if (!openBeforeQueue) {
        workspaceReady.value = true;
        try { await openWorkspaceRouteSelection(); } finally { openingInitialSelection.value = false; }
      }
    }
  }

  autosaveTimer = window.setInterval(() => {
    if (!isWorkspaceHydrating()) autosave();
  }, 12_000);
});

async function applyDurationServiceCode() {
  const change = durationCodeMismatch.value;
  if (!change?.proposedCode) return;
  await selectEncounterService(change.proposedCode, change.minutes);
}

watch(afterHoursScheduleEligible, () => {
  if (!isWorkspaceHydrating() && !chartNoteReadOnly.value) applyBillingRulesForCurrentSession();
});

watch(sessionDurationMinutes, (minutes) => {
  if (isWorkspaceHydrating() || chartNoteReadOnly.value || minutes == null || minutes === '') return;
  if (!sessionTimingSyncLock && sessionStartTimeLocal.value) syncEndFromStartAndDuration();
  applyBillingRulesForCurrentSession({ announce: true });
  if (durationCodeMismatch.value) cancelPendingAutosave();
  else scheduleAutosave(600);
});

watch(sessionStartTimeLocal, (next, prev) => {
  if (sessionTimingSyncLock || isWorkspaceHydrating()) return;
  if (!next || next === prev) return;
  if (sessionDurationMinutes.value != null && sessionDurationMinutes.value !== '') {
    syncEndFromStartAndDuration();
  }
});

watch(sessionEndTimeLocal, (next, prev) => {
  if (sessionTimingSyncLock || isWorkspaceHydrating()) return;
  if (!next || next === prev) return;
  if (sessionStartTimeLocal.value) {
    syncDurationFromStartAndEnd();
  }
});

watch(
  () => Number(noteAidAgencyId.value || currentAgencyId.value || 0),
  (aid) => {
    if (aid) loadSessionLocationChoices(aid);
  },
  { immediate: true }
);

watch(actualServiceCode, (code, prev) => {
  if (code === prev) return;
  const upper = String(code || '').toUpperCase();
  if (!code || isWorkspaceHydrating()) return;
  const prevUpper = String(prev || '').toUpperCase();
  // Only reset participants when entering / switching family codes — not on every duration-driven 9083x change.
  if (['90846', '90847'].includes(upper) && upper !== prevUpper) {
    applyParticipantsDefaultForServiceCode(code);
  }
});

function setMseAllNormal() {
  chartMentalStatus.value = buildAllNormalMse();
}

function setMseAllNotAssessed() {
  chartMentalStatus.value = buildAllNotAssessedMse();
}

function onMseAllNormal() {
  setMseAllNormal();
}

function onMseAllNotAssessed() {
  setMseAllNotAssessed();
}

async function loadClinicalCosignSupervisor() {
  clinicalCosignSupervisor.value = null;
  const uid = Number(authStore.user?.id || 0);
  const agencyId = Number(noteAidAgencyId.value || currentAgencyId.value || 0);
  if (!uid || !agencyId) return;
  try {
    const res = await api.get(`/supervisor-assignments/supervisee/${uid}`, {
      params: { agencyId },
      skipGlobalLoading: true
    });
    const rows = Array.isArray(res?.data)
      ? res.data
      : (res?.data?.assignments || res?.data?.supervisors || []);
    const eligible = (rows || []).filter((s) => {
      const type = String(s.supervisor_type || 'clinical').toLowerCase();
      if (type === 'billing' || type === 'manager') return false;
      return Number(s.supervisor_id || 0) > 0 && Number(s.supervisor_id || 0) !== uid;
    });
    clinicalCosignSupervisor.value =
      eligible.find((s) => Number(s.is_primary) === 1) || eligible[0] || null;
  } catch {
    clinicalCosignSupervisor.value = null;
  }
}

async function openAllPendingSessionNotes() {
  try {
    const { data } = await api.get('/tasks', {
      params: { view: 'assigned', taskType: 'session_note', status: 'pending', limit: 100 },
      skipGlobalLoading: true
    });
    const tasks = Array.isArray(data) ? data : (Array.isArray(data?.tasks) ? data.tasks : []);
    const pending = tasks.filter(
      (t) =>
        String(t.task_type || '').toLowerCase() === 'session_note'
        && t.status !== 'completed'
        && t.status !== 'overridden'
    );
    const items = pending.map((t) => taskToWorkQueueItem(t));
    if (!items.length) {
      approvalMessage.value = 'No pending Notes tasks.';
      return;
    }
    workQueueItems.value = items;
    persistWorkQueue();
    await activateWorkQueueItem(items[0]);
  } catch (e) {
    approvalError.value = e.response?.data?.error?.message || e.message || 'Could not load pending Notes.';
  }
}

watch([serviceCodeOptions, forceAutoSelect, canUseTool], () => {
  if (!canUseTool.value) return;
  applyBookingContextPrefill();
  applyTherapyContextPrefill();
});

let sessionLaunchLookupSeq = 0;
async function openActualSessionRoute() {
  const clinicalSessionId = Number(route.query.clinicalSessionId || route.query.clinical_session_id || 0);
  const officeEventId = Number(route.query.officeEventId || route.query.office_event_id || 0);
  const clientId = Number(route.query.clientId || route.query.client_id || 0);
  const agencyId = Number(route.query.agencyId || currentAgencyId.value || 0);
  if (!clinicalSessionId && !officeEventId) return;
  if (activeWorkQueueItemId.value && Number(sessionClinicalSessionId.value) === clinicalSessionId && hasActualSessionContext.value && hasOpenNote.value) return;
  const run = ++sessionLaunchLookupSeq;
  try {
    const { data } = await api.get('/clinical-data/documentation-queue', {
      params: { agencyId, ...(clientId ? { clientId } : {}), ...(clinicalSessionId ? { clinicalSessionId } : {}), providerUserId: Number(authStore.user?.id), actualSessionsOnly: 1, noteStatus: 'all', limit: 300 },
      skipGlobalLoading: true
    });
    if (run !== sessionLaunchLookupSeq || clinicalSessionId !== Number(route.query.clinicalSessionId || route.query.clinical_session_id || 0)
      || officeEventId !== Number(route.query.officeEventId || route.query.office_event_id || 0)) return;
    const row = (data?.items || []).find(item => Number(item.clinicalSessionId) > 0
      && Number(item.appointmentId || item.officeEventId || item.billingEncounterId) > 0
      && (!clinicalSessionId || Number(item.clinicalSessionId) === clinicalSessionId)
      && (!officeEventId || Number(item.officeEventId) === officeEventId)
      && (!clientId || Number(item.clientId) === clientId));
    if (!row || Number(row.providerUserId) !== Number(authStore.user?.id)) {
      showActualSessionPicker.value = true;
      approvalError.value = 'This session is not ready for you to document. Choose your assigned session or open it from the schedule to finish setup.';
      return;
    }
    await onDocumentationQueueSelect(row);
  } catch (error) {
    if (run === sessionLaunchLookupSeq) {
      showActualSessionPicker.value = true;
      approvalError.value = error?.response?.data?.error?.message || 'The actual session could not be opened. Your existing notes are preserved.';
    }
  }
}

const routedPlanPending = computed(() => {
  const query = route.query || {};
  const isPlan = String(query.launchIntent || query.launch_intent || '') === 'update_treatment_plan'
    || (!query.workQueueId && String(query.noteAid || query.note_aid || '') === 'psychotherapy_plan');
  return isPlan && !showTreatmentPlanWorkspace.value && !approvalError.value;
});

async function openRoutedTreatmentPlan() {
  const request = { ...route.query };
  const selectionKey = query => [query.clientId || query.client_id, query.planId || query.plan_id, query.launchIntent || query.launch_intent, query.noteAid || query.note_aid, query.revision].join('|');
  const requestedSelection = selectionKey(request);
  const selectionChanged = () => selectionKey(route.query) !== requestedSelection;
  const launchIntentQ = String(request.launchIntent || request.launch_intent || '').trim().toLowerCase();
  const qClient = Number(request.clientId || request.client_id || 0);
  const qPlanId = Number(request.planId || request.plan_id || 0);
  if (showTreatmentPlanWorkspace.value && Number(effectiveClientId.value) === qClient
    && (!qPlanId || Number(planDraftEditorId.value) === qPlanId)) return;
  cancelPendingAutosave();
  showPlanImportReview.value = false;
  clearSignedNoteViewer();
  selectedServiceCode.value = '';
  selectedAidId.value = '';
  if (qClient) {
    selectedClientId.value = qClient;
    selectedClient.value = { id: qClient };
    if (!qPlanId) await Promise.all([hydrateSelectedClient(qClient), loadClientTreatmentPlan(qClient)]);
  }
  if (selectionChanged()) return;
  const selectedPlanId = qPlanId || Number(latestTreatmentPlan.value?.id || 0);
  if (selectedPlanId) {
    const knownPlan = Number(latestTreatmentPlan.value?.id) === selectedPlanId ? latestTreatmentPlan.value : null;
    let selectedPlan = knownPlan;
    {
      const hydration = qClient ? hydrateSelectedClient(qClient) : Promise.resolve();
      try {
        const [response] = await Promise.all([api.get(`/medical-billing/treatment-plans/${selectedPlanId}`, {
          params: { agencyId: Number(request.agencyId || request.agency_id) || chartAgencyIdForSave.value, clientId: qClient || effectiveClientId.value },
          skipGlobalLoading: true
        }), hydration]);
        selectedPlan = response.data?.plan || knownPlan;
      } catch { /* The plan editor will display a load error if the record remains unavailable. */ }
    }
    if (selectionChanged()) return;
    const isRevision = request.revision === '1' || (selectedPlan && (selectedPlan.status !== 'draft' || selectedPlan.providerApproved));
    reviewingTransitionPlan.value = !!planReviewResume.value && String(selectedPlan?.source_tool_id || '').startsWith('client_records_import:');
    planDraftEditorId.value = selectedPlanId;
    planDraftEditorMode.value = isRevision ? 'update' : 'draft';
    planDraftInitialPlan.value = selectedPlan;
    planUpdaterRenewalReason.value = isRevision && request.revision === '1'
      ? 'Review the documented progress and recommend revisions to the existing goals and objectives.' : '';
    showPlanImportReview.value = true;
    if (qClient) void loadClientIntakeSummary(qClient);
  } else {
    await openTreatmentPlanUpdater({
      renewalReason:
        launchIntentQ === 'update_treatment_plan'
          ? 'Opened from client file — update treatment plan using chart diagnosis, goals, and ratings.'
          : ''
    });
  }
}

let workspaceRouteSelectionSeq = 0;
async function openWorkspaceRouteSelection({ navigationApproval = null } = {}) {
  if (!workspaceReady.value || !canUseTool.value) return;
  const selectionSeq = ++workspaceRouteSelectionSeq;
  const selectionRoute = route.fullPath;
  const selectionLoadSeq = draftLoadSeq;
  const selectionQueueSeq = workQueueActivateSeq;
  const isCurrentSelection = () => selectionSeq === workspaceRouteSelectionSeq && selectionRoute === route.fullPath
    && selectionLoadSeq === draftLoadSeq && selectionQueueSeq === workQueueActivateSeq;
  const qAgency = Number(route.query?.agencyId || route.query?.agency_id || 0) || null;
  if (qAgency) selectedQueueAgencyId.value = qAgency;
  // The route guard already saved or explicitly discarded the source editor.
  // Capture its intentional route-prefill changes before any asynchronous lookup.
  // Later typing invalidates this one-use handoff to the queue/signed selector.
  if (navigationApproval) navigationApproval = workspaceRouteApproval(route.fullPath);
  const launchIntent = String(route.query?.launchIntent || route.query?.launch_intent || '').trim().toLowerCase();
  const launchAid = String(route.query?.noteAid || route.query?.note_aid || '').trim();
  if (launchIntent === 'cosign' && Number(route.query?.treatmentPlanId)) {
    await loadCosignQueue();
    if (!isCurrentSelection()) return;
    const pending = cosignQueueItems.value.find(item => Number(item.treatmentPlanId) === Number(route.query.treatmentPlanId) && Number(item.agencyId) === qAgency);
    if (pending) activateCosignQueueItem(pending, {fullPage:true});
    else approvalError.value = 'This treatment plan is no longer awaiting your review.';
    return;
  }
  if (launchIntent === 'update_treatment_plan' || (!route.query?.workQueueId && launchAid === 'psychotherapy_plan')) {
    await openRoutedTreatmentPlan();
    return;
  }
  if (route.query?.launchIntent === 'h0002_review' && Number(route.query.clinicalSessionId)) {
    activeScreeningReview.value = { clinicalSessionId: Number(route.query.clinicalSessionId), agencyId: qAgency || currentAgencyId.value };
    return;
  }
  const queueId = String(route.query?.workQueueId || '').trim();
  if (queueId) {
    const findItem = () => workQueueItems.value.find((item) =>
      String(item.clientKey || item.id) === queueId || String(item.id) === queueId
    );
    let item = findItem();
    if (!item) {
      try { await fetchWorkQueueFromApi(authStore.user?.id, { readOnly: true }); } catch { /* show missing item below */ }
      if (!isCurrentSelection()) return;
      item = findItem();
    }
    if (!item) {
      approvalError.value = 'This ToDo is no longer available in your queue. Select another note.';
      return;
    }
    if (String(activeWorkQueueItemId.value || '') !== String(item.id)) await activateWorkQueueItem(item, { navigationApproval });
    return;
  }
  const qNote = String(route.query?.noteId || route.query?.clinicalNoteId || route.query?.clinical_note_id || '').trim();
  const qDraft = String(route.query?.draftId || route.query?.draft_id || '').trim();
  if (qNote && (!qDraft || route.query?.launchIntent === 'cosign')) {
    if (String(route.query?.launchIntent || '') === 'cosign') {
      const queued = cosignQueueItems.value.find(item => Number(item.clinicalNoteId) === Number(qNote));
      const agencyId = qAgency || queued?.agencyId || currentAgencyId.value;
      if (Number(supervisorReviewItem.value?.clinicalNoteId) !== Number(qNote)) {
        activateCosignQueueItem({ ...(queued || { id: `cosign_note_${qNote}`, clinicalNoteId: Number(qNote), agencyId }), quickSignRequested: route.query.quickSign === '1' }, { fullPage: false });
      }
      return;
    }
    if (String(signedNoteViewerId.value || '') !== qNote) await openSignedClinicalNote(qNote, { agencyId: qAgency, navigationApproval });
  } else if (qDraft) {
    let hit = recentDrafts.value.find((d) => String(d.id) === qDraft);
    // The saved draft can predate the bounded recent list. Reopen it by ID
    // with the same author and agency access checks as the library.
    if (!hit) {
      try {
        hit = await fetchWorkspaceDraft(qDraft, qAgency);
      } catch {
        if (!isCurrentSelection()) return;
        approvalError.value = 'The saved draft could not be loaded. Refresh the page to retry.';
        return;
      }
    }
    if (!isCurrentSelection()) return;
    if (hit) {
      if (!recentDrafts.value.some(row => String(row.id) === qDraft)) {
        recentDrafts.value = [hit, ...recentDrafts.value];
      }
      if (String(draftId.value || '') !== qDraft || signedNoteViewerId.value) {
        if (!consumeWorkspaceRouteApproval(navigationApproval)
          && !await prepareWorkspaceNavigation(`route-draft:${qDraft}`, () => openWorkspaceRouteSelection())) return;
        if (!isCurrentSelection()) return;
        await loadDraftIntoWorkspace(hit, { expectedClientId: Number(route.query.clientId || route.query.client_id || 0) });
      }
    } else {
      approvalError.value = recentError.value || 'The saved draft is no longer available. Reopen the encounter to see its current note.';
    }
  } else if (bookingContext.value.clinicalSessionId || bookingContext.value.officeEventId) {
    await openActualSessionRoute();
  }
}

watch(() => route.query, async () => {
  if (!workspaceReady.value || isWorkspaceHydrating()) return;
  const routeApproval = approvedWorkspaceRoute;
  approvedWorkspaceRoute = null;
  const navigationApproval = consumeWorkspaceRouteApproval(routeApproval) ? routeApproval : null;
  if (route.query?.draftId && String(route.query.draftId) === String(draftId.value)
    && !route.query.noteId && !route.query.clinicalNoteId) return;
  if (route.query?.workQueueId) {
    await openWorkspaceRouteSelection({ navigationApproval });
    return;
  }
  if (String(route.query?.launchIntent || '') === 'work_queue' && !route.query?.draftId && !route.query?.noteId) {
    bookingPrefillApplied.value = false;
    applyBookingContextPrefill();
    return;
  }
  bookingPrefillApplied.value = false;
  therapyPrefillApplied.value = false;
  recordSessionIntentHandled.value = false;
  if (!canUseTool.value) return;
  applyBookingContextPrefill();
  applyTherapyContextPrefill();
  await openWorkspaceRouteSelection({ navigationApproval });
}, { deep: true });

watch([canUseTool, isRecordSessionIntent], ([enabled, recordIntent]) => {
  if (!enabled || !recordIntent || recordSessionIntentHandled.value) return;
  recordSessionIntentHandled.value = true;
  const q = { ...route.query };
  delete q.launchIntent;
  router.replace({
    path: orgTo('/admin/session-recording'),
    query: {...q,agencyId:String(noteAidAgencyId.value || currentAgencyId.value)}
  }).catch(() => {});
});

watch(currentAgencyId, async (next, prev) => {
  if (!next || String(next) === String(prev)) return;
  // Keep the open note while reloading access and the library for the new organization.
  await Promise.all([loadContext(), loadRecent()]);
});

watch(clinicalNoteGeneratorEnabled, async (enabled, wasEnabled) => {
  // Only bootstrap when flipping from off → on (not on every flags object refresh).
  if (!enabled || wasEnabled) return;
  if (!currentAgencyId.value) return;
  await bootstrapWorkspace();
});

watch([terminationReason, terminationDetails, terminationRecommendation], () => {
  if (isWorkspaceHydrating()) return;
  attestAccurateAndComplete.value = false;
  attestAiContentReviewed.value = false;
});

watch([effectiveClientId, chartAgencyIdForSave, sessionClinicalSessionId, sessionOfficeEventId, dateOfService, actualServiceCode], () => {
  if (!isWorkspaceHydrating()) acknowledgePlanException.value = false;
}, { flush: 'sync' });
watch(acknowledgePlanException, () => {
  if (isWorkspaceHydrating()) return;
  narrivaEditVersion++;
  invalidateNarrivaReview({ preserve: narrivaReview.value?.phase === 'pre_generation' });
  scheduleAutosave(600);
});

watch(inputText, () => {
  if (isWorkspaceHydrating()) return;
  scheduleAutosave(600);
});

watch(
  [
    sessionLocationLabel,
    sessionParticipants,
    sessionParticipantsDetail,
    sessionStartTimeLocal,
    sessionEndTimeLocal,
    selectedServiceCode,
    otherServiceCode,
    terminationReason, terminationDetails, terminationRecommendation, terminationNextStep,
    noteTreatmentRecommendation, interactiveComplexityPromptOpen, interactiveComplexityReason
  ],
  () => {
    if (isWorkspaceHydrating()) return;
    scheduleAutosave(600);
  }
);

watch(recordingSourceContext, loadNarrivaRecording, { immediate: true });
watch([sessionClinicalSessionId,noteAidAgencyId,effectiveClientId],loadNarrivaEncounterService);
watch(() => Number(noteAidAgencyId.value || currentAgencyId.value), loadNarrivaDefault, { immediate: true });
watch([noteAidAgencyId, currentAgencyId], loadNarrivaGeneratorMappings);
watch([actualServiceCode, selectedProgramId, narrivaUnderlyingCode], syncMappedNarrivaTool);
watch(narrivaReview, review => {
  if (!review || review.status === 'stale') return;
  if (review.riskAssessmentRequired === true) {
    narrivaRiskRequired.value = true;
    return;
  }
  const riskCheck = review.checks?.find(check => check.id === 'risk_safety');
  const bypassed = riskCheck?.status === 'bypassed' && riskCheck.findings?.some(finding => finding.bypassed);
  if (review.riskAssessmentRequired === false && bypassed) narrivaRiskRequired.value = false;
}, { flush: 'sync' });
watch([effectiveClientId,actualServiceCode,dateOfService],()=>{if(!isWorkspaceHydrating())diagnosesConfirmed.value=false;void loadAssessmentContext();});
watch(assessmentKind,()=>{if(!isWorkspaceHydrating())syncMappedNarrivaTool();});
watch([intakeDiagnosisRecommendations,intakeDocumentationReviewed,assessmentKind,assessmentKindConfirmed,diagnosesConfirmed,audioOnlyReason, sessionObjectiveRatings, sessionPresentingProblemOverride, chartDiagnoses, chartDiagnosticJustification, inputText, revisionInstruction, actualServiceCode, dateOfService, sessionDurationMinutes, sessionStartTimeLocal, sessionEndTimeLocal, sessionParticipants, sessionParticipantsDetail, sessionLocationLabel, chartMentalStatus, chartRiskAssessment, sectionOverrides, narrivaUnderlyingServiceCode, narrivaConsentConfirmed, narrivaModality, narrivaRiskCompleted, narrivaRiskIncluded, narrivaClientLocationDescription, narrivaAssessmentEvidence], () => { if (!isWorkspaceHydrating()) { narrivaEditVersion++; invalidateNarrivaReview({ preserve: narrivaReview.value?.phase === 'pre_generation' }); } }, { deep:true });
watch([intakeDocumentationReviewed,assessmentKind,assessmentKindConfirmed,diagnosesConfirmed,audioOnlyReason,sessionObjectiveRatings,sessionPresentingProblemOverride,chartDiagnoses,narrivaUnderlyingServiceCode,narrivaConsentConfirmed,narrivaModality,narrivaRiskIncluded,narrivaRiskCompleted,narrivaClientLocationDescription,narrivaAssessmentEvidence], () => { if (!isWorkspaceHydrating()) scheduleAutosave(600); });
watch(chartRecordSections, (next, previous) => {
  if (!finalizedNarriva.value || isWorkspaceHydrating() || JSON.stringify(next) === JSON.stringify(previous)) return;
  attestAccurateAndComplete.value = false;
  attestAiContentReviewed.value = false;
});
watch([draftId,effectiveClientId,noteAidAgencyId,() => authStore.user?.id], () => { narrivaEditVersion++; pendingChartSignature=null; invalidateNarrivaReview(); });
watch(draftContinuityScopeKey, () => {
  recoveryCaptureSequence++; recoveryLoadSequence++; lastRecoveryCapture = null;
  recoveryVault.deactivate();
  recoveryEntries.value = []; recoveryPreview.value = null; recoveryStatus.value = ''; recoveryError.value = ''; recoveryBusy.value = false;
  pendingTextRestore.value = null; draftSaveFailure.value = '';
  if (recoveryMounted && !isWorkspaceHydrating()) void loadWorkspaceRecovery();
}, { flush: 'sync' });
watch(workspaceAuthoredText, () => {
  if (recoveryMounted && !isWorkspaceHydrating() && !applyingDraftText && workspaceDraftDirty.value) void captureWorkspaceRecovery();
}, { deep: true, flush: 'sync' });

watch(sectionOverrides, () => { if (!isWorkspaceHydrating()) scheduleAutosave(600); }, {deep:true});
watch([chartMentalStatus, chartRiskAssessment, chartMedications, chartDiagnosticJustification], () => {
  if (!isWorkspaceHydrating()) scheduleAutosave(600);
}, { deep: true });

watch([effectiveClientId, chartAgencyIdForSave, () => ['90791','H0031'].includes(actualServiceCode.value) ? actualServiceCode.value : null], ([cid]) => {
  void loadClientIntakeSummary(cid);
}, { flush: 'sync' });

watch(
  [effectiveClientId, chartAgencyIdForSave, () => clientAgencyMembershipIds.value.join(',')],
  ([cid]) => {
    if (cid) loadClientTreatmentPlan(cid);
  }
);

watch([diagnosisCheckKey, () => !!displayPanels.value.length], () => {
  diagnosisCheckSequence++; diagnosisSigningIssues.value=[]; diagnosisCheckError.value=''; diagnosisCheckBusy.value=false;
  clearTimeout(diagnosisCheckTimer);
  diagnosisCheckTimer=setTimeout(checkSigningDiagnoses,400);
});

const workspaceRoutePath = route.path;
let removeWorkspaceRouteGuard;
onMounted(() => {
  recoveryMounted = true;
  void loadWorkspaceRecovery();
  window.addEventListener('online', onWorkspaceConnectivity);
  window.addEventListener('offline', onWorkspaceConnectivity);
  window.addEventListener('beforeunload', warnBeforeWorkspaceUnload);
  removeWorkspaceRouteGuard = router.beforeEach(async (to, from) => {
    if (workspaceDisposed || from.path !== workspaceRoutePath || to.fullPath === from.fullPath || isWorkspaceHydrating()) return true;
    // Saving/route synchronization may update the URL to this already open draft.
    // Other draft, client, agency, session or page changes must pass the guard.
    const query = to.query || {};
    const currentDraft = String(draftId.value || '');
    const matching = (keys, value) => keys.every(key => query[key] == null || String(query[key]) === String(value || ''));
    if (to.path === from.path && currentDraft && String(query.draftId || query.draft_id || '') === currentDraft
      && matching(['clientId','client_id'], effectiveClientId.value)
      && matching(['agencyId','agency_id'], noteAidAgencyId.value || currentAgencyId.value)
      && matching(['clinicalSessionId','clinical_session_id'], sessionClinicalSessionId.value)
      && !query.noteId && !query.clinicalNoteId && !query.clinical_note_id
      && (!query.workQueueId || String(query.workQueueId) === String(activeWorkQueueItemId.value || ''))
      && query.launchIntent !== 'update_treatment_plan' && query.tab === from.query.tab) return true;
    const allowed = await prepareWorkspaceNavigation(`route:${to.fullPath}`, () => router.push(to.fullPath));
    if (allowed && to.path === from.path) approvedWorkspaceRoute = workspaceRouteApproval(to.fullPath);
    return allowed;
  });
});

watch(() => JSON.stringify([effectiveClientId.value,activeWorkQueueItemId.value,sessionClinicalSessionId.value,dateOfService.value,intakeDiagnosisFingerprint.value]),
  () => { intakeUnknownAcknowledged.value=false; }, {flush:'sync'});
onBeforeUnmount(() => {
  workspaceDisposed = true;
  recoveryMounted = false; recoveryCaptureSequence++; recoveryLoadSequence++;
  void Promise.resolve(recoveryVault.dispose()).catch(() => {});
  recoveryPreview.value = null;
  window.removeEventListener('online', onWorkspaceConnectivity);
  window.removeEventListener('offline', onWorkspaceConnectivity);
  pendingWorkspaceNavigation.value = null;
  approvedWorkspaceRoute = null;
  removeWorkspaceRouteGuard?.();
  window.removeEventListener('beforeunload', warnBeforeWorkspaceUnload);
  clearTimeout(diagnosisCheckTimer); diagnosisCheckSequence++;
  window.removeEventListener('appointment-schedule-saved', refreshVisibleWorkQueue);
  window.removeEventListener('focus', refreshVisibleWorkQueue);
  window.clearInterval(workQueueTimer);
  bootstrapSeq += 1;
  contextRequestSequence++;payerRequestSequence++;
  if (autosaveTimer) {
    window.clearInterval(autosaveTimer);
    autosaveTimer = null;
  }
  if (autosaveDebounceTimer) {
    clearTimeout(autosaveDebounceTimer);
    autosaveDebounceTimer = null;
  }
  stopSpeakVisualizer();
  stopTranscription();
  try {
    mediaRecorder?.stop?.();
  } catch {
    // ignore
  }
  try {
    mediaStream?.getTracks?.().forEach((t) => t.stop());
  } catch {
    // ignore
  }
});
watch(() => [effectiveClientId.value, noteAidAgencyId.value || currentAgencyId.value, draftId.value, sessionClinicalSessionId.value,
  workspaceHydrateDepth.value, chartNoteReadOnly.value, signedNoteViewerId.value], () => {
  privacyProposal.value = null;
  lastPrivacySnapshot = '';
}, { flush: 'sync' });
</script>

<style scoped>
.na-archived-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.na-draft-continuity { margin: .5rem 0; font-size: .875rem; color: #334155; }
.na-draft-continuity p { line-height: 1.5; }
.na-recovery-offer { padding: .75rem; border: 1px solid #b9cbd9; border-radius: 6px; background: #f4f8fb; }
.na-recovery-offer li { margin-block: .4rem; }
.na-recovery-offer button { margin-left: .4rem; }
.na-secondary-action, .na-review-disclosure > summary { color: #194e78; cursor: pointer; font: inherit; font-weight: 600; }
.na-secondary-action { background: transparent; border: 0; padding: .4rem 0; text-decoration: underline; }
.na-review-disclosure { margin-block: .5rem; }
.na-soap-card--achieved{background:#ecfdf5!important;border-color:#22c55e!important;color:#14532d}.narriva-session-confirmations{display:flex;flex-wrap:wrap;gap:14px;margin:14px 0;font-size:14px}.narriva-session-confirmations label{display:flex;align-items:center;gap:7px}
.narriva-underlying-service__control{display:flex;align-items:center;gap:8px;min-width:0}.narriva-underlying-service__control>select{min-width:0;flex:1;width:0}.narriva-underlying-service>p{font-size:13px;line-height:1.5}


.na-nav-link { text-decoration: none; }
.na-app {
  --na-teal: #0f766e;
  --na-teal-dark: #0d5f59;
  --na-teal-soft: #ccfbf1;
  --na-canvas: #f1f5f9;
  --na-border: #e2e8f0;
  --na-text: #0f172a;
  --na-muted: #64748b;
  width: 100%;
  max-width: none;
  min-height: calc(100vh - 64px);
  height: calc(100vh - 64px);
  margin: 0;
  background: linear-gradient(180deg, #eef7f5 0%, var(--na-canvas) 28%, #f8fafc 100%);
  color: var(--na-text);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.na-app--embedded {
  min-height: 520px;
  height: min(78vh, 860px);
  border-radius: 12px;
  overflow: auto;
}

.na-delete-err {
  color: #b91c1c;
  font-size: 0.82rem;
  font-weight: 600;
}

.na-topbar {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 16px;
  padding: 14px 20px;
  background: rgba(255, 255, 255, 0.92);
  border-bottom: 1px solid var(--na-border);
  backdrop-filter: blur(8px);
  position: relative;
  z-index: 2;
}

.na-topbar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  grid-column: 2;
}

.na-topbar-counts {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 4px;
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  white-space: nowrap;
}

.na-topbar-counts strong {
  color: #0f172a;
  font-weight: 800;
}

.na-topbar-counts__sep {
  opacity: 0.55;
}

[data-theme="dark"] .na-topbar-counts {
  color: #94a3b8;
}

[data-theme="dark"] .na-topbar-counts strong {
  color: #e2e8f0;
}

.na-brand {
  grid-column: 1;
  justify-self: start;
  display: flex;
  align-items: center;
  gap: 10px;
}

.na-tagline {
  margin: 0;
  text-align: center;
  color: var(--na-muted);
  font-size: 0.95rem;
  grid-column: 2;
  justify-self: center;
}

.na-indirect-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 10px 20px;
  background: #ecfdf5;
  border-bottom: 1px solid #bbf7d0;
  color: #14532d;
  font-size: 0.88rem;
  line-height: 1.4;
}
.na-indirect-back {
  border: 1px solid #166534;
  background: #fff;
  color: #14532d;
  border-radius: 8px;
  padding: 6px 12px;
  font-weight: 600;
  font-size: 0.85rem;
  cursor: pointer;
  white-space: nowrap;
}
.na-indirect-back:hover { background: #f0fdf4; }

.na-brand-mark {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--na-teal-soft);
  color: var(--na-teal);
}

.na-brand-title {
  font-weight: 800;
  font-size: 1.05rem;
  letter-spacing: -0.02em;
  line-height: 1.1;
}

.na-brand-sub {
  font-size: 0.78rem;
  color: var(--na-muted);
}

.na-tagline em {
  font-style: italic;
  color: var(--na-teal-dark);
}

.na-archive-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid #99f6e4;
  background: #f0fdfa;
  color: #0f766e;
  border-radius: 10px;
  padding: 8px 12px;
  font-weight: 600;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}

.na-archive-btn:hover {
  border-color: var(--na-teal);
  color: var(--na-teal-dark);
  background: #ccfbf1;
}

.na-shell {
  display: grid;
  grid-template-columns: minmax(260px, 320px) minmax(0, 1fr) minmax(240px, 300px);
  gap: 0;
  width: 100%;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.na-shell--library-collapsed {
  grid-template-columns: 56px minmax(0, 1fr) minmax(240px, 300px);
}

.na-shell--library-expanded {
  grid-template-columns: minmax(0, 1fr);
}

.na-shell--queue-collapsed {
  grid-template-columns: minmax(260px, 320px) minmax(0, 1fr) 56px;
}

.na-shell--library-collapsed.na-shell--queue-collapsed {
  grid-template-columns: 56px minmax(0, 1fr) 56px;
}

.na-shell--note-focused.na-shell--library-collapsed.na-shell--queue-collapsed {
  grid-template-columns: 56px minmax(0, 1fr) 56px;
}

.na-shell--supervisor-review .na-main {
  padding: 16px 0 16px 16px;
  overflow: hidden;
}
.na-supervisor-review {
  height: 100%;
  max-height: calc(100dvh - 150px);
  min-height: 0;
  border-right: 4px solid #7c3aed;
  border-radius: 12px 0 0 12px;
}
.na-shell--supervisor-review .na-wq { border-left-color: #7c3aed; }

@media (max-width: 900px) {
  .na-shell.na-shell--supervisor-review { grid-template-columns: minmax(0, 1fr); overflow: auto; }
  .na-shell--supervisor-review .cnl { display: none; }
  .na-shell--supervisor-review .na-main { padding: 8px; }
  .na-supervisor-review { max-height: calc(100dvh - 110px); min-height: 0; border-radius: 12px; }
}

.na-main--start {
  display: flex;
  flex-direction: column;
  overflow: auto;
}

.na-workspace-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.na-workspace-close {
  border: none;
  background: transparent;
  color: var(--na-teal-dark);
  font-weight: 700;
  cursor: pointer;
  padding: 6px 0;
}

.na-workspace-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
}

.na-finalized-badge {
  background: #dbeafe;
  color: #1d4ed8;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
}

.na-draft-badge {
  background: #ccfbf1;
  color: #0f766e;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
}

.na-autosave-hint {
  font-size: 0.8rem;
  color: var(--na-muted);
}

.na-aid-picker-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.na-aid-picker-back {
  border: 1px solid #1d4ed8;
  background: #eff6ff;
  color: #1e3a8a;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 800;
  padding: 8px 14px;
  border-radius: 10px;
  cursor: pointer;
  flex-shrink: 0;
}
.na-aid-picker-back:hover {
  background: #dbeafe;
}

.na-ready-badge--signed {
  background: #dbeafe;
  color: #1e40af;
}

.na-wizard-step2 {
  grid-template-columns: minmax(0, 1fr);
}

.na-write-overview {
  display: none;
}

.na-app--embedded .na-shell.na-shell--embedded {
  grid-template-columns: minmax(0, 1fr);
}

.na-shell--empty {
  grid-template-columns: 1fr;
  padding: 24px;
}

.na-empty-card {
  max-width: 520px;
  margin: 40px auto;
  background: white;
  border: 1px solid var(--na-border);
  border-radius: 14px;
  padding: 24px;
}

.na-sidebar {
  background: white;
  border-right: 1px solid var(--na-border);
  display: flex;
  flex-direction: column;
  min-height: 100%;
  padding: 16px 14px;
}

.na-new-note {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  border: none;
  border-radius: 12px;
  background: var(--na-teal);
  color: white;
  font-weight: 700;
  padding: 12px 14px;
  cursor: pointer;
}

.na-new-note:hover {
  background: var(--na-teal-dark);
}

.na-side-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin: 14px 0 10px;
  background: #f8fafc;
  border-radius: 10px;
  padding: 4px;
}

.na-side-tabs button,
.na-input-tabs button {
  border: none;
  background: transparent;
  border-radius: 8px;
  padding: 8px 10px;
  font-weight: 600;
  color: var(--na-muted);
  cursor: pointer;
}

.na-side-tabs button.active,
.na-input-tabs button.active {
  background: white;
  color: var(--na-teal-dark);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.na-search {
  width: 100%;
  border: 1px solid var(--na-border);
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 0.9rem;
}

.na-date-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.na-date-group-header {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) 16px;
  gap: 10px;
  align-items: center;
  text-align: left;
  border: 1px solid var(--na-border);
  background: white;
  border-radius: 12px;
  padding: 8px 10px;
  cursor: pointer;
  color: inherit;
  width: 100%;
  font: inherit;
}

.na-date-group-header:hover,
.na-date-group-header.open {
  border-color: #99f6e4;
  background: #f0fdfa;
}

.na-date-group-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.na-date-group-meta strong {
  font-size: 0.88rem;
}

.na-date-group-meta span {
  color: var(--na-muted);
  font-size: 0.75rem;
}

.na-date-group-notes {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0 0 4px 12px;
  border-left: 2px solid #ccfbf1;
  margin-left: 22px;
}

.na-draft-list {
  flex: 1;
  overflow: auto;
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.na-draft-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 16px;
  gap: 10px;
  align-items: center;
  text-align: left;
  border: 1px solid transparent;
  background: #f8fafc;
  border-radius: 12px;
  padding: 10px;
  cursor: pointer;
  color: inherit;
  width: 100%;
  font: inherit;
}

.na-draft-row:hover,
.na-draft-row.selected {
  border-color: #99f6e4;
  background: #f0fdfa;
}

.na-draft-date {
  background: white;
  border: 1px solid var(--na-border);
  border-radius: 10px;
  text-align: center;
  padding: 6px 4px;
  line-height: 1.1;
}

.na-draft-month {
  display: block;
  font-size: 0.65rem;
  font-weight: 700;
  color: var(--na-teal);
}

.na-draft-day {
  display: block;
  font-size: 1rem;
  font-weight: 800;
}

.na-draft-top {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.85rem;
}

.na-draft-top span,
.na-draft-dos,
.na-draft-type {
  color: var(--na-muted);
  font-size: 0.78rem;
}

.na-draft-type {
  font-weight: 600;
  color: #334155;
  margin-top: 2px;
}

.na-draft-chevron {
  color: #94a3b8;
  font-size: 1.2rem;
  transition: transform 0.15s ease;
}

.na-draft-chevron.open {
  transform: rotate(90deg);
}

.na-side-footer {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding-top: 12px;
  margin-top: 8px;
  border-top: 1px solid var(--na-border);
  font-size: 0.78rem;
  color: var(--na-muted);
}

.na-side-muted,
.na-side-error {
  font-size: 0.85rem;
  padding: 12px 4px;
}

.na-side-error,
.error {
  color: #b91c1c;
}

.na-side-error {
  font-size: 0.8rem;
  line-height: 1.35;
}

.na-main {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  -webkit-overflow-scrolling: touch;
  padding: 18px 28px 40px;
  width: 100%;
  max-width: none;
}
.na-main--library {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.na-app .na-shell.na-shell--treatment-plan { grid-template-columns: minmax(0, 1fr); }
.na-shell--treatment-plan .na-main {
  display:block;
  background:#f4f7fa;
  box-sizing:border-box;
  padding:clamp(10px, 2vw, 26px);
}
.na-main--library :deep(.nal) {
  flex: 1;
  min-height: 0;
  height: auto;
}

.na-privacy {
  background: #fff7ed;
  border: 1px solid #fed7aa;
  color: #9a3412;
  border-radius: 12px;
  padding: 10px 12px;
  font-size: 0.88rem;
  margin-bottom: 12px;
}

.na-context-strip {
  background: white;
  border: 1px solid var(--na-border);
  border-radius: 12px;
  padding: 10px 12px;
  margin-bottom: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  font-size: 0.86rem;
}

.na-context-strip--soft {
  color: var(--na-muted);
}

.na-context-strip--warn {
  color: #92400e;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 10px;
}

.na-client-attach-step {
  margin: 0 0 16px;
}

.na-client-attach-steps {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.na-client-attach-step-pill {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #94a3b8;
}

.na-client-attach-step-pill.is-done {
  color: #0f766e;
  border-color: #99f6e4;
  background: #f0fdfa;
}

.na-client-attach-step-pill.is-active {
  color: #92400e;
  border-color: #fcd34d;
  background: #fffbeb;
  box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.25);
}

.na-client-attach-steps-line {
  flex: 0 0 28px;
  height: 2px;
  background: #e2e8f0;
}

.na-client-attach-card {
  border: 2px solid #fbbf24;
  background: linear-gradient(180deg, #fffbeb 0%, #fff 55%);
  border-radius: 14px;
  padding: 18px 20px;
  max-width: 520px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.na-client-attach-card h2 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 800;
  color: #0f172a;
}

.na-client-attach-card > p {
  margin: 0;
  color: #475569;
  font-size: 0.9rem;
  line-height: 1.45;
}

.na-aid-bar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  background: #fff;
  border: 1px solid var(--na-border);
  border-radius: 14px;
  padding: 14px 16px;
  margin-top: 4px;
}
.na-aid-kicker {
  display: block;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--na-teal-dark, #0f766e);
  margin-bottom: 2px;
}
.na-aid-bar-copy strong {
  font-size: 1.02rem;
  color: #0f172a;
}
.na-aid-bar-copy p {
  margin: 6px 0 0;
  font-size: 0.86rem;
  color: var(--na-muted);
  line-height: 1.4;
}
.na-aid-bar-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: stretch;
  flex-shrink: 0;
}

.na-pathway-toggle {
  display: inline-flex;
  gap: 4px;
  margin-top: 10px;
  padding: 3px;
  background: #f1f5f9;
  border-radius: 999px;
  border: 1px solid #e2e8f0;
}
.na-pathway-btn {
  border: none;
  background: transparent;
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 0.78rem;
  font-weight: 700;
  color: #64748b;
  cursor: pointer;
}
.na-pathway-btn.on {
  background: #fff;
  color: #1d4ed8;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}
.na-skip-ai {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-size: 0.82rem;
  font-weight: 600;
  color: #334155;
  cursor: pointer;
}
.na-skip-ai input {
  margin: 0;
}
.na-tenant-choice {
  margin: 10px 0 0;
  padding: 12px 14px;
  border: 1px solid #fcd34d;
  background: #fffbeb;
  border-radius: 12px;
  font-size: 0.9rem;
  color: #78350f;
}
.na-tenant-choice label {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.na-tenant-hint {
  margin: 8px 0 0;
  font-size: 0.82rem;
}
.na-change-aid {
  flex-shrink: 0;
  border: 1px solid var(--na-border);
  background: #f8fafc;
  border-radius: 999px;
  padding: 8px 14px;
  font-weight: 700;
  font-size: 0.82rem;
  cursor: pointer;
  color: #334155;
}
.na-change-aid:hover {
  background: #eef2ff;
}

.na-config {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 10px 0;
}

.na-wizard-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin: 8px 0 12px;
}
.na-wizard-title {
  margin: 0 0 6px;
  font-size: 1.25rem;
  font-weight: 700;
  color: #0f172a;
}
.na-wizard-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.na-wizard-tag {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  background: #ecfdf5;
  color: #0f766e;
  font-size: 0.75rem;
  font-weight: 600;
}
.na-wizard-tag--muted {
  background: #f1f5f9;
  color: #64748b;
}
.na-wizard-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.na-wizard-steps {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 16px;
  padding: 0;
}
.na-wizard-step {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: transparent;
  padding: 0;
  font-size: 0.88rem;
  font-weight: 600;
  color: #94a3b8;
  cursor: pointer;
}
.na-wizard-step.active {
  color: #0f766e;
}
.na-wizard-step.done {
  color: #334155;
}
.na-wizard-step:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.na-wizard-step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 999px;
  border: 2px solid #cbd5e1;
  font-size: 0.78rem;
  font-weight: 700;
  color: #64748b;
}
.na-wizard-step.active .na-wizard-step-num {
  border-color: #0d9488;
  background: #0d9488;
  color: #fff;
}
.na-wizard-step.done .na-wizard-step-num {
  border-color: #0d9488;
  color: #0d9488;
}
.na-wizard-steps-line {
  flex: 0 0 36px;
  height: 2px;
  background: #e2e8f0;
}
.na-step1-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(260px, 0.8fr);
  gap: 14px;
  align-items: start;
}
.na-step1-main,
.na-step1-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.na-card {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 14px 16px;
}
.na-card--tight {
  padding: 12px 14px;
}
.na-card--cta {
  background: linear-gradient(180deg, #f0fdfa 0%, #fff 100%);
  border-color: #99f6e4;
}
.na-card-title {
  margin: 0 0 10px;
  font-size: 0.95rem;
  font-weight: 700;
  color: #0f172a;
}
.na-card-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.na-card-head-row .na-card-title {
  margin-bottom: 0;
}
.na-card-fields {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.na-checklist {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.na-checklist li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 0.86rem;
  color: #334155;
}
.na-checklist-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.na-checklist-item:disabled {
  cursor: default;
}
.na-checklist em {
  font-style: normal;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  padding: 3px 8px;
  border-radius: 999px;
}
.na-checklist em.ok {
  background: #ccfbf1;
  color: #0f766e;
}
.na-checklist em.warn {
  background: #ffedd5;
  color: #c2410c;
}
.na-checklist em.miss {
  background: #fee2e2;
  color: #b91c1c;
}
.na-snapshot-name {
  margin: 0 0 8px;
  font-size: 1rem;
  font-weight: 700;
  color: #0f766e;
}
.na-snapshot-dl {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.na-snapshot-dl > div {
  display: grid;
  gap: 2px;
}
.na-snapshot-dl dt {
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: #94a3b8;
}
.na-snapshot-dl dd {
  margin: 0;
  font-size: 0.88rem;
  color: #1e293b;
}
.na-phi-banner--compact {
  margin: 0;
}
.na-wizard-step2 {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.na-write-overview {
  display: none !important;
}
.na-write-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

@media (max-width: 960px) {
  .na-step1-grid,
  .na-wizard-step2 {
    grid-template-columns: 1fr;
  }
}

.na-pick-aid-banner {
  margin: 0 0 12px;
  padding: 12px 14px;
  background: #ecfdf5;
  border: 1px solid #6ee7b7;
  border-radius: 12px;
  color: #065f46;
  font-size: 0.9rem;
}
.na-pick-aid-banner strong {
  display: block;
  margin-bottom: 4px;
}
.na-pick-aid-banner p {
  margin: 0;
  color: #047857;
  line-height: 1.45;
}

.na-library-client-bar {
  margin-bottom: 16px;
}

.na-renew-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0 0 14px;
  padding: 10px 14px;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 12px;
  color: #92400e;
  font-size: 0.9rem;
  font-weight: 600;
}

.na-dx-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 12px;
  margin: 0 0 14px;
  padding: 10px 14px;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 12px;
  color: #065f46;
  font-size: 0.88rem;
}
.na-dx-banner--warn {
  background: #fff7ed;
  border-color: #fed7aa;
  color: #9a3412;
}
.na-dx-banner .mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 700;
}
.na-dx-just {
  flex-basis: 100%;
  margin: 4px 0 0;
  white-space: pre-wrap;
  font-size: 0.8rem;
  color: #047857;
  font-weight: 500;
}

.na-config--summary {
  grid-template-columns: 1fr;
}

.na-config-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  background: white;
  border: 1px solid var(--na-border);
  border-radius: 10px;
  padding: 8px 12px;
}

.na-config-summary-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
}

.na-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--na-text);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.na-chip em {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--na-teal-soft);
  color: var(--na-teal-dark);
  font-style: normal;
  font-size: 0.7rem;
  font-weight: 800;
  flex-shrink: 0;
}

a.na-chip--link {
  color: var(--na-teal-dark);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.na-step {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  gap: 8px;
  background: white;
  border: 1px solid var(--na-border);
  border-radius: 10px;
  padding: 8px 10px;
}

.na-step-num {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: var(--na-teal-soft);
  color: var(--na-teal-dark);
  display: grid;
  place-items: center;
  font-weight: 800;
  font-size: 0.75rem;
  margin-top: 2px;
}

.na-step-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.na-step-head-row .na-label {
  margin-bottom: 0;
}

.na-label {
  display: block;
  font-weight: 700;
  font-size: 0.8rem;
  margin-bottom: 4px;
}

.na-options-block {
  margin-top: 6px;
}

.na-field-hint {
  display: block;
  font-size: 0.75rem;
  color: var(--na-muted);
  margin-bottom: 4px;
}

.na-initials-match {
  margin: 8px 0;
  padding: 10px;
  border: 1px solid #99f6e4;
  border-radius: 10px;
  background: #f0fdfa;
}
.na-initials-match-btn {
  display: block;
  width: 100%;
  text-align: left;
  border: 1px solid #ccfbf1;
  background: #fff;
  border-radius: 8px;
  padding: 8px 10px;
  margin: 6px 0;
  cursor: pointer;
  font: inherit;
}
.na-initials-match-btn:hover { border-color: #14b8a6; }
.na-initials-match-btn em {
  font-style: normal;
  color: #0f766e;
  font-weight: 600;
}
.na-initials-match-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}

.na-input,
.na-textarea {
  width: 100%;
  border: 1px solid var(--na-border);
  border-radius: 8px;
  padding: 7px 10px;
  font: inherit;
  background: white;
  color: var(--na-text);
}

.na-textarea {
  resize: vertical;
  min-height: 140px;
  line-height: 1.45;
}

.na-textarea--compact {
  min-height: 64px;
}

.na-revision-field {
  margin: 12px 0;
}

.na-revision-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
}

.na-plan-fields {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 16px;
  margin: 12px 0;
  padding: 12px 14px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #fff;
}

.na-plan-fields__label {
  display: block;
  font-size: 0.72rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #64748b;
  margin-bottom: 6px;
}

.na-plan-fields__radio {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 0.86rem;
  color: #0f172a;
  margin: 4px 0;
}

.na-plan-fields__freq .na-input {
  width: 100%;
}

.na-plan-fields .req {
  color: #b45309;
}

.na-sign-supervisor {
  margin: 0 0 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1e3a8a;
  font-size: 0.84rem;
}

@media (max-width: 800px) {
  .na-plan-fields {
    grid-template-columns: 1fr;
  }
}

.na-sign-attest {
  margin: 12px 0 8px;
  padding: 12px 14px;
  border: 1px solid #99f6e4;
  border-radius: 12px;
  background: #f0fdfa;
}

.na-mark-both-attest {
  margin-top: 10px;
  width: 100%;
  justify-content: center;
}

.na-sign-attest-lead {
  margin: 0 0 8px;
  font-size: 0.82rem;
  color: #0f766e;
  font-weight: 600;
}

.na-sign-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 0.85rem;
  color: #134e4a;
  margin: 6px 0;
}

.na-sign-status {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 0.85rem;
  color: #92400e;
  margin: 6px 0;
  font-weight: 600;
}

.na-sign-status.ok {
  color: #0f766e;
}

.na-sign-status-dot {
  width: 8px;
  height: 8px;
  margin-top: 5px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.na-sign-check input {
  margin-top: 3px;
}

.na-sign-attest-warn {
  margin: 8px 0 4px;
  font-size: 0.82rem;
  color: #b45309;
  line-height: 1.4;
}

.na-sign-check--override {
  color: #0f766e;
  font-weight: 600;
}

.na-revision-label {
  display: block;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--na-text);
  margin-bottom: 6px;
  line-height: 1.35;
}

.na-speak-tools {
  margin-top: 10px;
}

.na-speak-stage {
  position: relative;
  min-height: 168px;
  border-radius: 14px;
  border: 1px solid #99f6e4;
  background: linear-gradient(165deg, #f0fdfa 0%, #ecfeff 45%, #ffffff 100%);
  overflow: hidden;
  margin-bottom: 10px;
}

.na-speak-stage--live {
  border-color: #2dd4bf;
  box-shadow: 0 0 0 1px rgba(15, 118, 110, 0.08), 0 10px 24px rgba(15, 118, 110, 0.12);
}

.na-speak-stage--captured {
  border-color: #5eead4;
}

.na-speak-viz {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
  opacity: 0.9;
}

.na-speak-stage-overlay {
  position: relative;
  z-index: 1;
  min-height: 168px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 18px 16px 14px;
  text-align: center;
}

.na-speak-live-head,
.na-speak-captured-head {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid rgba(15, 118, 110, 0.18);
  color: #0f766e;
  font-size: 0.88rem;
  font-weight: 600;
  box-shadow: 0 4px 14px rgba(15, 118, 110, 0.08);
}

.na-speak-idle-hint-only {
  font-size: 0.88rem;
  font-weight: 600;
  color: #475569;
  max-width: 320px;
  line-height: 1.45;
}

.na-speak-idle-hint-only strong {
  color: #0f766e;
  font-weight: 700;
}

.na-speak-stage--live .na-speak-live-head {
  border-color: rgba(185, 28, 28, 0.25);
  color: #991b1b;
}

.na-speak-rec-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #dc2626;
  box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.45);
  animation: na-speak-pulse 1.4s ease-out infinite;
}

@keyframes na-speak-pulse {
  0% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.45); }
  70% { box-shadow: 0 0 0 10px rgba(220, 38, 38, 0); }
  100% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0); }
}

.na-speak-timer {
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}

.na-speak-live-label {
  text-transform: uppercase;
  font-size: 0.72rem;
  letter-spacing: 0.08em;
}

.na-speak-mic-icon {
  display: inline-flex;
  color: #0f766e;
}

.na-speak-captured-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ccfbf1;
  color: #0f766e;
  font-size: 0.78rem;
  font-weight: 800;
}

.na-speak-live-transcript {
  margin: 4px 0 0;
  max-width: 92%;
  font-size: 0.84rem;
  line-height: 1.45;
  color: #134e4a;
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid rgba(15, 118, 110, 0.14);
  border-radius: 10px;
  padding: 8px 12px;
}

.na-speak-idle-hint {
  margin: 0;
  font-size: 0.8rem;
  color: #64748b;
}

.na-textarea--speak-transcript {
  min-height: 120px;
}

.na-speak-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 6px;
}

.na-speak-btn {
  border: 1.5px solid var(--na-teal);
  background: #fff;
  color: var(--na-teal-dark);
  border-radius: 999px;
  padding: 8px 14px;
  font: inherit;
  font-size: 0.86rem;
  font-weight: 700;
  cursor: pointer;
  line-height: 1.2;
}

.na-speak-btn:hover:not(:disabled) {
  background: var(--na-teal-soft);
}

.na-speak-btn--recording {
  background: #b91c1c;
  border-color: #b91c1c;
  color: #fff;
}

.na-speak-btn--recording:hover:not(:disabled) {
  background: #991b1b;
}

.na-speak-btn--idle-pulse {
  animation: na-speak-record-idle-pulse 1.8s ease-in-out infinite;
}

@keyframes na-speak-record-idle-pulse {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(15, 118, 110, 0.35);
  }
  50% {
    box-shadow: 0 0 0 10px rgba(15, 118, 110, 0);
  }
}

.na-speak-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  color: #334155;
  border-color: #94a3b8;
  background: #f8fafc;
}

.na-date-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.na-check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.9rem;
}

.na-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-weight: 600;
  font-size: 0.85rem;
}

.na-toggle-row--inline {
  justify-content: flex-start;
  margin: 0;
  white-space: nowrap;
}

.na-phi-banner {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid #99f6e4;
  background: #f0fdfa;
  font-size: 0.82rem;
  color: #115e59;
}
.na-phi-banner strong {
  display: block;
  margin-bottom: 4px;
  color: #0f766e;
}
.na-phi-banner p {
  margin: 0;
  line-height: 1.4;
}
.na-phi-roles {
  margin: 8px 0 0;
  padding-left: 18px;
  color: #0f766e;
}
.na-phi-warn {
  margin: 0 0 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid #fcd34d;
  background: #fffbeb;
  color: #92400e;
  font-size: 0.84rem;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.na-switch {
  position: relative;
  width: 44px;
  height: 26px;
  border-radius: 999px;
  background: #cbd5e1;
  display: inline-flex;
  align-items: center;
  padding: 3px;
  transition: background 0.15s ease;
  flex-shrink: 0;
}

.na-switch.on {
  background: var(--na-teal);
}

.na-switch input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.na-switch-thumb {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: white;
  transform: translateX(0);
  transition: transform 0.15s ease;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15);
}

.na-switch.on .na-switch-thumb {
  transform: translateX(18px);
}

.na-input-panel,
.na-output {
  background: white;
  border: 1px solid var(--na-border);
  border-radius: 16px;
  padding: 16px;
  margin-bottom: 16px;
}

.na-output--fresh {
  animation: na-output-pop 0.85s ease-out;
  border-color: #2dd4bf;
  box-shadow: 0 0 0 1px rgba(45, 212, 191, 0.35), 0 12px 28px rgba(15, 118, 110, 0.12);
}

@keyframes na-output-pop {
  0% {
    opacity: 0.35;
    transform: translateY(18px);
  }
  55% {
    opacity: 1;
    transform: translateY(0);
  }
  100% {
    border-color: var(--na-border);
    box-shadow: none;
  }
}

.na-input-tabs {
  display: inline-flex;
  gap: 4px;
  background: #f8fafc;
  border-radius: 10px;
  padding: 4px;
  margin-bottom: 10px;
}

.na-input-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 12px;
}

.na-input-footer .na-generate-action { margin-inline-start: auto; flex: 0 0 auto; }

.na-input-footer .na-char-count {
  margin-right: auto;
}

.na-char-count {
  color: var(--na-muted);
  font-size: 0.85rem;
}

.na-generate-hint {
  display: block;
  margin-top: 6px;
  color: #64748b;
  font-size: 0.82rem;
}

.na-generate,
.na-btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: none;
  border-radius: 12px;
  background: var(--na-teal);
  color: white;
  font-weight: 700;
  padding: 11px 16px;
  cursor: pointer;
}

.na-generate:disabled,
.na-btn-primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.na-generate:hover:not(:disabled),
.na-btn-primary:hover:not(:disabled) {
  background: var(--na-teal-dark);
}

.na-btn-outline {
  border: 1px solid var(--na-teal);
  background: white;
  color: var(--na-teal-dark);
  border-radius: 12px;
  font-weight: 700;
  padding: 11px 16px;
  cursor: pointer;
}

.na-btn-outline:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.na-link-btn {
  border: none;
  background: transparent;
  color: var(--na-teal-dark);
  font-weight: 600;
  cursor: pointer;
  padding: 8px 4px;
  flex-shrink: 0;
}

.na-link-btn--sm {
  padding: 2px 4px;
  font-size: 0.78rem;
}

.na-link-btn--danger {
  color: #b91c1c;
}

.na-field-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 6px;
}

.na-link-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.na-fab-wrap {
  position: fixed;
  right: 20px;
  bottom: 24px;
  z-index: 50;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  pointer-events: none;
}

.na-fab-wrap > * {
  pointer-events: auto;
}

.na-fab {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: none;
  background: var(--na-teal);
  color: #fff;
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(15, 118, 110, 0.35);
  display: grid;
  place-items: center;
}

.na-fab:hover {
  background: var(--na-teal-dark);
}

.na-fab-menu {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 260px;
  max-width: min(340px, calc(100vw - 40px));
  padding: 8px;
  background: #fff;
  border: 1px solid var(--na-border);
  border-radius: 14px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
}

.na-fab-menu button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  text-align: left;
  border: none;
  background: #f8fafc;
  border-radius: 10px;
  padding: 10px 12px;
  cursor: pointer;
  font: inherit;
  color: var(--na-text);
}

.na-fab-menu button:hover {
  background: var(--na-teal-soft);
}

.na-fab-menu strong {
  font-size: 0.9rem;
  color: var(--na-teal-dark);
}

.na-fab-menu span {
  font-size: 0.75rem;
  color: var(--na-muted);
  line-height: 1.35;
}

.sr-only {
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

.na-output-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.na-output-head h2,
.na-output--empty h2 {
  margin: 0 0 6px;
  font-size: 1.15rem;
}

.na-ready-badge {
  display: inline-block;
  background: var(--na-teal-soft);
  color: var(--na-teal-dark);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 0.75rem;
  font-weight: 700;
}

.na-output-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin: 12px 0 8px;
  color: var(--na-muted);
  font-size: 0.88rem;
}

.na-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.na-tag {
  background: #f1f5f9;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 0.78rem;
  font-weight: 700;
}

.na-tag--accent {
  background: var(--na-teal-soft);
  color: var(--na-teal-dark);
}

.na-soap-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.na-scheduled-time, .na-post-signature { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.na-soap-card {
  border-top: 2px solid #7497b3;
  border: 1px solid var(--na-border);
  border-radius: 12px;
  overflow: hidden;
}

.na-soap-header {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  background: #f8fafc;
}

.na-soap-title-btn {
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
  font: inherit;
  color: inherit;
}

.na-soap-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
}

.na-soap-letter {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--na-teal);
  color: white;
  font-size: 0.75rem;
}

.na-soap-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.na-mini-btn {
  border: 1px solid var(--na-border);
  background: white;
  border-radius: 8px;
  padding: 4px 8px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.na-chevron {
  color: #94a3b8;
  transition: transform 0.15s ease;
}

.na-chevron.open {
  transform: rotate(180deg);
}

.na-soap-body {
  padding: 12px 14px 14px;
  border-top: 1px solid var(--na-border);
}

.na-soap-body pre {
  margin: 0;
  white-space: pre-wrap;
  font-family: inherit;
  line-height: 1.5;
}

.na-output-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin-top: 8px;
}

.na-feedback {
  margin-top: 8px;
  min-height: 1.2em;
}

.na-next-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--na-border);
}

.na-next-nav-btn {
  font-weight: 700;
}

.na-subject-edit {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 10px;
}

.na-label--compact {
  margin: 0;
  font-size: 0.82rem;
}

.na-subject-save,
.na-subject-save-row {
  align-self: flex-start;
}

.na-subject-save-row {
  margin-top: 10px;
}

.na-snapshot-dl--compact {
  margin-top: 4px;
  padding-top: 10px;
  border-top: 1px solid var(--na-border);
}

.na-gen-summary {
  margin: 10px 0 0;
  color: var(--na-muted);
  font-size: 0.8rem;
}

.na-output--empty {
  color: var(--na-muted);
}

.na-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.consent-box {
  margin: 10px 0;
  padding: 10px 12px;
  border: 1px solid var(--na-border);
  border-radius: 10px;
  background: #f8fafc;
}

.consent-step {
  margin-top: 10px;
}

.consent-followup {
  margin-top: 8px;
  padding: 10px;
  border: 1px dashed var(--na-border);
  border-radius: 10px;
  background: white;
}

.purpose-toggle {
  display: inline-flex;
  gap: 8px;
  flex-wrap: wrap;
}

.purpose-btn {
  border: 1px solid var(--na-border);
  background: white;
  border-radius: 999px;
  padding: 6px 12px;
  cursor: pointer;
  font-weight: 600;
}

.purpose-btn.active {
  border-color: var(--na-teal);
  background: var(--na-teal-soft);
  color: var(--na-teal-dark);
}

.hint {
  color: var(--na-muted);
  display: block;
  margin-top: 6px;
}

.btn {
  border-radius: 10px;
  padding: 8px 12px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid var(--na-border);
  background: white;
  color: var(--na-text);
}

.btn-primary,
.recording-now-btn {
  background: var(--na-teal);
  border-color: var(--na-teal);
  color: white;
}

.btn-secondary {
  background: white;
  color: var(--na-text);
  border-color: #94a3b8;
}

.btn-sm {
  padding: 6px 10px;
  font-size: 0.85rem;
}

.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.record-session-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: grid;
  place-items: center;
  z-index: 40;
  padding: 16px;
}

.record-session-modal {
  width: min(480px, 100%);
  background: white;
  border-radius: 16px;
  padding: 20px;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.2);
}

.recording-now-cta {
  width: 100%;
  padding: 14px;
  font-size: 1rem;
}

@media (max-width: 1200px) {
  .na-config {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 1180px) {
  .na-shell:not(.na-shell--embedded):not(.na-shell--library-expanded) {
    grid-template-columns: 56px minmax(0, 1fr) 56px;
  }
  .na-shell:not(.na-shell--queue-collapsed):not(.na-shell--embedded):not(.na-shell--library-expanded) {
    grid-template-columns: 56px minmax(0, 1fr) minmax(200px, 240px);
  }
  .na-shell--queue-collapsed:not(.na-shell--embedded):not(.na-shell--library-expanded) {
    grid-template-columns: 56px minmax(0, 1fr) 56px;
  }
}

@media (max-width: 640px) {
  /* Keep both entry panels usable without creating implicit narrow columns. */
  .na-app:not(.na-app--embedded) { height: auto; overflow: visible; }
  .na-topbar-actions { grid-column: auto; justify-content: flex-start; flex-wrap: wrap; }
  .na-tagline { display: none; }
  .na-shell:not(.na-shell--embedded):not(.na-shell--library-expanded),
  .na-shell:not(.na-shell--queue-collapsed):not(.na-shell--embedded):not(.na-shell--library-expanded),
  .na-shell--queue-collapsed:not(.na-shell--embedded):not(.na-shell--library-expanded) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
    flex: none;
    overflow: visible;
  }
  .na-shell :deep(.cnl), .na-shell :deep(.na-wq) {
    height: auto; max-height: 360px; min-width: 0; width: 100%; overflow: auto;
  }
  .na-shell :deep(.cnl:not(.cnl--collapsed)), .na-shell :deep(.na-wq:not(.na-wq--collapsed)) { height: 300px; }
  .na-topbar {
    grid-template-columns: 1fr;
    text-align: left;
  }
  .na-tagline {
    text-align: left;
  }
  .na-shell,
  .na-shell--library-collapsed {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
    overflow: auto;
  }
  .na-shell--library-expanded {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1fr);
  }
  .na-main {
    min-height: 50vh;
    padding: 14px 16px 32px;
  }
  .na-config,
  .na-date-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 900px) {
  .na-app .na-shell.na-shell--supervisor-review:not(.na-shell--supervisor-full):not(.na-shell--embedded):not(.na-shell--library-expanded) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto;
    overflow: auto;
  }
  .na-shell--supervisor-review .na-main { min-height: 0; padding: 8px; }
}

.na-app.na-app--supervisor-full:not(.na-app--embedded) {
  height: calc(100dvh - 64px);
  min-height: 0;
  overflow: hidden;
}
.na-app.na-app--supervisor-full .na-shell.na-shell--supervisor-full {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  overflow: hidden;
}
.na-app .na-shell--supervisor-full .na-main {
  display: flex;
  flex-direction: column;
  padding: clamp(8px, 2vw, 20px);
  min-height: 0;
  box-sizing: border-box;
  overflow: hidden;
}
.na-app .na-shell--supervisor-full .na-supervisor-review {
  flex: 1;
  height: auto;
  min-height: 0;
  max-height: none;
  border-radius: 12px;
}
.na-assessment-start { scroll-margin-top: 20px; }
.na-mse-helper { padding: 12px; margin-bottom: 10px; border-left: 4px solid #376b91; background: #edf6ff; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.narriva-narrative-label{display:flex;align-items:center;gap:10px;font-size:18px;color:#173754;margin:0 0 8px}.narriva-narrative-label img{width:30px;height:30px;object-fit:contain}.narriva-privacy-hint{font-size:12px;line-height:1.6;color:#60778c;background:#f1f6fb;border-left:3px solid #c4a04b;padding:10px 12px}.narriva-consent-check{display:flex;align-items:flex-start;gap:9px;font-size:13px;line-height:1.5;margin:12px 0}.narriva-modality{display:flex;align-items:center;gap:12px;font-size:13px;margin:12px 0}.narriva-modality select{max-width:220px}.narriva-recording-link{font-size:12px;color:#657e91;line-height:1.6}.narriva-risk-choice{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:12px 0 0 35px;font-size:12px}.narriva-risk-choice label{display:flex;align-items:center;gap:6px}.narriva-risk-complete{width:100%}@media(max-width:600px){.narriva-risk-choice{margin-left:0}.narriva-modality{align-items:flex-start;flex-direction:column;gap:5px}}
.na-workspace-quick-aids { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; padding: 12px; }
.na-addendums {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:1rem;align-items:start;margin:1rem 0}
.na-session-card {padding:1rem;border:1px solid #d6e1eb;border-radius:.75rem;margin:.85rem 0;background:#fff}
.na-session-card h2 {font-size:1rem;margin:0 0 .65rem;color:#173652}
.na-session-loading{min-height:140px;display:grid;place-items:center;background:#f6f9fc;border-radius:12px;color:#426079}.na-autosave-status{font-size:12px;color:#47705d;margin:4px 0}
.na-assessment-type{display:grid;gap:4px;font-size:12px;color:#42576c}.na-assessment-type select{font:inherit;font-size:14px;padding:8px;border:1px solid #c6d4e0;border-radius:7px}
/* Keep the editor compact without shrinking form controls below a usable target. */
.clinical-note-workspace{min-width:0;--note-section-offset:52px}
.clinical-note-workspace :deep([data-note-section]){scroll-margin-top:var(--note-section-offset)}
.clinical-note-workspace :deep(.na-quick-session),
.clinical-note-workspace :deep(.na-chart),
.clinical-note-workspace :deep(.narriva-mode-chooser),
.clinical-note-workspace :deep(.narriva-review-progress),
.clinical-note-workspace :deep(.narriva-compliance),
.clinical-note-workspace :deep(.narriva-draft-preview),
.na-workspace-head,.na-session-card,.na-output,.na-sign-attest,.na-soap-card,.na-config{
  border-radius:5px;padding:7px;margin-block:7px
}
.clinical-note-workspace :deep(.na-chart__block){border-radius:4px;padding:7px;margin-block:7px}
.clinical-note-workspace :deep(.clp){gap:5px}
.na-soap-header,.na-soap-body{padding:6px 8px}
.na-soap-list{gap:6px}
.na-workspace-head{background:white;border-bottom:1px solid #d3dde6}
.na-output.na-output--signed-view{background:#fff}
.na-smart-label{display:inline-flex;align-items:center;gap:5px}.na-smart-label img{width:24px;height:24px;object-fit:contain}
@media(max-width:1100px){.clinical-note-workspace{--note-navigation-top:0px}}
.na-context-notice { margin:16px; padding:16px 20px; background:#eff5fa; border:1px solid #cad9e6; border-radius:12px; color:#183e61; line-height:1.5; }
.na-context-notice p { margin:8px 0 0; }
.na-plan-warning {
  background: #fff5dc;
  border: 1px solid #bd7d12;
  border-inline-start-width: 5px;
  color: #422b0c;
}
.na-plan-acknowledgment {
  margin: 12px 0;
  font-weight: 650;
}
</style>

<style scoped>
.na-signing-issues{margin:14px 0;padding:14px;border:1px solid #b42318;border-radius:8px;background:#fff7f6;color:#8a2118}.na-signing-issues ul{display:grid;gap:10px;margin-bottom:0;padding-left:22px}.na-signing-issues li button{display:block;text-decoration:underline;text-align:left}.clinical-note-workspace :deep([data-signing-attention]){outline:3px solid #b9771b;outline-offset:4px;scroll-margin-top:120px}
.na-progress-diagnoses { margin: .5rem 0; }
.na-progress-diagnoses summary { cursor: pointer; font-weight: 600; }
.na-progress-diagnoses dl { margin: .5rem 0; }
.na-progress-diagnoses dd { margin: 0 0 .4rem 1rem; }
</style>
