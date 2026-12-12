<template>
  <div v-if="open" :class="inPage ? 'na-plan-embedded' : 'na-modal-backdrop'">
    <div :class="inPage ? 'na-plan-paper' : 'na-modal na-modal--wide'" :role="inPage ? 'region' : 'dialog'" :aria-labelledby="planHeadingId">
      <header class="na-modal-head">
        <div>
          <component :is="fullPage ? 'h1' : 'h3'" :id="planHeadingId">
            {{ guidedImportReview ? 'Bring Up to Date: Treatment plan' : intakeDate ? 'Initial treatment plan' : (props.mode === 'generated' ? 'Review generated treatment plan' : (isUpdaterMode ? 'Update treatment plan' : (isDraftEditor ? 'Edit treatment plan draft' : 'Review imported treatment plan'))) }}
          </component>
          <p v-if="clientLabel || intakeDate" class="na-plan-client">
            <strong v-if="clientLabel">{{ clientLabel }}</strong>
            <span v-if="intakeDate">Intake date {{ intakeDate }}</span>
          </p>
        </div>
        <div class="na-plan-navigation">
          <a v-if="signedIntakeHref" :href="signedIntakeHref" target="_blank" rel="noopener" class="na-btn-outline">View signed intake (new tab)</a>
          <button v-if="returnToChart" type="button" class="na-btn-outline" :disabled="saving" @click="exitEditor('return-to-chart')">Back to client chart</button>
          <button type="button" class="na-link-btn" :disabled="saving" @click="exitEditor('close')">{{ guidedImportReview ? 'Leave review' : inPage ? (intakeDate ? 'Back to My Work' : 'Back') : 'Close' }}</button>
        </div>
      </header>

      <TreatmentPlanPathwaySelect v-if="model" v-model="model.planAidId" :client-id="clientId" :agency-id="agencyId" :credential-tier="credentialTier" :source-tool-id="initialPlan?.source_tool_id || initialPlan?.sourceToolId" :disabled="saving || !!activeSuggestion" />
      <aside v-if="guidedImportReview || guidedPlanReview" class="na-guided-review" aria-label="Bring Up to Date treatment plan steps">
        <div v-if="guidedPlanReview">
          <strong>Update and sign the imported treatment plan</strong>
          <p>Edit the plan as needed. Set a 1–10 baseline and target for the first objective of every goal, then accept each goal and objective. Review frequency and discharge before signing.</p>
          <button v-if="model" type="button" class="na-btn-primary" @click="goToNextPlanStep">{{ finalizationIssues.length ? 'Go to next required step' : 'Go to signature' }}</button>
        </div>
        <div v-else>
          <strong>{{ !model || guidedItem ? 'Step 1 of 2 · Review each goal and objective' : 'Step 2 of 2 · Check plan details and sign' }}</strong>
          <p v-if="guidedItem" aria-live="polite">{{ guidedItems.length - guidedRemaining }} of {{ guidedItems.length }} reviewed. Confirm the imported wording or update it for current care.</p>
          <p v-else-if="model">Check the dates, diagnoses, frequency, and discharge criteria. Signing returns you to the session note.</p>
        </div>
        <a v-if="renewalPolicy?.importReviewVideoUrl" :href="renewalPolicy.importReviewVideoUrl" target="_blank" rel="noopener noreferrer" class="na-btn-outline" @click="playReviewVideo">Watch the treatment plan walkthrough</a>
      </aside>
      <nav v-if="inPage && model && !guidedItem" class="na-plan-sections-nav" aria-label="Treatment plan sections">
        <button v-for="section in planSections" :key="section.key" type="button" @click="jumpToSection(section.key)">
          {{ section.label }}
          <span v-if="section.key === 'goals'">({{ model.goals.filter(hasGoalContent).length }})</span>
          <span v-if="issuesBySection[section.key]?.length" class="na-plan-section-count">{{ issuesBySection[section.key].length }} to complete</span>
        </button>
      </nav>
      <details v-if="!guidedImportReview && !manualOnly && (isUpdaterMode || !isDraftEditor)" class="na-plan-assist" :open="!model">
        <summary>{{ isUpdaterMode ? 'Suggest revisions with Narriva' : 'Import an existing plan' }}</summary>
        <template v-if="isUpdaterMode">
          <label class="na-label">Changes to consider
            <textarea v-model="providerNarrative" class="na-textarea" rows="3" placeholder="Describe changes to the goals, objectives, or care plan." />
          </label>
          <label class="na-label">Replacement source text (optional)
            <textarea v-model="pasteText" class="na-textarea" rows="3" placeholder="Paste the current plan if you need to revise another version." />
          </label>
          <div class="na-modal-actions na-modal-actions--start">
            <button type="button" class="na-btn-primary" :disabled="proposingUpdate || !model" @click="runUpdaterPropose">
              {{ proposingUpdate ? 'Reviewing sessions and ratings…' : 'Suggest revisions from sessions and ratings' }}
            </button>
          </div>
        </template>
        <template v-else>
          <label class="na-label">Paste plan text
            <textarea v-model="pasteText" class="na-textarea" rows="5" placeholder="Paste treatment plan…" />
          </label>
          <div class="na-modal-actions na-modal-actions--start">
            <button type="button" class="na-btn-outline" :disabled="parsing || !pasteText.trim()" @click="parse">
              {{ parsing ? 'Parsing…' : 'Parse into review' }}
            </button>
          </div>
        </template>
      </details>
      <p v-if="changeSummary" class="hint hint-block">{{ changeSummary }}</p>
      <button v-if="hasProposedObjectiveChanges" type="button" class="na-btn-outline" @click="applyAllRenewalChanges">Apply suggested objective changes</button>

      <p v-if="loadingPlan" class="muted" role="status">Loading plan…</p>
      <p v-if="!model && error" class="error" role="alert">{{ error }}</p>
      <details v-if="importedSourceText" class="hint hint-block"><summary>Original imported treatment plan</summary><pre style="white-space:pre-wrap">{{ importedSourceText }}</pre></details>

      <div v-if="activeSuggestion" class="na-modal-actions na-modal-actions--start" role="status">
        <span>Narriva is preparing suggestions. You can keep editing.</span>
        <button type="button" class="na-btn-outline" @click="cancelPlanSuggestion">Cancel suggestions</button>
      </div>
      <p v-if="model && usesChartDraft" class="muted" role="status">
        {{ saving && !finalizing ? 'Saving draft…' : unsavedChanges ? 'Unsaved changes' : draftNotice === 'Draft saved.' ? 'Draft saved.' : '' }}
      </p>
      <button v-if="!model && !loadingPlan && !parsing && !planId && !initialPlan?.id" type="button" class="na-btn-outline" @click="startManualPlan">Write plan manually</button>
      <template v-if="model">
        <div class="na-modal-actions na-modal-actions--start">
          <button type="button" class="na-btn-outline" :disabled="saving || parsing || loadingPlan" @click="startManualPlan">Wipe and write myself</button>
        </div>
        <p v-if="manualOnly" class="hint hint-block" role="status">Write the goals, objectives, and interventions. Complete the highlighted fields, frequency, and discharge criteria before signing.</p>
        <div v-if="planAuthoring && !manualOnly && !guidedItem" class="narriva-plan-actions">
          <button v-if="guidedPlanReview && model.goals.some(hasGoalContent)" type="button" class="na-btn-primary narriva-plan-button" :disabled="!!activeSuggestion || saving" @click="reviseSelectedGoals(true)">
            <img :src="NARRIVA_BRAND.icon" alt="" />
            Rewrite the full plan with Narriva
          </button>
          <button type="button" v-if="!model.goals.some(goal => goal.goalText.trim())" class="na-btn-primary narriva-plan-button" :disabled="suggestingPlan || !!rewriteKey || saving" @click="runNarrivaPlan()">
            <img :src="NARRIVA_BRAND.icon" alt="" />
            {{ suggestingPlan ? 'Preparing suggestions…' : 'Draft goals with Narriva' }}
          </button>
          <label class="na-check"><input v-model="includeOtherQuestions" type="checkbox" /> Include third-person rating questions</label>
          <p v-if="!guidedPlanReview && !model.assessmentFirst" class="hint">Keep at least two objectives on a 1–10 scale. Use your assessment to set each baseline.</p>
          <p v-if="draftNotice && draftNotice !== 'Draft saved.'" role="status">{{ draftNotice }}</p>
        </div>
        <details v-if="planAuthoring && !manualOnly && !guidedItem && model.goals.some(hasGoalContent)" class="na-plan-assist" aria-label="Revise selected treatment goals">
          <summary>Revise with Narriva · Choose goals</summary>
          <p>Choose the goals to change and describe what to rewrite.</p>
          <div class="na-goal-options">
            <template v-for="(goal, index) in model.goals" :key="goal.editorKey">
              <label v-if="hasGoalContent(goal)" class="na-goal-option">
                <input v-model="revisionGoalKeys" type="checkbox" :value="goal.editorKey" :disabled="!!activeSuggestion" />
                <span><strong>Goal {{ index + 1 }}</strong>{{ goal.goalText.trim() || goal.objectives.find(o => o.objectiveText.trim())?.objectiveText }}</span>
              </label>
            </template>
          </div>
          <label class="na-label">What should change?<textarea v-model="providerNarrative" class="na-textarea" rows="3" placeholder="For example: focus goal 1 and its objectives on trauma recovery and grounding. Keep its current baseline." /></label>
          <button type="button" class="na-btn-primary" :disabled="!!activeSuggestion || !revisionGoalKeys.length || !providerNarrative.trim()" @click="reviseSelectedGoals(false)">Rewrite selected goals and objectives</button>
          <button type="button" class="na-btn-outline" :disabled="!!activeSuggestion" @click="startPlanAction('add_goal')">Add a goal with instructions</button>
        </details>
        <p v-if="suggestionSources.length" class="na-plan-intake-status" role="status">
          Narriva used {{ suggestionSources.join(' · ') }}. Review the suggestions before signing.
        </p>
        <section v-show="!guidedItem" class="na-plan-section na-plan-overview" :class="{ 'na-plan-incomplete': (guidedPlanReview || manualOnly) && issuesBySection.overview?.length }" :id="sectionId('overview')" tabindex="-1">
          <h2>Plan overview</h2>
          <p class="hint hint-block">Sign the plan before sharing it for client acknowledgment. A supervisor signs when clinical supervision is required.</p>
          <div class="na-label">
            <label :for="sectionId('effective-date')">Effective date</label>
            <input v-model="model.effectiveDate" :id="sectionId('effective-date')" type="date" class="na-input" :aria-invalid="!model.effectiveDate" required />
            <div v-if="sourceDates" class="hint">
              <div v-if="sourceDates.signatureDates?.length">Source signature dates · {{ sourceDates.signatureDates.join(', ') }}</div>
              <div v-if="sourceDates.warnings?.length" role="alert">
                <p v-for="warning in sourceDates.warnings" :key="warning">{{ warning }}</p>
                <label v-for="item in conflictingTargets" :key="item.objective.editorKey" class="na-label">
                  Target date for objective {{ item.number }}
                  <input type="date" v-model="item.objective.projectedCompletion" :min="model.effectiveDate" @input="markEdited(item.objective)" />
                </label>
                <label><input v-model="datesReviewed" type="checkbox" /> I reviewed the source dates and confirm the selected effective date and objective targets.</label>
              </div>
            </div>
            <span v-if="!model.effectiveDate" class="na-field-error">Choose an effective date.</span>
            <span v-if="importedDraftId || importedSourceText" class="hint">Choose the effective date for the plan being finalized. <button type="button" class="na-btn-outline" @click="model.effectiveDate=todayIsoDate()">Use today</button><button v-if="sourceEffectiveDate" type="button" class="na-btn-outline" @click="model.effectiveDate=sourceEffectiveDate">Keep source date ({{ sourceEffectiveDate }})</button></span>
          </div>
          <p v-if="renewalPolicy" class="hint hint-block" data-plan-review-policy>
            Agency review interval: {{ renewalPolicy.renewAfterDays }} days.
            <template v-if="renewalPolicy.flagEnabled">Review reminder after {{ renewalPolicy.flagAfterDays }} days.</template>
            <template v-else>Review reminders are disabled in agency settings.</template>
            <template v-if="renewalPolicy.renewByDate">Renewal deadline: {{ renewalPolicy.renewByDate }}.</template>
          </p>
          <p v-else class="hint hint-block">{{ renewalPolicyError || 'Loading agency review schedule…' }}</p>
          <p v-if="model.sourceReviewSchedule" class="hint hint-block" data-source-review-schedule>
            Imported text requests review after {{ model.sourceReviewSchedule.renewAfterDays }} days<span v-if="model.sourceReviewSchedule.flagAfterDays"> and a reminder after {{ model.sourceReviewSchedule.flagAfterDays }} days</span>.
            The agency schedule above applies; importing text does not change agency settings.
          </p>

          <label class="na-label">
            Presenting problem
            <textarea v-model="model.presentingProblem" :id="sectionId('presenting-problem')" class="na-textarea na-reading-text" rows="4" :aria-invalid="planAuthoring && !model.presentingProblem.trim()" />
            <span v-if="planAuthoring && !model.presentingProblem.trim()" class="na-field-error">Enter the presenting problem.</span>
          </label>
        </section>

        <section v-show="!guidedItem" class="na-plan-section" :class="{ 'na-plan-incomplete': (guidedPlanReview || manualOnly) && issuesBySection.diagnoses?.length }" :id="sectionId('diagnoses')" tabindex="-1">
          <h2>Diagnoses</h2>
          <ClinicalDiagnosisSearch
            v-model="diagnosisQuery"
            :agency-id="agencyId"
            :date-of-service="model.effectiveDate"
            :filter-results="isNewDiagnosis"
            show-common
            :input-id="sectionId('diagnosis-search')"
            label="Add diagnosis"
            @select="addChartDiagnosis"
          />
          <aside v-if="inPage" class="na-plan-intake-status" aria-label="Intake status">
            <strong>{{ intakeStateText }}</strong>
            <a v-if="clientChartHref" :href="clientChartHref" target="_blank" rel="noopener noreferrer">Review the client’s file ↗</a>
            <label class="na-check">
              <input v-model="model.assessmentFirst" type="checkbox" />
              {{ intakeState === 'signed' ? 'Use an assessment-first plan' : 'Continue before the intake is signed' }}
            </label>
            <p v-if="model.assessmentFirst">Record what you will assess, when you will reassess, and how you will measure completion.</p>
            <label v-if="model.assessmentFirst && !model.diagnoses.length" class="na-label">
              Diagnosis deferred
              <textarea v-model="model.diagnosisDeferralReason" :id="sectionId('diagnosis-deferred')" class="na-textarea" rows="2" maxlength="4000"
                placeholder="Document why diagnosis is deferred and what assessment is still needed." />
            </label>
          </aside>
          <p v-if="!model.diagnoses.length && !model.assessmentFirst" class="na-field-error">Select a diagnosis or document why diagnosis is deferred.</p>
          <article v-for="(d, di) in model.diagnoses" :key="d.icd10Code" class="na-plan-diagnosis">
            <div class="na-plan-diagnosis-row">
              <div class="na-plan-diagnosis-title">
                <code>{{ d.icd10Code }}</code> <strong>{{ d.description || 'Diagnosis' }}</strong>
                <span v-if="d.isPrimary" class="na-plan-primary">Primary</span>
              </div>
              <div class="na-plan-diagnosis-actions">
                <button v-if="!d.isPrimary" type="button" class="na-link-btn" @click="setPrimary(di)">Make primary</button>
                <button v-if="di > 1" type="button" class="na-link-btn" :aria-label="`Move ${d.icd10Code} up`" @click="moveDx(di, -1)">↑</button>
                <button v-if="di > 0 && di < model.diagnoses.length - 1" type="button" class="na-link-btn" :aria-label="`Move ${d.icd10Code} down`" @click="moveDx(di, 1)">↓</button>
                <button type="button" class="na-link-btn na-btn-danger" :aria-label="`Remove ${d.icd10Code}`" @click="removeDiagnosis(di)">Remove</button>
              </div>
            </div>
            <label class="na-label">
              Clinical justification for {{ d.icd10Code }}
              <textarea v-model="d.justification" :id="sectionId(`dx-${d.icd10Code}`)" class="na-textarea na-reading-text" rows="3" :required="inPage" :aria-invalid="inPage && !d.justification.trim()" />
              <span v-if="inPage && !d.justification.trim()" class="na-field-error">Add the findings that support this diagnosis.</span>
            </label>
            <label v-if="/^F43\.2/.test(d.icd10Code)" class="na-label">Precipitating event month and year for {{ d.icd10Code }}
              <ClinicalEventMonth v-model="d.stressorEventMonth" :max="model.effectiveDate?.slice(0,7)" :id="sectionId(`month-${d.icd10Code}`)" />
            </label>
            <PlanDiagnosisJustification v-if="inPage && !manualOnly" :agency-id="agencyId" :client-id="clientId"
              :code="d.icd10Code" :effective-date="model.effectiveDate" @apply="d.justification = $event; aiContentUsed = true" />
          </article>
          <details v-if="model.legacyDiagnosisNarrative" class="na-plan-assist">
            <summary>Original diagnostic narrative</summary>
            <p class="na-clinical-text">{{ model.legacyDiagnosisNarrative }}</p>
          </details>
        </section>

        <section class="na-plan-section" :id="sectionId('goals')" tabindex="-1">
          <div v-if="!guidedItem" class="na-import-block-head">
            <div>
              <h2>Goals, objectives and interventions</h2>
              <p class="hint hint-block">Set a target date for each objective. Link interventions under the objective they support.</p>
            </div>
            <div class="na-import-block-actions">
              <label class="na-label na-label--inline">
                Apply duration to all
                <select v-model.number="bulkDurationMonths" class="na-input na-input--duration">
                  <option :value="0">Choose…</option>
                  <option v-for="m in durationPresets" :key="`bulk-${m}`" :value="m">{{ durationLabel(m) }}</option>
                </select>
              </label>
              <button type="button" class="na-btn-outline na-btn-outline--sm" :disabled="!bulkDurationMonths" @click="applyDurationToAll">
                Push to all goals
              </button>
              <button :id="sectionId('add-goal')" type="button" class="na-btn-outline" @click="addGoal">Add goal</button>
              <button v-if="planAuthoring && !manualOnly" type="button" class="na-plan-art" aria-label="Add goal with Narriva" :disabled="suggestingPlan || saving" @click="startPlanAction('add_goal')"><img :src="addGoalArt" alt="" /></button>
            </div>
          </div>

          <form v-if="planAction" class="na-plan-assist na-plan-action-form" @submit.prevent="applyPlanAction">
            <label class="na-label" :for="sectionId('narriva-request')">
              Describe exactly what Narriva should {{ planAction.type.startsWith('add') ? 'add' : 'change' }}
              <span v-if="planAction.goal">for goal {{ model.goals.indexOf(planAction.goal) + 1 }}<template v-if="planAction.objective">, objective {{ planAction.goal.objectives.indexOf(planAction.objective) + 1 }}</template></span>
            </label>
            <textarea :id="sectionId('narriva-request')" v-model="actionInstructions" class="na-textarea" rows="2" maxlength="4000" required />
            <button type="submit" class="na-btn-primary" :disabled="suggestingPlan || !actionInstructions.trim()">{{ suggestingPlan ? 'Preparing…' : 'Apply request' }}</button>
            <button type="button" class="na-btn-outline" @click="planAction = null">Cancel</button>
            <p v-if="error" role="alert" class="na-field-error">{{ error }}</p>
          </form>
          <div v-for="(suggestion, index) in newFocusSuggestions" :key="`focus-${index}`" class="na-rewrite-banner">
            <strong>Possible new treatment focus: {{ suggestion.theme }}</strong>
            <p>{{ suggestion.suggestedGoal }}</p><p>{{ suggestion.rationale }}</p>
            <p class="hint">Based on {{ suggestion.evidence?.length || 0 }} recent signed sessions. Review clinical fit and supply the baseline, target, and timeframe.</p>
            <button type="button" class="na-btn-outline" @click="addSuggestedFocus(suggestion, index)">Add for review</button>
          </div>
          <div v-for="(g, gi) in model.goals" v-show="!guidedItem || guidedItem.goal === g" :key="g.editorKey" class="na-import-card na-import-card--goal" :class="{ 'na-plan-incomplete': (guidedPlanReview || manualOnly) && goalIncomplete(g, gi) }">
            <div class="na-plan-goal-heading">
              <h3>Goal {{ gi + 1 }}</h3>
              <div v-if="!guidedItem" class="na-plan-navigation">
                <button v-if="planAuthoring && !manualOnly" type="button" class="na-plan-art" :aria-label="`Update goal ${gi + 1} with Narriva`" :disabled="suggestingPlan || saving" @click="startPlanAction('update_goal', g)"><img :src="updateArt" alt="" /></button>
                <button type="button" class="na-link-btn na-btn-danger" @click="model.goals.splice(gi, 1)">Remove goal</button>
              </div>
            </div>
            <label class="na-label">
              Goal statement
              <textarea v-model="g.goalText" :id="sectionId(`goal-${g.editorKey}-text`)" class="na-textarea na-textarea--goal" rows="3" placeholder="Goal text" :aria-invalid="!g.goalText.trim()" required @input="markEdited(g)" />
              <span v-if="!g.goalText.trim()" class="na-field-error">Enter the goal statement.</span>
            </label>


            <button v-if="guidedItem?.item === g" :id="sectionId(`goal-${g.editorKey}-accept`)" type="button"
              class="na-btn-primary" :disabled="!g.goalText.trim()" @click="acceptGuidedItem(g)">Accept goal {{ gi + 1 }}</button>
            <div v-else-if="!guidedItem && (g.reviewStatus === 'pending' || (guidedPlanReview && !reviewed(g)))" class="na-plan-suggestion">
              <strong v-if="!guidedPlanReview">Review Narriva’s goal</strong>
              <button :id="sectionId(`goal-${g.editorKey}-accept`)" type="button" class="na-btn-outline" :disabled="!g.goalText.trim()" @click="acceptPlanItem(g)">Accept goal {{ gi + 1 }}</button>
              <button type="button" class="na-link-btn na-btn-danger" @click="model.goals.splice(gi, 1)">Decline and remove</button>
            </div>
            <div v-if="!guidedItem" class="na-import-row na-import-row--goal-meta">
              <label class="na-label na-label--inline">
                Duration
                <select v-model.number="g.durationMonths" :id="sectionId(`goal-${g.editorKey}-duration`)" :class="['na-input na-input--duration',{'na-duration-required':goalsMissingDuration.includes(gi+1)}]" :aria-invalid="goalsMissingDuration.includes(gi+1)" :aria-label="`Duration for goal ${gi+1}`" @change="onGoalDurationChange(g)">
                  <option :value="null">Select…</option>
                  <option v-for="m in durationPresets" :key="`g-${gi}-d-${m}`" :value="m">{{ durationLabel(m) }}</option>
                </select>
              </label>
              <strong v-if="goalsMissingDuration.includes(gi+1)" class="na-required-text">Choose a duration</strong>
              <span v-if="g.durationMonths" class="na-duration-preview">
                Target date: {{ formatDurationPreview(g.durationMonths, model.effectiveDate) }}
              </span>
              <span v-else-if="g.parsedDateHint" class="na-duration-hint muted tiny">
                Paste had date {{ g.parsedDateHint }} — pick a duration instead
              </span>
            </div>

            <p v-if="!g.objectives.length" class="na-field-error">Add at least one objective to this goal.</p>
            <div v-for="(o, oi) in g.objectives" v-show="!guidedItem || guidedItem.item === o" :key="o.editorKey" class="na-import-obj" :class="{ 'na-plan-incomplete': (guidedPlanReview || manualOnly) && objectiveIncomplete(o) }">
              <div class="na-plan-goal-heading">
                <h4>Objective {{ gi + 1 }}.{{ oi + 1 }}</h4>
                <button v-if="planAuthoring && !manualOnly && !guidedItem" type="button" class="na-plan-art" :aria-label="`Update objective ${gi + 1}.${oi + 1} with Narriva`" :disabled="suggestingPlan || saving" @click="startPlanAction('update_objective', g, o)"><img :src="updateArt" alt="" /></button>
              </div>
              <label class="na-label">
                Objective statement
                <textarea
                  v-model="o.objectiveText" :id="sectionId(`objective-${o.editorKey}-text`)"
                  class="na-textarea na-textarea--objective"
                  rows="4"
                  placeholder="Describe the measurable action or change"
                  :aria-invalid="!o.objectiveText.trim()" required
                  @blur="reparseObjectiveScales(o)" @input="markEdited(o)"
                />
              </label>

              <div v-if="guidedImportReview && !guidedPlanReview" class="na-plan-suggestion">
                <template v-if="o.pendingSuggestion">
                  <strong>Suggested 1–10 wording</strong>
                  <p>{{ o.pendingSuggestion.objectiveText }}</p>
                  <button type="button" class="na-btn-outline" @click="useGuidedRewrite(o)">Use suggested wording</button>
                </template>
                <p v-else-if="o.lastRewriteNote" role="status">{{ o.lastRewriteNote }}</p>
                <p v-else-if="o.skipScale">This objective uses an alternate measure. Confirm that it still fits.</p>
                <p v-else-if="!objectiveNeedsRewrite(o)">The imported objective already has a 1–10 baseline and target. Check both values before accepting.</p>
                <template v-else>
                  <p>Enter a clinician-confirmed baseline and target. Describe what a 1 and a 10 mean in the objective.</p>
                  <button type="button" class="na-btn-outline" :disabled="!!activeSuggestion" @click="suggestRewrite(gi, oi)">
                    {{ rewriteKey === `${gi}-${oi}` ? 'Preparing wording…' : 'Suggest 1–10 wording' }}
                  </button>
                  <p v-if="error && guidedItem?.item === o" class="error" role="alert">{{ error }}</p>
                </template>
              </div>
              <div v-else-if="!guidedPlanReview && o.reviewStatus === 'pending'" class="na-plan-suggestion">
                <strong>Review Narriva’s objective</strong>
                <button :id="sectionId(`objective-${o.editorKey}-accept`)" type="button" class="na-btn-outline" @click="acceptPlanItem(o)">Accept objective</button>
                <button type="button" class="na-link-btn na-btn-danger" @click="g.objectives.splice(oi, 1)">Decline and remove</button>
              </div>
              <div v-if="planAuthoring && !guidedItem" class="na-objective-controls">
                <label class="na-label">Objective target date
                  <input v-model="o.projectedCompletion" :id="sectionId(`objective-${o.editorKey}-date`)" class="na-input" type="date" :min="model.effectiveDate" :aria-invalid="invalidObjectiveDate(o, g)" required @input="markEdited(o)" />
                  <span v-if="invalidObjectiveDate(o, g)" class="na-field-error">Enter a date on or after the plan’s effective date.</span>
                </label>
                <p v-if="guidedPlanReview && oi === 0" class="hint">The first objective for every goal requires a 1–10 scale.</p>
                <label v-else-if="!guidedPlanReview || o.skipScale || completeScale(g.objectives[0])" class="na-check"><input v-model="o.skipScale" type="checkbox" @change="markEdited(o)" /> Use an alternate measure for this objective</label>
                <label v-if="o.skipScale && model.assessmentFirst" class="na-label">How you will measure completion
                  <input v-model="o.scaleExemption" :id="sectionId(`objective-${o.editorKey}-measure`)" class="na-input" maxlength="230"
                    placeholder="e.g., Review and document the completed assessment with the client" @input="markEdited(o)" />
                </label>
              </div>
              <div v-if="!o.skipScale" class="na-import-scale">
                <label class="na-label na-label--scale">
                  Baseline (1–10)
                  <input v-model.number="o.scaleCurrent" :id="sectionId(`objective-${o.editorKey}-baseline`)" class="na-input na-input--scale" :aria-invalid="!scoreEntered(o.scaleCurrent)" required type="number" min="1" max="10" @input="o.scaleEdited = true; markEdited(o); onScaleEdit(o)" />
                  <span v-if="!scoreEntered(o.scaleCurrent)" class="na-field-error">Baseline required</span>
                </label>
                <span class="na-scale-arrow" aria-hidden="true">→</span>
                <label class="na-label na-label--scale">
                  Target (1–10)
                  <input v-model.number="o.scaleTarget" :id="sectionId(`objective-${o.editorKey}-target`)" class="na-input na-input--scale" :aria-invalid="invalidTarget(o)" required type="number" min="1" max="10" @input="o.scaleEdited = true; markEdited(o); onScaleEdit(o)" />
                  <span v-if="invalidTarget(o)" class="na-field-error">Use a target different from the baseline.</span>
                </label>
                <label class="na-label na-label--scale">Direction
                  <select v-model="o.scaleDirection" :id="sectionId(`objective-${o.editorKey}-direction`)" class="na-input na-input--direction" :aria-invalid="invalidDirection(o)" @change="markEdited(o)">
                    <option :value="null">Select direction</option>
                    <option value="increase">Increase</option>
                    <option value="decrease">Decrease</option>
                  </select>
                </label>
              </div>
              <div v-if="planAuthoring && !o.skipScale && (!guidedItem || guidedItem.item === o)" class="na-objective-questions">
                <label class="na-label">Client rating question
                  <span class="hint hint-inline">This is what the client sees when rating this objective at check-in. Keep the question and the 1–10 anchors consistent so the client can compare progress over time.</span>
                  <textarea v-model="o.kioskPrompt" class="na-textarea" rows="2" maxlength="500" @input="markEdited(o)" />
                </label>
                <button v-if="!manualOnly && !o.kioskPrompt.trim() && o.objectiveText.trim()" type="button" class="na-btn-outline"
                  :disabled="!!activeSuggestion || saving" @click="suggestClientRatingQuestion(g, o)">{{ ratingQuestionKey === o.editorKey ? 'Drafting question…' : 'Draft 1–10 question with Narriva' }}</button>
                <p v-if="ratingQuestionError?.key === o.editorKey" class="error" role="alert">{{ ratingQuestionError.message }}</p>
                <label v-if="includeOtherQuestions" class="na-label">Third-person rating question (optional)
                  <textarea v-model="o.kioskPromptOther" class="na-textarea" rows="2" maxlength="500" @input="markEdited(o)" />
                </label>
                <details v-if="o.originalText" class="hint"><summary>Original objective</summary><p>{{ o.originalText }}</p></details>
              </div>
              <div v-if="o.renewalRecommendation" class="na-rewrite-banner">
                <strong>Renewal recommendation</strong>
                <p>{{ o.renewalRecommendation }}</p>
                <p v-if="o.suggestedObjective">Suggested objective: {{ o.suggestedObjective }}</p>
                <p v-if="o.suggestedInterventions.length">Suggested interventions: {{ o.suggestedInterventions.join(', ') }}</p>
                <button v-if="o.suggestedObjective || o.suggestedInterventions.length" type="button" class="na-btn-outline" @click="applyRenewalChange(g, o)">Accept suggested changes</button>
              </div>
              <NoteAidInterventionPicker v-if="!guidedItem"
                v-model="o.interventions"
                :agency-id="agencyId"
                :options="interventionOptions"
                :goal-text="g.goalText"
                :objective-text="o.objectiveText"
                @update:model-value="markEdited(o)"
                :allow-recommendation="!manualOnly"
                @ai-used="aiContentUsed = true; o.reviewStatus = 'pending'"
                @catalog-updated="catalogNames = $event"
              />
              <div class="na-import-obj-actions">
                <span class="muted tiny na-scale-hint">{{ directionHint(o) }}</span>
                <button v-if="guidedPlanReview && !reviewed(o)" :id="sectionId(`objective-${o.editorKey}-accept`)" type="button" class="na-btn-primary" :disabled="!o.objectiveText.trim() || (!o.skipScale && !completeScale(o))" @click="acceptPlanItem(o)">Accept objective {{ gi + 1 }}.{{ oi + 1 }}</button>
                <button v-if="!guidedItem" type="button" class="na-link-btn" @click="g.objectives.splice(oi, 1)">Remove</button>
                <button v-if="guidedItem?.item === o" :id="sectionId(`objective-${o.editorKey}-accept`)" type="button" class="na-btn-primary"
                  :disabled="!o.objectiveText.trim() || !!activeSuggestion || (!o.skipScale && (invalidTarget(o) || !scoreEntered(o.scaleCurrent) || invalidDirection(o)))"
                  @click="acceptGuidedItem(o)">Accept objective {{ gi + 1 }}.{{ oi + 1 }}</button>
              </div>



              <div v-if="!guidedImportReview && !planAuthoring && objectiveNeedsRewrite(o)" class="na-rewrite-banner">
                <span>This objective is not on a clear 1–10 scale yet.</span>
                <button
                  type="button"
                  class="na-btn-outline na-btn-outline--sm"
                  :disabled="rewriteKey === `${gi}-${oi}`"
                  @click="suggestRewrite(gi, oi)"
                >
                  {{ rewriteKey === `${gi}-${oi}` ? 'Updating…' : 'Suggest 1–10 rewrite (AI)' }}
                </button>
                <button
                  type="button"
                  class="na-btn-outline na-btn-outline--sm"
                  :disabled="rewriteKey === `${gi}-${oi}`"
                  @click="toggleParamEditor(gi, oi)"
                >
                  Update with new parameters
                </button>
              </div>

              <div v-if="o.showParamEditor" class="na-param-editor">
                <label class="na-label">
                  Parameters for AI rewrite
                  <textarea
                    v-model="o.paramInstructions"
                    class="na-textarea"
                    rows="3"
                    placeholder="e.g. Make current anxiety an 8 and target a 3; emphasize CBT thought-challenging…"
                  />
                </label>
                <div class="na-suggestion-actions">
                  <button
                    type="button"
                    class="na-btn-primary na-btn-outline--sm"
                    :disabled="rewriteKey === `${gi}-${oi}` || !String(o.paramInstructions || '').trim()"
                    @click="suggestRewrite(gi, oi, { withParams: true })"
                  >
                    {{ rewriteKey === `${gi}-${oi}` ? 'Rewriting…' : 'Rewrite with parameters' }}
                  </button>
                  <button type="button" class="na-link-btn" @click="o.showParamEditor = false">Cancel</button>
                </div>
              </div>

              <p v-if="o.lastRewriteNote" class="na-rewrite-applied muted tiny">{{ o.lastRewriteNote }}</p>
            </div>
            <div v-if="!guidedItem" class="na-plan-navigation">
              <button :id="sectionId(`goal-${g.editorKey}-add`)" type="button" class="na-btn-outline" @click="addObjective(gi)">Add objective</button>
              <button v-if="planAuthoring && !manualOnly" type="button" class="na-plan-art" :aria-label="`Add objective to goal ${gi + 1} with Narriva`" :disabled="suggestingPlan || saving" @click="startPlanAction('add_objective', g)"><img :src="addObjectiveArt" alt="" /></button>
            </div>
          </div>
        </section>

        <section v-show="!guidedItem" class="na-plan-section" :class="{ 'na-plan-incomplete': (guidedPlanReview || manualOnly) && issuesBySection.care?.length }" :id="sectionId('care')" tabindex="-1">
          <h2>Frequency and discharge</h2>
          <NoteAidFrequencySelect v-model="model.prescribedFrequency" :agency-id="agencyId" :input-id="sectionId('frequency')" :invalid="planAuthoring && !model.prescribedFrequency.trim()" />

          <label class="na-label">
            Discharge criteria and planning
            <textarea
              v-model="model.dischargePlan"
              :id="sectionId('discharge')"
              :aria-invalid="planAuthoring && !model.dischargePlan.trim()"
              class="na-textarea"
              rows="4"
              @input="dischargeBasis = goalStructure; dischargeDismissed = false"
              placeholder="Criteria for step-down or discharge"
            />
          </label>
          <aside v-if="dischargeNeedsReview" class="na-plan-suggestion" role="status">
            <span>Goals or objectives changed. Review whether the discharge criteria still fit.</span>
            <button type="button" class="na-btn-outline" @click="dischargeDismissed = true">Keep current discharge planning</button>
          </aside>
          <div v-if="!manualOnly && (guidedPlanReview || !model.dischargePlan.trim())" class="na-rewrite-banner">
            <button
              type="button"
              class="na-btn-outline na-btn-outline--sm"
              :disabled="suggestingDischarge"
              @click="suggestDischarge"
            >
              {{ suggestingDischarge ? 'Updating…' : model.dischargePlan.trim() ? 'Update discharge criteria with Narriva (optional)' : 'Suggest discharge criteria with Narriva (optional)' }}
            </button>
          </div>

        </section>

        <button v-if="guidedItem" type="button" class="na-btn-outline" :disabled="saving" @click="save({ finalize: false })">Save progress</button>
        <section v-show="!guidedItem" class="na-plan-section" :id="sectionId('signature')" tabindex="-1">
          <h2>Signature</h2>
        <section v-if="inPage && (missingEventMonths.length || enteringMonths)" class="na-month-review" aria-label="Precipitating event dates">
          <template v-for="row in model.diagnoses.filter(d => /^F43\.2/.test(d.icd10Code))" :key="row.icd10Code">
            <p v-if="!row.stressorEventMonth"><strong>{{ row.icd10Code }} · {{ row.description }}</strong><br>Missing the month and year of the event that precipitated this adjustment disorder.</p>
            <label v-if="enteringMonths">{{ row.icd10Code }} · Precipitating event month and year
              <ClinicalEventMonth v-model="row.stressorEventMonth" :max="model.effectiveDate?.slice(0,7)" />
            </label>
          </template>
          <button v-if="!enteringMonths" type="button" class="na-btn-outline" @click="openMonthInputs">Enter month and year</button>
        </section>
        <div v-if="attemptedFinalize && finalizationIssues.length" class="error" role="alert" tabindex="-1">
          <strong>Complete these items before signing</strong>
          <ul>
            <li v-for="issue in finalizationIssues" :key="issue.message">
              <button type="button" class="na-link-btn" @click="jumpToSection(issue.section, issue.field)">{{ issue.message }}</button>
            </li>
          </ul>
        </div>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-if="inPage" class="hint">Signing confirms that you reviewed and approved this plan.</p>
        <div class="na-modal-actions">
          <button type="button" class="na-btn-outline" @click="exitEditor('close')">Cancel</button>
          <button
            v-if="!guidedImportReview && !embedded && isDraftEditor && Number(props.planId || 0)"
            type="button"
            class="na-btn-outline na-btn-danger"
            :disabled="saving || discarding"
            @click="discardDraft"
          >
            {{ discarding ? 'Discarding…' : 'Discard draft' }}
          </button>
          <p v-if="goalsMissingDuration.length" role="status">Choose a duration of 1–36 months for goals {{ goalsMissingDuration.join(', ') }} before finalizing. You can save an incomplete draft.</p>
          <button
            v-if="inPage || isDraftEditor || isUpdaterMode || allowImportedDraft"
            type="button"
            class="na-btn-outline"
            :disabled="saving"
            @click="save({ finalize: false })"
          >
            {{ saving && !finalizing ? 'Saving…' : (allowImportedDraft ? 'Save for review' : 'Save draft') }}
          </button>
          <button
            type="button"
            class="na-btn-primary"
            :disabled="saving"
            @click="save({ finalize: true, acknowledge: inPage && missingEventMonths.length > 0 })"
          >
            {{ finalizing ? (inPage ? 'Signing…' : 'Saving…') : inPage && missingEventMonths.length ? 'Acknowledge and sign' : (guidedImportReview ? 'Sign plan and return to note' : inPage ? 'Sign treatment plan' : 'Finalize treatment plan') }}
          </button>
        </div>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
