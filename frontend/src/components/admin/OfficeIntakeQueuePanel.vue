<template>
  <div class="oiq-root auricwell-client-workspace">
    <!-- Inline Consolidated Paper Packet Processor Workspace (no second window!) -->
    <EnrollmentPacketWorkspace
      v-if="activePacketClientId"
      :client-id="activePacketClientId"
      :next-packet-client-id="nextReadyPacketClientId"
      @close="closePacketWorkspace"
      @completed="onPacketCompleted"
      @moved-followup="onPacketFollowUp"
      @open-next="openNextPacket"
    />

    <template v-else>
    <!-- Header -->
    <div class="oiq-header">
      <div class="oiq-header-copy">
        <AuricWellBrand context="Enrollment review" /><h1 class="oiq-title">New Enrollments</h1>
        <p class="oiq-subtitle">
          New requests for office, school, or program services. This list shows clients who still need a provider. Current service assignments are checked automatically.
        </p>
      </div>
      <div class="oiq-header-actions">
        <button
          v-if="nextReadyPacketClientId"
          type="button"
          class="oiq-btn oiq-btn--primary"
          data-testid="open-next-packet-btn"
          @click="openPacketWorkspace(nextReadyPacketClientId)"
        >
          Open Next Packet ({{ packetCounts.ready_to_process + packetCounts.in_progress }})
        </button>
        <ClientDisplayModeToggle />
        <button v-if="canReconcileStatuses" class="oiq-btn oiq-btn--ghost" type="button" :disabled="loading || reconciling" @click="reconcileStatuses">
          {{ reconciling ? 'Updating statuses…' : 'Update statuses from current records' }}
        </button>
        <button class="oiq-btn oiq-btn--ghost" type="button" @click="loadAll" :disabled="loading">
          {{ loading ? 'Loading…' : '↺ Refresh' }}
        </button>
      </div>
    </div>

    <!-- Stats row -->
    <div class="oiq-stats-row">
      <div class="oiq-stat-card">
        <div class="oiq-stat-value">{{ filtered.length }}</div>
        <div class="oiq-stat-label">Awaiting assignment</div>
      </div>
      <div class="oiq-stat-card oiq-stat-card--green">
        <div class="oiq-stat-value">{{ recentCount }}</div>
        <div class="oiq-stat-label">Last 7 days</div>
      </div>
      <div v-if="acceptance?.agency && demoFilter === 'exclude'" class="oiq-stat-card">
        <div class="oiq-stat-value">{{ acceptance.agency.acceptanceLabel }}</div>
        <div class="oiq-stat-label">Provider acceptance rate</div>
      </div>
      <div v-if="acceptance?.agency && demoFilter === 'exclude'" class="oiq-stat-card">
        <div class="oiq-stat-value">{{ acceptance.agency.assignedCount || 0 }}</div>
        <div class="oiq-stat-label">Assigned to providers</div>
      </div>
    </div>

    <!-- Assigned: Awaiting acceptance -->
    <div class="oiq-referred-section">
      <button type="button" class="oiq-referred-toggle" @click="showReferred = !showReferred">
        <div class="oiq-referred-toggle-left">
          <span class="oiq-referred-label">Assigned: Awaiting acceptance</span>
          <span v-if="recentlyReferred.length" class="oiq-referred-count">{{ recentlyReferred.length }}</span>
          <span v-else class="oiq-referred-empty-note">none pending within 30 days</span>
        </div>
        <span class="oiq-referred-caret">{{ showReferred ? '▲' : '▼' }}</span>
      </button>
      <div v-if="showReferred" class="oiq-referred-list">
        <div v-if="!recentlyReferred.length" class="oiq-referred-none">
          No clients are currently awaiting acceptance — all assigned clients have been accepted or declined within the review window.
        </div>
        <div v-for="c in recentlyReferred" :key="c.eventId || c.id" class="oiq-referred-row">
          <div class="oiq-referred-name">
            <strong>{{ getClientLabel(c) }}</strong>
            <span class="oiq-pill oiq-pill--type">{{ clientTypeLabel(c.clientType) }}</span>
          </div>
          <div :title="`Assigned by ${c.assignedByName || 'staff member not recorded'}`" class="oiq-referred-to">
            Assigned to <strong>{{ c.providerName || '—' }}</strong>
          </div>
          <div class="oiq-referred-date">{{ formatDate(c.assignedAt) }}</div>
          <a :href="clientProfilePath(c)" class="oiq-referred-open" target="_blank" rel="noopener">Open ↗</a>
        </div>
      </div>
    </div>

    <!-- Packet Processing Queue Tabs -->
    <div v-if="packetCounts.all_packets > 0" class="oiq-packet-tabs" role="tablist" aria-label="Paper packet worklist filters">
      <button
        v-for="tab in PACKET_TABS"
        :key="tab.key"
        type="button"
        role="tab"
        class="oiq-packet-tab"
        :class="{ 'oiq-packet-tab--active': packetQueueTab === tab.key }"
        :aria-selected="packetQueueTab === tab.key"
        :data-testid="`packet-tab-${tab.key}`"
        @click="packetQueueTab = tab.key"
      >
        <span>{{ tab.label }}</span>
        <span class="oiq-packet-tab-count">{{ tab.count() }}</span>
      </button>
    </div>

    <!-- Search + sort toolbar -->
    <div class="oiq-toolbar">
      <div class="oiq-search-wrap">
        <span class="oiq-search-icon" aria-hidden="true">⌕</span>
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Search by name, age, teen, adult, email, phone, concern…"
          class="oiq-search-input"
        />
        <button v-if="searchQuery" type="button" class="oiq-search-clear" @click="searchQuery = ''">✕</button>
      </div>

      <DirectorySortControls v-model:field="sortField" v-model:order="sortOrder" :fields="sortFields" label="Sort enrollments" />

      <div class="oiq-filter-wrap">
        <select v-model="filterType" class="oiq-sort-select">
          <option value="">All types</option>
          <option value="clinical">Office / Clinical</option><option value="school">School</option>
          <option value="learning">Learning</option>
          <option value="basic_nonclinical">Coaching / Consulting</option>
        </select>
      </div>
    </div>

    <div class="oiq-enrollment-filters">
      <label>Enrollment source<select v-model="sourceFilter" aria-label="Enrollment source"><option value="">All sources</option><option v-for="source in sourceOptions" :key="source" :value="source">{{ enrollmentSourceLabel(source) }}</option></select></label>
      <label>Organization<select v-model="organizationFilter" aria-label="Enrollment organization"><option value="">All organizations</option><option v-for="organization in organizationOptions" :key="organization.id" :value="organization.id">{{ organization.name }}</option></select></label>
      <label>Care setting<select v-model="settingFilter" aria-label="Enrollment care setting"><option value="">All care settings</option><option value="office">Office</option><option value="school">School</option><option value="program">Program</option><option value="learning">Learning</option></select></label>
      <label>QA / demos<select v-model="demoFilter" aria-label="Enrollment demos"><option value="exclude">Live enrollments</option><option value="all">Include QA / demos</option><option value="only">QA / demos only</option></select></label>
      <span>{{ filtered.length }} matching enrollments</span>
    </div>
    <p class="oiq-subtitle">Enrollment source records how the request arrived. Care setting follows the client’s current school or program link and service type.</p>
    <!-- Error / empty -->
    <div v-if="successMessage" class="oiq-banner" role="status">{{ successMessage }}</div>
    <div v-if="error" class="oiq-banner oiq-banner--warn">{{ error }}</div>
    <div v-else-if="!loading && filtered.length === 0" class="oiq-empty">
      <span>{{ searchQuery ? 'No results for your search.' : 'No enrollments are awaiting assignment.' }}</span>
    </div>

    <!-- Two-column layout: list + detail panel -->
    <div class="oiq-layout" :class="{ 'oiq-layout--split': !!selected }" v-if="filtered.length || loading">
      <!-- List column -->
      <div class="oiq-list" ref="listEl">
        <div v-if="!selected" class="oiq-table-wrap">
          <table class="oiq-table">
            <thead>
              <tr>
                <th>Client</th>
                <th>Affiliation</th>
                <th>Client Status</th>
                <th>Submitted</th>
                <th>Insurance</th>
                <th>Needs</th>
                <th class="oiq-th-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="c in filtered"
                :key="c.id"
                class="oiq-tr"
                @click="select(c)"
              >
                <td class="oiq-td-client">
                  <div class="oiq-td-client-inner">
                    <div class="oiq-card-initials oiq-avatar-sm" :style="initialsStyle(c)">{{ getAvatarLetters(c) }}</div>
                    <div class="oiq-td-client-meta">
                      <div class="oiq-td-client-name-row">
                        <strong class="oiq-card-name">{{ getClientLabel(c) }}</strong>
                        <span v-if="intakeAge(c) != null" class="oiq-inline-age">Age {{ intakeAge(c) }}</span>
                        <span v-if="c.createdViaDevFill" class="oiq-pill oiq-pill--dev-fill">Dev Fill</span>
                        <span v-if="c.enrollmentReopenedSource === 'email_reply'" class="oiq-pill oiq-pill--reply">Replied</span>
                        <span v-if="needsClinicalReview(c)" class="oiq-pill oiq-pill--clinical-hold">Clinical review</span>
                      </div>
                      <div class="oiq-td-client-sub">
                        <span>{{ enrollmentSourceLabel(c.source) }}</span>
                        <template v-if="c.contactPhone"> · {{ c.contactPhone }}</template>
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  <span class="oiq-affil-pill">
                    {{ c.organizationName || enrollmentCareSetting(c) }}
                  </span>
                </td>
                <td>
                  <span class="oiq-status-pill" :class="clientStatusPillClass(c)">
                    {{ c.clientStatusLabel || formatRawStatus(c.status) || 'In Process' }}
                  </span>
                </td>
                <td class="oiq-td-date">
                  {{ formatDate(c.submissionDate || c.createdAt) }}
                </td>
                <td class="oiq-td-ins">
                  {{ c.insuranceLabel || c.intakePreferences?.insuranceOrPayment || '—' }}
                </td>
                <td class="oiq-td-needs">
                  <template v-if="isPacketUnprocessed(c)">
                    <span class="oiq-needs-badge oiq-needs-badge--packet">
                      {{ c.paperPacket.queueStatus === 'in_progress' ? 'Resume paper packet' : 'Process paper packet' }}
                    </span>
                    <span v-if="c.paperPacket?.exceptionCount" class="oiq-pill oiq-pill--clinical-hold">
                      {{ c.paperPacket.exceptionCount }} exception{{ c.paperPacket.exceptionCount === 1 ? '' : 's' }}
                    </span>
                  </template>
                  <template v-else-if="c.paperPacket?.queueStatus === 'awaiting_insurance'">
                    <span class="oiq-needs-badge oiq-needs-badge--insurance">Awaiting insurance</span>
                  </template>
                  <template v-else-if="c.paperPacket?.queueStatus === 'needs_followup'">
                    <span class="oiq-needs-badge oiq-needs-badge--followup">Needs follow-up</span>
                  </template>
                  <template v-else>
                    <span class="oiq-needs-badge oiq-needs-badge--provider">Needs provider</span>
                  </template>
                  <div v-if="c.paperPacket?.lockedByUserId" class="oiq-td-lock-note">
                    In use by {{ c.paperPacket.lockedByName || `Staff #${c.paperPacket.lockedByUserId}` }}
                  </div>
                </td>
                <td class="oiq-td-actions" @click.stop>
                  <button
                    v-if="isPacketUnprocessed(c)"
                    type="button"
                    class="oiq-action-btn oiq-action-btn--primary"
                    :data-testid="`process-packet-btn-${c.id}`"
                    @click="openPacketWorkspace(c.id)"
                  >
                    {{ c.paperPacket.queueStatus === 'in_progress' ? 'Resume Packet' : 'Process Packet' }}
                  </button>
                  <button
                    v-else
                    type="button"
                    class="oiq-action-btn oiq-action-btn--soft"
                    @click="select(c)"
                  >
                    Review
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <template v-else>
        <div
          v-for="c in filtered"
          :key="c.id"
          class="oiq-card oiq-card--compact"
          :class="{
            'oiq-card--active': selectedId === c.id
          }"
          @click="select(c)"
        >
          <QuickPostClientToExchange :client="c" />
          <span v-if="c.enrollmentReopenedSource === 'email_reply'" class="oiq-pill oiq-pill--reply">Replied to final follow-up</span>
          <div class="oiq-card-top">
            <div class="oiq-card-initials" :style="initialsStyle(c)">{{ getAvatarLetters(c) }}</div>
            <strong class="oiq-card-name oiq-card-name--compact">{{ getClientLabel(c) }}</strong>
            <span
              v-if="c.createdViaDevFill"
              class="oiq-pill oiq-pill--dev-fill"
              title="Created via Dev Fill (test enrollment)"
            >Dev Fill</span>
          </div>
        </div>
        </template>
      </div>

      <!-- Detail panel -->
      <div v-if="selected" class="oiq-detail" role="complementary" aria-label="Client detail">
        <div class="oiq-detail-header">
          <div class="oiq-detail-initials" :style="initialsStyle(selected)">{{ getAvatarLetters(selected) }}</div>
          <div class="oiq-detail-title">
            <h2>{{ getClientLabel(selected) }}</h2>
            <div class="oiq-detail-id">
              <span v-if="selected.identifierCode"># {{ selected.identifierCode }}</span>
              <span
                v-if="selected.createdViaDevFill"
                class="oiq-pill oiq-pill--dev-fill"
                title="Created via Dev Fill (test enrollment)"
              >Dev Fill</span>
              <span class="oiq-pill oiq-pill--type">{{ clientTypeLabel(selected.clientType) }}</span>
              <span class="oiq-pill oiq-pill--pathway">{{ pathwayLabel(selected) }}</span>
              <span
                v-if="needsClinicalReview(selected)"
                class="oiq-pill oiq-pill--clinical-hold"
              >Clinical review</span>
            </div>
          </div>
          <div class="oiq-detail-header-actions">
            <button
              v-if="isPacketUnprocessed(selected)"
              type="button"
              class="oiq-btn oiq-btn--primary"
              data-testid="detail-process-packet-btn"
              @click="openPacketWorkspace(selected.id)"
            >
              {{ selected.paperPacket.queueStatus === 'in_progress' ? 'Resume Packet' : 'Process Packet' }}
            </button>
            <button
              v-else-if="selected.paperPacket?.hasPacket"
              type="button"
              class="oiq-btn oiq-btn--secondary"
              @click="openPacketWorkspace(selected.id)"
            >
              View Processed Packet
            </button>
            <a
              :href="clientProfilePath(selected)"
              class="oiq-open-client"
              title="Open client profile"
              target="_blank"
              rel="noopener"
            >Open ↗</a>
            <button type="button" class="oiq-close-detail" @click="selectedId = null" title="Close">✕</button>
          </div>
        </div>

        <!-- Contact section -->
        <section class="oiq-section">
          <div class="oiq-section-title">Contact</div>
          <div class="oiq-detail-grid">
            <div v-if="selected.contactPhone">
              <span class="oiq-detail-label">Phone</span>
              <a :href="`tel:${selected.contactPhone}`" class="oiq-detail-value">{{ selected.contactPhone }}</a>
            </div>
            <div v-if="selected.adaptiveMeta?.respondent?.email">
              <span class="oiq-detail-label">Email</span>
              <a :href="`mailto:${selected.adaptiveMeta.respondent.email}`" class="oiq-detail-value">{{ selected.adaptiveMeta.respondent.email }}</a>
            </div>
            <div v-if="selected.adaptiveMeta?.respondent?.relationship && selected.adaptiveMeta.whoFor !== 'myself'">
              <span class="oiq-detail-label">Relationship</span>
              <span class="oiq-detail-value">{{ selected.adaptiveMeta.respondent.relationship }}</span>
            </div>
            <div v-if="selected.adaptiveMeta?.birthdate || selected.dateOfBirth">
              <span class="oiq-detail-label">Date of birth</span>
              <span class="oiq-detail-value">{{ formatBirthdate(selected.adaptiveMeta?.birthdate || selected.dateOfBirth) }}</span>
            </div>
            <div v-if="selected.adaptiveMeta?.homeAddress">
              <span class="oiq-detail-label">Home address</span>
              <span class="oiq-detail-value">{{ selected.adaptiveMeta.homeAddress }}</span>
            </div>
          </div>
        </section>

        <LearningEnrollmentSummary :value="selected.adaptiveMeta?.learning||selected.intakePreferences?.learning"/>
        <!-- Interests & goals -->
        <section class="oiq-section" v-if="selected.adaptiveMeta?.concerns?.length || selected.adaptiveMeta?.accomplishGoal || selected.intakePreferences?.presentingConcern">
          <div class="oiq-section-title">Interests & Goals</div>
          <div v-if="selected.adaptiveMeta?.concerns?.length" class="oiq-chips">
            <span v-for="c in selected.adaptiveMeta.concerns" :key="c" class="oiq-chip">{{ c }}</span>
          </div>
          <p v-if="selected.adaptiveMeta?.accomplishGoal" class="oiq-detail-text">
            <strong>Goals:</strong> {{ selected.adaptiveMeta.accomplishGoal }}
          </p>
          <p v-if="selected.intakePreferences?.presentingConcern" class="oiq-detail-text">
            <strong>Concern:</strong> {{ selected.intakePreferences.presentingConcern }}
          </p>
          <p v-if="selected.adaptiveMeta?.notes" class="oiq-detail-text">
            <strong>Notes:</strong> {{ selected.adaptiveMeta.notes }}
          </p>
        </section>

        <!-- Preferences -->
        <section class="oiq-section" v-if="hasPreferences(selected)">
          <div class="oiq-section-title">Preferences</div>
          <div class="oiq-detail-grid">
            <div v-if="selected.intakePreferences?.preferredModality">
              <span class="oiq-detail-label">Format</span>
              <span class="oiq-detail-value">{{ labelModality(selected.intakePreferences.preferredModality) }}</span>
            </div>
            <div v-if="scheduleLines(selected).length">
              <span class="oiq-detail-label">Availability</span>
              <div v-for="line in scheduleLines(selected)" :key="line" class="oiq-detail-value">{{ line }}</div>
            </div>
            <div v-if="selected.intakePreferences?.preferredLocation">
              <span class="oiq-detail-label">Location</span>
              <span class="oiq-detail-value">{{ selected.intakePreferences.preferredLocation }}</span>
            </div>
            <div v-if="selected.intakePreferences?.insuranceOrPayment">
              <span class="oiq-detail-label">Insurance / payment</span>
              <span class="oiq-detail-value">{{ selected.intakePreferences.insuranceOrPayment }}</span>
            </div>
          </div>
        </section>

        <!-- Submission info -->
        <section class="oiq-section">
          <div class="oiq-section-title">Submission</div>
          <div class="oiq-detail-grid">
            <div>
              <span class="oiq-detail-label">Submitted</span>
              <span class="oiq-detail-value">{{ formatDate(selected.createdAt) }}</span>
            </div>
            <div>
              <span class="oiq-detail-label">Pathway</span>
              <span class="oiq-detail-value">{{ pathwayLabel(selected) }}</span>
            </div>
            <div>
              <span class="oiq-detail-label">For</span>
              <span class="oiq-detail-value">{{ whoForLabel(selected) }}</span>
            </div>
            <div>
              <span class="oiq-detail-label">Status</span>
              <span class="oiq-detail-value">
                {{ needsClinicalReview(selected) ? 'Needs clinical review before routine matching' : 'Awaiting provider assignment' }}
              </span>
            </div>
          </div>
        </section>

        <!-- Contact notes -->
        <section v-if="selected" class="oiq-section oiq-section--notes">
          <div class="oiq-section-title">Contact notes</div>
          <p class="oiq-convert-hint">
            Internal notes for outreach before a full file is built — calls, voicemails, scheduling attempts.
          </p>
          <div v-if="notesLoadingId === selected.id" class="oiq-notes-muted">Loading notes…</div>
          <ul v-else-if="(notesByClient[selected.id] || []).length" class="oiq-notes-list">
            <li v-for="n in notesByClient[selected.id]" :key="n.id" class="oiq-note-item">
              <div class="oiq-note-meta">
                <strong>{{ n.author_name || 'Team' }}</strong>
                <span>{{ formatDate(n.created_at) }}</span>
                <span v-if="n.is_internal_only" class="oiq-pill">Internal</span>
              </div>
              <p class="oiq-note-body">{{ n.message }}</p>
            </li>
          </ul>
          <p v-else class="oiq-notes-muted">No contact notes yet.</p>
          <textarea
            v-model="noteDrafts[selected.id]"
            class="oiq-note-input"
            rows="3"
            placeholder="Add a contact note (call outcome, next step, etc.)"
          />
          <button
            type="button"
            class="oiq-btn oiq-btn--ghost"
            :disabled="notesSavingId === selected.id || !String(noteDrafts[selected.id] || '').trim()"
            @click="saveContactNote(selected)"
          >
            {{ notesSavingId === selected.id ? 'Saving…' : 'Save contact note' }}
          </button>
        </section>

        <!-- Assign + actions -->
        <section class="oiq-section oiq-section--assign">
          <QuickPostClientToExchange :client="selected" />
          <div class="oiq-section-title">Assign to provider</div>
          <div class="oiq-assign-row">
            <select v-model="assignSelections[selected.id]" class="oiq-select">
              <option value="">Select provider…</option>
              <option v-for="p in providerOptions" :key="p.id" :value="String(p.id)">
                {{ p.first_name }} {{ p.last_name }}
              </option>
            </select>
            <label class="oiq-section-title" :for="`client-alert-${selected.id}`">Client Alert <span class="hint">(optional)</span></label>
            <textarea
              :id="`client-alert-${selected.id}`"
              v-model="alertDrafts[selected.id]"
              class="oiq-note-input"
              rows="3"
              maxlength="2000"
              placeholder="Optional referral note for the assignee. Example: no contact info, please inquire with school client or referral contact for contact info."
            />
            <button
              type="button"
              class="oiq-btn oiq-btn--primary"
              :disabled="!assignSelections[selected.id] || assigningId === selected.id"
              @click="assign(selected)"
            >
              {{ assigningId === selected.id ? 'Assigning…' : 'Assign provider' }}
            </button>
          </div>
          <div v-if="isProspectivePathway(selected)" class="oiq-convert-section">
            <p class="oiq-convert-hint">
              Email a full enrollment link that opens with their interest-form details already filled in.
            </p>
            <div class="oiq-convert-actions">
              <button
                type="button"
                class="oiq-btn oiq-btn--primary"
                :disabled="convertingId === selected.id"
                @click="convertToFull(selected, true)"
              >
                {{ convertingId === selected.id ? 'Sending…' : 'Email full enrollment link' }}
              </button>
              <button
                type="button"
                class="oiq-btn oiq-btn--ghost"
                :disabled="convertingId === selected.id"
                @click="convertToFull(selected, false)"
              >
                Prepare link only
              </button>
            </div>
            <p v-if="conversionMessages[selected.id]" class="oiq-convert-ok">{{ conversionMessages[selected.id] }}</p>
            <div v-if="conversionLinks[selected.id]" class="oiq-convert-link">
              <a :href="conversionLinks[selected.id]" target="_blank" rel="noopener">Open full enrollment →</a>
              <button type="button" class="oiq-btn oiq-btn--ghost" @click="copyConversionLink(selected.id)">Copy link</button>
            </div>
          </div>
        </section>
        <section v-if="canMarkInactive" class="oiq-section"><h3>End active enrollment</h3><button type="button" class="oiq-btn oiq-btn--terminate" @click="terminationClient = selected">Mark inactive / follow up</button></section>

        <!-- Provider acceptance -->
        <div v-if="acceptance?.agency && demoFilter === 'exclude'" class="oiq-section oiq-section--acceptance">
          <div class="oiq-section-title">Agency referral acceptance</div>
          <div class="oiq-accept-stats">
            <div><span>Referred</span><strong>{{ acceptance.agency.assignedCount || 0 }}</strong></div>
            <div><span>Accepted</span><strong>{{ acceptance.agency.acceptedCount || 0 }}</strong></div>
            <div><span>Declined</span><strong>{{ acceptance.agency.declinedCount || 0 }}</strong></div>
            <div><span>Rate</span><strong>{{ acceptance.agency.acceptanceLabel }}</strong></div>
          </div>
        </div>
      </div>

      <!-- No selection placeholder - only shown in split mode which won't happen without a selection -->
      
    </div>
    <ClientTerminationDialog v-if="terminationClient" :key="terminationClient.id" :client-id="terminationClient.id" :client-name="getClientLabel(terminationClient)" :agency-id="terminationClient.agencyId || singleAgencyId || undefined" @close="terminationClient = null" @saved="onClientTerminated" />
    </template>
  </div>
