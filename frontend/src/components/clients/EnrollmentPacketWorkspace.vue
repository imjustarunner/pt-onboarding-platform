<template>
  <div class="epw-root" data-testid="enrollment-packet-workspace">
    <!-- Compact Sticky Workspace Header -->
    <header class="epw-header">
      <div class="epw-header-left">
        <button type="button" class="epw-btn epw-btn--ghost epw-btn--sm" @click="handleBack">
          ← Back to Queue
        </button>
        <div class="epw-title-block">
          <div class="epw-title-row">
            <h2 class="epw-title">{{ clientDisplayName }}</h2>
            <span v-if="schoolName" class="epw-chip epw-chip--school">{{ schoolName }}</span>
            <span v-if="templateBadge" class="epw-chip" :class="templateInfo?.isLegacyPreVersioned ? 'epw-chip--warn' : 'epw-chip--info'">
              {{ templateBadge }}
            </span>
            <span v-if="receiptDateLabel" class="epw-chip">Received {{ receiptDateLabel }}</span>
          </div>
          <div class="epw-meta-row">
            <span v-if="lockBannerText" class="epw-lock-badge" :class="lockConflict ? 'epw-lock-badge--conflict' : 'epw-lock-badge--owned'">
              {{ lockBannerText }}
            </span>
            <span class="epw-save-status" data-testid="save-status">{{ saveStatusLabel }}</span>
            <span v-if="exceptions.length" class="epw-chip epw-chip--warn">
              {{ exceptions.length }} exception{{ exceptions.length === 1 ? '' : 's' }}
            </span>
          </div>
        </div>
      </div>

      <div class="epw-header-actions">
        <button
          type="button"
          class="epw-btn epw-btn--ghost epw-btn--sm"
          :disabled="busy || rereading || !activeDocId"
          @click="rereadPacket"
        >
          {{ rereading ? 'Rereading…' : '↻ Reread Packet' }}
        </button>
        <button
          type="button"
          class="epw-btn epw-btn--warn epw-btn--sm"
          :disabled="busy || Boolean(state?.processedAt)"
          @click="showExceptionDrawer = !showExceptionDrawer"
        >
          Move to Follow-up
        </button>
      </div>
    </header>

    <!-- Conflict / Error / Status Banners -->
    <div v-if="lockConflict" class="epw-banner epw-banner--danger" role="alert">
      <div>
        <strong>Locked by another team member.</strong> {{ lockConflict }}
      </div>
      <button
        v-if="isSupervisor"
        type="button"
        class="epw-btn epw-btn--warn epw-btn--sm"
        :disabled="busy"
        @click="claimPacket(true)"
      >
        Supervisor Takeover
      </button>
    </div>
    <div v-if="errorMessage" class="epw-banner epw-banner--danger" role="alert">{{ errorMessage }}</div>
    <div v-if="statusMessage" class="epw-banner epw-banner--ok" role="status">{{ statusMessage }}</div>

    <!-- Inline Exception / Follow-up Drawer (available on every step) -->
    <section v-if="showExceptionDrawer" class="epw-exception-drawer" data-testid="exception-drawer">
      <div class="epw-drawer-head">
        <strong>Move packet to Follow-up with structured exceptions</strong>
        <button type="button" class="epw-btn epw-btn--ghost epw-btn--sm" @click="showExceptionDrawer = false">Close</button>
      </div>
      <div class="epw-grid-3">
        <label class="epw-field">
          <span>Reason</span>
          <select v-model="draftException.code" class="epw-input">
            <option value="missing_from_packet">Missing from packet</option>
            <option value="unreadable">Unreadable handwriting / scan</option>
            <option value="conflicting_information">Conflicting information</option>
            <option value="guardian_followup_required">Guardian follow-up required</option>
            <option value="school_followup_required">School follow-up required</option>
            <option value="missing_signature">Missing signature</option>
            <option value="clinical_review_required">Clinical review required</option>
            <option value="outdated_or_unmatched_packet_version">Outdated / unmatched packet version</option>
            <option value="not_applicable">Not applicable</option>
          </select>
        </label>
        <label class="epw-field">
          <span>Owner</span>
          <select v-model="draftException.owner" class="epw-input">
            <option value="admin">Enrollment / Admin</option>
            <option value="billing">Billing / Insurance</option>
            <option value="clinical">Clinical Review</option>
            <option value="school">School Contact</option>
            <option value="guardian">Guardian</option>
          </select>
        </label>
        <label class="epw-field">
          <span>Source page</span>
          <input v-model.number="draftException.page" type="number" min="1" max="50" class="epw-input" placeholder="e.g. 1" />
        </label>
      </div>
      <div class="epw-grid-2">
        <label class="epw-field">
          <span>Details</span>
          <input v-model="draftException.note" type="text" class="epw-input" placeholder="What is missing, unreadable, or needs confirmation?" />
        </label>
        <label class="epw-field">
          <span>Next action</span>
          <input v-model="draftException.nextAction" type="text" class="epw-input" placeholder="e.g. Call guardian to verify DOB" />
        </label>
      </div>
      <div class="epw-drawer-actions">
        <button type="button" class="epw-btn epw-btn--ghost epw-btn--sm" @click="addExceptionToList">+ Add exception</button>
        <button
          type="button"
          class="epw-btn epw-btn--warn epw-btn--sm"
          :disabled="busy || (!exceptions.length && !draftException.code)"
          @click="submitFollowUp"
        >
          Save &amp; Move to Follow-up{{ nextPacketClientId ? ' → Open Next' : '' }}
        </button>
      </div>
      <ul v-if="exceptions.length" class="epw-exception-list">
        <li v-for="(ex, idx) in exceptions" :key="idx">
          <span class="epw-chip epw-chip--warn">{{ ex.code.replace(/_/g, ' ') }}</span>
          <span>{{ ex.note || 'No details' }}</span>
          <span v-if="ex.page" class="epw-muted">p.{{ ex.page }}</span>
          <button type="button" class="epw-link-btn" @click="exceptions.splice(idx, 1)">Remove</button>
        </li>
      </ul>
    </section>

    <div v-if="loading" class="epw-loading">Loading enrollment packet workspace…</div>

    <div v-else class="epw-body">
      <!-- Left Column: Guided 5-Step Form -->
      <div class="epw-left">
        <nav class="epw-stepper" aria-label="Enrollment processing steps">
          <button
            v-for="step in STEPS"
            :key="step.key"
            type="button"
            class="epw-step-tab"
            :class="{
              'epw-step-tab--active': activeStep === step.key,
              'epw-step-tab--done': isStepDone(step.key)
            }"
            :data-testid="`step-tab-${step.key}`"
            @click="goToStep(step.key)"
          >
            <span class="epw-step-num">{{ isStepDone(step.key) ? '✓' : step.num }}</span>
            <span class="epw-step-label">{{ step.label }}</span>
          </button>
        </nav>

        <!-- STEP 1: CLIENT DEMOGRAPHICS -->
        <section v-if="activeStep === 'demographics'" class="epw-card" data-testid="step-demographics">
          <div class="epw-card-head">
            <h3>1. Client Demographics</h3>
            <span class="epw-muted">Click any field to highlight its source on the packet</span>
          </div>

          <div class="epw-grid-3">
            <label class="epw-field" @focusin="highlightField('firstName', 'First name')">
              <span class="epw-field-label">First name * <em v-if="fieldBadge('firstName')" :class="badgeClass('firstName')">{{ fieldBadge('firstName') }}</em></span>
              <input v-model="demo.firstName" type="text" class="epw-input" required />
            </label>
            <label class="epw-field" @focusin="highlightField('middleName', 'Middle name')">
              <span class="epw-field-label">Middle name</span>
              <input v-model="demo.middleName" type="text" class="epw-input" />
            </label>
            <label class="epw-field" @focusin="highlightField('lastName', 'Last name')">
              <span class="epw-field-label">Last name * <em v-if="fieldBadge('lastName')" :class="badgeClass('lastName')">{{ fieldBadge('lastName') }}</em></span>
              <input v-model="demo.lastName" type="text" class="epw-input" required />
            </label>
          </div>

          <div class="epw-grid-3">
            <label class="epw-field">
              <span class="epw-field-label">Suffix</span>
              <input v-model="demo.suffix" type="text" class="epw-input" placeholder="Jr., III" />
            </label>
            <label class="epw-field">
              <span class="epw-field-label">Preferred name</span>
              <input v-model="demo.preferredName" type="text" class="epw-input" />
            </label>
            <label class="epw-field" @focusin="highlightField('date_of_birth', 'Date of birth')">
              <span class="epw-field-label">Date of birth * <em v-if="fieldBadge('date_of_birth')" :class="badgeClass('date_of_birth')">{{ fieldBadge('date_of_birth') }}</em></span>
              <input v-model="demo.dateOfBirth" type="date" class="epw-input" required />
            </label>
          </div>

          <div class="epw-grid-3">
            <label class="epw-field" @focusin="highlightField('gender', 'Sex')">
              <span class="epw-field-label">Administrative sex <em v-if="fieldBadge('gender')" :class="badgeClass('gender')">{{ fieldBadge('gender') }}</em></span>
              <select v-model="demo.gender" class="epw-input">
                <option value="">Select…</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Non-binary">Non-binary</option>
                <option value="Other">Other</option>
                <option value="Prefer not to say">Prefer not to say</option>
                <option value="Unknown">Unknown</option>
              </select>
            </label>
            <label class="epw-field" @focusin="highlightField('grade', 'Grade')">
              <span class="epw-field-label">Grade <em v-if="fieldBadge('grade')" :class="badgeClass('grade')">{{ fieldBadge('grade') }}</em></span>
              <input v-model="demo.grade" type="text" class="epw-input" placeholder="e.g. 4th" />
            </label>
            <label class="epw-field">
              <span class="epw-field-label">Preferred language</span>
              <select v-model="demo.preferred_language" class="epw-input">
                <option value="English">English</option>
                <option value="Spanish">Spanish</option>
                <option value="Other">Other</option>
              </select>
            </label>
          </div>

          <div class="epw-grid-2">
            <label class="epw-field" @focusin="highlightField('address_street', 'Street address')">
              <span class="epw-field-label">Street address <em v-if="fieldBadge('address_street')" :class="badgeClass('address_street')">{{ fieldBadge('address_street') }}</em></span>
              <input v-model="demo.address_street" type="text" class="epw-input" />
            </label>
            <label class="epw-field" @focusin="highlightField('address_apt', 'Apt / Unit')">
              <span class="epw-field-label">Apt / Unit</span>
              <input v-model="demo.address_apt" type="text" class="epw-input" />
            </label>
          </div>

          <div class="epw-grid-3">
            <label class="epw-field" @focusin="highlightField('address_city', 'City')">
              <span class="epw-field-label">City <em v-if="fieldBadge('address_city')" :class="badgeClass('address_city')">{{ fieldBadge('address_city') }}</em></span>
              <input v-model="demo.address_city" type="text" class="epw-input" />
            </label>
            <label class="epw-field" @focusin="highlightField('address_state', 'State')">
              <span class="epw-field-label">State</span>
              <input v-model="demo.address_state" type="text" maxlength="2" class="epw-input" />
            </label>
            <label class="epw-field" @focusin="highlightField('address_zip', 'ZIP')">
              <span class="epw-field-label">ZIP <em v-if="fieldBadge('address_zip')" :class="badgeClass('address_zip')">{{ fieldBadge('address_zip') }}</em></span>
              <input v-model="demo.address_zip" type="text" maxlength="10" class="epw-input" />
            </label>
          </div>

          <!-- Duplicate Client Check Panel (warns; never auto-merges) -->
          <div class="epw-subpanel" data-testid="duplicate-check-panel">
            <div class="epw-subpanel-head">
              <strong>Duplicate Client Check</strong>
              <button type="button" class="epw-link-btn" :disabled="checkingDuplicates" @click="runDuplicateCheck">
                {{ checkingDuplicates ? 'Checking…' : 'Check matches' }}
              </button>
            </div>
            <p v-if="!duplicateChecked" class="epw-muted">Run a quick same-agency check for existing client records (never auto-merges).</p>
            <p v-else-if="!duplicateCandidates.length" class="epw-ok-note">No potential duplicate clients found in this agency.</p>
            <ul v-else class="epw-dup-list">
              <li v-for="cand in duplicateCandidates" :key="cand.id">
                <strong>{{ cand.fullName || cand.initials }}</strong>
                <span v-if="cand.dateOfBirth"> · DOB {{ String(cand.dateOfBirth).slice(0, 10) }}</span>
                <span v-if="cand.schoolName"> · {{ cand.schoolName }}</span>
                <span class="epw-chip epw-chip--warn">{{ cand.matchReasons.join(', ') }}</span>
              </li>
            </ul>
          </div>

          <div class="epw-step-footer">
            <button type="button" class="epw-btn epw-btn--primary" :disabled="busy" @click="saveDemographicsStep">
              Save Demographics &amp; Continue →
            </button>
          </div>
        </section>

        <!-- STEP 2: GUARDIANS -->
        <section v-if="activeStep === 'guardians'" class="epw-card" data-testid="step-guardians">
          <div class="epw-card-head">
            <h3>2. Guardians &amp; Custody</h3>
            <span class="epw-muted">Each guardian is stored separately. Invitations are never sent automatically.</span>
          </div>

          <div class="epw-subpanel">
            <div class="epw-subpanel-head">
              <strong>Primary Parent / Guardian</strong>
              <button type="button" class="epw-link-btn" @click="highlightField('guardian1Name', 'Primary guardian')">Show on PDF</button>
            </div>
            <div class="epw-grid-3">
              <label class="epw-field" @focusin="highlightField('guardian1Name', 'Primary guardian')">
                <span>First name *</span>
                <input v-model="guardian1.firstName" type="text" class="epw-input" required />
              </label>
              <label class="epw-field" @focusin="highlightField('guardian1Name', 'Primary guardian')">
                <span>Last name *</span>
                <input v-model="guardian1.lastName" type="text" class="epw-input" required />
              </label>
              <label class="epw-field">
                <span>Relationship</span>
                <input v-model="guardian1.relationshipTitle" type="text" class="epw-input" placeholder="Mother / Father / Legal Guardian" />
              </label>
            </div>
            <div class="epw-grid-2">
              <label class="epw-field" @focusin="highlightField('guardian1Phone', 'Guardian phone')">
                <span>Phone</span>
                <input v-model="guardian1.phone" type="tel" class="epw-input" />
              </label>
              <label class="epw-field" @focusin="highlightField('guardian1Email', 'Guardian email')">
                <span>Email</span>
                <input v-model="guardian1.email" type="email" class="epw-input" />
              </label>
            </div>
          </div>

          <div class="epw-subpanel">
            <div class="epw-subpanel-head">
              <strong>Second Parent / Additional Guardian</strong>
              <label class="epw-inline-check">
                <input v-model="secondNotListed" type="checkbox" /> Not listed on packet
              </label>
            </div>
            <template v-if="!secondNotListed">
              <div class="epw-grid-3">
                <label class="epw-field" @focusin="highlightField('guardian2Name', 'Second guardian')">
                  <span>First name</span>
                  <input v-model="guardian2.firstName" type="text" class="epw-input" />
                </label>
                <label class="epw-field" @focusin="highlightField('guardian2Name', 'Second guardian')">
                  <span>Last name</span>
                  <input v-model="guardian2.lastName" type="text" class="epw-input" />
                </label>
                <label class="epw-field">
                  <span>Relationship</span>
                  <input v-model="guardian2.relationshipTitle" type="text" class="epw-input" placeholder="Father / Co-parent" />
                </label>
              </div>
              <div class="epw-grid-2">
                <label class="epw-field" @focusin="highlightField('guardian2Phone', 'Second guardian phone')">
                  <span>Phone</span>
                  <input v-model="guardian2.phone" type="tel" class="epw-input" />
                </label>
                <label class="epw-field" @focusin="highlightField('guardian2Email', 'Second guardian email')">
                  <span>Email</span>
                  <input v-model="guardian2.email" type="email" class="epw-input" />
                </label>
              </div>
            </template>
          </div>

          <div class="epw-subpanel">
            <div class="epw-subpanel-head">
              <strong>Documented Custody / Legal Authority</strong>
              <span class="epw-muted">Recorded from packet only — does not grant portal access automatically</span>
            </div>
            <div v-if="custodyHints.length" class="epw-hint-chips">
              <span v-for="(h, i) in custodyHints" :key="i" class="epw-chip">{{ h }}</span>
            </div>
            <label class="epw-field">
              <span>Shared custody / second legal guardian indicated?</span>
              <select v-model="referral.sharedCustody" class="epw-input">
                <option value="no">No — single signing guardian</option>
                <option value="yes">Yes — shared custody / other legal guardian listed</option>
                <option value="unsure">Unclear on packet (needs follow-up)</option>
              </select>
            </label>
          </div>

          <div class="epw-step-footer">
            <button type="button" class="epw-btn epw-btn--ghost" @click="goToStep('demographics')">← Back</button>
            <button type="button" class="epw-btn epw-btn--primary" :disabled="busy" @click="saveGuardiansStep">
              Save Guardians &amp; Continue →
            </button>
          </div>
        </section>

        <!-- STEP 3: REFERRAL & CLINICAL NOTES -->
        <section v-if="activeStep === 'referral'" class="epw-card" data-testid="step-referral">
          <div class="epw-card-head">
            <h3>3. Referral &amp; Packet Notes</h3>
            <span class="epw-muted">Persists School Year &amp; Referral Date directly — no separate Overview edit required</span>
          </div>

          <div class="epw-grid-3">
            <label class="epw-field">
              <span>School</span>
              <input :value="schoolName || 'Assigned school'" type="text" class="epw-input" disabled />
            </label>
            <label class="epw-field">
              <span>School year *</span>
              <input v-model="referral.schoolYear" type="text" class="epw-input" placeholder="e.g. 2026-2027" />
            </label>
            <label class="epw-field">
              <span>Referral date</span>
              <input v-model="referral.referralDate" type="date" class="epw-input" />
            </label>
          </div>

          <div class="epw-grid-2">
            <label class="epw-field">
              <span>Referral source</span>
              <input v-model="referral.referralSource" type="text" class="epw-input" placeholder="School counselor / parent packet" />
            </label>
            <label class="epw-field">
              <span>Packet receipt date</span>
              <input v-model="referral.packetReceiptDate" type="date" class="epw-input" />
            </label>
          </div>

          <label class="epw-field">
            <span>Referral reasons / summary</span>
            <textarea v-model="referral.referralReasons" rows="2" class="epw-input" placeholder="Brief administrative referral reason"></textarea>
          </label>

          <!-- Additional Handwritten Information Review (page-organized, clinical review boundary) -->
          <!-- PSC-17 Behavioral Assessment (Quick Entry + Live Scoring) -->
          <div class="epw-subpanel" data-testid="psc17-entry-panel">
            <div class="epw-subpanel-head">
              <strong>PSC-17 Behavioral Assessment (Page 2)</strong>
              <div class="epw-psc-head-actions">
                <button type="button" class="epw-btn epw-btn--ghost epw-btn--sm" @click="setAllPsc17('0')">Set all Never</button>
                <button type="button" class="epw-btn epw-btn--ghost epw-btn--sm" @click="clearPsc17">Clear</button>
              </div>
            </div>
            <div class="epw-psc-scorebar" data-testid="psc17-scorebar">
              <span class="epw-chip">Answered: {{ psc17Summary.answered }}/17</span>
              <span class="epw-chip" :class="psc17Summary.attentionElevated ? 'epw-chip--warn' : 'epw-chip--info'">
                Attention: {{ psc17Summary.attention ?? '—' }} (≥7)
              </span>
              <span class="epw-chip" :class="psc17Summary.internalizingElevated ? 'epw-chip--warn' : 'epw-chip--info'">
                Internalizing: {{ psc17Summary.internalizing ?? '—' }} (≥5)
              </span>
              <span class="epw-chip" :class="psc17Summary.externalizingElevated ? 'epw-chip--warn' : 'epw-chip--info'">
                Externalizing: {{ psc17Summary.externalizing ?? '—' }} (≥7)
              </span>
              <span class="epw-chip" :class="psc17Summary.totalElevated ? 'epw-chip--warn' : 'epw-chip--info'">
                Total: {{ psc17Summary.total ?? '—' }} (≥15)
              </span>
            </div>
            <div class="epw-psc-grid">
              <div v-for="item in PSC17_ITEMS" :key="item.key" class="epw-psc-row">
                <span class="epw-psc-label">{{ item.index }}. {{ item.label }}</span>
                <div class="epw-psc-choices" role="radiogroup" :aria-label="item.label">
                  <button
                    v-for="opt in PSC17_OPTIONS"
                    :key="opt.value"
                    type="button"
                    class="epw-psc-pill"
                    :class="{ 'epw-psc-pill--active': psc17[item.key] === opt.value }"
                    @click="psc17[item.key] = psc17[item.key] === opt.value ? '' : opt.value"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Structured Additional Clinical & Intake Information (Saved to Client Clinical Profile) -->
          <div class="epw-subpanel" data-testid="additional-clinical-intake">
            <div class="epw-subpanel-head">
              <strong>Additional Clinical &amp; Intake Information (Integrates to Client Profile)</strong>
              <label class="epw-inline-check">
                <input v-model="referral.clinicalReviewRequired" type="checkbox" /> Flag for Clinical Review
              </label>
            </div>
            <div class="epw-grid-3">
              <label class="epw-field">
                <span>History of physical abuse</span>
                <select v-model="clinicalIntake.physicalAbuse" class="epw-input">
                  <option value="">Not indicated</option>
                  <option value="No">No</option>
                  <option value="Yes">Yes</option>
                  <option value="N/A">N/A</option>
                </select>
              </label>
              <label class="epw-field">
                <span>History of neglect</span>
                <select v-model="clinicalIntake.neglect" class="epw-input">
                  <option value="">Not indicated</option>
                  <option value="No">No</option>
                  <option value="Yes">Yes</option>
                  <option value="N/A">N/A</option>
                </select>
              </label>
              <label class="epw-field">
                <span>History of emotional/mental abuse</span>
                <select v-model="clinicalIntake.emotionalAbuse" class="epw-input">
                  <option value="">Not indicated</option>
                  <option value="No">No</option>
                  <option value="Yes">Yes</option>
                  <option value="N/A">N/A</option>
                </select>
              </label>
            </div>
            <label class="epw-field">
              <span>Abuse / neglect explanation ("Please explain")</span>
              <input v-model="clinicalIntake.abuseExplain" type="text" class="epw-input" placeholder="e.g. N/A or details written on packet" />
            </label>
            <label class="epw-field">
              <span>How long has this been a concern?</span>
              <input v-model="clinicalIntake.concernDuration" type="text" class="epw-input" placeholder="Written response from page 2" />
            </label>
            <label class="epw-field">
              <span>What do you hope to gain from counseling?</span>
              <textarea v-model="clinicalIntake.counselingGoals" rows="2" class="epw-input" placeholder="Written goals from page 2" />
            </label>
            <div class="epw-grid-2">
              <label class="epw-field">
                <span>Has anything been helpful in the past?</span>
                <textarea v-model="clinicalIntake.helpfulInPast" rows="2" class="epw-input" placeholder="Past supports or strategies" />
              </label>
              <label class="epw-field">
                <span>Additional medical / intake notes</span>
                <textarea v-model="clinicalIntake.additionalNotes" rows="2" class="epw-input" placeholder="Any other written information from packet" />
              </label>
            </div>
          </div>

          <div v-if="additionalResponses.length" class="epw-subpanel" data-testid="additional-written-responses">
            <div class="epw-subpanel-head">
              <strong>OCR-Detected Handwritten Excerpts (Click to Jump to Page)</strong>
            </div>
            <div class="epw-response-list">
              <div
                v-for="(item, idx) in additionalResponses"
                :key="idx"
                class="epw-response-row"
                @click="jumpToPage(item.page)"
              >
                <div class="epw-response-meta">
                  <strong>{{ item.label }}</strong>
                  <span class="epw-chip">Page {{ item.page }}</span>
                  <span v-if="item.clinicalReview" class="epw-chip epw-chip--warn">Clinical review</span>
                </div>
                <div class="epw-response-text">{{ item.value }}</div>
              </div>
            </div>
          </div>

          <div v-if="errorMessage" class="epw-banner epw-banner--error" role="alert">{{ errorMessage }}</div>
          <div class="epw-step-footer">
            <button type="button" class="epw-btn epw-btn--ghost" @click="goToStep('guardians')">← Back</button>
            <button type="button" class="epw-btn epw-btn--primary" :disabled="busy" @click="saveReferralStep">
              Save Referral &amp; Continue to Insurance →
            </button>
          </div>
        </section>

        <!-- STEP 4: INSURANCE & COVERAGE -->
        <section v-if="activeStep === 'insurance'" class="epw-card" data-testid="step-insurance">
          <div class="epw-card-head">
            <h3>4. Insurance &amp; Coverage</h3>
            <span class="epw-muted">Enter policy details &amp; optional lookup — same flow as Bring Up to Date</span>
          </div>

          <label class="epw-field">
            <span>Insurance / payment category *</span>
            <select v-model="insuranceTypeId" class="epw-input" data-testid="insurance-category-select">
              <option value="">Select…</option>
              <option v-for="t in insuranceTypes" :key="t.id" :value="String(t.id)">{{ t.label }}</option>
            </select>
          </label>

          <div v-if="insuranceTypeId && !isSelfPay && context?.client?.agency_id" class="epw-subpanel" data-testid="insurance-editor-panel">
            <div class="epw-subpanel-head">
              <strong>Insurance Policy Details &amp; Verification</strong>
              <span class="epw-muted">Optional Stedi lookup appears below if enabled for this agency</span>
            </div>
            <ClientInsuranceEditor
              ref="insuranceEditorRef"
              :client-id="clientId"
              :agency-id="context.client.agency_id"
              :paper-document-id="activeDocId"
              account-support
              start-open
              paper-entry
              :show-related-reviews="false"
            />
          </div>
          <p v-else-if="insuranceTypeId && isSelfPay" class="epw-muted" data-testid="self-pay-note">
            Self-pay is recorded for billing follow-up. Do not enter a payment-card number from the paper packet.
          </p>

          <div v-if="errorMessage" class="epw-banner epw-banner--error" role="alert">{{ errorMessage }}</div>
          <div class="epw-step-footer">
            <button type="button" class="epw-btn epw-btn--ghost" @click="goToStep('referral')">← Back</button>
            <button type="button" class="epw-btn epw-btn--primary" :disabled="busy" @click="saveInsuranceStep">
              Save Insurance &amp; Continue to Consents →
            </button>
          </div>
        </section>

        <!-- STEP 4: DOCUMENTS & CONSENT -->
        <section v-if="activeStep === 'consents'" class="epw-card" data-testid="step-consents">
          <div class="epw-card-head">
            <h3>5. Documents, Signatures &amp; School ROI</h3>
            <span class="epw-muted">Apparent marks are suggestions only; verify wet signatures against the PDF</span>
          </div>

          <!-- Legacy / Pre-versioned Packet Handling -->
          <div v-if="isLegacyPacket || !consents.versionLabel || showLegacyAttestation" class="epw-banner epw-banner--warn" data-testid="legacy-packet-banner">
            <div>
              <strong>Pre-versioned / legacy printed packet detected.</strong>
              No printed Version X.Y code matched this school's current printable version. You may either verify this legacy packet below or move it to Follow-up to obtain a current packet.
            </div>
            <label class="epw-inline-check">
              <input v-model="consents.legacyAttestation" type="checkbox" />
              I verified this is an authentic legacy pre-versioned school packet with signed ROI &amp; consent pages on file.
            </label>
          </div>

          <div class="epw-grid-3">
            <label class="epw-field">
              <span>Printed packet version</span>
              <input v-model="consents.versionLabel" type="text" class="epw-input" placeholder="e.g. 2.1 or leave blank if legacy" />
            </label>
            <label class="epw-field">
              <span>Packet language</span>
              <select v-model="consents.locale" class="epw-input">
                <option value="en">English</option>
                <option value="es">Spanish</option>
              </select>
            </label>
            <label class="epw-field">
              <span>Signer name (on paper)</span>
              <input v-model="consents.signerName" type="text" class="epw-input" />
            </label>
          </div>

          <div class="epw-grid-2">
            <div class="epw-subpanel" @click="jumpToPage(consents.roiPage || 3)">
              <strong>School ROI Signature (Page {{ consents.roiPage || 3 }})</strong>
              <label class="epw-field">
                <span>Signature status</span>
                <select v-model="consents.roiStatus" class="epw-input">
                  <option value="present">Verified paper signature</option>
                  <option value="missing_signature">Missing / unsigned (no school ROI access)</option>
                  <option value="declined_optional_authorization">Declined optional school ROI (no school access)</option>
                  <option value="uncertain_signature">Uncertain — hold for review</option>
                </select>
              </label>
              <label v-if="consents.roiStatus === 'present'" class="epw-field">
                <span>Paper signed date *</span>
                <input v-model="consents.roiSignedDate" type="date" class="epw-input" />
              </label>
              <p v-else-if="consents.roiStatus === 'uncertain_signature'" class="epw-muted" style="margin: 6px 0 0; font-size: 12px; color: #b91c1c;">
                Uncertain signatures must be resolved or sent to Follow-up before completing this step.
              </p>
              <p v-else-if="consents.roiStatus === 'declined_optional_authorization'" class="epw-muted" style="margin: 6px 0 0; font-size: 12px;">
                Optional school ROI declined — enrollment can continue, and <strong>no school-staff ROI access</strong> will be granted.
              </p>
              <p v-else class="epw-muted" style="margin: 6px 0 0; font-size: 12px;">
                No date needed — enrollment can continue as <strong>Pending Corrections</strong> with <strong>no school-staff ROI access granted</strong>. Verbal acknowledgment cannot satisfy a signed school ROI.
              </p>
            </div>

            <div class="epw-subpanel" @click="jumpToPage(consents.disclosurePage || 5)">
              <strong>Packet Consent Signature (Page {{ consents.disclosurePage || 5 }})</strong>
              <label class="epw-field">
                <span>Signature status</span>
                <select v-model="consents.disclosureStatus" class="epw-input">
                  <option value="present">Verified paper signature</option>
                  <option value="missing_signature">Missing / unsigned (required authorization pending)</option>
                  <option value="verbal_acknowledgment">Verbal acknowledgment recorded (written signature still required)</option>
                  <option value="uncertain_signature">Uncertain — hold for review</option>
                </select>
              </label>
              <label v-if="consents.disclosureStatus === 'present'" class="epw-field">
                <span>Paper signed date *</span>
                <input v-model="consents.disclosureSignedDate" type="date" class="epw-input" />
              </label>
              <p v-else-if="consents.disclosureStatus === 'uncertain_signature'" class="epw-muted" style="margin: 6px 0 0; font-size: 12px; color: #b91c1c;">
                Uncertain signatures must be resolved or sent to Follow-up before completing this step.
              </p>
              <p v-else class="epw-muted" style="margin: 6px 0 0; font-size: 12px;">
                No date needed — enrollment can continue as <strong>Pending Corrections</strong> with written packet consent marked outstanding.
              </p>
            </div>
          </div>

          <div class="epw-checks">
            <label class="epw-check-row">
              <input v-model="consents.sourceViewed" type="checkbox" />
              <span>I viewed this client's source PDF and verified the printed packet layout, school ROI signature, and consent signature.</span>
            </label>
            <label class="epw-check-row">
              <input v-model="consents.denyReviewed" type="checkbox" />
              <span>I checked every DENY mark on the ROI page and matched each school staff permission below.</span>
            </label>
          </div>

          <!-- School Staff Smart ROI Panel -->
          <div class="epw-subpanel" data-testid="smart-roi-panel">
            <div class="epw-subpanel-head">
              <strong>School Staff Release Permissions (Smart ROI)</strong>
              <span class="epw-muted">Check off authorized school staff and any DENY selections from the ROI page</span>
            </div>
            <ClientOnboardingRoiStaffPanel
              ref="roiEditorRef"
              :client-id="clientId"
              :step-done="Boolean(state.processedAt)"
              :review-only="true"
              defer-changes
            />
          </div>

          <!-- School Location Notice & Appointment Reminders (Text / Email Opt-In) -->
          <div class="epw-subpanel" data-testid="reminders-location-panel">
            <div class="epw-subpanel-head">
              <strong>School Location Notice &amp; Appointment Reminders (Text / Email Opt-In)</strong>
            </div>
            <p class="epw-muted">
              Policy: Families are not required to confirm appointments; we politely ask that they reply via email and/or text if they cannot make a session or their child will not be in school.
            </p>
            <label class="epw-check-row">
              <input v-model="reminders.schoolLocationVerified" type="checkbox" data-testid="school-location-verified-checkbox" />
              <span>
                Verified parent/guardian is informed that their child will be seen at the school location
                <strong v-if="schoolName">({{ schoolName }})</strong>.
              </span>
            </label>
            <div class="epw-grid-3">
              <label class="epw-field">
                <span>Appointment reminder preference</span>
                <select v-model="reminders.reminderPreference" class="epw-input" data-testid="reminder-preference-select">
                  <option value="both">Text (SMS) &amp; Email reminders</option>
                  <option value="email_only">Email reminders only</option>
                  <option value="sms_only">Text (SMS) reminders only</option>
                  <option value="off">No appointment reminders</option>
                </select>
              </label>
              <label class="epw-field">
                <span>Reminder mobile phone</span>
                <input v-model="reminders.reminderPhone" type="text" class="epw-input" :placeholder="guardian1.phone || '(555) 555-5555'" />
              </label>
              <label class="epw-field">
                <span>Reminder email</span>
                <input v-model="reminders.reminderEmail" type="email" class="epw-input" :placeholder="guardian1.email || 'guardian@example.com'" />
              </label>
            </div>
            <label v-if="reminders.reminderPreference === 'both' || reminders.reminderPreference === 'sms_only'" class="epw-check-row">
              <input v-model="reminders.smsOptInSigned" type="checkbox" data-testid="sms-optin-signed-checkbox" />
              <span>Written Text (SMS) appointment reminder opt-in is checked/signed on the packet.</span>
            </label>
          </div>

          <div v-if="errorMessage" class="epw-banner epw-banner--error" role="alert">{{ errorMessage }}</div>
          <div class="epw-step-footer">
            <button type="button" class="epw-btn epw-btn--ghost" @click="goToStep('insurance')">← Back</button>
            <button type="button" class="epw-btn epw-btn--primary" :disabled="busy" @click="saveConsentsStep">
              Save Consents &amp; Review →
            </button>
          </div>
        </section>

        <!-- STEP 5: FINAL REVIEW & HANDOFF -->
        <section v-if="activeStep === 'review'" class="epw-card" data-testid="step-review">
          <div class="epw-card-head">
            <h3>6. Final Review &amp; Handoff</h3>
            <span class="epw-muted">Confirm administrative accuracy before moving client to In Process</span>
          </div>

          <div class="epw-summary-grid">
            <div class="epw-summary-item">
              <span class="epw-muted">Client</span>
              <strong>{{ [demo.firstName, demo.middleName, demo.lastName, demo.suffix].filter(Boolean).join(' ') || '—' }}</strong>
              <div>DOB {{ demo.dateOfBirth || '—' }} · {{ demo.gender || 'Sex not set' }} · Grade {{ demo.grade || '—' }}</div>
              <div>{{ [demo.address_street, demo.address_apt, demo.address_city, demo.address_state, demo.address_zip].filter(Boolean).join(', ') || 'No address' }}</div>
            </div>
            <div class="epw-summary-item">
              <span class="epw-muted">Guardians</span>
              <strong>{{ [guardian1.firstName, guardian1.lastName].filter(Boolean).join(' ') || '—' }}</strong>
              <div>{{ [guardian1.phone, guardian1.email].filter(Boolean).join(' · ') || 'No contact info' }}</div>
              <div v-if="!secondNotListed && (guardian2.firstName || guardian2.lastName)" class="epw-muted">
                2nd: {{ [guardian2.firstName, guardian2.lastName].filter(Boolean).join(' ') }}
              </div>
            </div>
            <div class="epw-summary-item">
              <span class="epw-muted">Referral &amp; Overview</span>
              <strong>{{ schoolName || 'School' }} · {{ referral.schoolYear || 'Year not set' }}</strong>
              <div>Referral date: {{ referral.referralDate || 'Not set' }}</div>
              <div v-if="referral.clinicalReviewRequired" class="epw-chip epw-chip--warn">Flagged for Clinical Review</div>
            </div>
            <div class="epw-summary-item">
              <span class="epw-muted">Consents &amp; Next Workflow</span>
              <strong>
                ROI: {{ consents.roiStatus === 'present' ? `signed ${consents.roiSignedDate || '—'}` : 'Missing / unsigned (verbal ack task)' }}
                · Consent: {{ consents.disclosureStatus === 'present' ? `signed ${consents.disclosureSignedDate || '—'}` : 'Missing / unsigned (verbal ack task)' }}
              </strong>
              <div>On completion: Status → <strong>In Process</strong> · Insurance verification task queued automatically</div>
            </div>
          </div>

          <label class="epw-check-row epw-invite-optin">
            <input v-model="sendPortalInvitations" type="checkbox" />
            <span>Also send guardian portal welcome invitation now (optional — leave unchecked if billing/staff sends later)</span>
          </label>

          <div class="epw-step-footer epw-step-footer--complete">
            <button type="button" class="epw-btn epw-btn--ghost" @click="goToStep('consents')">← Back</button>
            <div class="epw-complete-actions">
              <button type="button" class="epw-btn epw-btn--warn" :disabled="busy" @click="showExceptionDrawer = true">
                Move to Follow-up
              </button>
              <button
                type="button"
                class="epw-btn epw-btn--success"
                data-testid="complete-and-next-btn"
                :disabled="busy || !canComplete"
                @click="completeProcessing"
              >
                {{ busy ? 'Completing…' : (nextPacketClientId ? 'Complete Processing & Open Next Packet →' : 'Complete Processing ✓') }}
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- Right Column: Persistent Source PDF Viewer with Region Highlight -->
      <aside class="epw-right" aria-label="Source paper packet viewer">
        <div class="epw-viewer-bar">
          <strong>Source Packet</strong>
          <span v-if="highlightRegion?.label" class="epw-chip epw-chip--info">
            Highlighting: {{ highlightRegion.label }} (p.{{ highlightRegion.page }})
          </span>
        </div>
        <PDFPreview
          v-if="pdfUrl"
          ref="pdfPreviewRef"
          :pdf-url="pdfUrl"
          :highlight-region="highlightRegion"
          @preview-error="pdfError = 'Unable to render source PDF preview.'"
        />
        <div v-else-if="activeDocId && activeDocScanStatus !== 'clean'" class="epw-empty-pdf" data-testid="blocked-packet-notice">
          <p>
            <strong>Security file check required ({{ activeDocScanStatus }})</strong>
          </p>
          <p class="epw-muted">
            This packet has not passed its security scan yet (common for larger packets uploaded before the scanner upgrade), so the workspace preview is paused until it rescans clean.
          </p>
          <div style="display:flex;gap:8px;justify-content:center;margin-top:12px;">
            <button type="button" class="epw-btn epw-btn--primary" :disabled="rereading" @click="rereadPacket">
              {{ rereading ? 'Scanning…' : 'Run Security Scan & Read Packet' }}
            </button>
            <button type="button" class="epw-btn epw-btn--ghost" :disabled="loading" @click="loadWorkspace">
              Refresh
            </button>
          </div>
        </div>
        <div v-else class="epw-empty-pdf">
          {{ pdfError || 'No clean source packet PDF is attached to this client yet.' }}
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import api from '../../services/api';
import { useAuthStore } from '../../store/auth';
import PDFPreview from '../documents/PDFPreview.vue';
import ClientInsuranceEditor from '../billing/ClientInsuranceEditor.vue';
import ClientOnboardingRoiStaffPanel from './ClientOnboardingRoiStaffPanel.vue';

