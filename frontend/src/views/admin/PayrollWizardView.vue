<template>
  <div class="pw-page ft-payroll">
    <FundThredPayrollBrand />
    <div class="pw-header">
      <div class="pw-header-left">
        <button type="button" class="pw-back" @click="goBackToPayroll">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 18l-6-6 6-6"/></svg>
          Back to Payroll
        </button>
        <h1>Payroll Wizard</h1>
        <p class="pw-subtitle">We'll guide you through each step to run payroll accurately.</p>
      </div>
      <div class="pw-header-right">
        <div class="pw-org-chip">
          <span class="pw-org-label">Organization</span>
          <strong>{{ agencyStore.currentAgency?.name || '—' }}</strong>
        </div>
        <button
          v-if="selectedPeriodId && hasSavedProgress && stepIdx > 0"
          type="button"
          class="pw-resume-chip"
          title="Progress is saved for this pay period"
        >
          Resume ready
        </button>
        <button
          v-if="selectedPeriodId && (hasSavedProgress || stepIdx > 0)"
          type="button"
          class="pw-restart-chip"
          title="Clear saved wizard steps and start from Upload Reports"
          :disabled="saving"
          @click="restartWizard"
        >
          Start over
        </button>
      </div>
    </div>

    <div v-if="pageError" class="pw-error">{{ pageError }}</div>
    <div v-if="loading" class="pw-loading">Loading wizard…</div>

    <template v-else>
      <!-- Phase + sub-step navigation -->
      <div class="pw-nav card">
        <div class="pw-phases" :style="{ '--pw-phase-count': phases.length }">
          <button
            v-for="(phase, i) in phases"
            :key="phase.key"
            type="button"
            class="pw-phase"
            :class="{
              active: currentPhaseIdx === i,
              done: phase.stepKeys.every(reviewCompleted),
              upcoming: currentPhaseIdx < i && !phase.stepKeys.every(reviewCompleted)
            }"
            :title="`Go to ${phase.title}`"
            @click="goToPhase(i)"
          >
            <div class="pw-phase-icon" v-html="phase.icon"></div>
            <div class="pw-phase-text">
              <div class="pw-phase-title">{{ i + 1 }}. {{ phase.title }}</div>
              <div class="pw-phase-sub">
                <template v-if="currentPhaseIdx === i">
                  {{ phaseStepPosition }} · {{ currentStep?.title }}
                </template>
                <template v-else>{{ phase.subtitle }}</template>
              </div>
            </div>
          </button>
        </div>

        <div class="pw-substeps" v-if="phaseSteps.length">
          <div class="pw-substeps-label">
            {{ currentPhase?.title }} —
            step {{ phaseStepIndex + 1 }} of {{ phaseSteps.length }}
          </div>
          <div class="pw-substeps-rail">
            <button
              v-for="(s, si) in phaseSteps"
              :key="s.key"
              type="button"
              class="pw-substep"
              :class="{
                active: s.globalIdx === stepIdx,
                done: reviewCompleted(s.key),
                upcoming: s.globalIdx > stepIdx && !reviewCompleted(s.key),
                attention: reviewStates[s.key]?.pendingCount > 0
              }"
              @click="goToStep(s.globalIdx)"
            >
              <span class="pw-substep-num">{{ si + 1 }}</span>
              <span class="pw-substep-title">{{ s.title }}</span>
              <span v-if="reviewStates[s.key]?.pendingCount > 0" class="pw-count">{{ reviewStates[s.key].pendingCount }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Main step card -->
      <div class="pw-main card">
        <div class="pw-step-label">
          Step {{ stepIdx + 1 }} of {{ steps.length }}
          <span class="pw-step-label-phase">· {{ currentPhase?.title }} {{ phaseStepPosition }}</span>
        </div>
        <h2 class="pw-step-title">{{ currentStep?.title }}</h2>
        <p class="pw-step-desc">{{ currentStep?.description }}</p>

        <div
          class="pw-step-grid"
          :class="{
            'pw-step-grid--wide': currentStep?.key === 'upload_reports',
            'pw-step-grid--full': showInlinePanel || currentStep?.key === 'compliance'
          }"
        >
          <div class="pw-step-primary">
            <!-- Step 1: Upload reports (current + prior v2 + two-ago v3) -->
            <template v-if="currentStep?.key === 'upload_reports'">
              <div class="pw-upload-layout">
                <div class="pw-upload-card">
                  <div class="pw-upload-card-head">
                    <span class="pw-step-num">1</span>
                    <div>
                      <div class="pw-upload-card-title">Select Current Pay Period</div>
                      <div class="hint">This is the period you are running payroll for.</div>
                    </div>
                  </div>
                  <div class="field" style="margin-top: 12px;">
                    <label>Current pay period</label>
                    <select v-model="selectedPeriodId" @change="onPeriodChange">
                      <option :value="null" disabled>Select a pay period…</option>
                      <option v-for="p in periodsForSelect" :key="p.id" :value="p.id">{{ periodRangeLabel(p) }}</option>
                    </select>
                    <label class="pps-period-history"><input v-model="showOlderPeriodChoices" type="checkbox" /> Show older scheduled pay periods</label>
                  </div>
                  <div v-if="selectedPeriod" class="pw-selection-card" style="margin-top: 12px;">
                    <div class="pw-selection-icon" aria-hidden="true">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
                    </div>
                    <div>
                      <div class="pw-selection-label">Current Pay Period</div>
                      <div class="pw-selection-value">{{ periodRangeLabel(selectedPeriod) }}</div>
                      <div class="pw-selection-meta">Pay Date: {{ payDateLabel(selectedPeriod) }}</div>
                    </div>
                  </div>
                  <div class="pw-status-box" v-if="selectedPeriod" style="margin-top: 10px;">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
                    <div>
                      <strong>Pay Period Status</strong>
                      <div>{{ statusHelpText }}</div>
                    </div>
                  </div>
                </div>

                <div class="pw-upload-card">
                  <div class="pw-upload-card-head">
                    <span class="pw-step-num">2</span>
                    <div>
                      <div class="pw-upload-card-title">Upload Reports</div>
                      <div class="hint">Current file, then today’s version of last period (Run 2), then two periods ago (Run 3).</div>
                    </div>
                  </div>

                  <div class="pw-upload-slots" :key="`wizard-files-${uploadResetKey}`">
                    <!-- Current period slot -->
                    <div class="field">
                      <label>Current payroll file</label>
                      <div class="hint muted" style="margin-bottom: 6px;">
                        Import into <strong>{{ selectedPeriod ? periodRangeLabel(selectedPeriod) : 'current period' }}</strong>
                      </div>
                      <div v-if="existingImports.current && !uploadFiles.current" class="pw-existing-import">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
                        <div class="pw-existing-import-info">
                          <span class="pw-existing-import-name">{{ existingImports.current.original_filename || 'Imported file' }}</span>
                          <span class="pw-existing-import-meta">{{ existingImports.current.row_count ?? '?' }} rows· {{ importUploadedLabel(existingImports.current) || 'previously uploaded' }}</span>
                        </div>
                        <label class="btn btn-secondary btn-xs pw-replace-btn" :class="{ disabled: uploading }">
                          Replace
                          <input type="file" style="display:none" accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" @change="onUploadPick($event, 'current')" :disabled="!selectedPeriodId || uploading" />
                        </label>
                      </div>
                      <div v-else class="pw-file-row">
                        <input type="file" accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" @change="onUploadPick($event, 'current')" :disabled="!selectedPeriodId || uploading" />
                        <button v-if="uploadFiles.current" type="button" class="btn btn-secondary btn-sm" @click="clearUploadSlot('current')" :disabled="uploading">Clear</button>
                      </div>
                      <div v-if="uploadFiles.current" class="hint" style="margin-top: 4px;">Selected: <strong>{{ uploadFiles.current.name }}</strong></div>
                      <div v-if="uploadResults.current" class="hint pw-ok">{{ uploadResults.current }}</div>
                    </div>

                    <!-- Prior period slot (Run 2) — same as Payroll Process Changes “Upload Run 2 only” -->
                    <div class="field">
                      <label>Last pay period — today’s report (Run 2)</label>
                      <div class="hint muted" style="margin-bottom: 6px;">
                        Today’s export of
                        <strong>{{ priorPeriod ? periodRangeLabel(priorPeriod) : 'prior period' }}</strong>
                        (same as Process Changes with that period selected → Upload Run 2 only). Late-note differences go to the current period in Compare.
                      </div>
                      <div v-if="existingImports.prior && !uploadFiles.prior" class="pw-existing-import">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
                        <div class="pw-existing-import-info">
                          <span class="pw-existing-import-name">{{ existingImports.prior.original_filename || 'Imported file' }}</span>
                          <span class="pw-existing-import-meta">{{ existingImports.prior.row_count ?? '?' }} rows · {{ importUploadedLabel(existingImports.prior) || 'previously uploaded' }}</span>
                        </div>
                        <div class="pw-existing-import-actions">
                          <label class="btn btn-secondary btn-xs pw-replace-btn" :class="{ disabled: uploading || deletingImportSlot === 'prior' }">
                            Replace
                            <input type="file" style="display:none" accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" @change="onUploadPick($event, 'prior')" :disabled="!priorPeriod || uploading" />
                          </label>
                          <button
                            type="button"
                            class="btn btn-secondary btn-xs"
                            :disabled="uploading || deletingImportSlot === 'prior'"
                            @click="deleteCatchUpImport('prior')"
                          >
                            {{ deletingImportSlot === 'prior' ? 'Deleting…' : 'Delete' }}
                          </button>
                        </div>
                      </div>
                      <div v-else class="pw-file-row">
                        <input type="file" accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" @change="onUploadPick($event, 'prior')" :disabled="!priorPeriod || uploading" />
                        <button v-if="uploadFiles.prior" type="button" class="btn btn-secondary btn-sm" @click="clearUploadSlot('prior')" :disabled="uploading">Clear</button>
                      </div>
                      <div v-if="!priorPeriod && selectedPeriodId" class="hint muted" style="margin-top: 4px;">No contiguous prior period found for this selection.</div>
                      <div v-if="uploadFiles.prior" class="hint" style="margin-top: 4px;">
                        Selected: <strong>{{ uploadFiles.prior.name }}</strong>
                        <span v-if="existingImports.prior"> — will replace the existing Run 2 on upload</span>
                      </div>
                      <div v-if="uploadResults.prior" class="hint pw-ok">{{ uploadResults.prior }}</div>
                    </div>

                    <!-- Two-ago period slot (Run 3) -->
                    <div class="field">
                      <label>Two pay periods ago — today’s report (Run 3)</label>
                      <div class="hint muted" style="margin-bottom: 6px;">
                        Today’s export of
                        <strong>{{ twoAgoPeriod ? periodRangeLabel(twoAgoPeriod) : 'period two back' }}</strong>
                        (same as Process Changes with that period selected → Upload Run 3 only). Late-note differences go to the current period.
                      </div>
                      <div v-if="existingImports.twoAgo && !uploadFiles.twoAgo" class="pw-existing-import">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
                        <div class="pw-existing-import-info">
                          <span class="pw-existing-import-name">{{ existingImports.twoAgo.original_filename || 'Imported file' }}</span>
                          <span class="pw-existing-import-meta">{{ existingImports.twoAgo.row_count ?? '?' }} rows · {{ importUploadedLabel(existingImports.twoAgo) || 'previously uploaded' }}</span>
                        </div>
                        <div class="pw-existing-import-actions">
                          <label class="btn btn-secondary btn-xs pw-replace-btn" :class="{ disabled: uploading || deletingImportSlot === 'twoAgo' }">
                            Replace
                            <input type="file" style="display:none" accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" @change="onUploadPick($event, 'twoAgo')" :disabled="!twoAgoPeriod || uploading" />
                          </label>
                          <button
                            type="button"
                            class="btn btn-secondary btn-xs"
                            :disabled="uploading || deletingImportSlot === 'twoAgo'"
                            @click="deleteCatchUpImport('twoAgo')"
                          >
                            {{ deletingImportSlot === 'twoAgo' ? 'Deleting…' : 'Delete' }}
                          </button>
                        </div>
                      </div>
                      <div v-else class="pw-file-row">
                        <input type="file" accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" @change="onUploadPick($event, 'twoAgo')" :disabled="!twoAgoPeriod || uploading" />
                        <button v-if="uploadFiles.twoAgo" type="button" class="btn btn-secondary btn-sm" @click="clearUploadSlot('twoAgo')" :disabled="uploading">Clear</button>
                      </div>
                      <div class="hint muted" style="margin-top: 4px;">Optional if you only need current + prior Run 2.</div>
                      <div v-if="uploadFiles.twoAgo" class="hint" style="margin-top: 4px;">
                        Selected: <strong>{{ uploadFiles.twoAgo.name }}</strong>
                        <span v-if="existingImports.twoAgo"> — will replace the existing Run 3 on upload</span>
                      </div>
                      <div v-if="uploadResults.twoAgo" class="hint pw-ok">{{ uploadResults.twoAgo }}</div>
                    </div>
                  </div>

                  <div class="pw-actions-stack" style="margin-top: 14px;">
                    <button
                      type="button"
                      class="btn btn-primary"
                      :disabled="!canUploadReports || uploading"
                      @click="uploadAllReports"
                    >
                      {{ uploading ? 'Uploading…' : 'Upload selected reports' }}
                    </button>

                  </div>
                  <div v-if="uploadError" class="pw-error" style="margin-top: 10px;">{{ uploadError }}</div>
                </div>
              </div>
            </template>

            <!-- Generic guided steps -->
            <template v-else>
              <PayrollWizardEmpty v-if="missingPriorReport && !Object.keys(importErrors).length" title="No catch-up report to review" message="No report was uploaded for this prior period. Continue to the next review." />
              <AuricwellSessionReview v-else-if="currentStep?.key === 'auricwell_services'" :key="selectedPeriodId" :period-id="selectedPeriodId"
                @readiness="onAuricwellReadiness" @changed="onAuricwellChanged" />
              <!-- Inline Raw Import panel -->
              <template v-else-if="showRawPanel">
                <div class="pw-inline-panel pw-inline-panel--guided">
                  <PayrollRawImportPanel
                    ref="rawPanelRef"
                    :key="`${rawPanelPeriodId}-${rawPanelImportId}-${rawPanelMode}`"
                    :period-id="rawPanelPeriodId"
                    :period-label="rawPanelPeriodLabel"
                    :period-status="rawPanelPeriodStatus"
                    :initial-mode="rawPanelMode"
                    :initial-import-id="rawPanelImportId"
                    :guided="true"
                    @readiness="onRawReadiness"
                    @changed="onPayrollInputsChanged"
                    :embedded="true"
                    :catch-up-mode="!!rawPanelCatchUp"
                    @close="closeRawPanel"
                  />
                </div>
              </template>

              <!-- Inline Claims panel -->
              <template v-else-if="showClaimsPanel">
                <div class="pw-inline-panel pw-inline-panel--guided">
                  <PayrollClaimsPanel
                    ref="claimsPanelRef"
                    :guided="true"
                    @readiness="onStepReadiness('claims', $event)"
                    @changed="onPayrollInputsChanged"
                    :key="`claims-${selectedPeriodId}`"
                    :agency-id="agencyId"
                    :period-id="selectedPeriodId"
                    :period-label="periodRangeLabel(selectedPeriod)"
                    :period-status="selectedPeriod?.status || ''"
                    :embedded="true"
                  />
                </div>
              </template>

              <!-- Inline Manual Pay / Adjustments panel -->
              <template v-else-if="showStagePanel">
                <div class="pw-inline-panel pw-inline-panel--guided">
                  <div class="pw-stage-tools">
                    <button type="button" class="btn btn-secondary btn-sm" @click="openTodosInWizard">Manage To-Dos</button>
                    <button v-if="isPeriodRan" type="button" class="btn btn-secondary btn-sm" @click="restagePeriodInWizard">Restage payroll to edit</button>
                  </div>
                  <PayrollStagePanel
                    :key="`stage-${selectedPeriodId}`"
                    :agency-id="agencyId"
                    :period-id="selectedPeriodId"
                    :period-label="periodRangeLabel(selectedPeriod)"
                    :period-status="selectedPeriod?.status || ''"
                    @changed="onStageChanged"
                  />
                </div>
              </template>

              <!-- Inline To-Dos (check off / add / manage without leaving wizard) -->
              <template v-else-if="showTodosPanel">
                <div class="pw-inline-panel pw-inline-panel--guided">
                  <button type="button" class="btn btn-secondary btn-sm" @click="openStageInWizard">Back to Payroll Stage</button>
                  <PayrollTodosPanel
                    :key="`todos-${selectedPeriodId}`"
                    :agency-id="agencyId"
                    :period-id="selectedPeriodId"
                    :period-label="periodRangeLabel(selectedPeriod)"
                    :period-status="selectedPeriod?.status || ''"
                    :periods="periodsForSelect"
                    @changed="refreshStageReadiness"
                  />
                </div>
              </template>

              <!-- Inline Process Changes (compare & add late notes) -->
              <template v-else-if="showProcessPanel">
                <div class="pw-inline-panel pw-inline-panel--guided">
                  <PayrollProcessChangesPanel
                    ref="processPanelRef"
                    :embedded="true"
                    @readiness="onStepReadiness('batch_catchup', $event)"
                    @blocked="onProcessBlocked"
                    :key="`process-${selectedPeriodId}-${priorPeriod?.id || ''}-${twoAgoPeriod?.id || ''}`"
                    :agency-id="agencyId"
                    :destination-period-id="selectedPeriodId"
                    :destination-period-label="periodRangeLabel(selectedPeriod)"
                    :destination-period-status="selectedPeriod?.status || ''"
                    :prior-period-id="priorPeriod?.id || wizardState?.priorPeriodId || null"
                    :prior-period-label="priorPeriod ? periodRangeLabel(priorPeriod) : ''"
                    :two-ago-period-id="twoAgoPeriod?.id || wizardState?.twoAgoPeriodId || null"
                    :two-ago-period-label="twoAgoPeriod ? periodRangeLabel(twoAgoPeriod) : ''"
                    @applied="onProcessChangesApplied"
                  />
                </div>
              </template>

              <!-- Compliance: late notes + session limits -->
              <template v-else-if="currentStep?.key === 'compliance'">
                <PayrollCompliancePanel
                  :key="`compliance-${selectedPeriodId}`"
                  :agency-id="agencyId"
                  :period-id="selectedPeriodId"
                  :exclusions-by-user="complianceExclusions"
                  @update:exclusions-by-user="onComplianceExclusions"
                  @unlocked="onComplianceUnlocked"
                />
              </template>

              <!-- Inline Preview Post (provider view + notifications) -->
              <template v-else-if="showPreviewPanel">
                <div class="pw-inline-panel pw-inline-panel--guided">
                  <PayrollPreviewPostPanel
                    ref="previewPanelRef"
                    :embedded="true"
                    :initial-user-id="previewUserId"
                    @readiness="onStepReadiness('preview', $event)"
                    @changed="loadPeriodDetails"
                    :key="`preview-${selectedPeriodId}`"
                    :period-id="selectedPeriodId"
                    :period-label="periodRangeLabel(selectedPeriod)"
                  />
                </div>
              </template>

              <template v-else>
                <div v-if="currentStep?.key === 'post' && isPeriodPosted" class="pw-posted" role="status">✓ Posted — payroll is visible to providers.</div>
                <div v-else-if="currentStep?.key === 'run' && canSeeRunResults" class="pw-posted" role="status">✓ Payroll calculated. Continue to review the results.</div>
                <PayrollSupervisionConflicts v-if="currentStep?.key === 'run'" :key="selectedPeriodId" :period-id="selectedPeriodId" @readiness="supervisionReadiness=$event" @changed="onSupervisionChanged" />
                <ul class="pw-checklist">
                  <li v-for="(item, idx) in (currentStep?.checklist || [])" :key="idx">{{ item }}</li>
                </ul>

                <div class="pw-actions-stack">
                  <button
                    v-for="action in visibleActions"
                    :key="action.id"
                    type="button"
                    :class="action.primary ? 'btn btn-primary' : 'btn btn-secondary'"
                    :disabled="!selectedPeriodId || actionDisabled(action)"
                    @click="runStepAction(action)"
                  >
                    {{ actionButtonLabel(action) }}
                  </button>
                </div>


              </template>
            </template>
          </div>

          <div class="pw-step-side" v-if="currentStep?.key !== 'upload_reports' && !showInlinePanel">
            <div class="pw-tip">
              <div class="pw-tip-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12c.8.8 1.2 1.7 1.2 2.7V17h5.6v-.3c0-1 .4-1.9 1.2-2.7A7 7 0 0 0 12 2z"/></svg>
              </div>
              <div>
                <strong>Tip</strong>
                <p>{{ currentStep?.tip || 'Continue opens the next step once this review is complete.' }}</p>
              </div>
            </div>

            <div class="pw-progress-note" v-if="selectedPeriodId">
              <strong>Saved progress</strong>
              <p class="muted">
                {{ hasSavedProgress ? `Last saved ${lastSavedLabel}. You can leave and resume anytime.` : 'Progress will save when you continue.' }}
              </p>
            </div>
          </div>

          <div class="pw-step-side" v-else-if="currentStep?.key === 'upload_reports'">
            <div class="pw-tip">
              <div class="pw-tip-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12c.8.8 1.2 1.7 1.2 2.7V17h5.6v-.3c0-1 .4-1.9 1.2-2.7A7 7 0 0 0 12 2z"/></svg>
              </div>
              <div>
                <strong>Tip</strong>
                <p>{{ currentStep?.tip }}</p>
              </div>
            </div>
            <div class="pw-timeline" v-if="selectedPeriod">
              <h3>What these files mean</h3>
              <div class="pw-timeline-item" :class="{ done: !!existingImports.current }">
                <span class="pw-timeline-dot" :class="{ empty: !existingImports.current }"></span>
                <div>
                  <strong>Current</strong>
                  <div class="muted">{{ periodRangeLabel(selectedPeriod) }} — new payroll import</div>
                  <div v-if="existingImports.current" class="pw-timeline-imported">✔ {{ existingImports.current.row_count ?? '?' }} rows imported</div>
                  <div v-else-if="loadingExistingImports" class="muted" style="font-size:11px">Checking…</div>
                  <div v-else class="muted" style="font-size:11px;color:#c97a00">⚠ Not yet imported</div>
                </div>
              </div>
              <div class="pw-timeline-item" :class="{ done: !!existingImports.prior }">
                <span class="pw-timeline-dot" :class="{ empty: !priorPeriod }"></span>
                <div>
                  <strong>Prior (Run 2)</strong>
                  <div class="muted">{{ priorPeriod ? periodRangeLabel(priorPeriod) : '—' }} — catch late notes from last period</div>
                  <div v-if="existingImports.prior" class="pw-timeline-imported">✔ {{ existingImports.prior.row_count ?? '?' }} rows imported</div>
                  <div v-else-if="priorPeriod && !loadingExistingImports" class="muted" style="font-size:11px;color:#c97a00">⚠ Not yet imported</div>
                </div>
              </div>
              <div class="pw-timeline-item" :class="{ done: !!existingImports.twoAgo }">
                <span class="pw-timeline-dot" :class="{ empty: !twoAgoPeriod }"></span>
                <div>
                  <strong>Two ago (Run 3)</strong>
                  <div class="muted">{{ twoAgoPeriod ? periodRangeLabel(twoAgoPeriod) : '—' }} — catch remaining late notes</div>
                  <div v-if="existingImports.twoAgo" class="pw-timeline-imported">✔ {{ existingImports.twoAgo.row_count ?? '?' }} rows imported</div>
                  <div v-else-if="twoAgoPeriod && !loadingExistingImports" class="muted" style="font-size:11px">— optional</div>
                </div>
              </div>
            </div>
            <div class="pw-progress-note" v-if="selectedPeriodId">
              <strong>Saved progress</strong>
              <p class="muted">
                {{ hasSavedProgress ? `Last saved ${lastSavedLabel}. You can leave and resume anytime.` : 'Progress will save when you continue.' }}
              </p>
            </div>
          </div>
        </div>

        <PayrollReportEmail v-if="currentStep?.key === 'post'" :period-id="selectedPeriodId" :posted="isPeriodPosted" :initial-delivery="reportEmailDelivery" />
        <div v-if="actionMessage" class="pw-action-msg" :class="{ error: actionError }" :role="actionError ? 'alert' : 'status'">{{ actionMessage }}</div>
        <div v-if="continueBlocker" class="pw-blocker" role="status">
          <span>{{ continueBlocker }}</span>
          <button v-if="!stepIsLoading" type="button" class="btn btn-secondary btn-sm" @click="focusCurrentBlocker">{{ currentStep?.key === 'batch_catchup' ? 'Review pending late notes' : 'Show what needs attention' }}</button>
        </div>
        <div class="pw-footer-actions">
          <button type="button" class="btn btn-secondary" @click="goBackToPayroll">Cancel</button>
          <div class="pw-footer-right">
            <button type="button" class="btn btn-secondary" @click="goBack" :disabled="stepIdx <= 0 || saving">
              Back
            </button>
            <button
              type="button"
              class="btn btn-primary pw-continue"
              @click="goNext"
              :disabled="!canContinue || saving || transitioning"
            >
              {{ transitioning ? 'Opening…' : stepIdx >= steps.length - 1 ? 'Finish' : 'Continue' }}
              <svg v-if="stepIdx < steps.length - 1" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 18l6-6-6-6"/></svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Bottom summary -->
      <div class="pw-summary card">
        <h3>What's included in this run?</h3>
        <div class="pw-summary-grid">
          <div class="pw-summary-item">
            <div class="pw-summary-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </div>
            <div>
              <div class="pw-summary-label">Active Providers</div>
              <div class="pw-summary-value">{{ summary.providers }}</div>
            </div>
          </div>
          <div class="pw-summary-item">
            <div class="pw-summary-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
            </div>
            <div>
              <div class="pw-summary-label">Total Hours</div>
              <div class="pw-summary-value">{{ summary.hours }}</div>
            </div>
          </div>
          <div class="pw-summary-item">
            <div class="pw-summary-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
            </div>
            <div>
              <div class="pw-summary-label">Total Payroll</div>
              <div class="pw-summary-value">{{ summary.total }}</div>
            </div>
          </div>
          <div class="pw-summary-item">
            <div class="pw-summary-icon pw-summary-icon--alert">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>
            </div>
            <div>
              <div class="pw-summary-label">Phase</div>
              <div class="pw-summary-value">{{ currentPhase?.title || '—' }}</div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import FundThredPayrollBrand from '../../components/payroll/FundThredPayrollBrand.vue';