</template>

<script setup>
import {useAuthStore} from '../../store/auth';
import LearningEnrollmentSummary from '../learning/LearningEnrollmentSummary.vue';
import AuricWellBrand from '../auricwell/AuricWellBrand.vue';
import '../../styles/auricwellClients.css';
import {enrollmentSourceKey,enrollmentSourceLabel,enrollmentCareSetting,filterEnrollments,loadEnrollmentRows} from '../../utils/enrollmentPresentation.js';
import { computed, reactive, ref, watch } from 'vue';
import DirectorySortControls from './DirectorySortControls.vue';
import { sortDirectoryRows } from '../../utils/directorySort.js';
import { useRoute } from 'vue-router';
import { useAgencyStore } from '../../store/agency';
import { useClientDisplayMode } from '../../composables/useClientDisplayMode';
import {
  buildIntakeClientSearchContext,
  intakeClientAge,
  matchesQueueSearch
} from '../../utils/clientQueueSearch.js';
import api from '../../services/api';
import QuickPostClientToExchange from '../clientExchange/QuickPostClientToExchange.vue';
import ClientDisplayModeToggle from './ClientDisplayModeToggle.vue';
import ClientTerminationDialog from './ClientTerminationDialog.vue';
import EnrollmentPacketWorkspace from '../clients/EnrollmentPacketWorkspace.vue';
import { reportCalendarDate } from '../../utils/reportDateTime.js';
import { exchangeScheduleLines, scheduleFromIntake } from '../../utils/clientExchangeSchedule.js';