const props = defineProps({
  clientId: { type: [Number, String], required: true },
  nextPacketClientId: { type: [Number, String], default: null }
});

const emit = defineEmits(['close', 'completed', 'moved-followup', 'open-next']);

const authStore = useAuthStore();
const isSupervisor = computed(() =>
  ['super_admin', 'admin', 'supervisor'].includes(String(authStore.user?.role || '').toLowerCase())
);

const STEPS = [
  { key: 'demographics', num: 1, label: 'Demographics' },
  { key: 'guardians', num: 2, label: 'Guardians' },
  { key: 'referral', num: 3, label: 'Referral & Notes' },
  { key: 'insurance', num: 4, label: 'Insurance' },
  { key: 'consents', num: 5, label: 'Consents & ROI' },
  { key: 'review', num: 6, label: 'Review & Handoff' }
];

const loading = ref(true);
const busy = ref(false);
const rereading = ref(false);
const showLegacyAttestation = ref(false);
const errorMessage = ref('');
const statusMessage = ref('');
const pdfError = ref('');
const saveStatusLabel = ref('Loaded');
const activeStep = ref('demographics');
const showExceptionDrawer = ref(false);
const pdfPreviewRef = ref(null);

const context = ref(null);
const state = ref({});
const session = ref(null);
const lockConflict = ref('');
const highlightRegion = ref(null);
const sendPortalInvitations = ref(true);