import { useFundThredBranding } from '../../composables/useFundThredBranding';
import { payrollPeriodChoices } from '../../utils/payrollPeriodChoices';
useFundThredBranding('Payroll | FundThred');
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import PayrollSupervisionConflicts from '../../components/payroll/PayrollSupervisionConflicts.vue';
import PayrollReportEmail from '../../components/payroll/PayrollReportEmail.vue';
import PayrollWizardEmpty from '../../components/payroll/PayrollWizardEmpty.vue';
import { payrollRawStepModes, payrollWizardBlocker, payrollReviewBlocker } from '../../utils/payrollWizardFlow';
import { useRoute, useRouter } from 'vue-router';
import AuricwellSessionReview from '../../components/payroll/AuricwellSessionReview.vue';
import api from '../../services/api';
import { useAgencyStore } from '../../store/agency';
import { useOrganizationStore } from '../../store/organization';
import PayrollRawImportPanel from '../../components/payroll/PayrollRawImportPanel.vue';
import PayrollClaimsPanel from '../../components/payroll/PayrollClaimsPanel.vue';
import PayrollStagePanel from '../../components/payroll/PayrollStagePanel.vue';
import PayrollTodosPanel from '../../components/payroll/PayrollTodosPanel.vue';
import PayrollProcessChangesPanel from '../../components/payroll/PayrollProcessChangesPanel.vue';
import PayrollPreviewPostPanel from '../../components/payroll/PayrollPreviewPostPanel.vue';
import PayrollCompliancePanel from '../../components/payroll/PayrollCompliancePanel.vue';