const { getClientLabel, getAvatarLetters } = useClientDisplayMode();

const authStore=useAuthStore();
const canMarkInactive=computed(()=>['admin','support','super_admin'].includes(String(authStore.user?.role || '').toLowerCase()));
const props = defineProps({ agencyIds: Array, demo: String });
const emit = defineEmits(['update:demo', 'count']);
const agencyStore = useAgencyStore();
const route = useRoute();

const agencyId = computed(() => {
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  return a?.id || null;
});

const scopedAgencyIds = computed(() => props.agencyIds ?? (agencyId.value ? [agencyId.value] : []));
const singleAgencyId = computed(() => scopedAgencyIds.value.length === 1 ? scopedAgencyIds.value[0] : null);
const loading = ref(false);
const error = ref('');
const successMessage = ref('');
const terminationClient = ref(null);
const clients = ref([]);
const referredRows = ref([]);
const recentlyReferred = computed(() => sortEnrollments(filterEnrollments(referredRows.value, enrollmentFilters.value)));
const providerOptions = ref([]);
const assignSelections = reactive({});
const assigningId = ref(null);
const convertingId = ref(null);
const conversionLinks = reactive({});
const conversionMessages = reactive({});
const notesByClient = reactive({});
const noteDrafts = reactive({});
const alertDrafts = reactive({});
const notesLoadingId = ref(null);
const notesSavingId = ref(null);
const acceptance = ref(null);
const selectedId = ref(null);
const listEl = ref(null);
const searchQuery = ref('');
const sortField = ref('createdAt');
const sortOrder = ref('desc');
const sortFields = {
  createdAt: { label: 'Date added / reopened', value: row => Date.parse(row.enrollmentReopenedAt || row.createdAt || row.assignedAt) },
  fullName: { label: 'Client', value: row => getClientLabel(row) },
  agency: { label: 'Agency', value: row => row.agencyName },
  organization: { label: 'Affiliation', value: row => row.organizationName },
  status: { label: 'Workflow status', value: row => row.status || row.clientStatus },
  clientStatus: { label: 'Client status', value: row => row.clientStatusLabel },
  submitted: { label: 'Submission date', value: row => Date.parse(row.submissionDate) },
  activity: { label: 'Last activity', value: row => Date.parse(row.lastActivityAt) },
  provider: { label: 'Provider', value: row => row.providerName },
  insurance: { label: 'Insurance or payment', value: row => row.intakePreferences?.insuranceOrPayment },
  clientType: { label: 'Service type', value: row => enrollmentCareSetting(row) },
  pathway: { label: 'Enrollment source', value: row => enrollmentSourceLabel(row.source) }
};
function sortEnrollments(rows) {
  return sortDirectoryRows(rows, sortFields[sortField.value].value, sortOrder.value);
}
const filterType = ref('');
const packetQueueTab = ref('all_enrollments');
const activePacketClientId = ref(null);
const sourceFilter = ref(''), organizationFilter = ref(''), settingFilter = ref('');
const standaloneDemo = ref('exclude');
const demoFilter = computed({
  get: () => props.demo ?? standaloneDemo.value,
  set(value) {
    standaloneDemo.value = value;
    emit('update:demo', value);
  }
});
const enrollmentFilters = computed(() => ({
  source: sourceFilter.value, organization: organizationFilter.value, setting: settingFilter.value, demo: demoFilter.value
}));
const sourceOptions=computed(()=>[...new Set([...clients.value, ...referredRows.value].map(client=>enrollmentSourceKey(client.source)).filter(Boolean))].sort());
const organizationOptions=computed(()=>[...new Map([...clients.value, ...referredRows.value].filter(client=>client.organizationId).map(client=>[client.organizationId,{id:client.organizationId,name:client.organizationName || `Organization ${client.organizationId}`}])).values()].sort((a,b)=>a.name.localeCompare(b.name)));
const showReferred = ref(false);

