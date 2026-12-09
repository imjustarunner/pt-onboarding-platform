<template>
  <div class="udf-page school-intake-workspace" :class="{ 'scb-intake-workspace': scope !== 'office' }">
    <SchoolCareBridgeBrand v-if="scope !== 'office'" class="intake-wordmark" compact />
    <header class="page-header">
      <div>
        <router-link class="back-link intake-link" :to="backTo">{{ backLabel }}</router-link>
        <h1>Unfinished Digital Forms</h1>
        <p class="subtitle">
          Saved school and office enrollments that have not been submitted, including stopped and expired forms.
          Open a form to see saved progress, reminder status, and support emails.
        </p>
        <p class="subtitle">
          Paper packet uploads appear in Submitted Documents → Unsubmitted Packets.
          <router-link v-if="canReviewPackets" class="intake-link" :to="paperPacketsTo">Open paper packet uploads</router-link>
          <span v-else>Ask an agency administrator to check that queue.</span>
        </p>
      </div>
      <div class="header-actions">
        <select
          v-if="agencies.length > 1"
          v-model.number="agencyId"
          class="toolbar-select"
          @change="reload"
        >
          <option v-for="a in agencies" :key="a.id" :value="Number(a.id)">{{ a.name }}</option>
        </select>
        <select
          v-if="scope === 'school'"
          v-model="schoolOrganizationId"
          class="toolbar-select"
          @change="reload"
        >
          <option value="">All schools</option>
          <option v-for="s in schools" :key="s.id" :value="String(s.id)">{{ s.name }}</option>
        </select>
        <button type="button" class="intake-button" :disabled="loading" @click="reload">
          {{ loading ? 'Refreshing…' : 'Refresh' }}
        </button>
        <button type="button" class="intake-button" :disabled="!rows.length" @click="exportCsv">
          Export CSV
        </button>
      </div>
    </header>

    <div v-if="error" class="error-banner">{{ error }}</div>
    <p v-if="snapshot?.refreshedAt" class="meta">
      Scope: {{ scopeLabel }}
      · Updated {{ formatWhen(snapshot.refreshedAt) }}
    </p>

    <section class="metrics" aria-label="Unfinished forms snapshot">
      <article class="metric">
        <div class="label">Unfinished</div>
        <div class="value">{{ fmt(totals.unfinished) }}</div>
      </article>
      <article class="metric">
        <div class="label">In reminder sequence</div>
        <div class="value">{{ fmt(totals.inReminderSequence) }}</div>
      </article>
      <article class="metric">
        <div class="label">Completed (30d)</div>
        <div class="value">{{ fmt(totals.completedLast30Days) }}</div>
      </article>
      <article class="metric warn">
        <div class="label">Needs attention</div>
        <div class="value">{{ fmt(totals.needsAttention) }}</div>
      </article>
    </section>

    <nav class="tabs" role="tablist">
      <button
        v-for="t in scopeTabs"
        :key="t.id"
        type="button"
        role="tab"
        class="tab"
        :class="{ active: scope === t.id }"
        :aria-selected="scope === t.id"
        @click="setScope(t.id)"
      >
        {{ t.label }}
      </button>
    </nav>

    <section v-if="canAccept" class="acceptance-toolbar intake-panel" aria-label="Saved enrollment acceptance">
      <button type="button" class="intake-button intake-button--primary" :disabled="checkingReadiness || loading || !schoolRows.length" @click="checkReadiness">
        {{ checkingReadiness ? `Checking saved forms… ${readinessChecked}/${schoolRows.length}` : 'Check submission readiness' }}
      </button>
      <label class="readiness-filter">Submission readiness
        <select v-model="readinessFilter" class="toolbar-select">
          <option value="all">All saved forms</option>
          <option value="ready">Ready to accept</option>
          <option value="needs_family_action">Needs family action</option>
          <option value="submitted">Already submitted</option>
          <option value="moving_forward">Staff following up</option>
        </select>
      </label>
      <p class="meta">Review saved progress, finalize eligible forms, or send families back to their saved answers.</p>
      <p v-if="readinessError" role="alert" class="error-banner">{{ readinessError }}</p>
    </section>
    <div class="table-wrap">
      <input v-model="search" class="search" type="search" placeholder="Search name, email, or school…" />

      <table>
        <thead>
          <tr>
            <th @click="sortBy('displayName')">Person</th>
            <th @click="sortBy('email')">Email</th>
            <th @click="sortBy('schoolName')">School</th>
            <th @click="sortBy('scope')">Scope</th>
            <th @click="sortBy('lastSavedAt')">Saved progress</th>
            <th @click="sortBy('lastNotifiedAt')">Last notified</th>
            <th @click="sortBy('draftExpiresAt')">Expires</th>
            <th @click="sortBy('reminderConsentStatus')">Consent</th>
            <th @click="sortBy('reminder1SentAt')">R1 (24h)</th>
            <th @click="sortBy('reminder2SentAt')">R2 (72h)</th>
            <th @click="sortBy('reminder3SentAt')">R3 (7d)</th>
            <th @click="sortBy('currentStage')">Reminder status</th>
            <th v-if="canAccept">Submission readiness</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in visibleRows"
            :key="row.id"
            class="row-click"
            @click="openDetails(row)"
          >
            <td>{{ row.displayName || '—' }}<small v-if="row.childNames?.length" class="child-names">{{ row.childNames.join(', ') }}</small></td>
            <td>{{ row.email || '—' }}</td>
            <td>{{ row.schoolName || (row.scope === 'office' ? 'Office' : '—') }}</td>
            <td>
              <span class="pill" :class="row.scope === 'school' ? 'pill-school' : 'pill-office'">
                {{ row.scope === 'school' ? 'School' : 'Office' }}
              </span>
            </td>
            <td>
              <strong>{{ progressLabel(row) }}</strong>
              <small class="child-names">{{ formatWhen(row.lastSavedAt) }}</small>
              <span v-if="row.staffFollowUp" class="pill pill-ok">Staff following up</span>
            </td>
            <td>{{ row.lastNotifiedAt ? formatWhen(row.lastNotifiedAt) : 'No sent email recorded' }}</td>
            <td>{{ formatWhen(row.draftExpiresAt) }}</td>
            <td>
              <span class="pill" :class="consentPillClass(row.reminderConsentStatus)">
                {{ consentLabel(row.reminderConsentStatus) }}
              </span>
            </td>
            <td>
              <span class="pill" :class="reminderPillClass(row.reminder1Status, row.reminder1SentAt)">
                {{ reminderCell(row.reminder1Status, row.reminder1SentAt) }}
              </span>
            </td>
            <td>
              <span class="pill" :class="reminderPillClass(row.reminder2Status, row.reminder2SentAt)">
                {{ reminderCell(row.reminder2Status, row.reminder2SentAt) }}
              </span>
            </td>
            <td>
              <span class="pill" :class="reminderPillClass(row.reminder3Status, row.reminder3SentAt)">
                {{ reminderCell(row.reminder3Status, row.reminder3SentAt) }}
              </span>
            </td>
            <td>
              <span class="pill pill-stage">{{ stageLabel(row.currentStage) }}</span>
            </td>
            <td v-if="canAccept"><span class="pill" :class="reviews[row.id]?.ready ? 'pill-ok' : 'pill-muted'">{{ readinessLabel(reviews[row.id]) }}</span></td>
          </tr>
          <tr v-if="!visibleRows.length">
            <td :colspan="canAccept ? 13 : 12" class="empty">
              {{ loading ? 'Loading…' : 'No unfinished enrollment forms match this filter.' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="selected"
      class="drawer-overlay"
      @click.self="selected = null"
    >
      <aside class="drawer" role="dialog" aria-label="Form details">
        <SchoolCareBridgeBrand v-if="selected.scope === 'school'" class="intake-wordmark" compact />
        <div class="drawer-header">
          <div>
            <h2>{{ selected.displayName || 'Unfinished form' }}</h2>
            <p class="drawer-sub">{{ selected.email || 'No email on file' }}</p>
          </div>
          <button type="button" class="intake-button" @click="selected = null">Close</button>
        </div>
        <dl class="drawer-meta">
          <div>
            <dt>School</dt>
            <dd>{{ selected.schoolName || (selected.scope === 'office' ? 'Office packet' : '—') }}</dd>
          </div>
          <div>
            <dt>Scope</dt>
            <dd>{{ selected.scope === 'school' ? 'School' : 'Office' }}</dd>
          </div>
          <div>
            <dt>Started</dt>
            <dd>{{ formatWhen(selected.startedAt) }}</dd>
          </div>
          <div>
            <dt>Resume access expires</dt>
            <dd>{{ formatWhen(selected.draftExpiresAt) }}</dd>
          </div>
          <div>
            <dt>Saved progress</dt>
            <dd>{{ progressLabel(selected) }}</dd>
          </div>
          <div>
            <dt>Packet</dt>
            <dd>{{ selected.linkTitle || selected.formType || 'Enrollment packet' }}</dd>
          </div>
        </dl>
        <ul v-if="selected.enrollmentProgress?.childPageCounts" class="child-progress">
          <li v-for="(count, index) in selected.enrollmentProgress.childPageCounts" :key="index">
            {{ selected.childNames?.[index] || `Child ${Number(index) + 1}` }} · {{ count }} child {{ count === 1 ? 'page' : 'pages' }} completed
          </li>
        </ul>
        <p class="follow-up"><strong>Reminder status:</strong> {{ stageLabel(selected.currentStage) }}. {{ followUp(selected) }}</p>
        <router-link v-if="selected.linkedClientId" class="intake-button intake-link" :to="linkedClientTo(selected.linkedClientId)">Open linked client record</router-link>
        <section v-if="canAccept && selected.scope === 'school' && selectedReview?.status !== 'submitted'" class="acceptance-review intake-panel" aria-label="Enrollment recovery">
          <h3>Help this family continue</h3>
          <p v-if="selected.staffFollowUp" role="status">
            Staff following up · {{ recoveryReasonLabel(selected.staffFollowUp.reason) }} · {{ formatWhen(selected.staffFollowUp.recordedAt) }}
          </p>
          <label class="recovery-field">
            Reason for follow-up
            <select v-model="recoveryReason" class="toolbar-select" :disabled="recoveryBusy">
              <option value="">Choose a reason</option>
              <option value="system_interruption">Family reported a system interruption</option>
              <option value="family_requested">Family requested a resume link</option>
              <option value="staff_follow_up">Staff reviewed and will follow up</option>
            </select>
          </label>
          <label v-if="selected.canEmailResume && selected.email" class="review-check">
            <input v-model="confirmResumeAddress" type="checkbox" :disabled="recoveryBusy || resumeEmailRecorded" />
            I verified {{ selected.email }} can receive this family’s private link.
          </label>
          <div class="recovery-actions">
            <button type="button" class="intake-button" :disabled="!recoveryReason || recoveryBusy || accepting" @click="recoverEnrollment('follow_up')">
              Mark moving forward
            </button>
            <button v-if="selected.canEmailResume && selected.email" type="button" class="intake-button intake-button--primary"
              :disabled="!recoveryReason || !confirmResumeAddress || recoveryBusy || accepting || resumeEmailRecorded" @click="recoverEnrollment('email_resume')">
              Email resume link
            </button>
          </div>
          <p v-if="selected.canEmailResume && selected.email && !selected.resumeAvailable" class="meta">Sending renews access to this saved form for 72 hours.</p>
          <p v-else-if="!selected.email" class="meta">There’s no saved parent email. Record follow-up and verify a contact method.</p>
          <p v-else-if="!selected.canEmailResume" class="meta">This form needs its original family workflow or a different contact method.</p>
          <p v-if="recoveryNotice" role="status">{{ recoveryNotice }}</p>
          <p v-if="recoveryError" role="alert" class="error-banner">{{ recoveryError }}</p>
        </section>
        <p class="meta">Resume link: {{ selected.resumeAvailable ? 'Available' : 'Expired or unavailable' }}. Saved answers are retained.</p>
        <section v-if="canAccept && selected.scope === 'school'" class="acceptance-review intake-panel" aria-label="Submission review">
          <h3>Submission review · Reference {{ selected.id }}</h3>
          <p v-if="detailLoading" role="status">Checking saved answers and agreements…</p>
          <p v-if="acceptanceError" role="alert" class="error-banner">{{ acceptanceError }}</p>
          <template v-if="selectedReview">
            <p><strong>{{ readinessLabel(selectedReview) }}</strong></p>
            <p>Parent: {{ selectedReview.parentName || 'Missing' }} · Confirmation address: {{ selectedReview.email || 'Missing' }}</p>
            <p>Children: {{ selectedReview.childNames.join(', ') || 'Missing' }}</p>
            <p>Last saved page: {{ selectedReview.lastSavedStepLabel || 'Not recorded' }}</p>
            <details v-if="selectedReview.status !== 'submitted' && selectedReview.problems.length">
              <summary>{{ selectedReview.problems.length }} items to review before finalizing</summary>
              <ul class="review-problems">
                <li v-for="problem in selectedReview.problems" :key="problem">{{ problem }}</li>
              </ul>
            </details>
            <p v-if="selectedReview.insuranceFollowUp" class="meta">The family can add or update coverage under Insurance &amp; payment methods in their portal.</p>
            <p v-if="selectedReview.communicationsFollowUp" class="meta">The family can set optional contact preferences in the portal.</p>
            <p v-if="!selectedReview.automaticEmailAllowed" class="meta">The family disabled automatic email. Acceptance will respect that choice and will not send a confirmation email.</p>
            <template v-if="selectedReview.status === 'submitted'">
              <p role="status">Enrollment submitted. {{ packetStatusLabel(selectedReview.packetStatus) }}</p>
              <p role="status">{{ confirmationLabel(selectedReview.confirmation) }}</p>
            </template>
            <template v-else-if="selectedReview.ready">
              <p>{{ selectedReview.explanation }}</p>
              <label class="review-check"><input v-model="reviewedForAcceptance" type="checkbox" :disabled="accepting" /> I reviewed the parent, children and confirmation address for this enrollment.</label>
              <button type="button" class="intake-button intake-button--primary" :disabled="accepting || acceptanceUncertain || !reviewedForAcceptance" :aria-busy="accepting" @click="acceptEnrollment">
                {{ acceptanceButtonLabel }}
              </button>
            </template>
          </template>
          <button type="button" class="intake-button" :disabled="detailLoading || accepting" @click="refreshSelectedReview">Refresh submission status</button>
        </section>
        <h3 class="timeline-title">Enrollment and notification history</h3>
        <ol class="timeline">
          <li v-for="ev in selected.timeline || []" :key="ev.id" class="timeline-item">
            <span class="timeline-dot" :class="`dot-${ev.status || 'info'}`" />
            <div>
              <div class="timeline-label">{{ ev.label }}</div>
              <div class="timeline-at">{{ formatWhen(ev.at) || 'Pending' }}</div>
              <div v-if="ev.status && ev.status !== 'info'" class="timeline-status">
                {{ String(ev.status) }}
              </div>
            </div>
          </li>
          <li v-if="!(selected.timeline || []).length" class="timeline-empty">
            No timeline events yet.
          </li>
        </ol>
      </aside>
    </div>
  </div>
</template>

<script setup>
import SchoolCareBridgeBrand from '../../components/schoolcarebridge/SchoolCareBridgeBrand.vue';
import '../../styles/schoolIntakeWorkspace.css';
import { useSchoolCareBridgeBranding } from '../../composables/useSchoolCareBridgeBranding';
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { fetchUnfinishedDigitalFormsSnapshot, checkSavedEnrollmentReadiness, acceptSavedEnrollment, recoverSavedSchoolEnrollment } from '../../services/unfinishedDigitalFormsApi.js';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const agencyStore = useAgencyStore();

const isSuperAdmin = computed(() => String(authStore.user?.role || '').toLowerCase() === 'super_admin');
const agencies = computed(() =>
  isSuperAdmin.value ? agencyStore.agencies || [] : agencyStore.userAgencies || agencyStore.agencies || []
);

const agencyId = ref(Number(agencyStore.currentAgency?.id || 0));
const canReviewPackets = computed(() => ['admin', 'super_admin'].includes(String(authStore.user?.role || '').toLowerCase()));
const paperPacketsTo = computed(() => ({
  path: `${route.params.organizationSlug ? `/${route.params.organizationSlug}` : ''}/admin/unassigned-documents`,
  query: agencyId.value ? { agencyId: String(agencyId.value) } : {}
}));
const scope = ref(normalizeScope(route.query.scope));
useSchoolCareBridgeBranding('Unfinished Digital Forms', () => scope.value !== 'office');
const schoolOrganizationId = ref(
  route.query.schoolOrganizationId || route.query.schoolId
    ? String(route.query.schoolOrganizationId || route.query.schoolId)
    : ''
);
const loading = ref(false);
const error = ref('');
const snapshot = ref(null);
const search = ref('');
const sortKey = ref('startedAt');
const sortDir = ref('desc');
const selected = ref(null);
const recoveryReason = ref('');
const confirmResumeAddress = ref(false);
const recoveryBusy = ref(false);
const resumeEmailRecorded = ref(false);
const recoveryNotice = ref('');
const recoveryError = ref('');
const canAccept = computed(() => ['super_admin', 'admin', 'support', 'clinical_practice_assistant'].includes(String(authStore.user?.role || '').toLowerCase()));
const reviews = ref({});
const schoolRows = computed(() => rows.value.filter(row => row.scope === 'school'));
const readinessFilter = ref('all');
const checkingReadiness = ref(false);
const readinessChecked = ref(0);
const readinessError = ref('');
const detailLoading = ref(false);
const acceptanceError = ref('');
const accepting = ref(false);
const acceptanceUncertain = ref(false);
const reviewedForAcceptance = ref(false);
const selectedReview = computed(() => selected.value ? reviews.value[selected.value.id] || null : null);
const acceptanceButtonLabel = computed(() => {
  if (accepting.value) return 'Submitting enrollment…';
  if (selectedReview.value?.insuranceFollowUp) return 'Finalize enrollment · insurance in portal';
  return selectedReview.value?.automaticEmailAllowed ? 'Accept enrollment & send confirmation' : 'Accept enrollment';
});

let reviewGeneration = 0;
let detailGeneration = 0;
let receiptTimer;
onBeforeUnmount(() => { reviewGeneration++; detailGeneration++; clearTimeout(receiptTimer); });
watch(agencyId, () => { reviewGeneration++; detailGeneration++; reviews.value = {}; selected.value = null; checkingReadiness.value = false; clearTimeout(receiptTimer); });

const scopeTabs = [
  { id: 'all', label: 'All' },
  { id: 'school', label: 'School' },
  { id: 'office', label: 'Office' }
];

const schools = computed(() => snapshot.value?.schools || []);
const rows = computed(() => snapshot.value?.rows || []);
const totals = computed(() => snapshot.value?.totals || {
  unfinished: 0,
  inReminderSequence: 0,
  completedLast30Days: 0,
  deletedExpiredLast30Days: 0
});

const scopeLabel = computed(() => {
  if (scope.value === 'school') return 'School';
  if (scope.value === 'office') return 'Office';
  return 'All';
});

const backTo = computed(() => {
  const slug = route.params.organizationSlug;
  if (scope.value === 'office') {
    return slug ? `/${slug}/schedule` : '/schedule';
  }
  return slug ? `/${slug}/admin/school-reports` : '/admin/school-reports';
});

const backLabel = computed(() => (
  scope.value === 'office' ? '← Schedule Hub' : '← School Reports'
));

const visibleRows = computed(() => {
  const q = String(search.value || '').trim().toLowerCase();
  let list = rows.value;
  if (canAccept.value && readinessFilter.value !== 'all') {
    list = list.filter(row => readinessFilter.value === 'moving_forward' ? !!row.staffFollowUp : reviews.value[row.id]?.status === readinessFilter.value);
  }
  if (q) {
    list = list.filter((row) => {
      const hay = [row.displayName, row.email, row.schoolName, row.scope, row.linkTitle, ...(row.childNames || [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }
  const key = sortKey.value;
  if (!key) return list;
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    const av = a?.[key];
    const bv = b?.[key];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (typeof av === 'number' || typeof bv === 'number') {
      return (Number(av) - Number(bv)) * dir;
    }
    const aTime = Date.parse(av);
    const bTime = Date.parse(bv);
    if (!Number.isNaN(aTime) && !Number.isNaN(bTime)) {
      return (aTime - bTime) * dir;
    }
    return String(av || '').localeCompare(String(bv || '')) * dir;
  });
});

function normalizeScope(v) {
  const s = String(v || 'all').toLowerCase();
  return s === 'school' || s === 'office' ? s : 'all';
}

function setScope(next) {
  scope.value = normalizeScope(next);
  if (scope.value !== 'school') schoolOrganizationId.value = '';
  syncQuery();
  reload();
}

function syncQuery() {
  const query = { ...route.query, scope: scope.value };
  if (scope.value === 'school' && schoolOrganizationId.value) {
    query.schoolOrganizationId = schoolOrganizationId.value;
  } else {
    delete query.schoolOrganizationId;
    delete query.schoolId;
  }
  router.replace({ query }).catch(() => {});
}

function fmt(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString() : '0';
}

function formatWhen(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso || '—';
  }
}

function sortBy(key) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
    return;
  }
  sortKey.value = key;
  sortDir.value = 'desc';
}

function consentLabel(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'agreed') return 'Agreed';
  if (s === 'declined') return 'Declined';
  return 'Not asked';
}

function consentPillClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'agreed') return 'pill-ok';
  if (s === 'declined') return 'pill-warn';
  return 'pill-muted';
}

