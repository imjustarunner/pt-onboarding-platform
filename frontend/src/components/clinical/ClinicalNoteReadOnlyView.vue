<template>
  <div class="ccn-view" :class="{ 'ccn-view--compact': compact }">
    <header v-if="!compact" class="ccn-head">
      <div class="ccn-head-main">
        <h3>{{ note.title || 'Clinical note' }}</h3>
        <p class="ccn-meta-line">
          <span v-if="note.id">Note #{{ note.id }} · </span><span v-if="note.dateOfService">Date of service {{ formatDos(note.dateOfService) }}</span>
          <span v-if="serviceCodeDisplay"> · {{ serviceCodeDisplay }}</span>
          <span v-if="note.noteType"> · {{ formatNoteType(note.noteType) }}</span>
        </p>
      </div>
      <div class="ccn-head-actions">
        <span class="ccn-sign">{{ signStatusLabel }}</span>
        <button
          type="button"
          v-if="canOpenClaim"
          class="ccn-claim-link"
          :class="{ 'is-disabled': !claimLinkActive }"
          :disabled="!claimLinkActive"
          :title="claimLinkTitle"
          @click="onClaimClick"
        >
          Billing claim
          <span class="ccn-claim-status">{{ claimStatusLabel }}</span>
        </button>
        <button type="button" class="ccn-copy-btn ccn-copy-btn--primary" @click="copyFullNote">
          {{ copiedFull ? 'Copied' : 'Copy full note' }}
        </button>
      </div>
    </header>
    <div v-else class="ccn-compact-actions">
      <button type="button" class="ccn-copy-btn ccn-copy-btn--primary ccn-copy-btn--block" @click="copyFullNote">
        {{ copiedFull ? 'Copied full note' : 'Copy full note' }}
      </button>
    </div>

    <p v-if="note.billingStage === 'revisions_needed'" class="ccn-block" role="status">Claim on hold · signed correction and supervisor approval required.</p>
    <section v-if="linkedReview" class="ccn-block" data-internal-review-only>
      <h4 class="ccn-block-title">Supervision comment</h4>
      <p>{{ linkedReview.message }}</p>
    </section>
    <InternalDiagnosticCriteriaReview :agency-id="note.agencyId" :client-id="note.clientId" :note-id="note.id" />
    <p v-if="note.historyHold" class="ccn-block" role="status">Showing the original chart note. Billing and amendments are on hold because the signed revision history is incomplete.</p>
    <ClinicalNoteVersionHistory ref="versionHistory" v-else-if="note.providerSignedAt && note.id && note.agencyId" :note-id="note.id" :agency-id="note.agencyId" :legacy-pending-service-details="note.pendingServiceDetails" :legacy-amendment="legacyPendingAmendment" prefer-pending :client-id="note.clientId" @changed="onVersionChanged" />

    <section v-if="hasSessionFacts" class="ccn-block ccn-facts" aria-label="Session details" data-note-section="Encounter details">
      <h4 class="ccn-block-title">Session details</h4>
      <dl class="ccn-facts-grid">
        <div v-if="compact && note.id">
          <dt>Note</dt><dd>#{{ note.id }}</dd>
        </div>
        <div v-if="note.sessionTiming?.appointmentId">
          <dt>Appointment</dt><dd>#{{ note.sessionTiming.appointmentId }}</dd>
        </div>
        <div v-if="note.clinicalSessionId">
          <dt>Clinical session</dt><dd>#{{ note.clinicalSessionId }}</dd>
        </div>
        <div v-if="note.clientPayer?.name">
          <dt>Payer</dt>
          <dd>{{ note.clientPayer.name }}</dd>
        </div>
        <div v-if="clinicianDisplay">
          <dt>Treating provider</dt>
          <dd>{{ clinicianDisplay }}</dd>
        </div>
        <div v-if="participantsDisplay">
          <dt>Participants</dt>
          <dd>{{ participantsDisplay }}</dd>
        </div>
        <div v-if="durationDisplay">
          <dt>Duration</dt>
          <dd>{{ durationDisplay }}</dd>
        </div>
        <div v-if="startEndDisplay">
          <dt>Start – End</dt>
          <dd>{{ startEndDisplay }}</dd>
        </div>
        <div v-if="locationDisplay">
          <dt>Location</dt>
          <dd>{{ locationDisplay }}</dd>
        </div>
        <div v-if="note.metadata?.treatmentPlanEligibility?.planDate">
          <dt>Attached treatment plan date</dt>
          <dd>{{ formatDos(note.metadata.treatmentPlanEligibility.planDate) }} · Plan #{{ note.metadata.treatmentPlanEligibility.planId }}</dd>
        </div>
        <div v-if="note.dateOfService">
          <dt>Date of service</dt>
          <dd>{{ formatDos(note.dateOfService) }}</dd>
        </div>
        <div v-if="serviceCodeDisplay">
          <dt>Service code</dt>
          <dd><code>{{ serviceCodeDisplay }}</code></dd>
        </div>
      </dl>
    </section>

    <section v-if="note.submissionReview" class="ccn-block" aria-label="Recorded Narriva review">
      <h4 class="ccn-block-title">Narriva review at submission</h4>
      <p v-if="note.submissionReview.encounterCorrectionsRequired" role="status"><strong>Encounter corrections required.</strong> Resolve the encounter findings below before documentation review is complete or billing can proceed.</p>
      <p v-if="note.submissionReview.score != null && !note.submissionReview.encounterCorrectionsRequired"><strong>{{ note.submissionReview.score }}%</strong> documentation quality</p>
      <p v-else-if="!note.submissionReview.encounterCorrectionsRequired">{{ note.submissionReview.status === 'running' ? 'The submission review is still running.' : 'No score is available for this signed version.' }}</p>
      <ul v-if="note.submissionReview.findings?.length">
        <li v-for="finding in note.submissionReview.findings" :key="finding">{{ finding }}</li>
      </ul>
    </section>

    <section v-if="presentingProblemText" class="ccn-block" aria-label="Presenting problem">
      <h4 class="ccn-block-title">Presenting problem</h4>
      <p class="ccn-prose">{{ presentingProblemText }}</p>
    </section>

    <section v-if="objectiveRatings.length" class="ccn-block" aria-label="Treatment objective ratings" data-note-section="Treatment plan">
      <div class="ccn-block-head">
        <h4 class="ccn-block-title">Objective ratings</h4>
        <button type="button" class="ccn-copy-btn" @click="copyText(ratingsCopyText, 'ratings')">
          {{ copiedKey === 'ratings' ? 'Copied' : 'Copy' }}
        </button>
      </div>
      <ul v-if="compact" class="ccn-ratings-compact">
        <li v-for="row in objectiveRatings" :key="row.id">{{ formatObjectiveRatingLine(row) }}</li>
      </ul>
      <div v-else class="ccn-ratings-table-wrap">
        <table class="ccn-ratings-table">
          <thead>
            <tr>
              <th>Goal / objective</th>
              <th>Rating</th>
              <th>Goal</th>
              <th>Progress</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in objectiveRatings" :key="row.id">
              <td>
                <span v-if="row.goalIndex != null" class="ccn-badge">G{{ row.goalIndex }}</span>
                <span v-if="row.objectiveIndex != null" class="ccn-badge ccn-badge--obj">O{{ row.objectiveIndex }}</span>
                {{ row.objectiveText || row.goalText || 'Objective' }}
              </td>
              <td>
                <template v-if="row.disposition === 'rated' && row.scaleValue != null">
                  <strong class="ccn-scale-val">{{ row.scaleValue }}</strong><span class="ccn-scale-denom">/10</span>
                </template>
                <span v-else-if="row.disposition === 'measured'">Observation: {{ row.notes }}</span>
                <span v-else class="ccn-muted">{{ dispositionLabel(row.disposition) }}</span>
              </td>
              <td>{{ row.scaleTarget != null ? row.scaleTarget : '—' }}</td>
              <td>{{ row.progressLabel ? dispositionLabel(row.progressLabel) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="showMse" class="ccn-block" aria-label="Mental status exam" data-note-section="Mental status">
      <div class="ccn-block-head">
        <h4 class="ccn-block-title">Mental status</h4>
        <button v-if="mseCopyText" type="button" class="ccn-copy-btn" @click="copyText(mseCopyText, 'mse')">
          {{ copiedKey === 'mse' ? 'Copied' : 'Copy' }}
        </button>
      </div>
      <p v-if="mseOmissionReason" class="ccn-muted ccn-prose">
        {{ mseOmissionReason }}
      </p>
      <ul v-else class="ccn-mse-list" :class="{ 'ccn-mse-list--compact': compact }">
        <li v-for="line in mseLines" :key="line.domain">
          <span class="ccn-mse-domain">{{ line.domain }}</span>
          <span class="ccn-mse-status" :class="`ccn-mse-status--${line.statusKey}`">{{ line.status }}</span>
          <span v-if="line.detail" class="ccn-mse-detail">{{ line.detail }}</span>
        </li>
      </ul>
    </section>
    <section v-if="consentText" class="ccn-block" aria-label="Consent for services">
      <h4 class="ccn-block-title">Consent for services</h4>
      <p class="ccn-prose">{{ consentText }}</p>
    </section>
    <section v-if="medicalNecessityText" class="ccn-block" aria-label="Medical necessity">
      <h4 class="ccn-block-title">Medical necessity</h4>
      <p class="ccn-prose">{{ medicalNecessityText }}</p>
    </section>

    <section v-if="riskCopyText" class="ccn-block" aria-label="Risk assessment" data-note-section="Risk assessment">
      <div class="ccn-block-head">
        <h4 class="ccn-block-title">Risk</h4>
        <button type="button" class="ccn-copy-btn" @click="copyText(riskCopyText, 'risk')">
          {{ copiedKey === 'risk' ? 'Copied' : 'Copy' }}
        </button>
      </div>
      <p v-if="structuredChart.riskAssessment?.patientDeniesAll" class="ccn-prose">
        Patient denies all areas of risk and no contraindications.
      </p>
      <p
        v-if="(structuredChart.riskAssessment?.protectiveFactors || []).length"
        class="ccn-prose"
      >
        Protective factors:
        {{ (structuredChart.riskAssessment.protectiveFactors || []).join('; ') }}
      </p>
      <ul v-else-if="riskAreas.length" class="ccn-risk-list">
        <li v-for="(area, idx) in riskAreas" :key="idx">
          <strong>{{ area.name }}</strong>
          <span v-if="area.level" class="ccn-pill ccn-pill--risk">{{ dispositionLabel(area.level) }}</span>
          <span v-if="area.details" class="ccn-risk-detail">{{ area.details }}</span>
        </li>
      </ul>
    </section>

    <section v-if="medCopyText" class="ccn-block" aria-label="Medications" data-note-section="Assessments">
      <div class="ccn-block-head">
        <h4 class="ccn-block-title">Medications</h4>
        <button type="button" class="ccn-copy-btn" @click="copyText(medCopyText, 'meds')">
          {{ copiedKey === 'meds' ? 'Copied' : 'Copy' }}
        </button>
      </div>
      <p v-if="structuredChart.medications?.noneOnFile" class="ccn-prose">No medications on file.</p>
      <p v-else-if="structuredChart.medications?.noneCurrently" class="ccn-prose">None currently.</p>
      <ul v-else-if="medItems.length" class="ccn-med-list">
        <li v-for="(med, idx) in medItems" :key="idx">
          <strong>{{ med.name }}</strong>
          <span v-if="med.dose || med.frequency || med.route || med.prescriber" class="ccn-muted"> — {{ [med.dose, med.frequency, med.route, med.prescriber && `Prescriber: ${med.prescriber}`].filter(Boolean).join(' · ') }}</span>
        </li>
      </ul>
    </section>

    <section class="ccn-block ccn-soap-block" aria-label="Progress note narrative">
      <div class="ccn-block-head">
        <h4 class="ccn-block-title">SOAP</h4>
      </div>
      <div v-if="compact" class="ccn-soap-grid">
        <button
          v-for="panel in panels"
          :key="panel.id"
          type="button"
          class="ccn-soap-grid-btn"
          :disabled="!panel.text"
          @click="copyText(panel.text, panel.id)"
        >
          {{ copiedKey === panel.id ? 'Copied' : `Copy ${panel.label || panel.title}` }}
        </button>
      </div>
      <template v-else>
        <article v-for="panel in panels" :key="panel.id" :data-note-section="noteSectionNavigationLabel(panel.title)" class="ccn-section">
          <div class="ccn-section-head">
            <h5>
              <span v-if="panel.letter" class="ccn-letter">{{ panel.letter }}</span>
              {{ panel.title.replace(/^[SOIP]\s*-\s*/i, '') }}
            </h5>
            <button type="button" class="ccn-copy-btn" @click="copyText(panel.text, panel.id)">
              {{ copiedKey === panel.id ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <pre>{{ panel.text }}</pre>
        </article>
      </template>
      <p v-if="!panels.length" class="ccn-muted">No SOAP sections on file.</p>
      <template v-if="compact && panels.length">
        <article v-for="panel in panels" :key="`body-${panel.id}`" class="ccn-section ccn-section--compact">
          <h5>
            <span v-if="panel.letter" class="ccn-letter">{{ panel.letter }}</span>
            {{ panel.title.replace(/^[SOIP]\s*-\s*/i, '') }}
          </h5>
          <pre>{{ panel.text }}</pre>
        </article>
      </template>
    </section>

    <section v-if="diagnosisRows.length || diagnosticJustification" class="ccn-block" aria-label="Diagnosis" data-note-section="Diagnoses">
      <div class="ccn-block-head">
        <h4 class="ccn-block-title">Diagnosis</h4>
        <button
          v-if="diagnosisCopyText"
          type="button"
          class="ccn-copy-btn"
          @click="copyText(diagnosisCopyText, 'dx')"
        >
          {{ copiedKey === 'dx' ? 'Copied' : 'Copy' }}
        </button>
      </div>
      <div v-for="diagnosis in diagnosisRows" :key="diagnosis.code" class="ccn-subblock">
        <p class="ccn-dx-line"><strong>{{ [diagnosis.code, diagnosis.description].filter(Boolean).join(' — ') }}</strong></p>
        <p v-if="/^F43\.2/.test(diagnosis.code)" class="ccn-prose">Precipitating event month and year: {{ diagnosis.stressorEventMonth || 'Not recorded in this signed version' }}</p>
        <p class="ccn-prose">{{ diagnosis.justification || 'Justification not recorded in this signed version.' }}</p>
      </div>
      <p v-if="!diagnosisRows.length && diagnosticJustification" class="ccn-prose">{{ diagnosticJustification }}</p>
    </section>

    <section v-if="!compact && (providerAttestationStatement || supervisorCosignStatement || pastCosigns.length)" class="ccn-block ccn-esign" aria-label="Electronic signatures" data-note-section="Signature">
      <h4 class="ccn-block-title">Electronic signatures</h4>
      <p v-if="Number(note.clinicalVersion?.revisionNumber) > 1" class="ccn-field-hint">The original author signature below belongs to version 1. Note versions above identifies the signatures covering each amended version.</p>
      <button
        v-if="providerAttestationStatement"
        type="button"
        class="ccn-esign-line"
        @click="showProviderSigMeta = !showProviderSigMeta"
      >
        {{ providerAttestationStatement }}
        <span class="ccn-esign-hint">{{ showProviderSigMeta ? 'Hide details' : 'Show e-signature details' }}</span>
      </button>
      <dl v-if="showProviderSigMeta && note.attestation" class="ccn-esign-meta">
        <div><dt>Signed at</dt><dd>{{ formatTimestamp(note.attestation.attestedAt || note.providerSignedAt) }}</dd></div>
        <div v-if="note.attestation.ipAddress"><dt>IP address</dt><dd>{{ note.attestation.ipAddress }}</dd></div>
        <div v-if="note.attestation.userAgent"><dt>Device</dt><dd class="ccn-esign-ua">{{ note.attestation.userAgent }}</dd></div>
      </dl>
      <button
        v-if="supervisorCosignStatement"
        type="button"
        class="ccn-esign-line ccn-esign-line--sup"
        @click="showSupervisorSigMeta = !showSupervisorSigMeta"
      >
        {{ supervisorCosignStatement }}
        <span class="ccn-esign-hint">{{ showSupervisorSigMeta ? 'Hide details' : 'Show e-signature details' }}</span>
      </button>
      <dl v-if="!amendmentPending && showSupervisorSigMeta && note.supervisorCosign" class="ccn-esign-meta">
        <div><dt>Reviewed at</dt><dd>{{ formatTimestamp(note.supervisorCosign.cosignedAt || note.supervisorCosignedAt) }}</dd></div>
        <div v-if="note.supervisorCosign.ipAddress"><dt>IP address</dt><dd>{{ note.supervisorCosign.ipAddress }}</dd></div>
        <div v-if="note.supervisorCosign.userAgent"><dt>Device</dt><dd class="ccn-esign-ua">{{ note.supervisorCosign.userAgent }}</dd></div>
      </dl>
      <article v-for="signature in pastCosigns" :key="`${signature.cosignedAt}-${signature.contentHash}`" class="ccn-addendum" aria-label="Earlier supervisor signature">
        <strong>Earlier signed version · supervisor cosign</strong>
        <p>{{ signature.statement || `${signature.signerLabel || 'Supervisor'} approved the earlier version.` }}</p>
        <small>Signed {{ formatTimestamp(signature.cosignedAt) }} · {{ signature.signerLabel || 'Supervisor' }}</small>
        <p class="ccn-field-hint">This signature applies to the version reviewed at that time. Later additions require their own sign-off.</p>
      </article>
      <p v-if="amendmentPending" role="status">New additions are awaiting supervisor sign-off. Earlier signatures remain on record.</p>
    </section>

    <section v-if="canOpenClaim" class="ccn-block ccn-audit" aria-label="Signature and claim audit">
      <h4 class="ccn-block-title">Signature & claim data</h4>
      <dl class="ccn-facts-grid">
        <div>
          <dt>Provider</dt>
          <dd>{{ clinicianDisplay || '—' }}</dd>
        </div>
        <div>
          <dt>Signer NPI in credentialing</dt>
          <dd>{{ providerNpi || '—' }}</dd>
        </div>
        <div>
          <dt>{{ note.providerReview ? 'Provider review' : 'Provider signed' }}</dt>
          <dd>{{ note.providerReview ? `Reviewed ${formatTimestamp(note.providerReview.reviewedAt)}` : note.providerSignedAt ? formatTimestamp(note.providerSignedAt) : 'Not signed' }}</dd>
        </div>
        <div v-if="note.supervisorCosignedAt || note.needsSupervisorCosign || amendmentPending">
          <dt>Supervisor cosign</dt>
          <dd>{{ amendmentPending ? 'Awaiting amendment sign-off' : note.supervisorCosignedAt ? formatTimestamp(note.supervisorCosignedAt) : (note.needsSupervisorCosign ? 'Awaiting' : '—') }}</dd>
        </div>
        <div>
          <dt>Billing NPI on claim</dt>
          <dd>{{ note.linkedClaim?.billingNpi || (note.claimLookupUnavailable || note.claimLookupAmbiguous ? 'Unavailable' : 'Not recorded on a claim') }}</dd>
        </div>
        <div>
          <dt>Rendering NPI on claim</dt>
          <dd>{{ note.linkedClaim?.renderingNpi || (note.claimLookupUnavailable || note.claimLookupAmbiguous ? 'Unavailable' : 'Not recorded on a claim') }}</dd>
        </div>
        <div v-if="note.claimConfiguration && !note.linkedClaim?.billingNpi"><dt>Currently configured billing NPI</dt><dd>{{ note.claimConfiguration.billingNpi || 'Unresolved' }}</dd></div>
        <div v-if="note.claimConfiguration && !note.linkedClaim?.renderingNpi"><dt>Currently configured rendering NPI</dt><dd>{{ note.claimConfiguration.renderingNpi || 'Unresolved' }}</dd></div>
        <div v-if="note.effectiveServiceDetails?.locationAddress"><dt>Documented service address</dt><dd>{{ note.effectiveServiceDetails.locationAddress }}</dd></div>
        <div><dt>Documented service location</dt><dd>{{ locationDisplay || 'Not recorded' }}</dd></div>
        <div><dt>Documented place of service</dt><dd>{{ note.effectiveServiceDetails?.placeOfService || note.sessionTiming?.placeOfService || 'Not recorded' }}</dd></div>
        <div v-if="note.linkedClaim"><dt>Place of service on claim</dt><dd>{{ note.linkedClaim.placeOfService || 'Not recorded on claim' }}</dd></div>
        <div v-if="note.linkedClaim?.reference"><dt>Claim reference</dt><dd>{{ note.linkedClaim.reference }} · {{ note.linkedClaim.linkSource === 'note' ? 'Linked clinical note' : 'Linked encounter' }}</dd></div>
        <div>
          <dt>Claim status</dt>
          <dd>{{ claimStatusLabel }}</dd>
        </div>
        <div v-if="note.clientPayer?.memberId">
          <dt>Member ID</dt>
          <dd>{{ note.clientPayer.memberId }}</dd>
        </div>
        <div v-if="unitsDisplay">
          <dt>Billed units</dt>
          <dd>{{ unitsDisplay }}</dd>
        </div>
      </dl>
    </section>

    <section v-if="!compact" :id="`post-signature-entries-${note.id}`" class="ccn-block" aria-label="Addenda and amendments">
      <h4 class="ccn-block-title">Separate addenda and late entries</h4>
      <p class="ccn-field-hint">This note is complete. Add missing or newly available information below in your own words. The original signed note remains intact; your addition receives its own author, date and signature.</p>
      <article v-for="item in addenda" :key="item.id" class="ccn-addendum">
        <strong>{{ entryLabel(item.entryKind) }}</strong>
        <p>{{ item.body }}</p>
        <p v-if="item.reason">Reason: {{ item.reason }}</p>
        <small>{{ formatTimestamp(item.createdAt) }} · user #{{ item.createdByUserId }}</small>
        <small v-if="item.authorSignedAt"> · Author signed {{ formatTimestamp(item.authorSignedAt) }}</small>
      </article>
      <p v-if="!addenda.length" class="ccn-muted">No post-signature entries yet.</p>
      <template v-if="canSignClinicalEntry">
      <button type="button" data-testid="create-addendum" class="ccn-copy-btn" :aria-expanded="addendumOpen" :aria-controls="`addendum-editor-${note.id}`" :disabled="savingAddendum" @click="addendumOpen = !addendumOpen">{{ addendumOpen ? 'Hide addendum' : 'Create addendum' }}</button>
      <div v-show="addendumOpen" :id="`addendum-editor-${note.id}`" data-testid="addendum-editor">
      <label>Additional information <textarea v-model="addendumDraft" class="ccn-addendum-input" rows="6" maxlength="20000" :placeholder="entryKind === 'correction' ? 'Identify the original error and document the corrected information…' : 'Add the information that was missing from this session note…'" /></label>
      <label>Reason for adding this information <input v-model="entryReason" data-testid="entry-reason" class="ccn-addendum-input" maxlength="2000" placeholder="For example, worksheet reviewed after the session" /></label>
      <details class="ccn-entry-options"><summary>Late entry options</summary>
      <label>Entry type
        <select v-model="entryKind" data-testid="entry-kind">
          <option value="addendum">Addendum — additional information</option>
          <option value="late_entry">Late entry — previously omitted information</option>
        </select>
      </label>
      <p class="ccn-field-hint">{{ entryHint }}</p>
      </details>
      <p class="ccn-field-hint">Use Create amendment in Note versions to revise the signed narrative or service context.</p>
      <label><input v-model="authorAttested" data-testid="author-attestation" type="checkbox" /> I authored and reviewed this independent entry and electronically sign it as accurate. It will retain my signature and the current date.</label>
      <button type="button" data-testid="sign-entry" class="ccn-copy-btn ccn-copy-btn--primary" :disabled="savingAddendum || !addendumDraft.trim() || !entryReason.trim() || !authorAttested || (serviceCorrection && !serviceChangeAttested)" @click="saveAddendum">
        {{ savingAddendum ? 'Saving…' : 'Sign addition and send for review' }}
      </button>
      <p v-if="amendmentPending" role="status">Entry signed; supervisor approval is required. No claim was created or transmitted. Service corrections await a separate billing decision.</p>
      <p v-if="addendumError" class="ccn-error">{{ addendumError }}</p>
      </div>
      </template>
      <p v-else class="ccn-field-hint">Clinical additions require the clinical author’s own signature. Billing changes can be proposed through Create amendment in Note versions.</p>
    </section>

    <CoveringNoteSignature v-if="note.coveringAuthority || note.coveringAttestation" :note="note" @signed="emit('amended', $event)" />
    <ConfidentialClinicalEntries data-note-section="Confidential addendums" v-if="!compact && note.id && note.clientId && note.agencyId && (note.canSignClinicalNote || Number(note.providerSignedByUserId) === Number(authStore.user?.id))" attached :note-id="note.id" :agency-id="note.agencyId" :client-id="note.clientId" />
    <SessionSupportingMaterials v-if="!compact && note.clinicalSessionId" :key="note.clinicalSessionId" :clinical-session-id="note.clinicalSessionId" />

    <section v-if="!compact && !note.historyHold && canAmendBilling && note.clinicalSessionId" class="ccn-block" aria-label="Billing amendment">
      <h4 class="ccn-block-title">Claim corrections</h4>
      <p class="ccn-field-hint">Request clinical service corrections above. Billing staff review claim-only coding and charge corrections in the Billing Workspace, with a documented reason.</p>
    </section>
  </div>
</template>

<script setup>
import CoveringNoteSignature from './CoveringNoteSignature.vue';
import { clinicalClientPresent, mentalStatusOmissionReason } from '../../utils/clinicalEncounterRequirements.js';
import InternalDiagnosticCriteriaReview from './InternalDiagnosticCriteriaReview.vue';
import { canAccessMedicalBilling } from '../../config/medicalBillingAccess.js';
import ConfidentialClinicalEntries from './ConfidentialClinicalEntries.vue';
import SessionSupportingMaterials from './SessionSupportingMaterials.vue';
import ClinicalNoteVersionHistory from './ClinicalNoteVersionHistory.vue';
import { noteSectionKind } from '../../utils/clinicalNoteRecordSections.js';
import { noteSectionNavigationLabel } from '../../utils/clinicalNoteNavigation.js';
import { computed, ref, watch } from 'vue';
import api from '../../services/api.js';
import { MSE_DOMAINS } from '../../utils/noteAidSessionQueue.js';
import {
  buildDisplaySections,
  extractSections,
  formatChartClinicalNoteCopy,
  formatMedicationsText,
  formatMentalStatusExamLines,
  formatRiskAssessmentText,
  formatObjectiveRatingLine,
  SOAP_SECTION_DEFS
} from '../../utils/noteAidUiHelpers.js';
import { useAuthStore } from '../../store/auth.js';

const props = defineProps({
  linkedReviewId: {type:String,default:''},
  note: { type: Object, required: true },
  compact: { type: Boolean, default: false }
});

const emit = defineEmits(['open-claim', 'amended']);
const versionHistory = ref(null);
defineExpose({ openRevision: revisionId => versionHistory.value?.openRevision(revisionId), openCorrection: () => versionHistory.value?.openCorrection() });

const authStore = useAuthStore();
const copiedKey = ref('');
const copiedFull = ref(false);
const showProviderSigMeta = ref(false);
const showSupervisorSigMeta = ref(false);
const linkedReview = computed(()=>props.linkedReviewId && props.note?.reviewRequests?.find(item=>item.id===props.linkedReviewId && item.source==='supervisor'));
const addendumDraft = ref('');
const addendumOpen = ref(false);
const entryKind = ref('addendum');
const entryReason = ref('');
const authorAttested = ref(false);
const entryLabel = kind => ({ addendum: 'Addendum', correction: 'Amendment / correction', late_entry: 'Late entry' }[kind] || 'Historical entry');
const entryHint = computed(() => ({
  addendum: 'Add information that became available after the original entry. Explain what is being added and why.',
  correction: 'Identify what was incorrect and provide the corrected information. The original remains visible.',
  late_entry: 'Document information you recall from the encounter that was omitted originally. Explain the delay; the entry will not be backdated.'
}[entryKind.value]));
const serviceCorrection=ref(false),serviceChangeAttested=ref(false),correctedServices=ref([{procedureCode:'',units:1}]);
watch(entryKind,()=>{ serviceCorrection.value=false; serviceChangeAttested.value=false; });
watch([addendumDraft,entryReason,entryKind,serviceCorrection,correctedServices],()=>{authorAttested.value=false;},{deep:true});
watch(correctedServices,()=>{serviceChangeAttested.value=false;},{deep:true});
watch(()=>props.note?.id,()=>{
  addendumOpen.value=false;addendumDraft.value='';entryKind.value='addendum';entryReason.value='';authorAttested.value=false;addendumError.value='';
  serviceCorrection.value=false;serviceChangeAttested.value=false;correctedServices.value=[{procedureCode:'',units:1}];
});
const savingAddendum = ref(false);
const addendumError = ref('');
const amendedNoteId = ref(null);
const amendmentPending = computed(() => amendedNoteId.value === Number(props.note?.id)
  || (!!props.note?.addenda?.length && !!props.note?.needsSupervisorCosign && !props.note?.supervisorCosignedAt));
const pastCosigns = computed(() => {
  const history = props.note?.supervisorCosignHistory || props.note?.metadata?.supervisorCosignHistory || [];
  const entries = [...history, ...(amendmentPending.value && props.note?.supervisorCosign ? [props.note.supervisorCosign] : [])];
  return entries.filter((entry, index) => entries.findIndex(other => other.cosignedAt === entry.cosignedAt && other.contentHash === entry.contentHash) === index);
});
const localAddenda = ref([]);
watch(() => props.note?.id, () => { localAddenda.value = []; amendedNoteId.value = null; });
watch(() => props.note?.supervisorCosignedAt, value => { if (value) amendedNoteId.value = null; });
let copiedTimer = null;

const addenda = computed(() => {
  const fromNote = Array.isArray(props.note?.addenda) ? props.note.addenda : [];
  return localAddenda.value.length ? localAddenda.value : fromNote;
});

const structuredChart = computed(() =>
  props.note?.structuredChart || props.note?.metadata?.structuredChart || {}
);

const roleNorm = computed(() => String(authStore.user?.role || '').toLowerCase());
const legacyPendingAmendment = computed(() => (props.note?.serviceDetailAmendments || []).filter(entry => !entry.approvedAt && !entry.supersededByAmendmentId).at(-1) || null);
const canSignClinicalEntry = computed(() => typeof props.note?.canSignAddendum === 'boolean' ? props.note.canSignAddendum : ['provider', 'supervisor'].includes(roleNorm.value));
function onVersionChanged(result) { emit('amended', result); }
const canAmendBilling = computed(() => canAccessMedicalBilling(authStore.user, props.note?.agencyId || props.note?.agency_id));
const canOpenClaim = computed(() => typeof props.note?.canViewClaimData === 'boolean' ? props.note.canViewClaimData : canAmendBilling.value);

const claimStatusLabel = computed(() => {
  if (props.note?.claimLookupAmbiguous) return 'Multiple possible claims · review in billing';
  if (props.note?.claimLookupUnavailable) return 'Claim details unavailable';
  if (props.note?.linkedClaim?.statusLabel) return props.note.linkedClaim.statusLabel;
  return props.note?.linkedClaim ? 'Waiting' : 'No claim yet';
});

const claimLinkActive = computed(() => canOpenClaim.value && !!props.note?.linkedClaim?.id);
const claimLinkTitle = computed(() => {
  if (!canOpenClaim.value) return 'Claim details are available to admin, support, billing, and super admin';
  if (!props.note?.linkedClaim?.id) return 'No billing claim linked yet';
  return 'Open billing claim';
});

function onClaimClick() {
  if (!claimLinkActive.value) return;
  emit('open-claim', props.note.linkedClaim);
}

const units = computed(() => Number(props.note?.billingPrimaryUnits || props.note?.metadata?.billingPrimaryUnits || 1));
const serviceCodeDisplay = computed(() => {
  const code = String(props.note?.serviceCode || '').toUpperCase();
  if (!code) return '';
  if (code === '90834' && units.value >= 2) return '90834 × 2 (EXTENDED ENCOUNTER)';
  return code;
});

const unitsDisplay = computed(() => {
  const code = String(props.note?.serviceCode || '').toUpperCase();
  if (!code) return '';
  return `${code} × ${units.value}`;
});

const clinicianDisplay = computed(() => {
  const s = props.note?.treatingClinician || props.note?.providerSigner;
  if (s?.name && s?.credentials) return `${s.name}, ${s.credentials}`;
  if (s?.name) return s.name;
  return '';
});

const providerAttestationStatement = computed(() => {
  const stmt = String(props.note?.attestation?.statement || '').trim();
  if (stmt) return stmt;
  if (!props.note?.providerSignedAt) return '';
  const who = [props.note?.providerSigner?.name, props.note?.providerSigner?.credentials].filter(Boolean).join(', ') || 'Provider';
  return `${who}, signed this note and declared this information to be accurate and complete and marked the note as medically necessary on ${formatTimestamp(props.note.providerSignedAt)}.`;
});

const supervisorCosignStatement = computed(() => {
  const signature = props.note?.signatures?.find(row => row.role === 'supervisor');
  if (Number(props.note?.clinicalVersion?.revisionNumber) > 1) {
    return signature ? `${signature.signerLabel} electronically signed this version on ${formatTimestamp(signature.signedAt)}.` : '';
  }
  const stmt = String(props.note?.supervisorCosign?.statement || '').trim();
  if (stmt) return stmt;
  if (!props.note?.supervisorCosignedAt) return '';
  const who = signature?.signerLabel || props.note?.supervisorCosign?.signerLabel || 'Supervisor';
  return `${who}, reviewed and signed this note and approved it for clinical documentation under their license on ${formatTimestamp(props.note.supervisorCosignedAt)}.`;
});

const providerNpi = computed(() => props.note?.providerSigner?.npi || null);

const participantsDisplay = computed(() => props.note?.effectiveServiceDetails?.participants || structuredChart.value?.participants || '');

const durationDisplay = computed(() => {
  const d = props.note?.effectiveServiceDetails?.durationMinutes ?? props.note?.durationMinutes ?? structuredChart.value?.durationMinutes ?? props.note?.sessionTiming?.durationMinutes;
  if (d == null || d === '') return '';
  return `${d} min`;
});

const startEndDisplay = computed(() => {
  const start = props.note?.effectiveServiceDetails?.startTime || props.note?.startTime || structuredChart.value?.startTime;
  const end = props.note?.effectiveServiceDetails?.endTime || props.note?.endTime || structuredChart.value?.endTime;
  const zone = props.note?.sessionTiming?.sourceTimezone;
  if (start && end) return `${start} – ${end}${zone ? ` (${zone})` : ''}`;
  if (props.note?.sessionTiming?.startAt) {
    try {
      const utcDate = value => {
        const raw = String(value).replace(' ', 'T');
        return new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(raw) ? raw : `${raw}Z`);
      };
      const s = utcDate(props.note.sessionTiming.startAt);
      const e = props.note.sessionTiming.endAt ? utcDate(props.note.sessionTiming.endAt) : null;
      const opts = { hour: 'numeric', minute: '2-digit', timeZone: zone || 'UTC' };
      const times = e
        ? `${s.toLocaleTimeString([], opts)} – ${e.toLocaleTimeString([], opts)}`
        : s.toLocaleTimeString([], opts);
      return `${times} (${zone || 'UTC'})`;
    } catch {
      return '';
    }
  }
  return start || end || '';
});

const locationDisplay = computed(
  () => props.note?.effectiveServiceDetails?.locationLabel || props.note?.sessionTiming?.locationLabel || props.note?.locationLabel || structuredChart.value?.locationLabel || ''
);

const noteSections = computed(() => extractSections(props.note?.outputJson || {}));
const sectionText = kind => Object.entries(noteSections.value).find(([title]) => noteSectionKind(title) === kind)?.[1] || '';
const presentingProblemText = computed(() => sectionText('presenting'));
const consentText = computed(() => sectionText('consent'));
const medicalNecessityText = computed(() => sectionText('necessity'));
const panels = computed(() => {
  const sections = Object.fromEntries(Object.entries(noteSections.value).filter(([title]) => {
    const kind = noteSectionKind(title);
    if (['presenting', 'consent', 'necessity'].includes(kind)) return false;
    if (kind === 'mse' && showMse.value) return false;
    if (['diagnosis', 'justification'].includes(kind) && (diagnosisRows.value.length || diagnosticJustification.value)) return false;
    return true;
  }));
  const built = buildDisplaySections(sections);
  return built.map((p) => {
    const def = SOAP_SECTION_DEFS.find((d) => d.key === p.id || d.key === p.title);
    return { ...p, label: def?.label || p.title };
  });
});

const objectiveRatings = computed(() => props.note?.objectiveRatings || []);

const diagnosticJustification = computed(() =>
  String(props.note?.diagnosticJustification || structuredChart.value?.diagnosticJustification || '').trim()
);

const diagnosisRows = computed(() => {
  const source=structuredChart.value?.diagnoses?.length ? structuredChart.value.diagnoses : structuredChart.value?.intakeDiagnoses;
  const rows=Array.isArray(source)&&source.length?source:props.note?.primaryDiagnosis?[props.note.primaryDiagnosis]:[];
  return rows.map((d,index)=>({code:d.icd10_code || d.icd10Code || d.code,description:d.description || '',stressorEventMonth:d.stressorEventMonth || d.stressor_event_month || d.review?.stressor_event_month,justification:d.justification || (rows.length===1?diagnosticJustification.value:'')}));
});

const primaryDxLabel = computed(() => {
  const dx = props.note?.primaryDiagnosis;
  if (!dx) return '';
  return [dx.icd10Code, dx.description].filter(Boolean).join(' — ');
});

const hasSessionFacts = computed(() =>
  !!(props.note?.clinicalSessionId || props.note?.sessionTiming?.appointmentId || participantsDisplay.value || clinicianDisplay.value
    || durationDisplay.value
    || startEndDisplay.value
    || locationDisplay.value
    || props.note?.dateOfService
    || props.note?.serviceCode
    || clinicianDisplay.value
    || props.note?.clientPayer?.name)
);

const showMse = computed(() =>
  !!(mseOmissionReason.value || structuredChart.value?.mentalStatusExam)
);

const mseOmissionReason = computed(()=>mentalStatusOmissionReason({serviceCode:serviceCodeDisplay.value,clientPresent:clinicalClientPresent({...props.note?.metadata,structuredChart:structuredChart.value}),reason:structuredChart.value?.skippedMseReason}));
const mseLines = computed(() => {
  const mse = structuredChart.value?.mentalStatusExam;
  if (!mse) return [];
  if (mse.allNotAssessed) {
    return [{ domain: 'All domains', status: 'Not assessed', statusKey: 'not_assessed', detail: '' }];
  }
  if (mse.allNormal) {
    return [{ domain: 'All domains', status: 'Normal', statusKey: 'normal', detail: '' }];
  }
  const domainKeys = Object.keys(mse.domains || {}).length
    ? [...new Set([...MSE_DOMAINS, ...Object.keys(mse.domains || {})])]
    : MSE_DOMAINS;
  const lines = domainKeys.map((domain) => {
    const val = mse.domains?.[domain] || { status: '', option: '', detail: '' };
    const option = String(val.option || '').trim();
    const statusRaw = String(val.status || '').toLowerCase();
    let status = option;
    let statusKey = 'selected';
    if (!status) {
      if (statusRaw === 'not_assessed') {
        status = 'Not assessed';
        statusKey = 'not_assessed';
      } else if (statusRaw === 'abnormal') {
        status = 'Abnormal';
        statusKey = 'abnormal';
      } else if (statusRaw === 'normal') {
        status = 'Normal';
        statusKey = 'normal';
      } else if (statusRaw && statusRaw !== 'selected') {
        status = String(val.status);
        statusKey = 'selected';
      } else {
        status = '—';
        statusKey = 'empty';
      }
    }
    return {
      domain,
      status,
      statusKey,
      detail: String(val.detail || '').trim()
    };
  }).filter((l) => l.statusKey !== 'empty');
  if (props.compact) {
    const notable = lines.filter((l) => l.statusKey === 'abnormal' || l.detail);
    return notable.length ? notable : lines.slice(0, 6);
  }
  return lines;
});

const riskAreas = computed(() => {
  const risk = structuredChart.value?.riskAssessment;
  if (!risk) return [];
  if (risk.patientDeniesAll) return [];
  const items = risk.items && typeof risk.items === 'object' ? risk.items : null;
  if (items && Object.keys(items).length) {
    return Object.entries(items)
      .map(([name, cell]) => ({
        name,
        level: String(cell?.option || cell?.status || '').trim(),
        details: String(cell?.detail || '').trim()
      }))
      .filter((a) => a.level);
  }
  return (risk.areas || []).filter((a) => String(a?.name || '').trim());
});

const medItems = computed(() =>
  (structuredChart.value?.medications?.items || []).filter((m) => String(m?.name || '').trim())
);

const mseCopyText = computed(() => {
  if (mseOmissionReason.value) return mseOmissionReason.value;
  return formatMentalStatusExamLines(structuredChart.value?.mentalStatusExam, { domains: MSE_DOMAINS }).join('\n');
});

const riskCopyText = computed(() => formatRiskAssessmentText(structuredChart.value?.riskAssessment));
const medCopyText = computed(() => formatMedicationsText(structuredChart.value?.medications));

const diagnosisCopyText = computed(() => {
  const bits = [];
  if(diagnosisRows.value.length) bits.push(...diagnosisRows.value.map(d=>`${d.code} ${d.description}\n${d.justification}`.trim()));
  else if (diagnosticJustification.value) bits.push(`Justification: ${diagnosticJustification.value}`);
  return bits.join('\n\n');
});

const ratingsCopyText = computed(() =>
  objectiveRatings.value.map((r) => formatObjectiveRatingLine(r)).join('\n')
);

const signStatusLabel = computed(() => {
  const sentCorrection = (props.note?.reviewRequests || []).find(request => request.action === 'changes_needed'
    && !request.resolvedAt && request.resolutionMode !== 'signed_addendum');
  const awaitingReview = sentCorrection?.correctionSubmittedRevisionId
    && Number(sentCorrection.correctionSubmittedRevisionId) === Number(props.note?.versions?.pendingRevisionId);
  if (awaitingReview) return 'Awaiting supervisor amendment sign-off';
  if (sentCorrection) return 'Changes needed';
  if (amendmentPending.value) return 'Awaiting supervisor amendment sign-off';
  if (props.note?.supervisorCosignedAt) return 'Supervisor signed';
  if (Number(props.note?.clinicalVersion?.revisionNumber)>1 && !props.note?.versions?.pendingRevisionId) return 'Amended version approved';
  if (props.note?.providerSignedAt && props.note?.needsSupervisorCosign) return 'Awaiting supervisor';
  if (props.note?.providerReview) return 'Review complete — no signature required';
  if (props.note?.providerSignedAt) return 'Provider signed';
  return 'Unsigned';
});

async function saveAddendum() {
  const body = String(addendumDraft.value || '').trim();
  const noteId = Number(props.note?.id || 0);
  if (!canSignClinicalEntry.value || entryKind.value === 'correction' || !body || !noteId || !entryReason.value.trim() || !authorAttested.value || (serviceCorrection.value && !serviceChangeAttested.value) || savingAddendum.value) return;
  savingAddendum.value = true;
  addendumError.value = '';
  try {
    const res = await api.post(`/medical-billing/notes/${noteId}/addenda`, {
      agencyId: props.note?.agencyId || undefined,
      body,
      entryKind: entryKind.value,
      reason: entryReason.value.trim(),
      authorAttested: authorAttested.value,
      ...(serviceCorrection.value?{serviceLines:correctedServices.value,serviceChangeAttested:serviceChangeAttested.value}:{})
    }, { skipGlobalLoading: true });
    if (Number(props.note?.id) !== noteId) return;
    const rows = Array.isArray(res?.data?.addenda) ? res.data.addenda : [];
    localAddenda.value = rows.map((a) => ({
      id: a.id,
      body: a.body,
      entryKind: a.entry_kind || a.entryKind,
      reason: a.entry_reason || a.reason,
      authorSignedAt: a.author_signed_at || a.authorSignedAt,
      createdByUserId: a.created_by_user_id || a.createdByUserId,
      createdAt: a.created_at || a.createdAt
    }));
    amendedNoteId.value = noteId;
    emit('amended', { noteId, agencyId: props.note?.agencyId, addenda: rows });
    addendumDraft.value = '';
    entryReason.value='';authorAttested.value=false;
    serviceCorrection.value=false;serviceChangeAttested.value=false;correctedServices.value=[{procedureCode:'',units:1}];
  } catch (e) {
    if (Number(props.note?.id) === noteId) addendumError.value = e.response?.data?.error?.message || e.message || 'Could not save entry';
  } finally {
    savingAddendum.value = false;
  }
}


function formatDos(raw) {
  return String(raw || '').slice(0, 10);
}

function formatNoteType(raw) {
  return String(raw || '').replace(/_/g, ' ');
}

function formatTimestamp(raw) {
  try {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return String(raw || '');
  }
}

function dispositionLabel(raw) {
  return String(raw || '').replace(/_/g, ' ');
}

async function copyText(text, key) {
  const t = String(text || '').trim();
  if (!t) return;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(t);
    } else {
      const ta = document.createElement('textarea');
      ta.value = t;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    copiedKey.value = key;
    if (copiedTimer) window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => {
      copiedKey.value = '';
      copiedTimer = null;
    }, 1500);
  } catch {
    // ignore
  }
}

async function copyFullNote() {
  const text = formatChartClinicalNoteCopy({
    note: { ...props.note, addenda: addenda.value, supervisorCosignHistory: pastCosigns.value, ...(amendmentPending.value ? { supervisorCosign: null, needsSupervisorCosign: true } : {}) },
    panels: [
      ...[
        { title: 'Presenting problem', text: presentingProblemText.value },
        { title: 'Consent for services', text: consentText.value },
        { title: 'Medical necessity', text: medicalNecessityText.value }
      ].filter(panel => panel.text),
      ...panels.value
    ],
    mseDomains: MSE_DOMAINS
  });
  await copyText(text, 'full');
  copiedFull.value = copiedKey.value === 'full';
  if (copiedFull.value) {
    window.setTimeout(() => { copiedFull.value = false; }, 1500);
  }
}
</script>

<style scoped>
.ccn-view { padding: 4px 2px 20px; color: #0f172a; }
.ccn-view--compact {
  padding: 0;
  max-height: min(70vh, 520px);
  overflow: auto;
}
.ccn-muted { color: #64748b; font-size: 0.82rem; }
.ccn-head {
  display: flex; justify-content: space-between; gap: 16px; align-items: flex-start;
  margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid #e2e8f0;
}
.ccn-head h3 { margin: 0; font-size: 1.05rem; font-weight: 750; }
.ccn-meta-line { margin: 4px 0 0; color: #64748b; font-size: 0.82rem; }
.ccn-head-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
.ccn-sign { font-size: 0.75rem; color: #0f766e; font-weight: 700; }
.ccn-claim-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  border-radius: 10px;
  padding: 6px 10px;
  font: inherit;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}
.ccn-claim-link.is-disabled,
.ccn-claim-link:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  color: #94a3b8;
}
.ccn-claim-status {
  font-weight: 600;
  color: #0f766e;
  background: #ccfbf1;
  border-radius: 999px;
  padding: 1px 8px;
  font-size: 0.72rem;
}
.ccn-audit {
  margin-top: 8px;
  border: 1px dashed #94a3b8;
  background: #f8fafc;
}
.ccn-esign {
  border-color: #bfdbfe;
  background: #eff6ff;
}
.ccn-esign-line {
  display: block;
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  padding: 6px 0;
  font: inherit;
  font-size: 0.86rem;
  line-height: 1.45;
  color: #1e3a8a;
  font-weight: 600;
  cursor: pointer;
}
.ccn-esign-line--sup { color: #334155; }
.ccn-esign-hint {
  display: block;
  margin-top: 4px;
  font-size: 0.72rem;
  font-weight: 700;
  color: #2563eb;
  text-decoration: underline;
}
.ccn-esign-meta {
  margin: 0 0 8px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 6px 12px;
  font-size: 0.78rem;
}
.ccn-esign-meta dt { color: #64748b; font-weight: 700; }
.ccn-esign-meta dd { margin: 0; color: #0f172a; word-break: break-word; }
.ccn-esign-ua { font-size: 0.7rem; color: #475569; }
.ccn-compact-actions { margin-bottom: 8px; }
.ccn-block {
  border: 1px solid #dbeafe; border-radius: 8px; background: #f8fafc;
  padding: 10px 12px; margin-bottom: 8px;
}
.ccn-view--compact .ccn-block { padding: 8px 10px; margin-bottom: 6px; }
.ccn-block-title {
  margin: 0; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.04em;
  text-transform: uppercase; color: #334155;
}
.ccn-block-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
.ccn-facts { background: #fff; border-color: #e2e8f0; }
.ccn-facts-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 8px 12px; margin: 8px 0 0;
}
.ccn-facts-grid dt {
  margin: 0; font-size: 0.68rem; font-weight: 700; text-transform: uppercase;
  letter-spacing: 0.03em; color: #64748b;
}
.ccn-facts-grid dd { margin: 2px 0 0; font-size: 0.84rem; }
.ccn-facts-grid code { font-size: 0.78rem; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; }
.ccn-dx-line { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 0.88rem; }
.ccn-dx-line code { font-size: 0.78rem; background: #ecfdf5; color: #065f46; padding: 2px 6px; border-radius: 4px; }
.ccn-pill {
  font-size: 0.65rem; font-weight: 700; text-transform: uppercase; padding: 2px 6px;
  border-radius: 999px; background: #fef3c7; color: #92400e;
}
.ccn-subblock { margin-top: 8px; }
.ccn-sublabel {
  display: block; font-size: 0.68rem; font-weight: 700; text-transform: uppercase;
  color: #64748b; margin-bottom: 4px;
}
.ccn-prose { margin: 0; white-space: pre-wrap; line-height: 1.4; font-size: 0.84rem; }
.ccn-ratings-compact { margin: 0; padding-left: 1.1rem; font-size: 0.82rem; line-height: 1.4; }
.ccn-ratings-table-wrap { overflow-x: auto; }
.ccn-ratings-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
.ccn-ratings-table th, .ccn-ratings-table td {
  text-align: left; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top;
}
.ccn-ratings-table th {
  font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.03em; color: #64748b; background: #fff;
}
.ccn-badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 1.5rem;
  padding: 0 4px; margin-right: 4px; border-radius: 4px; font-size: 0.65rem; font-weight: 800;
  background: #e0e7ff; color: #3730a3;
}
.ccn-badge--obj { background: #ccfbf1; color: #0f766e; }
.ccn-scale-val { font-size: 1rem; color: #0f766e; }
.ccn-scale-denom { color: #64748b; font-size: 0.78rem; }
.ccn-mse-list, .ccn-risk-list, .ccn-med-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.ccn-mse-list li {
  display: grid; grid-template-columns: minmax(100px, 1fr) auto 1fr; gap: 6px; align-items: baseline;
  font-size: 0.82rem; padding: 5px 6px; background: #fff; border-radius: 6px; border: 1px solid #e2e8f0;
}
.ccn-mse-list--compact li { grid-template-columns: 1fr; gap: 2px; }
.ccn-mse-domain { font-weight: 650; color: #334155; }
.ccn-mse-status { font-size: 0.72rem; font-weight: 700; text-transform: uppercase; }
.ccn-mse-status--normal { color: #0f766e; }
.ccn-mse-status--not_assessed { color: #64748b; }
.ccn-mse-status--abnormal { color: #b45309; }
.ccn-mse-detail { color: #475569; font-size: 0.8rem; }
.ccn-risk-list li, .ccn-med-list li { font-size: 0.84rem; padding: 4px 0; border-bottom: 1px solid #e2e8f0; }
.ccn-risk-detail { display: block; margin-top: 2px; color: #475569; font-size: 0.8rem; }
.ccn-soap-block { background: #fff; border-color: #e2e8f0; }
.ccn-soap-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 8px; }
.ccn-soap-grid-btn {
  border: 1px solid #99f6e4; background: #f0fdfa; color: #0f766e; font-size: 0.72rem; font-weight: 700;
  padding: 6px 8px; border-radius: 6px; cursor: pointer;
}
.ccn-soap-grid-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.ccn-section {
  border: 1px solid #e2e8f0; border-radius: 8px; background: #fafafa;
  padding: 8px 10px; margin-top: 6px;
}
.ccn-section--compact h5 {
  margin: 0 0 6px; font-size: 0.78rem; display: flex; align-items: center; gap: 6px; font-weight: 750;
}
.ccn-section-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
.ccn-section h5 { margin: 0; font-size: 0.8rem; display: flex; align-items: center; gap: 6px; font-weight: 750; }
.ccn-letter {
  width: 20px; height: 20px; border-radius: 5px; background: #ccfbf1; color: #0f766e;
  display: inline-flex; align-items: center; justify-content: center; font-size: 0.68rem; flex-shrink: 0;
}
.ccn-section pre {
  margin: 0; white-space: pre-wrap; font: inherit; color: #0f172a; line-height: 1.4; font-size: 0.84rem;
}
.ccn-view--compact .ccn-section pre { font-size: 0.8rem; max-height: 120px; overflow: auto; }
.ccn-copy-btn {
  border: 1px solid #cbd5e1; background: #fff; color: #334155; font-size: 0.7rem; font-weight: 700;
  padding: 3px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap;
}
.ccn-copy-btn--block { width: 100%; padding: 7px 10px; font-size: 0.76rem; }
.ccn-copy-btn:hover { border-color: #0f766e; color: #0f766e; }
.ccn-copy-btn--primary { background: #0f766e; border-color: #0f766e; color: #fff; }
.ccn-copy-btn--primary:hover { background: #0d9488; border-color: #0d9488; color: #fff; }
.ccn-addendum {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 8px 10px;
  margin: 6px 0;
  background: #fff;
}
.ccn-addendum p { margin: 0 0 4px; white-space: pre-wrap; font-size: 0.84rem; }
.ccn-addendum small { color: #64748b; }
.ccn-addendum-input {
  width: 100%;
  margin-top: 8px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 8px;
  font: inherit;
}
.ccn-field-hint { font-size: 0.75rem; color: #64748b; margin: 0 0 8px; }
.ccn-muted { font-size: 0.8rem; color: #64748b; }
.ccn-error { color: #b91c1c; font-size: 0.8rem; }
.ccn-view:not(.ccn-view--compact){background:#fff;border:1px solid #d1d9e1;border-radius:2px;padding:12px;color:#202a34}
.ccn-view:not(.ccn-view--compact) .ccn-block{background:#fff;border:0;border-top:1px solid #d6dee6;border-radius:0;padding:8px 0;margin:7px 0}
.ccn-view:not(.ccn-view--compact) .ccn-head,.ccn-view:not(.ccn-view--compact) .ccn-section{background:#fff;border-radius:0;padding:7px 0}
.ccn-view:not(.ccn-view--compact) .ccn-block-title{font-size:.9rem}
.ccn-view:not(.ccn-view--compact) .ccn-prose{line-height:1.55}
@media(min-width:720px){.ccn-view:not(.ccn-view--compact) .ccn-mse-list{grid-template-columns:1fr 1fr;column-gap:18px}}
</style>