const route = useRoute();
const router = useRouter();
const props = defineProps({ workspaceBase: { type: String, default: '' }, wizardBase: { type: String, default: '' } });
const agencyStore = useAgencyStore();
const organizationStore = useOrganizationStore();

const agencyId = computed(() => {
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  return a?.id || organizationStore.organizationContext?.id || null;
});

const loading = ref(true);
const saving = ref(false);
const pageError = ref('');
const actionMessage = ref('');
const actionError = ref(false);
const complianceUnlocked = ref(false);
const complianceExclusions = ref({});

const periods = ref([]);
const showOlderPeriodChoices = ref(false);
const selectedPeriodId = ref(null);
const selectedPeriod = ref(null);
const stepIdx = ref(0);
const wizardState = ref(null);
const summaries = ref([]);

const uploadFiles = ref({ current: null, prior: null, twoAgo: null });
const uploadResults = ref({ current: '', prior: '', twoAgo: '' });
const uploadError = ref('');
const uploading = ref(false);
const uploadResetKey = ref(0);
// Existing imports already on the server for each slot
const existingImports = ref({ current: null, prior: null, twoAgo: null });
const deletingImportSlot = ref(null);
const loadingExistingImports = ref(false);
const importErrors = ref({});
let importsRequestVersion = 0;
let detailsRequestVersion = 0;
let progressRequestVersion = 0;
let periodsRequestVersion = 0;
let bootstrapVersion = 0;
let saveRequestVersion = 0;
let progressQueue = Promise.resolve();

// In-wizard Raw Import overlay (same APIs as Payroll page — stays in sync)
const rawPanelRef = ref(null);
const processPanelRef = ref(null);
const claimsPanelRef = ref(null);
const previewPanelRef = ref(null);
const reviewStates = ref({});
const transitioning = ref(false);
const previewUserId = ref(null);
const reportEmailDelivery = ref(null);
const rawReturnStep = ref(null);
const rawPanelImportId = ref(null);
const showRawPanel = ref(false);
const rawPanelPeriodId = ref(null);
const rawPanelPeriodLabel = ref('');
const rawPanelPeriodStatus = ref('');
const rawPanelMode = ref('draft_audit');
/** When set, Raw Import is reviewing a catch-up period: 'prior' | 'twoAgo' */
const rawPanelCatchUp = ref(null);
const showClaimsPanel = ref(false);
const showStagePanel = ref(false);
const supervisionReadiness=ref(null);
const onSupervisionChanged=async()=>{invalidateFromStep('run');await loadPeriodDetails();await saveProgress();};
const showTodosPanel = ref(false);
const showProcessPanel = ref(false);
const showPreviewPanel = ref(false);
const downloadingExport = ref(false);
const runningPayroll = ref(false);
const postingPayroll = ref(false);
const restagingPeriod = ref(false);

const isPeriodPosted = computed(() => {
  const st = periodStatus.value;
  return st === 'posted' || st === 'finalized';
});

const isPeriodRan = computed(() => periodStatus.value === 'ran');

const canSeeRunResults = computed(() => {
  const st = periodStatus.value;
  return ['ran', 'posted', 'finalized'].includes(st) && summaries.value.length > 0;
});

const showInlinePanel = computed(() =>
  showRawPanel.value ||
  showClaimsPanel.value ||
  showStagePanel.value ||
  showTodosPanel.value ||
  showProcessPanel.value ||
  showPreviewPanel.value
);

/** Recent/current scheduled periods; older history and an explicit selection remain available. */
const periodsForSelect = computed(() => payrollPeriodChoices(periods.value, {
  includeOlder: showOlderPeriodChoices.value, includeLocked: true, selectedId: selectedPeriodId.value
}));

const findContiguousPrior = (fromPeriod) => {
  const start = String(fromPeriod?.period_start || '').slice(0, 10);
  if (!start) return null;
  const d = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() - 1);
  const end = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return (periods.value || []).find((p) => String(p?.period_end || '').slice(0, 10) === end) || null;
};

const priorPeriod = computed(() => findContiguousPrior(selectedPeriod.value));
const twoAgoPeriod = computed(() => findContiguousPrior(priorPeriod.value));

const canUploadReports = computed(() => {
  if (!selectedPeriodId.value || !agencyId.value) return false;
  return !!(uploadFiles.value.current || uploadFiles.value.prior || uploadFiles.value.twoAgo);
});

/** Fetch existing imports for all three slots so the UI shows what's already on the server. */
const loadExistingImports = async () => {
  const version = ++importsRequestVersion;
  const contextAgency = agencyId.value;
  const ids = { current: selectedPeriodId.value, prior: priorPeriod.value?.id, twoAgo: twoAgoPeriod.value?.id };
  if (!ids.current) { existingImports.value = { current: null, prior: null, twoAgo: null }; importErrors.value = {}; return; }
  loadingExistingImports.value = true;
  const fetchSlot = async (periodId, slot) => {
    if (!periodId) return { slot, list: [] };
    try { const resp = await api.get(`/payroll/periods/${periodId}/imports`); return { slot, list: resp.data?.imports || [] }; }
    catch (e) { return { slot, error: e?.response?.data?.error?.message || `Could not check the ${slot === 'current' ? 'current' : slot === 'prior' ? 'prior Run 2' : 'two-ago Run 3'} report. Retry before continuing.`, list: [] }; }
  };
  try {
    const results = await Promise.all(Object.entries(ids).map(([slot,id]) => fetchSlot(id, slot)));
    if (version !== importsRequestVersion || Number(ids.current) !== Number(selectedPeriodId.value) || Number(contextAgency) !== Number(agencyId.value)) return;
    importErrors.value = Object.fromEntries(results.filter(r => r.error).map(r => [r.slot,r.error]));
    const slotNumbers = { current: 1, prior: 2, twoAgo: 3 };
    existingImports.value = Object.fromEntries(results.map(({slot,list}) => [slot, list.find(i => Number(i.slot_number) === slotNumbers[slot]) || null]));
  } finally { if (version === importsRequestVersion) loadingExistingImports.value = false; }
};

const onUploadPick = (evt, slot) => {
  const file = evt.target.files?.[0] || null;
  uploadFiles.value = { ...uploadFiles.value, [slot]: file };
  uploadResults.value = { ...uploadResults.value, [slot]: '' };
  uploadError.value = '';
};

const clearUploadSlot = (slot) => {
  uploadFiles.value = { ...uploadFiles.value, [slot]: null };
  uploadResults.value = { ...uploadResults.value, [slot]: '' };
  uploadResetKey.value += 1;
  // Re-show the existing import banner if one was present
  // (clearUploadSlot is called after "Clear" — banner will reappear since uploadFiles slot is null again)
};

/** Current period import — same endpoint as Payroll page raw import. */
const importCurrentFile = async (file, existingImport = null) => {
  const fd = new FormData();
  fd.append('file', file);
  const periodId = selectedPeriodId.value;
  const resp = existingImport?.id
    ? await api.post(`/payroll/periods/${periodId}/imports/${existingImport.id}/replace`, fd)
    : await api.post(`/payroll/periods/${periodId}/import`, fd);
  const inserted = resp.data?.inserted ?? resp.data?.rowCount ?? '?';
  return existingImport?.id
    ? `Current: replaced with ${inserted} rows.`
    : `Current: imported ${inserted} rows.`;
};

/**
 * Run 2 / Run 3 catch-up persist — identical to PayrollView uploadRun2Only / uploadRun3Only.
 * Saves the run on the source (prior) period for compare; late notes are applied to the
 * current period later via Process Changes / batch catch-up (destinationPeriodId).
 * When replacing an existing catch-up import, uses /replace (works on posted periods for Run 2/3).
 */
const persistCatchUpRun = async ({ sourcePeriodId, file, label, existingImport = null }) => {
  if (existingImport?.id) {
    const fd = new FormData();
    fd.append('file', file);
    const resp = await api.post(
      `/payroll/periods/${sourcePeriodId}/imports/${existingImport.id}/replace`,
      fd
    );
    const inserted = resp.data?.inserted ?? '?';
    const skipped = Number(resp.data?.skippedOutOfPeriod || 0);
    return skipped > 0
      ? `${label}: replaced with ${inserted} rows (${skipped} outside period skipped).`
      : `${label}: replaced with ${inserted} rows.`;
  }
  const fd = new FormData();
  fd.append('file2', file);
  fd.append('agencyId', String(agencyId.value));
  fd.append('priorPeriodId', String(sourcePeriodId));
  fd.append('useDbBaseline', 'true');
  fd.append('persistOnly', 'true');
  const resp = await api.post('/payroll/periods/batch-catch-up', fd);
  if (resp.data?.persisted === false) {
    return `${label}: already saved for this period.`;
  }
  const slot = resp.data?.slotNumber ?? '?';
  const inserted = resp.data?.inserted ?? '?';
  const skipped = Number(resp.data?.skippedOutOfPeriod || 0);
  return skipped > 0
    ? `${label}: saved Run ${slot} (${inserted} rows, ${skipped} outside period skipped).`
    : `${label}: saved Run ${slot} (${inserted} rows).`;
};

const deleteCatchUpImport = async (slot) => {
  const imp = existingImports.value?.[slot];
  const periodId = slot === 'prior'
    ? (priorPeriod.value?.id || null)
    : slot === 'twoAgo'
      ? (twoAgoPeriod.value?.id || null)
      : null;
  if (!imp?.id || !periodId) return;
  const runLabel = slot === 'prior' ? 'Run 2 (last period)' : 'Run 3 (two periods ago)';
  if (!window.confirm(
    `Delete ${runLabel} — ${imp.original_filename || 'import'}?\n\n` +
    'You can upload a corrected file afterward. This does not change the posted Run 1 payroll for that period.'
  )) return;

  deletingImportSlot.value = slot;
  uploadError.value = '';
  try {
    await api.delete(`/payroll/periods/${periodId}/imports/${imp.id}`);
    uploadResults.value = {
      ...uploadResults.value,
      [slot]: `${runLabel}: deleted. Choose a new file and click Upload selected reports.`
    };
    uploadFiles.value = { ...uploadFiles.value, [slot]: null };
    await loadExistingImports();
  } catch (e) {
    uploadError.value = e?.response?.data?.error?.message || e?.message || 'Failed to delete import';
  } finally {
    deletingImportSlot.value = null;
  }
};

const uploadAllReports = async () => {
  if (!canUploadReports.value) return;
  uploading.value = true;
  uploadError.value = '';
  try {
    const results = { ...uploadResults.value };

    if (uploadFiles.value.current && selectedPeriodId.value) {
      results.current = await importCurrentFile(uploadFiles.value.current, existingImports.value.current);
      uploadFiles.value = { ...uploadFiles.value, current: null };
    }

    // Same path as Payroll → Process Changes → Upload Run 2 only (persistOnly),
    // or /replace when correcting a prior catch-up file on a posted period.
    if (uploadFiles.value.prior && priorPeriod.value?.id) {
      results.prior = await persistCatchUpRun({
        sourcePeriodId: priorPeriod.value.id,
        file: uploadFiles.value.prior,
        label: 'Prior Run 2',
        existingImport: existingImports.value.prior
      });
      uploadFiles.value = { ...uploadFiles.value, prior: null };
    }

    if (uploadFiles.value.twoAgo && twoAgoPeriod.value?.id) {
      results.twoAgo = await persistCatchUpRun({
        sourcePeriodId: twoAgoPeriod.value.id,
        file: uploadFiles.value.twoAgo,
        label: 'Two-ago Run 3',
        existingImport: existingImports.value.twoAgo
      });
      uploadFiles.value = { ...uploadFiles.value, twoAgo: null };
    }

    uploadResults.value = results;
    uploadResetKey.value += 1;

    // Persist prior ids for later wizard steps / deep-links
    wizardState.value = {
      ...(wizardState.value || {}),
      priorPeriodId: priorPeriod.value?.id || null,
      twoAgoPeriodId: twoAgoPeriod.value?.id || null,
      completed: {
        ...((wizardState.value?.completed && typeof wizardState.value.completed === 'object') ? wizardState.value.completed : {}),
        upload_reports: true
      }
    };
    await loadPeriodDetails();
    await saveProgress();
    await loadExistingImports();
  } catch (e) {
    uploadError.value = e?.response?.data?.error?.message || e?.message || 'Upload failed';
  } finally {
    uploading.value = false;
  }
};

const iconCalendar = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`;
const iconReview = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15l2 2 4-4"/></svg>`;
const iconAdjust = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><circle cx="19" cy="11" r="2"/><path d="M19 8v1M19 13v1M17.2 9.2l.7.7M20.1 12.1l.7.7M16.5 11H17.5M20.5 11H21.5M17.2 12.8l.7-.7M20.1 9.9l.7-.7"/></svg>`;
const iconPreview = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>`;
const iconCompliance = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>`;
const iconSubmit = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`;

const phasesAll = [
  { key: 'uploads', title: 'Upload Reports', subtitle: 'Current + prior catch-up files', icon: iconCalendar, stepKeys: ['upload_reports'] },
  { key: 'prior', title: 'Prior Catch-up', subtitle: 'Draft audit Run 2 & 3', icon: iconReview, stepKeys: ['draft_audit_prior', 'draft_audit_two_ago', 'batch_catchup'] },
  { key: 'review', title: 'Review Data', subtitle: 'Drafts, missed appts & codes', icon: iconAdjust, stepKeys: ['drafts', 'auricwell_services', 'missed_appts', 'h0031', 'h0032', 'h2014', '90853', 'h2032'] },
  { key: 'stage', title: 'Adjustments', subtitle: 'Claims, stage & to-dos', icon: iconPreview, stepKeys: ['claims', 'stage'] },
  { key: 'compliance', title: 'Compliance', subtitle: 'Late notes & session limits', icon: iconCompliance, stepKeys: ['compliance'] },
  { key: 'submit', title: 'Run & Post', subtitle: 'Calculate and publish', icon: iconSubmit, stepKeys: ['run', 'preview', 'post'] }
];