import ClinicalEventMonth from './ClinicalEventMonth.vue';
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue';
import api from '../../services/api';
import addGoalArt from '../../assets/narriva/plan-add-goal.png';
import addObjectiveArt from '../../assets/narriva/plan-add-objective.png';
import updateArt from '../../assets/narriva/plan-update.png';
import { openTrainingVideo, youtubeVideoId } from '../../utils/trainingVideo.js';
import { NARRIVA_BRAND } from '../../config/narrivaBrand.js';
import { todayCalendarDate } from '../../utils/formatDate.js';
import NoteAidInterventionPicker from './NoteAidInterventionPicker.vue';
import NoteAidFrequencySelect from './NoteAidFrequencySelect.vue';
import ClinicalDiagnosisSearch from './ClinicalDiagnosisSearch.vue';
import PlanDiagnosisJustification from './PlanDiagnosisJustification.vue';
import { intakeDiagnoses } from '../../utils/noteAidIntakeIntegration.js';
import { CLINICAL_INTERVENTION_SEED } from '../../config/clinicalInterventionSeed.js';
import {
  DURATION_PRESETS,
  objectiveDurationMonths,
  DEFAULT_MEASUREMENT_METHOD,
  completionDateFromDurationMonths,
  durationLabel,
  formatDurationPreview,
  isObjectiveScaleValid,
  parseScalePair,
  inferScaleDirection,
  setObjectiveCompletionTime
} from '../../utils/treatmentPlanDuration.js';