const selected = computed(() => filtered.value.find((c) => c.id === selectedId.value) || null);

const orgSlug = computed(() => String(route.params?.organizationSlug || '').trim());

function clientProfilePath(c) {
  const scopedSlug = (agencyStore.userAgencies || []).find(agency => Number(agency.id) === Number(c.agencyId))?.slug;
  const slug = scopedSlug || (Number(c.agencyId) === Number(agencyId.value) ? orgSlug.value : '');
  return slug ? `/${slug}/admin/clients/${c.id}` : `/admin/clients/${c.id}`;
}

function select(c) {
  selectedId.value = c.id;
}

async function onClientTerminated({ clientId, disposition, emailed }) {
  const name = getClientLabel(terminationClient.value);
  if (disposition !== 'waitlist') clients.value = clients.value.filter(c => c.id !== clientId);
  if (selectedId.value === clientId) selectedId.value = null;
  terminationClient.value = null;
  successMessage.value = `${emailed ? 'Final follow-up sent. ' : ''}${name} ${disposition === 'waitlist' ? 'kept on the school waitlist' : 'marked inactive'}.`;
  await loadAll();
}

const recentCount = computed(() => {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return filtered.value.filter((c) => new Date(c.createdAt).getTime() > cutoff).length;
});

function formatDate(v) {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return String(v);
  }
}

function formatBirthdate(v) {
  return reportCalendarDate(v);
}

function clientTypeLabel(t) {
  if (t === 'clinical') return 'Office / Clinical';
  if (t === 'learning') return 'Learning';
  if (t === 'basic_nonclinical') return 'Coaching / Consulting';
  return t || '—';
}

function pathwayLabel(c) {
  if (c.pathway === 'quick_prospective' || c.source === 'ADAPTIVE_QUICK_PROSPECTIVE') return 'Quick Prospective';
  if (c.source === 'PUBLIC_BOOKING_INQUIRY') return 'Booking inquiry';
  if (c.source === 'PUBLIC_OFFICE_INTAKE') return 'Office enrollment';
  return c.source || '—';
}

function needsClinicalReview(c) {
  return !!(
    c?.adaptiveMeta?.needsClinicalReview
    || c?.adaptiveMeta?.clinicalSafetyAlert
    || c?.intakePreferences?.needsClinicalReview
    || c?.intakePreferences?.clinicalSafetyAlert
  );
}