const stepsAll = [
  {
    key: 'upload_reports',
    title: 'Upload Reports',
    description: 'Select the current pay period, then upload the current billing file plus today’s versions of the prior periods (Run 2 last period, Run 3 two periods ago).',
    tip: 'Start with the current payroll file. Then add today’s export of last period (becomes Run 2) and, if needed, two periods ago (becomes Run 3). Prior files catch late notes into this run.',
    skippable: false
  },
  {
    key: 'draft_audit_prior', title: 'Review Prior Period — Run 2',
    description: 'Review new draft decisions from last period. Previously paid sessions are excluded.'
  },
  {
    key: 'draft_audit_two_ago', title: 'Review Two Periods Ago — Run 3',
    description: 'Review remaining draft decisions from two periods ago. Continue opens the late-note comparison.'
  },
  {
    key: 'batch_catchup',
    title: 'Compare & Add Late Notes',
    description: 'Review changes from the reports already uploaded in step 1, see what is still incomplete, then add selected differences into this pay period.',
    tip: 'No re-upload needed. This step compares the Run 2 / Run 3 files already saved, shows payable changes and anything still incomplete, then you add selected rows to the current period.',
    checklist: [
      'Review changes for prior Run 2 (and two-ago Run 3 if present)',
      'Check what is still incomplete',
      'Add selected differences into the current period'
    ],
    actions: [

    ],
    skippable: true
  },
  {
    key: 'drafts',
    title: 'Draft Audit (Current Period)',
    description: 'Review draft-payable decisions in Raw Import and mark unpaid drafts as needed.',
    tip: 'Do this before processing H-codes so unpaid drafts are tracked correctly.',
    checklist: ['Review Draft Audit in this wizard', 'Review and mark unpaid drafts', 'Close when finished'],
    actions: [
      { id: 'open_raw', label: 'Review Draft Audit', primary: true, open: 'raw', mode: 'draft_audit' },
    ],
    skippable: false
  },
  {
    key: 'auricwell_services',
    title: 'AuricWell services',
    description: 'Review payroll exceptions and compare services with the imported billing report.',
    skippable: false
  },
  {
    key: 'missed_appts',
    title: 'Missed Appointment Fees',
    description: 'Review Missed Appointment rows flagged as Paid in Full from this period’s billing import (by clinician). Display-only — confirm fees look right before processing codes.',
    tip: 'These come from the billing report when Type includes “Missed Appointment” and Patient Balance Status is “Paid in Full”. No pay math is changed here; use this checklist so nothing is skipped.',
    checklist: [
      'Open Missed Appointment Fees for the current period',
      'Review clinician totals and row counts',
      'Note any surprises before continuing to H-codes'
    ],
    actions: [
      { id: 'open_raw', label: 'Review Missed Appointment Fees', primary: true, open: 'raw', mode: 'missed_appts_paid_in_full' },
    ],
    skippable: false
  },
  {
    key: 'h0031',
    title: 'Process H0031',
    description: 'Update H0031 minutes and mark the process Done in Raw Import.',
    tip: 'Unpaid H0031 rows are highlighted — update minutes before continuing.',
    checklist: ['Process H0031 in this wizard', 'Update minutes', 'Mark Done'],
    actions: [
      { id: 'open_raw', label: 'Process H0031', primary: true, open: 'raw', mode: 'process_h0031' },
    ],
    skippable: false
  },
  {
    key: 'h0032',
    title: 'Process H0032',
    description: 'Update H0032 minutes and mark Done.',
    tip: 'Complete each service-code process before running payroll.',
    checklist: ['Process H0032 in this wizard', 'Update minutes', 'Mark Done'],
    actions: [
      { id: 'open_raw', label: 'Process H0032', primary: true, open: 'raw', mode: 'process_h0032' },
    ],
    skippable: false
  },
  {
    key: 'h2014',
    title: 'Process H2014',
    description: 'Update H2014 minutes and mark Done.',
    tip: 'Complete each service-code process before running payroll.',
    checklist: ['Process H2014 in this wizard', 'Update minutes', 'Mark Done'],
    actions: [
      { id: 'open_raw', label: 'Process H2014', primary: true, open: 'raw', mode: 'process_h2014' },
    ],
    skippable: false
  },
  {
    key: '90853',
    title: 'Process 90853',
    description: 'Update 90853 (group therapy) minutes and mark Done.',
    tip: 'Complete each service-code process before running payroll.',
    checklist: ['Process 90853 in this wizard', 'Update minutes', 'Mark Done'],
    actions: [
      { id: 'open_raw', label: 'Process 90853', primary: true, open: 'raw', mode: 'process_90853' },
    ],
    skippable: false
  },
  {
    key: 'h2032',
    title: 'Process H2032',
    description: 'Update H2032 minutes and mark Done.',
    tip: 'After all H-codes are Done, review employee-submitted claims next.',
    checklist: ['Process H2032 in this wizard', 'Update minutes', 'Mark Done'],
    actions: [
      { id: 'open_raw', label: 'Process H2032', primary: true, open: 'raw', mode: 'process_h2032' },
    ],
    skippable: false
  },
  {
    key: 'claims',
    title: 'Approve Submitted Claims',
    description: 'Review and approve time claims, mileage, and reimbursements that employees submitted for this pay period.',
    tip: 'Approve what belongs in this period. You can leave the rest — Run Payroll will ask to carry skipped claims to the next period.',
    checklist: [
      'Review Time Claims, Mileage, and Reimbursements',
      'Approve items that belong in this pay period',
      'Reject or leave for later anything that does not'
    ],
    actions: [
      { id: 'open_claims', label: 'Review Pending Claims', primary: true, open: 'claims' },
    ],
    skippable: false
  },
  {
    key: 'stage',
    title: 'Payroll Stage',
    description: 'Add manual pay (individual or bulk), edit per-provider adjustments, and clear blocking To-Dos before you run.',
    tip: 'Use Manual Add for one-offs, Manual Bulk for meeting attendees, and Manage To-Dos to check off or add blocking items without leaving the wizard.',
    checklist: [
      'Add manual pay lines (individual or bulk)',
      'Edit provider adjustments as needed',
      'Check off or add blocking To-Dos here before you run'
    ],
    actions: [
      { id: 'open_stage_inline', label: 'Edit Manual Pay & Adjustments', primary: true, open: 'stage_inline' },
      { id: 'restage_payroll', label: 'Restage (clear run)', primary: false, restage: true },
      { id: 'open_todos', label: 'Manage To-Dos', primary: false, open: 'todos_inline' },
      { id: 'open_stage', label: 'Open full Stage on Payroll page', primary: false, open: 'stage' },
    ],
    skippable: false
  },
  {
    key: 'compliance',
    title: 'Compliance',
    description: 'Review outstanding late notes by provider and pay period, plus psychotherapy session-limit alerts. Preview and send Compliance Team emails manually.',
    tip: 'Deselect any service or client notification you do not want included. Supervisors are always CC’d when the provider is supervised.',
    checklist: [
      'Review late notes grouped by provider and pay period',
      'Review session-limit alerts (20 / 24 / 30 / 40)',
      'Preview and send emails as needed'
    ],
    skippable: true
  },
  {
    key: 'run',
    title: 'Run Payroll',
    description: 'Calculate totals from the recorded services, approved claims, and saved adjustments. Resolve any highlighted items before running.',
    tip: 'Run results stay private until you post. Skipped claims stay submitted and move to the next period so you can approve them later.',
    checklist: ['Confirm stage is complete', 'Click Run Payroll', 'Download payroll reconciliation CSV if needed', 'Review totals'],
    actions: [
      { id: 'run_payroll', label: 'Run Payroll', primary: true, runPayroll: true },
      { id: 'restage_payroll', label: 'Restage (clear run)', primary: false, restage: true },
      { id: 'download_adp', label: 'Download Payroll Reconciliation CSV', primary: false, downloadAdp: true },
    ],
    skippable: false
  },
  {
    key: 'preview',
    title: 'Preview Post',
    description: 'Preview what providers will see and which notifications will send on post.',
    tip: 'Review the calculated payroll, then Continue to posting. Hours corrections are available when needed.',
    checklist: ['Open Preview Post in the wizard', 'Spot-check a few providers', 'Confirm notifications look right'],
    actions: [
      { id: 'open_preview', label: 'Open Preview Post', primary: true, open: 'preview_inline' },
      { id: 'download_adp', label: 'Download Payroll Reconciliation CSV', primary: false, downloadAdp: true },
    ],
    skippable: false
  },
  {
    key: 'post',
    title: 'Post Payroll',
    description: 'Post the calculated payroll to make it visible to providers and email its CSV to the agency’s payroll mailbox.',
    tip: 'Only post when you are confident. Download the payroll reconciliation CSV before or after posting if you still need the file.',
    checklist: ['Confirm run looks correct', 'Download payroll reconciliation CSV if needed', 'Post Payroll', 'Verify providers can see results'],
    actions: [
      { id: 'download_adp', label: 'Download Payroll Reconciliation CSV', primary: false, downloadAdp: true },
      { id: 'post_payroll', label: 'Post Payroll', primary: true, postPayroll: true },
    ],
    skippable: false
  }
];

const phases = computed(() => phasesAll
  .filter(p => p.key !== 'compliance' || complianceUnlocked.value)
  .map(p => ({ ...p, stepKeys: p.stepKeys.filter(key => steps.value.some(s => s.key === key)) })));

const usesAuricwell = computed(() => selectedPeriod.value?.auricwellServiceReview === true);
const steps = computed(() => stepsAll.filter(s =>
  (s.key !== 'compliance' || complianceUnlocked.value) && (s.key !== 'auricwell_services' || usesAuricwell.value)));

const currentStep = computed(() => steps.value[stepIdx.value] || steps.value[0]);

const currentPhaseIdx = computed(() => {
  const key = currentStep.value?.key;
  const idx = phases.value.findIndex((p) => (p.stepKeys || []).includes(key));
  return idx >= 0 ? idx : 0;
});

const currentPhase = computed(() => phases.value[currentPhaseIdx.value] || phases.value[0]);

const phaseSteps = computed(() => {
  const keys = currentPhase.value?.stepKeys || [];
  return keys.map((key) => {
    const globalIdx = steps.value.findIndex((s) => s.key === key);
    return {
      key,
      title: steps.value[globalIdx]?.title || key,
      globalIdx: globalIdx >= 0 ? globalIdx : 0
    };
  });
});

const phaseStepIndex = computed(() => {
  const key = currentStep.value?.key;
  const idx = phaseSteps.value.findIndex((s) => s.key === key);
  return idx >= 0 ? idx : 0;
});

const phaseStepPosition = computed(() => {
  const n = phaseSteps.value.length;
  if (!n) return '';
  return `${phaseStepIndex.value + 1}/${n}`;
});

const goToStep = async (idx) => {
  if (!Number.isFinite(idx) || idx < 0 || idx >= steps.value.length || transitioning.value) return;
  if (idx === stepIdx.value) return;
  if (idx > stepIdx.value) {
    if (!canContinue.value && !reviewCompleted(currentStep.value.key)) { focusCurrentBlocker(); return; }
    // A phase shortcut cannot skip reviews that have never passed their data checks.
    const firstUnchecked = steps.value.findIndex((s, i) => i > stepIdx.value && i < idx && !reviewCompleted(s.key));
    if (firstUnchecked >= 0) idx = firstUnchecked;
    if (['preview', 'post'].includes(steps.value[idx]?.key) && !canSeeRunResults.value) {
      idx = steps.value.findIndex(s => s.key === 'run');
    }
  }
  transitioning.value = true;
  try {
    if (idx > stepIdx.value && !reviewCompleted(currentStep.value.key)) await markStepComplete(currentStep.value.key);
    actionMessage.value = ''; actionError.value = false;
    stepIdx.value = idx;
    await nextTick();
    await saveProgress();
  } finally { transitioning.value = false; }
};

const goToPhase = async (phaseIdx) => {
  const phase = phases.value[phaseIdx];
  if (!phase?.stepKeys?.length) return;
  const firstKey = phase.stepKeys[0];
  const globalIdx = steps.value.findIndex((s) => s.key === firstKey);
  if (globalIdx >= 0) await goToStep(globalIdx);
};

const hasSavedProgress = computed(() => {
  const s = wizardState.value;
  return !!(s && (s.stepKey || Number.isFinite(Number(s.stepIdx))));
});

const lastSavedLabel = computed(() => {
  const at = wizardState.value?.updatedAt;
  if (!at) return 'previously';
  try {
    return new Date(at).toLocaleString();
  } catch {
    return String(at);
  }
});

const periodStatus = computed(() => String(selectedPeriod.value?.status || '').toLowerCase());

const statusHelpText = computed(() => {
  const st = periodStatus.value;
  if (st === 'posted' || st === 'finalized') return 'Posted: this period is locked for providers.';
  if (st === 'ran') return 'Ran: totals are calculated. Preview, then post when ready.';
  if (st === 'staged' || st === 'raw_imported') return `${st === 'staged' ? 'Staged' : 'Imported'}: you can continue staging and run payroll.`;
  return 'Draft: start by importing the billing report for this period.';
});