import TreatmentPlanPathwaySelect from './TreatmentPlanPathwaySelect.vue';
import { treatmentPlanPathway } from '../../utils/treatmentPlanPathway.js';

const props = defineProps({
  credentialTier: String,
  open: { type: Boolean, default: false },
  embedded: Boolean,
  fullPage: Boolean,
  guidedImportReview: Boolean,
  guidedPlanUpdate: Boolean,
  clientLabel: String,
  intakeDate: String,
  returnToChart: Boolean,
  agencyId: { type: [Number, String], required: true },
  clientId: { type: [Number, String], required: true },
  initialText: { type: String, default: '' },
  allowImportedDraft: { type: Boolean, default: false },
  planId: { type: [Number, String], default: null },
  mode: { type: String, default: 'import' },
  initialPlan: { type: Object, default: null },
  sourceIntakeNoteId: { type: Number, default: null },
  signedIntakeHref: { type: String, default: '' },
  clientChartHref: String,
  intakeStatus: String,
  renewalReason: { type: String, default: '' },
  progressExcerpt: { type: String, default: '' }
});

const emit = defineEmits(['close', 'saved', 'draft-updated', 'return-to-chart']);

const inPage = computed(() => props.fullPage || props.embedded);
const planHeadingId = `treatment-plan-${useId()}`;
const planSections = [
  { key: 'overview', label: 'Overview' },
  { key: 'diagnoses', label: 'Diagnoses' },
  { key: 'goals', label: 'Goals' },
  { key: 'care', label: 'Frequency and discharge' },
  { key: 'signature', label: 'Signature' }
];
const sectionId = section => `${planHeadingId}-${section}`;
function jumpToSection(section, field = section) {
  const target = document.getElementById(sectionId(field)) || document.getElementById(sectionId(section));
  target?.focus({ preventScroll: true });
  target?.scrollIntoView?.({ block: field === section ? 'start' : 'center', behavior: 'instant' });
}
let editorKey = 0;
const diagnosisQuery = ref('');
const planIntakeStatus = ref('');
const suggestionSources = ref([]);
const intakeState = computed(() => planIntakeStatus.value || props.intakeStatus);
const intakeStateText = computed(() => ({
  signed: 'Signed intake on file',
  imported_available: 'Imported intake available for clinical review',
  draft: 'Intake draft on file',
  none: 'No intake on file'
})[intakeState.value] || 'Intake status unavailable');

let contextForOpen;
async function loadPlanIntakeStatus(scope) {
  const newPlan=!props.planId && !props.initialPlan?.id && !props.initialText;
  if (!newPlan && (!inPage.value || (props.intakeStatus && !isUpdaterMode.value))) return null;
  try {
    const { data } = await api.get('/medical-billing/treatment-plans/authoring-context', {
      params: { agencyId:Number(props.agencyId), clientId:Number(props.clientId) }, skipGlobalLoading:true
    });
    if (scope !== editScope) return null;
    planIntakeStatus.value = data.intakeStatus || '';
    return data;
  } catch { /* Keep the plan editable while intake status is unavailable. */ }
}
const pasteText = ref('');
const providerNarrative = ref('');
const revisionGoalKeys = ref([]);
const changeSummary = ref('');
const model = ref(null);
const isChartImport = ref(false);
const guidedPlanReview = computed(() => props.guidedPlanUpdate || isChartImport.value);
const guidedItems = computed(() => props.guidedImportReview && !guidedPlanReview.value && !manualOnly.value ? (model.value?.goals || []).flatMap(goal => [
  { goal, item: goal }, ...goal.objectives.map(item => ({ goal, item }))
]) : []);
const guidedRemaining = computed(() => guidedItems.value.filter(({ item }) => item.reviewStatus !== 'accepted').length);
const guidedItem = computed(() => guidedItems.value.find(({ item }) => item.reviewStatus !== 'accepted'));

async function acceptGuidedItem(item) {
  item.reviewStatus = 'accepted';
  await nextTick();
  const next = guidedItem.value;
  if (next) {
    jumpToSection('goals', `${next.item === next.goal ? 'goal' : 'objective'}-${next.item.editorKey}-text`);
  } else {
    jumpToSection('overview');
  }
}

function useGuidedRewrite(objective) {
  objective.objectiveText = objective.pendingSuggestion.objectiveText;
  objective.pendingSuggestion = null;
  objective.scaleEdited = true;
  objective.lastRewriteNote = 'Suggested wording applied. Check the meanings of 1 and 10, then set the baseline and target.';
}
const newFocusSuggestions = ref([]);
function addSuggestedFocus(suggestion, index) {
  if (!model.value) return;
  aiContentUsed.value = true;
  model.value.goals.push(mapGoal({ goalText: suggestion.suggestedGoal, aiGenerated: true, objectives: [{ objectiveText: suggestion.suggestedObjective, scaleCurrent: null, scaleTarget: null }] }, model.value.effectiveDate));
  newFocusSuggestions.value.splice(index, 1);
}
const importedSourceText = ref('');
const parsing = ref(false);
const proposingUpdate = ref(false);
const saving = ref(false);
const finalizing = ref(false);
const discarding = ref(false);
const loadingPlan = ref(false);
const error = ref('');
const planAction = ref(null);
const actionInstructions = ref('');
const manualOnly = ref(false);
const dischargeBasis = ref('');
const dischargeDismissed = ref(false);
const goalStructure = computed(() => JSON.stringify(model.value?.goals.map(goal => [
  goal.goalText, goal.durationMonths, goal.objectives.map(objective => [objective.objectiveText, objective.projectedCompletion,
    objective.scaleCurrent, objective.scaleTarget, objective.scaleDirection, objective.skipScale])
]) || []));
const dischargeNeedsReview = computed(() => !!dischargeBasis.value && dischargeBasis.value !== goalStructure.value && !dischargeDismissed.value);
watch(goalStructure, () => { dischargeDismissed.value = false; }, { flush: 'sync' });

const withoutReviewPreamble = value => String(value || '').replace(/^\s*(?:clinician[- ]reviewable priority|conditional on clinician review)\s*[:–—-]\s*/i, '').trim();
const reviewed = item => ['accepted', 'edited'].includes(item.reviewStatus);
const hasGoalContent = goal => !!goal.goalText.trim() || goal.objectives.some(o => o.objectiveText.trim());

function markEdited(item) {
  if (manualOnly.value || guidedPlanReview.value || (item.reviewStatus && !props.guidedImportReview)) item.reviewStatus = 'edited';
}

function goToNextPlanStep() {
  const next = finalizationIssues.value[0];
  if (next) jumpToSection(next.section, next.field);
  else jumpToSection('signature');
}

async function acceptPlanItem(item) {
  item.reviewStatus = 'accepted';
  if (guidedPlanReview.value) {
    await nextTick();
    goToNextPlanStep();
  }
}

function goalIncomplete(goal, index) {
  return (guidedPlanReview.value && !reviewed(goal)) || !goal.goalText.trim() || !goal.objectives.length
    || goalsMissingDuration.value.includes(index + 1);
}

function objectiveIncomplete(objective) {
  return (guidedPlanReview.value && !reviewed(objective)) || finalizationIssues.value.some(issue => issue.field.startsWith(`objective-${objective.editorKey}-`));
}

function startPlanAction(type, goal, objective) {
  planAction.value = { type, goal, objective };
  actionInstructions.value = '';
  nextTick(() => jumpToSection('goals', 'narriva-request'));
}

async function startManualPlan() {
  if (saving.value || parsing.value || loadingPlan.value) return;
  if (model.value && !window.confirm('Clear the draft goals, objectives, interventions and care recommendations and write them yourself?')) return;
  if (!model.value) {
    const scope=editScope;
    const context=await contextForOpen;
    if (scope!==editScope || model.value) return;
    applyPlanRecord({ goals: [], diagnoses:context?.diagnoses || [] });
  }
  cancelPlanSuggestion();
  planAction.value = null;
  aiContentUsed.value = false;
  manualOnly.value = true;
  newFocusSuggestions.value = [];
  changeSummary.value = '';
  draftNotice.value = '';
  error.value = '';
  suggestionSources.value = [];
  revisionGoalKeys.value = [];
  model.value.goals = [];
  model.value.dischargePlan = '';
  model.value.prescribedFrequency = '';
  dischargeBasis.value = '';
  dischargeDismissed.value = false;
  addGoal();
  addObjective(0);
  await nextTick();
  jumpToSection('goals', `goal-${model.value.goals[0].editorKey}-text`);
}