function reminderCell(status, at) {
  const s = String(status || '').toLowerCase();
  if (s === 'queued' || s === 'pending') return 'Awaiting approval';
  if (at && s !== 'skipped' && s !== 'failed') return formatShort(at);
  if (s === 'failed') return 'Failed';
  if (s === 'skipped') return 'Skipped';
  return '—';
}

function reminderPillClass(status, at) {
  const s = String(status || '').toLowerCase();
  if (s === 'failed') return 'pill-bad';
  if (s === 'skipped') return 'pill-warn';
  if (at || s === 'sent') return 'pill-ok';
  return 'pill-muted';
}

function formatShort(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return 'Sent';
  }
}

function stageLabel(stage) {
  const map = {
    ended_without_submission: 'Enrollment stopped',
    access_expired: 'Resume access expired',
    reminders_stopped: 'Automatic reminders stopped',
    resume_unavailable: 'Resume access unavailable',
    missing_email: 'Parent email missing',
    awaiting_consent: 'Reminder consent not recorded',
    declined_no_reminders: 'Declined',
    in_reminder_sequence: 'Reminders pending',
    reminder_1_sent: 'After reminder 1',
    reminder_2_sent: 'After reminder 2',
    reminder_3_sent: 'Final reminder sent'
  };
  return map[stage] || stage || '—';
}