const missingPriorReport = computed(() => {
  if (currentStep.value?.key === 'draft_audit_prior') return !existingImports.value.prior;
  if (currentStep.value?.key === 'draft_audit_two_ago') return !existingImports.value.twoAgo;
  return false;
});
const currentReview = computed(() => reviewStates.value[currentStep.value?.key]);
const stepIsLoading = computed(() => {
  if (Object.keys(importErrors.value).length || missingPriorReport.value) return false;
  const key = currentStep.value?.key;
  if (!payrollRawStepModes[key] && !['batch_catchup','claims','stage','preview','auricwell_services'].includes(key)) return false;
  return !currentReview.value || currentReview.value.loading || currentReview.value.saving;
});
const continueBlocker = computed(() => {
  if (!selectedPeriodId.value) return 'Select a pay period first.';
  const key = currentStep.value?.key;
  const importError = key === 'draft_audit_prior' ? importErrors.value.prior : key === 'draft_audit_two_ago' ? importErrors.value.twoAgo : key === 'upload_reports' ? Object.values(importErrors.value)[0] : null;
  if (importError) return importError;
  if (key === 'upload_reports') return loadingExistingImports.value ? 'Checking uploaded reports…' : !existingImports.value.current ? 'Upload the current payroll report before continuing.' : Object.values(uploadFiles.value).some(Boolean) ? 'Upload or clear the selected files before continuing.' : '';
  if (missingPriorReport.value) return loadingExistingImports.value ? 'Checking catch-up reports…' : '';
  if (payrollRawStepModes[key] || ['batch_catchup', 'claims', 'auricwell_services'].includes(key)) return payrollReviewBlocker(currentReview.value);
  if (key === 'run') return supervisionReadiness.value && !supervisionReadiness.value.ready ? payrollReviewBlocker(supervisionReadiness.value,'Resolve supervision conflicts before calculating payroll.') : canSeeRunResults.value ? '' : 'Run Payroll to calculate this period before continuing.';
  if (key === 'preview') return canSeeRunResults.value ? payrollReviewBlocker(currentReview.value) : 'Run Payroll before opening Preview Post.';
  if (key === 'post') return isPeriodPosted.value ? '' : !postPrerequisitesReady.value ? 'The payroll inputs changed or a review is unfinished. Complete the required reviews before posting.' : 'Post Payroll successfully before finishing.';
  if (key === 'stage') return payrollReviewBlocker(reviewStates.value.stage);
  return '';
});
const canContinue = computed(() => !continueBlocker.value && !runningPayroll.value && !postingPayroll.value && !uploading.value);
const visibleActions = computed(() => (currentStep.value?.actions || []).filter(action => {
  if (action.complete) return false;
  if (action.postPayroll) return !isPeriodPosted.value;
  if (action.runPayroll) return !isPeriodPosted.value;
  if (action.downloadAdp) return canSeeRunResults.value;
  if (action.restage) return isPeriodRan.value;
  return true;
}));
const flowFingerprint = computed(() => JSON.stringify([Number(selectedPeriodId.value), ...['current','prior','twoAgo'].map(slot => { const i = existingImports.value[slot]; return i ? [i.id, i.created_at, i.row_count, i.row_revision] : null; })]));
const reviewCompleted = key => wizardState.value?.flowVersion === 2 && wizardState.value?.flowFingerprint === flowFingerprint.value && wizardState.value?.completed?.[key] === true;
const invalidateFromStep = key => {
  const from = steps.value.findIndex(s => s.key === key);
  const completed = { ...(wizardState.value?.completed || {}) };
  steps.value.forEach((s,i) => { if (i >= Math.max(0,from)) delete completed[s.key]; });
  wizardState.value = { ...(wizardState.value || {}), completed };
};
const onStepReadiness = (key, state) => {
  reviewStates.value = { ...reviewStates.value, [key]: state };
  if (!state.loading && !state.saving && !state.error && Number(state.pendingCount)>0) invalidateFromStep(key);
};
const onAuricwellReadiness = state => {
  if (Number(state.periodId) === Number(selectedPeriodId.value)) onStepReadiness('auricwell_services', state);
};
const onAuricwellChanged = async state => {
  if (Number(state.periodId) !== Number(selectedPeriodId.value)) return;
  invalidateFromStep('auricwell_services');
  await loadPeriodDetails();
  await saveProgress();
};
const firstUnreviewedPrerequisite = computed(() => steps.value.findIndex(s => s.key !== 'compliance' && !['post'].includes(s.key) && !reviewCompleted(s.key)));
const postPrerequisitesReady = computed(() => isPeriodPosted.value || firstUnreviewedPrerequisite.value < 0);
const synchronizeReviewProgress = () => {
  if (isPeriodPosted.value) return;
  if (wizardState.value?.flowVersion === 2 && wizardState.value?.flowFingerprint === flowFingerprint.value) return;
  wizardState.value = { ...(wizardState.value || {}), flowVersion: 2, flowFingerprint: flowFingerprint.value, completed: {} };
  stepIdx.value = 0;
};
const importMutationSequences = new Map();
const onPayrollInputsChanged = async (change) => {
  const key = currentStep.value?.key;
  if(change?.kind!=='draft_review' || change?.saved?.draftChoicesChanged!==false)invalidateFromStep(key);
  if(change?.saved?.period && change?.saved?.import && Number(change.periodId)===Number(rawPanelPeriodId.value)) {
    const saved=change.saved,version=Number(saved.import.mutationSequence || 0),importId=Number(saved.import.id);
    if(version >= (importMutationSequences.get(importId) ?? -1)) {
      importMutationSequences.set(importId,version);
      existingImports.value=Object.fromEntries(Object.entries(existingImports.value).map(([slot,imp])=>[slot,Number(imp?.id)===importId?{...imp,...saved.import}:imp]));
      if(Number(saved.period.id)===Number(selectedPeriodId.value)) {
        selectedPeriod.value={...selectedPeriod.value,...saved.period};
        periods.value=periods.value.map(p=>Number(p.id)===Number(saved.period.id)?{...p,...saved.period}:p);
        if(saved.payrollInvalidated)summaries.value=[];
      }
      rawPanelPeriodStatus.value=saved.period.status;
      wizardState.value={...(wizardState.value || {}),flowFingerprint:flowFingerprint.value};
      void saveProgress();
    }
    return;
  }
  await Promise.all([loadPeriodDetails(), loadExistingImports()]);
  wizardState.value = { ...(wizardState.value || {}), flowFingerprint: flowFingerprint.value };
};
const onRawReadiness = state => {
  if (Number(state.periodId) !== Number(rawPanelPeriodId.value) || state.mode !== rawPanelMode.value) return;
  onStepReadiness(currentStep.value?.key, state);
  // Keep all service-code attention indicators in sync without a separate fetch per tab.
  if (!rawPanelCatchUp.value && state.counts) {
    for (const [key, mode] of Object.entries(payrollRawStepModes)) {
      if (key.startsWith('draft_audit_') || key === currentStep.value?.key) continue;
      reviewStates.value[key] = { ...reviewStates.value[key], pendingCount: state.counts[mode], attentionKnown: !state.loading && !state.error };
    }
  }
};
const focusCurrentBlocker = async () => {
  const key = currentStep.value?.key;
  if (Object.keys(importErrors.value).length) { await loadExistingImports(); activateCurrentStep(); return; }
  if (key === 'post' && !postPrerequisitesReady.value) { await goToStep(firstUnreviewedPrerequisite.value); return; }
  if (showRawPanel.value) rawPanelRef.value?.focusPending?.();
  else if (key === 'batch_catchup') processPanelRef.value?.focusPending?.();
  else if (key === 'claims') claimsPanelRef.value?.focusPending?.();
  else if (key === 'preview' && currentReview.value?.hasRunResults === false) await goToStep(steps.value.findIndex(s => s.key === 'run'));
  else if (key === 'preview') previewPanelRef.value?.focusPending?.();
  else if (key === 'stage') { showTodosPanel.value = true; showStagePanel.value = false; }
  else if (key === 'post' && !isPeriodPosted.value) document.querySelector('.pw-actions-stack .btn-primary')?.focus();
};
const refreshStageReadiness = async () => {
  if (!selectedPeriodId.value) return;
  const id = selectedPeriodId.value;
  onStepReadiness('stage', { loading: true, ready: false });
  try {
    const resp = await api.get(`/payroll/periods/${id}/todos`);
    if (Number(id) !== Number(selectedPeriodId.value)) return;
    const rows = resp.data?.todos || (Array.isArray(resp.data) ? resp.data : []);
    const pending = rows.filter(t => String(t.status || '').toLowerCase() !== 'done');
    onStepReadiness('stage', { loading: false, ready: pending.length === 0, pendingCount: pending.length, blockers: pending.map(t => ({ message: `Complete To-Do: ${t.title || t.label || 'Untitled task'}` })) });
  } catch (e) { onStepReadiness('stage', { loading: false, ready: false, error: e?.response?.data?.error?.message || 'Could not check payroll To-Dos. Refresh before continuing.' }); }
};
const activateCurrentStep = () => {
  if (loading.value || !selectedPeriodId.value) return;
  const key = currentStep.value?.key;
  showRawPanel.value = false; rawPanelCatchUp.value = null;
  showClaimsPanel.value = false; showStagePanel.value = false; showTodosPanel.value = false;
  showProcessPanel.value = false; showPreviewPanel.value = false;
  if (payrollRawStepModes[key]) {
    const slot = key === 'draft_audit_prior' ? 'prior' : key === 'draft_audit_two_ago' ? 'twoAgo' : null;
    const period = slot === 'prior' ? priorPeriod.value : slot === 'twoAgo' ? twoAgoPeriod.value : selectedPeriod.value;
    if (!period?.id || (slot && !existingImports.value[slot])) return;
    rawPanelPeriodId.value = period.id; rawPanelPeriodLabel.value = periodRangeLabel(period);
    rawPanelPeriodStatus.value = period.status || ''; rawPanelCatchUp.value = slot;
    rawPanelMode.value = payrollRawStepModes[key];
    rawPanelImportId.value = existingImports.value[slot || 'current']?.id || null;
    onStepReadiness(key, { loading: true, ready: false }); showRawPanel.value = true;
  } else if (key === 'batch_catchup') { onStepReadiness(key, { loading: true, ready: false }); showProcessPanel.value = true; }
  else if (key === 'claims') { onStepReadiness(key, { loading: true, ready: false }); showClaimsPanel.value = true; }
  else if (key === 'stage') { showStagePanel.value = true; refreshStageReadiness(); }
  else if (key === 'preview' && canSeeRunResults.value) { onStepReadiness(key, { loading: true, ready: false }); showPreviewPanel.value = true; }
};
const onProcessBlocked = async state => {
  actionError.value = true; actionMessage.value = state.message || 'Finish processing the highlighted source sessions before adding them.';
  rawReturnStep.value = 'batch_catchup';
  rawPanelPeriodId.value = state.sourcePeriodId || selectedPeriodId.value;
  const p = periods.value.find(p => Number(p.id) === Number(rawPanelPeriodId.value));
  rawPanelPeriodLabel.value = periodRangeLabel(p); rawPanelPeriodStatus.value = p?.status || '';
  rawPanelImportId.value = null;
  const code = String(state.targetMode || 'H0031').toLowerCase().replace(/^process_/, '');
  rawPanelMode.value = payrollRawStepModes[code] || 'process_h0031';
  rawPanelCatchUp.value = Number(rawPanelPeriodId.value) !== Number(selectedPeriodId.value) ? 'prior' : null;
  showProcessPanel.value = false; showRawPanel.value = true;
  onStepReadiness('batch_catchup', { loading: true, ready: false });
};
const routeServerBlocker = async data => {
  const target = payrollWizardBlocker(data);
  if (!target) return false;
  previewUserId.value = target.userId || null;
  const idx = steps.value.findIndex(s => s.key === target.step);
  if (idx < 0) return false;
  stepIdx.value = idx;
  await nextTick();
  if (target.tool === 'todos') { showStagePanel.value = false; showTodosPanel.value = true; }
  await saveProgress();
  return true;
};