const bulkDurationMonths = ref(0);
const rewriteKey = ref('');
const suggestingDischarge = ref(false);
const durationPresets = DURATION_PRESETS;
const loadedPlanId = ref(null);
const importedDraftId = ref(null);
const aiContentUsed = ref(false);
const draftRevision = ref(0), draftNotice = ref('');
const suggestingPlan = ref(false), includeOtherQuestions = ref(false);
const usesChartDraft = ref(false);
const attemptedFinalize = ref(false);
const enteringMonths = ref(false);
const missingEventMonths = computed(() => (model.value?.diagnoses || []).filter(d => /^F43\.2/.test(d.icd10Code) && !d.stressorEventMonth));
async function openMonthInputs(event) {
  const section = event.currentTarget.closest('section');
  enteringMonths.value = true;
  await nextTick();
  const inputs = [...section.querySelectorAll('input')];
  (inputs.find(input => !input.value) || inputs[0])?.focus();
}
const scoreEntered = value => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10;
const invalidDirection = objective => !['increase', 'decrease'].includes(objective.scaleDirection)
  || (isObjectiveScaleValid(objective.scaleCurrent, objective.scaleTarget)
    && objective.scaleDirection !== inferScaleDirection(objective.scaleCurrent, objective.scaleTarget));
const invalidTarget = objective => !scoreEntered(objective.scaleTarget) || Number(objective.scaleCurrent) === Number(objective.scaleTarget);
const completeScale = objective => !!objective && !objective.skipScale && !invalidDirection(objective) && isObjectiveScaleValid(objective.scaleCurrent, objective.scaleTarget);
function invalidObjectiveDate(objective, goal) {
  const date = objective.projectedCompletion || goal.projectedCompletion;
  return !date || date < model.value.effectiveDate;
}
const planAuthoring = computed(() => manualOnly.value || guidedPlanReview.value || props.embedded || usesChartDraft.value || isUpdaterMode.value || props.mode === 'generated' || (inPage.value && isDraftEditor.value) || !!props.sourceIntakeNoteId);
// A removed or reordered objective can become the required first objective.
watch(() => guidedPlanReview.value && model.value?.goals.map(goal => goal.objectives[0]), firstObjectives => {
  if (!firstObjectives) return;
  for (const objective of firstObjectives) {
    if (!objective?.skipScale) continue;
    objective.skipScale = false;
    objective.scaleExemption = '';
  }
}, { flush: 'sync' });
const hasProposedObjectiveChanges = computed(() => model.value?.goals.some(goal => goal.objectives.some(o =>
  o.renewalRecommendation && (o.suggestedObjective || o.suggestedInterventions.length))));
let editScope = 0;
const activeSuggestion = ref(null);

function startPlanSuggestion() {
  if (manualOnly.value || saving.value || activeSuggestion.value) return null;
  const request = new AbortController();
  activeSuggestion.value = request;
  return request;
}

function endPlanSuggestion(request) {
  if (activeSuggestion.value !== request) return;
  activeSuggestion.value = null;
  suggestingPlan.value = false;
  rewriteKey.value = '';
  suggestingDischarge.value = false;
  proposingUpdate.value = false;
}

function cancelPlanSuggestion() {
  const request = activeSuggestion.value;
  if (!request) return;
  endPlanSuggestion(request);
  request.abort();
}

async function requestPlanSuggestion(request, url, payload) {
  const timeoutMs = 60000;
  let timer;
  let onAbort;
  try {
    const interruption = new Promise((_, reject) => {
      onAbort = () => reject(new Error('Suggestions canceled.'));
      request.signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        reject(new Error('Narriva took too long to respond. You can continue editing or retry suggestions.'));
        request.abort();
      }, timeoutMs);
    });
    return await Promise.race([
      api.post(url, payload, { skipGlobalLoading: true, signal: request.signal }),
      interruption
    ]);
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener('abort', onAbort);
  }
}