const duplicateCandidates = ref([]);
const duplicateChecked = ref(false);
const checkingDuplicates = ref(false);

const demo = reactive({
  firstName: '',
  middleName: '',
  lastName: '',
  suffix: '',
  preferredName: '',
  dateOfBirth: '',
  gender: '',
  grade: '',
  preferred_language: 'English',
  address_street: '',
  address_apt: '',
  address_city: '',
  address_state: '',
  address_zip: ''
});

const guardian1 = reactive({
  guardianUserId: null,
  affiliationId: null,
  firstName: '',
  lastName: '',
  relationshipTitle: 'Parent/Guardian',
  phone: '',
  email: ''
});

const guardian2 = reactive({
  guardianUserId: null,
  affiliationId: null,
  firstName: '',
  lastName: '',
  relationshipTitle: 'Parent/Guardian',
  phone: '',
  email: ''
});
const secondNotListed = ref(true);

const referral = reactive({
  schoolYear: defaultSchoolYear(),
  referralDate: '',
  referralSource: 'School Paper Packet',
  packetReceiptDate: '',
  referralReasons: '',
  sharedCustody: 'no',
  clinicalReviewRequired: false
});

const PSC17_OPTIONS = [
  { value: '0', label: 'Never' },
  { value: '1', label: 'Sometimes' },
  { value: '2', label: 'Often' }
];