function followUp(row) {
  if (row.currentStage === 'ended_without_submission') return 'Confirm the family wants to continue, then have support restore access and send a recovery email. Do not restart reminders without consent.';
  if (['access_expired', 'resume_unavailable'].includes(row.currentStage)) return 'Review the saved enrollment and arrange a working resume link before contacting the parent.';
  if (row.currentStage === 'missing_email') return 'Verify a parent email address before sending an enrollment reminder.';
  if (['awaiting_consent', 'declined_no_reminders', 'reminders_stopped'].includes(row.currentStage)) return 'Automatic reminders are off. Review contact history and any parent request before arranging a manual follow-up.';
  if (row.currentStage === 'reminder_3_sent') return 'The final automatic reminder was sent. Review whether the family needs help completing enrollment.';
  return 'Automatic reminders are scheduled at 24 hours, 72 hours, and 7 days after consent while the enrollment remains unfinished and accessible.';
}

function openDetails(row) {
  selected.value = row;
  recoveryReason.value = ''; confirmResumeAddress.value = false; resumeEmailRecorded.value = false;
  recoveryNotice.value = ''; recoveryError.value = '';
  reviewedForAcceptance.value = false;
  acceptanceError.value = ''; acceptanceUncertain.value = false;
  clearTimeout(receiptTimer);
  if (canAccept.value && row.scope === 'school') refreshSelectedReview();
}
function progressLabel(row) {
  const progress = row.enrollmentProgress;
  if (!progress) return 'Progress unavailable';
  if (progress.pageName && progress.pageNumber && progress.pageTotal) return `${progress.pageName} · Page ${progress.pageNumber} of ${progress.pageTotal}`;
  return progress.pageName || (progress.pageNumber ? `Packet page ${progress.pageNumber}`
    : progress.status === 'started' ? 'Started' : 'In progress');
}
function linkedClientTo(id) {
  const slug = route.params.organizationSlug;
  return `${slug ? `/${slug}` : ''}/admin/clients/${id}`;
}
function recoveryReasonLabel(reason) {
  return ({ system_interruption: 'System interruption', family_requested: 'Family requested a resume link', staff_follow_up: 'Staff reviewed' })[reason] || 'Staff follow-up';
}
function resumeDeliveryLabel(status) {
  return ({ sent: 'The email service accepted the resume email.', delivered: 'The email service reports delivery.',
    pending: 'The resume email is pending. Check notification history before sending again.',
    skipped: 'The sender held this resume email. Check notification history.',
    failed: 'The resume email could not be sent.',
    redirected: 'The email was routed to a test inbox.' })[status] || 'Check notification history for the resume email status.';
}
async function recoverEnrollment(action) {
  if (!selected.value || recoveryBusy.value || !recoveryReason.value) return;
  const id = selected.value.id, agency = agencyId.value;
  const reason = recoveryReason.value, recipient = selected.value.email;
  if (action === 'email_resume' && (!confirmResumeAddress.value || resumeEmailRecorded.value)) return;
  recoveryBusy.value = true;
  recoveryError.value = ''; recoveryNotice.value = '';
  try {
    const result = await recoverSavedSchoolEnrollment(agency, id, action, reason, recipient);
    if (agencyId.value !== agency || selected.value?.id !== id) return;
    if (result.recordedAt) {
      const followUp = { reason: result.reason, recordedAt: result.recordedAt };
      selected.value.staffFollowUp = followUp;
      const row = rows.value.find(item => item.id === id);
      if (row) row.staffFollowUp = followUp;
    }
    if (result.expiresAt) {
      selected.value.draftExpiresAt = result.expiresAt;
      selected.value.resumeAvailable = true;
    }
    if (action === 'email_resume') {
      resumeEmailRecorded.value = ['pending', 'sent', 'delivered', 'redirected'].includes(result.deliveryStatus);
      recoveryNotice.value = resumeDeliveryLabel(result.deliveryStatus);
      if (canAccept.value) await refreshSelectedReview();
    } else {
      recoveryNotice.value = 'Staff follow-up recorded. The saved enrollment is available for continued review.';
    }
  } catch (error) {
    if (agencyId.value === agency && selected.value?.id === id) {
      recoveryError.value = error?.response?.data?.error?.message || 'The recovery action could not be confirmed. Refresh before trying again.';
    }
  } finally { recoveryBusy.value = false; }
}
function readinessLabel(review) {
  return ({ ready: 'Ready to accept', needs_family_action: 'Needs family action', submitted: 'Already submitted' })[review?.status] || 'Not checked';
}
function packetStatusLabel(status) {
  return status === 'ready' ? 'Completion packet is ready.' : status === 'needs_review' ? 'Packet processing needs staff review.' : 'Completion packet is processing.';
}
function confirmationLabel(delivery) {
  if (delivery?.status === 'delivered') return 'Confirmation delivered according to the email service.';
  if (delivery?.sent) return 'Confirmation accepted by the email service. Inbox delivery is not yet verified.';
  if (['automatic_email_opt_out', 'enrollment_automatic_email_off'].includes(delivery?.reason)) return 'No confirmation email sent: automatic email is disabled for this family.';
  if (['failed', 'bounced', 'blocked', 'undelivered'].includes(delivery?.status)) return `Confirmation needs follow-up (${delivery.status}).`;
  if (['queued', 'pending', 'sending'].includes(delivery?.status)) return 'Confirmation is awaiting email processing.';
  return 'Confirmation has not been verified as sent. Refresh the status before considering another send.';
}
async function checkReadiness() {
  const generation = ++reviewGeneration;
  const currentAgency = agencyId.value;
  checkingReadiness.value = true; readinessChecked.value = 0; readinessError.value = '';
  try {
    const ids = schoolRows.value.map(row => row.id);
    for (let index = 0; index < ids.length; index += 10) {
      const results = await checkSavedEnrollmentReadiness(currentAgency, ids.slice(index, index + 10));
      if (generation !== reviewGeneration) return;
      for (const review of results) reviews.value[review.submissionId] = review;
      readinessChecked.value = Math.min(index + 10, ids.length);
    }
  } catch (e) { if (generation === reviewGeneration) readinessError.value = e?.response?.data?.error?.message || e?.message || 'Submission readiness could not be checked.'; }
  finally { if (generation === reviewGeneration) checkingReadiness.value = false; }
}
async function refreshSelectedReview() {
  if (!selected.value || selected.value.scope !== 'school' || accepting.value) return;
  const id = selected.value.id, generation = ++detailGeneration;
  detailLoading.value = true; reviewedForAcceptance.value = false;
  try {
    const results = await checkSavedEnrollmentReadiness(agencyId.value, [id]);
    if (generation !== detailGeneration || selected.value?.id !== id) return;
    reviews.value[id] = results[0]; acceptanceError.value = ''; acceptanceUncertain.value = false;
  } catch (e) { if (generation === detailGeneration && selected.value?.id === id) acceptanceError.value = e?.response?.data?.error?.message || e?.message || 'Submission review is unavailable.'; }
  finally { if (generation === detailGeneration) detailLoading.value = false; }
}
async function acceptEnrollment() {
  const review = selectedReview.value;
  if (accepting.value || acceptanceUncertain.value || !review?.ready || !reviewedForAcceptance.value) return;
  const id = review.submissionId, currentAgency = agencyId.value;
  accepting.value = true; acceptanceError.value = '';
  try {
    const result = await acceptSavedEnrollment(currentAgency, id, review.revision);
    if (agencyId.value !== currentAgency) return;
    reviews.value[id] = result.review;
    reviewedForAcceptance.value = false;
    // Refresh the existing receipt only. No retry can send another message.
    if (selected.value?.id === id) receiptTimer = setTimeout(() => refreshSelectedReview(), 5000);
  } catch (e) {
    if (agencyId.value !== currentAgency) return;
    if (e?.response?.data?.review) reviews.value[id] = e.response.data.review;
    reviewedForAcceptance.value = false; acceptanceUncertain.value = true;
    acceptanceError.value = e?.response?.data?.error?.message || e?.message || 'Submission status is uncertain. Refresh before retrying.';
  } finally { accepting.value = false; }
}