onBeforeUnmount(() => {
  editScope += 1;
  cancelPlanSuggestion();
});
const renewalPolicy = ref(null), renewalPolicyError = ref('');
function playReviewVideo(event) {
  const url = renewalPolicy.value?.importReviewVideoUrl;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !url) return;
  if (!youtubeVideoId(url) && !/\.(?:mp4|webm|mov)(?:[?#]|$)/i.test(url)) return;
  event.preventDefault();
  openTrainingVideo({ url, title: 'Bring Up to Date treatment plan walkthrough', trigger: event.currentTarget });
}

let renewalPolicyRequest = 0;
watch(() => [props.open, props.agencyId], async ([open, agencyId]) => {
  const request = ++renewalPolicyRequest;
  renewalPolicy.value = null; renewalPolicyError.value = '';
  if (!open || !Number(agencyId)) return;
  try {
    const { data } = await api.get(`/medical-billing/agencies/${Number(agencyId)}/treatment-plan-renewal`, { skipGlobalLoading: true });
    if (request === renewalPolicyRequest) renewalPolicy.value = data?.policy || null;
  } catch {
    if (request === renewalPolicyRequest) renewalPolicyError.value = 'The agency review schedule could not be loaded. Check treatment-plan settings before finalizing.';
  }
}, { immediate: true });

const catalogNames = ref([]);
const interventionOptions = computed(() => [...new Set([...CLINICAL_INTERVENTION_SEED, ...catalogNames.value])]);
let catalogLoadSequence = 0;
watch(() => [props.open, props.agencyId], async ([open, agencyId]) => {
  const sequence = ++catalogLoadSequence;
  catalogNames.value = [];
  if (!open || !Number(agencyId)) return;
  try {
    const result = await api.get('/medical-billing/interventions', { params: { agencyId: Number(agencyId) }, skipGlobalLoading: true });
    if (sequence === catalogLoadSequence) catalogNames.value = Array.isArray(result?.data?.all) ? result.data.all : [];
  } catch { /* Default catalog remains selectable when the catalog cannot be loaded. */ }
}, { immediate: true });

function todayIsoDate() {
  return todayCalendarDate();
}

const isUpdaterMode = computed(
  () => String(props.mode || '').toLowerCase() === 'update' || String(props.mode || '').toLowerCase() === 'updater'
);

const isDraftEditor = computed(
  () => !isUpdaterMode.value
    && (props.mode === 'draft' || !!Number(props.planId || 0) || !!props.initialPlan)
);

function directionHint(o) {
  const cur = Number(o.scaleCurrent);
  const tgt = Number(o.scaleTarget);
  // Number(null|'') === 0 — require real 1–10 ints so empty target never shows "5 → 0 decrease".
  if (!Number.isInteger(cur) || !Number.isInteger(tgt) || cur < 1 || cur > 10 || tgt < 1 || tgt > 10) {
    return '';
  }
  const dir = o.scaleDirection || (tgt > cur ? 'increase' : tgt < cur ? 'decrease' : '');
  if (!dir) return `${cur} → ${tgt}`;
  return `${cur} → ${tgt} ${dir}`;
}

function objectiveNeedsRewrite(o) {
  return !isObjectiveScaleValid(o.scaleCurrent, o.scaleTarget);
}

function onScaleEdit(o) {
  o.scaleNeedsRewrite = !isObjectiveScaleValid(o.scaleCurrent, o.scaleTarget);
  if (isObjectiveScaleValid(o.scaleCurrent, o.scaleTarget)) {
    const cur = Number(o.scaleCurrent);
    const tgt = Number(o.scaleTarget);
    o.scaleDirection = tgt > cur ? 'increase' : 'decrease';
    o.measurementMethod = DEFAULT_MEASUREMENT_METHOD;
  }
}

function reparseObjectiveScales(o) {
  if (!o || o.scaleEdited || o.skipScale) return;
  if (isObjectiveScaleValid(o.scaleCurrent, o.scaleTarget)) {
    onScaleEdit(o);
    return;
  }
  const parsed = parseScalePair(o.objectiveText || '');
  if (parsed.scaleCurrent != null) o.scaleCurrent = parsed.scaleCurrent;
  if (parsed.scaleTarget != null) o.scaleTarget = parsed.scaleTarget;
  if (isObjectiveScaleValid(o.scaleCurrent, o.scaleTarget)) {
    o.scaleDirection = inferScaleDirection(o.scaleCurrent, o.scaleTarget, o.scaleDirection);
    o.measurementMethod = DEFAULT_MEASUREMENT_METHOD;
  }
  onScaleEdit(o);
}

function syncGoalCompletion(goal) {
  const months = Number(goal.durationMonths);
  if (months > 0) goal.projectedCompletion = completionDateFromDurationMonths(months, model.value?.effectiveDate || todayIsoDate()) || null;
  goal.durationLabel = months >= 1 ? durationLabel(months) : null;
}

function onGoalDurationChange(goal) {
  markEdited(goal);
  const previousCompletion = goal.projectedCompletion;
  syncGoalCompletion(goal);
  if (!Number(goal.durationMonths)) return;
  for (const objective of goal.objectives || []) {
    if (planAuthoring.value) {
      if (!objective.targetDateNeedsReview && (!objective.projectedCompletion || objective.projectedCompletion === previousCompletion)) {
        objective.projectedCompletion = goal.projectedCompletion;
      }
      continue;
    }
    objective.objectiveText = setObjectiveCompletionTime(objective.objectiveText, goal.durationMonths);
  }
}

function applyDurationToAll() {
  const months = Number(bulkDurationMonths.value);
  if (!months || !model.value?.goals?.length) return;
  for (const g of model.value.goals) {
    g.durationMonths = months;
    onGoalDurationChange(g);
  }
}

function mapGoal(g, effectiveDate, { deriveScores = true } = {}) {
  const stored=String(g.projectedCompletion||g.projected_completion||'').slice(0,10);
  const restoredMonths=effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(stored) ? DURATION_PRESETS.find(months=>completionDateFromDurationMonths(months,effectiveDate)===stored) : null;
  const objectiveMonths = (g.objectives || []).map(o => objectiveDurationMonths(o, effectiveDate));
  const sharedMonths = objectiveMonths.length && objectiveMonths.every(value => value === objectiveMonths[0]) ? objectiveMonths[0] : null;
  const explicit = g.durationMonths ?? g.duration_months;
  const months = explicit != null ? Number(explicit) : restoredMonths || (!stored && sharedMonths) || null;
  return {
    editorKey: ++editorKey,
    id: g.id, status: g.status, superseded_at: g.superseded_at, reviewStatus: g.reviewStatus || (g.aiGenerated ? 'pending' : null),
    goalText: withoutReviewPreamble(g.goalText || g.goal_text),
    durationMonths: Number.isFinite(months) && months > 0 ? months : null,
    durationLabel: g.durationLabel || (months ? durationLabel(months) : null),
    parsedDateHint: g.parsedDateHint || null,
    projectedCompletion:
      g.projectedCompletion || g.projected_completion || completionDateFromDurationMonths(months, effectiveDate || todayIsoDate()) || null,
    objectives: (g.objectives || []).map((o) => {
      const text = withoutReviewPreamble(o.objectiveText || o.objective_text);
      let scaleCurrent = o.scaleCurrent ?? o.scaleStart ?? o.scale_start ?? o.scale_current ?? null;
      let scaleTarget = o.scaleTarget ?? o.scale_target ?? null;
      if (deriveScores && !isObjectiveScaleValid(scaleCurrent, scaleTarget) && text) {
        const parsed = parseScalePair(text);
        if (parsed.scaleCurrent != null) scaleCurrent = parsed.scaleCurrent;
        if (parsed.scaleTarget != null) scaleTarget = parsed.scaleTarget;
      }
      const scaleDirection = o.scaleDirection
        || o.scale_direction
        || inferScaleDirection(scaleCurrent, scaleTarget);
      return {
        editorKey: ++editorKey,
        id: o.id, status: o.status, superseded_at: o.superseded_at, scaleEdited: !deriveScores,
        reviewStatus: o.reviewStatus || ((o.aiGenerated || g.aiGenerated) ? 'pending' : null),
        targetDateNeedsReview: o.targetDateNeedsReview || sourceDates.value?.objectiveConflicts?.some(conflict => conflict.objectiveText === (o.objectiveText || o.objective_text)),
        projectedCompletion: String(o.projectedCompletion || o.projected_completion || (usesChartDraft.value && !sourceDates.value ? stored : '')).slice(0,10),
        durationMonths: objectiveDurationMonths(o, effectiveDate),
        skipScale: o.skipScale === true || !!o.scaleExemption || String(o.measurement_method || '').startsWith('Alternate measure:'),
        scaleExemption: o.scaleExemption || String(o.measurement_method || '').match(/^Alternate measure:\s*(.+)$/)?.[1] || '',
        kioskPrompt: o.kioskPrompt || o.kiosk_prompt || '',
        kioskPromptOther: o.kioskPromptOther || o.kiosk_prompt_other || '',
        objectiveText: text,
        renewalRecommendation: o.renewalRecommendation || '',
        suggestedObjective: o.suggestedObjective || '',
        suggestedInterventions: o.suggestedInterventions || [],
        scaleCurrent,
        scaleTarget,
        scaleDirection,
        measurementMethod: o.measurementMethod || o.measurement_method || DEFAULT_MEASUREMENT_METHOD,
        scaleNeedsRewrite: !isObjectiveScaleValid(scaleCurrent, scaleTarget),
        interventions: Array.isArray(o.interventions)
          ? o.interventions.filter(Boolean)
          : [],
        pendingSuggestion: null,
        showParamEditor: false,
        paramInstructions: '',
        lastRewriteNote: ''
      };
    })
  };
}

const sourceEffectiveDate=ref('');
const sourceDates=ref(null), datesReviewed=ref(false);
const conflictingTargets=computed(()=>(model.value?.goals || []).flatMap((goal,gi)=>goal.objectives.flatMap((objective,oi)=>
  objective.targetDateNeedsReview ? [{objective,number:(gi+1)+'.'+(oi+1)}] : [])));
watch(() => [model.value?.effectiveDate, ...(model.value?.goals || []).flatMap(g=>g.objectives.map(o=>o.projectedCompletion))], (next,prev) => {
  if (JSON.stringify(next)!==JSON.stringify(prev)) datesReviewed.value=false;
});
function applyPlanRecord(plan) {
  if (!plan) return;
  plan = plan.workingRevision || plan;
  newFocusSuggestions.value = Array.isArray(plan.newFocusSuggestions) ? plan.newFocusSuggestions : [];
  sourceEffectiveDate.value=(plan.effective_date||plan.effectiveDate||'').toString().slice(0,10);
  importedSourceText.value = plan.recordsImportSource?.text || '';
  const sourceParsed = plan.recordsImportSource?.parsed || {};
  sourceDates.value = sourceParsed.dateReview || null;
  if (!sourceEffectiveDate.value) sourceEffectiveDate.value = sourceParsed.effectiveDate || '';
  datesReviewed.value = false;
  const sourceDiagnoses = sourceParsed.diagnoses?.length ? sourceParsed.diagnoses : plan.diagnoses || [];
  loadedPlanId.value = plan.id || null;
  usesChartDraft.value = props.embedded || !!(plan.status === 'draft' && (plan.chartDraft || props.sourceIntakeNoteId) && !plan.providerApproved);
  isChartImport.value = usesChartDraft.value && plan.status === 'draft' && !plan.providerApproved
    && String(plan.source_tool_id || '').startsWith('client_records_import:');
  importedDraftId.value = plan.status === 'draft' && (String(plan.source_tool_id || '').startsWith('client_records_import:') || plan.source_tool_id === 'client_creation_record_import') ? plan.id : null;
  const linkedDiagnoses = plan.planDiagnoses || plan.plan_diagnoses || [];
  const sharedJustification = plan.diagnostic_justification || plan.diagnosticJustification || sourceParsed.diagnosticJustification || '';
  const discharge = String(plan.discharge_plan || plan.dischargePlan || '');
  const presentMatch = discharge.match(/Presenting Problem\n([\s\S]*?)(?=\n\n(?:Prescribed Frequency|Discharge Criteria)|$)/i);
  const freqMatch = discharge.match(/Prescribed Frequency(?: of Treatment)?\n([\s\S]*?)(?=\n\nDischarge Criteria|$)/i);
  const discMatch = discharge.match(/Discharge Criteria\s*\/\s*Planning\n([\s\S]*)$/i)
    || discharge.match(/Discharge Plan\n([\s\S]*)$/i);
  const assessmentFirst = String(plan.source_tool_id || '').startsWith('note_aid_assessment_first');
  model.value = reactive({
    assessmentFirst,
    diagnosisDeferralReason: assessmentFirst && !linkedDiagnoses.length ? sharedJustification : '',
    planAidId: plan.plan_aid_id || plan.planAidId || treatmentPlanPathway({ sourceToolId: plan.source_tool_id || plan.sourceToolId || '', credentialTier: props.credentialTier }).id,
    effectiveDate: sourceEffectiveDate.value || sourceParsed.effectiveDate || (importedDraftId.value ? '' : todayIsoDate()),
    presentingProblem: plan.presenting_problem || presentMatch?.[1]?.trim() || plan.presentingProblem || '',
    prescribedFrequency: plan.prescribedFrequency ?? plan.prescribed_frequency ?? freqMatch?.[1]?.trim() ?? '',
    dischargePlan: withoutReviewPreamble(discMatch?.[1]?.trim() || plan.dischargePlan || (!presentMatch && !freqMatch ? discharge : '')),
    ...planDiagnosisFields(linkedDiagnoses.length ? linkedDiagnoses : sourceDiagnoses, sharedJustification, { imported: !linkedDiagnoses.length && !!plan.recordsImportSource }),
    goals: (plan.goals || []).map((g) => mapGoal({ ...g, aiGenerated: plan.aiGenerated || g.aiGenerated }, (plan.effective_date || plan.effectiveDate || '').toString().slice(0,10)))
  });
  draftRevision.value = Number(plan.chartDraft?.revision) || 0;
  const working = plan.chartDraft?.value;
  if (working && plan.status === 'draft') {
    const diagnosisFields = planDiagnosisFields(working.diagnoses, working.diagnosticJustification);
    model.value = reactive({
      ...model.value,
      ...working,
      // A saved incomplete draft can contain null for intentionally cleared fields.
      ...Object.fromEntries(['presentingProblem', 'prescribedFrequency', 'dischargePlan', 'diagnosisDeferralReason']
        .map(field => [field, String(Object.hasOwn(working, field) ? working[field] ?? '' : model.value[field] ?? '')])),
      ...diagnosisFields,
      legacyDiagnosisNarrative: working.legacyDiagnosisNarrative || diagnosisFields.legacyDiagnosisNarrative || model.value.legacyDiagnosisNarrative,
      goals: working.goals.map(g => mapGoal(g, working.effectiveDate, { deriveScores: false }))
    });
  }
  if (plan.chartDraft?.value) includeOtherQuestions.value = model.value.goals.some(goal => goal.objectives.some(o=>o.kioskPromptOther));
  if (working?.manualOnly) manualOnly.value = true;
  if (working) aiContentUsed.value = working.aiContentUsed === true || (!manualOnly.value && model.value.goals.some(goal =>
    goal.reviewStatus || goal.objectives.some(objective => objective.reviewStatus)));
  if (!model.value.goals.length) addGoal();
  dischargeBasis.value = working?.dischargeNeedsReview ? 'review-needed' : goalStructure.value;
  dischargeDismissed.value = working?.dischargeReviewDeferred === true;
}

function planDiagnosisFields(rows = [], shared = '', { imported = false } = {}) {
  const codes = new Map();
  const narrative = String(shared || '').trim();
  for (const row of rows || []) {
    const code = String(row?.icd10Code || row?.icd10_code || row?.code || '').trim().toUpperCase();
    if (!code || codes.has(code)) continue;
    codes.set(code, {
      icd10Code: code,
      stressorEventMonth: row.stressorEventMonth || row.stressor_event_month || row.review?.stressor_event_month || '',
      description: row.description || '',
      justification: String(row.justification || '').trim(),
      isPrimary: Number(row.isPrimary ?? row.is_primary) === 1
    });
  }
  const diagnoses = [...codes.values()];
  const tagged = /(?:^|\n)\s*(?:\d+[.)]\s*)?[A-TV-Z]\d[\dA-Z](?:\.[A-Z0-9]{1,4})?\s*[:–—-]/i.test(narrative);
  const byCode = new Map(tagged ? intakeDiagnoses({ Diagnosis: diagnoses.map(row => row.icd10Code).join('\n'), 'Diagnostic Justification': narrative })
    .map(row => [row.icd10_code, row.justification]) : []);
  for (const row of diagnoses) {
    const codeSpecific = byCode.get(row.icd10Code);
    if (codeSpecific && codeSpecific !== narrative && (!row.justification || row.justification === narrative)) row.justification = codeSpecific;
    if (diagnoses.length === 1 && !row.justification && !tagged) row.justification = narrative;
    if (imported && diagnoses.length > 1 && row.justification === narrative) row.justification = '';
  }
  const primary = diagnoses.findIndex(row => row.isPrimary);
  if (primary > 0) diagnoses.unshift(...diagnoses.splice(primary, 1));
  diagnoses.forEach((row, index) => { row.isPrimary = index === 0; });
  return { diagnoses, legacyDiagnosisNarrative: narrative && !tagged && !diagnoses.some(row => row.justification === narrative) ? narrative : '' };
}

function primaryJustification() {
  return model.value?.diagnoses[0]?.justification.trim() || '';
}

function setPrimary(index) {
  const rows = model.value.diagnoses;
  rows.unshift(...rows.splice(index, 1));
  rows.forEach((row, i) => { row.isPrimary = i === 0; });
}
function moveDx(index, delta) {
  const rows = model.value.diagnoses;
  const next = index + delta;
  if (next < 1 || next >= rows.length) return;
  const [item] = rows.splice(index, 1);
  rows.splice(next, 0, item);
}
function removeDiagnosis(index) {
  model.value.diagnoses.splice(index, 1);
  if (model.value.diagnoses.length) setPrimary(0);
}
function isNewDiagnosis(row) {
  if (inPage.value && row.code === 'R69') return !model.value?.diagnoses.length;
  if (inPage.value && row.code === 'Z03.89' && model.value?.assessmentFirst) return false;
  return !model.value?.diagnoses.some(d => d.icd10Code === row.code);
}
function addChartDiagnosis(diagnosis) {
  diagnosisQuery.value = '';
  if (!model.value || !isNewDiagnosis(diagnosis)) return;
  if (diagnosis.code === 'R69' && inPage.value) {
    model.value.assessmentFirst = true;
    return;
  }
  model.value.diagnoses.push({
    icd10Code: diagnosis.code,
    description: diagnosis.description,
    justification: '',
    isPrimary: model.value.diagnoses.length === 0
  });
}

function addGoal() {
  if (!model.value) return;
  model.value.goals.push({
    editorKey: ++editorKey,
    goalText: '',
    durationMonths: null,
    durationLabel: null,
    parsedDateHint: null,
    projectedCompletion: null,
    objectives: []
  });
}

function addObjective(gi) {
  model.value.goals[gi].objectives.push({
    editorKey: ++editorKey,
    objectiveText: '',
    scaleCurrent: null,
    scaleTarget: null,
    scaleDirection: null,
    measurementMethod: DEFAULT_MEASUREMENT_METHOD,
    scaleNeedsRewrite: true,
    projectedCompletion:'', durationMonths:null, skipScale:false, scaleExemption:'', kioskPrompt:'', kioskPromptOther:'',
    interventions: [],
    pendingSuggestion: null,
    showParamEditor: false,
    paramInstructions: '',
    lastRewriteNote: ''
  });
}

function toggleParamEditor(gi, oi) {
  const o = model.value?.goals?.[gi]?.objectives?.[oi];
  if (!o) return;
  o.showParamEditor = !o.showParamEditor;
}

function applySuggestionToObjective(o, suggestion) {
  if (!o || !suggestion) return;
  o.objectiveText = suggestion.objectiveText;
  o.scaleCurrent = suggestion.scaleCurrent;
  o.scaleTarget = suggestion.scaleTarget;
  o.scaleDirection = suggestion.scaleDirection;
  o.measurementMethod = DEFAULT_MEASUREMENT_METHOD;
  o.scaleNeedsRewrite = !isObjectiveScaleValid(o.scaleCurrent, o.scaleTarget);
  o.pendingSuggestion = null;
  o.showParamEditor = false;
  o.paramInstructions = '';
  o.lastRewriteNote = `Updated ${suggestion.scaleCurrent} → ${suggestion.scaleTarget} (${suggestion.scaleDirection})${
    suggestion.source === 'heuristic' ? ' · offline fallback' : ''
  }. ${suggestion.explanation || ''}`.trim();
}

async function suggestRewrite(gi, oi, { withParams = false } = {}) {
  const o = model.value?.goals?.[gi]?.objectives?.[oi];
  if (!o || !String(o.objectiveText || '').trim()) return;
  const instructions = withParams ? String(o.paramInstructions || '').trim() : '';
  if (withParams && !instructions) {
    error.value = 'Enter parameters for the AI rewrite first.';
    return;
  }
  const request = startPlanSuggestion();
  if (!request) return;
  const snapshot = JSON.stringify(draftPayload());
  rewriteKey.value = `${gi}-${oi}`;
  error.value = '';
  try {
    const res = await requestPlanSuggestion(
      request,
      '/medical-billing/treatment-plans/normalize-objective',
      {
        agencyId: Number(props.agencyId),
        clientId: Number(props.clientId),
        objectiveText: o.objectiveText,
        clinicianInstructions: instructions || undefined,
        ...(props.guidedImportReview ? { anchorsOnly: true } : {})
      });
    if (activeSuggestion.value !== request) return;
    if (snapshot !== JSON.stringify(draftPayload())) throw new Error('The plan changed while Narriva was working. Request suggestions for the updated plan.');
    const suggestion = res?.data?.suggestion || null;
    if (!suggestion) {
      error.value = 'Could not generate a suggestion for this objective.';
      return;
    }
    if (props.guidedImportReview) {
      o.pendingSuggestion = suggestion;
    } else {
      applySuggestionToObjective(o, suggestion);
      aiContentUsed.value = true;
    }
  } catch (e) {
    if (activeSuggestion.value === request) error.value = e.response?.data?.error?.message || e.message || 'AI suggestion failed';
  } finally {
    endPlanSuggestion(request);
  }
}

watch(() => guidedItem.value?.item, objective => {
  const step = guidedItem.value;
  if (!objective || manualOnly.value || objective === step.goal || objective.skipScale || !objective.objectiveText.trim()
    || !objectiveNeedsRewrite(objective) || objective.pendingSuggestion || objective.lastRewriteNote) return;
  const gi = model.value.goals.indexOf(step.goal);
  const oi = step.goal.objectives.indexOf(objective);
  void suggestRewrite(gi, oi);
});

function draftPayload(goals = model.value.goals) {
  return {
    ...Object.fromEntries(['effectiveDate','presentingProblem','prescribedFrequency','dischargePlan','diagnoses','legacyDiagnosisNarrative','assessmentFirst','diagnosisDeferralReason'].map(field=>[field,model.value[field]])),
    planAidId: model.value.planAidId,
    diagnosticJustification: primaryJustification(),
    manualOnly: manualOnly.value,
    aiContentUsed: aiContentUsed.value,
    dischargeNeedsReview: dischargeNeedsReview.value,
    dischargeReviewDeferred: dischargeDismissed.value,
    goals: goals.map(goal=>({
      goalText:goal.goalText, durationMonths:goal.durationMonths, projectedCompletion:goal.projectedCompletion, reviewStatus:goal.reviewStatus,
      objectives:goal.objectives.map(o=>({
        objectiveText:o.objectiveText, scaleCurrent:o.scaleCurrent ?? null, scaleTarget:o.scaleTarget ?? null, scaleDirection:o.scaleDirection,
        skipScale:o.skipScale, scaleExemption:o.skipScale?o.scaleExemption:'', projectedCompletion:o.projectedCompletion || (o.targetDateNeedsReview ? null : goal.projectedCompletion) || null,
        durationMonths:o.durationMonths, kioskPrompt:o.kioskPrompt, kioskPromptOther:planAuthoring.value && !includeOtherQuestions.value ? '' : o.kioskPromptOther,
        interventions:o.interventions, reviewStatus:o.reviewStatus
      }))
    }))
  };
}

async function runNarrivaPlan(gi, oi, revisionInstructions = '') {
  if (!model.value || suggestingPlan.value || rewriteKey.value || saving.value) return;
  const single = gi != null;
  const selected = single ? model.value.goals[gi]?.objectives[oi] : null;
  const working = model.value;
  const selectedGoals = single ? [{...working.goals[gi],objectives:[selected]}] : working.goals;
  const payload = draftPayload(selectedGoals);
  const includeOther = includeOtherQuestions.value;
  const snapshot = JSON.stringify(payload);
  const run = editScope;
  const request = startPlanSuggestion();
  if (!request) return;
  suggestingPlan.value = !single;
  rewriteKey.value = single ? `${gi}-${oi}` : '';
  error.value = '';
  draftNotice.value = '';
  try {
    const {data}=await requestPlanSuggestion(request, '/medical-billing/treatment-plans/narriva-suggestions',{
      agencyId:Number(props.agencyId),clientId:Number(props.clientId),planId:loadedPlanId.value,chartDraft:usesChartDraft.value,
      sourceIntakeNoteId: props.sourceIntakeNoteId || undefined, draft:payload, includeOther, completePlan:!single, revisionInstructions
    });
    if (activeSuggestion.value !== request || run!==editScope || model.value!==working || (single && working.goals[gi]?.objectives[oi]!==selected)) return;
    if (JSON.stringify(draftPayload(selectedGoals))!==snapshot || includeOtherQuestions.value!==includeOther) throw new Error('The draft changed while Narriva was working. Request suggestions again for the updated text.');
    const proposal = data?.proposal || {};
    suggestionSources.value = Array.isArray(data?.sources) ? data.sources : [];
    const revisionRefs = Array.from(revisionInstructions.matchAll(/\b(?:goal|objective)\s+(\d+(?:\.\d+)?)/gi), match=>match[1]);
    const goals = single ? selectedGoals : working.goals;
    for (const goalSuggestion of proposal.goals || []) {
      const index = Number(goalSuggestion.ref) - 1;
      if (single || !Number.isInteger(index) || index < 0 || index > Math.max(2, goals.length - 1)) continue;
      while (goals.length <= index) addGoal();
      if (!goals[index].goalText.trim() && goalSuggestion.goalText) {
        goals[index].goalText = withoutReviewPreamble(goalSuggestion.goalText);
        goals[index].reviewStatus = 'pending';
      }
    }
    for (const suggestion of proposal.objectives || []) {
      const [goalIndex, objectiveIndex] = String(suggestion.ref).split('.').map(value=>Number(value)-1);
      const goal = goals[goalIndex];
      if (!goal || !Number.isInteger(objectiveIndex) || objectiveIndex < 0 || objectiveIndex > goal.objectives.length) continue;
      if (!goal.objectives[objectiveIndex] && !single && suggestion.objectiveText) addObjective(goalIndex);
      const o = goal.objectives[objectiveIndex];
      if (!o) continue;
      const reviseObjective = !revisionRefs.length || revisionRefs.includes(String(goalIndex+1)) || revisionRefs.includes(suggestion.ref);
      if (suggestion.objectiveText && (single || reviseObjective || !o.objectiveText.trim())) {
        o.originalText ||= o.objectiveText;
        const duration = o.durationMonths || goal.durationMonths;
        o.objectiveText = duration ? setObjectiveCompletionTime(suggestion.objectiveText, duration) : suggestion.objectiveText;
      }
      if (!o.originalText && suggestion.skipScale) o.skipScale = true;
      if (!o.skipScale) {
        if (!scoreEntered(o.scaleTarget) && scoreEntered(suggestion.target) && Number(suggestion.target)!==Number(o.scaleCurrent)) o.scaleTarget=suggestion.target;
        o.kioskPrompt ||= suggestion.clientQuestion || '';
        o.kioskPromptOther = includeOther ? o.kioskPromptOther || suggestion.otherQuestion || '' : '';
        // Suggested target text is never evidence of a starting score.
        o.scaleEdited = true;
        onScaleEdit(o);
      }
      if (!o.projectedCompletion && !o.targetDateNeedsReview) {
        o.durationMonths ||= goal.durationMonths || suggestion.durationMonths;
        o.projectedCompletion = goal.projectedCompletion || completionDateFromDurationMonths(o.durationMonths, working.effectiveDate) || '';
      }
      o.interventions=[...new Set([...(o.interventions || []),...(suggestion.interventions || [])])];
      o.reviewStatus = 'pending';
    }
    if (!single && !working.dischargePlan.trim()) {
      working.dischargePlan = withoutReviewPreamble(proposal.dischargePlan);
      dischargeBasis.value = goalStructure.value;
    }
    aiContentUsed.value=true;
    draftNotice.value = working.assessmentFirst
      ? 'Review the assessment objectives and how you will measure completion.'
      : 'Review the proposed plan and enter any missing baselines before signing.';
    return true;
  } catch(e) {
    if (activeSuggestion.value === request) error.value=e.response?.data?.error?.message || e.message || 'Narriva suggestions are unavailable.';
  } finally {
    endPlanSuggestion(request);
  }
}

async function suggestDischarge() {
  if (!model.value) return;
  const request = startPlanSuggestion();
  if (!request) return;
  const snapshot = JSON.stringify(draftPayload());
  suggestingDischarge.value = true;
  error.value = '';
  try {
    const res = await requestPlanSuggestion(
      request,
      '/medical-billing/treatment-plans/suggest-discharge',
      {
        agencyId: Number(props.agencyId),
        clientId: Number(props.clientId),
        presentingProblem: model.value.presentingProblem || '',
        prescribedFrequency: model.value.prescribedFrequency || '',
        diagnoses: model.value.diagnoses || [],
        goals: model.value.goals.map(g => ({ goalText: g.goalText, objectives: g.objectives.map(o => ({ objectiveText: o.objectiveText })) }))
      });
    if (activeSuggestion.value !== request) return;
    if (snapshot !== JSON.stringify(draftPayload())) throw new Error('The plan changed while Narriva was working. Request suggestions for the updated plan.');
    const suggestion = res?.data?.suggestion;
    if (!suggestion?.dischargePlan) {
      error.value = 'Could not generate discharge criteria.';
      return;
    }
    model.value.dischargePlan = suggestion.dischargePlan;
    dischargeBasis.value = goalStructure.value;
    dischargeDismissed.value = false;
    aiContentUsed.value = true;
  } catch (e) {
    if (activeSuggestion.value === request) error.value = e.response?.data?.error?.message || e.message || 'Discharge suggestion failed';
  } finally {
    endPlanSuggestion(request);
  }
}

function approveSuggestion(gi, oi) {
  const o = model.value?.goals?.[gi]?.objectives?.[oi];
  const s = o?.pendingSuggestion;
  if (!o || !s) return;
  applySuggestionToObjective(o, s);
}

function discardSuggestion(gi, oi) {
  const o = model.value?.goals?.[gi]?.objectives?.[oi];
  if (o) o.pendingSuggestion = null;
}

async function parseText(text) {
  parsing.value = true;
  error.value = '';
  try {
    const res = await api.post(
      '/medical-billing/treatment-plans/parse',
      {
        agencyId: Number(props.agencyId),
        clientId: Number(props.clientId),
        text
      },
      { skipGlobalLoading: true }
    );
    const parsed = res?.data?.parsed || {};
    sourceDates.value = parsed.dateReview || null;
    datesReviewed.value = false;
    const diagnoses = parsed.diagnoses?.map((row, index) => ({ ...row, isPrimary: index === (parsed.primaryDiagnosisIndex || 0) })) || [];
    const diagnosisFields = diagnoses.length ? planDiagnosisFields(diagnoses, parsed.diagnosticJustification, { imported: true }) :
      { diagnoses: model.value?.diagnoses || [], legacyDiagnosisNarrative: parsed.diagnosticJustification || model.value?.legacyDiagnosisNarrative || '' };
    model.value = reactive({
      planAidId: model.value?.planAidId,
      effectiveDate: parsed.effectiveDate || '',
      sourceReviewSchedule: parsed.sourceReviewSchedule || null,
      presentingProblem: parsed.presentingProblem || model.value?.presentingProblem || '',
      prescribedFrequency: parsed.prescribedFrequency || model.value?.prescribedFrequency || '',
      dischargePlan: parsed.dischargePlan || model.value?.dischargePlan || '',
      ...diagnosisFields,
      goals: (parsed.goals || []).map(g => mapGoal(g, parsed.effectiveDate || model.value?.effectiveDate || todayIsoDate()))
    });
    if (!model.value.goals.length) addGoal();
    if (!String(model.value.dischargePlan || '').trim()) {
      error.value = 'Discharge criteria / planning is missing — use Suggest discharge criteria before saving.';
    }
  } catch (e) {
    error.value = e.response?.data?.error?.message || e.message || 'Parse failed';
  } finally {
    parsing.value = false;
  }
}

async function parse() {
  await parseText(pasteText.value);
}

function applyRenewalChange(goal, objective) {
  if (objective.suggestedObjective) {
    objective.originalText ||= objective.objectiveText;
    objective.objectiveText = objective.suggestedObjective;
  }
  objective.interventions = [...new Set([...objective.interventions, ...objective.suggestedInterventions])];
  objective.renewalRecommendation = '';
  objective.reviewStatus = 'edited';
}

function applyAllRenewalChanges() {
  for (const goal of model.value.goals) {
    for (const objective of goal.objectives) {
      if (objective.renewalRecommendation && (objective.suggestedObjective || objective.suggestedInterventions.length)) applyRenewalChange(goal, objective);
    }
  }
}

async function runUpdaterPropose() {
  if (providerNarrative.value.trim()) return reviseSelectedGoals();
  if (!model.value || proposingUpdate.value) return;
  const scope = editScope;
  const existingSourceDate = sourceEffectiveDate.value;
  const request = startPlanSuggestion();
  if (!request) return;
  const snapshot = JSON.stringify(draftPayload());
  proposingUpdate.value = true;
  error.value = '';
  changeSummary.value = '';
  try {
    const currentPlan = model.value
      ? {
          presentingProblem: model.value.presentingProblem,
          prescribedFrequency: model.value.prescribedFrequency,
          dischargePlan: model.value.dischargePlan,
          planAidId: model.value.planAidId,
    diagnosticJustification: primaryJustification(),
          diagnoses: model.value.diagnoses,
          goals: model.value.goals,
          effectiveDate: model.value.effectiveDate
        }
      : props.initialPlan;
    const res = await requestPlanSuggestion(
      request,
      '/medical-billing/treatment-plans/propose-update',
      {
        agencyId: Number(props.agencyId),
        clientId: Number(props.clientId),
        currentPlan: { ...currentPlan, id: props.planId || loadedPlanId.value },
        providerNarrative: providerNarrative.value || '',
        pasteRewriteSource: pasteText.value || '',
        progressExcerpt: props.progressExcerpt || '',
        renewalReason: props.renewalReason || ''
      });
    if (scope !== editScope) return;
    if (activeSuggestion.value !== request) return;
    if (snapshot !== JSON.stringify(draftPayload())) throw new Error('The plan changed while Narriva was working. Request suggestions for the updated plan.');
    const proposed = res?.data?.proposed;
    if (!proposed) throw new Error('No update proposal returned');
    const diagnoses = model.value.diagnoses;
    const legacyDiagnosisNarrative = model.value.legacyDiagnosisNarrative;
    applyPlanRecord({ ...proposed, aiGenerated: res?.data?.aiUsed === true, planDiagnoses: diagnoses, diagnostic_justification: primaryJustification() });
    model.value.legacyDiagnosisNarrative = legacyDiagnosisNarrative;
    sourceEffectiveDate.value = existingSourceDate;
    changeSummary.value = String(res?.data?.changeSummary || '').trim();
    if (res?.data?.aiUsed) {
      aiContentUsed.value = true;
      }
  } catch (e) {
    if (activeSuggestion.value === request) error.value = e.response?.data?.error?.message
      || (e.message === 'Network Error' ? 'The connection closed before Narriva returned suggestions. Your saved draft is unchanged. Retry or continue editing manually.' : e.message)
      || 'Could not propose treatment plan update';
  } finally {
    endPlanSuggestion(request);
  }
}

function applyRequestedObjective(target, suggestion, goal) {
  if (!target || !suggestion?.objectiveText) return;
  const months=suggestion.durationMonths || target.durationMonths || goal.durationMonths;
  if(scoreEntered(suggestion.target) && Number(suggestion.target)!==Number(target.scaleCurrent))target.scaleTarget=suggestion.target;
  Object.assign(target,{objectiveText:withoutReviewPreamble(suggestion.objectiveText),reviewStatus:'pending',
    interventions:suggestion.interventions?.length ? [...suggestion.interventions] : [...(target.interventions || [])],
    durationMonths:months,projectedCompletion:completionDateFromDurationMonths(months,model.value.effectiveDate) || target.projectedCompletion || '',
    kioskPrompt:suggestion.clientQuestion || target.kioskPrompt,
    kioskPromptOther:includeOtherQuestions.value ? suggestion.otherQuestion || target.kioskPromptOther : ''});
}
async function reviseSelectedGoals(entirePlan) {
  if (!model.value || activeSuggestion.value) return;
  const working = model.value;
  const selected = entirePlan ? working.goals : working.goals.filter(goal => revisionGoalKeys.value.includes(goal.editorKey));
  if (!selected.length || (!entirePlan && !providerNarrative.value.trim())) {error.value='Choose the goals to update and describe the changes first.';return;}
  const snapshot=JSON.stringify(draftPayload()),scope=editScope,request=startPlanSuggestion();
  if(!request)return;
  error.value='';suggestingPlan.value=true;
  try {
    const {data}=await requestPlanSuggestion(request,'/medical-billing/treatment-plans/narriva-suggestions',{
      agencyId:Number(props.agencyId),clientId:Number(props.clientId),planId:loadedPlanId.value,chartDraft:usesChartDraft.value,
      sourceIntakeNoteId:props.sourceIntakeNoteId || props.initialPlan?.sourceIntakeNoteId || undefined,
      draft: draftPayload(selected), action: entirePlan ? 'rewrite_plan' : 'update_goal',
      includeOther: includeOtherQuestions.value, revisionInstructions: entirePlan ? '' : providerNarrative.value.trim()
    });
    if(activeSuggestion.value!==request || scope!==editScope || working!==model.value)return;
    if(snapshot!==JSON.stringify(draftPayload()))throw new Error('The plan changed while Narriva was working. Submit your selected changes again.');
    const proposal=data?.proposal || {};
    // Validate the entire response before touching any selected goal.
    for(let index=0;index<selected.length;index++){
      const objectives = selected[index].objectives.length || Number(entirePlan);
      if (!proposal.goals?.some(goal => String(goal.ref) === String(index + 1) && goal.goalText?.trim())
        || Array.from({ length: objectives }, (_, oi) => `${index + 1}.${oi + 1}`).some(ref =>
          !proposal.objectives?.some(row => String(row.ref) === ref && row.objectiveText?.trim()))) {
        throw new Error('Narriva did not return every requested goal and objective. Retry or edit the plan directly.');
      }
    }
    selected.forEach((goal,index)=>{
      goal.goalText=withoutReviewPreamble(proposal.goals.find(row=>String(row.ref)===String(index+1)).goalText);
      goal.reviewStatus='pending';
      if (entirePlan && !goal.objectives.length) addObjective(working.goals.indexOf(goal));
      goal.objectives.forEach((objective,oi)=>applyRequestedObjective(objective,proposal.objectives?.find(row=>String(row.ref)===`${index+1}.${oi+1}`),goal));
    });
    if (entirePlan && proposal.dischargePlan?.trim()) {
      working.dischargePlan = withoutReviewPreamble(proposal.dischargePlan);
      dischargeBasis.value = goalStructure.value;
    }
    suggestionSources.value = Array.isArray(data?.sources) ? data.sources : [];
    aiContentUsed.value = true;
    draftNotice.value = entirePlan
      ? 'Narriva updated the plan. Review the goals, objectives, and discharge criteria before signing.'
      : 'Review the updated goals and objectives before signing.';
  } catch(e){if(activeSuggestion.value===request)error.value=e.response?.data?.error?.message || e.message || 'Could not revise the selected goals.';}
  finally{endPlanSuggestion(request);}
}

const ratingQuestionKey = ref(null), ratingQuestionError = ref(null);
async function suggestClientRatingQuestion(goal, objective) {
  if (objective.kioskPrompt.trim()) return;
  const request = startPlanSuggestion();
  if (!request) return;
  const scope = editScope;
  const snapshot = JSON.stringify(draftPayload());
  ratingQuestionKey.value = objective.editorKey;
  ratingQuestionError.value = null;
  try {
    const { data } = await requestPlanSuggestion(request, '/medical-billing/treatment-plans/narriva-suggestions', {
      agencyId: Number(props.agencyId), clientId: Number(props.clientId), planId: loadedPlanId.value,
      chartDraft: usesChartDraft.value, draft: draftPayload([{ ...goal, objectives: [objective] }]),
      action: 'update_objective',
      revisionInstructions: 'Write one plain-language client check-in question asking for a 1–10 rating. Match the objective and goal and keep the meaning of 1 and 10.'
    });
    if (scope !== editScope || activeSuggestion.value !== request || objective.kioskPrompt.trim()) return;
    if (snapshot !== JSON.stringify(draftPayload())) throw new Error('The plan changed. Request a question using the updated objective.');
    const question = data?.proposal?.objectives?.find(row => row.ref === '1.1')?.clientQuestion?.trim();
    if (!question) throw new Error('Narriva did not return a client rating question.');
    objective.kioskPrompt = question;
    aiContentUsed.value = true;
    markEdited(objective);
  } catch (failure) {
    if (scope === editScope && activeSuggestion.value === request) {
      ratingQuestionError.value = { key: objective.editorKey, message: failure.response?.data?.error?.message || failure.message };
    }
  } finally {
    if (ratingQuestionKey.value === objective.editorKey) ratingQuestionKey.value = null;
    endPlanSuggestion(request);
  }
}

async function applyPlanAction() {
  const action = planAction.value;
  const instructions = actionInstructions.value.trim();
  if (!action || !instructions || suggestingPlan.value || !model.value) return;
  const { type, goal, objective } = action;
  const working = model.value;
  const sourceGoal = goal || { goalText: '', objectives: [] };
  const sourceObjective = objective || { objectiveText: '', interventions: [],
    skipScale: working.goals.flatMap(row => row.objectives).filter(row => !row.skipScale).length >= 2 };
  const goals = [{ ...sourceGoal, objectives: type === 'update_goal' ? sourceGoal.objectives : [sourceObjective] }];
  if (!goals[0].objectives.length) goals[0].objectives = [sourceObjective];
  const snapshot = JSON.stringify(draftPayload());
  const scope = editScope;
  const request = startPlanSuggestion();
  if (!request) return;
  suggestingPlan.value = true;
  error.value = '';
  try {
    const { data } = await requestPlanSuggestion(request, '/medical-billing/treatment-plans/narriva-suggestions', {
      agencyId: Number(props.agencyId), clientId: Number(props.clientId),
      planId: loadedPlanId.value, chartDraft: usesChartDraft.value,
      sourceIntakeNoteId: props.sourceIntakeNoteId || undefined, draft: draftPayload(goals),
      action: type, includeOther: includeOtherQuestions.value, revisionInstructions: instructions
    });
    if (activeSuggestion.value !== request || scope !== editScope || planAction.value !== action || model.value !== working) return;
    if (snapshot !== JSON.stringify(draftPayload())) throw new Error('The plan changed while Narriva was working. Submit the request again.');
    const proposal = data?.proposal;
    const title = proposal?.goals?.find(item => item.ref === '1')?.goalText;
    const suggestion = proposal?.objectives?.find(item => item.ref === '1.1');
    if ((type === 'add_goal' || type === 'update_goal') && !title) throw new Error('Narriva did not return a goal. Try a more specific request.');
    if (type !== 'update_goal' && !suggestion?.objectiveText) throw new Error('Narriva did not return an objective. Try a more specific request.');
    const targetGoal = goal || mapGoal({ goalText: title, reviewStatus: 'pending', durationMonths: suggestion.durationMonths, objectives: [] }, working.effectiveDate);
    if (type === 'update_goal') {
      targetGoal.goalText = withoutReviewPreamble(title);
      targetGoal.reviewStatus = 'pending';
      targetGoal.objectives.forEach((item,index)=>applyRequestedObjective(item,proposal.objectives?.find(row=>String(row.ref)===`1.${index+1}`),targetGoal));
    } else {
      const targetObjective = objective || mapGoal({ objectives: [{}] }, working.effectiveDate).objectives[0];
      const months = suggestion.durationMonths || targetObjective.durationMonths || targetGoal.durationMonths;
      const durationChanged = !!suggestion.durationMonths && Number(suggestion.durationMonths) !== Number(targetObjective.durationMonths || targetGoal.durationMonths);
      Object.assign(targetObjective, {
        objectiveText: withoutReviewPreamble(suggestion.objectiveText),
        reviewStatus: 'pending',
        skipScale: sourceObjective.skipScale === true,
        scaleTarget: scoreEntered(suggestion.target) ? suggestion.target : targetObjective.scaleTarget,
        kioskPrompt: suggestion.clientQuestion || targetObjective.kioskPrompt,
        kioskPromptOther: suggestion.otherQuestion || targetObjective.kioskPromptOther,
        durationMonths: months,
        projectedCompletion: (!durationChanged && targetObjective.projectedCompletion) || completionDateFromDurationMonths(months, working.effectiveDate) || '',
        interventions: [...new Set([...targetObjective.interventions, ...(suggestion.interventions || [])])],
        scaleEdited: true
      });
      onScaleEdit(targetObjective);
      if (!objective) targetGoal.objectives.push(targetObjective);
    }
    if (!goal) working.goals.push(targetGoal);
    suggestionSources.value = Array.isArray(data?.sources) ? data.sources : [];
    aiContentUsed.value = true;
    planAction.value = null;
    await nextTick();
    jumpToSection('goals', objective ? `objective-${objective.editorKey}-text` : `goal-${targetGoal.editorKey}-text`);
  } catch (e) {
    if (activeSuggestion.value === request) error.value = e.response?.data?.error?.message || e.message || 'Narriva could not complete this request.';
  } finally {
    endPlanSuggestion(request);
  }
}


async function loadPlan() {
  const initial = props.initialPlan;
  if (props.mode !== 'update' && initial?.goals && (props.guidedImportReview ? initial.chartDraft : (
    !String(initial.source_tool_id || '').startsWith('client_records_import:') || initial.recordsImportSource
  ))) {
    applyPlanRecord(props.initialPlan);
    return;
  }
  const pid = Number(props.planId || props.initialPlan?.id || 0);
  if (!pid) return;
  const scope = editScope;
  loadingPlan.value = true;
  error.value = '';
  try {
    const res = await api.get(`/medical-billing/treatment-plans/${pid}`, {
      params: {
        agencyId: Number(props.agencyId),
        clientId: Number(props.clientId)
      },
      skipGlobalLoading: true
    });
    if (scope === editScope) applyPlanRecord(res?.data?.plan);
  } catch (e) {
    if (scope === editScope) error.value = e.response?.data?.error?.message || e.message || 'Could not load treatment plan';
  } finally {
    if (scope === editScope) loadingPlan.value = false;
  }
}

const savedDraftFingerprint = ref('');
const workingDraftFingerprint = computed(() => model.value ? JSON.stringify(draftPayload()) : '');
const unsavedChanges = computed(() => props.open && !loadingPlan.value && !!savedDraftFingerprint.value && !!workingDraftFingerprint.value
  && workingDraftFingerprint.value !== savedDraftFingerprint.value);

watch([workingDraftFingerprint, savedDraftFingerprint], (_, __, onCleanup) => {
  if (!props.open || !usesChartDraft.value || !loadedPlanId.value || !unsavedChanges.value) return;
  const timer = setTimeout(() => { void save({ finalize: false, autosave: true }); }, 1800);
  onCleanup(() => clearTimeout(timer));
}, { flush: 'post' });

function exitEditor(event) {
  if (saving.value) return;
  if (unsavedChanges.value && !window.confirm('This treatment plan has unsaved changes. Leave the editor?')) return;
  emit(event);
}

function warnAboutUnsavedPlan(event) {
  if (!props.open || !unsavedChanges.value) return;
  event.preventDefault();
  event.returnValue = '';
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', warnAboutUnsavedPlan);
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warnAboutUnsavedPlan));
}