const PSC17_ITEMS = [
  { index: 1, key: 'psc_1', label: 'Fidgety, unable to sit still' },
  { index: 2, key: 'psc_2', label: 'Acts as if driven by a motor' },
  { index: 3, key: 'psc_3', label: 'Daydreams too much' },
  { index: 4, key: 'psc_4', label: 'Distracted easily' },
  { index: 5, key: 'psc_5', label: 'Feels sad, unhappy' },
  { index: 6, key: 'psc_6', label: 'Feels hopeless' },
  { index: 7, key: 'psc_7', label: 'Has trouble concentrating' },
  { index: 8, key: 'psc_8', label: 'Fights with others' },
  { index: 9, key: 'psc_9', label: 'Is down on him or herself' },
  { index: 10, key: 'psc_10', label: 'Worries a lot' },
  { index: 11, key: 'psc_11', label: 'Seems to be having less fun' },
  { index: 12, key: 'psc_12', label: 'Does not listen to rules' },
  { index: 13, key: 'psc_13', label: "Does not understand other people's feelings" },
  { index: 14, key: 'psc_14', label: 'Teases others' },
  { index: 15, key: 'psc_15', label: 'Blames others for his or her troubles' },
  { index: 16, key: 'psc_16', label: 'Takes things that do not belong to him or her' },
  { index: 17, key: 'psc_17', label: 'Refuses to share' }
];