function whoForLabel(c) {
  const who = String(c.serviceSubject || c.adaptiveMeta?.whoFor || c.intakePreferences?.serviceSubject || c.intakePreferences?.whoFor || '').trim().toLowerCase();
  if (!who) return 'Not recorded';
  if (who === 'myself' || who === 'self') return 'Self';
  if (who === 'child' || who === 'dependent') return 'Child / dependent';
  if (who === 'representative' || who === 'adult_representative') return 'Adult represented';
  if (who === 'on_behalf') return 'Another person';
  if (who === 'couple') return 'Couple';
  if (who === 'family') return 'Family';
  if (who === 'legal') return 'Legal representative';
  return String(who).replace(/_/g, ' ');
}

function labelModality(v) {
  const map = { in_person: 'In person', virtual: 'Virtual', either: 'No preference' };
  return map[v] || v;
}

function scheduleLines(c) {
  const preferences = c?.intakePreferences || {};
  const schedule = scheduleFromIntake(preferences);
  const lines = exchangeScheduleLines(schedule);
  if (preferences.exchangeSchedule) return lines;
  // Older forms accepted a single label or free-text time. Keep that answer
  // intact until a structured schedule is saved, including "flexible".
  const legacyTimes = (Array.isArray(preferences.preferredTimeOfDay)
    ? preferences.preferredTimeOfDay : [preferences.preferredTimeOfDay])
    .map(value => String(value || '').trim()).filter(Boolean)
    .map(value => ({ morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', flexible: 'Flexible' }[value.toLowerCase()] || value));
  if (!legacyTimes.length) return lines;
  const timeIndex = lines.findIndex(line => line.startsWith('Preferred times:'));
  const timeLine = `Preferred times: ${legacyTimes.join(', ')}`;
  if (timeIndex >= 0) lines[timeIndex] = timeLine;
  else {
    const zoneIndex = lines.findIndex(line => line.startsWith('Time zone:'));
    lines.splice(zoneIndex >= 0 ? zoneIndex : lines.length, 0, timeLine);
  }
  if (schedule.timezone && !lines.some(line => line.startsWith('Time zone:'))) lines.push(`Time zone: ${schedule.timezone}`);
  return lines;
}

function hasPreferences(c) {
  const p = c.intakePreferences;
  return p && (p.preferredModality || scheduleLines(c).length || p.preferredLocation || p.insuranceOrPayment);
}

function isProspectivePathway(c) {
  return (
    c.pathway === 'quick_prospective' ||
    ['ADAPTIVE_QUICK_PROSPECTIVE', 'PUBLIC_OFFICE_INTAKE', 'PUBLIC_BOOKING_INQUIRY'].includes(c.source)
  );
}

const HUE_MAP = ['#2d6a4f', '#1d6b9b', '#7c3aed', '#b45309', '#0f766e', '#9333ea', '#b91c1c'];

function initialsStyle(c) {
  const idx = Math.abs(String(c.id || c.initials || c.fullName || '').split('').reduce((a, ch) => a + ch.charCodeAt(0), 0)) % HUE_MAP.length;
  return { background: HUE_MAP[idx] };
}

const searchTokens = computed(() => {
  return String(searchQuery.value || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
});

function intakeAge(c) {
  return intakeClientAge(c);
}

function matchesSearch(c) {
  if (!searchTokens.value.length) return true;
  const ctx = buildIntakeClientSearchContext(c);
  return matchesQueueSearch(ctx.haystack, searchTokens.value, {
    ageBands: ctx.ageBands,
    numericAges: ctx.numericAges
  });
}

const packetCounts = computed(() => {
  const counts = {
    ready_to_process: 0,
    in_progress: 0,
    needs_followup: 0,
    awaiting_insurance: 0,
    processed: 0,
    all_packets: 0,
    all_enrollments: clients.value.length
  };
  for (const c of clients.value) {
    if (!c.paperPacket?.hasPacket) continue;
    counts.all_packets += 1;
    const status = c.paperPacket.queueStatus || 'ready_to_process';
    if (Object.prototype.hasOwnProperty.call(counts, status)) counts[status] += 1;
  }
  return counts;
});

const PACKET_TABS = [
  { key: 'ready_to_process', label: 'Ready to process', count: () => packetCounts.value.ready_to_process },
  { key: 'in_progress', label: 'In progress', count: () => packetCounts.value.in_progress },
  { key: 'needs_followup', label: 'Needs follow-up', count: () => packetCounts.value.needs_followup },
  { key: 'awaiting_insurance', label: 'Awaiting insurance', count: () => packetCounts.value.awaiting_insurance },
  { key: 'processed', label: 'Processed', count: () => packetCounts.value.processed },
  { key: 'all_enrollments', label: 'All enrollments', count: () => packetCounts.value.all_enrollments }
];

const nextReadyPacketClientId = computed(() => {
  const currentId = Number(activePacketClientId.value || 0);
  const candidates = clients.value.filter(
    (c) => c.paperPacket?.hasPacket
      && ['ready_to_process', 'in_progress'].includes(c.paperPacket.queueStatus)
      && Number(c.id) !== currentId
      && (!c.paperPacket.lockedByUserId || Number(c.paperPacket.lockedByUserId) === Number(authStore.user?.id))
  );
  const readyFirst = candidates.find((c) => c.paperPacket.queueStatus === 'ready_to_process') || candidates[0];
  return readyFirst ? Number(readyFirst.id) : null;
});

function isPacketUnprocessed(c) {
  if (!c?.paperPacket?.hasPacket) return false;
  if (c.paperPacket.processedAt) return false;
  return !['processed', 'awaiting_insurance'].includes(c.paperPacket.queueStatus);
}

function formatRawStatus(status) {
  const s = String(status || '').trim();
  if (!s) return '';
  return s
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function clientStatusPillClass(c) {
  const key = String(c?.clientStatusKey || c?.clientStatusLabel || c?.status || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (key === 'waitlist') return 'oiq-status-pill--amber';
  if (key === 'ready_to_schedule' || key === 'current' || key === 'being_seen') return 'oiq-status-pill--green';
  if (key === 'in_process' || key === 'packet' || key === 'pending_review') return 'oiq-status-pill--rose';
  return 'oiq-status-pill--neutral';
}

function packetStatusLabel(status) {
  const map = {
    ready_to_process: 'Ready to process',
    in_progress: 'In progress',
    needs_followup: 'Needs follow-up',
    awaiting_insurance: 'Awaiting insurance',
    processed: 'Processed'
  };
  return map[status] || 'Paper packet';
}

function packetStatusPillClass(status) {
  if (status === 'ready_to_process') return 'oiq-pill--packet-ready';
  if (status === 'in_progress') return 'oiq-pill--packet-progress';
  if (status === 'needs_followup') return 'oiq-pill--clinical-hold';
  if (status === 'awaiting_insurance') return 'oiq-pill--packet-insurance';
  return 'oiq-pill--type';
}

function openPacketWorkspace(clientId) {
  activePacketClientId.value = Number(clientId);
}

async function closePacketWorkspace() {
  activePacketClientId.value = null;
  await loadAll();
}

async function onPacketCompleted({ clientId, nextPacketClientId }) {
  successMessage.value = 'Paper packet processed, client moved to In Process, and insurance verification queued.';
  await loadAll();
  if (!nextPacketClientId) {
    activePacketClientId.value = null;
  }
}

async function onPacketFollowUp() {
  successMessage.value = 'Packet moved to Follow-up with structured exceptions preserved.';
  await loadAll();
}

function openNextPacket(nextId) {
  activePacketClientId.value = nextId ? Number(nextId) : null;
}

const filtered = computed(() => {
  let list = filterEnrollments(clients.value, enrollmentFilters.value);
  if (packetQueueTab.value !== 'all_enrollments' && packetCounts.value.all_packets > 0) {
    list = list.filter((c) => c.paperPacket?.hasPacket && c.paperPacket.queueStatus === packetQueueTab.value);
  }
  if (filterType.value) list = list.filter((c) => c.clientType === filterType.value);
  if (searchTokens.value.length) list = list.filter(matchesSearch);
  return sortEnrollments(list);
});

let providerRequest = 0;
async function loadProviders(agency) {
  const version = ++providerRequest;
  providerOptions.value = [];
  if (!agency) return;
  try {
    const { data } = await api.get('/client-exchange/providers', {
      params: { agencyId: agency }, headers: { 'X-Agency-Id': String(agency) }, skipGlobalLoading: true
    });
    if (version !== providerRequest) return;
    providerOptions.value = (data.providers || [])
      .sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`));
  } catch {
    // Keep assignment unavailable until this agency's provider list can be loaded.
  }
}

const reconciling=ref(false);
const canReconcileStatuses=computed(()=>['admin','super_admin','support','staff'].includes(authStore.user?.role));
async function reconcileStatuses(){
 reconciling.value=true;error.value='';successMessage.value='';
 let changed=0,needsReview=0;
 try{
  for(const agencyId of scopedAgencyIds.value){
   let afterId=0;
   do{
    const {data}=await api.post('/client-exchange/reconcile-enrollment-statuses',{agencyId,afterId},{
     headers:{'X-Agency-Id':String(agencyId)},skipGlobalLoading:true
    });
    changed+=data.changed||0;needsReview+=data.needsReview||0;afterId=data.nextCursor;
   }while(afterId);
  }
  await loadAll();
  successMessage.value=`${changed} client statuses updated from current records.${needsReview ? ` ${needsReview} need a configured status before they can update.` : ''}`;
 }catch(e){error.value=e.response?.data?.error?.message||'Status updates stopped. Refresh and retry to continue.';}
 finally{reconciling.value=false;}
}

let queueRequest = 0;
async function loadAll() {
  const version = ++queueRequest;
  const ids = scopedAgencyIds.value;
  loading.value = true;
  error.value = '';
  const singleAgency = singleAgencyId.value;
  const [newEnrollments, referred, metrics] = await Promise.allSettled([
    loadEnrollmentRows(api, '/client-exchange/pending-office-clients', ids, demoFilter.value, { includeSchool: 'true' }),
    loadEnrollmentRows(api, '/client-exchange/recently-referred', ids, demoFilter.value),
    singleAgency ? api.get('/client-exchange/acceptance-metrics', {
      params: { agencyId: singleAgency }, headers: { 'X-Agency-Id': String(singleAgency) }, skipGlobalLoading: true
    }) : Promise.resolve(null)
  ]);
  if (version !== queueRequest) return;
  clients.value = newEnrollments.value?.rows || [];
  referredRows.value = referred.value?.rows || [];
  acceptance.value = metrics.value?.data || null;
  if (newEnrollments.value?.incomplete || referred.value?.incomplete || newEnrollments.status === 'rejected' || referred.status === 'rejected') {
    error.value = 'Some enrollment data could not be loaded. Refresh to try again.';
  }
  loading.value = false;
}

async function assign(client) {
  const providerId = assignSelections[client.id];
  if (!providerId) return;
  assigningId.value = client.id;
  try {
    const clientAlert = String(alertDrafts[client.id] || '').trim();
    await api.put(`/clients/${client.id}/provider`, {
      provider_id: Number(providerId),
      ...(clientAlert ? { client_alert: clientAlert } : {})
    }, { headers: { 'X-Agency-Id': String(client.agencyId || agencyId.value) } });
    alertDrafts[client.id] = '';
    await loadAll();
    selectedId.value = null;
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to assign provider';
  } finally {
    assigningId.value = null;
  }
}

async function convertToFull(client, sendEmail = true) {
  if (!client.agencyId) return;
  convertingId.value = client.id;
  error.value = '';
  conversionMessages[client.id] = '';
  try {
    const res = await api.post('/client-exchange/adaptive-convert', {
      clientId: client.id,
      agencyId: client.agencyId,
      sendEmail: !!sendEmail
    });
    const path = res.data?.inviteUrl || res.data?.intakeUrlPath;
    if (path) conversionLinks[client.id] = path;
    if (res.data?.emailed) {
      conversionMessages[client.id] = `Enrollment link emailed to ${res.data.emailedTo}.`;
      await loadContactNotes(client.id);
    } else {
      conversionMessages[client.id] = 'Enrollment link ready — copy or open below.';
    }
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to prepare full enrollment link';
  } finally {
    convertingId.value = null;
  }
}

function copyConversionLink(clientId) {
  const url = conversionLinks[clientId];
  if (!url) return;
  navigator.clipboard?.writeText(url).then(() => {
    conversionMessages[clientId] = 'Link copied to clipboard.';
  }).catch(() => {});
}

async function loadContactNotes(clientId) {
  if (!clientId) return;
  notesLoadingId.value = clientId;
  try {
    const { data } = await api.get(`/clients/${clientId}/notes`, { headers: { 'X-Agency-Id': String(selected.value?.agencyId || agencyId.value) } });
    notesByClient[clientId] = Array.isArray(data) ? data : (data?.notes || []);
  } catch {
    notesByClient[clientId] = notesByClient[clientId] || [];
  } finally {
    notesLoadingId.value = null;
  }
}

async function saveContactNote(client) {
  const message = String(noteDrafts[client.id] || '').trim();
  if (!message) return;
  notesSavingId.value = client.id;
  error.value = '';
  try {
    await api.post(`/clients/${client.id}/notes`, {
      message,
      is_internal_only: true,
      category: 'administrative',
      urgency: 'low'
    }, { headers: { 'X-Agency-Id': String(client.agencyId || agencyId.value) } });
    noteDrafts[client.id] = '';
    await loadContactNotes(client.id);
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to save contact note';
  } finally {
    notesSavingId.value = null;
  }
}

watch(() => selected.value?.agencyId || (selected.value ? singleAgencyId.value : null), loadProviders);
watch(selectedId, (id) => {
  if (id && !notesByClient[id]) loadContactNotes(id);
});

watch(() => scopedAgencyIds.value.join(','), () => {
  clients.value = [];
  referredRows.value = [];
  selectedId.value = null;
  organizationFilter.value = '';
  loadAll();
}, { immediate: true });
watch(demoFilter, loadAll);
watch([filtered, loading], ([rows, busy]) => {
  if (!busy) emit('count', rows.length);
});
</script>

<style scoped>
/* ── Root ──────────────────────────────────────────── */
.oiq-root {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-height: 100%;
}

/* ── Header ────────────────────────────────────────── */
.oiq-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  flex-wrap: wrap;
}
.oiq-title {
  font-size: 1.45rem;
  font-weight: 700;
  margin: 0 0 0.2rem;
}
.oiq-subtitle {
  margin: 0;
  color: var(--text-secondary, #64748b);
  font-size: 0.85rem;
}
.oiq-header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

/* ── Stats row ─────────────────────────────────────── */
.oiq-stats-row {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.oiq-stat-card {
  flex: 1 1 120px;
  background: var(--card-bg, #fff);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 12px;
  padding: 0.85rem 1rem;
  min-width: 0;
}
.oiq-stat-card--green {
  background: #f0fdf4;
  border-color: #bbf7d0;
}
.oiq-stat-value {
  font-size: 1.35rem;
  font-weight: 700;
  color: var(--primary, #2d6a4f);
  line-height: 1;
}
.oiq-stat-label {
  font-size: 0.75rem;
  color: var(--text-secondary, #64748b);
  margin-top: 0.2rem;
}

/* ── Toolbar ───────────────────────────────────────── */
.oiq-toolbar {
  display: flex;
  gap: 0.65rem;
  align-items: center;
  flex-wrap: wrap;
}
.oiq-search-wrap {
  flex: 1 1 200px;
  position: relative;
  display: flex;
  align-items: center;
}
.oiq-search-icon {
  position: absolute;
  left: 0.65rem;
  color: var(--text-secondary, #9ca3af);
  font-size: 1rem;
  pointer-events: none;
}
.oiq-search-input {
  width: 100%;
  padding: 0.45rem 2rem 0.45rem 2.1rem;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
  font-size: 0.9rem;
  background: var(--card-bg, #fff);
}
.oiq-search-input:focus {
  outline: 2px solid var(--primary, #2d6a4f);
  outline-offset: -1px;
  border-color: transparent;
}
.oiq-search-clear {
  position: absolute;
  right: 0.5rem;
  background: none;
  border: none;
  cursor: pointer;
  color: var(--text-secondary, #9ca3af);
  font-size: 0.85rem;
  padding: 0.2rem;
}
.oiq-sort-wrap,
.oiq-filter-wrap {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.oiq-sort-label {
  font-size: 0.82rem;
  color: var(--text-secondary, #6b7280);
  white-space: nowrap;
}
.oiq-sort-select {
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 7px;
  font-size: 0.85rem;
  background: var(--card-bg, #fff);
}
.oiq-sort-dir {
  background: var(--card-bg, #fff);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 7px;
  padding: 0.4rem 0.55rem;
  cursor: pointer;
  font-size: 0.9rem;
}

/* ── Banner / empty ────────────────────────────────── */
.oiq-banner { border-radius: 8px; padding: 0.65rem 0.85rem; }
.oiq-banner--warn { background: #fef9c3; color: #713f12; border: 1px solid #fde68a; }
.oiq-empty {
  border: 1px dashed var(--border, #e5e7eb);
  border-radius: 12px;
  padding: 2rem;
  text-align: center;
  color: var(--text-secondary, #6b7280);
}

/* ── Two-column layout ─────────────────────────────── */
.oiq-layout {
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 14px;
  overflow: hidden;
  background: var(--card-bg, #fff);
}
.oiq-layout--split {
  display: grid;
  grid-template-columns: 200px 1fr;
  min-height: 500px;
}
@media (max-width: 860px) {
  .oiq-layout--split { grid-template-columns: 1fr; }
}

/* ── List column ───────────────────────────────────── */
.oiq-list {
  overflow-y: auto;
  max-height: 76vh;
  display: flex;
  flex-direction: column;
}
.oiq-layout--split .oiq-list {
  border-right: 1px solid var(--border, #e5e7eb);
  max-height: 76vh;
}
/* In non-split mode (full-width list), cards expand freely */
.oiq-layout:not(.oiq-layout--split) .oiq-card {
  padding: 0.75rem 1rem;
}

/* ── Card ──────────────────────────────────────────── */
.oiq-card {
  padding: 0.85rem 1rem;
  cursor: pointer;
  border-bottom: 1px solid var(--border, #f1f5f9);
  transition: background 0.1s;
}
.oiq-card--compact {
  padding: 0.45rem 0.65rem;
}
.oiq-card:hover { background: #f8fafc; }
.oiq-card--active { background: #f0fdf4 !important; border-left: 3px solid var(--primary, #2d6a4f); }
.oiq-card-top {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}
.oiq-card-initials {
  width: 2.2rem;
  height: 2.2rem;
  border-radius: 999px;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.78rem;
  font-weight: 700;
  flex-shrink: 0;
}
.oiq-card--compact .oiq-card-initials {
  width: 1.75rem;
  height: 1.75rem;
  font-size: 0.68rem;
}
.oiq-card-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.oiq-card-row-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem 0.5rem;
  min-width: 0;
}
.oiq-card-row-details {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem 0.65rem;
  min-width: 0;
  font-size: 0.78rem;
  color: var(--text-secondary, #64748b);
}
.oiq-detail-chip {
  white-space: nowrap;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.oiq-inline-age {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-secondary, #475569);
  background: #f1f5f9;
  border-radius: 999px;
  padding: 0.1rem 0.45rem;
}
.oiq-card-name {
  font-size: 0.875rem;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.oiq-card-name--compact {
  flex: 1;
  min-width: 0;
  font-size: 0.82rem;
}
.oiq-card-date {
  text-align: right;
  font-size: 0.78rem;
  color: var(--text-secondary, #9ca3af);
  flex-shrink: 0;
}
.oiq-card-date-label {
  font-size: 0.7rem;
  color: var(--text-secondary, #b0bac7);
}

/* ── Pills ─────────────────────────────────────────── */
.oiq-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 0.1rem 0.5rem;
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.5;
}
.oiq-pill--type { background: #eff6ff; color: #1d4ed8; }
.oiq-pill--pathway { background: #ecfdf5; color: #14532d; }
.oiq-pill--clinical-hold { background: #fef3c7; color: #92400e; font-weight: 600; }
.oiq-pill--dev-fill {
  background: #fef3c7;
  color: #92400e;
  border: 1px solid #fcd34d;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

/* ── Detail panel ──────────────────────────────────── */
.oiq-detail {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  max-height: 76vh;
  border-left: 1px solid var(--border, #e5e7eb);
}
.oiq-detail-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
  padding: 0.7rem 0.9rem;
  border-bottom: 1px solid var(--border, #e5e7eb);
  position: sticky;
  top: 0;
  background: #fff;
  z-index: 2;
}
.oiq-detail-initials {
  width: 2.4rem;
  height: 2.4rem;
  border-radius: 999px;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.82rem;
  font-weight: 700;
  flex-shrink: 0;
}
.oiq-detail-title {
  flex: 1;
  min-width: 0;
}
.oiq-detail-title h2 {
  font-size: 0.95rem;
  font-weight: 700;
  margin: 0 0 0.2rem;
}
.oiq-detail-id {
  display: flex;
  gap: 0.25rem;
  flex-wrap: wrap;
  align-items: center;
  font-size: 0.78rem;
  color: var(--text-secondary, #6b7280);
}
.oiq-detail-header-actions {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex-shrink: 0;
}
.oiq-open-client {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--primary, #2d6a4f);
  text-decoration: none;
  padding: 0.25rem 0.55rem;
  border: 1px solid var(--primary, #2d6a4f);
  border-radius: 6px;
  transition: background 0.12s;
  white-space: nowrap;
}
.oiq-open-client:hover { background: #f0fdf4; }
.oiq-close-detail {
  background: none;
  border: none;
  cursor: pointer;
  color: var(--text-secondary, #9ca3af);
  font-size: 0.9rem;
  padding: 0.2rem 0.3rem;
  line-height: 1;
  border-radius: 4px;
}
.oiq-close-detail:hover { background: #f3f4f6; color: #374151; }

/* ── Sections ──────────────────────────────────────── */
.oiq-section {
  padding: 0.65rem 0.9rem;
  border-bottom: 1px solid var(--border, #f1f5f9);
}
.oiq-section-title {
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-secondary, #94a3b8);
  margin-bottom: 0.4rem;
}
.oiq-detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 0.45rem;
}
.oiq-detail-label {
  display: block;
  font-size: 0.72rem;
  color: var(--text-secondary, #6b7280);
  margin-bottom: 0.1rem;
}
.oiq-detail-value {
  font-size: 0.85rem;
  color: var(--text, #111827);
  word-break: break-word;
}
a.oiq-detail-value {
  color: var(--primary, #2d6a4f);
}
.oiq-detail-text {
  font-size: 0.83rem;
  margin: 0.25rem 0 0;
  line-height: 1.5;
}
.oiq-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-bottom: 0.5rem;
}
.oiq-chip {
  background: #ecfdf5;
  color: #14532d;
  border-radius: 999px;
  padding: 0.15rem 0.65rem;
  font-size: 0.78rem;
  font-weight: 600;
}

/* ── Assign section ────────────────────────────────── */
.oiq-section--assign { background: #f8fafc; }
.oiq-assign-row {
  display: flex;
  gap: 0.6rem;
  flex-wrap: wrap;
  align-items: center;
}
.oiq-select {
  flex: 1 1 160px;
  padding: 0.45rem 0.65rem;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
  font-size: 0.88rem;
  background: #fff;
}
.oiq-convert-section {
  margin-top: 0.85rem;
  border-top: 1px solid var(--border, #e5e7eb);
  padding-top: 0.85rem;
}
.oiq-convert-hint {
  font-size: 0.82rem;
  color: var(--text-secondary, #6b7280);
  margin: 0 0 0.5rem;
}
.oiq-convert-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.oiq-convert-ok {
  margin: 0.5rem 0 0;
  font-size: 0.82rem;
  color: #166534;
}
.oiq-convert-link {
  margin-top: 0.5rem;
  font-size: 0.85rem;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.oiq-convert-link a {
  color: var(--primary, #2d6a4f);
}
.oiq-section--notes {
  background: #fafafa;
}
.oiq-notes-list {
  list-style: none;
  margin: 0 0 0.65rem;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  max-height: 14rem;
  overflow: auto;
}
.oiq-note-item {
  background: #fff;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 10px;
  padding: 0.55rem 0.7rem;
}
.oiq-note-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  align-items: center;
  font-size: 0.75rem;
  color: var(--text-secondary, #6b7280);
  margin-bottom: 0.25rem;
}
.oiq-note-body {
  margin: 0;
  font-size: 0.85rem;
  line-height: 1.45;
  white-space: pre-wrap;
}
.oiq-note-input {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 10px;
  padding: 0.55rem 0.7rem;
  font: inherit;
  font-size: 0.88rem;
  margin-bottom: 0.5rem;
  resize: vertical;
  background: #fff;
}
.oiq-notes-muted {
  font-size: 0.82rem;
  color: var(--text-secondary, #6b7280);
  margin: 0 0 0.55rem;
}

/* ── Acceptance ────────────────────────────────────── */
.oiq-section--acceptance { background: #f0f9ff; }
.oiq-accept-stats {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
}
.oiq-accept-stats div {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
.oiq-accept-stats span {
  font-size: 0.75rem;
  color: var(--text-secondary, #6b7280);
}
.oiq-accept-stats strong {
  font-size: 1rem;
  color: var(--text, #111827);
}

/* ── Buttons ───────────────────────────────────────── */
.oiq-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  padding: 0.45rem 0.9rem;
  border-radius: 8px;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all 0.12s;
}
.oiq-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.oiq-btn--primary {
  background: var(--primary, #2d6a4f);
  color: #fff;
  border-color: var(--primary, #2d6a4f);
}
.oiq-btn--primary:not(:disabled):hover { filter: brightness(1.07); }
.oiq-btn--ghost {
  background: transparent;
  color: var(--primary, #2d6a4f);
  border-color: var(--primary, #2d6a4f);
}
.oiq-btn--ghost:not(:disabled):hover { background: #f0fdf4; }
.oiq-btn--terminate { color: #9f2424; border: 1px solid #d9a3a3; background: var(--card-bg, #fff); white-space: nowrap; }
.oiq-btn--terminate:hover { background: #fff1f2; }
.oiq-pill--reply { color: #14532d; background: #dcfce7; margin: .4rem; }

/* ── Recently referred section ─────────────────────── */
.oiq-referred-section {
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 12px;
  overflow: hidden;
  background: var(--card-bg, #fff);
}
.oiq-referred-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0.65rem 1rem;
  background: #f8fafc;
  border: none;
  cursor: pointer;
  text-align: left;
  font-size: 0.875rem;
}
.oiq-referred-toggle:hover { background: #f0fdf4; }
.oiq-referred-toggle-left {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.oiq-referred-label { font-weight: 600; color: var(--text, #111827); }
.oiq-referred-count {
  background: #fef3c7;
  color: #92400e;
  border-radius: 999px;
  padding: 0 7px;
  font-size: 11px;
  font-weight: 800;
}
.oiq-referred-empty-note {
  font-size: 0.78rem;
  color: var(--text-secondary, #9ca3af);
  font-weight: 400;
}
.oiq-referred-caret { color: var(--text-secondary, #6b7280); font-size: 0.7rem; }
.oiq-referred-none {
  padding: 0.9rem 1rem;
  font-size: 0.83rem;
  color: var(--text-secondary, #6b7280);
  line-height: 1.5;
}
.oiq-referred-list { border-top: 1px solid var(--border, #e5e7eb); }
.oiq-referred-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.6rem 1rem;
  border-bottom: 1px solid var(--border, #f1f5f9);
  font-size: 0.88rem;
  flex-wrap: wrap;
}
.oiq-referred-name {
  flex: 1 1 160px;
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.oiq-referred-to {
  flex: 1 1 160px;
  color: var(--text-secondary, #374151);
}
.oiq-referred-to strong { color: var(--text, #111827); }
.oiq-referred-date {
  font-size: 0.8rem;
  color: var(--text-secondary, #6b7280);
  flex-shrink: 0;
}
.oiq-referred-open {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--primary, #2d6a4f);
  text-decoration: none;
  flex-shrink: 0;
}

.oiq-root{max-width:none;width:100%;padding:12px}.oiq-title{margin:4px 0}.oiq-enrollment-filters{display:flex;flex-wrap:wrap;align-items:end;gap:10px;margin:8px 0 12px}.oiq-enrollment-filters label{display:grid;gap:4px;font-size:12px;color:#53657e}.oiq-enrollment-filters select{padding:7px 9px;background:white;border:1px solid #c7d4e5;border-radius:7px;color:#17345c}.oiq-enrollment-filters>span{font-size:12px;color:#60718a;padding:8px 0}.oiq-card{padding:10px 12px}.oiq-stats-row{gap:8px}.oiq-stat-card{padding:10px 12px}.oiq-referred-section{margin:10px 0}
.oiq-packet-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;padding:6px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px}
.oiq-packet-tab{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:7px;border:1px solid transparent;background:transparent;color:#334155;font-size:12.5px;font-weight:600;cursor:pointer}
.oiq-packet-tab--active{background:#ffffff;border-color:#2563eb;color:#1d4ed8;box-shadow:0 1px 2px rgba(15,23,42,0.06)}
.oiq-packet-tab-count{display:inline-flex;align-items:center;justify-content:center;min-width:20px;padding:1px 6px;border-radius:999px;background:#e2e8f0;color:#334155;font-size:11px;font-weight:700}
.oiq-packet-tab--active .oiq-packet-tab-count{background:#dbeafe;color:#1e40af}
.oiq-pill--packet-ready{background:#dbeafe;color:#1e40af}
.oiq-pill--packet-progress{background:#fef3c7;color:#92400e}
.oiq-pill--packet-insurance{background:#e0e7ff;color:#3730a3}
.oiq-inline-packet-btn{border:1px solid #2563eb;background:#eff6ff;color:#1d4ed8;border-radius:6px;padding:2px 8px;font-size:11.5px;font-weight:700;cursor:pointer}
.oiq-inline-packet-btn:hover{background:#dbeafe}
.oiq-table-wrap{width:100%;overflow-x:auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 1px 3px rgba(15,23,42,.04)}
.oiq-table{width:100%;border-collapse:collapse;font-size:13.5px}
.oiq-table thead th{text-align:left;padding:11px 14px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#64748b;background:#f8fafc;border-bottom:1px solid #e2e8f0;white-space:nowrap}
.oiq-table tbody td{padding:12px 14px;border-bottom:1px solid #f1f5f9;vertical-align:middle;color:#1e293b}
.oiq-tr{cursor:pointer;transition:background .12s ease}
.oiq-tr:hover{background:#f8fafc}
.oiq-tr:last-child td{border-bottom:none}
.oiq-td-client-inner{display:flex;align-items:center;gap:10px}
.oiq-avatar-sm{width:34px;height:34px;font-size:12px;flex-shrink:0}
.oiq-td-client-meta{min-width:0}
.oiq-td-client-name-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.oiq-td-client-sub{font-size:12px;color:#64748b;margin-top:2px}
.oiq-affil-pill{display:inline-block;padding:4px 10px;border-radius:999px;background:#fef9c3;color:#854d0e;font-size:12px;font-weight:600;border:1px solid #fde68a}
.oiq-status-pill{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.oiq-status-pill--rose{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca}
.oiq-status-pill--amber{background:#fffbeb;color:#b45309;border:1px solid #fde68a}
.oiq-status-pill--green{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0}
.oiq-status-pill--neutral{background:#f1f5f9;color:#334155;border:1px solid #cbd5e1}
.oiq-td-date,.oiq-td-ins{white-space:nowrap;color:#475569;font-size:13px}
.oiq-td-needs{white-space:nowrap}
.oiq-needs-badge{display:inline-block;padding:5px 10px;border-radius:8px;font-size:12px;font-weight:700;line-height:1.25}
.oiq-needs-badge--packet{background:#fce7f3;color:#9d174d;border:1px solid #fbcfe8}
.oiq-needs-badge--insurance{background:#e0e7ff;color:#3730a3;border:1px solid #c7d2fe}
.oiq-needs-badge--followup{background:#fef3c7;color:#92400e;border:1px solid #fde68a}
.oiq-needs-badge--provider{background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe}
.oiq-td-lock-note{font-size:11px;color:#64748b;margin-top:4px}
.oiq-th-actions,.oiq-td-actions{text-align:right;white-space:nowrap}
.oiq-action-btn{padding:6px 12px;border-radius:8px;font-size:12.5px;font-weight:700;cursor:pointer;border:1px solid transparent}
.oiq-action-btn--primary{background:#173e75;color:#fff;border-color:#173e75}
.oiq-action-btn--primary:hover{background:#12315d}
.oiq-action-btn--soft{background:#f1f5f9;color:#1e293b;border-color:#cbd5e1}
.oiq-action-btn--soft:hover{background:#e2e8f0}
</style>