watch(
  () => [props.open,props.clientId,props.agencyId,props.planId],
  ([open]) => {
    editScope++;
    cancelPlanSuggestion();
    savedDraftFingerprint.value = '';
    if (!open) return;
    pasteText.value = props.initialText || '';
    providerNarrative.value = '';
    revisionGoalKeys.value = [];
    changeSummary.value = '';
    model.value = null;
    importedSourceText.value = '';
    error.value = '';
    planAction.value = null;
    manualOnly.value = false;
    dischargeBasis.value = '';
    dischargeDismissed.value = false;
    diagnosisQuery.value = '';
    planIntakeStatus.value = '';
    suggestionSources.value = [];
    const authoringContext = contextForOpen = loadPlanIntakeStatus(editScope);
    attemptedFinalize.value = false;
    enteringMonths.value = false;
    bulkDurationMonths.value = 0;
    saving.value = false;
    finalizing.value = false;
    rewriteKey.value = '';
    draftNotice.value = '';
    draftRevision.value = 0;
    usesChartDraft.value = false;
    suggestingPlan.value = false;
    proposingUpdate.value = false;
    includeOtherQuestions.value = false;
    loadedPlanId.value = null;
    importedDraftId.value = null;
    isChartImport.value = false;
    aiContentUsed.value = !!props.initialPlan?.aiGenerated;
    if (isUpdaterMode.value || isDraftEditor.value) {
      const scope = editScope;
      const loading=loadPlan();
      const initialDiagnoses=JSON.stringify(model.value?.diagnoses);
      void Promise.all([loading, authoringContext]).then(([, context]) => {
        if (scope !== editScope) return;
        if (context?.diagnoses?.length && model.value && !props.planId && !props.initialPlan?.id
            && !props.initialPlan?.recordsImportSource && !props.initialText && !isUpdaterMode.value
            && JSON.stringify(model.value.diagnoses)===initialDiagnoses) {
          const carried=planDiagnosisFields(context.diagnoses).diagnoses;
          const existingCodes=new Set(carried.map(row=>row.icd10Code));
          model.value.diagnoses=[...carried,...model.value.diagnoses.filter(row=>!existingCodes.has(row.icd10Code)).map(row=>({...row,isPrimary:false}))];
        }
        if (isUpdaterMode.value && context && model.value && !usesChartDraft.value && (!manualOnly.value || !model.value.diagnoses.length)) {
          if (typeof context.presentingProblem === 'string') model.value.presentingProblem = context.presentingProblem;
          if (context.diagnosesExplicitlySet || context.diagnoses?.length) model.value.diagnoses = planDiagnosisFields(context.diagnoses || []).diagnoses;
        }
        if (!manualOnly.value) savedDraftFingerprint.value = workingDraftFingerprint.value;
        if (!manualOnly.value && !guidedPlanReview.value && props.sourceIntakeNoteId && !props.planId && !props.initialPlan?.goals?.some(goal => goal.goalText?.trim())) {
          void runNarrivaPlan();
        }
        // Opening is a read. Requesting suggestions is an explicit author action;
        // it must never replace a resumed revision or make an unchanged plan dirty.
      });
    } else if (pasteText.value.trim()) {
      parse();
    }
  }, {immediate:true}
);