const psc17 = reactive(Object.fromEntries(PSC17_ITEMS.map((item) => [item.key, ''])));

const clinicalIntake = reactive({
  physicalAbuse: '',
  neglect: '',
  emotionalAbuse: '',
  abuseExplain: '',
  concernDuration: '',
  counselingGoals: '',
  helpfulInPast: '',
  additionalNotes: ''
});

const reminders = reactive({
  schoolLocationVerified: false,
  reminderPreference: 'both',
  smsOptInSigned: false,
  reminderPhone: '',
  reminderEmail: ''
});

function setAllPsc17(val) {
  for (const item of PSC17_ITEMS) psc17[item.key] = val;
}
function clearPsc17() {
  for (const item of PSC17_ITEMS) psc17[item.key] = '';
}

const psc17Summary = computed(() => {
  const sum = (keys) => {
    let total = 0;
    let count = 0;
    for (const k of keys) {
      if (psc17[k] === '0' || psc17[k] === '1' || psc17[k] === '2') {
        total += Number(psc17[k]);
        count += 1;
      }
    }
    return count === keys.length ? total : null;
  };
  const answered = PSC17_ITEMS.filter((i) => psc17[i.key] === '0' || psc17[i.key] === '1' || psc17[i.key] === '2').length;
  const attention = sum(['psc_1', 'psc_2', 'psc_3', 'psc_4', 'psc_7']);
  const internalizing = sum(['psc_5', 'psc_6', 'psc_9', 'psc_10', 'psc_11']);
  const externalizing = sum(['psc_8', 'psc_12', 'psc_13', 'psc_14', 'psc_15', 'psc_16', 'psc_17']);
  const total = answered === 17 ? attention + internalizing + externalizing : null;
  return {
    answered,
    attention,
    attentionElevated: attention !== null && attention >= 7,
    internalizing,
    internalizingElevated: internalizing !== null && internalizing >= 5,
    externalizing,
    externalizingElevated: externalizing !== null && externalizing >= 7,
    total,
    totalElevated: total !== null && total >= 15
  };
});

const insuranceTypeId = ref('');
const insuranceTypes = ref([]);
const insuranceEditorRef = ref(null);
const roiEditorRef = ref(null);
const isSelfPay = computed(() => {
  const selected = insuranceTypes.value.find((t) => Number(t.id) === Number(insuranceTypeId.value));
  return /self[\s_-]*pay/i.test(selected?.insurance_key || selected?.label || '');
});
const staffRoster = ref([]);
const staffSelections = reactive({});

const consents = reactive({
  versionLabel: '',
  locale: 'en',
  signerName: '',
  roiStatus: 'present',
  roiSignedDate: '',
  roiPage: 3,
  disclosureStatus: 'present',
  disclosureSignedDate: '',
  disclosurePage: 5,
  sourceViewed: false,
  denyReviewed: false,
  legacyAttestation: false
});

const exceptions = ref([]);
const draftException = reactive({
  code: 'missing_from_packet',
  owner: 'admin',
  page: null,
  note: '',
  nextAction: ''
});