const summary = computed(() => {
  const rows = summaries.value || [];
  const providers = rows.length;
  const hours = rows.reduce((sum, r) => sum + Number(r.total_hours || 0), 0);
  const total = rows.reduce((sum, r) => sum + Number(r.total_amount || 0), 0);
  return {
    providers: providers || '—',
    hours: providers ? hours.toFixed(1) : '—',
    total: providers ? `$${total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'
  };
});

const periodRangeLabel = (p) => {
  if (!p) return '—';
  const a = String(p.period_start || '').slice(0, 10);
  const b = String(p.period_end || '').slice(0, 10);
  return a && b ? `${a} → ${b}` : (a || b || `Period #${p.id}`);
};

const shortRange = (p) => {
  const a = String(p?.period_start || '').slice(0, 10);
  const b = String(p?.period_end || '').slice(0, 10);
  if (!a || !b) return periodRangeLabel(p);
  const fmt = (ymd) => {
    const d = new Date(`${ymd}T00:00:00`);
    if (Number.isNaN(d.getTime())) return ymd;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  return `${fmt(a)} – ${fmt(b)}`;
};

const payDateLabel = (p) => {
  const end = String(p?.period_end || '').slice(0, 10);
  if (!end) return '—';
  const d = new Date(`${end}T00:00:00`);
  if (Number.isNaN(d.getTime())) return end;
  d.setDate(d.getDate() + 7);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
};

/** Format the upload timestamp for an existing import record. */
const importUploadedLabel = (imp) => {
  if (!imp) return '';
  const ts = imp.created_at || imp.uploaded_at || imp.importedAt || '';
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
};

const payrollBasePath = () => {
  if (props.workspaceBase) return props.workspaceBase;
  const slug = String(route.params?.organizationSlug || agencyStore.currentAgency?.slug || '').trim();
  return slug ? `/${slug}/admin/payroll` : '/admin/payroll';
};

const wizardPath = (periodId) => {
  const base = props.wizardBase || `${payrollBasePath()}/wizard`;
  return periodId ? `${base}/${periodId}` : base;
};

const goBackToPayroll = async () => {
  await saveProgress();
  await router.push({ path: payrollBasePath(), query: selectedPeriodId.value ? { periodId: String(selectedPeriodId.value) } : {} });
};

const actionDisabled = (action) => {
  if(action.runPayroll && supervisionReadiness.value && !supervisionReadiness.value.ready)return true;
  if (action?.useTwoAgo) {
    return !(twoAgoPeriod.value?.id || wizardState.value?.twoAgoPeriodId);
  }
  if (action?.usePrior) {
    return !(priorPeriod.value?.id || wizardState.value?.priorPeriodId);
  }
  if (action?.runPayroll) {
    const st = periodStatus.value;
    return runningPayroll.value || postingPayroll.value || restagingPeriod.value || st === 'posted' || st === 'finalized';
  }
  if (action?.restage) {
    return restagingPeriod.value || runningPayroll.value || postingPayroll.value || isPeriodPosted.value || !isPeriodRan.value;
  }
  if (action?.postPayroll) {
    if (!postPrerequisitesReady.value) return true;
    const st = periodStatus.value;
    return postingPayroll.value || runningPayroll.value || st === 'posted' || st === 'finalized';
  }
  if (action?.downloadAdp) return downloadingExport.value || runningPayroll.value || postingPayroll.value;
  return runningPayroll.value || postingPayroll.value;
};

const actionButtonLabel = (action) => {
  if (action?.runPayroll && runningPayroll.value) return 'Running…';
  if (action?.runPayroll && canSeeRunResults.value && !isPeriodPosted.value) return 'Re-run Payroll';
  if (action?.postPayroll && postingPayroll.value) return 'Posting…';
  if (action?.downloadAdp && downloadingExport.value) return 'Downloading…';
  if (action?.restage && restagingPeriod.value) return 'Restaging…';
  return action?.label || 'Continue';
};

const resolveToolPeriod = ({ usePrior = false, useTwoAgo = false, catchUp = null } = {}) => {
  const slot = catchUp || (useTwoAgo ? 'twoAgo' : (usePrior ? 'prior' : null));
  if (slot === 'twoAgo') {
    const twoAgoId = wizardState.value?.twoAgoPeriodId || twoAgoPeriod.value?.id;
    if (twoAgoId) {
      const p = (periods.value || []).find((x) => Number(x.id) === Number(twoAgoId));
      return p || { id: twoAgoId, period_start: '', period_end: '', status: '' };
    }
    return null;
  }
  if (slot === 'prior') {
    const priorId = wizardState.value?.priorPeriodId || priorPeriod.value?.id;
    if (priorId) {
      const p = (periods.value || []).find((x) => Number(x.id) === Number(priorId));
      return p || { id: priorId, period_start: '', period_end: '', status: '' };
    }
    return null;
  }
  return selectedPeriod.value || (periods.value || []).find((x) => Number(x.id) === Number(selectedPeriodId.value)) || null;
};

const openRawInWizard = async ({ mode = 'draft_audit', usePrior = false, useTwoAgo = false, catchUp = null } = {}) => {
  await saveProgress();
  const slot = catchUp || (useTwoAgo ? 'twoAgo' : (usePrior ? 'prior' : null));
  const p = resolveToolPeriod({ usePrior, useTwoAgo, catchUp: slot });
  if (!p?.id) {
    actionError.value = true;
    actionMessage.value = slot === 'twoAgo'
      ? 'No two-ago pay period found. Upload Run 3 in step 1, or pick a period with two contiguous priors.'
      : slot === 'prior'
        ? 'No prior pay period found. Upload reports first or pick a period with a contiguous prior.'
        : 'Select a pay period first.';
    return;
  }
  rawPanelPeriodId.value = p.id;
  rawPanelPeriodLabel.value = periodRangeLabel(p);
  rawPanelPeriodStatus.value = p.status || '';
  rawPanelCatchUp.value = slot;
  // If catch-up and we only have an id, try to load status/label
  if (slot && !p.status) {
    try {
      const resp = await api.get(`/payroll/periods/${p.id}`);
      const full = resp.data?.period;
      if (full) {
        rawPanelPeriodLabel.value = periodRangeLabel(full);
        rawPanelPeriodStatus.value = full.status || '';
      }
    } catch {
      /* ignore */
    }
  }
  rawPanelMode.value = mode || 'draft_audit';
  showClaimsPanel.value = false;
  showStagePanel.value = false;
  showTodosPanel.value = false;
  showProcessPanel.value = false;
  showPreviewPanel.value = false;
  showRawPanel.value = true;
};

const closeRawPanel = () => {
  showRawPanel.value = false;
  rawPanelCatchUp.value = null;
};

const openClaimsInWizard = async () => {
  await saveProgress();
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  showRawPanel.value = false;
  showStagePanel.value = false;
  showTodosPanel.value = false;
  showProcessPanel.value = false;
  showPreviewPanel.value = false;
  showClaimsPanel.value = true;
};

const closeClaimsPanel = () => {
  showClaimsPanel.value = false;
};

const openClaimsOnPayrollPage = async () => {
  await saveProgress();
  showClaimsPanel.value = false;
  await openOnPayroll({ open: 'stage' });
};

const openStageInWizard = async () => {
  await saveProgress();
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  showRawPanel.value = false;
  showClaimsPanel.value = false;
  showTodosPanel.value = false;
  showProcessPanel.value = false;
  showPreviewPanel.value = false;
  showStagePanel.value = true;
};

const closeStagePanel = () => {
  showStagePanel.value = false;
};

const openStageOnPayrollPage = async () => {
  await saveProgress();
  showStagePanel.value = false;
  await openOnPayroll({ open: 'stage' });
};

const openTodosInWizard = async () => {
  await saveProgress();
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  showRawPanel.value = false;
  showClaimsPanel.value = false;
  showStagePanel.value = false;
  showProcessPanel.value = false;
  showPreviewPanel.value = false;
  showTodosPanel.value = true;
};

const closeTodosPanel = () => {
  showTodosPanel.value = false;
};

const openProcessInWizard = async () => {
  await saveProgress();
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  showRawPanel.value = false;
  showClaimsPanel.value = false;
  showStagePanel.value = false;
  showTodosPanel.value = false;
  showPreviewPanel.value = false;
  showProcessPanel.value = true;
};

const closeProcessPanel = () => {
  showProcessPanel.value = false;
};

const openPreviewInWizard = async () => {
  await saveProgress();
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  showRawPanel.value = false;
  showClaimsPanel.value = false;
  showStagePanel.value = false;
  showTodosPanel.value = false;
  showProcessPanel.value = false;
  showPreviewPanel.value = true;
};

const closePreviewPanel = () => {
  showPreviewPanel.value = false;
};

const downloadAdpExportCsv = async () => {
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  downloadingExport.value = true;
  actionError.value = false;
  actionMessage.value = '';
  try {
    const resp = await api.get(`/payroll/periods/${selectedPeriodId.value}/export.csv`, { responseType: 'blob' });
    const blob = new Blob([resp.data], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ps = String(selectedPeriod.value?.period_start || '').slice(0, 10);
    const pe = String(selectedPeriod.value?.period_end || '').slice(0, 10);
    a.download = (ps && pe)
      ? `payroll-adp-export-${ps}-to-${pe}.csv`
      : `payroll-adp-export-period-${selectedPeriodId.value}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    actionMessage.value = 'Payroll reconciliation worksheet downloaded. Confirm ADP earning and accrual code mapping before import.';
  } catch (e) {
    actionError.value = true;
    actionMessage.value = e?.response?.data?.error?.message || e?.message
      || 'Failed to download export. Run Payroll first if this period has no results yet.';
  } finally {
    downloadingExport.value = false;
  }
};

const pendingClaimsConfirmMessage = (data) => {
  const parts = [];
  const t = Number(data?.pendingTime?.count || 0);
  const m = Number(data?.pendingMileage?.count || 0);
  const r = Number(data?.pendingReimbursement?.count || 0);
  if (t) parts.push(`${t} time claim(s)`);
  if (m) parts.push(`${m} mileage`);
  if (r) parts.push(`${r} reimbursement(s)`);
  const list = parts.length ? parts.join(', ') : 'pending submissions';
  return (
    `${data?.error?.message || 'Pending submissions are still awaiting approval.'}\n\n` +
    `Leave ${list} for the next pay period and run anyway?\n\n` +
    'Skipped claims stay submitted and will be available to approve on the next period.'
  );
};

const runPayrollRequest = async (params = {}) => {
  const resp = await api.post(`/payroll/periods/${selectedPeriodId.value}/run`, {}, { params });
  await loadPeriods();
  await loadPeriodDetails();
  const deferred = resp.data?.deferredClaims;
  const left = deferred?.leftBehind || {};
  const leftCount =
    Number(left.time || 0) + Number(left.mileage || 0) + Number(left.reimbursement || 0);
  if (leftCount > 0) {
    actionMessage.value =
      `Payroll ran successfully. ${leftCount} skipped claim(s) were left for the next period — approve them there when ready.`;
  } else {
    actionMessage.value = canSeeRunResults.value
      ? 'Payroll re-ran successfully. Review totals or download the ADP export.'
      : 'Payroll ran successfully. You can download the ADP export or continue to Preview Post.';
  }
  await markStepComplete('run');
};

const restagePeriodInWizard = async () => {
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  if (isPeriodPosted.value) {
    actionError.value = true;
    actionMessage.value = 'This pay period is posted. Unpost first if you need to restage.';
    return;
  }
  if (!isPeriodRan.value) {
    actionError.value = true;
    actionMessage.value = 'Nothing to restage — payroll has not been run yet for this period.';
    return;
  }
  const ok = window.confirm(
    'Restage this pay period?\n\nThis clears Run Payroll results and returns the period to Staged. Imports and staging edits are kept.'
  );
  if (!ok) return;
  restagingPeriod.value = true;
  actionError.value = false;
  actionMessage.value = '';
  try {
    await api.post(`/payroll/periods/${selectedPeriodId.value}/restage`);
    await loadPeriods();
    await loadPeriodDetails();
    actionMessage.value = 'Pay period restaged. Make your changes, then Run Payroll again.';
    const stageIdx = steps.value.findIndex((s) => s.key === 'stage');
    if (stageIdx >= 0) stepIdx.value = stageIdx;
    await saveProgress();
  } catch (e) {
    actionError.value = true;
    actionMessage.value = e?.response?.data?.error?.message || e?.message || 'Failed to restage pay period';
  } finally {
    restagingPeriod.value = false;
  }
};

const runPayrollInWizard = async () => {
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  const st = periodStatus.value;
  if (st === 'posted' || st === 'finalized') {
    actionError.value = true;
    actionMessage.value = 'This pay period is already posted.';
    return;
  }
  runningPayroll.value = true;
  actionError.value = false;
  actionMessage.value = '';
  try {
    await runPayrollRequest(reviewStates.value.claims?.deferred ? { allowPendingClaims: 'true' } : {});
  } catch (e) {
    const data = e?.response?.data || {};
    actionError.value = true;
    actionMessage.value = data?.error?.message || e?.message || 'Failed to run payroll';
    await routeServerBlocker(data);
  } finally {
    runningPayroll.value = false;
  }
};

const postPayrollInWizard = async () => {
  if (!selectedPeriodId.value) {
    actionError.value = true;
    actionMessage.value = 'Select a pay period first.';
    return;
  }
  const st = periodStatus.value;
  if (st === 'posted' || st === 'finalized') return;
  if (!postPrerequisitesReady.value) { await focusCurrentBlocker(); return; }
  if (!canSeeRunResults.value) {
    actionError.value = true;
    actionMessage.value = 'Run Payroll first before posting.';
    return;
  }
  const ok = window.confirm(
    'Post payroll for this period?\n\nProviders will be able to see results, and the period will lock as posted.'
  );
  if (!ok) return;
  postingPayroll.value = true;
  actionError.value = false;
  actionMessage.value = '';
  try {
    const resp = await api.post(`/payroll/periods/${selectedPeriodId.value}/post`);
    reportEmailDelivery.value = resp.data?.reportEmail || null;
    await loadPeriods();
    await loadPeriodDetails();
    const accrual = resp?.data?.ptoAccrual;
    if (accrual && accrual.ok === false) {
      actionError.value = true;
      actionMessage.value = `Payroll posted, but PTO accrual failed: ${accrual.error || 'unknown error'}.`;
    } else if (Array.isArray(accrual?.warnings) && accrual.warnings.length) {
      actionMessage.value = `Payroll posted. PTO accrual had ${accrual.warnings.length} warning(s); accrued ${accrual.accruedUsers ?? 0} user(s).`;
    } else {
      actionMessage.value = `Payroll posted successfully.${accrual?.accruedUsers != null ? ` PTO accrued for ${accrual.accruedUsers} user(s).` : ''}`;
    }
    await markStepComplete('post');
  } catch (e) {
    actionError.value = true;
    actionMessage.value = e?.response?.data?.error?.message || e?.message || 'Failed to post payroll';
    await routeServerBlocker(e?.response?.data || {});
  } finally {
    postingPayroll.value = false;
  }
};

const onStageChanged = async () => { await loadPeriodDetails(); await refreshStageReadiness(); };

const onProcessChangesApplied = async () => {
  actionError.value = false;
  actionMessage.value = 'Late notes added to the current payroll. Added rows are marked in the comparison.';
  await loadPeriodDetails();
};

const openRawOnPayrollPage = async () => {
  const periodId = rawPanelPeriodId.value || selectedPeriodId.value;
  await saveProgress();
  const query = {
    periodId: String(periodId),
    wizardOpen: 'raw',
    rawMode: rawPanelMode.value || 'draft_audit',
    wizardReturn: '1',
    wizardStep: currentStep.value?.key || ''
  };
  showRawPanel.value = false;
  rawPanelCatchUp.value = null;
  await router.push({ path: payrollBasePath(), query });
};

const openOnPayroll = async ({ open, mode = null, usePrior = false, useTwoAgo = false } = {}) => {
  await saveProgress();
  const query = {
    periodId: String(selectedPeriodId.value),
    wizardOpen: open
  };
  if (mode) query.rawMode = mode;
  if (useTwoAgo) {
    const twoAgoId = wizardState.value?.twoAgoPeriodId || twoAgoPeriod.value?.id;
    if (twoAgoId) query.periodId = String(twoAgoId);
  } else if (usePrior) {
    const priorId = wizardState.value?.priorPeriodId || priorPeriod.value?.id;
    if (priorId) query.periodId = String(priorId);
  }
  query.wizardReturn = '1';
  query.wizardStep = currentStep.value?.key || '';
  await router.push({ path: payrollBasePath(), query });
};

const markStepComplete = async (key) => {
  const completed = {
    ...(wizardState.value?.flowVersion === 2 && wizardState.value?.flowFingerprint === flowFingerprint.value ? wizardState.value.completed || {} : {}),
    [key]: true
  };
  wizardState.value = { ...(wizardState.value || {}), completed };
  await saveProgress();
};

const markCompleteAndNext = async () => {
  await markStepComplete(currentStep.value?.key);
  await goNext();
};

const runStepAction = async (action) => {
  actionMessage.value = '';
  actionError.value = false;
  try {
    if (action.complete) {
      await markCompleteAndNext();
      return;
    }
    // Raw Import / Draft Audit / H-code tools stay in the wizard (shared APIs with Payroll page)
    if (action.open === 'raw') {
      await openRawInWizard({
        mode: action.mode || 'draft_audit',
        usePrior: !!action.usePrior,
        useTwoAgo: !!action.useTwoAgo
      });
      return;
    }
    if (action.open === 'claims') {
      await openClaimsInWizard();
      return;
    }
    if (action.open === 'stage_inline') {
      await openStageInWizard();
      return;
    }
    if (action.open === 'todos_inline' || action.open === 'todos') {
      await openTodosInWizard();
      return;
    }
    if (action.open === 'process_inline' || action.open === 'process') {
      await openProcessInWizard();
      return;
    }
    if (action.open === 'preview_inline' || action.open === 'preview') {
      await openPreviewInWizard();
      return;
    }
    if (action.downloadAdp) {
      await downloadAdpExportCsv();
      return;
    }
    if (action.runPayroll) {
      await runPayrollInWizard();
      return;
    }
    if (action.restage) {
      await restagePeriodInWizard();
      return;
    }
    if (action.postPayroll) {
      await postPayrollInWizard();
      return;
    }
    if (action.open) {
      await openOnPayroll(action);
      return;
    }
  } catch (e) {
    actionError.value = true;
    actionMessage.value = e?.response?.data?.error?.message || e?.message || 'Action failed';
  }
};

const saveProgress = async () => {
  if (!selectedPeriodId.value) return;
  const version = ++saveRequestVersion;
  const id = selectedPeriodId.value;
  const sameInputs = wizardState.value?.flowVersion === 2 && wizardState.value?.flowFingerprint === flowFingerprint.value;
  const state = {
    ...(wizardState.value || {}), flowVersion: 2, flowFingerprint: flowFingerprint.value,
    completed: sameInputs ? wizardState.value?.completed || {} : {},
    stepIdx: stepIdx.value, stepKey: currentStep.value?.key || null,
    priorPeriodId: priorPeriod.value?.id || null, twoAgoPeriodId: twoAgoPeriod.value?.id || null,
    complianceExclusions: complianceExclusions.value || {}, updatedAt: new Date().toISOString()
  };
  saving.value = true;
  const request = progressQueue.catch(() => {}).then(() => api.put(`/payroll/periods/${id}/wizard-progress`, { state }));
  progressQueue = request;
  try {
    const resp = await request;
    if (version === saveRequestVersion && Number(id) === Number(selectedPeriodId.value)) wizardState.value = { ...state, updatedAt: resp.data?.state?.updatedAt || state.updatedAt };
  } catch (e) { console.warn('Failed to save wizard progress', e); }
  finally { if (version === saveRequestVersion) saving.value = false; }
};

const onComplianceExclusions = (next) => {
  complianceExclusions.value = next && typeof next === 'object' ? next : {};
  saveProgress();
};

const onComplianceUnlocked = (val) => {
  complianceUnlocked.value = !!val;
};

const refreshComplianceUnlock = async () => {
  if (!selectedPeriodId.value) {
    complianceUnlocked.value = false;
    return;
  }
  try {
    const resp = await api.post(`/payroll/periods/${selectedPeriodId.value}/compliance-unlock-check`);
    complianceUnlocked.value = !!resp.data?.unlocked;
  } catch {
    complianceUnlocked.value = false;
  }
};

/** Furthest step that makes sense given period status / run results (avoids stuck "Post" with empty payroll). */
const maxReasonableStepIdx = () => {
  const st = String(selectedPeriod.value?.status || '').toLowerCase();
  const hasRunResults = (summaries.value || []).length > 0 || ['ran', 'posted', 'finalized'].includes(st);
  const runIdx = steps.value.findIndex((s) => s.key === 'run');
  if (hasRunResults) return steps.value.length - 1;
  // Draft / untouched — stale "step 14" progress should not win over a real fresh start.
  if (!st || st === 'draft') return 0;
  // Imported/staged but not run — allow through Review/Adjustments up to Run, not Preview/Post.
  return runIdx >= 0 ? runIdx : 0;
};

const clampStepToPeriodReality = () => {
  const maxIdx = maxReasonableStepIdx();
  if (stepIdx.value > maxIdx) {
    stepIdx.value = maxIdx;
    return true;
  }
  return false;
};

const readWizardReturnStep = () => {
  // Query param always wins (explicit deep-link for this navigation)
  const fromQuery = String(route.query.wizardStep || '').trim();
  if (fromQuery) return fromQuery;
  try {
    const raw = sessionStorage.getItem('payroll:wizardReturnStep');
    if (!raw) return '';
    sessionStorage.removeItem('payroll:wizardReturnStep');
    // New format: { step, agencyId, periodId }
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw);
      const step = String(parsed?.step || '').trim();
      const aid = Number(parsed?.agencyId || 0) || null;
      const pid = Number(parsed?.periodId || 0) || null;
      if (aid && agencyId.value && aid !== Number(agencyId.value)) return '';
      if (pid && selectedPeriodId.value && pid !== Number(selectedPeriodId.value)) return '';
      return step;
    }
    // Legacy plain string — ignore (was cross-org unsafe)
    return '';
  } catch {
    return '';
  }
};

const loadProgress = async () => {
  const version = ++progressRequestVersion;
  const id = selectedPeriodId.value;
  if (!selectedPeriodId.value) {
    stepIdx.value = 0;
    wizardState.value = null;
    return;
  }
  try {
    const resp = await api.get(`/payroll/periods/${id}/wizard-progress`);
    if (version !== progressRequestVersion || Number(id) !== Number(selectedPeriodId.value)) return;
    const state = resp.data?.state || null;
    wizardState.value = state && typeof state === 'object' ? state : null;
    if (wizardState.value?.flowVersion !== 2) wizardState.value = { ...(wizardState.value || {}), completed: {} };
    complianceExclusions.value =
      wizardState.value?.complianceExclusions && typeof wizardState.value.complianceExclusions === 'object'
        ? wizardState.value.complianceExclusions
        : {};
    let idx = Number(wizardState.value?.stepIdx || 0);
    let key = String(wizardState.value?.stepKey || '').trim();
    // Migrate old step keys from previous wizard versions
    if (key === 'select_period' || key === 'upload_prior_run1' || key === 'upload_current') {
      key = 'upload_reports';
    }
    if (key === 'compliance' && !complianceUnlocked.value) {
      key = 'stage';
    }
    if (key) {
      const byKey = steps.value.findIndex((s) => s.key === key);
      if (byKey >= 0) idx = byKey;
    }
    const returnStep = readWizardReturnStep();
    if (returnStep) {
      const byReturn = steps.value.findIndex((s) => s.key === returnStep);
      if (byReturn >= 0) idx = byReturn;
    }
    stepIdx.value = Number.isFinite(idx) && idx >= 0 ? Math.min(idx, steps.value.length - 1) : 0;
    clampStepToPeriodReality();
  } catch (e) {
    if (version !== progressRequestVersion || Number(id) !== Number(selectedPeriodId.value)) return;
    wizardState.value = null;
    complianceExclusions.value = {};
    stepIdx.value = 0;
  }
};

const restartWizard = async () => {
  if (!selectedPeriodId.value) return;
  const ok = window.confirm(
    'Start this pay period over from Upload Reports?\n\nSaved wizard step progress will be cleared. Imported files and payroll data are not deleted.'
  );
  if (!ok) return;
  showRawPanel.value = false;
  rawPanelCatchUp.value = null;
  showClaimsPanel.value = false;
  showStagePanel.value = false;
  showTodosPanel.value = false;
  showProcessPanel.value = false;
  showPreviewPanel.value = false;
  stepIdx.value = 0;
  wizardState.value = {
    stepIdx: 0,
    stepKey: 'upload_reports',
    priorPeriodId: priorPeriod.value?.id || null,
    twoAgoPeriodId: twoAgoPeriod.value?.id || null,
    completed: {},
    updatedAt: new Date().toISOString()
  };
  actionMessage.value = 'Wizard restarted at Upload Reports.';
  actionError.value = false;
  await saveProgress();
};

const loadPeriodDetails = async () => {
  const version = ++detailsRequestVersion;
  const id = selectedPeriodId.value;
  const contextAgency = agencyId.value;
  if (!selectedPeriodId.value) {
    selectedPeriod.value = null;
    summaries.value = [];
    return;
  }
  try {
    const resp = await api.get(`/payroll/periods/${id}`, {params:{view:'wizard'},skipGlobalLoading:true});
    if (version !== detailsRequestVersion || Number(id) !== Number(selectedPeriodId.value) || Number(contextAgency) !== Number(agencyId.value)) return;
    selectedPeriod.value = resp.data?.period || periods.value.find((p) => p.id === selectedPeriodId.value) || null;
    summaries.value = resp.data?.summaries || [];
  } catch {
    if (version !== detailsRequestVersion || Number(id) !== Number(selectedPeriodId.value)) return;
    selectedPeriod.value = periods.value.find((p) => Number(p.id) === Number(selectedPeriodId.value)) || null;
    summaries.value = [];
  }
};

const loadPeriods = async () => {
  const version = ++periodsRequestVersion;
  const id = agencyId.value;
  if (!id) return;
  try {
    await api.post('/payroll/periods/ensure-future', { months: 6, pastPeriods: 2 }, { params: { agencyId: id } });
    const resp = await api.get('/payroll/periods', { params: { agencyId: id, alignedOnly: 'false' } });
    if (version !== periodsRequestVersion || Number(id) !== Number(agencyId.value)) return;
    periods.value = resp.data || [];
  } catch (e) {
    if (version !== periodsRequestVersion || Number(id) !== Number(agencyId.value)) return;
    pageError.value = e?.response?.data?.error?.message || e?.message || 'Failed to load pay periods';
    periods.value = [];
  }
};

const onPeriodChange = async () => {
  const id = selectedPeriodId.value;
  stepIdx.value = 0;
  uploadFiles.value = { current: null, prior: null, twoAgo: null };
  uploadResults.value = { current: '', prior: '', twoAgo: '' };
  uploadError.value = '';
  uploadResetKey.value += 1;
  existingImports.value = { current: null, prior: null, twoAgo: null };
  await loadPeriodDetails();
  await refreshComplianceUnlock();
  await loadProgress();
  await loadExistingImports();
  if (Number(id) !== Number(selectedPeriodId.value)) return;
  synchronizeReviewProgress();
  reviewStates.value = {}; reportEmailDelivery.value = null;
  activateCurrentStep();
  // Keep prior ids in sync for deep-links even before upload
  wizardState.value = {
    ...(wizardState.value || {}),
    priorPeriodId: priorPeriod.value?.id || null,
    twoAgoPeriodId: twoAgoPeriod.value?.id || null
  };
  await saveProgress();
  const path = wizardPath(selectedPeriodId.value);
  if (route.path !== path) {
    await router.replace({ path, query: {} });
  }
};

const goNext = async () => {
  if (transitioning.value || saving.value) return;
  if (!canContinue.value) { await focusCurrentBlocker(); return; }
  if (rawReturnStep.value) {
    rawReturnStep.value = null; activateCurrentStep(); return;
  }
  if (stepIdx.value >= steps.value.length - 1) { await goBackToPayroll(); return; }
  await goToStep(stepIdx.value + 1);
};
const goBack = async () => {
  if (rawReturnStep.value) { rawReturnStep.value = null; activateCurrentStep(); return; }
  if (stepIdx.value > 0) await goToStep(stepIdx.value - 1);
};

const isPeriodClosed = (p) => {
  const st = String(p?.status || '').toLowerCase();
  return st === 'posted' || st === 'finalized';
};

/** Prefer an open (unposted) period so finishing NLU / an old ITSCO cycle doesn't reopen on Post. */
const pickBootstrapPeriodId = (fromRoute, fromStorage) => {
  const list = periodsForSelect.value.length ? periodsForSelect.value : periods.value;
  const byId = (id) => (list || []).find((p) => Number(p.id) === Number(id)) || null;
  if (fromRoute && (periods.value || []).some(p => Number(p.id) === Number(fromRoute))) return fromRoute;
  const stored = fromStorage ? byId(fromStorage) : null;
  if (stored && !isPeriodClosed(stored)) return Number(stored.id);
  const open = (list || []).find((p) => !isPeriodClosed(p));
  if (open) return Number(open.id);
  if (stored) return Number(stored.id);
  return list?.[0]?.id ?? null;
};

const bootstrap = async () => {
  const version = ++bootstrapVersion;
  loading.value = true;
  pageError.value = '';
  try {
    await loadPeriods();
    if (version !== bootstrapVersion) return;
    const fromRoute = Number(route.params.periodId || route.query.periodId || 0) || null;
    const fromStorage = (() => {
      try {
        if (!agencyId.value) return null;
        const raw = localStorage.getItem(`payroll:lastPeriodId:${agencyId.value}`);
        return Number(raw || 0) || null;
      } catch {
        return null;
      }
    })();
    selectedPeriodId.value = pickBootstrapPeriodId(fromRoute, fromStorage);
    if (selectedPeriodId.value) {
      await loadPeriodDetails();
      await refreshComplianceUnlock();
      await loadProgress();
      if (version !== bootstrapVersion) return;
      if (isPeriodClosed(selectedPeriod.value) && stepIdx.value > 0) {
        stepIdx.value = steps.value.findIndex(s => s.key === 'post');
      }
      await loadExistingImports();
      if (version !== bootstrapVersion) return;
      synchronizeReviewProgress();
      await saveProgress();
      try {
        localStorage.setItem(`payroll:lastPeriodId:${agencyId.value}`, String(selectedPeriodId.value));
      } catch {
        // ignore
      }
      // Keep URL period in sync when we switched away from a closed stored period
      const path = wizardPath(selectedPeriodId.value);
      if (!fromRoute && route.path !== path) {
        try {
          await router.replace({ path, query: {} });
        } catch {
          // ignore
        }
      }
    }
  } finally {
    if (version === bootstrapVersion) loading.value = false;
  }
};

watch([() => loading.value, () => currentStep.value?.key, () => selectedPeriodId.value, () => existingImports.value.current?.id, () => existingImports.value.prior?.id, () => existingImports.value.twoAgo?.id], activateCurrentStep);

watch(agencyId, async (id, prev) => {
  if (id && id !== prev) await bootstrap();
});

onMounted(bootstrap);
</script>

<style scoped>
.pw-stage-tools { display:flex; gap:8px; margin-bottom:12px; }
.pw-inline-panel--guided { border:0; padding:0; background:transparent; box-shadow:none; }
.pw-inline-panel--guided :deep(.psp) { border:0; box-shadow:none; }
.pw-blocker { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:18px; padding:12px 14px; border-left:4px solid #bd7612; background:#fff8e9; border-radius:8px; }
.pw-posted { padding:14px; background:#e8f5e9; border:1px solid #c8e6c9; border-radius:8px; font-weight:700; }
.pw-count { min-width:22px; border-radius:12px; background:#a64b08; color:#fff; padding:2px 6px; font-size:12px; }
.pw-substep.attention { border-color:#bf7c18; box-shadow:0 0 0 2px #fce9b8; animation:payroll-attention 2s ease-in-out 3; }
@keyframes payroll-attention { 50% { box-shadow:0 0 0 4px #fce9b8; } }
@media(prefers-reduced-motion:reduce) { .pw-substep.attention { animation:none; } }

.pw-page {
  --pw-forest: #1E3A34;
  --pw-forest-hover: #16302b;
  --pw-mint: #E8F5E9;
  --pw-mint-border: #C8E6C9;
  --pw-radius: 12px;
  --pw-shadow: 0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04);
  max-width: none;
  width: 100%;
  margin: 0;
  padding: 8px 20px 40px;
  background: transparent;
  box-sizing: border-box;
}

.pw-header {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 18px;
  flex-wrap: wrap;
}
.pw-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--pw-forest);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  padding: 0;
  margin-bottom: 8px;
}
.pw-header h1 {
  margin: 0;
  font-size: 1.85rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--text-primary, #1D2633);
}
.pw-subtitle {
  margin: 6px 0 0;
  color: var(--text-secondary);
  font-size: 0.95rem;
}
.pw-header-right {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.pw-org-chip,
.pw-resume-chip,
.pw-restart-chip {
  background: #fff;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  padding: 8px 14px;
  box-shadow: var(--pw-shadow);
}
.pw-org-chip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 120px;
}
.pw-org-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.pw-resume-chip {
  background: var(--pw-mint);
  border-color: var(--pw-mint-border);
  color: var(--pw-forest);
  font-weight: 700;
  font-size: 13px;
  cursor: default;
}
.pw-restart-chip {
  background: #fff;
  border-color: var(--border, #e2e8f0);
  color: var(--text-primary, #1d2633);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
}
.pw-restart-chip:hover:not(:disabled) {
  border-color: var(--pw-forest);
  color: var(--pw-forest);
}
.pw-restart-chip:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.card {
  background: #fff;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: var(--pw-radius);
  box-shadow: var(--pw-shadow);
  padding: 18px 20px;
  margin-bottom: 14px;
}

.pw-nav {
  margin-bottom: 14px;
  padding: 14px 18px 12px;
}
.pw-phases {
  display: grid;
  grid-template-columns: repeat(var(--pw-phase-count, 5), minmax(0, 1fr));
  gap: 8px;
  align-items: stretch;
}
.pw-phase {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  position: relative;
  opacity: 0.55;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 12px;
  padding: 10px 12px;
  cursor: pointer;
  text-align: left;
  color: inherit;
  transition: opacity 0.15s, background 0.15s, border-color 0.15s;
}
.pw-phase:hover {
  opacity: 0.9;
  background: #f8fafc;
}
.pw-phase.active,
.pw-phase.done {
  opacity: 1;
}
.pw-phase.active {
  background: rgba(30, 58, 52, 0.06);
  border-color: var(--pw-mint-border, #b7d4c4);
}
.pw-phase-icon {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #f1f5f9;
  color: #64748b;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
}
.pw-phase.active .pw-phase-icon {
  background: var(--pw-forest);
  color: #fff;
  box-shadow: 0 0 0 4px rgba(30, 58, 52, 0.12);
}
.pw-phase.done .pw-phase-icon {
  background: var(--pw-mint);
  color: var(--pw-forest);
  border: 1px solid var(--pw-mint-border);
}
.pw-phase-text {
  min-width: 0;
  flex: 1 1 auto;
}
.pw-phase-title {
  font-size: 13px;
  font-weight: 750;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pw-phase-sub {
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pw-phase.active .pw-phase-sub {
  color: var(--pw-forest);
  font-weight: 600;
}

.pw-substeps {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border, #e2e8f0);
}
.pw-substeps-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pw-forest);
  margin-bottom: 8px;
}
.pw-substeps-rail {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pw-substep {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid var(--border, #e2e8f0);
  background: #fff;
  color: var(--text-secondary, #64748b);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.pw-substep:hover {
  border-color: var(--pw-mint-border, #b7d4c4);
  color: var(--pw-forest);
}
.pw-substep.active {
  background: var(--pw-forest);
  border-color: var(--pw-forest);
  color: #fff;
}
.pw-substep.done {
  background: var(--pw-mint, #e8f5ee);
  border-color: var(--pw-mint-border, #b7d4c4);
  color: var(--pw-forest);
}
.pw-substep-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.08);
  font-size: 10px;
  font-weight: 800;
}
.pw-substep.active .pw-substep-num {
  background: rgba(255, 255, 255, 0.22);
}
.pw-substep-title {
  white-space: nowrap;
}

.pw-step-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--pw-forest);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-bottom: 6px;
}
.pw-step-label-phase {
  font-weight: 600;
  color: var(--text-secondary, #64748b);
  text-transform: none;
  letter-spacing: 0;
}
.pw-step-title {
  margin: 0 0 6px;
  font-size: 1.45rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}
.pw-step-desc {
  margin: 0 0 18px;
  color: var(--text-secondary);
  font-size: 0.95rem;
  max-width: min(960px, 100%);
}

.pw-step-grid {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  gap: 20px;
  margin-bottom: 18px;
}
.pw-step-grid--wide {
  grid-template-columns: 1.7fr 0.9fr;
}
.pw-step-grid--full {
  grid-template-columns: 1fr;
}

.pw-upload-layout {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.pw-upload-card {
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  padding: 14px 16px;
  background: #f8faf9;
}
.pw-upload-card-head {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}
.pw-step-num {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--pw-forest);
  color: #fff;
  font-weight: 800;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.pw-upload-card-title {
  font-weight: 750;
  font-size: 14px;
}
.pw-upload-slots {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 12px;
}
.pw-file-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.pw-ok {
  color: var(--success, #2F8F83);
  margin-top: 4px;
}

/* Existing import status banner (shown when a file is already on the server) */
.pw-existing-import {
  display: flex;
  align-items: center;
  gap: 10px;
  background: #f0faf5;
  border: 1px solid #b2dfce;
  border-radius: 8px;
  padding: 8px 12px;
  color: #1E3A34;
}
.pw-existing-import > svg {
  flex-shrink: 0;
  color: #2F8F83;
}
.pw-existing-import-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pw-existing-import-name {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pw-existing-import-meta {
  font-size: 11px;
  color: #4a7c6a;
}
.pw-existing-import-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.btn-xs {
  font-size: 11px;
  padding: 3px 10px;
  border-radius: 5px;
  cursor: pointer;
}
.pw-replace-btn {
  flex-shrink: 0;
  cursor: pointer;
  margin: 0;
}
.pw-replace-btn.disabled {
  opacity: 0.5;
  pointer-events: none;
}

.field label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
.field select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  background: #fff;
  font: inherit;
}

.pw-selection-card {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin-top: 14px;
  padding: 14px;
  border-radius: 12px;
  border: 1.5px solid var(--pw-forest);
  background: var(--pw-mint);
}
.pw-selection-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: #fff;
  color: var(--pw-forest);
  display: flex;
  align-items: center;
  justify-content: center;
}
.pw-selection-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--pw-forest);
}
.pw-selection-value {
  font-weight: 750;
  margin-top: 2px;
}
.pw-selection-meta {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 4px;
}

.pw-status-box {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--pw-mint);
  border: 1px solid var(--pw-mint-border);
  font-size: 13px;
  color: var(--text-primary);
}
.pw-status-box svg {
  color: var(--pw-forest);
  flex: 0 0 auto;
  margin-top: 2px;
}

.pw-checklist {
  margin: 0 0 14px;
  padding-left: 18px;
  color: var(--text-primary);
  font-size: 14px;
  line-height: 1.55;
}
.pw-actions-stack {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.pw-action-msg {
  margin-top: 10px;
  font-size: 13px;
  color: var(--success, #2F8F83);
}
.pw-action-msg.error {
  color: var(--danger, #CC3D3D);
}

.pw-timeline h3 {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 750;
}
.pw-timeline-item {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 14px;
  font-size: 13px;
}
.pw-timeline-dot {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--pw-forest);
  flex: 0 0 auto;
  margin-top: 2px;
  position: relative;
}
.pw-timeline-dot.empty {
  background: #fff;
  border: 2px solid var(--border, #cbd5e1);
}
.pw-timeline-item .muted {
  color: var(--text-secondary);
  font-size: 12px;
  margin-top: 2px;
}
.pw-timeline-imported {
  font-size: 11px;
  color: #2F8F83;
  font-weight: 600;
  margin-top: 2px;
}

.pw-tip {
  display: flex;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #f8faf9;
  border: 1px solid var(--border, #e2e8f0);
  margin-top: 8px;
}
.pw-tip-icon {
  color: var(--pw-forest);
  flex: 0 0 auto;
}
.pw-tip strong {
  display: block;
  font-size: 13px;
  margin-bottom: 4px;
}
.pw-tip p {
  margin: 0;
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.45;
}
.pw-progress-note {
  margin-top: 12px;
  font-size: 13px;
}
.pw-progress-note strong {
  display: block;
  margin-bottom: 4px;
}

.pw-footer-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--border, #e2e8f0);
  flex-wrap: wrap;
}
.pw-footer-right {
  display: flex;
  gap: 8px;
  align-items: center;
}
.pw-continue {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--pw-forest) !important;
  border-color: var(--pw-forest) !important;
  color: #fff !important;
  padding: 10px 16px !important;
  font-weight: 700 !important;
}
.pw-continue:hover:not(:disabled) {
  background: var(--pw-forest-hover) !important;
}

.btn {
  padding: 8px 12px;
  font-size: 13px;
  border-radius: 8px;
  cursor: pointer;
  border: 1px solid var(--border, #e2e8f0);
  background: #fff;
  color: var(--text-primary);
}
.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.btn-primary {
  background: var(--pw-forest);
  border-color: var(--pw-forest);
  color: #fff;
}
.btn-secondary:hover:not(:disabled) {
  background: var(--pw-mint);
  border-color: var(--pw-mint-border);
}

.pw-summary h3 {
  margin: 0 0 14px;
  font-size: 1rem;
  font-weight: 750;
}
.pw-summary-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}
.pw-summary-item {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 4px 8px;
  border-right: 1px solid var(--border, #e2e8f0);
}
.pw-summary-item:last-child {
  border-right: none;
}
.pw-summary-icon {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--pw-mint);
  color: var(--pw-forest);
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
}
.pw-summary-icon--alert {
  background: #FCE8E6;
  color: #C62828;
}
.pw-summary-label {
  font-size: 12px;
  color: var(--text-secondary);
}
.pw-summary-value {
  font-size: 1.15rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.pw-error {
  background: #fee;
  border: 1px solid #fcc;
  padding: 10px 12px;
  border-radius: 10px;
  margin-bottom: 12px;
}
.pw-loading {
  color: var(--text-secondary);
  padding: 24px 0;
}

@media (max-width: 900px) {
  .pw-phases {
    grid-template-columns: 1fr;
  }
  .pw-step-grid,
  .pw-step-grid--wide {
    grid-template-columns: 1fr;
  }
  .pw-summary-grid {
    grid-template-columns: 1fr 1fr;
  }
  .pw-summary-item {
    border-right: none;
    border-bottom: 1px solid var(--border, #e2e8f0);
    padding-bottom: 10px;
  }
}
@media (max-width: 640px) {
  .pw-summary-grid {
    grid-template-columns: 1fr;
  }
  .pw-phase-sub {
    display: none;
  }
}

/* In-wizard Raw Import — inline expansion inside the step */
.pw-inline-panel {
  margin-top: 16px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  overflow: hidden;
  background: #fff;
}
.pw-catchup-switch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 18px;
  border-bottom: 1px solid var(--border, #e2e8f0);
  background: #f8fafc;
}
.pw-catchup-switch-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary, #64748b);
  text-transform: uppercase;
  letter-spacing: 0.03em;
  margin-right: 4px;
}
.pw-inline-panel :deep(.rip-panel) {
  padding: 16px 18px;
  max-height: 540px;
  overflow-y: auto;
}
.pw-inline-panel :deep(.pcp) {
  padding: 16px 18px;
}
.pw-inline-panel :deep(.pcp-table-wrap) {
  max-height: none;
}
.pw-inline-panel-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 18px 12px;
  border-top: 1px solid var(--border, #e2e8f0);
  background: #f8fafc;
}
</style>