const goalsMissingDuration=computed(()=>(model.value?.goals||[]).map((g,i)=>({goal:g,index:i+1})).filter(({goal})=>!(planAuthoring.value && goal.objectives.length && goal.objectives.every(o=>o.projectedCompletion)) && (!Number.isInteger(Number(goal.durationMonths))||Number(goal.durationMonths)<1||Number(goal.durationMonths)>36)).map(({index})=>index));
const finalizationIssues = computed(() => {
  if (!model.value) return [];
  const draft = draftPayload();
  const issues = [];
  const add = (section, message, field = section) => issues.push({ section, message, field });
  for (const {objective,number} of conflictingTargets.value) {
    if (!objective.projectedCompletion || objective.projectedCompletion < draft.effectiveDate)
      add('overview', 'Choose the target date for objective '+number+'.', 'effective-date');
  }
  if (sourceDates.value?.warnings?.length && !datesReviewed.value) add('overview','Review and confirm the source dates.','effective-date');
  if (!draft.effectiveDate) add('overview', 'Choose an effective date.', 'effective-date');
  if (planAuthoring.value && !draft.presentingProblem.trim()) add('overview', 'Enter the presenting problem.', 'presenting-problem');
  if (planAuthoring.value && !draft.diagnoses.length) {
    if (!draft.assessmentFirst) add('diagnoses', 'Select a diagnosis or document why diagnosis is deferred.', 'diagnosis-search');
    else if (!String(draft.diagnosisDeferralReason || '').trim()) add('diagnoses', 'Document why diagnosis is deferred and what assessment is still needed.', 'diagnosis-deferred');
  }
  if (inPage.value) for (const diagnosis of draft.diagnoses) {
    if (/^F43\.2/.test(diagnosis.icd10Code) && diagnosis.stressorEventMonth && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(diagnosis.stressorEventMonth || '') || diagnosis.stressorEventMonth > draft.effectiveDate?.slice(0,7))) add('diagnoses', `Enter the precipitating month and year for ${diagnosis.icd10Code}.`, `month-${diagnosis.icd10Code}`);
    if (!diagnosis.justification.trim()) add('diagnoses', `Enter clinical justification for ${diagnosis.icd10Code}.`, `dx-${diagnosis.icd10Code}`);
  }
  if (!draft.goals.length) add('goals', 'Add a treatment goal.', 'add-goal');
  for (const [gi, goal] of draft.goals.entries()) {
    const row = model.value.goals[gi];
    const field = `goal-${row.editorKey}`;
    if (!goal.goalText.trim()) add('goals', `Enter the title for goal ${gi+1}.`, `${field}-text`);
    if (goal.reviewStatus === 'pending' || (guidedPlanReview.value && !reviewed(goal)) || (props.guidedImportReview && !guidedPlanReview.value && !manualOnly.value && goal.reviewStatus !== 'accepted')) add('goals', `Accept, edit, or remove goal ${gi+1}.`, `${field}-accept`);
    if (goalsMissingDuration.value.includes(gi + 1)) add('goals', `Choose a duration for goal ${gi+1}.`, `${field}-duration`);
    if (!goal.objectives.length) add('goals', `Add an objective to goal ${gi+1}.`, `${field}-add`);
    for (const [oi, objective] of goal.objectives.entries()) {
      const label = `Objective ${gi+1}.${oi+1}`;
      const target = `objective-${row.objectives[oi].editorKey}`;
      if (!objective.objectiveText.trim()) add('goals', `${label} needs a statement.`, `${target}-text`);
      if (objective.reviewStatus === 'pending' || (guidedPlanReview.value && !reviewed(objective)) || (props.guidedImportReview && !guidedPlanReview.value && !manualOnly.value && objective.reviewStatus !== 'accepted')) add('goals', `Accept, edit, or remove ${label.toLowerCase()}.`, `${target}-accept`);
      if (planAuthoring.value && invalidObjectiveDate(objective, goal)) {
        add('goals', `${label} needs a target date on or after the effective date.`, `${target}-date`);
      }
      if (objective.skipScale && !(guidedPlanReview.value && oi === 0)) {
        if (draft.assessmentFirst && !objective.scaleExemption.trim()) add('goals', `${label} needs a way to measure completion.`, `${target}-measure`);
        continue;
      }
      if (!scoreEntered(objective.scaleCurrent)) add('goals', `${label} needs a baseline from 1 to 10.`, `${target}-baseline`);
      if (invalidTarget(objective)) add('goals', `${label} needs a target from 1 to 10 different from its baseline.`, `${target}-target`);
      if (invalidDirection(objective)) add('goals', `${label} needs a direction that matches the baseline and target.`, `${target}-direction`);
    }
  }
  if (planAuthoring.value && !guidedPlanReview.value && !draft.assessmentFirst && draft.goals.flatMap(goal => goal.objectives).filter(o => !o.skipScale && isObjectiveScaleValid(o.scaleCurrent, o.scaleTarget)).length < 2) {
    add('goals', 'Keep at least two objectives with a complete 1–10 scale.');
  }
  if (planAuthoring.value && !draft.prescribedFrequency.trim()) add('care', 'Select or enter the prescribed frequency.', 'frequency');
  if (!draft.dischargePlan.trim()) add('care', 'Enter the discharge criteria.', 'discharge');
  return issues;
});
const issuesBySection = computed(() => Object.fromEntries(
  planSections.map(({ key }) => [key, finalizationIssues.value.filter(issue => issue.section === key)])
));


function reviewedPlanSignoff() {
  return finalizing.value && finalizationIssues.value.length === 0;
}

async function save({ finalize = true, autosave = false, acknowledge = false } = {}) {
  if (!model.value || saving.value) return;
  const scope = editScope;
  attemptedFinalize.value = finalize;
  error.value = '';
  const firstIssue = finalize ? finalizationIssues.value[0] : null;
  if (firstIssue) {
    await nextTick();
    jumpToSection(firstIssue.section, firstIssue.field);
    return;
  }
  const acknowledgedEventMonths = acknowledge ? missingEventMonths.value.map(d => d.icd10Code) : [];
  if (finalize && inPage.value && missingEventMonths.value.length && !acknowledge) {
    jumpToSection('signature');
    return;
  }
  if (!autosave) cancelPlanSuggestion();
  saving.value = true;
  finalizing.value = !!finalize;
  try {
    if (!autosave) {
      for (const goal of model.value.goals) {
        if (goal.durationMonths) syncGoalCompletion(goal);
        if (planAuthoring.value) {
          const dates = goal.objectives.map(objective => objective.projectedCompletion || goal.projectedCompletion).filter(Boolean).sort();
          goal.projectedCompletion = dates.at(-1) || null;
        }
      }
    }

    const primary = (model.value.diagnoses || []).find((d) => d.isPrimary) || model.value.diagnoses?.[0];
    if (usesChartDraft.value) {
      const draft = draftPayload();
      const fingerprint = JSON.stringify(draft);
      const {data}=await api.put(`/medical-billing/treatment-plans/${loadedPlanId.value}/chart-draft`,{
        agencyId: Number(props.agencyId), clientId: Number(props.clientId), revision: draftRevision.value, draft
      }, { skipGlobalLoading: true });
      if (scope !== editScope) return;
      draftRevision.value = data.revision;
      savedDraftFingerprint.value = fingerprint;
      draftNotice.value='Draft saved.';
      emit('draft-updated', { revision: data.revision, value: data.value || draft });
      if (!finalize) return;
    }
    const asDraft = !finalize;
    const res = await api.post('/medical-billing/treatment-plans', {
      agencyId: Number(props.agencyId),
      clientId: Number(props.clientId),
      title: props.mode === 'generated' ? `${props.initialPlan?.title || 'Generated Treatment Plan'}${asDraft ? ' Draft' : ''}` : (asDraft ? 'Treatment Plan Draft' : (isDraftEditor.value ? 'Treatment Plan' : 'Imported Treatment Plan')),
      status: asDraft ? 'draft' : 'active',
      finalize: !asDraft,
      narrivaRevision:isUpdaterMode.value && !asDraft,
      revisionOfPlanId: isUpdaterMode.value && asDraft && !usesChartDraft.value ? loadedPlanId.value : undefined,
      planAuthoring: planAuthoring.value,
      signPlan: inPage.value && reviewedPlanSignoff(),
      acknowledgedEventMonths,
      sourceIntakeNoteId: props.sourceIntakeNoteId || undefined,
      ...draftPayload(),
      ...(usesChartDraft.value ? {narrivaChartDraft:true,chartDraftPlanId:loadedPlanId.value,draftRevision:draftRevision.value} :
        importedDraftId.value && !asDraft ? {sourceDraftPlanId:importedDraftId.value} : {}),
      reviewedSourceEffectiveDate: datesReviewed.value ? model.value.effectiveDate : null,
      effectiveDate: model.value.effectiveDate || null,
      dischargePlan: model.value.dischargePlan || null,
      presentingProblem: model.value.presentingProblem || null,
      prescribedFrequency: model.value.prescribedFrequency || null,
      planAidId: model.value.planAidId,
      sourceToolId: props.allowImportedDraft ? 'client_creation_record_import' : props.mode === 'generated' ? (props.initialPlan?.sourceToolId || 'note_aid_generated_plan') : (asDraft ? 'narriva_chart_plan_draft' : 'note_aid_plan_import'),
      icd10Code: primary?.icd10Code || null,
      diagnosisDescription: primary?.description || null,
      diagnosticJustification: primaryJustification() || null,
      diagnoses: model.value.diagnoses.map(d => ({ ...d, justification: d.justification.trim() })),
      goals: model.value.goals.map((g, i) => ({
        goalIndex: i + 1,
        goalText: g.goalText,
        reviewStatus: g.reviewStatus,
        durationMonths:g.durationMonths,
        projectedCompletion: g.projectedCompletion || completionDateFromDurationMonths(g.durationMonths, model.value.effectiveDate) || null,
        objectives: (g.objectives || []).map((o, j) => ({
          objectiveIndex: j + 1,
          objectiveText: o.objectiveText,
          scaleCurrent: o.skipScale ? null : o.scaleCurrent,
          scaleTarget: o.skipScale ? null : o.scaleTarget,
          scaleDirection: o.scaleDirection,
          reviewStatus: o.reviewStatus,
          projectedCompletion: o.projectedCompletion || (planAuthoring.value ? g.projectedCompletion : null),
          scaleExemption: o.skipScale ? o.scaleExemption : '',
          skipScale:o.skipScale === true,
          kioskPrompt: o.skipScale ? null : o.kioskPrompt, kioskPromptOther: o.skipScale || (planAuthoring.value && !includeOtherQuestions.value) ? null : o.kioskPromptOther,
          measurementMethod: o.skipScale ? `Alternate measure: ${o.scaleExemption || ''}` : DEFAULT_MEASUREMENT_METHOD,
          interventions: Array.isArray(o.interventions) ? o.interventions : []
        }))
      }))
    });
    if (scope !== editScope) return;
    const plan = res?.data?.plan || null;
    if (asDraft && planAuthoring.value && plan?.id && !usesChartDraft.value) {
      loadedPlanId.value = plan.id;
      usesChartDraft.value = true;
      draftRevision.value = 0;
      const { data } = await api.put(`/medical-billing/treatment-plans/${plan.id}/chart-draft`, {
        agencyId: Number(props.agencyId), clientId: Number(props.clientId), revision: 0, draft: draftPayload()
      });
      if (scope !== editScope) return;
      draftRevision.value = data.revision;
      savedDraftFingerprint.value = workingDraftFingerprint.value;
    }
    emit('saved', plan, { finalized: !!finalize, approval: res?.data?.providerApproval, approvalError: res?.data?.providerApprovalError });
  } catch (e) {
    if (scope !== editScope) return;
    const issue = e.response?.data?.error;
    error.value = issue?.message || e.message || 'Save failed';
    if (issue?.code === 'PLAN_INTAKE_REVIEW') {
      planIntakeStatus.value = issue.intakeStatus || planIntakeStatus.value;
      jumpToSection('diagnoses');
    }
  } finally {
    if (scope === editScope) {
      saving.value = false;
      finalizing.value = false;
    }
  }
}