function defaultSchoolYear() {
  const now = new Date();
  const y = now.getFullYear();
  return now.getMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

const activeDocId = computed(() =>
  Number(state.value?.documentId || context.value?.documents?.[0]?.id || 0) || null
);

const activeDoc = computed(() => {
  const docs = Array.isArray(context.value?.documents) ? context.value.documents : [];
  return docs.find((d) => Number(d.id) === Number(activeDocId.value)) || docs[0] || null;
});

const activeDocScanStatus = computed(() =>
  String(activeDoc.value?.scan_status || 'clean').toLowerCase()
);

const pdfUrl = computed(() => {
  if (!activeDocId.value || activeDocScanStatus.value !== 'clean') return '';
  const base = String(api.defaults?.baseURL || '/api').replace(/\/$/, '');
  return `${base}/clients/${props.clientId}/paper-packet-processing/documents/${activeDocId.value}/view`;
});

const schoolName = computed(() => context.value?.schoolName || '');
const packetReading = computed(() => context.value?.packetReading || null);
const templateInfo = computed(() => packetReading.value?.template || null);
const isLegacyPacket = computed(() => Boolean(templateInfo.value?.isLegacyPreVersioned));

const templateBadge = computed(() => {
  if (!templateInfo.value) return '';
  const loc = String(templateInfo.value.locale || 'en').toUpperCase();
  if (templateInfo.value.isLegacyPreVersioned) return `Legacy pre-versioned (${loc})`;
  if (templateInfo.value.printedVersion) return `Packet v${templateInfo.value.printedVersion} (${loc})`;
  return `${templateInfo.value.layoutType || 'Packet'} (${loc})`;
});

const receiptDateLabel = computed(() => {
  const doc = context.value?.documents?.[0] || {};
  const c = context.value?.client || {};
  const raw = doc.submittedDate || doc.uploaded_at || doc.created_at || c.submission_date || c.referral_date || '';
  return raw ? String(raw).slice(0, 10) : '';
});

const clientDisplayName = computed(() => {
  const typed = [demo.firstName, demo.middleName, demo.lastName].filter(Boolean).join(' ');
  return typed || context.value?.client?.full_name || `Client #${props.clientId}`;
});

const lockBannerText = computed(() => {
  if (lockConflict.value) return 'Locked by another user';
  if (session.value?.locked_by_user_id && Number(session.value.locked_by_user_id) === Number(authStore.user?.id)) {
    return 'Assigned to you';
  }
  return '';
});

const custodyHints = computed(() => {
  const c = packetReading.value?.custodyResponses;
  if (!c) return [];
  const out = [];
  if (c.isLegalParentOrCustodian) out.push(`Legal parent/custodian: ${c.isLegalParentOrCustodian}`);
  if (c.hasLegalRightToTreatment) out.push(`Legal right to treatment: ${c.hasLegalRightToTreatment}`);
  return out;
});

function readingResponseMap(reading = null) {
  const map = { ...(reading?.englishResponses || {}) };
  for (const r of (Array.isArray(reading?.responses) ? reading.responses : [])) {
    if (!r?.key) continue;
    const text = String(r.englishText || r.sourceText || '').trim();
    if (text && !map[r.key]) map[r.key] = text;
  }
  return map;
}

const additionalResponses = computed(() => {
  const list = [];
  const flags = packetReading.value?.clinicalFlags || {};
  const english = readingResponseMap(packetReading.value);
  if (flags.historyOfAbuseOrNeglect) {
    list.push({ label: 'History of abuse / neglect screen', value: flags.historyOfAbuseOrNeglect, page: 1, clinicalReview: flags.historyOfAbuseOrNeglect === 'yes' });
  }
  if (english.historyExplanation) {
    list.push({ label: 'Abuse / neglect explanation', value: english.historyExplanation, page: 1, clinicalReview: true });
  }
  if (english.medicalInformation) {
    list.push({ label: 'Medical information', value: english.medicalInformation, page: 1, clinicalReview: true });
  }
  if (Array.isArray(flags.behavioralChecklist) && flags.behavioralChecklist.length) {
    list.push({ label: 'Behavioral checklist selections', value: flags.behavioralChecklist.join(', '), page: 2, clinicalReview: true });
  }
  if (english.concernDuration) {
    list.push({ label: 'How long has this been a concern?', value: english.concernDuration, page: 2, clinicalReview: false });
  }
  if (english.counselingGoals) {
    list.push({ label: 'What do you hope to gain from counseling?', value: english.counselingGoals, page: 2, clinicalReview: false });
  }
  if (english.helpfulInPast) {
    list.push({ label: 'Has anything been helpful in the past?', value: english.helpfulInPast, page: 2, clinicalReview: false });
  }
  if (Array.isArray(packetReading.value?.optionalDenials) && packetReading.value.optionalDenials.length) {
    list.push({ label: 'Optional ROI denials noted', value: packetReading.value.optionalDenials.join(', '), page: 3, clinicalReview: false });
  }
  return list;
});

const canComplete = computed(() => {
  const done = new Set(state.value?.completedSteps || []);
  return done.has('demographics') && done.has('guardian1') && done.has('school') && done.has('consents');
});

function isStepDone(stepKey) {
  const done = new Set(state.value?.completedSteps || []);
  if (stepKey === 'guardians') return done.has('guardian1');
  if (stepKey === 'referral') return done.has('school');
  if (stepKey === 'review') return Boolean(state.value?.processedAt);
  return done.has(stepKey);
}

function fieldMetaFor(key) {
  return packetReading.value?.fieldMeta?.[key] || null;
}

function fieldBadge(key) {
  const meta = fieldMetaFor(key);
  if (!meta?.status) return '';
  if (meta.status === 'reliable') return 'Verified extract';
  if (meta.status === 'needs_confirmation') return 'Confirm';
  if (meta.status === 'ambiguous') return 'Ambiguous';
  if (meta.status === 'conflicting') return 'Conflict';
  return '';
}

function badgeClass(key) {
  const status = fieldMetaFor(key)?.status;
  if (status === 'reliable') return 'epw-badge epw-badge--ok';
  if (status === 'conflicting') return 'epw-badge epw-badge--danger';
  return 'epw-badge epw-badge--warn';
}

function highlightField(fieldKey, label) {
  const meta = fieldMetaFor(fieldKey);
  if (meta?.bbox && meta?.page) {
    highlightRegion.value = {
      page: Number(meta.page),
      x: meta.bbox.x,
      y: meta.bbox.y,
      width: meta.bbox.width,
      height: meta.bbox.height,
      label
    };
    return;
  }
  if (meta?.page) {
    jumpToPage(meta.page);
  }
}

function jumpToPage(pageNum) {
  const p = Number(pageNum || 1);
  if (pdfPreviewRef.value?.goToPage) {
    pdfPreviewRef.value.goToPage(p);
  }
}

function syncReminderContactDefaults() {
  if (!reminders.reminderPhone && guardian1.phone) {
    reminders.reminderPhone = guardian1.phone;
  }
  if (!reminders.reminderEmail && guardian1.email) {
    reminders.reminderEmail = guardian1.email;
  }
}

function goToStep(stepKey) {
  if (stepKey === 'consents') {
    syncReminderContactDefaults();
    jumpToPage(consents.roiPage || 3);
  }
  activeStep.value = stepKey;
  if (stepKey === 'demographics') jumpToPage(1);
}

function hydrateFromContext(data) {
  context.value = data;
  state.value = data.state || {};
  session.value = data.session || null;
  insuranceTypes.value = data.insuranceTypes || [];
  staffRoster.value = data.schoolStaff || [];

  const c = data.client || {};
  const reading = data.packetReading || {};
  const savedNames = state.value.nameParts || {};

  // Structured name: NEVER force middle name into lastName
  demo.firstName = savedNames.firstName || reading.firstName || (c.full_name ? c.full_name.split(/\s+/)[0] : '');
  demo.middleName = savedNames.middleName || reading.middleName || '';
  demo.lastName = savedNames.lastName || reading.lastName || (c.full_name ? c.full_name.split(/\s+/).slice(-1)[0] : '');
  demo.suffix = savedNames.suffix || reading.suffix || '';
  demo.preferredName = savedNames.preferredName || reading.preferredName || '';
  demo.dateOfBirth = (c.date_of_birth ? String(c.date_of_birth).slice(0, 10) : '') || reading.dateOfBirth || '';
  demo.gender = c.gender || reading.gender || '';
  demo.grade = c.grade || reading.grade || '';
  demo.preferred_language = c.preferred_language || (reading.template?.locale === 'es' ? 'Spanish' : 'English');
  demo.address_street = c.address_street || reading.address_street || '';
  demo.address_apt = c.address_apt || reading.address_apt || '';
  demo.address_city = c.address_city || reading.address_city || '';
  demo.address_state = c.address_state || reading.address_state || '';
  demo.address_zip = c.address_zip || reading.address_zip || '';

  // Hydrate guardians cleanly (merge existing + extracted so missing fields auto-populate from packet)
  const existingGuardians = Array.isArray(data.guardians) ? data.guardians : [];
  const extractedGuardians = Array.isArray(reading.guardians) ? reading.guardians : [];
  const eg1 = existingGuardians[0] || {};
  const xg1 = extractedGuardians[0] || {};
  guardian1.guardianUserId = eg1.guardian_user_id || eg1.user_id || state.value.guardian1Id || null;
  guardian1.affiliationId = state.value.guardian1ContactId || null;
  guardian1.firstName = eg1.first_name || eg1.firstName || xg1.firstName || xg1.first_name || '';
  guardian1.lastName = eg1.last_name || eg1.lastName || xg1.lastName || xg1.last_name || '';
  guardian1.relationshipTitle = eg1.relationship_title || eg1.relationshipTitle || xg1.relationship || 'Parent/Guardian';
  guardian1.phone = eg1.phone || eg1.phone_number || xg1.phone || '';
  guardian1.email = eg1.email || xg1.email || '';

  const eg2 = existingGuardians[1] || {};
  const xg2 = extractedGuardians[1] || {};
  const hasG2 = Boolean(
    eg2.first_name || eg2.firstName || eg2.last_name || eg2.lastName || eg2.phone || eg2.phone_number || eg2.email
    || xg2.firstName || xg2.lastName || xg2.phone || xg2.email
  );
  if (hasG2) {
    secondNotListed.value = false;
    guardian2.guardianUserId = eg2.guardian_user_id || eg2.user_id || state.value.guardian2Id || null;
    guardian2.affiliationId = state.value.guardian2ContactId || null;
    guardian2.firstName = eg2.first_name || eg2.firstName || xg2.firstName || xg2.first_name || '';
    guardian2.lastName = eg2.last_name || eg2.lastName || xg2.lastName || xg2.last_name || '';
    guardian2.relationshipTitle = eg2.relationship_title || eg2.relationshipTitle || xg2.relationship || 'Parent/Guardian';
    guardian2.phone = eg2.phone || eg2.phone_number || xg2.phone || '';
    guardian2.email = eg2.email || xg2.email || '';
  } else {
    secondNotListed.value = true;
  }

  // Referral & overview fields
  const doc0 = (Array.isArray(data.documents) ? data.documents[0] : null) || {};
  const autoDocDate = String(doc0.submittedDate || doc0.uploaded_at || doc0.created_at || c.submission_date || '').slice(0, 10);
  referral.schoolYear = c.school_year || state.value.referral?.schoolYear || defaultSchoolYear();
  referral.referralDate = (c.referral_date ? String(c.referral_date).slice(0, 10) : '')
    || state.value.referral?.referralDate
    || autoDocDate
    || '';
  referral.referralSource = state.value.referral?.referralSource || 'School Paper Packet';
  referral.packetReceiptDate = state.value.referral?.packetReceiptDate || autoDocDate || '';
  referral.referralReasons = state.value.referral?.referralReasons || '';
  referral.sharedCustody = state.value.sharedCustody || (secondNotListed.value ? 'no' : 'yes');
  referral.clinicalReviewRequired = Boolean(
    state.value.clinicalReviewRequired || reading.clinicalFlags?.clinicalReviewRequired
  );
  insuranceTypeId.value = c.insurance_type_id ? String(c.insurance_type_id) : '';

  // Hydrate PSC-17 & Additional Clinical Intake (saved state first, falling back to OCR-extracted responses)
  const savedClinical = state.value.clinicalData || {};
  const savedPsc = savedClinical.psc17?.responses || {};
  for (const item of PSC17_ITEMS) {
    psc17[item.key] = savedPsc[item.key] ?? '';
  }
  const savedIntake = savedClinical.clinicalIntake || {};
  const ocrEnglish = readingResponseMap(reading);
  clinicalIntake.physicalAbuse = savedIntake.physicalAbuse || '';
  clinicalIntake.neglect = savedIntake.neglect || '';
  clinicalIntake.emotionalAbuse = savedIntake.emotionalAbuse || '';
  clinicalIntake.abuseExplain = savedIntake.abuseExplain || ocrEnglish.historyExplanation || '';
  clinicalIntake.concernDuration = savedIntake.concernDuration || ocrEnglish.concernDuration || '';
  clinicalIntake.counselingGoals = savedIntake.counselingGoals || ocrEnglish.counselingGoals || '';
  clinicalIntake.helpfulInPast = savedIntake.helpfulInPast || ocrEnglish.helpfulInPast || '';
  clinicalIntake.additionalNotes = savedIntake.additionalNotes || ocrEnglish.medicalInformation || '';

  // Hydrate School Location & Appointment Reminders
  const savedReminders = state.value.remindersAndLocation || {};
  reminders.schoolLocationVerified = Boolean(savedReminders.schoolLocationVerified);
  reminders.reminderPreference = savedReminders.reminderPreference || 'both';
  reminders.smsOptInSigned = Boolean(savedReminders.smsOptInSigned);
  reminders.reminderPhone = savedReminders.reminderPhone || guardian1.phone || '';
  reminders.reminderEmail = savedReminders.reminderEmail || guardian1.email || '';

  // Consents & school staff permissions
  const defaults = data.reviewDefaults || {};
  const savedConsent = state.value.consentReview || {};
  consents.versionLabel = savedConsent.versionLabel || defaults.versionLabel || reading.template?.printedVersion || '';
  consents.locale = savedConsent.locale || defaults.locale || reading.template?.locale || 'en';
  consents.signerName = savedConsent.roi?.signerName || defaults.signerName || [guardian1.firstName, guardian1.lastName].filter(Boolean).join(' ');
  consents.roiSignedDate = savedConsent.roi?.signedDate || defaults.roi?.signedDate || '';
  consents.roiPage = savedConsent.roi?.page || defaults.roi?.page || 3;
  consents.disclosureSignedDate = savedConsent.disclosure?.signedDate || defaults.disclosure?.signedDate || consents.roiSignedDate || '';
  consents.disclosurePage = savedConsent.disclosure?.page || defaults.disclosure?.page || 5;
  consents.sourceViewed = Boolean(savedConsent.sourceViewed);
  consents.denyReviewed = Boolean(savedConsent.denyReviewed);
  consents.legacyAttestation = Boolean(savedConsent.legacyAttestation);

  for (const member of staffRoster.value) {
    staffSelections[member.school_staff_user_id] =
      member.effective_access_state || member.roi_state || member.access_level || 'roi';
  }

  exceptions.value = Array.isArray(state.value.exceptions) ? [...state.value.exceptions] : [];
}

async function loadWorkspace() {
  loading.value = true;
  errorMessage.value = '';
  statusMessage.value = '';
  lockConflict.value = '';
  duplicateCandidates.value = [];
  duplicateChecked.value = false;
  try {
    const res = await api.get(`/clients/${props.clientId}/paper-packet-processing`);
    hydrateFromContext(res.data || {});
    if (!insuranceTypes.value.length && res.data?.client?.agency_id) {
      try {
        const typesRes = await api.get('/client-settings/insurance-types', {
          params: { agencyId: res.data.client.agency_id },
          skipGlobalLoading: true
        });
        const list = Array.isArray(typesRes.data) ? typesRes.data : [];
        insuranceTypes.value = list.filter((t) => t.is_active === true || Number(t.is_active) === 1 || t.is_active === undefined);
      } catch {
        // non-fatal; keep existing list
      }
    }
    saveStatusLabel.value = 'Ready';
    if (activeDocId.value) {
      await claimPacket(false);
    }
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || 'Unable to load paper packet workspace.';
  } finally {
    loading.value = false;
  }
}

async function claimPacket(forceTakeover = false) {
  try {
    const res = await api.post(`/clients/${props.clientId}/paper-packet-processing/claim`, {
      documentId: activeDocId.value,
      forceTakeover
    });
    session.value = res.data?.session || session.value;
    lockConflict.value = '';
  } catch (err) {
    if (err?.response?.status === 409) {
      lockConflict.value = err.response.data?.error?.message || 'Packet is currently locked by another staff member.';
    }
  }
}

async function releaseClaim() {
  if (!activeDocId.value || lockConflict.value) return;
  try {
    await api.post(`/clients/${props.clientId}/paper-packet-processing/release`, {
      documentId: activeDocId.value
    });
  } catch {
    // non-fatal on close
  }
}

async function runDuplicateCheck() {
  checkingDuplicates.value = true;
  try {
    const res = await api.get(`/clients/${props.clientId}/paper-packet-processing/duplicates`, {
      params: {
        firstName: demo.firstName,
        lastName: demo.lastName,
        dateOfBirth: demo.dateOfBirth
      }
    });
    duplicateCandidates.value = res.data?.candidates || [];
    duplicateChecked.value = true;
  } catch {
    duplicateCandidates.value = [];
  } finally {
    checkingDuplicates.value = false;
  }
}

async function saveDemographicsStep() {
  busy.value = true;
  errorMessage.value = '';
  saveStatusLabel.value = 'Saving…';
  try {
    const fieldProvenance = {};
    for (const [k, v] of Object.entries(demo)) {
      const proposed = packetReading.value?.[k] ?? null;
      if (proposed !== null || v) {
        fieldProvenance[k] = { proposed, verified: v || null, corrected: Boolean(proposed && v && String(proposed) !== String(v)) };
      }
    }
    const res = await api.put(`/clients/${props.clientId}/paper-packet-processing`, {
      step: 'demographics',
      data: {
        documentId: activeDocId.value,
        ...demo,
        duplicateReviewed: duplicateChecked.value,
        fieldProvenance
      }
    });
    state.value = res.data?.state || state.value;
    saveStatusLabel.value = 'Saved';
    activeStep.value = 'guardians';
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || 'Could not save demographics.';
    saveStatusLabel.value = 'Save failed';
  } finally {
    busy.value = false;
  }
}

async function ensureGuardianLinked(form, allowPortalAccount = true) {
  if (form.guardianUserId) return { guardianUserId: Number(form.guardianUserId) };
  if (form.affiliationId && (!allowPortalAccount || !form.email)) {
    return { contactOnly: true, affiliationId: Number(form.affiliationId) };
  }
  const fullName = [form.firstName, form.lastName].filter(Boolean).join(' ').trim();
  if (allowPortalAccount && form.email) {
    const existingGuardians = Array.isArray(context.value?.guardians) ? context.value.guardians : [];
    const matched = existingGuardians.find(
      (g) => String(g.email || '').trim().toLowerCase() === String(form.email || '').trim().toLowerCase()
    );
    if (matched?.guardian_user_id) {
      form.guardianUserId = Number(matched.guardian_user_id);
      return { guardianUserId: Number(matched.guardian_user_id) };
    }
    const created = await api.post(`/clients/${props.clientId}/guardians`, {
      firstName: form.firstName,
      lastName: form.lastName,
      email: form.email,
      phone: form.phone,
      relationshipType: 'guardian',
      relationshipTitle: form.relationshipTitle || 'Parent/Guardian',
      accessEnabled: false,
      deferPortalAccess: true,
      sendInvitation: false,
      sendInvite: false
    });
    const uid = Number(
      created.data?.guardianUser?.id
      || created.data?.guardian?.guardian_user_id
      || created.data?.guardianUserId
      || created.data?.user?.id
      || 0
    );
    if (uid) {
      form.guardianUserId = uid;
      return { guardianUserId: uid };
    }
  }
  const contactRes = await api.post(`/clients/${props.clientId}/contacts`, {
    fullName: fullName || 'Parent / Guardian',
    relationshipType: form.relationshipTitle || 'Parent/Guardian',
    phone: form.phone || null,
    email: form.email || null,
    emailRemindersEnabled: false,
    smsRemindersEnabled: false,
    importContext: 'ehr_transition'
  });
  const aid = Number(contactRes.data?.affiliation?.id || contactRes.data?.id || 0);
  if (aid) form.affiliationId = aid;
  return { contactOnly: true, affiliationId: aid };
}

async function saveGuardiansStep() {
  busy.value = true;
  errorMessage.value = '';
  saveStatusLabel.value = 'Saving…';
  try {
    const g1Payload = await ensureGuardianLinked(guardian1, true);
    const r1 = await api.put(`/clients/${props.clientId}/paper-packet-processing`, {
      step: 'guardian1',
      data: g1Payload
    });
    state.value = r1.data?.state || state.value;
    const g2Payload = secondNotListed.value
      ? { notListed: true }
      : await ensureGuardianLinked(guardian2, false);
    const r2 = await api.put(`/clients/${props.clientId}/paper-packet-processing`, {
      step: 'guardian2',
      data: g2Payload
    });
    state.value = r2.data?.state || state.value;
    syncReminderContactDefaults();
    saveStatusLabel.value = 'Saved';
    activeStep.value = 'referral';
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || 'Could not save guardian details.';
    saveStatusLabel.value = 'Save failed';
  } finally {
    busy.value = false;
  }
}

async function saveReferralStep() {
  busy.value = true;
  errorMessage.value = '';
  saveStatusLabel.value = 'Saving…';
  try {
    const rSchool = await api.put(`/clients/${props.clientId}/paper-packet-processing`, {
      step: 'school',
      data: {
        schoolConfirmed: true,
        sharedCustody: referral.sharedCustody,
        schoolYear: referral.schoolYear,
        referralDate: referral.referralDate || null,
        referralSource: referral.referralSource,
        packetReceiptDate: referral.packetReceiptDate || null,
        referralReasons: referral.referralReasons,
        clinicalReviewRequired: referral.clinicalReviewRequired,
        additionalResponsesReviewed: true,
        psc17: { ...psc17 },
        clinicalIntake: { ...clinicalIntake }
      }
    });
    state.value = rSchool.data?.state || state.value;
    saveStatusLabel.value = 'Saved';
    activeStep.value = 'insurance';
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || 'Could not save referral step.';
    saveStatusLabel.value = 'Save failed';
  } finally {
    busy.value = false;
  }
}

async function saveInsuranceStep() {
  busy.value = true;
  errorMessage.value = '';
  saveStatusLabel.value = 'Saving…';
  try {
    if (!insuranceTypeId.value) {
      throw new Error('Select an insurance or payment category before continuing.');
    }
    if (!isSelfPay.value && insuranceEditorRef.value?.save) {
      const savedInsurance = await insuranceEditorRef.value.save({ paperEntry: true });
      if (!savedInsurance) {
        throw new Error('Save the available insurance details below before continuing. Missing information stays with billing for follow-up.');
      }
    }
    const rIns = await api.put(`/clients/${props.clientId}/paper-packet-processing`, {
      step: 'insurance',
      data: { insuranceTypeId: Number(insuranceTypeId.value), reviewed: true }
    });
    state.value = rIns.data?.state || state.value;
    saveStatusLabel.value = 'Saved';
    syncReminderContactDefaults();
    activeStep.value = 'consents';
    jumpToPage(consents.roiPage || 3);
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || err?.message || 'Could not save insurance step.';
    saveStatusLabel.value = 'Save failed';
  } finally {
    busy.value = false;
  }
}

async function saveConsentsStep() {
  busy.value = true;
  errorMessage.value = '';
  saveStatusLabel.value = 'Saving…';
  try {
    if (roiEditorRef.value?.saveAllDirty) {
      const roiOk = await roiEditorRef.value.saveAllDirty();
      if (!roiOk) {
        throw new Error('Save the school staff ROI selections before continuing.');
      }
    }
    const roiIsVerified = consents.roiStatus === 'present';
    const disclosureIsVerified = consents.disclosureStatus === 'present';
    const allSignaturesVerified = roiIsVerified && disclosureIsVerified;
    const rawStaffChanges = roiEditorRef.value?.getPendingChanges
      ? (roiEditorRef.value.getPendingChanges() || [])
      : staffRoster.value.map((member) => ({
          schoolStaffUserId: Number(member.school_staff_user_id),
          nextState: staffSelections[member.school_staff_user_id] || 'roi'
        }));
    const staffChanges = roiIsVerified
      ? rawStaffChanges
      : rawStaffChanges.filter((c) => String(c.nextState || '').toLowerCase() === 'packet');
    const res = await api.put(`/clients/${props.clientId}/paper-packet-processing`, {
      step: 'consents',
      data: {
        signaturesConfirmed: allSignaturesVerified,
        allowIncompleteAuthorization: !allSignaturesVerified,
        staffRoiConfirmed: consents.denyReviewed,
        staffChanges,
        remindersAndLocation: {
          schoolLocationVerified: reminders.schoolLocationVerified,
          reminderPreference: reminders.reminderPreference,
          smsOptInSigned: reminders.smsOptInSigned,
          reminderPhone: reminders.reminderPhone || guardian1.phone || '',
          reminderEmail: reminders.reminderEmail || guardian1.email || ''
        },
        evidenceReview: {
          documentId: Number(context.value?.packetRead?.documentId || activeDocId.value || 0) || null,
          evaluationId: Number(context.value?.packetRead?.id || context.value?.vision?.id || 0) || null,
          versionLabel: consents.versionLabel,
          locale: consents.locale,
          legacyPreVersioned: isLegacyPacket.value || !consents.versionLabel || consents.legacyAttestation,
          legacyAttestation: consents.legacyAttestation,
          sourceViewed: consents.sourceViewed,
          denyReviewed: consents.denyReviewed,
          roi: {
            status: consents.roiStatus,
            signerName: consents.signerName,
            signedDate: consents.roiStatus === 'present' ? consents.roiSignedDate : '',
            page: consents.roiPage
          },
          disclosure: {
            status: consents.disclosureStatus,
            signerName: consents.signerName,
            signedDate: consents.disclosureStatus === 'present' ? consents.disclosureSignedDate : '',
            page: consents.disclosurePage
          }
        }
      }
    });
    state.value = res.data?.state || state.value;
    await roiEditorRef.value?.reload?.({ quiet: true });
    saveStatusLabel.value = 'Saved';
    activeStep.value = 'review';
  } catch (err) {
    const msg = err?.response?.data?.error?.message || 'Could not save consent verification.';
    if (/printed packet version could not be matched/i.test(msg)) {
      showLegacyAttestation.value = true;
    }
    errorMessage.value = msg;
    saveStatusLabel.value = 'Save failed';
  } finally {
    busy.value = false;
  }
}

async function completeProcessing() {
  busy.value = true;
  errorMessage.value = '';
  saveStatusLabel.value = 'Completing…';
  try {
    const allSignaturesVerified = consents.roiStatus === 'present' && consents.disclosureStatus === 'present';
    const res = await api.post(`/clients/${props.clientId}/paper-packet-processing/complete`, {
      signaturesConfirmed: allSignaturesVerified,
      ...(allSignaturesVerified ? {} : { allowIncompleteAuthorization: true }),
      staffRoiConfirmed: true,
      sendInvitations: sendPortalInvitations.value
    });
    state.value = res.data?.state || state.value;
    saveStatusLabel.value = 'Completed';
    statusMessage.value = allSignaturesVerified
      ? 'Packet processed. Client moved to Needs Day Assignment and routed for insurance verification.'
      : 'Enrollment completed with outstanding authorization(s). Client moved to Pending Corrections with no unauthorized school-staff ROI access granted.';
    emit('completed', { clientId: Number(props.clientId), state: state.value, nextPacketClientId: props.nextPacketClientId });
    if (props.nextPacketClientId) {
      emit('open-next', Number(props.nextPacketClientId));
    }
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || 'Could not complete packet processing.';
    saveStatusLabel.value = 'Completion blocked';
  } finally {
    busy.value = false;
  }
}

function addExceptionToList() {
  if (!draftException.code) return;
  exceptions.value.push({
    code: draftException.code,
    owner: draftException.owner,
    page: draftException.page || null,
    note: draftException.note,
    nextAction: draftException.nextAction
  });
  draftException.note = '';
  draftException.nextAction = '';
}

async function submitFollowUp() {
  if (!exceptions.value.length && draftException.code) {
    addExceptionToList();
  }
  if (!exceptions.value.length) return;
  busy.value = true;
  errorMessage.value = '';
  try {
    const res = await api.post(`/clients/${props.clientId}/paper-packet-processing/followup`, {
      documentId: activeDocId.value,
      exceptions: exceptions.value,
      note: draftException.note || exceptions.value[0]?.note || ''
    });
    state.value = res.data?.state || state.value;
    showExceptionDrawer.value = false;
    statusMessage.value = 'Packet moved to Follow-up. All verified progress was saved.';
    emit('moved-followup', { clientId: Number(props.clientId), state: state.value });
    if (props.nextPacketClientId) {
      emit('open-next', Number(props.nextPacketClientId));
    }
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || 'Could not move packet to follow-up.';
  } finally {
    busy.value = false;
  }
}

async function rereadPacket() {
  if (!activeDocId.value) return;
  rereading.value = true;
  errorMessage.value = '';
  try {
    const checkRes = await api.post(`/clients/${props.clientId}/paper-packet-processing/documents/${activeDocId.value}/check`, {
      reread: true
    });
    await loadWorkspace();
    statusMessage.value = checkRes?.data?.message || 'Packet re-read complete. Previously saved values were preserved.';
  } catch (err) {
    errorMessage.value = err?.response?.data?.error?.message || 'Unable to re-read packet.';
  } finally {
    rereading.value = false;
  }
}

async function handleBack() {
  await releaseClaim();
  emit('close');
}

watch(() => props.clientId, () => {
  activeStep.value = 'demographics';
  highlightRegion.value = null;
  loadWorkspace();
});

onMounted(loadWorkspace);
onBeforeUnmount(releaseClaim);
</script>

<style scoped>
.epw-root { display: flex; flex-direction: column; gap: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; }
.epw-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; }
.epw-header-left { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.epw-header-actions { display: flex; align-items: center; gap: 8px; }
.epw-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.epw-title { margin: 0; font-size: 16px; font-weight: 700; color: #0f172a; }
.epw-meta-row { display: flex; align-items: center; gap: 8px; margin-top: 3px; font-size: 12px; }
.epw-chip { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #f1f5f9; color: #334155; }
.epw-chip--school { background: #e0f2fe; color: #075985; }
.epw-chip--info { background: #eff6ff; color: #1d4ed8; }
.epw-chip--warn { background: #fef3c7; color: #92400e; }
.epw-lock-badge { padding: 2px 8px; border-radius: 999px; font-weight: 600; font-size: 11px; }
.epw-lock-badge--owned { background: #dcfce7; color: #166534; }
.epw-lock-badge--conflict { background: #fee2e2; color: #991b1b; }
.epw-save-status { color: #64748b; font-weight: 500; }
.epw-banner { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border-radius: 8px; font-size: 13px; }
.epw-banner--danger { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
.epw-banner--warn { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }
.epw-banner--ok { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
.epw-body { display: grid; grid-template-columns: minmax(420px, 1.05fr) minmax(380px, 0.95fr); gap: 14px; align-items: start; }
@media (max-width: 1080px) { .epw-body { grid-template-columns: 1fr; } }
.epw-left { display: flex; flex-direction: column; gap: 10px; }
.epw-right { position: sticky; top: 12px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px; min-height: 600px; }
.epw-viewer-bar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: 13px; color: #0f172a; }
.epw-empty-pdf { padding: 40px 16px; text-align: center; color: #64748b; font-size: 13px; }
.epw-stepper { display: flex; gap: 6px; flex-wrap: wrap; }
.epw-step-tab { display: inline-flex; align-items: center; gap: 6px; padding: 7px 11px; border-radius: 8px; border: 1px solid #cbd5e1; background: #ffffff; color: #334155; font-size: 12px; font-weight: 600; cursor: pointer; }
.epw-step-tab--active { border-color: #1d4ed8; background: #eff6ff; color: #1e40af; }
.epw-step-tab--done { border-color: #86efac; background: #f0fdf4; color: #166534; }
.epw-step-num { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 999px; background: #e2e8f0; font-size: 11px; }
.epw-step-tab--active .epw-step-num { background: #1d4ed8; color: #ffffff; }
.epw-step-tab--done .epw-step-num { background: #16a34a; color: #ffffff; }
.epw-card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.epw-card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.epw-card-head h3 { margin: 0; font-size: 15px; font-weight: 700; color: #0f172a; }
.epw-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.epw-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 720px) { .epw-grid-3, .epw-grid-2 { grid-template-columns: 1fr; } }
.epw-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: #334155; }
.epw-field-label { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.epw-input { padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; color: #0f172a; background: #ffffff; width: 100%; box-sizing: border-box; }
.epw-input:focus { outline: 2px solid #93c5fd; border-color: #2563eb; }
.epw-input--compact { width: auto; min-width: 150px; padding: 5px 8px; }
.epw-badge { font-style: normal; font-size: 10px; padding: 1px 6px; border-radius: 999px; font-weight: 700; }
.epw-badge--ok { background: #dcfce7; color: #166534; }
.epw-badge--warn { background: #fef3c7; color: #92400e; }
.epw-badge--danger { background: #fee2e2; color: #991b1b; }
.epw-subpanel { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.epw-subpanel-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; color: #0f172a; }
.epw-muted { font-size: 12px; color: #64748b; margin: 0; }
.epw-ok-note { font-size: 12px; color: #166534; margin: 0; font-weight: 500; }
.epw-dup-list, .epw-exception-list { margin: 0; padding-left: 18px; font-size: 12px; display: flex; flex-direction: column; gap: 5px; }
.epw-response-list { display: flex; flex-direction: column; gap: 6px; }
.epw-response-row { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; cursor: pointer; }
.epw-response-row:hover { border-color: #93c5fd; }
.epw-response-meta { display: flex; align-items: center; gap: 6px; font-size: 12px; margin-bottom: 3px; }
.epw-response-text { font-size: 13px; color: #1e293b; white-space: pre-wrap; }
.epw-checks { display: flex; flex-direction: column; gap: 8px; }
.epw-check-row, .epw-inline-check { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; color: #1e293b; cursor: pointer; }
.epw-staff-list { display: flex; flex-direction: column; gap: 6px; }
.epw-staff-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; font-size: 12px; }
.epw-summary-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.epw-summary-item { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; font-size: 12.5px; display: flex; flex-direction: column; gap: 3px; }
.epw-step-footer { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding-top: 6px; border-top: 1px solid #f1f5f9; }
.epw-complete-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.epw-btn { border: 1px solid transparent; border-radius: 7px; padding: 8px 13px; font-size: 13px; font-weight: 600; cursor: pointer; }
.epw-btn--sm { padding: 5px 10px; font-size: 12px; }
.epw-btn--primary { background: #1d4ed8; color: #ffffff; }
.epw-btn--success { background: #15803d; color: #ffffff; }
.epw-btn--warn { background: #b45309; color: #ffffff; }
.epw-btn--ghost { background: #ffffff; border-color: #cbd5e1; color: #334155; }
.epw-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.epw-link-btn { background: none; border: none; color: #1d4ed8; font-size: 12px; font-weight: 600; cursor: pointer; padding: 0; }
.epw-exception-drawer { background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.epw-drawer-head, .epw-drawer-actions { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.epw-loading { padding: 32px; text-align: center; color: #475569; font-size: 14px; }
.epw-hint-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.epw-psc-head-actions { display: flex; gap: 6px; }
.epw-psc-scorebar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.epw-psc-grid { display: flex; flex-direction: column; gap: 4px; max-height: 290px; overflow-y: auto; padding-right: 4px; }
.epw-psc-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 5px 8px; font-size: 12px; }
.epw-psc-label { color: #1e293b; flex: 1; }
.epw-psc-choices { display: flex; gap: 4px; flex-shrink: 0; }
.epw-psc-pill { border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; border-radius: 5px; padding: 3px 8px; font-size: 11.5px; cursor: pointer; }
.epw-psc-pill--active { background: #1d4ed8; border-color: #1d4ed8; color: #ffffff; font-weight: 600; }
</style>