function csvEscape(v) {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function exportCsv() {
  const list = visibleRows.value;
  if (!list.length) return;
  const columns = [
    'id',
    'displayName',
    'email',
    'schoolName',
    'scope',
    'startedAt',
    'lastSavedAt',
    'lastNotifiedAt',
    'remindersStoppedAt',
    'resumeAvailable',
    'draftExpiresAt',
    'reminderConsentStatus',
    'reminder1SentAt',
    'reminder1Status',
    'reminder2SentAt',
    'reminder2Status',
    'reminder3SentAt',
    'reminder3Status',
    'currentStage',
    'linkTitle',
    'formType'
  ];
  const lines = [
    columns.join(','),
    ...list.map((row) => columns.map((c) => csvEscape(row[c])).join(','))
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `unfinished-digital-forms-${scope.value}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

async function reload() {
  if (!agencyId.value) {
    error.value = 'Select an agency to load unfinished forms.';
    snapshot.value = null;
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    snapshot.value = await fetchUnfinishedDigitalFormsSnapshot(agencyId.value, {
      scope: scope.value,
      schoolOrganizationId: scope.value === 'school' && schoolOrganizationId.value
        ? Number(schoolOrganizationId.value)
        : null
    });
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to load unfinished forms';
    snapshot.value = null;
  } finally {
    loading.value = false;
  }
}

watch(
  () => route.query.scope,
  (v) => {
    const next = normalizeScope(v);
    if (next !== scope.value) {
      scope.value = next;
      reload();
    }
  }
);

onMounted(async () => {
  if (!agencyId.value && agencyStore.currentAgency?.id) {
    agencyId.value = Number(agencyStore.currentAgency.id);
  }
  if (!agencyStore.agencies?.length && agencyStore.fetchAgencies) {
    try { await agencyStore.fetchAgencies(); } catch { /* ignore */ }
  }
  if (!agencyStore.userAgencies?.length && agencyStore.fetchUserAgencies) {
    try { await agencyStore.fetchUserAgencies(); } catch { /* ignore */ }
  }
  if (!agencyId.value && agencies.value.length) {
    agencyId.value = Number(agencies.value[0].id);
  }
  await reload();
});
</script>

<style scoped>
.acceptance-toolbar, .acceptance-review { padding: 16px; margin: 12px 0; }
.acceptance-toolbar, .readiness-filter { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 14px; }
.acceptance-toolbar > p { flex-basis: 100%; margin: 0; }
.review-problems, .child-progress { padding-inline-start: 1.25rem; margin-block: 10px; }
.review-problems li + li { margin-top: 4px; }
.review-check { display: block; margin: 16px 0; }
.recovery-field { display: grid; gap: 6px; margin-block: 12px; }
.recovery-field select { width: 100%; }
.recovery-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.acceptance-review .intake-button { margin: 8px 8px 0 0; }

.udf-page {
  padding: 24px 24px 48px;
  max-width: 1400px;
  margin: 0 auto;
  color: var(--intake-ink);
}
.page-header {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
h1 {
  margin: 4px 0 6px;
  font-size: 1.6rem;
}
.subtitle, .meta {
  color: var(--intake-muted);
  margin: 0;
  max-width: 720px;
  line-height: 1.45;
}
.meta { margin: 8px 0 16px; font-size: 0.9rem; }
.back-link {
  text-decoration: none;
  font-size: 0.9rem;
}
.header-actions {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.toolbar-select, .search {
  border: 1px solid var(--intake-border);
  border-radius: 8px;
  padding: 8px 10px;
  background: var(--intake-surface);
  color: var(--intake-ink);
  font: inherit;
}
.error-banner {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  margin-bottom: 18px;
}
.metric {
  background: var(--intake-surface);
  border: 1px solid var(--intake-border);
  border-radius: 12px;
  padding: 12px 14px;
}
.metric.warn { border-color: #fdba74; background: #fff7ed; }
.label { color: #64748b; font-size: 0.8rem; }
.value { font-size: 1.45rem; font-weight: 700; margin-top: 4px; }
.tabs { display: flex; gap: 6px; margin-bottom: 12px; flex-wrap: wrap; }
.tab {
  border: 1px solid var(--intake-border);
  background: var(--intake-surface);
  border-radius: 999px;
  padding: 6px 12px;
  cursor: pointer;
  color: var(--intake-ink);
  font: inherit;
}
.tab.active {
  background: var(--intake-accent);
  border-color: var(--intake-accent);
  color: #fff;
}
.table-wrap {
  background: var(--intake-surface);
  border: 1px solid var(--intake-border);
  border-radius: 12px;
  padding: 12px;
  overflow-x: auto;
}
.search { width: min(360px, 100%); margin-bottom: 10px; }
table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
th { cursor: pointer; color: #475569; font-weight: 600; white-space: nowrap; }
.child-names { display: block; color: #64748b; margin-top: 4px; }
.follow-up { background: var(--intake-soft); padding: 12px; border-radius: 8px; line-height: 1.5; }
.row-click { cursor: pointer; }
.row-click:hover { background: var(--intake-soft); }
.empty { text-align: center; color: #64748b; }
.pill {
  display: inline-block;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 0.78rem;
  font-weight: 600;
  white-space: nowrap;
  border: 1px solid transparent;
}
.pill-school { background: #ecfeff; color: #0e7490; border-color: #a5f3fc; }
.pill-office { background: #f5f3ff; color: #6d28d9; border-color: #ddd6fe; }
.pill-ok { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
.pill-warn { background: #fff7ed; color: #c2410c; border-color: #fed7aa; }
.pill-bad { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
.pill-muted { background: #f8fafc; color: #64748b; border-color: #e2e8f0; }
.pill-stage { background: #f0fdfa; color: #0f766e; border-color: #99f6e4; }

.drawer-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.35);
  z-index: 80;
  display: flex;
  justify-content: flex-end;
}
.drawer {
  width: min(480px, 100%);
  min-width: 0;
  box-sizing: border-box;
  height: 100%;
  overflow-wrap: anywhere;
  background: var(--intake-surface);
  box-shadow: -8px 0 24px rgba(15, 23, 42, 0.12);
  padding: 20px;
  overflow-y: auto;
}
.drawer-header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
  margin-bottom: 16px;
}
.drawer-header h2 {
  margin: 0 0 4px;
  font-size: 1.2rem;
}
.drawer-sub { margin: 0; color: #64748b; font-size: 0.9rem; }
.drawer-meta {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin: 0 0 20px;
}
.drawer-meta dt {
  font-size: 0.75rem;
  color: var(--intake-muted);
  margin-bottom: 2px;
}
.drawer-meta dd { margin: 0; font-weight: 600; }
.timeline-title {
  margin: 0 0 10px;
  font-size: 0.95rem;
}
.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
  border-left: 2px solid #e2e8f0;
}
.timeline-item {
  position: relative;
  padding: 0 0 16px 16px;
}
.timeline-dot {
  position: absolute;
  left: -6px;
  top: 4px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #94a3b8;
}
.dot-ok, .dot-sent { background: #10b981; }
.dot-warn, .dot-skipped { background: #f59e0b; }
.dot-failed, .dot-bad { background: #ef4444; }
.dot-info { background: var(--intake-accent); }
.timeline-label { font-weight: 600; }
.timeline-at, .timeline-status { color: #64748b; font-size: 0.85rem; }
.timeline-empty { color: #64748b; padding-left: 16px; }
</style>