async function discardDraft() {
  const pid = Number(props.planId || loadedPlanId.value || 0);
  const agencyId = Number(props.agencyId || 0);
  const clientId = Number(props.clientId || 0);
  if (!pid || !agencyId || !clientId || discarding.value) return;
  if (!window.confirm('Discard this treatment plan draft?')) {
    return;
  }
  discarding.value = true;
  error.value = '';
  try {
    await api.post(`/medical-billing/treatment-plans/${pid}/discard`, {
      agencyId,
      clientId
    }, { skipGlobalLoading: true });
    emit('saved', null);
    emit('close');
  } catch (e) {
    error.value = e.response?.data?.error?.message || e.message || 'Discard failed';
  } finally {
    discarding.value = false;
  }
}
</script>

<style scoped>
.na-plan-intake-status{display:grid;gap:8px;margin:12px 0;padding:12px;border-left:4px solid #376b91;background:#edf5fc;color:#183953}
.na-plan-intake-status p{margin:0}
.na-plan-overview { background: #f0f6fb; border-left: 5px solid #376b91; }
.na-goal-options { display: grid; gap: 8px; margin: 12px 0; }
.na-goal-option { display: flex; align-items: flex-start; gap: 10px; background: white; border: 1px solid #cddce8; border-radius: 8px; padding: 10px 12px; }
.na-goal-option strong { display: block; margin-bottom: 3px; }
.na-plan-incomplete { outline: 2px solid #aa650a; outline-offset: 2px; }
.na-plan-incomplete [aria-invalid="true"] { border-color: #aa650a; }
@media (prefers-reduced-motion: no-preference) {
  .na-plan-incomplete { animation: na-plan-required-pulse 1.4s ease-out 3; }
  @keyframes na-plan-required-pulse {
    50% { outline-color: #e7ac46; }
  }
}
.na-guided-review { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; padding:16px; border:1px solid #b8d2e8; border-radius:10px; background:#edf6fa; color:#163953; margin:12px 0; }
.na-guided-review p { margin:6px 0 0; }
.na-plan-navigation {display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.na-duration-required { border-color: #b42318; background: #fff6f5; }
.na-required-text { color: #a1261c; font-size: .85rem; }
.na-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  z-index: 90;
  padding: 24px 16px;
  overflow: auto;
}
.na-modal {
  background: #fff;
  border-radius: 14px;
  width: min(720px, 100%);
  padding: 18px;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.2);
}
.na-modal--wide { width: min(960px, 100%); }
.na-modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}
.na-modal-head h3 { margin: 0; }
.na-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.82rem;
  font-weight: 600;
  color: #334155;
  margin-bottom: 10px;
}
.na-label--inline {
  flex-direction: row;
  align-items: center;
  gap: 8px;
  margin-bottom: 0;
  flex-wrap: wrap;
}
.na-label--scale {
  min-width: 88px;
  margin-bottom: 0;
}
.hint-inline {
  font-weight: 500;
  color: #64748b;
}
.hint-block {
  margin: 4px 0 12px;
  font-weight: 500;
  color: #64748b;
  font-size: 0.78rem;
  max-width: 720px;
}
.na-input, .na-textarea {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 8px 10px;
  font: inherit;
}
.na-input--grow { flex: 1; min-width: 140px; }
.na-input--duration { width: auto; min-width: 110px; }
.na-input--scale { width: 64px; }
.na-input--direction { width: auto; min-width: 110px; }
.na-textarea--goal, .na-textarea--objective { width: 100%; box-sizing: border-box; }
.na-import-block { margin: 12px 0; }
.na-import-block-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.na-import-block-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.na-import-card {
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 10px;
  margin-bottom: 8px;
  background: #f8fafc;
}
.na-import-card--goal { background: #fff; }
.na-import-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-bottom: 6px;
}
.na-import-row--goal-meta { margin: 8px 0; }
.na-import-obj {
  border-top: 1px dashed #e2e8f0;
  padding-top: 8px;
  margin-top: 8px;
}
.na-import-scale {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin: 6px 0;
}
.na-scale-arrow { color: #64748b; font-weight: 700; }
.na-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.8rem;
}
.na-rewrite-banner {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  border-radius: 8px;
  padding: 8px;
  margin: 6px 0;
  font-size: 0.82rem;
}
.na-suggestion-card {
  border: 1px solid #bbf7d0;
  background: #f0fdf4;
  border-radius: 8px;
  padding: 8px;
  margin: 6px 0;
}
.na-suggestion-label { margin: 0 0 4px; font-weight: 700; font-size: 0.8rem; }
.na-suggestion-text { margin: 0 0 6px; white-space: pre-wrap; }
.na-suggestion-actions { display: flex; gap: 8px; }
.na-revision-block {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  margin-top: 12px;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
}
.na-revision-block .na-label { margin-bottom: 0; }
.na-revision-block .na-textarea { display: block; width: 100%; min-height: 120px; box-sizing: border-box; resize: vertical; }
.na-revision-block .na-btn-outline { align-self: flex-end; }
.na-field-error { color:#b42318; font-size:.85rem; }
.na-input[aria-invalid="true"], .na-textarea[aria-invalid="true"] { border-color:#b42318; background:#fff3f2; }
.na-sign-check { display: flex; align-items: flex-start; gap: 12px; padding: 16px; margin: 16px 0; border: 2px solid #cbd5e1; border-radius: 10px; background: #f8fafc; cursor: pointer; }
.na-sign-check input { width: 24px; height: 24px; flex: 0 0 24px; margin: 2px 0 0; accent-color: #13766e; cursor: pointer; }
.na-sign-check strong { display: block; margin-bottom: 4px; }
.na-sign-check-description { display: block; line-height: 1.5; }
.na-sign-check--reviewed { border-color: #13766e; background: #effcf8; }
.na-sign-check:focus-within { outline: 3px solid #93c5fd; outline-offset: 2px; }
@media (max-width: 600px) { .na-revision-block .na-btn-outline { align-self: stretch; } }
.na-modal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
  margin-top: 14px;
}
.na-modal-actions--start { justify-content: flex-start; }
.na-textarea--warn {
  border-color: #f59e0b !important;
  background: #fffbeb;
}
.na-param-editor {
  margin-top: 8px;
  padding: 10px;
  border: 1px dashed #94a3b8;
  border-radius: 10px;
  background: #f8fafc;
}
.na-rewrite-applied {
  margin: 6px 0 0;
  color: #0f766e;
}
.na-btn-primary, .na-btn-outline, .na-link-btn, .na-btn-outline--sm {
  border-radius: 8px;
  padding: 8px 12px;
  font-weight: 650;
  cursor: pointer;
  font: inherit;
}
.na-btn-outline--sm { padding: 6px 10px; font-size: 0.8rem; }
.na-btn-primary {
  background: #166534;
  color: #fff;
  border: 0;
}
.na-btn-outline {
  background: #fff;
  border: 1px solid #cbd5e1;
  color: #0f172a;
}
.na-btn-danger {
  color: #b91c1c !important;
  border-color: #fecaca !important;
}
.na-link-btn {
  border: 0;
  background: transparent;
  color: #166534;
}
.muted, .hint { color: #64748b; }
.tiny { font-size: 0.75rem; }
.error { color: #b91c1c; }
.na-duration-preview { font-size: 0.8rem; color: #334155; }
</style>

<style scoped>
.na-plan-paper {
  width: 100%;
  max-width: 1360px;
  box-sizing: border-box;
  margin-inline: auto;
  padding: clamp(12px, 2vw, 24px);
  background: #fff;
  border: 1px solid #cbd9e5;
  border-radius: 6px;
  min-width: 0;
  color: #172c42;
}
.na-plan-paper .na-modal-head { gap: 12px; }
.na-plan-paper .na-modal-head h1,
.na-plan-paper .na-modal-head h3 { margin: 0; font-size: clamp(1.25rem, 2vw, 1.7rem); }
.na-plan-client, .na-plan-navigation {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
}
.na-plan-client { margin: 6px 0 0; color: #465e74; font-size: .88rem; }
.na-plan-sections-nav {
  position: sticky;
  top: var(--na-plan-nav-top, 0px);
  z-index: 4;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 5px 0;
  background: #fff;
  border-bottom: 1px solid #cbd9e5;
}
.na-plan-sections-nav button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 4px 7px;
  border: 0;
  border-radius: 4px;
  color: #174d77;
  background: #edf4fa;
  font: inherit;
  font-size: .84rem;
  cursor: pointer;
}
.na-plan-section-count {
  min-width: 1.2em;
  padding-inline: 3px;
  border-radius: 3px;
  background: #ffebe8;
  color: #a1261c;
  text-align: center;
  font-weight: 700;
}
.na-plan-section {
  margin-block: 13px;
  padding: 12px;
  border: 1px solid #cbd9e5;
  border-top: 2px solid #7195b5;
  border-radius: 4px;
  scroll-margin-top: 65px;
  background: #fff;
}
.na-plan-section:focus { outline: 2px solid #7195b5; outline-offset: 2px; }
.na-plan-section h2 { margin: 0 0 6px; font-size: 1.13rem; }
.na-plan-section h3 { margin: 0; font-size: 1rem; }
.na-plan-section h4 { margin: 0 0 6px; font-size: .96rem; }
.na-plan-section .hint-block { margin: 0 0 7px; }
.na-plan-section .na-label { margin-block: 7px; }
.na-plan-section .na-input, .na-plan-section .na-textarea { border-radius: 4px; }
.na-plan-section .na-label > input[type="date"] { max-width: 200px; }
.na-plan-section .na-textarea { font-weight: 400; }
.na-plan-section .na-reading-text, .na-plan-section .na-textarea--goal, .na-plan-section .na-textarea--objective {
  field-sizing: content;
  min-height: 4.25rem;
}
.na-plan-diagnosis {
  padding: 7px 9px;
  margin-top: 6px;
  border: 1px solid #d3dfea;
  border-radius: 4px;
  background: #f7fafc;
}
.na-plan-diagnosis .na-label { margin: 5px 0 0; }
.na-plan-diagnosis-row, .na-plan-goal-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 3px 12px;
}
.na-plan-diagnosis-title { min-width: 0; overflow-wrap: anywhere; }
.na-plan-diagnosis-title code { color: #174d77; margin-inline-end: 5px; }
.na-plan-primary {
  display: inline-block;
  padding: 1px 4px;
  margin-inline-start: 5px;
  color: #155449;
  background: #e3f2ee;
  font-size: .78rem;
}
.na-plan-diagnosis-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; }
.na-plan-diagnosis-actions .na-link-btn, .na-plan-goal-heading .na-link-btn { padding: 3px 7px; font-size: .85rem; }
.na-plan-section :deep(.frequency-select) { max-width: 34rem; font-size: .82rem; font-weight: 600; }
.na-plan-section :deep(.frequency-select select), .na-plan-section :deep(.frequency-select input) { border-radius: 4px; padding: 7px 9px; }
.na-plan-section :deep(.cds) { max-width: 34rem; }
.na-plan-section :deep(.cds input) { padding: 7px 9px; border-radius: 4px; }
.na-plan-section .na-import-card { border: 1px solid #cbd9e5; border-radius: 4px; padding: 10px; background: #f6f9fc; }
.na-plan-section .na-import-obj { border: 1px solid #d1deea; border-left: 3px solid #7195b5; padding: 8px 10px; margin-bottom: 8px; background: #fff; }
.na-plan-section .na-input[aria-invalid="true"], .na-plan-section .na-textarea[aria-invalid="true"], .na-plan-section :deep(.frequency-select [aria-invalid="true"]) { border-color: #b42318; background: #fff6f5; }
.na-plan-section .na-required-text { color: #a1261c; }
.na-plan-assist { margin-block: 10px; padding: 7px 9px; border: 1px solid #cfdeeb; border-radius: 4px; background: #f5f8fb; }
.na-plan-assist summary { color:#174d77; background:#edf6ff; border:1px solid #a8c5dd; border-radius:8px; padding:10px 12px; font-weight:700; cursor:pointer; }
.na-plan-assist summary:focus-visible { outline:3px solid #215c93; outline-offset:3px; }
.na-clinical-text { margin: 6px 0 0; white-space: pre-wrap; }
@media (max-width: 600px) {
  .na-plan-paper .na-modal-head { flex-wrap: wrap; }
  .na-plan-paper { padding: 8px; }
  .na-plan-section { padding: 8px; scroll-margin-top: 106px; }
}
.narriva-plan-actions { margin:16px 0; }
.narriva-plan-button { display:inline-flex; align-items:center; gap:8px; }
.narriva-plan-button img { width:23px; height:23px; object-fit:contain; background:white; padding:2px; border-radius:4px; }
.na-objective-controls,.na-objective-questions { display:grid; gap:8px; margin:12px 0; }
.na-objective-questions button { justify-self:start; }

.na-plan-art {display:inline-flex;align-items:center;justify-content:center;padding:5px 8px;border:1px solid #bccddd;border-radius:5px;background:#fff;cursor:pointer}
.na-plan-art img {display:block;max-width:100%;height:24px;object-fit:contain}
.na-plan-art:disabled {opacity:.55;cursor:wait}
.na-plan-action-form,.na-plan-suggestion {padding:8px 10px;margin-block:6px;border:1px solid #d2b274;border-radius:5px;background:#fff9ed}
.na-plan-suggestion {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.na-plan-action-form .na-btn-outline {margin-inline-start:6px}
.na-plan-paper .na-plan-section {padding:11px}
.na-plan-paper .na-plan-diagnosis,.na-plan-paper .na-import-card,.na-plan-paper .na-import-obj {padding:8px}
.na-plan-paper :is(input,textarea,select,button)[id] {scroll-margin-top:150px}
</style>

<style scoped>
.na-month-review{border-inline-start:3px solid #956126;background:#fff7e9;padding:8px 14px;margin:8px 0}.na-month-review label{display:block;margin:.45rem 0}
</style>
